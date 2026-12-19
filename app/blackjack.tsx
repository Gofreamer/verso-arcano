import { CircleHelp, Layers3, Plus, Hand, ShieldCheck, Spade, Split } from "lucide-react";
import { useRef } from "react";
import { maxStake, minStake, validStake } from "./slot";
import "./blackjack.css";

type Move = "hit" | "stand" | "double" | "split" | "insure" | "decline";
type PlayerHand = { cards: number[]; stake: number; payout: number; result: string; state?: string };
export type TableHand = PlayerHand & {
  dealer: number[]; phase?: "insurance" | "player" | "settled";
  hands?: PlayerHand[]; active?: number; legal?: Move[];
  insurance?: { offered: number; stake: number; payout: number };
};
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const suits = ["♠", "♥", "♣", "♦"];
const suitNames = ["espadas", "copas", "paus", "ouros"];

function handTotal(cards: number[]) {
  const raw = cards.reduce((sum, card) => sum + Math.min(card % 13 + 1, 10), 0);
  const soft = raw <= 11 && cards.some(card => card % 13 === 0);
  return { value: soft ? raw + 10 : raw, soft };
}

function TableHandView({ label, cards, hidden, active, outcome, stake, isDealer }: {
  label: string; cards?: number[]; hidden?: boolean; active?: boolean;
  outcome?: string; stake?: number; isDealer?: boolean;
}) {
  const visible = (cards ?? []).slice(0, hidden ? 1 : undefined).filter(card => Number.isInteger(card) && card >= 0 && card < 52);
  const total = handTotal(visible);
  return <div className={`table-hand${active ? " hand-active" : ""}`} aria-label={label}>
    <div className="hand-label">
      {label}
      {visible.length > 0 && <strong title={total.soft ? "Com ás valendo 11" : undefined} aria-label={`${hidden ? "Carta visível" : "Total"}: ${total.value}`}>
        {total.value}
      </strong>}
      {active && <small className="hand-flag">Sua vez</small>}
    </div>
    <div className="table-cards">
      {visible.map((card, index) => {
        const suit = Math.floor(card / 13);
        const rank = ranks[card % 13];
        return <div className={`table-card${suit % 2 ? " red" : ""}${isDealer && index === 1 ? " reveal" : ""}`} key={`${index}-${card}`}
          aria-label={`${rank} de ${suitNames[suit]}`} role="img" style={{ animationDelay: `${Math.min(index, 3) * 45}ms` }}>
          <span>{rank}<small>{suits[suit]}</small></span><b>{suits[suit]}</b><span>{rank}<small>{suits[suit]}</small></span>
        </div>;
      })}
      {hidden && <div className="table-card concealed" role="img" aria-label="Carta virada"><Spade size={26} /></div>}
      {!cards && <><div className="table-card placeholder"/><div className="table-card placeholder"/></>}
    </div>
    {stake != null && <div className="hand-caption">{currency.format(stake)} em jogo{outcome && <strong>{outcome}</strong>}</div>}
  </div>;
}

