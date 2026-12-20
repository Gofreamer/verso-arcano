"use client";

import { ArrowDownToLine, CircleHelp, PlaneTakeoff, Radar, RotateCw, Ticket } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { maxStake, minStake } from "./slot";
import { growth, type FlightView as Flight } from "./voo-engine";
import "./voo.css";

type FlightView = { balance: number; serverNow: number; flight: Flight | null; minStake?: number; maxStake?: number };
type Start = { action: "start"; id: string; previousId: string | null; stake: number };
type Command = Start | { action: "cashout"; id: string };
type Reading = { serverNow: number; received: number; flight: Flight | null };
type Watch = { id: string; phase: "waiting" | "flying" };
const estimatedNow = (reading: Reading, at: number) => reading.serverNow + Math.max(0, at - reading.received);
const currency = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const multiple = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amount = (value: number) => currency.format(value) + (value === 1 ? " ficha" : " fichas");
const factor = (value: number) => multiple.format(value) + "×";
const active = (flight: Flight | null) => flight?.phase === "waiting" || flight?.phase === "flying";

function isView(data: unknown): data is FlightView {
  return !!data && typeof data === "object" && "flight" in data && "serverNow" in data && "balance" in data;
}

async function request(command?: Command, signal?: AbortSignal, watch?: Watch) {
  const path = watch ? "/api/voo?" + new URLSearchParams({ watch: watch.id, phase: watch.phase }) : "/api/voo";
  const res = await fetch(path, {
    method: command ? "POST" : "GET", cache: "no-store", signal,
    headers: command ? { "content-type": "application/json" } : undefined,
    body: command ? JSON.stringify(command) : undefined,
  });
  const data = await res.json();
  return { uncertain: res.status >= 500, view: isView(data) ? data : null, error: res.ok ? "" : typeof data?.error === "string" ? data.error : "A torre de controle não respondeu." };
}

