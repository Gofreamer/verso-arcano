import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { player } from "../conta/auth";
import { commitStates, readState } from "../cassino/firestore";
import { minStake, maxStake, type Wallet } from "../../slot";
import { cashoutFlight, createFlight, flightView, type Flight } from "../../voo-engine";

export const dynamic = "force-dynamic";

const id = z.uuid();
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), id, previousId: id.nullable(), stake: z.number().int().min(minStake).max(maxStake) }),
  z.strictObject({ action: z.literal("cashout"), id }),
]);
const walletPath = (uid: string) => "casino_wallets/user_" + uid;
const gamePath = (uid: string) => "casino_flight/user_" + uid;
const maxCommand = 2048;
const validBalance = (balance: number) => balance >= 0 && Number.isSafeInteger(balance * 2);
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => json({ error }, status);
const reply = (game: Flight | null, balance: number, error?: string, status = 200) => {
  const serverNow = Date.now();
  return json({ balance, serverNow, minStake, maxStake, flight: game && flightView(game, serverNow), ...(error ? { error } : {}) }, status);
};
const load = (uid: string) => Promise.all([
  readState<Flight>(gamePath(uid)), readState<Wallet>(walletPath(uid)),
]);
async function conflict(uid: string) {
  const [row, wallet] = await load(uid);
  return reply(row?.value ?? null, wallet?.value.balance ?? 0,
    "O voo ou a carteira mudou em outra aba. Confira o estado antes de tentar de novo.", 409);
}

export async function GET() {
  try {
    const user = await player();
    if (!user) return fail("Entre para acessar o voo.", 401);
    const [row, wallet] = await load(user.uid);
    return reply(row?.value ?? null, wallet?.value.balance ?? 0);
  } catch {
    return fail("O voo está temporariamente indisponível.", 503);
  }
}

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return fail("Origem inválida.", 403);
  if (Number(req.headers.get("content-length")) > maxCommand) return fail("Comando muito grande.", 413);
  let parsed: ReturnType<typeof command.safeParse>;
  try {
    const raw = await req.text();
    if (raw.length > maxCommand) return fail("Comando muito grande.", 413);
    parsed = command.safeParse(JSON.parse(raw));
  } catch {
    return fail("Comando inválido.");
  }
  if (!parsed.success) return fail("Confira a jogada e tente de novo.");
  const c = parsed.data;
  // Read after the complete request arrives, before slow authentication or storage calls.
  const receivedAt = Date.now();
  try {
    const user = await player();
    if (!user) return fail("Entre para acessar o voo.", 401);
    const path = gamePath(user.uid);
    const [row, wallet] = await load(user.uid);
    const current = row?.value ?? null;
    const balance = wallet?.value.balance ?? 0;
    if (c.action === "start") {
      if (current?.id === c.id) return reply(current, balance);
      if ((current?.id ?? null) !== c.previousId) {
        return reply(current, balance, "Já há um voo mais recente. Confira o estado.", 409);
      }
      const now = Date.now();
      if (current && !current.cashout && now < current.crashAt) {
        return reply(current, balance, "Aguarde o fim do voo atual.", 409);
      }
      if (!wallet || !validBalance(balance) || balance < c.stake) {
        return reply(current, balance, "Saldo fictício insuficiente para o voo.", 400);
      }
      const game = createFlight(c.id, c.stake, now);
      const charged = { ...wallet.value, balance: balance - c.stake, revision: wallet.value.revision + 1 };
      const ok = await commitStates([
        { path, value: game, updateTime: row?.updateTime },
        { path: wallet.path, value: charged, updateTime: wallet.updateTime },
      ]);
      return ok ? reply(game, charged.balance) : await conflict(user.uid);
    }
    if (!row || row.value.id !== c.id) return reply(current, balance, "Este voo não está mais disponível.", 409);
    const game = row.value;
    if (game.cashout) return reply(game, balance); // Idempotent even after the original crash point.
    const settled = cashoutFlight(game, receivedAt);
    if (!settled) {
      return reply(game, balance, receivedAt < game.startsAt ? "Espere o avião decolar." : "O voo já terminou.", 409);
    }
    if (!wallet || !validBalance(balance + settled.cashout.payout)) {
      return reply(game, balance, "Carteira fictícia indisponível.", 503);
    }
    const paid = { ...wallet.value, balance: balance + settled.cashout.payout, revision: wallet.value.revision + 1 };
    const ok = await commitStates([
      { path, value: settled, updateTime: row.updateTime },
      { path: wallet.path, value: paid, updateTime: wallet.updateTime },
    ]);
    return ok ? reply(settled, paid.balance) : await conflict(user.uid);
  } catch {
    return fail("Não foi possível confirmar a jogada. Recarregue para conferir.", 503);
  }
}
