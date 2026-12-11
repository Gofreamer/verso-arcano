import { NextRequest, NextResponse } from "next/server";
import { player } from "../conta/auth";
import { commitStates, listStates, readState } from "../cassino/firestore";
import { initialTeams, payout, simulate, type Market, type Option } from "../../betting";
import { validStake, type Wallet } from "../../slot";
import { z } from "zod";

const catalogPath = "betting_settings/teams";
const markets = "betting_markets";
const text = (max: number) => z.string().trim().min(1).max(max);
const uuid = z.string().uuid();
const odds = z.number().int().min(101).max(10_000);
const listing = z.object({ action: z.literal("team"), name: text(80) });
const creation = z.object({
  action: z.literal("create"), title: text(160), competition: text(100).or(z.literal("")),
  kind: z.enum(["match","custom"]), options: z.array(z.object({ label: text(80), odds })).min(2).max(12),
  amounts: z.array(z.number().int().min(0).max(10_000_000)).max(12).optional(),
});
const change = z.discriminatedUnion("action", [
  listing, creation,
  z.object({ action: z.literal("odds"), id: uuid, version: text(50), odds: z.array(odds).max(12) }),
  z.object({ action: z.literal("simulate"), id: uuid, version: text(50), amounts: z.array(z.number().int().min(0).max(10_000_000)).max(12) }),
  z.object({ action: z.literal("close"), id: uuid, version: text(50) }),
  z.object({ action: z.literal("settle"), id: uuid, version: text(50), choice: z.number().int().min(0).max(11) }),
  z.object({ action: z.literal("cancel"), id: uuid, version: text(50) }),
  z.object({ action: z.literal("bet"), id: uuid, ticket: uuid, choice: z.number().int().min(0).max(11), stake: z.number(), odds }),
]);
const json = (data: object, status = 200) => NextResponse.json(data,{ status, headers: {"Cache-Control":"no-store"} });
const fail = (error: string, status = 400) => json({error},status);
const conflict = () => fail("O mercado ou o saldo mudou. Confira os valores atualizados.",409);
const walletPath = (uid: string) => "casino_wallets/user_" + uid;
type Account = Wallet & { email?: string };