function FlightStage({ phase, elapsed, multiplier, countdown, frozen }: {
  phase: "idle" | Flight["phase"]; elapsed: number; multiplier: number; countdown: number; frozen: boolean;
}) {
  const uid = useId().replace(/[^a-z0-9_-]/gi, "");
  const fraction = 1 - Math.exp(-elapsed / 11000);
  const x = 7 + 81 * fraction;
  const y = 83 - 65 * fraction ** 1.68;
  const route = `M 7 83 C ${7 + (x - 7) * .48} 83 ${x - (x - 7) * .24} ${y + (83 - y) * .55} ${x} ${y}`;
  const terminal = phase === "crashed" || phase === "cashed";
  const labels = { idle: "Pronto para decolar", waiting: "Preparando decolagem", flying: "Em voo", crashed: "Voo encerrado", cashed: "Retirada confirmada" };
  return <div className={`voo-stage is-${phase}${frozen ? " is-frozen" : ""}`}>
    <svg className="voo-scenery" viewBox="0 0 800 360" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={uid + "sky"} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#101923"/><stop offset=".7" stopColor="#38252a"/><stop offset="1" stopColor="#754630"/>
        </linearGradient>
        <radialGradient id={uid + "sun"}><stop stopColor="#fbba70" stopOpacity=".7"/><stop offset="1" stopColor="#cb6942" stopOpacity="0"/></radialGradient>
      </defs>
      <path fill={`url(#${uid}sky)`} d="M0 0H800V360H0Z"/>
      <ellipse cx="630" cy="236" rx="258" ry="158" fill={`url(#${uid}sun)`}/>
      <circle cx="651" cy="222" r="59" fill="#eca45e" opacity=".32"/>
      <path d="M0 275L75 236L146 265L222 226L318 280L397 254L477 275L541 241L623 281L752 231L800 257V360H0Z" fill="#18242c" opacity=".9"/>
      <path d="M0 299L138 279L221 302L312 283L418 309L585 264L689 303L800 280V360H0Z" fill="#101c23"/>
      <path d="M0 330L800 311V360H0Z" fill="#0c151b"/>
      <path d="M0 345L800 323" stroke="#c09163" strokeDasharray="32 30" opacity=".44"/>
      <path d="M0 317L156 317V250L118 224H52L0 261Z" fill="#0c151b"/>
      <path d="M18 316V264L57 241H115L140 258V316M24 284H133" fill="none" stroke="#7a5e4b" opacity=".46"/>
      <path d="M49 315V270H119V315" fill="#ba795224" stroke="#9b745655"/>
      <path d="M693 308V247H677V235H698L707 204L715 235H737V247H720V307" fill="#0d181f"/>
      <path d="M679 242H734M707 207V198" stroke="#ba8b605f" strokeWidth="2"/>
      <path d="M91 88h64m-41 7h85m215-45h124m10 8h36m124 78h44" stroke="#ebd2a7" opacity=".13"/>
      <g fill="#f5c7a9" opacity=".54">
        <circle cx="66" cy="48" r="1"/><circle cx="213" cy="57" r="1.4"/><circle cx="303" cy="29" r="1"/>
        <circle cx="496" cy="106" r="1.5"/><circle cx="584" cy="35" r="1"/><circle cx="736" cy="43" r="1.2"/>
      </g>
    </svg>
    <svg className="voo-trace" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id={uid + "trace"} x1="0" x2="0" y1="0" y2="1"><stop stopColor="currentColor" stopOpacity=".26"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
      <path d="M7 23H94M7 43H94M7 63H94M7 83H94M7 23V83" stroke="#ecd0a5" strokeWidth="1" opacity=".17" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" fill="none"/>
      {elapsed > 0 && <>
        <path d={`${route} L ${x} 83 Z`} fill={`url(#${uid}trace)`}/>
        <path d={route} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
      </>}
    </svg>
    <div className="voo-stage-top"><span><i/> {frozen ? "Confirmando retirada" : labels[phase]}</span><span>TORRE 01</span></div>
    <div className="voo-displays">
      <div className="voo-display-label">{phase === "waiting" && countdown > 0 ? "Decolagem em" : terminal ? "Multiplicador final" : "Multiplicador"}</div>
      <strong className="voo-multiple" aria-live="off">{phase === "waiting" && countdown > 0 ? Math.ceil(countdown / 1000) : factor(multiplier)}</strong>
    </div>
    <svg className="voo-aircraft" style={{ left: x + "%", top: y + "%", "--voo-pitch": phase === "idle" || phase === "waiting" ? "-2deg" : phase === "crashed" ? "9deg" : "-14deg" } as React.CSSProperties}
      viewBox="0 0 118 64" aria-hidden="true">
      <path d="M14 35L3 22L13 20L28 31L47 29L37 10L49 7L72 28L93 27Q108 27 115 34Q112 43 96 45L67 44L46 61L35 60L45 43L27 42L15 50H6L13 40Z"
        fill="#edb563" stroke="#492a25" strokeWidth="2" strokeLinejoin="round"/>
      <path fill="#be5b36" d="M18 37L102 34L110 36Q107 41 95 42L26 40Z"/>
      <path fill="#582e2b" d="M39 11L44 9L62 27L55 28ZM66 44L58 44L43 58L49 55ZM10 24L15 23L23 30L19 30Z"/>
      <path d="M95 29Q104 30 109 33L94 34L90 31Z" fill="#2a4149" stroke="#ffdfa0" strokeWidth=".8"/>
      <path d="M75 33h5m-12 0h3m-10 0h3" stroke="#39505a" strokeWidth="2" strokeLinecap="round"/>
      <path d="M104 46l-13 3m-33 1l-10 6" stroke="#0d181e" strokeWidth="1.5" strokeLinecap="round" opacity=".66"/>
    </svg>
    <span className="voo-stage-index" aria-hidden="true">HANGAR DO TIGRE</span>
  </div>;
}

