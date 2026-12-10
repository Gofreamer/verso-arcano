"use client";

import { Coins, Crown, Flame, Gem, Leaf, Minus, Moon, Plus, RotateCcw, Sparkles, Wallet, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { initialReels, spin, stakes, startingBalance, symbols, type Reels, type SymbolId } from "./slot";

const icons = { crown: Crown, gem: Gem, moon: Moon, flame: Flame, leaf: Leaf };
const saveKey = "cova-do-tigre-fichas-v1";
const number = new Intl.NumberFormat("pt-BR");

function Emblem({ id }: { id: SymbolId }) {
  if (id === "tiger") return <span className="tiger-symbol" aria-hidden="true">🐯</span>;
  const Icon = icons[id];
  return <Icon aria-hidden="true" strokeWidth={1.45} />;
}

export default function Home() {
  const [balance, setBalance] = useState(startingBalance);
  const [ready, setReady] = useState(false);
  const [stakeIndex, setStakeIndex] = useState(1);
  const [reels, setReels] = useState<Reels>(initialReels);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("Alinhe três símbolos iguais ou encontre um par.");
  const [won, setWon] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const stake = stakes[stakeIndex];

  useEffect(() => {
    try {
      const stored = localStorage.getItem(saveKey);
      const value = stored === null ? startingBalance : Number(stored);
      if (Number.isSafeInteger(value) && value >= 0) setBalance(value);
    } catch {}
    setReady(true);
    return () => { if (timer.current !== null) clearTimeout(timer.current); };
  }, []);

  function save(value: number) {
    setBalance(value);
    try { localStorage.setItem(saveKey, String(value)); } catch {}
  }

  function play() {
    if (!ready || timer.current !== null || balance < stake) return;
    const result = spin(stake);
    const nextBalance = balance - stake + result.prize;
    setRunning(true);
    setWon(false);
    setMessage("Os rolos estão girando…");
    try { localStorage.setItem(saveKey, String(nextBalance)); } catch {}
    timer.current = setTimeout(() => {
      setReels(result.reels);
      setWon(result.prize > 0);
      save(nextBalance);
      setMessage(result.prize
        ? `${result.multiplier === 2 ? "Par!" : "Trinca!"} Você recebeu ${number.format(result.prize)} fichas.`
        : "Sem prêmio nesta rodada.");
      setRunning(false);
      timer.current = null;
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650);
  }

  function reset() {
    if (timer.current !== null) return;
    save(startingBalance);
    setReels(initialReels);
    setStakeIndex(1);
    setWon(false);
    setMessage("Nova sessão iniciada com 500 fichas.");
    dialog.current?.close();
  }

  return (
    <>
      <header className="topbar">
        <div className="top-inner">
          <div className="brand"><span className="brand-mark"><Flame size={20} aria-hidden="true" /></span><span>Verso Arcano<small>CASA DE JOGOS</small></span></div>
          <div className="wallet"><Wallet size={19} aria-hidden="true" /><span><small>SALDO DE FICHAS</small><strong>{number.format(balance)}</strong></span></div>
        </div>
      </header>
      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow"><Sparkles size={15} aria-hidden="true" /> JOGO DE TAVERNA</p>
            <h1 id="hero-title">A Cova<br />do <em>Tigre</em></h1>
            <p>Nas mesas da Cova, o ouro é de mentira.<br className="wide" /> O rugido do tigre, nem tanto.</p>
          </div>
        </section>
        <div className="game-layout">
          <section className="machine panel" aria-labelledby="machine-title">
            <div className="panel-title"><h2 id="machine-title"><Sparkles size={16} aria-hidden="true" /> Caça-níquel</h2><span>3 ROLOS</span></div>
            <div className={`reels${running ? " rolling" : ""}${won ? " won" : ""}`} aria-label="Resultado dos rolos" aria-busy={running}>
              {reels.map((id, index) => (
                <div className={`reel ${id}`} key={index} style={{ "--reel-delay": `${index * 55}ms` } as React.CSSProperties}>
                  <Emblem id={id} /><span className="sr-only">{symbols.find(symbol => symbol.id === id)?.name}</span>
                </div>
              ))}
            </div>
            <p className={`result${won ? " result-win" : ""}`} role="status">{message}</p>
            <div className="controls">
              <div className="stake">
                <label id="stake-label">Aposta</label>
                <div className="stepper" role="group" aria-labelledby="stake-label">
                  <button type="button" aria-label="Diminuir aposta" disabled={!ready || running || stakeIndex === 0} onClick={() => setStakeIndex(stakeIndex - 1)}><Minus size={17} /></button>
                  <span>{stake} <small>fichas</small></span>
                  <button type="button" aria-label="Aumentar aposta" disabled={!ready || running || stakeIndex === stakes.length - 1} onClick={() => setStakeIndex(stakeIndex + 1)}><Plus size={17} /></button>
                </div>
              </div>
              <button className="spin" type="button" disabled={!ready || running || balance < stake} onClick={play}><Sparkles size={20} aria-hidden="true" /> {running ? "Girando…" : "Girar rolos"}</button>
            </div>
            {ready && !running && balance < stake && <p className="insufficient">{balance < stakes[0] ? "Fichas insuficientes. Reinicie para jogar de novo." : "Fichas insuficientes para esta aposta. Diminua o valor."}</p>}
          </section>
          <aside className="paytable panel" aria-labelledby="pay-title">
            <div className="panel-title"><h2 id="pay-title"><Crown size={17} aria-hidden="true" /> Prêmios</h2></div>
            <p>Três símbolos iguais pagam o multiplicador abaixo.</p>
            <ul>
              {symbols.map(symbol => <li key={symbol.id}><span className={`mini ${symbol.id}`}><Emblem id={symbol.id} /></span><span>{symbol.name}</span><strong>{symbol.payout}×</strong></li>)}
              <li className="pair"><span className="mini"><Coins size={17} aria-hidden="true" /></span><span>Qualquer par</span><strong>2×</strong></li>
            </ul>
          </aside>
        </div>
        <footer><span><Coins size={15} aria-hidden="true" /> Fichas fictícias, sem valor monetário.</span><button type="button" disabled={running || !ready} onClick={() => dialog.current?.showModal()}><RotateCcw size={14} aria-hidden="true" /> Reiniciar sessão</button></footer>
      </main>
      <dialog ref={dialog} aria-labelledby="reset-title">
        <div className="dialog-top"><h2 id="reset-title">Reiniciar sessão?</h2><button type="button" aria-label="Fechar" onClick={() => dialog.current?.close()}><X size={21} /></button></div>
        <p>Seu saldo atual será substituído por 500 fichas.</p>
        <div className="dialog-actions"><button type="button" onClick={() => dialog.current?.close()}>Cancelar</button><button className="spin" type="button" onClick={reset}>Reiniciar</button></div>
      </dialog>
    </>
  );
}