export async function GET(request: NextRequest) {
  try {
    const user = await player();
    if (!user) return fail("Entre para acessar as apostas.",401);
    const [page, catalog] = await Promise.all([
      listStates<Market>(markets,request.nextUrl.searchParams.get("cursor") ?? ""),
      readState<string[]>(catalogPath),
    ]);
    return json({ teams: catalog?.value ?? initialTeams, cursor: page.cursor, markets: page.records.map(({value,updateTime}) => ({
      ...value, version: updateTime,
      tickets: value.tickets.filter(ticket => ticket.uid === user.uid).map(({uid: _uid,...ticket}) => ticket),
    })) });
  } catch (error) {
    console.error("Apostas GET",error);
    return fail("Não foi possível consultar os mercados.",503);
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return fail("Origem inválida.",403);
  try {
    const user = await player();
    if (!user) return fail("Entre para acessar as apostas.",401);
    const parsed = change.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Confira os valores informados. As odds vão de 1,01 a 100,00.");
    const command = parsed.data;
    if (command.action !== "bet" && !user.admin) return fail("Acesso restrito ao mestre.",403);

    if (command.action === "team") {
      const catalog = await readState<string[]>(catalogPath);
      const teams = catalog?.value ?? initialTeams;
      if (teams.some(team => team.toLowerCase() === command.name.toLowerCase())) return fail("Esse time já existe.");
      const updated = [...teams,command.name];
      // Firestore stores the catalog as a JSON string in a map.
      return await commitStates([{path:catalogPath,value:updated,updateTime:catalog?.updateTime}]) ? json({ok:true}) : conflict();
    }
    if (command.action === "create") {
      const labels = new Set(command.options.map(option => option.label.toLowerCase()));
      if (labels.size !== command.options.length) return fail("Use nomes diferentes para as opções.");
      const id = crypto.randomUUID();
      const options = command.options.map(option => ({...option,simulated:0}));
      if (command.amounts && command.amounts.length !== options.length) return fail("Preencha todas as opções.");
      const market: Market = {
        id, title:command.title, competition:command.competition, kind:command.kind, created:new Date().toISOString(),
        status:"open", options:command.amounts ? simulate(options,command.amounts) : options, moved:!!command.amounts?.some(Boolean), tickets:[],
      };
      return await commitStates([{path:markets+"/"+id,value:market}]) ? json({ok:true}) : conflict();
    }

    const record = await readState<Market>(markets + "/" + command.id);
    if (!record) return fail("Mercado não encontrado.",404);
    const market = record.value;
    const marketWrite = { path: record.path, value:market, updateTime:record.updateTime };
    if (command.action === "bet") {
      if (market.tickets.some(ticket => ticket.uid === user.uid && ticket.id === command.ticket)) return json({ok:true});
      if (!validStake(command.stake)) return fail("Aposta fora dos limites da casa.");
      const option = market.options[command.choice];
      if (market.status !== "open" || option?.odds !== command.odds) return conflict();
      if (market.tickets.length >= 100) return fail("Este mercado atingiu o limite de 100 apostas.");
      const wallet = await readState<Account>(walletPath(user.uid));
      if (!wallet || wallet.value.balance < command.stake) return fail("Saldo insuficiente.");
      market.tickets.push({ uid:user.uid, id:command.ticket, choice:command.choice, stake:command.stake, odds:option.odds, payout:0 });
      const updated = {...wallet.value,balance:wallet.value.balance-command.stake,revision:wallet.value.revision+1};
      return await commitStates([marketWrite,{path:wallet.path,value:updated,updateTime:wallet.updateTime}])
        ? json({ok:true,balance:updated.balance}) : conflict();
    }
    if (command.version !== record.updateTime) return conflict();
    if (market.status === "settled" || market.status === "cancelled") return fail("Mercado já encerrado.");
    if (command.action === "close") {
      if (market.status !== "open") return conflict();
      market.status = "closed";
    }
    if (command.action === "odds" || command.action === "simulate") {
      if (market.status !== "open") return fail("As odds só podem ser alteradas em mercados abertos.");
      const vector = command.action === "odds" ? command.odds : command.amounts;
      if (vector.length !== market.options.length) return fail("Preencha todas as opções.");
      if (command.action === "simulate") {
        if (!command.amounts.some(Boolean)) return fail("Informe algum valor para simular.");
        market.options = simulate(market.options,command.amounts);
        market.moved = true;
      } else {
        market.options = market.options.map((option,index): Option => ({...option,odds:command.odds[index]}));
      }
    }
    if (command.action === "settle" || command.action === "cancel") {
      if (command.action === "settle") {
        if (market.status !== "closed" || !market.options[command.choice]) return fail("Feche o mercado e escolha um resultado válido.");
        market.winner = command.choice;
      }
      market.status = command.action === "cancel" ? "cancelled" : "settled";
      const credits = new Map<string,number>();
      for (const ticket of market.tickets) {
        ticket.payout = command.action === "cancel" ? ticket.stake : ticket.choice === market.winner ? payout(ticket.stake,ticket.odds) : 0;
        if (ticket.payout) credits.set(ticket.uid,(credits.get(ticket.uid) ?? 0) + ticket.payout);
      }
      const writes = await Promise.all([...credits].map(async ([uid,amount]) => {
        const wallet = await readState<Account>(walletPath(uid));
        if (!wallet) return {path:walletPath(uid),value:{balance:amount,revision:1,rounds:[]}};
        return {path:wallet.path,updateTime:wallet.updateTime,value:{...wallet.value,balance:wallet.value.balance+amount,revision:wallet.value.revision+1}};
      }));
      const committed = await commitStates([marketWrite,...writes]);
      return committed ? json({ok:true,balance:writes.find(write => write.path === walletPath(user.uid))?.value.balance}) : conflict();
    }
    return await commitStates([marketWrite]) ? json({ok:true}) : conflict();
  } catch (error) {
    console.error("Apostas POST",error);
    return fail("Não foi possível salvar. Confira o estado antes de tentar novamente.",503);
  }
}
