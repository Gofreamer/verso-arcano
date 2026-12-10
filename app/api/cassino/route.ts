import { randomBytes, createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { spin, startingBalance, validStake, type Wallet } from "../../slot";
import { readWallet, writeWallet } from "./firestore";

const cookie = "cova_wallet";
const guestToken = /^[a-f0-9]{64}$/;
const initial = (): Wallet => ({ balance: startingBalance, revision: 0, rounds: [] });
const identify = (token: string) => createHash("sha256").update(token).digest("hex");
const json = (body: object, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function GET(request: NextRequest) {
  try {
    const existing = request.cookies.get(cookie)?.value;
    if (existing && guestToken.test(existing)) {
      const record = await readWallet(identify(existing));
      return json({ wallet: record?.wallet ?? initial() });
    }
    const response = json({ wallet: initial() });
    response.cookies.set(cookie, randomBytes(32).toString("hex"), {
      httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:",
      path: "/api/cassino", maxAge: 60 * 60 * 24 * 90,
    });
    return response;
  } catch (error) {
    console.error("Casino GET", error);
    return json({ error: "Não foi possível carregar a carteira." }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return json({ error: "Origem da solicitação inválida." }, 403);
  }
  const token = request.cookies.get(cookie)?.value;
  if (!token || !guestToken.test(token)) return json({ error: "Recarregue para iniciar sua sessão." }, 401);
  const body = await request.json().catch(() => null);
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0) {
    return json({ error: "Solicitação inválida." }, 400);
  }
  if (body.action !== "reset" && (body.action !== "spin" || !validStake(body.stake))) {
    return json({ error: "A aposta deve ser de US$ 1.000 a US$ 500.000, em dólares inteiros." }, 400);
  }

  try {
    const id = identify(token);
    const record = await readWallet(id);
    const wallet = record?.wallet ?? initial();
    if (body.revision !== wallet.revision) return json({ error: "Saldo atualizado. Confira a última rodada.", wallet }, 409);
    if (body.action === "spin" && body.stake > wallet.balance) return json({ error: "Saldo insuficiente.", wallet }, 400);

    const round = body.action === "spin" ? { id: crypto.randomUUID(), stake: body.stake, ...spin(body.stake) } : null;
    const next: Wallet = round ? {
      balance: wallet.balance - round.stake + round.prize,
      revision: wallet.revision + 1,
      rounds: [round, ...wallet.rounds].slice(0, 8),
    } : { ...initial(), revision: wallet.revision + 1 };
    if (await writeWallet(id, next, record?.updateTime)) return json({ wallet: next });
    const latest = await readWallet(id);
    return json({ error: "Saldo atualizado. Confira a última rodada.", wallet: latest?.wallet ?? initial() }, 409);
  } catch (error) {
    console.error("Casino POST", error);
    return json({ error: "A carteira está indisponível. Confira o saldo antes de tentar novamente." }, 503);
  }
}

