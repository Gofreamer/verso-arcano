import { CircleHelp, Layers3, Plus, Hand, Spade } from "lucide-react";
import { useRef } from "react";
import { maxStake, minStake, validStake } from "./slot";

export type TableHand = { cards: number[]; dealer: number[]; stake: number; payout: number; result: string };
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const ranks = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];
const suits = ["♠","♥","♣","♦"];
const suitNames = ["espadas", "copas", "paus", "ouros"];

function points(cards: number[]) {
  const raw = cards.reduce((sum, card) => sum + Math.min(card % 13 + 1, 10), 0);
  return raw <= 11 && cards.some(card => card % 13 === 0) ? raw + 10 : raw;
}

function TableHandView({ label, cards, hidden }: { label: string; cards?: number[]; hidden?: boolean }) {
  return <div className="table-hand">
    <div className="hand-label">{label}{cards?.length ? <strong>{points(cards)}</strong> : null}</div>
    <div className="table-cards">
      {cards?.map((card, index) => {
        const suit = Math.floor(card / 13);
        const rank = ranks[card % 13];
        return <div className={`table-card${suit % 2 ? " red" : ""}`} key={`${index}-${card}`}
          aria-label={`${rank} de ${suitNames[suit]}`} role="img" style={{ animationDelay: `${index * 65}ms` }}>
          <span>{rank}<small>{suits[suit]}</small></span><b>{suits[suit]}</b><span>{rank}<small>{suits[suit]}</small></span>
        </div>;
      })}
      {hidden && <div className="table-card concealed" role="img" aria-label="Carta virada"><Spade size={26} /></div>}
      {!cards && <><div className="table-card placeholder"/><div className="table-card placeholder"/></>}
    </div>
  </div>;
}

export default function Blackjack({ hand, balance, stake, setStake, busy, action }: {
  hand?: TableHand; balance?: number; stake: number; setStake: (value: number) => void;
  busy: boolean; action: (action: "deal" | "hit" | "stand") => void;
}) {
  const rules = useRef<HTMLDialogElement>(null);
  const playing = !!hand && !hand.result;
  const net = hand?.result ? hand.payout - hand.stake : 0;
  return <div className="blackjack-layout">
    <section className="blackjack-table" aria-label="Mesa de blackjack">
      <TableHandView label="Banca" cards={hand?.dealer} hidden={playing}/>
      <div className="table-center"><Spade size={20} aria-hidden="true" /><span>BLACKJACK</span><small>BLACKJACK NATURAL PAGA 3:2</small></div>
      <TableHandView label="Sua mão" cards={hand?.cards}/>
    </section>
    <aside className="blackjack-control panel">
      <header><h2>Sua rodada</h2><button type="button" className="quiet" aria-label="Regras do blackjack" onClick={() => rules.current?.showModal()}><CircleHelp size={18} /></button></header>
      <div className="table-result" role="status">
        <strong>{busy ? "Aguarde…" : hand?.result || (playing ? "Sua vez" : "Mesa pronta")}</strong>
        {!busy && <span>{hand?.result ? `Resultado líquido: ${net > 0 ? "+" : ""}${currency.format(net)}` : playing ? `Aposta: ${currency.format(hand!.stake)}` : "Escolha sua aposta para começar."}</span>}
      </div>
      {playing ? <div className="decision">
        <button className="spin" disabled={busy} onClick={() => action("hit")}><Plus size={18}/> Pedir carta</button>
        <button className="quiet" disabled={busy} onClick={() => action("stand")}><Hand size={17}/> Parar</button>
      </div> : <form onSubmit={event => { event.preventDefault(); action("deal"); }}>
        <label htmlFor="blackjack-stake">Valor da aposta</label>
        <div className="amount"><span>US$</span><input id="blackjack-stake" type="number" inputMode="numeric" min={minStake} max={maxStake} step={1} required disabled={busy} value={stake || ""} onChange={event => setStake(Number(event.target.value))}/></div>
        <div className="quick-stakes" aria-label="Apostas rápidas" role="group">
          {[minStake, 10_000, 50_000, 100_000].map(value => <button type="button" disabled={busy} key={value} aria-pressed={stake === value} onClick={() => setStake(value)}>{value / 1000} mil</button>)}
        </div>
        {stake > (balance ?? 0) && <p className="insufficient">Saldo insuficiente.</p>}
        <button type="submit" className="spin" disabled={busy || !validStake(stake) || stake > (balance ?? 0)}><Layers3 size={18}/> {hand ? "Jogar outra mão" : "Distribuir cartas"}</button>
      </form>}
      <small>Dólares fictícios do RPG</small>
    </aside>
    <dialog ref={rules} aria-labelledby="blackjack-rules"><div className="dialog-top"><h2 id="blackjack-rules">Regras da mesa</h2><button type="button" onClick={() => rules.current?.close()}>Fechar</button></div><p>Seis baralhos por mão. Ás vale 1 ou 11. A banca para em 17, inclusive com ás. Vitória paga 1:1, blackjack natural paga 3:2 e empate devolve a aposta.</p></dialog>
  </div>;
}
