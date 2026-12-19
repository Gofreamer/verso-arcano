import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { player } from "../conta/auth";
import { commitStates, readState } from "../cassino/firestore";
import { newMatch, playShot, chooseBotShot, type Match, type Replay } from "../../sinuca-engine";
import { LEGACY_ENTRY, minStake, maxStake, poolPayout } from "../../sinuca-stakes";
import type { Wallet } from "../../slot";

export const dynamic = "force-dynamic";

type StoredGame = { id: string; entry?: number; revision: number; match: Match; payout: number };
const id = z.uuid();
const revision = z.number().int().min(0).max(100);
const key = { id, revision };
const command = z.discriminatedUnion("action", [
  z.strictObject({action: z.literal("start"), id, previous: id.nullable().default(null), entry: z.number().int().min(minStake).max(maxStake)}),
  z.strictObject({action: z.literal("shot"), ...key, angle: z.number().finite().min(-Math.PI * 4).max(Math.PI * 4), power: z.number().finite().min(.12).max(1)}),
  z.strictObject({action: z.literal("bot"), ...key}),
  z.strictObject({action: z.literal("retire"), ...key})
]);
const walletPath = (uid: string) => "casino_wallets/user_" + uid;
const gamePath = (uid: string) => "casino_pool/user_" + uid;
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => json({error}, status);
// O blackjack 3:2 pode deixar meia ficha fictícia na carteira compartilhada.
const validWalletBalance = (n: number) => n >= 0 && Number.isSafeInteger(n * 2);
const conflict = () => fail("A mesa ou a carteira mudou em outra aba. Recarregue para continuar.",409);
const respond = (game: StoredGame | null, balance: number, replay?: Replay) => json({game, balance, replay});

export async function GET() {
  try {
    const user = await player();
    if (!user) return fail("Entre para acessar o desafio.",401);
    const [row, wallet] = await Promise.all([
      readState<StoredGame>(gamePath(user.uid)), readState<Wallet>(walletPath(user.uid))
    ]);
    return respond(row?.value ?? null, wallet?.value.balance ?? 0);
  } catch {
    return fail("A mesa está temporariamente indisponível.",503);
  }
}

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return fail("Origem inválida.",403);
  if (Number(req.headers.get("content-length")) > 2048) return fail("Comando muito grande.",413);
  let parsed: ReturnType<typeof command.safeParse>;
  try {
    const raw = await req.text();
    if (raw.length > 2048) return fail("Comando muito grande.",413);
    parsed = command.safeParse(JSON.parse(raw));
  } catch {
    return fail("Comando inválido.");
  }
  if (!parsed.success) return fail("Confira a jogada e tente de novo.");
  const c = parsed.data;
  try {
    const user = await player();
    if (!user) return fail("Entre para acessar o desafio.",401);
    const path = gamePath(user.uid);
    const [row, wallet] = await Promise.all([
      readState<StoredGame>(path), readState<Wallet>(walletPath(user.uid))
    ]);
    const balance = wallet?.value.balance ?? 0;
    if (c.action === "start") {
      if (row && (row.value.match.winner === null || row.value.id === c.id)) return respond(row.value, balance);
      // A delayed retry must never replace a more recent finished game.
      if ((row?.value.id ?? null) !== c.previous) return conflict();
      if (!wallet || !validWalletBalance(balance) || balance < c.entry) return fail("Saldo fictício insuficiente para o desafio.");
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      const game: StoredGame = {id: c.id, entry: c.entry, revision: 0, match: newMatch(seed), payout: 0};
      const charged = {...wallet.value, balance: balance - c.entry, revision: wallet.value.revision + 1};
      const ok = await commitStates([{path, value: game, updateTime: row?.updateTime},
        {path: wallet.path, value: charged, updateTime: wallet.updateTime}]);
      return ok ? respond(game, charged.balance) : conflict();
    }
    if (!row || row.value.id !== c.id || row.value.revision !== c.revision) return conflict();
    const current = {...row.value, entry: row.value.entry ?? LEGACY_ENTRY};
    if (current.match.winner !== null) return respond(current, balance);
    if (c.action === "retire") {
      const game: StoredGame = { ...current, revision: current.revision + 1,
        match: {...current.match, winner:"bot", message:"Você encerrou o desafio. Entrada fictícia não devolvida."} };
      return await commitStates([{path,value:game,updateTime:row.updateTime}]) ? respond(game, balance) : conflict();
    }
    if ((c.action === "shot" ? "player" : "bot") !== current.match.turn) return fail("Ainda não é a vez desse jogador.",409);
    const shot = c.action === "shot" ? {angle:c.angle,power:c.power} : chooseBotShot(current.match);
    const {match,replay} = playShot(current.match,shot,true);
    const game: StoredGame = { ...current, revision: current.revision + 1, match, payout: poolPayout(match.winner, current.entry) };
    const writes: Parameters<typeof commitStates>[0] = [{path,value:game,updateTime:row.updateTime}];
    if (game.payout) {
      if (!wallet || !validWalletBalance(balance + game.payout)) return fail("Carteira indisponível. Tente novamente.",503);
      writes.push({path:wallet.path,value:{...wallet.value,balance:balance+game.payout,revision:wallet.value.revision+1},updateTime:wallet.updateTime});
    }
    return await commitStates(writes) ? respond(game,balance+game.payout,replay) : conflict();
  } catch {
    return fail("Não foi possível confirmar a jogada. Recarregue a mesa para ver o estado salvo.",503);
  }
}