export default function Blackjack({ hand, balance, stake, setStake, busy, action }: {
  hand?: TableHand; balance?: number; stake: number; setStake: (value: number) => void;
  busy: boolean; action: (action: "deal" | Move) => void;
}) {
  const rules = useRef<HTMLDialogElement>(null);
  const phase = hand?.phase ?? (hand?.result ? "settled" : hand ? "player" : undefined);
  const players = hand ? hand.hands?.length ? hand.hands : [hand] : [];
  const active = hand?.active ?? 0;
  const legal = hand?.legal ?? (phase === "player" ? ["hit", "stand"] : []);
  const wagered = players.reduce((sum, current) => sum + current.stake, 0) + (hand?.insurance?.stake ?? 0);
  const net = phase === "settled" && hand ? hand.payout - wagered : 0;
  const insurancePrice = hand?.insurance?.offered ?? (hand?.stake ?? 0) / 2;
  const shownResult = phase === "settled" ? hand?.result || "Rodada concluída" : phase === "insurance" ? "A banca mostrou um ás" : phase === "player" ? players.length > 1 ? `Decida na mão ${active + 1}` : "Sua vez" : "Mesa pronta";
  const statusLine = phase === "settled" ? `Resultado líquido: ${net > 0 ? "+" : ""}${currency.format(net)}`
    : phase === "insurance" ? `Seguro de ${currency.format(insurancePrice)}. Paga 2:1 se a banca tiver blackjack.`
    : phase === "player" ? `Aposta em jogo: ${currency.format(wagered)}` : "Escolha sua aposta para começar.";
  return <div className="blackjack-layout bj-enhanced">
    <section className="blackjack-table" aria-label="Mesa de blackjack">
      <TableHandView label="Banca" cards={hand?.dealer} hidden={phase === "player" || phase === "insurance"} isDealer/>
      <div className="table-center"><Spade size={20} aria-hidden="true" /><span>BLACKJACK</span><small>BLACKJACK NATURAL PAGA 3:2</small></div>
      <div className={`bj-hands${players.length > 1 ? " split-hands" : ""}`}>
        {players.length ? players.map((player, index) => <TableHandView key={index}
          label={players.length > 1 ? `Mão ${index + 1}` : "Sua mão"} cards={player.cards}
          active={phase === "player" && active === index} outcome={phase === "settled" ? player.result : player.state === "bust" ? "Estourou" : player.state === "stood" ? "Parou" : undefined}
          stake={player.stake}/>) : <TableHandView label="Sua mão"/>}
      </div>
    </section>
    <aside className="blackjack-control panel">
      <header><h2>Sua rodada</h2><button type="button" className="quiet" aria-label="Regras do blackjack" onClick={() => rules.current?.showModal()}><CircleHelp size={18} /></button></header>
      <div className="table-result" role="status" data-result={phase === "settled" ? net > 0 ? "win" : net < 0 ? "loss" : "push" : undefined}>
        <strong>{busy ? "Aguarde…" : shownResult}</strong>
        <span>{statusLine}</span>
        {phase === "settled" && !!hand?.insurance?.stake && <span>Seguro: {hand.insurance.payout ? `${currency.format(hand.insurance.payout)} retornaram` : "não pagou"}</span>}
      </div>
      {phase === "insurance" ? <div className="decision">
        <button type="button" className="spin" disabled={busy || !legal.includes("insure")} onClick={() => action("insure")}><ShieldCheck size={18}/> Fazer seguro</button>
        <button type="button" className="quiet" disabled={busy || !legal.includes("decline")} onClick={() => action("decline")}>Continuar sem seguro</button>
      </div> : phase === "player" ? <div className="decision">
        <button type="button" className="spin" disabled={busy || !legal.includes("hit")} onClick={() => action("hit")}><Plus size={18}/> Pedir carta</button>
        <button type="button" className="quiet" disabled={busy || !legal.includes("stand")} onClick={() => action("stand")}><Hand size={17}/> Parar</button>
        {legal.includes("double") && <button type="button" className="quiet" disabled={busy} onClick={() => action("double")}><Layers3 size={17}/> Dobrar aposta</button>}
        {legal.includes("split") && <button type="button" className="quiet" disabled={busy} onClick={() => action("split")}><Split size={17}/> Dividir par</button>}
      </div> : <form onSubmit={event => { event.preventDefault(); if (!busy && validStake(stake) && stake <= (balance ?? 0)) action("deal"); }}>
        <label htmlFor="blackjack-stake">Valor da aposta</label>
        <div className="amount"><span>US$</span><input id="blackjack-stake" type="number" inputMode="numeric" min={minStake} max={maxStake} step={1} required disabled={busy} value={stake || ""} onChange={event => setStake(Number(event.target.value))}/></div>
        <div className="quick-stakes" aria-label="Apostas rápidas" role="group">
          {[minStake, 10_000, 50_000, 100_000].map(value => <button type="button" disabled={busy} key={value} aria-pressed={stake === value} onClick={() => setStake(value)}>{value / 1000} mil</button>)}
        </div>
        {stake > (balance ?? 0) && <p className="insufficient">Saldo insuficiente.</p>}
        <button type="submit" className="spin" disabled={busy || !validStake(stake) || stake > (balance ?? 0)}><Layers3 size={18}/> {hand ? "Jogar outra rodada" : "Distribuir cartas"}</button>
      </form>}
      <small>Dólares fictícios do RPG</small>
    </aside>
    <dialog ref={rules} aria-labelledby="blackjack-rules"><div className="dialog-top"><h2 id="blackjack-rules">Regras da mesa</h2><button type="button" onClick={() => rules.current?.close()}>Fechar</button></div>
      <ul>
        <li>Seis baralhos. O ás vale 1 ou 11. A banca para em qualquer 17, inclusive com ás valendo 11.</li>
        <li>Blackjack natural paga 3:2, vitória comum paga 1:1 e empate devolve a aposta. Fazer 21 depois de dividir não conta como blackjack.</li>
        <li>A banca checa blackjack quando mostra ás ou carta de valor 10. Com ás à vista, você pode contratar seguro por metade da aposta. Ele paga 2:1 se a banca tiver blackjack.</li>
        <li>Só dá para dobrar com duas cartas, inclusive após dividir um par que não seja de ases. Você dobra a aposta, recebe uma última carta e para.</li>
        <li>Você pode dividir cartas de mesmo valor em até quatro mãos, pagando a aposta novamente por mão. Ases divididos recebem só uma carta por mão e não podem ser divididos de novo nem dobrados.</li>
      </ul>
    </dialog>
  </div>;
}
