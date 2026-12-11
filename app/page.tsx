"use client";

import { CircleHelp, Coins, Crown, Flame, Gem, History, Leaf, Moon, RotateCcw, Sparkles, Wallet as WalletIcon, X } from "lucide-react";
import Club from "./club";
import { useCallback, useEffect, useRef, useState } from "react";
import { hitRate, initialReels, maxStake, minStake, rtp, startingBalance, symbols, validStake, type SymbolId, type Wallet } from "./slot";

const icons = { crown: Crown, gem: Gem, moon: Moon, flame: Flame, leaf: Leaf };
const quickStakes = [1_000, 10_000, 50_000, 100_000, maxStake];
const number = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const money = (value: number) => `US$ ${number.format(value)}`;
type ApiResponse = { wallet?: Wallet; error?: string };

function Emblem({ id }: { id: SymbolId }) {
  if (id === "tiger") return <span className="tiger-symbol" aria-hidden="true">🐯</span>;
  const Icon = icons[id];
  return <Icon aria-hidden="true" strokeWidth={1.45} />;
}

export default function Home(){return <Club slot={<Slot/>}/>;}
function Slot() {
  const [wallet, setWallet] = useState<Wallet>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"spin">();
  const [landings, setLandings] = useState<number[]>([]);
  const [amount, setAmount] = useState(String(minStake));
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"prizes" | "history">("prizes");
  const active = useRef(false);
  const rules = useRef<HTMLDialogElement>(null);

  const stake = Number(amount);
  const round = wallet?.rounds[0];
  const running = pending === "spin";
  const reels = round?.reels ?? initialReels;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/cassino", { cache: "no-store" });
      const data: ApiResponse = await response.json();
      if (!response.ok || !data.wallet) throw new Error(data.error ?? "Falha ao carregar a carteira.");
      setWallet(data.wallet);
    } catch (cause) {
      setWallet(undefined);
      setError(cause instanceof Error ? cause.message : "Falha ao carregar a carteira.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function act(action: "spin") {
    if (active.current || !wallet || (action === "spin" && (!validStake(stake) || stake > wallet.balance))) return;
    active.current = true;
    setLandings([]);
    setPending(action);
    setError("");
    try {
      const motion = action === "spin" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      const [response] = await Promise.all([
        fetch("/api/cassino", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, stake, revision: wallet.revision }),
        }),
        motion && new Promise(resolve => window.setTimeout(resolve, 650)),
      ]);
      const data: ApiResponse = await response.json();
      if (response.ok && data.wallet?.rounds[0] && motion) {
        const result = data.wallet.rounds[0];
        for (let index = 0; index < result.reels.length; index++) {
          if (index) await new Promise(resolve => window.setTimeout(resolve, 175));
          setLandings(previous => [...previous, symbols.findIndex(symbol => symbol.id === result.reels[index])]);
        }
        await new Promise(resolve => window.setTimeout(resolve, 175));
      }
      if (data.wallet) setWallet(data.wallet);
      if (!response.ok || !data.wallet) throw new Error(data.error ?? "Não foi possível concluir a solicitação.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha de conexão. Confira a carteira.");
    } finally {
      setPending(undefined);
      active.current = false;
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="top-inner">
          <div className="brand"><span className="brand-mark"><Flame size={20} aria-hidden="true" /></span><span>Verso Arcano<small>CLUBE DE JOGOS</small></span></div>
          <div className="top-actions">
            <button className="quiet" type="button" aria-label="Regras" onClick={() => rules.current?.showModal()}><CircleHelp size={17} /> <span>Regras</span></button>
            <div className="wallet"><WalletIcon size={19} aria-hidden="true" /><span><small>CARTEIRA FICTÍCIA</small><strong>{wallet ? money(wallet.balance) : "—"}</strong></span></div>
          </div>
        </div>
      </header>
      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow"><Sparkles size={15} aria-hidden="true" /> CASSINO DO RPG</p>
            <h1 id="hero-title">A Cova <span>do <em>Tigre</em></span></h1>
            <p>O caça-níquel da taverna. Aposte em dólares fictícios.</p>
          </div>
        </section>
        <div className="summary-bar">
          <div><span>APOSTA MÍNIMA</span><strong>{money(minStake)}</strong></div>
          <div><span>APOSTA MÁXIMA</span><strong>{money(maxStake)}</strong></div>
          <div><span>RTP TEÓRICO</span><strong>{percent.format(rtp)}</strong></div>
        </div>
        <div className="game-layout">
          <section className="machine panel" aria-labelledby="machine-title">
            <div className="panel-title"><h2 id="machine-title"><Sparkles size={17} aria-hidden="true" /> Caça-níquel</h2><span>3 ROLOS</span></div>
            <div className={`reels${running ? " rolling" : ""}${!running && round?.prize ? " won" : ""}`} aria-label="Resultado dos rolos" aria-busy={running}>
              {reels.map((previous, index) => {
                const landing = running ? landings[index] : undefined;
                const id = landing !== undefined ? symbols[landing].id : previous;
                const cycling = running && landing === undefined;
                const strip = [...symbols.slice(index), ...symbols.slice(0, index)];
                return <div className={`reel ${id}${cycling ? " cycling" : ""}${landing !== undefined ? " landed" : ""}`} key={index}>
                  {cycling ? <div className="reel-strip" aria-hidden="true">
                    {[...strip, strip[0]].map((symbol, position) => <span className={`reel-cell ${symbol.id}`} key={position}><Emblem id={symbol.id}/></span>)}
                  </div> : <div className="reel-face"><Emblem id={id}/><span className="sr-only">{symbols.find(symbol => symbol.id === id)?.name}</span></div>}
                </div>;
              })}
            </div>
            <p className={`result${!running && round?.prize ? " result-win" : ""}`} role="status">
              {running ? "Os rolos estão girando…" : round
                ? round.prize ? `Prêmio: ${money(round.prize)} · ${round.multiplier}×` : "Sem prêmio na última rodada."
                : "Escolha o valor da aposta e gire os rolos."}
            </p>
            <form onSubmit={event => { event.preventDefault(); void act("spin"); }}>
              <div className="controls">
                <div className="stake">
                  <label htmlFor="stake">Valor da aposta</label>
                  <div className="amount"><span aria-hidden="true">US$</span><input id="stake" inputMode="numeric" value={amount} disabled={!!pending} onChange={event => setAmount(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))} /></div>
                </div>
                <button className="spin" type="submit" disabled={!wallet || loading || !!pending || !validStake(stake) || stake > wallet.balance}><Sparkles size={20} aria-hidden="true" /> {running ? "Girando…" : "Girar rolos"}</button>
              </div>
              <div className="quick-stakes" role="group" aria-label="Valores rápidos">
                {quickStakes.map(value => <button type="button" key={value} disabled={!!pending} aria-pressed={stake === value} onClick={() => setAmount(String(value))}>{value === maxStake ? "Máx." : `${value / 1000} mil`}</button>)}
              </div>
            </form>
            {loading && <p className="insufficient" role="status">Carregando carteira…</p>}
            {error && <div className="inline-error" role="alert"><span>{error}</span><button type="button" disabled={loading || !!pending} onClick={() => void refresh()}>Atualizar carteira</button></div>}
            {!error && wallet && validStake(stake) && stake > wallet.balance && <p className="insufficient">Saldo insuficiente para esta aposta.</p>}
          </section>
          <aside className="paytable panel" aria-label="Prêmios e atividade">
            <div className="side-switch" role="group" aria-label="Exibir">
              <button type="button" aria-pressed={mode === "prizes"} onClick={() => setMode("prizes")}><Crown size={16} /> Prêmios</button>
              <button type="button" aria-pressed={mode === "history"} onClick={() => setMode("history")}><History size={16} /> Rodadas</button>
            </div>
            {mode === "prizes" ? <>
              <p>Três iguais pagam a tabela abaixo. Pares de Lua ou Chama pagam 2×.</p>
              <ul>
                {symbols.map(symbol => <li key={symbol.id}><span className={`mini ${symbol.id}`}><Emblem id={symbol.id} /></span><span>{symbol.name}</span><strong>{symbol.payout}×</strong></li>)}
              </ul>
            </> : wallet?.rounds.length ? (
              <ol className="round-history">{wallet.rounds.map(item => <li key={item.id}><span>{money(item.stake)}<small>apostados</small></span><strong>{item.prize ? `+${money(item.prize)}` : "Sem prêmio"}</strong></li>)}</ol>
            ) : <p>Suas últimas rodadas aparecem aqui.</p>}
          </aside>
        </div>
        <footer><span><Coins size={15} aria-hidden="true" /> Dólares fictícios do RPG, sem valor monetário.</span></footer>
      </main>
      <dialog ref={rules} aria-labelledby="rules-title">
        <div className="dialog-top"><h2 id="rules-title">Regras da Cova</h2><button type="button" aria-label="Fechar" onClick={() => rules.current?.close()}><X size={21} /></button></div>
        <p>A aposta é descontada antes do pagamento. O sorteio é feito no servidor e cada um dos três rolos é independente.</p>
        <p>O jogo tem retorno teórico de {percent.format(rtp)} no longo prazo e chance de prêmio de {percent.format(hitRate)} por rodada. Três Tigres pagam 450×.</p>
        <p>A carteira é salva no Firebase e vinculada à sua conta. Ela começa com {money(startingBalance)} fictícios.</p>
      </dialog>

    </>
  );
}