export default function Voo({ balance, onBalance }: { balance?: number; onBalance: (balance: number) => void }) {
  const [sync, setSync] = useState<Reading | null>(null);
  const [digits, setDigits] = useState(String(minStake));
  const [clock, setClock] = useState(0);
  const [funds, setFunds] = useState<number>();
  const [limits, setLimits] = useState({ min: minStake, max: maxStake });
  const [busy, setBusy] = useState(false);
  const [frozen, setFrozen] = useState<{ elapsed: number; multiplier: number } | null>(null);
  const [connected, setConnected] = useState(true);
  const [visible, setVisible] = useState(true);
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState<Command | null>(null);
  const [help, setHelp] = useState(false);
  const mounted = useRef(false);
  const locked = useRef(false);
  const revision = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const tracking = useRef<AbortController | null>(null);
  const clockSample = useRef({ halfTrip: 0, measured: false });
  const newestReply = useRef(-Infinity);
  const reportBalance = useRef(onBalance);
  const flight = sync?.flight ?? null;
  const serverPhase = flight?.phase;
  const flightId = flight?.id;
  const eligible = active(flight);
  const now = sync ? estimatedNow(sync, clock) : 0;
  // Takeoff is public and deterministic. The end of flight is never guessed locally.
  const phase = flight && serverPhase === "waiting" && now >= flight.startsAt ? "flying" : serverPhase ?? "idle";
  const countdown = flight && phase === "waiting" ? Math.max(0, flight.startsAt - now) : 0;
  const elapsed = frozen?.elapsed ?? (flight ? Math.max(0, (eligible ? now : flight.endedAt ?? flight.startsAt) - flight.startsAt) : 0);
  const multiplier = frozen?.multiplier ?? (eligible && phase === "flying"
    ? Math.max(flight!.multiplier, growth(elapsed)) : flight?.multiplier ?? 1);
  const stake = /^\d+$/.test(digits) ? Number(digits) : NaN;
  const available = funds ?? balance ?? 0;
  const validAmount = Number.isSafeInteger(stake) && stake >= limits.min && stake <= limits.max && stake <= available;

  useEffect(() => { reportBalance.current = onBalance; }, [onBalance]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revision.current++;
      const controller = pending.current;
      pending.current = null;
      controller?.abort();
      tracking.current?.abort();
    };
  }, []);
  const accept = useCallback((view: FlightView, sent?: number) => {
    // Ordinary GET/POST samples can approximate one-way transit. Waiting on a watch is not RTT.
    if (view.serverNow < newestReply.current) return;
    newestReply.current = view.serverNow;
    const received = performance.now();
    if (sent !== undefined) {
      const half = Math.min(125, Math.max(0, (received - sent) / 2));
      const previous = clockSample.current;
      clockSample.current = { measured: true, halfTrip: previous.measured ? Math.min(previous.halfTrip, half) : half };
    }
    setClock(received);
    setSync({ serverNow: view.serverNow + clockSample.current.halfTrip, received, flight: view.flight });
    setConnected(true);
    setRetry(previous => previous && view.flight?.id === previous.id &&
      (previous.action === "start" || !active(view.flight)) ? null : previous);
    setFunds(view.balance);
    setLimits(current => {
      const min = view.minStake ?? current.min, max = view.maxStake ?? current.max;
      return min === current.min && max === current.max ? current : {min, max};
    });
    reportBalance.current(view.balance);
  }, []);
  const poll = useCallback(async (showError = false) => {
    if (locked.current || pending.current) return;
    const token = revision.current;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 4500);
    const sent = performance.now();
    try {
      const { view, error } = await request(undefined, controller.signal);
      if (!mounted.current || token !== revision.current) return;
      if (view) {
        accept(view, sent);
        if (showError) setNotice(error);
      } else if (showError) setNotice(error || "Não deu para sincronizar o hangar.");
    } catch {
      if (showError && mounted.current && token === revision.current) setNotice("Não deu para sincronizar o hangar.");
    } finally {
      if (pending.current === controller) pending.current = null;
      window.clearTimeout(timeout);
    }
  }, [accept]);
  useEffect(() => {
    void poll(true);
    const resume = () => {
      const inView = document.visibilityState === "visible";
      setVisible(inView);
      if (inView) {
        setClock(performance.now());
        void poll(true);
      }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
    };
  }, [poll]);
  useEffect(() => {
    if (!flightId || (serverPhase !== "waiting" && serverPhase !== "flying") || busy || !visible) return;
    let stopped = false;
    let retryTimer = 0;
    let controller: AbortController | undefined;
    const follow = async () => {
      if (stopped || locked.current) return;
      const token = revision.current;
      const current = new AbortController();
      tracking.current = controller = current;
      const sent = performance.now();
      const timeout = window.setTimeout(() => current.abort(), 38000);
      let failed = true;
      try {
        const { view, error } = await request(undefined, current.signal, { id: flightId, phase: serverPhase });
        if (stopped || token !== revision.current) return;
        if (view && !error) {
          failed = false;
          accept(view);
          if (view.flight?.id !== flightId || view.flight?.phase !== serverPhase) return;
        }
      } catch { /* transient watch interruption; reconnect below */ }
      finally {
        window.clearTimeout(timeout);
        if (tracking.current === current) tracking.current = null;
      }
      if (!stopped && token === revision.current) {
        if (failed) setConnected(false);
        // Protect against an unexpectedly immediate reply from an older backend as well as network errors.
        retryTimer = window.setTimeout(() => void follow(), failed ? 300 : Math.max(0, 120 - (performance.now() - sent)));
      }
    };
    void follow();
    return () => { stopped = true; window.clearTimeout(retryTimer); controller?.abort(); };
  }, [accept, busy, flightId, serverPhase, visible]);
  useEffect(() => {
    if (!eligible || !visible || frozen) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = -Infinity;
    const at = flight && sync && serverPhase === "waiting" ? sync.received + flight.startsAt - sync.serverNow : -Infinity;
    const tick = (time: number) => {
      if (time - last >= (reduced ? 115 : 15) || (last < at && time >= at)) {
        last = time;
        setClock(time);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // RAF can be throttled by a compositor. Use the public deadline independently.
    const takeoff = Number.isFinite(at) && at > performance.now()
      ? window.setTimeout(() => setClock(Math.max(at, performance.now())), Math.ceil(at - performance.now()))
      : undefined;
    return () => { cancelAnimationFrame(frame); window.clearTimeout(takeoff); };
  }, [eligible, flight, frozen, serverPhase, sync, visible]);

  async function submit(command: Command) {
    if (locked.current) return;
    locked.current = true;
    const token = ++revision.current;
    pending.current?.abort();
    tracking.current?.abort();
    if (command.action === "cashout" && sync && flight && flight.id === command.id) {
      const atClick = Math.max(elapsed, estimatedNow(sync, performance.now()) - flight.startsAt);
      setFrozen({ elapsed: atClick, multiplier: Math.max(multiplier, growth(atClick)) });
    }
    setBusy(true);
    setNotice("");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 7500);
    const sent = performance.now();
    let reconcile = true;
    try {
      const { view, error, uncertain } = await request(command, controller.signal);
      if (!mounted.current || token !== revision.current) return;
      if (view) accept(view, sent);
      reconcile = !view || uncertain;
      if (command.action === "start" && view?.flight?.id === command.id &&
          window.matchMedia("(max-width: 720px)").matches) {
        // Keep the scene in view after tapping the entry form further down the mobile page.
        window.requestAnimationFrame(() => window.scrollTo(0, 0));
      }
      const confirmed = view?.flight?.id === command.id &&
        (command.action === "start" || !active(view.flight));
      if (!confirmed && (uncertain || (!view && !error))) {
        setRetry(command);
        setNotice("A torre não confirmou. Estamos conferindo antes de tentar de novo.");
      } else {
        setRetry(null);
        if (error) setNotice(error);
      }
    } catch {
      if (!mounted.current || token !== revision.current) return;
      setRetry(command);
      setNotice("Conexão interrompida. Estamos conferindo se a ação foi registrada.");
    } finally {
      window.clearTimeout(timeout);
      locked.current = false;
      if (mounted.current && token === revision.current) {
        setFrozen(null);
        setBusy(false);
        if (reconcile) void poll();
      }
    }
  }
  const connectionLate = eligible && !connected;
  const status = frozen ? "Confirmando retirada com a torre…"
    : busy ? "Confirmando com a torre…"
    : connectionLate ? "Reconectando ao voo…"
    : phase === "waiting" ? "Preparando para decolar"
    : phase === "flying" ? "Voo em andamento"
    : phase === "cashed" ? "Retirada confirmada"
    : phase === "crashed" ? "Fim do voo, sem retirada"
    : sync ? "Hangar pronto" : "Sincronizando com a torre…";
  const formFault = digits && (!Number.isSafeInteger(stake) || stake < limits.min || stake > limits.max)
    ? `Informe entre ${currency.format(limits.min)} e ${currency.format(limits.max)} fichas inteiras.`
    : digits && stake > available ? "Saldo fictício insuficiente." : "";
  return <section className={`voo-layout${eligible ? " voo-in-flight" : ""}`} aria-label="Aviãozinho da Cova">
    <div className="voo-board">
      <header className="voo-heading">
        <div><p className="voo-kicker"><Radar size={15} aria-hidden="true"/> OPERAÇÃO COVA • 01</p><h1>Aviãozinho</h1></div>
        <button type="button" className="voo-help" aria-expanded={help} aria-controls="voo-help" onClick={() => setHelp(open => !open)}><CircleHelp size={17} aria-hidden="true"/> Como jogar</button>
      </header>
      {help && <p className="voo-help-copy" id="voo-help">Escolha a entrada e espere o avião decolar. O multiplicador sobe enquanto ele estiver no ar. Retire antes do fim do voo: a torre confirma a retirada e calcula o retorno. Se o voo acabar antes, a entrada é perdida.</p>}
      <FlightStage phase={phase} elapsed={elapsed} multiplier={multiplier} countdown={countdown} frozen={!!frozen}/>
      <p className="voo-board-note">Partida individual. As fichas são fictícias, sem valor monetário.</p>
    </div>
    <aside className="voo-controls" aria-label="Controles do aviãozinho">
      <header><span className="voo-kicker"><Ticket size={15} aria-hidden="true"/> BILHETE DE VOO</span><h2>Seu voo</h2></header>
      <div className="voo-status" data-tone={phase} role="status"><strong>{status}</strong>
        {phase === "cashed" && flight && <span>{amount(flight.payout)} creditadas a {factor(flight.multiplier)}.</span>}
        {phase === "crashed" && flight && <span>Terminou em {factor(flight.multiplier)}. Nenhuma ficha retornou.</span>}
        {eligible && <span>Entrada: {amount(flight!.stake)}.</span>}
      </div>
      {notice && <p role="status" className="voo-notice">{notice}</p>}
      {eligible ? <div className="voo-actions">
        {phase === "flying" && <small className="voo-live-hint">O valor final depende da confirmação da torre.</small>}
        <button className="voo-primary" type="button" disabled={phase !== "flying" || busy} onClick={() => flight && void submit({ action: "cashout", id: flight.id })}>
          <ArrowDownToLine size={19} aria-hidden="true"/> {busy ? "Confirmando retirada…" : phase === "waiting" ? "Aguardando decolagem" : retry?.action === "cashout" ? "Tentar retirada novamente" : "Retirar agora"}
        </button>
      </div> : <form className="voo-actions" onSubmit={event => {
        event.preventDefault();
        if (!sync || busy) return;
        if (retry?.action === "start") { void submit(retry); return; }
        if (!validAmount) return;
        void submit({ action: "start", id: crypto.randomUUID(), previousId: flight?.id ?? null, stake });
      }}>
        <label htmlFor="voo-stake">Fichas de entrada</label>
        <input id="voo-stake" type="text" inputMode="numeric" pattern="[0-9]+" autoComplete="off" value={retry?.action === "start" ? String(retry.stake) : digits}
          aria-describedby="voo-balance" disabled={busy || retry?.action === "start"} onChange={event => setDigits(event.target.value.replace(/\D/g, ""))}/>
        <small id="voo-balance">Saldo fictício: {amount(available)}</small>
        {!retry && formFault && <p className="voo-notice">{formFault}</p>}
        <button className="voo-primary" type="submit" disabled={busy || !sync || (retry?.action !== "start" && !validAmount)}>
          <PlaneTakeoff size={19} aria-hidden="true"/> {busy ? "Confirmando…" : retry?.action === "start" ? "Tentar confirmar voo" : flight ? "Iniciar novo voo" : "Iniciar voo"}
        </button>
      </form>}
      {(!sync || notice || connectionLate) && <button className="voo-refresh" type="button" disabled={busy} onClick={() => void poll(true)}><RotateCw size={15} aria-hidden="true"/> Atualizar rodada</button>}
    </aside>
  </section>;
}
