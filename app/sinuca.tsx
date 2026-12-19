"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { AudioLines, CircleHelp, Crosshair, Medal, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { aimGuide, chooseBotShot, newMatch, playShot, POCKETS, RADIUS, TABLE_H, TABLE_W } from "./sinuca-engine";
import type { Ball, Match, Replay, ReplayEvent, Shot } from "./sinuca-engine";
import { LEGACY_ENTRY, minStake, maxStake, poolPayout } from "./sinuca-stakes";
import "./sinuca.css";

type ServerGame = { entry?: number; id: string; revision: number; match: Match; payout: number };
type Reply = { game: ServerGame | null; balance: number; replay?: Replay; error?: string };
type Effect = { ball:Ball; x: number; y: number; id: number; serial: number };
const SINK_MS = 205;
class PoolConflict extends Error {}
const COLORS = ["#f9f1d9","#ecc33a","#4871d1","#cf463b","#984cad","#f48b30","#309261","#822a37","#141823","#ecc33a","#4871d1","#cf463b","#984cad","#f48b30","#309261","#822a37"];
const amount = (value: number) => "US$ " + value.toLocaleString("pt-BR");
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const remaining = (game: Match, stripe: boolean) => game.balls.filter(({id}) => stripe ? id >= 9 : id > 0 && id < 8);
function shotAngle(game: Match) {
  const cue = game.balls.find(ball => ball.id === 0);
  if (!cue) return 0;
  if (game.shots===0) {
    const lead = game.balls.filter(ball=>ball.id!==0).sort((a,b)=>a.x-b.x)[0];
    if(lead) return Math.atan2(lead.y-cue.y,lead.x-cue.x);
  }
  const targets = remaining(game, false);
  const target = (targets.length ? targets : game.balls.filter(ball => ball.id === 8))
    .sort((a,b) => Math.hypot(a.x-cue.x,a.y-cue.y)-Math.hypot(b.x-cue.x,b.y-cue.y))[0];
  return target ? Math.atan2(target.y-cue.y,target.x-cue.x) : 0;
}
async function request(body?: object, signal?: AbortSignal): Promise<Reply> {
  const res = await fetch("/api/sinuca", {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json() as Reply;
  if (res.status===409) throw new PoolConflict(data.error ?? "A mesa mudou. Confira o estado atualizado.");
  if (!res.ok) throw new Error(data.error ?? "A mesa não respondeu.");
  return data;
}
function BallMark({ball, ballGlow}: {ball: Ball; ballGlow: string}) {
  const color = COLORS[ball.id];
  const stripe = ball.id > 8;
  return <g transform={`translate(${ball.x} ${ball.y})`}>
    <ellipse cx={1.8} cy={4} rx={RADIUS+2} ry={RADIUS} fill="#020907" opacity=".50"/>
    <circle r={RADIUS} fill={stripe ? "#eee6d1" : color} stroke="#181613" strokeWidth=".55"/>
    {stripe && <path d={`M ${-RADIUS*.9} ${-RADIUS*.44} H ${RADIUS*.9} A ${RADIUS} ${RADIUS} 0 0 1 ${RADIUS*.9} ${RADIUS*.44} H ${-RADIUS*.9} A ${RADIUS} ${RADIUS} 0 0 1 ${-RADIUS*.9} ${-RADIUS*.44} Z`} fill={color}/>}
    <circle r={RADIUS} fill={`url(#${ballGlow})`}/>
    {ball.id !== 0 && <><circle r={RADIUS*.49} fill="#f7f0da"/><text y=".5" dominantBaseline="central" textAnchor="middle" fill="#1a1917" fontSize={RADIUS*.65} fontWeight="800">{ball.id}</text></>}
  </g>;
}
export default function Sinuca({balance,onBalance}: {balance?:number;onBalance:(balance:number)=>void}) {
  const [mode,setMode] = useState<"practice"|"challenge">("practice");
  const [practice,setPractice] = useState<Match>(()=>newMatch(72));
  const [server,setServer] = useState<ServerGame|null>(null);
  const [digits,setDigits] = useState(String(minStake));
  const editing = !server || !!server.match.winner;
  const entry = editing ? (/^\d+$/.test(digits)?Number(digits):NaN) : server.entry ?? LEGACY_ENTRY;
  const valid = Number.isInteger(entry) && entry >= minStake && entry <= maxStake;
  const affordable = valid && entry <= (balance ?? 0);
  const [ready,setReady] = useState(false);
  const [angle,setAngle] = useState(()=>shotAngle(practice));
  const [power,setPower] = useState(.95);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [pose,setPose] = useState<{shot:Shot;offset:number;side:"player"|"bot";origin?:Ball}|null>(null);
  const [visible,setVisible] = useState<Ball[]|null>(null);
  const [effects,setEffects] = useState<Effect[]>([]);
  const [sound,setSound] = useState(false);
  const [showRetire,setShowRetire] = useState(false);
  const table = useRef<SVGSVGElement>(null);
  const running = useRef(false);
  const pendingStart = useRef<string|null>(null);
  const live = useRef(false);
  const frame = useRef(0);
  const visualWait = useRef<(() => void)|null>(null);
  const seq = useRef(0);
  const lastClack = useRef(-999);
  const audio = useRef<AudioContext|null>(null);
  const soundRef = useRef(false);
  const onBalanceRef = useRef(onBalance);
  const prefix = useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const id = (name:string)=>prefix+"-"+name;
  const game = mode === "practice" ? practice : server?.match;
  const balls = visible ?? game?.balls ?? practice.balls;
  const white = balls.find(ball => ball.id === 0);
  const canPlay = !!game && (mode==="practice" || ready) && !game.winner && game.turn === "player" && !busy;
  const canAim = canPlay && !!white;
  const muted = !sound;
  const aim = pose?.shot.angle ?? angle;
  const guide = canAim ? aimGuide(game, angle) : null;
  const cueOrigin = pose?.origin ?? white;
  const cueVisible = cueOrigin && (canAim || !!pose);
  useEffect(()=>{onBalanceRef.current=onBalance;},[onBalance]);
  useEffect(()=>{
    live.current=true;
    return ()=>{
      live.current=false;
      cancelAnimationFrame(frame.current);
      visualWait.current?.();
      visualWait.current=null;
      void audio.current?.close().catch(()=>{});
      audio.current=null;
    };
  },[]);
  const load = useCallback(async (signal?: AbortSignal, quiet=false) => {
    try {
      const data = await request(undefined,signal);
      if (signal?.aborted || !live.current) return false;
      setServer(data.game);
      if (data.game?.id === pendingStart.current) pendingStart.current = null;
      if (!quiet) setError("");
      if (Number.isFinite(data.balance)) onBalanceRef.current(data.balance);
      setReady(true);
      return true;
    } catch (e) {
      if (!quiet && !signal?.aborted && live.current) setError(e instanceof Error ? e.message : "Não foi possível retomar a mesa.");
      return false;
    }
  },[]);
  function toggleSound() {
    const next = !soundRef.current;
    soundRef.current=next;
    setSound(next);
    if (next && typeof AudioContext !== "undefined") {
      try { audio.current ??= new AudioContext(); void audio.current.resume().catch(()=>{}); } catch { /* audio optional */ }
    }
  }
  const playSound = useCallback((kind:"cue"|"collision"|"rail"|"pocket"|"win",strength=.62) => {
    const ctx = audio.current;
    if (!ctx || !soundRef.current || ctx.state !== "running") return;
    const impact = clamp(strength, .04, 1);
    const tune = kind === "cue" ? [184+impact*54, 420] : kind === "collision" ? [220+impact*120, 510] :
      kind === "rail" ? [86+impact*36] : kind === "pocket" ? [133,83] : [392,494,587];
    tune.forEach((freq,index)=>{
      const osc=ctx.createOscillator(), gain=ctx.createGain();
      const duration = kind === "win" ? .22 : kind === "pocket" ? .109 : kind==="rail" ? .065 : index===0 ? .031 : .018;
      const peak = kind === "collision" ? (.013 + impact*.06) : kind==="rail" ? (.016 + impact*.049) :
        kind==="cue" ? (.027 + impact*.062) : kind==="pocket" ? .092 : .066;
      const when = ctx.currentTime + index * (kind === "win" ? .086 : kind==="pocket" ? .034 : .0016);
      osc.type = kind === "win" || kind==="rail" ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq,when);
      osc.frequency.exponentialRampToValueAtTime(freq*.61,when+duration);
      gain.gain.setValueAtTime(0.0001,when);
      gain.gain.exponentialRampToValueAtTime(peak*(index===0||kind==="win"?1:.32),when+.0028);
      gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(when); osc.stop(when+duration+.01);
      osc.onended=()=>{osc.disconnect();gain.disconnect();};
    });
  },[]);

  const animate = useCallback(async (replay: Replay, before: Ball[], result: Match, pulled:boolean) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setVisible(before);
    setEffects([]);
    if(reduce){
      playSound("cue",replay.shot.power);
      if(replay.potted.length)playSound("pocket");
      if(result.winner==="player")playSound("win");
      return;
    }
    const duration=replay.side==="bot"?440:pulled?105:232;
    const reach=8+replay.shot.power*48;
    const initial=pulled?reach:8;
    const start=performance.now();
    await new Promise<void>(resolve=>{
      visualWait.current=resolve;
      const stroke=(now:number)=>{
        const t=clamp((now-start)/duration,0,1);
        const offset=t<.62 ? initial+(reach+12-initial)*Math.sin(t/.62*Math.PI/2)
          : (reach+12)*(1-((t-.62)/.38)**2);
        setPose({shot:replay.shot,side:replay.side,offset});
        if(t<1)frame.current=requestAnimationFrame(stroke);
        else {visualWait.current=null;resolve();}
      };
      stroke(start);
    });
    if (!live.current) return;
    // The last engine frame is the settled match, which can include a ball
    // re-spotted after a foul. Do not tween that position across the cloth.
    const frames = replay.frames.length > 1 ? replay.frames.slice(0,-1) : [before];
    const interval = replay.frameMs && replay.frameMs >= 8 && replay.frameMs <= 200
      ? replay.frameMs : 32;
    const events = replay.events;
    const cueStart = before.find(ball=>ball.id===0);
    const endMs = (frames.length-1)*interval;
    const pottedIds = new Set(replay.potted);
    const pocketEventByBall = new Map((events??[]).filter(event=>event.kind==="pocket").map(event=>[event.ballId,event]));
    const pocketOf = (ball: Ball) => {
      const event = pocketEventByBall.get(ball.id);
      if(event?.pocket!==undefined && POCKETS[event.pocket]) return POCKETS[event.pocket];
      return POCKETS.reduce((a,b)=>Math.hypot(b.x-ball.x,b.y-ball.y)<Math.hypot(a.x-ball.x,a.y-ball.y)?b:a);
    };
    const mouthFrom = (ball: Ball, t: number) => {
      const pocket = pocketOf(ball);
      return {...ball,x:ball.x+(pocket.x-ball.x)*.31*t,y:ball.y+(pocket.y-ball.y)*.31*t};
    };
    let from:number|undefined, last=0, eventIndex=0, lastDrop=-Infinity, followThrough=true;
    let playedPocketWallTime=-Infinity;
    const pocketed=new Set<number>();
    lastClack.current=-999;
    await new Promise<void>(resolve=>{
      visualWait.current=resolve;
      const tick=(now:number)=>{
        if(!live.current){visualWait.current=null;resolve();return;}
        if(from===undefined){from=now;playSound("cue",replay.shot.power);}
        const elapsed=now-from;
        const position=elapsed/interval;
        const index=Math.min(frames.length-1,Math.floor(position));
        const base=frames[index];
        const next=frames[Math.min(index+1,frames.length-1)];
        const t=clamp(position-index,0,1);

        // Keep the cue at the strike point for the brief follow-through;
        // anchoring it to the moving white ball makes it appear to chase.
        if(followThrough && cueStart && elapsed<105){
          const u=elapsed/105;
          setPose({shot:replay.shot,side:replay.side,origin:cueStart,offset:-9*Math.sin(Math.PI*u)});
        } else if(followThrough){followThrough=false;setPose(null);}

        if(events) {
          // After a background tab resumes, coalesce missed clicks rather than
          // playing the whole rack as one burst at the resumed frame.
          let clack:ReplayEvent|undefined, pocket:ReplayEvent|undefined;
          while(eventIndex<events.length && events[eventIndex].timeMs<=elapsed){
            const event=events[eventIndex++];
            if(elapsed-event.timeMs>130)continue;
            if(event.kind==="pocket")pocket=event;
            else if(!clack||event.strength>clack.strength)clack=event;
          }
          if(clack && now-lastClack.current>38){
            lastClack.current=now;playSound(clack.kind==="rail"?"rail":"collision",clack.strength);
          }
          if(pocket && now-playedPocketWallTime>52){
            playedPocketWallTime=now;playSound("pocket",pocket.strength);
          }
        }
        if(index!==last) {
          const flashes:Effect[]=[];
          for(let k=last+1;k<=index;k++){
            const after=new Set(frames[k].map(ball=>ball.id));
            for(const ball of frames[k-1]){
              if(after.has(ball.id)||!pottedIds.has(ball.id)||pocketed.has(ball.id))continue;
              pocketed.add(ball.id);
              const pocket=pocketOf(ball);
              flashes.push({ball:mouthFrom(ball,1),x:pocket.x,y:pocket.y,id:ball.id,serial:++seq.current});
            }
          }
          if(flashes.length){
            lastDrop=elapsed;
            if(!events)playSound("pocket");
            setEffects(old=>[...old.slice(-14),...flashes]);
          } else if(!events && now-lastClack.current>76 && index<frames.length-1){
            const prior=frames[Math.max(0,index-1)];
            const motion=new Map(prior.map(ball=>[ball.id,ball]));
            const moved=(ball:Ball)=>{const previous=motion.get(ball.id);return previous && Math.hypot(previous.x-ball.x,previous.y-ball.y)>.65;};
            const touching=base.some((a,i)=>base.slice(i+1).some(b=>Math.hypot(a.x-b.x,a.y-b.y)<RADIUS*2.12 && (moved(a)||moved(b))));
            if(touching){lastClack.current=now;playSound("collision",.35);}
          }
          last=index;
        }
        const byId=new Map(next.map(ball=>[ball.id,ball]));
        setVisible(base.map(ball=>{
          const to=byId.get(ball.id);
          if(!to) return pottedIds.has(ball.id) ? mouthFrom(ball,t) : ball;
          if(to.x===ball.x&&to.y===ball.y) return ball;
          return {...ball,x:ball.x+(to.x-ball.x)*t,y:ball.y+(to.y-ball.y)*t};
        }));
        if(elapsed>=Math.max(105,endMs,lastDrop+SINK_MS)){
          visualWait.current=null;resolve();
        }else frame.current=requestAnimationFrame(tick);
      };
      frame.current=requestAnimationFrame(tick);
    });
    if(live.current && result.winner==="player") playSound("win");
  },[playSound]);

  const execute = useCallback(async (action:"start"|"shot"|"bot"|"retire", shot?:Shot, pulled=false) => {
    if(running.current || (action!=="start" && !game)) return;
    if(action==="shot" && (!shot || game?.turn!=="player" || game.winner)) return;
    if(action==="bot" && (game?.turn!=="bot" || game.winner)) return;
    if(mode==="challenge" && action!=="start" && !server) return;
    if(drag.current && action!=="shot")cancelDrag();
    running.current=true;
    if(pulled&&shot)setPose({shot,side:"player",offset:8+48*shot.power});
    setBusy(true);setError("");
    try{
      let result: Match|undefined, replay: Replay|undefined, data: Reply|undefined;
      if(mode==="challenge"){
        if (action==="start") pendingStart.current ??= crypto.randomUUID();
        data=await request(action==="start" ? {action,id:pendingStart.current,entry,previous:server?.id ?? null} :
          {action,id:server?.id,revision:server?.revision,...(shot ? {angle:shot.angle,power:shot.power} : {})});
        if (action==="start") pendingStart.current=null;
        if(!live.current)return;
        if(Number.isFinite(data.balance)) onBalanceRef.current(data.balance);
        result=data.game?.match;replay=data.replay;
      } else if(action==="start"){
        result=newMatch();
      } else if(game && (action==="shot" || action==="bot")){
        if(action==="bot") {
          // Let the bot's turn render before doing the bounded search on this device.
          await new Promise<void>(resolve=>window.setTimeout(resolve,40));
        }
        if(!live.current)return;
        ({match:result,replay}=playShot(game,shot ?? chooseBotShot(game),true));
      }
      if(replay && result && game) await animate(replay,game.balls,result,pulled);
      if(!live.current)return;
      if(data) setServer(data.game);
      else if(result) setPractice(result);
      if(result && result.turn==="player" && !result.winner){
        if(action==="start" || action==="bot") setAngle(shotAngle(result));
      }
      if(action==="start") { setPower(.95); setEffects([]); }
      setShowRetire(false);
    } catch(e) {
      if(e instanceof PoolConflict && mode==="challenge" && live.current) await load(undefined,true);
      if(live.current) setError(e instanceof Error?e.message:"Não deu para fazer a jogada.");
    } finally {
      running.current=false;
      if(live.current){setVisible(null);setPose(null);setBusy(false);}
    }
  },[animate,game,load,mode,server,entry]);
  useEffect(()=>{
    if(!game || game.winner || game.turn!=="bot" || busy || error || (mode==="challenge"&&!ready)) return;
    const timer=window.setTimeout(()=>void execute("bot"),260);
    return ()=>window.clearTimeout(timer);
  },[busy,error,execute,game,mode,ready]);

  function setModeTo(next:"practice"|"challenge") {
    if(next===mode || running.current) return;
    cancelDrag();setError("");setPose(null);setVisible(null);setEffects([]);setShowRetire(false);setMode(next);
    if(next==="challenge") { setReady(false);void load(); }
    const nextGame=next==="practice"?practice:server?.match;
    if(nextGame) setAngle(shotAngle(nextGame));
  }
  type Pointer = PointerEvent<SVGSVGElement | HTMLDivElement>;
  const drag = useRef<{
    id:number; x:number; y:number; angle:number; previous:number;
    kind:"aim"|"rail"|"table"; span:number;
  } | null>(null);
  const [pull,setPull] = useState<number|null>(null);
  const cancelDrag = useCallback(()=>{
    const active=drag.current;
    if(!active)return;
    drag.current=null;
    setPower(active.previous);
    setPull(null);
  },[]);
  useEffect(()=>{
    function secondary(e:globalThis.PointerEvent){
      if(drag.current && e.pointerId!==drag.current.id)cancelDrag();
    }
    window.addEventListener("pointerdown",secondary,true);
    window.addEventListener("blur",cancelDrag);
    window.addEventListener("orientationchange",cancelDrag);
    screen.orientation?.addEventListener("change",cancelDrag);
    return ()=>{
      window.removeEventListener("pointerdown",secondary,true);
      window.removeEventListener("blur",cancelDrag);
      window.removeEventListener("orientationchange",cancelDrag);
      screen.orientation?.removeEventListener("change",cancelDrag);
    };
  },[cancelDrag]);
  const [scale,setScale]=useState(1);
  useEffect(()=>{
    const observer=new ResizeObserver(([box])=>{
      setScale(box.contentRect.width/(TABLE_W+76));
      cancelDrag();
    });
    if(table.current)observer.observe(table.current);
    return ()=>observer.disconnect();
  },[cancelDrag]);
  const handleDistance=Math.min(154,Math.max(98,38/scale));
  function direction(e:Pointer) {
    const matrix=table.current?.getScreenCTM();
    if(!matrix||!white)return angle;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    const dx=p.x-white.x, dy=p.y-white.y;
    const behind=-dx*Math.cos(angle)-dy*Math.sin(angle);
    const offset=Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle));
    // Keep the handle steady when crossing the white to grab the shaft.
    if(Math.hypot(dx,dy)<14 || (e.pointerType==="mouse" && behind>0 && behind<255 && offset<19))return angle;
    return Math.atan2(dy,dx);
  }
  function begin(e:Pointer,rail=false) {
    if(!e.isPrimary){cancelDrag();return;}
    if(!canAim||running.current||drag.current||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const handle=(e.target as Element).closest(".pool-grip");
    const locked=rail||handle?angle:direction(e);
    const kind=rail?"rail":handle||e.pointerType==="mouse"?"table":"aim";
    const width=e.currentTarget.getBoundingClientRect().width;
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,angle:locked,previous:power,
      kind,span:rail?Math.min(260,width*.64):clamp(width*.19,48,180)};
    setAngle(locked);
    if(kind!=="aim")setPull(0);
  }
  function track(e:Pointer,release=false) {
    const d=drag.current;
    if(!d){
      if(!release&&canAim&&e.pointerType==="mouse"&&!e.buttons&&e.currentTarget===table.current)
        setAngle(direction(e));
      return;
    }
    if(e.pointerId!==d.id)return;
    if(!e.currentTarget.hasPointerCapture(e.pointerId)){cancelDrag();return;}
    if(d.kind==="aim")setAngle(direction(e));
    else {
      const dx=d.x-e.clientX, dy=d.y-e.clientY;
      const distance=d.kind==="rail"?dx:dx*Math.cos(d.angle)+dy*Math.sin(d.angle);
      const strength=distance<8?0:clamp(.12+.88*(distance-8)/(d.span-8),.12,1);
      setPull(strength);
      setPower(strength||d.previous);
      if(release&&strength&&canAim)void execute("shot",{
        angle:Math.atan2(Math.sin(d.angle),Math.cos(d.angle)),power:strength
      },true);
    }
    if(release){drag.current=null;setPull(null);}
  }
  function abort(e:Pointer){if(drag.current?.id===e.pointerId)cancelDrag();}
  const gestures={
    onPointerMove:(e:Pointer)=>track(e),onPointerUp:(e:Pointer)=>track(e,true),
    onPointerCancel:abort,onLostPointerCapture:abort,
  };
  function shoot() {
    if(canPlay&&!drag.current) void execute("shot",{angle:Math.atan2(Math.sin(angle),Math.cos(angle)),power});
  }
  function keys(e:KeyboardEvent<SVGSVGElement>) {
    if(drag.current){e.preventDefault();return;}
    if(!canAim)return;
    const step=e.shiftKey?.006:.034;
    if(e.key==="ArrowLeft" || e.key==="ArrowRight"){e.preventDefault();setAngle(a=>a+(e.key==="ArrowLeft"?-step:step));}
    if(e.key==="ArrowDown" || e.key==="ArrowUp"){e.preventDefault();setPower(p=>clamp(p+(e.key==="ArrowDown"?-.02:.02),.12,1));}
    if(e.key===" " || e.key==="Enter"){e.preventDefault();if(!e.repeat)shoot();}
  }
  const won=game?.winner;
  const status=busy?(pose?.side==="bot"||game?.turn==="bot"?"Tigre de Giz na mesa…":"Tacada em jogo…"):won?won==="player"?"Você venceu":won==="draw"?"Mesa empatada":"Tigre de Giz venceu":mode==="challenge"&&!server?"Abra um desafio para jogar":game?.turn==="bot"?"Tigre de Giz está mirando":"Sua vez";
  const result=won?won==="player"?"Vitória na mesa":won==="draw"?"Partida empatada":"A mesa é do Tigre":null;
  return <main className="pool-page">
    <header className="pool-hero">
      <div><p className="pool-eyebrow"><span/> SALÃO DA COVA <span>·</span> MESA 08</p><h1>Sinuca do Tigre</h1><p className="pool-deck">Bola 8. Uma mesa. Um adversário que não entrega nada.</p></div>
      <button type="button" aria-pressed={sound} className="pool-sound" onClick={toggleSound} aria-label={muted?"Ligar som":"Desligar som"}>{muted?<VolumeX size={18}/>:<Volume2 size={18}/>} <span>Som {muted?"desligado":"ligado"}</span></button>
    </header>
    <nav className="pool-mode" aria-label="Modo da mesa">
      <button type="button" disabled={busy} aria-pressed={mode==="practice"} onClick={()=>setModeTo("practice")}><Crosshair size={17}/> Treino grátis</button>
      <button type="button" disabled={busy} aria-pressed={mode==="challenge"} onClick={()=>setModeTo("challenge")}><Medal size={17}/> Desafiar o bot</button>
    </nav>
    <div className="pool-layout">
      <section className="pool-arena" aria-label="Mesa e controles da sinuca">
        <div className="pool-scoreboard">
          <div className={game?.turn==="player"&&!won?"pool-contender active":"pool-contender"}>
            <span className="pool-side-label">JOGADOR</span><strong>Você</strong>
            <div className="pool-score-balls" aria-label="Suas bolas restantes">{[1,2,3,4,5,6,7].map(n=><i key={n} className={!game||game.balls.some(b=>b.id===n)?"":"potted"} style={{background:COLORS[n]}}/>)}</div>
          </div>
          <div className="pool-center-score"><strong>8</strong><span>BOLA DECISIVA</span></div>
          <div className={game?.turn==="bot"&&!won?"pool-contender pool-bot active":"pool-contender pool-bot"}>
            <span className="pool-side-label">ESPECIALISTA</span><strong>Tigre de Giz</strong>
            <div className="pool-score-balls" aria-label="Bolas restantes do bot">{[9,10,11,12,13,14,15].map(n=><i key={n} className={`stripe ${!game||game.balls.some(b=>b.id===n)?"":"potted"}`} style={{backgroundImage:`linear-gradient(#fff8dd 24%,${COLORS[n]} 24%,${COLORS[n]} 76%,#fff8dd 76%)`}}/>)}</div>
          </div>
        </div>
        <div className="pool-tablebox">
          <svg ref={table} className="pool-table" viewBox={`-38 -38 ${TABLE_W+76} ${TABLE_H+76}`} tabIndex={0} role="application" aria-label="Mesa de sinuca. Use as setas esquerda e direita para mirar, cima e baixo para força, e Espaço para tacar." onKeyDown={keys} onPointerDown={e=>begin(e)} {...gestures}>
            <defs>
              <linearGradient id={id("wood")} x1="0%" y1="0%" x2="95%" y2="100%"><stop stopColor="#51372c"/><stop offset=".31" stopColor="#2b1c1a"/><stop offset=".62" stopColor="#483129"/><stop offset="1" stopColor="#1d1314"/></linearGradient>
              <radialGradient id={id("cloth")} cx=".44" cy=".32" r=".86"><stop stopColor="#228377"/><stop offset=".65" stopColor="#155e54"/><stop offset="1" stopColor="#0a463d"/></radialGradient>
              <radialGradient id={id("light")} cx=".30" cy=".24" r=".7"><stop stopColor="#fff" stopOpacity=".64"/><stop offset=".34" stopColor="#fff" stopOpacity=".08"/><stop offset=".58" stopColor="#161312" stopOpacity=".03"/><stop offset="1" stopColor="#08080a" stopOpacity=".64"/></radialGradient>
              <linearGradient id={id("cue")}><stop stopColor="#392019"/><stop offset=".23" stopColor="#a17747"/><stop offset=".24" stopColor="#dcb57c"/><stop offset=".9" stopColor="#e8d8aa"/><stop offset=".93" stopColor="#c5c8c7"/><stop offset="1" stopColor="#588eac"/></linearGradient>
              <pattern id={id("weave")} width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 1H4M1 0V4" stroke="#fff" opacity=".12" strokeWidth=".33"/></pattern>
              <clipPath id={id("tableClip")}><rect x={-28} y={-28} width={TABLE_W+56} height={TABLE_H+56} rx={25}/></clipPath>
            </defs>
            <rect x={-34} y={-34} width={TABLE_W+68} height={TABLE_H+68} rx={29} fill="#171113" stroke="#050706" strokeWidth={4}/>
            <rect x={-31} y={-31} width={TABLE_W+62} height={TABLE_H+62} rx={26} fill={`url(#${id("wood")})`} stroke="#905b39" strokeWidth={2}/>
            <rect x={-24} y={-24} width={TABLE_W+48} height={TABLE_H+48} rx={22} fill="none" stroke="#79543a" strokeOpacity=".66"/>
            <rect x={-13} y={-13} width={TABLE_W+26} height={TABLE_H+26} rx={11} fill="#092f2a" stroke="#ae8652" strokeOpacity=".56"/>
            <rect width={TABLE_W} height={TABLE_H} rx={7} fill={`url(#${id("cloth")})`} stroke="#092c28" strokeWidth={3}/>
            <rect width={TABLE_W} height={TABLE_H} fill={`url(#${id("weave")})`}/>
            <path d={`M${TABLE_W*.25} 8v${TABLE_H-16}`} stroke="#d5fff0" strokeOpacity=".14" strokeDasharray="4 6"/>
            {[.125,.25,.375,.625,.75,.875].flatMap(n=>[-21,TABLE_H+21].map(y=><path key={n+":"+y} transform={`translate(${TABLE_W*n} ${y})`} d="M -3 0 L 0 -3 L 3 0 L 0 3Z" fill="#dab481"/>))}
            {[.25,.5,.75].flatMap(n=>[-21,TABLE_W+21].map(x=><path key={n+":"+x} transform={`translate(${x} ${TABLE_H*n})`} d="M -3 0 L 0 -3 L 3 0 L 0 3Z" fill="#dab481"/>))}
            <circle cx={TABLE_W*.25} cy={TABLE_H*.5} r="2.2" fill="#c1d5ab" opacity=".6"/><circle cx={TABLE_W*.75} cy={TABLE_H*.5} r="2.2" fill="#c1d5ab" opacity=".6"/>
            {POCKETS.map(({x,y},n)=><g key={n}><circle cx={x} cy={y} r={RADIUS*2.02} fill="#1d1718" stroke="#ab8550" strokeWidth={1.2}/><circle cx={x} cy={y} r={RADIUS*1.58} fill="#030a08"/><path d={`M ${x-RADIUS} ${y+RADIUS*.7} q ${RADIUS} ${RADIUS*.5} ${RADIUS*2} 0`} stroke="#293e33" opacity=".6" fill="none"/></g>)}
            <g clipPath={`url(#${id("tableClip")})`}>
              {white&&guide&&canAim&&<g><line x1={white.x} y1={white.y} x2={guide.x} y2={guide.y} stroke="#fff9dc" opacity=".78" vectorEffect="non-scaling-stroke" strokeWidth={1.65} strokeDasharray="5 5"/><circle cx={guide.x} cy={guide.y} r={RADIUS} stroke="#fff5cf" fill="#f5ffcf" fillOpacity=".06" strokeOpacity=".8" vectorEffect="non-scaling-stroke" strokeWidth={1.6}/></g>}
              {cueVisible&&<g transform={`translate(${cueOrigin.x} ${cueOrigin.y}) rotate(${aim*180/Math.PI})`}><g transform={`translate(${-(pose?.offset??(8+48*(pull??0)))} 0)`}><path d={`M -184 -4 L ${-RADIUS} -1.4 L ${-RADIUS} 1.4 L -184 4Z`} fill={`url(#${id("cue")})`} stroke="#302015" strokeWidth=".8"/></g>
                {canAim&&<g className="pool-grip" transform={`translate(${-handleDistance-48*(pull??0)} 0) scale(${1/scale})`}>
                  <circle r="23" fill="transparent"/>
                  <circle r="11" fill="#112822" stroke="#ffd592" strokeWidth="1.6"/>
                  <path d="M 0 -4 L -4 0 L 0 4 M 5 -4 L 1 0 L 5 4" fill="none" stroke="#ffd592" strokeWidth="2"/>
                </g>}
              </g>}
              {balls.map(ball=><BallMark key={ball.id} ball={ball} ballGlow={id("light")}/>)}
              {effects.map(fx=><g key={fx.serial} transform={`translate(${fx.x} ${fx.y})`}><g className="pool-drop-glide" style={{"--dx":`${fx.ball.x-fx.x}px`,"--dy":`${fx.ball.y-fx.y}px`} as React.CSSProperties}><g className="pool-drop"><BallMark ball={{id:fx.id,x:0,y:0}} ballGlow={id("light")}/></g></g><circle className="pool-pocket-ring" r={RADIUS*2} stroke={fx.id===0?"#eae4d1":"#f8cb73"} strokeWidth={3} fill="none"/><circle className="pool-pocket-flare" r={RADIUS*2} fill="#ffdc89"/></g>)}
            </g>
          </svg>
          {mode==="challenge"&&!server&&<div className="pool-lid"><strong>Mesa de desafio</strong><span>Abra a partida para quebrar o triângulo.</span></div>}
          {result&&<div className={`pool-lid pool-result ${won==="player"?"pool-winner":""}`}><Medal size={24}/><strong>{result}</strong>{mode==="challenge"&&server&&<span>{server.payout?amount(server.payout)+" devolvidos à carteira":"Sem prêmio nesta partida."}</span>}</div>}
        </div>
        {game&&!won&&<div className="pool-rail" aria-disabled={!canAim} onPointerDown={e=>begin(e,true)} {...gestures}>
          <i style={{width:`${(pull??power)*100}%`}}/>
          <span>{!canAim?"Tacada em jogo…":pull===null?"← Puxe o taco e solte":pull?"Solte para tacar":"← Puxe para a esquerda"}</span>
          <b>{Math.round((pull??power)*100)}%</b>
          <em style={{right:`${4+(pull??0)*64}%`}}/>
        </div>}
        <p className="pool-live" aria-live="polite"><span>{status}</span>{game?.message&&<> <i/> {game.message}</>}</p>
        <div className="pool-controls">
          <div className="pool-fine" aria-label="Ajustar mira">
            <button type="button" disabled={!canAim||pull!==null} aria-label="Mirar para a esquerda" onClick={()=>setAngle(a=>a-.022)}>‹</button>
            <span>MIRA FINA</span>
            <button type="button" disabled={!canAim||pull!==null} aria-label="Mirar para a direita" onClick={()=>setAngle(a=>a+.022)}>›</button>
          </div>
          <label className="pool-power"><span>FORÇA <strong>{Math.round(power*100)}%</strong></span><input type="range" min={12} max={100} step={1} value={Math.round(power*100)} onChange={e=>setPower(Number(e.target.value)/100)} disabled={!canAim||pull!==null}/></label>
          <button type="button" className="pool-primary" disabled={!canAim||pull!==null} onClick={shoot}><Crosshair size={18}/> Tacar</button>
        </div>
      </section>
      <aside className="pool-side">
        <div className="pool-box">
          <p className="pool-eyebrow">FRENTE A FRENTE</p><h2>Tigre de Giz</h2>
          <p>Ele procura a melhor caçapa antes de jogar. A mesma física vale para os dois lados.</p>
          <div className="pool-level" aria-label="Dificuldade especialista"><AudioLines size={17}/> Especialista</div>
        </div>
        {mode==="challenge"?<div className="pool-box pool-stakes">
          <p className="pool-eyebrow">DÓLARES FICTÍCIOS DO RPG</p>
          {editing && <label className="pool-entry">Entrada fictícia (US$)
            <input inputMode="numeric" value={digits} disabled={!ready||busy} aria-invalid={!affordable}
              onChange={e=>setDigits(e.target.value)}/>
            <small>{amount(minStake)} a {amount(maxStake)} · inteiros</small>
            {ready&&!affordable&&<small role="alert">{valid?"Saldo fictício insuficiente.":"Confira o valor da entrada."}</small>}
          </label>}
          <dl>
            <div><dt>Saldo</dt><dd>{typeof balance==="number"?amount(balance):"—"}</dd></div>
            {!editing&&<div><dt>Entrada fixa</dt><dd>{amount(entry)}</dd></div>}
            <div><dt>Retorno total (3×)</dt><dd aria-live="polite">{valid?amount(poolPayout("player",entry)):"—"}</dd></div>
          </dl>
          {(!server||server.match.winner)?<button type="button" className="pool-primary" disabled={!ready||busy||!affordable} onClick={()=>void execute("start")}><Medal size={17}/> {busy?"Preparando…":"Abrir desafio"}</button>:showRetire?<div className="pool-confirm"><p>Encerrar perde a entrada fictícia.</p><button type="button" className="pool-secondary" disabled={busy} onClick={()=>void execute("retire")}>Confirmar saída</button><button type="button" className="pool-textbtn" onClick={()=>setShowRetire(false)}>Continuar jogando</button></div>:<button type="button" className="pool-secondary" disabled={busy} onClick={()=>setShowRetire(true)}>Abandonar partida</button>}
          <p>Empate devolve a entrada. Sem dinheiro real ou saque.</p>
        </div>:<div className="pool-box"><p className="pool-eyebrow">SEM CUSTO</p><h2>Modo treino</h2><p>Jogue quantas vezes quiser, sem mexer na carteira.</p><button type="button" className="pool-secondary" disabled={busy} onClick={()=>void execute("start")}><RotateCcw size={16}/> {won?"Jogar de novo":"Reiniciar treino"}</button></div>}
        {error&&<div className="pool-box pool-error" role="alert"><p>{error}</p><button type="button" className="pool-secondary" onClick={()=>{
          if(mode==="challenge")void load();
          else setError("");
        }}>Recarregar mesa</button></div>}
        <details className="pool-box pool-help"><summary><CircleHelp size={16}/> Como jogar</summary><p>Você joga com as lisas; o Tigre joga com as listradas. Limpe seu grupo antes da 8. Vence quem encaçapar a 8 legalmente; cedo demais dá a vitória ao adversário.</p><p>Mire com o mouse e arraste para trás na mesa. No celular, deslize para mirar e puxe a alça dourada para trás ou a barra para a esquerda. Solte para tacar ou volte ao início para cancelar. Também pode ajustar a força e usar Tacar. No teclado, use as setas e Espaço.</p></details>
      </aside>
    </div>
  </main>;
}
