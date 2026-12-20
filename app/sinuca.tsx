"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { AudioLines, CircleHelp, Crosshair, Medal, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { aimGuide, chooseBotShot, groupFor, newMatch, playShot, POCKETS, RADIUS, TABLE_H, TABLE_W } from "./sinuca-engine";
import type { Ball, Match, Replay, Shot } from "./sinuca-engine";
import { LEGACY_ENTRY, minStake } from "./sinuca-stakes";
import { DEFAULT_POOL_DIFFICULTY, POOL_DIFFICULTIES, POOL_DIFFICULTY_IDS, poolStakeCeiling, type PoolDifficulty } from "./api/sinuca/difficulty";
import "./sinuca.css";

type ServerGame = { entry?: number; difficulty?: PoolDifficulty; id: string; revision: number; match: Match; payout: number };
type Reply = { game: ServerGame | null; balance: number; replay?: Replay; error?: string };
type Effect = { ball:Ball; x: number; y: number; id: number; serial: number };
class PoolConflict extends Error {}
const COLORS = ["#f9f1d9","#ecc33a","#4871d1","#cf463b","#984cad","#f48b30","#309261","#822a37","#141823","#ecc33a","#4871d1","#cf463b","#984cad","#f48b30","#309261","#822a37"];
const amount = (value: number) => "US$ " + value.toLocaleString("pt-BR");
const TIER_HINTS = {
  noobinho: "Mais margem de erro",
  especialista: "Mesa padrão",
  infernal: "Exige precisão",
} satisfies Record<PoolDifficulty,string>;
const TIER_PITCH = {
  noobinho: "Um duelo equilibrado para pegar o ritmo. O Tigre ainda aproveita chances claras.",
  especialista: "O Tigre procura a melhor caçapa antes de jogar. A mesma física vale para os dois lados.",
  infernal: "O Tigre combina ataques e procura saídas difíceis. Até uma sobra pode custar a partida.",
} satisfies Record<PoolDifficulty,string>;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
type Group = ReturnType<typeof groupFor>;
const GROUP_BALLS = { solids:[1,2,3,4,5,6,7], stripes:[9,10,11,12,13,14,15] };
const GROUP_NAMES = { solids:"Lisas", stripes:"Listradas" };

function GroupScore({group, balls}: {group:Group; balls:Ball[]}) {
  if(!group) return <div className="pool-group-score"><span>Sem grupo</span></div>;
  const ids=GROUP_BALLS[group];
  const remaining=ids.filter(id=>balls.some(ball=>ball.id===id));
  return <div className="pool-group-score">
    <span aria-label={`${GROUP_NAMES[group]}: ${remaining.length} restantes`}>{GROUP_NAMES[group]} · {remaining.length}/7</span>
    <div className="pool-score-balls" aria-hidden="true">{ids.map(n=><i key={n}
      className={`${group==="stripes"?"stripe ":""}${remaining.includes(n)?"":"potted"}`.trim()}
      style={group==="stripes"?{backgroundImage:`linear-gradient(#fff8dd 24%,${COLORS[n]} 24%,${COLORS[n]} 76%,#fff8dd 76%)`}:{background:COLORS[n]}}/>)}</div>
  </div>;
}
function shotAngle(game: Match) {
  const cue = game.balls.find(ball => ball.id === 0);
  if (!cue) return 0;
  if (game.shots===0) {
    const lead = game.balls.filter(ball=>ball.id!==0).sort((a,b)=>a.x-b.x)[0];
    if(lead) return Math.atan2(lead.y-cue.y,lead.x-cue.x);
  }
  const group=groupFor(game,"player");
  const targets=game.balls.filter(({id})=>group?GROUP_BALLS[group].includes(id):id!==0&&id!==8);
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
  const modeRef=useRef<"practice"|"challenge">("practice");
  const [practice,setPractice] = useState<Match>(()=>newMatch(72));
  const [server,setServer] = useState<ServerGame|null>(null);
  const [digits,setDigits] = useState(String(minStake));
  const [practiceDifficulty,setPracticeDifficulty] = useState<PoolDifficulty>(DEFAULT_POOL_DIFFICULTY);
  const [challengeDifficulty,setChallengeDifficulty] = useState<PoolDifficulty>(DEFAULT_POOL_DIFFICULTY);
  const editing = !server || !!server.match.winner;
  const activeDifficulty = server?.difficulty ?? DEFAULT_POOL_DIFFICULTY;
  const difficulty = mode==="practice" ? practiceDifficulty : editing ? challengeDifficulty : activeDifficulty;
  const tier = POOL_DIFFICULTIES[difficulty];
  const boardTier = POOL_DIFFICULTIES[mode==="challenge" && server ? activeDifficulty : difficulty];
  const entry = editing ? (/^\d+$/.test(digits)?Number(digits):NaN) : server.entry ?? LEGACY_ENTRY;
  const valid = Number.isSafeInteger(entry) && entry >= minStake && (tier.maxStake===null || entry<=tier.maxStake);
  const ceiling = poolStakeCeiling(difficulty,balance ?? 0);
  const affordable = valid && entry<=ceiling;
  const preview = !editing || affordable ? amount(entry * tier.multiplier) : "—";
  const entryError = !Number.isSafeInteger(entry) || entry<minStake ? `Informe um valor inteiro de pelo menos ${amount(minStake)}.` :
    tier.maxStake!==null && entry>tier.maxStake ? `O limite do ${tier.label} é ${amount(tier.maxStake)}.` :
    entry>(balance ?? 0) ? "Saldo fictício insuficiente." :
    !affordable ? "O valor supera o máximo seguro disponível para esta partida." : "";
  const [ready,setReady] = useState(false);
  const [angle,setAngle] = useState(()=>shotAngle(practice));
  const [power,setPower] = useState(.95);
  const [busy,setBusy] = useState(false);
  const [replaying,setReplaying] = useState(false);
  const [error,setError] = useState("");
  const [pose,setPose] = useState<{shot:Shot;offset:number;side:"player"|"bot"}|null>(null);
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
  const skipVisual = useRef(false);
  const seq = useRef(0);
  const lastClack = useRef(-999);
  const audio = useRef<AudioContext|null>(null);
  const soundRef = useRef(false);
  const onBalanceRef = useRef(onBalance);
  const prefix = useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const id = (name:string)=>prefix+"-"+name;
  const game = mode === "practice" ? practice : server?.match;
  const playerGroup = game ? groupFor(game,"player") : null;
  const botGroup = game ? groupFor(game,"bot") : null;
  const balls = visible ?? game?.balls ?? practice.balls;
  const white = balls.find(ball => ball.id === 0);
  const canPlay = !!game && (mode==="practice" || ready) && !game.winner && game.turn === "player" && !busy;
  const canAim = canPlay && !!white;
  const muted = !sound;
  const aim = pose?.shot.angle ?? angle;
  const guide = canAim ? aimGuide(game, angle) : null;
  const cueVisible = white && (canAim || !!pose);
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
      if(modeRef.current==="challenge"&&data.game?.match.turn==="player"&&!data.game.match.winner) setAngle(shotAngle(data.game.match));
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
  const playSound = useCallback((kind:"cue"|"collision"|"pocket"|"win") => {
    const ctx = audio.current;
    if (!ctx || !soundRef.current || ctx.state !== "running") return;
    const tune = kind === "cue" ? [224] : kind === "collision" ? [340] : kind === "pocket" ? [145,90] : [392,494,587];
    tune.forEach((freq,index)=>{
      const osc=ctx.createOscillator(), gain=ctx.createGain();
      const duration = kind === "win" ? .22 : kind === "pocket" ? .12 : .046;
      const when = ctx.currentTime + index * (kind === "win" ? .086 : .032);
      osc.type = kind === "win" ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq,when);
      osc.frequency.exponentialRampToValueAtTime(freq*.61,when+duration);
      gain.gain.setValueAtTime(0.0001,when);
      gain.gain.exponentialRampToValueAtTime(kind === "collision" ? .029 : .085,when+.007);
      gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(when); osc.stop(when+duration+.01);
      osc.onended=()=>{osc.disconnect();gain.disconnect();};
    });
  },[]);

  function skipReplay() {
    const finish=visualWait.current;
    if(!finish)return;
    skipVisual.current=true;
    cancelAnimationFrame(frame.current);
    visualWait.current=null;
    finish();
  }

  const animate = useCallback(async (replay: Replay, before: Ball[], result: Match, pulled:boolean) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setVisible(before);
    setEffects([]);
    if(reduce){
      playSound("cue");
      if(result.winner==="player")playSound("win");
      return;
    }
    skipVisual.current=false;
    setReplaying(true);
    const duration=replay.side==="bot"?175:pulled?85:130;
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
    if (!live.current || skipVisual.current) return;
    const frames = replay.frames.length>1 ? replay.frames.slice(0,-1) : [before,result.balls];
    const times = replay.times ?? frames.map((_,i)=>i*25);
    let from: number|undefined, last=0, pocketed=new Set<number>(), prior = before;
    lastClack.current=-999;
    await new Promise<void>(resolve=>{
      visualWait.current=resolve;
      const tick=(now:number)=>{
        if(!live.current){visualWait.current=null;resolve();return;}
        if(from===undefined){
          from=now;
          setPose(null);
          playSound("cue");
        }
        const elapsed=now-from;
        let index=last;
        while(index+1<frames.length && times[index+1]<=elapsed)index++;
        const base=frames[index];
        const next=frames[Math.min(index+1,frames.length-1)];
        const t=index+1<frames.length ? (elapsed-times[index])/(times[index+1]-times[index]) : 0;
        const byId=new Map(next.map(ball=>[ball.id,ball]));
        const smooth = base.map(ball=>{
          const follow=byId.get(ball.id);
          return follow ? {...ball,x:ball.x+(follow.x-ball.x)*t,y:ball.y+(follow.y-ball.y)*t} : ball;
        });
        if(index!==last) {
          const current=new Set(base.map(ball=>ball.id));
          // A slow display may skip the last visible sample at the pocket.
          const dropped=prior.filter(ball=>!current.has(ball.id) && !pocketed.has(ball.id)).map(ball=>{
            for(let i=index-1;i>=last;i--){
              const lip=frames[i].find(b=>b.id===ball.id);
              if(lip)return lip;
            }
            return ball;
          });
          if(dropped.length){
            for(const ball of dropped) pocketed.add(ball.id);
            playSound("pocket");
            const flashes=dropped.map(ball=>{
              const pocket=POCKETS.reduce((a,b)=>Math.hypot(b.x-ball.x,b.y-ball.y)<Math.hypot(a.x-ball.x,a.y-ball.y)?b:a);
              return {ball,x:pocket.x,y:pocket.y,id:ball.id,serial:++seq.current};
            });
            setEffects(old=>[...old.slice(-14),...flashes]);
          } else if(now-lastClack.current>78 && index<frames.length-1){
            const touching = base.some((a,i)=>base.slice(i+1).some(b=>Math.hypot(a.x-b.x,a.y-b.y)<RADIUS*2.13 && (!prior.some(p=>p.id===a.id&&Math.hypot(p.x-a.x,p.y-a.y)<.3) || !prior.some(p=>p.id===b.id&&Math.hypot(p.x-b.x,p.y-b.y)<.3))));
            if(touching){lastClack.current=now;playSound("collision");}
          }
          prior=base;last=index;
        }
        setVisible(smooth);
        if(index===frames.length-1){visualWait.current=null;resolve();}else frame.current=requestAnimationFrame(tick);
      };
      frame.current=requestAnimationFrame(tick);
    });
    if(live.current && !skipVisual.current && result.winner==="player") playSound("win");
  },[playSound]);

  const execute = useCallback(async (action:"start"|"shot"|"bot"|"retire", shot?:Shot, pulled=false) => {
    if(running.current || (action!=="start" && !game)) return;
    if(action==="shot" && (!shot || game?.turn!=="player" || game.winner)) return;
    if(action==="bot" && (game?.turn!=="bot" || game.winner)) return;
    if(mode==="challenge" && (action==="start" ? !editing || !ready || !affordable : !server)) return;
    if(drag.current && action!=="shot")cancelDrag();
    running.current=true;
    if(pulled&&shot)setPose({shot,side:"player",offset:8+48*shot.power});
    setBusy(true);setError("");
    try{
      let result: Match|undefined, replay: Replay|undefined, data: Reply|undefined;
      if(mode==="challenge"){
        if (action==="start") pendingStart.current ??= crypto.randomUUID();
        data=await request(action==="start" ? {action,id:pendingStart.current,entry,difficulty:challengeDifficulty,previous:server?.id ?? null} :
          {action,id:server?.id,revision:server?.revision,...(shot ? {angle:shot.angle,power:shot.power} : {})});
        if (action==="start") pendingStart.current=null;
        if(!live.current)return;
        if(Number.isFinite(data.balance)) onBalanceRef.current(data.balance);
        result=data.game?.match;replay=data.replay;
      } else if(action==="start"){
        result=newMatch();
      } else if(game && (action==="shot" || action==="bot")){
        if(!live.current)return;
        ({match:result,replay}=playShot(game,shot ?? chooseBotShot(game,practiceDifficulty),true));
      }
      if(replay && result && game) await animate(replay,game.balls,result,pulled);
      if(!live.current)return;
      if(data) setServer(data.game);
      else if(result) setPractice(result);
      if(result && result.turn==="player" && !result.winner){
        if(action==="start" || action==="bot" || (game && groupFor(result,"player")!==groupFor(game,"player"))) setAngle(shotAngle(result));
      }
      if(action==="start") { setPower(.95); setEffects([]); }
      setShowRetire(false);
    } catch(e) {
      if(e instanceof PoolConflict && mode==="challenge" && live.current) await load(undefined,true);
      if(live.current) setError(e instanceof Error?e.message:"Não deu para fazer a jogada.");
    } finally {
      running.current=false;
      if(live.current){setVisible(null);setPose(null);setReplaying(false);setBusy(false);}
    }
  },[animate,game,load,mode,server,entry,editing,ready,affordable,challengeDifficulty,practiceDifficulty]);
  useEffect(()=>{
    if(!game || game.winner || game.turn!=="bot" || busy || error || (mode==="challenge"&&!ready)) return;
    const nextFrame=requestAnimationFrame(()=>void execute("bot"));
    return ()=>cancelAnimationFrame(nextFrame);
  },[busy,error,execute,game,mode,ready]);

  function setModeTo(next:"practice"|"challenge") {
    if(next===mode || running.current) return;
    modeRef.current=next;
    cancelDrag();setError("");setPose(null);setVisible(null);setEffects([]);setShowRetire(false);setMode(next);
    if(next==="challenge") { setReady(false);void load(); }
    const nextGame=next==="practice"?practice:server?.match;
    if(nextGame) setAngle(shotAngle(nextGame));
  }
  function selectDifficulty(next: PoolDifficulty) {
    if(next===difficulty || running.current) return;
    if(mode==="challenge"){
      if(!editing) return;
      setChallengeDifficulty(next);
      return;
    }
    cancelDrag();
    const nextGame=newMatch();
    setPracticeDifficulty(next);
    setPractice(nextGame);
    setAngle(shotAngle(nextGame));
    setPower(.95);
    setPose(null);setVisible(null);setEffects([]);setError("");
  }
  type Pointer = PointerEvent<SVGSVGElement | HTMLDivElement>;
  const drag = useRef<{
    id:number; x:number; y:number; angle:number; previous:number;
    kind:"aim"|"rail"|"table"; span:number; touch:boolean; vertical:boolean; moved:boolean; origin:number|null;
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
    document.addEventListener("visibilitychange",cancelDrag);
    screen.orientation?.addEventListener("change",cancelDrag);
    return ()=>{
      window.removeEventListener("pointerdown",secondary,true);
      window.removeEventListener("blur",cancelDrag);
      window.removeEventListener("orientationchange",cancelDrag);
      document.removeEventListener("visibilitychange",cancelDrag);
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
  function direction(e:Pointer, base=angle):number|null {
    const matrix=table.current?.getScreenCTM();
    if(!matrix||!white)return null;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    const dx=p.x-white.x, dy=p.y-white.y;
    const behind=-dx*Math.cos(base)-dy*Math.sin(base);
    const offset=Math.abs(dx*Math.sin(base)-dy*Math.cos(base));
    // Keep the handle steady when crossing the white to grab the shaft.
    if(Math.hypot(dx,dy)<14 || (e.pointerType==="mouse" && behind>0 && behind<255 && offset<19))return null;
    return Math.atan2(dy,dx);
  }
  function begin(e:Pointer,rail=false) {
    if(!e.isPrimary){cancelDrag();return;}
    if(!canAim||running.current||drag.current||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const handle=(e.target as Element).closest(".pool-grip");
    const touch=e.pointerType!=="mouse";
    const kind=rail?"rail":handle||!touch?"table":"aim";
    const origin=kind==="aim"?direction(e):null;
    const locked=rail||handle||touch?angle:(direction(e)??angle);
    const bounds=e.currentTarget.getBoundingClientRect();
    const vertical=rail&&matchMedia("(pointer: coarse)").matches;
    const railSpan=vertical?clamp(bounds.height*.59,64,180):clamp(bounds.width*.38,90,200);
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,angle:locked,previous:power,
      kind,touch,vertical,moved:false,origin,span:rail?railSpan:clamp(bounds.width*.19,48,180)};
    setAngle(locked);
    if(kind!=="aim")setPull(0);
  }
  function track(e:Pointer,release=false) {
    const d=drag.current;
    if(!d){
      if(!release&&canAim&&e.pointerType==="mouse"&&!e.buttons&&e.currentTarget===table.current)
        setAngle(direction(e)??angle);
      return;
    }
    if(e.pointerId!==d.id)return;
    if(!canAim||!e.currentTarget.hasPointerCapture(e.pointerId)){cancelDrag();return;}
    const dx=d.x-e.clientX, dy=d.y-e.clientY;
    if(d.kind==="aim"){
      d.moved ||= Math.hypot(dx,dy)>=7;
      const pointed=direction(e);
      if(pointed!==null){
        if(d.moved){
          // Rotate around the cue ball without snapping the aim to the first touch.
          const delta=pointed-(d.origin??pointed);
          d.angle+=Math.atan2(Math.sin(delta),Math.cos(delta))*.8;
          d.origin=pointed;
          setAngle(d.angle);
        }else if(release)setAngle(pointed);
      }
    }else{
      const distance=d.kind==="rail"?(d.vertical?-dy:dx):dx*Math.cos(d.angle)+dy*Math.sin(d.angle);
      const deadzone=d.touch?13:8;
      const lateral=d.kind==="rail"?Math.abs(d.vertical?dx:dy):Math.abs(dx*Math.sin(d.angle)-dy*Math.cos(d.angle));
      const deliberate=distance>=deadzone && (!d.touch||lateral<=Math.max(24,distance*1.2));
      const strength=deliberate?clamp(.12+.88*(distance-deadzone)/(d.span-deadzone),.12,1):0;
      setPull(strength);
      setPower(strength||d.previous);
      if(release&&strength)void execute("shot",{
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
    <div className="pool-tier-settings">
      <div className="pool-tier-heading"><strong>Dificuldade</strong><span>{mode==="practice" ? "Trocar reinicia o treino." : editing ? "Defina antes de abrir a mesa." : "Fixa nesta partida."}</span></div>
      <div className="pool-tiers" role="group" aria-label="Dificuldade do adversário">
        {POOL_DIFFICULTY_IDS.map(value=>{
          const choice=POOL_DIFFICULTIES[value];
          return <button key={value} type="button" className={`pool-tier pool-tier-${value}`} aria-pressed={value===difficulty}
            disabled={busy||(mode==="challenge"&&!editing)} onClick={()=>selectDifficulty(value)}>
            <span className="pool-tier-name">{choice.label}</span>
            <small>{mode==="practice" ? TIER_HINTS[value] :
              choice.maxStake===null ? "Até seu saldo" : `Até ${choice.maxStake.toLocaleString("pt-BR")}`}</small>
          </button>;
        })}
      </div>
    </div>
    <div className="pool-layout">
      <section className="pool-arena" aria-label="Mesa e controles da sinuca">
        <div className="pool-scoreboard">
          <div className={game?.turn==="player"&&!won?"pool-contender active":"pool-contender"}>
            <span className="pool-side-label">JOGADOR</span><strong>Você</strong>
            <GroupScore group={playerGroup} balls={game?.balls??[]}/>
          </div>
          <div className="pool-center-score"><strong>8</strong><span className={game&&!playerGroup?"pool-open-table":""}>{game&&!playerGroup?"Mesa aberta":"Bola decisiva"}</span></div>
          <div className={game?.turn==="bot"&&!won?"pool-contender pool-bot active":"pool-contender pool-bot"}>
            <span className="pool-side-label">{boardTier.label}</span><strong>Tigre de Giz</strong>
            <GroupScore group={botGroup} balls={game?.balls??[]}/>
          </div>
        </div>
        <div className={game&&!won?"pool-playfield has-rail":"pool-playfield"}>
        <div className="pool-tablebox">
          <svg ref={table} className={canAim?"pool-table pool-table-aim":"pool-table"} viewBox={`-38 -38 ${TABLE_W+76} ${TABLE_H+76}`} tabIndex={0} role="application" aria-label="Mesa de sinuca. Use as setas esquerda e direita para mirar, cima e baixo para força, e Espaço para tacar." onKeyDown={keys} onPointerDown={e=>begin(e)} {...gestures}>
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
              {white&&guide&&canAim&&<g><line x1={white.x} y1={white.y} x2={guide.x} y2={guide.y} stroke="#fff9dc" opacity=".78" vectorEffect="non-scaling-stroke" strokeWidth={1.65} strokeDasharray="5 5"/>{guide.target && <line x1={guide.target.x} y1={guide.target.y}
                x2={guide.target.x+(guide.target.x-guide.x)*3} y2={guide.target.y+(guide.target.y-guide.y)*3}
                stroke="#ffd282" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round"/>}
              {guide.bank&&<g className="pool-bank-guide" aria-hidden="true">
                <line x1={guide.x} y1={guide.y} x2={guide.bank.x} y2={guide.bank.y} vectorEffect="non-scaling-stroke"/>
                <circle cx={guide.bank.x} cy={guide.bank.y} r={RADIUS} vectorEffect="non-scaling-stroke"/>
              </g>}
              <circle cx={guide.x} cy={guide.y} r={RADIUS} stroke="#fff5cf" fill="#f5ffcf" fillOpacity=".06" strokeOpacity=".8" vectorEffect="non-scaling-stroke" strokeWidth={1.6}/></g>}
              {cueVisible&&<g transform={`translate(${white.x} ${white.y}) rotate(${aim*180/Math.PI})`}><g transform={`translate(${-(pose?.offset??(8+48*(pull??0)))} 0)`}><path d={`M -184 -4 L ${-RADIUS} -1.4 L ${-RADIUS} 1.4 L -184 4Z`} fill={`url(#${id("cue")})`} stroke="#302015" strokeWidth=".8"/></g>
                {canAim&&<g className="pool-grip" transform={`translate(${-handleDistance} 0) scale(${1/scale})`}>
                  <circle r="23" fill="transparent"/>
                  <circle r="13" fill="#112822" stroke="#ffd592" strokeWidth="1.6"/>
                  <path d="M 0 -4 L -4 0 L 0 4 M 5 -4 L 1 0 L 5 4" fill="none" stroke="#ffd592" strokeWidth="2"/>
                </g>}
              </g>}
              {balls.map(ball=><BallMark key={ball.id} ball={ball} ballGlow={id("light")}/>)}
              {effects.map(fx=><g key={fx.serial} transform={`translate(${fx.x} ${fx.y})`}><g className="pool-drop" style={{"--dx":`${fx.ball.x-fx.x}px`,"--dy":`${fx.ball.y-fx.y}px`} as React.CSSProperties}><BallMark ball={{id:fx.id,x:0,y:0}} ballGlow={id("light")}/></g><circle className="pool-pocket-ring" r={RADIUS*2} stroke={fx.id===0?"#eae4d1":"#f8cb73"} strokeWidth={3} fill="none"/><circle className="pool-pocket-flare" r={RADIUS*2} fill="#ffdc89"/></g>)}
            </g>
          </svg>
          {mode==="challenge"&&!server&&<div className="pool-lid"><strong>Mesa de desafio</strong><span>Abra a partida para quebrar o triângulo.</span></div>}
          {result&&<div className={`pool-lid pool-result ${won==="player"?"pool-winner":""}`}><Medal size={24}/><strong>{result}</strong>{mode==="challenge"&&server&&<span>{server.payout?amount(server.payout)+" devolvidos à carteira":"Sem prêmio nesta partida."}</span>}</div>}
        </div>
        {game&&!won&&<div className="pool-rail" aria-label="Trilho de força: no celular, puxe para baixo e solte" aria-disabled={!canAim} data-pull={pull!==null} style={{"--pool-fill":`${(pull??power)*100}%`,"--pool-pull":pull??0} as React.CSSProperties} onPointerDown={e=>begin(e,true)} {...gestures}>
          <i/>
          <div className="pool-ticks" aria-hidden="true"/>
          <span className="pool-rail-copy">{!canAim?"Tacada em jogo…":pull===null?"← Puxe e solte":pull?"Solte para tacar":"← Continue puxando"}</span><span className="pool-rail-mobile">{pull?"Solte":"Puxe"} <span aria-hidden="true">↓</span></span>
          <b>{Math.round((pull??power)*100)}%</b>
          <em aria-hidden="true" style={{right:`${4+(pull??0)*64}%`}}/>
        </div>}
        </div>
        {canAim&&<p className="pool-touch-tip">Toque ou deslize na mesa para mirar. Puxe a barra para baixo e solte para tacar.</p>}
        <div className="pool-status-row">
          <p className="pool-live" aria-live="polite"><span>{status}</span>{game?.message&&<> <i/> {game.message}</>}</p>
          {replaying&&<button type="button" className="pool-secondary pool-skip" onClick={skipReplay}>Pular animação</button>}
        </div>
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
          <p>{TIER_PITCH[difficulty]}</p>
          <div className={`pool-level pool-level-${difficulty}`} aria-label={`Dificuldade ${tier.label}`}><AudioLines size={17}/> {tier.label}</div>
        </div>
        {mode==="challenge"?<div className="pool-box pool-stakes">
          <p className="pool-eyebrow">DÓLARES FICTÍCIOS DO RPG</p>
          {editing && <label className="pool-entry">Entrada fictícia (US$)
            <input inputMode="numeric" value={digits} disabled={!ready||busy} aria-invalid={ready&&!affordable}
              aria-describedby={id("entry-help")} onChange={e=>setDigits(e.target.value)} />
            <small id={id("entry-help")}>{tier.maxStake===null ?
              `Mínimo ${amount(minStake)} · limitado ao saldo disponível` :
              `${amount(minStake)} a ${amount(tier.maxStake)} · inteiros`}</small>
            {ready&&entryError&&<small className="pool-entry-error" role="status">{entryError}</small>}
          </label>}
          <dl>
            <div><dt>Saldo</dt><dd>{typeof balance==="number"?amount(balance):"—"}</dd></div>
            {!editing&&<div><dt>Entrada fixa</dt><dd>{amount(entry)}</dd></div>}
            <div><dt>Retorno total ({tier.multiplier}×)</dt><dd aria-live="polite">{preview}</dd></div>
          </dl>
          {(!server||server.match.winner)?<button type="button" className="pool-primary" disabled={!ready||busy||!affordable} onClick={()=>void execute("start")}><Medal size={17}/> {busy?"Preparando…":"Abrir desafio"}</button>:showRetire?<div className="pool-confirm"><p>Encerrar perde a entrada fictícia.</p><button type="button" className="pool-secondary" disabled={busy} onClick={()=>void execute("retire")}>Confirmar saída</button><button type="button" className="pool-textbtn" onClick={()=>setShowRetire(false)}>Continuar jogando</button></div>:<button type="button" className="pool-secondary" disabled={busy} onClick={()=>setShowRetire(true)}>Abandonar partida</button>}
          <p>O retorno inclui a entrada. Empate devolve a entrada. Sem dinheiro real ou saque.</p>
        </div>:<div className="pool-box"><p className="pool-eyebrow">SEM CUSTO</p><h2>Modo treino</h2><p>Jogue quantas vezes quiser, sem mexer na carteira.</p><button type="button" className="pool-secondary" disabled={busy} onClick={()=>void execute("start")}><RotateCcw size={16}/> {won?"Jogar de novo":"Reiniciar treino"}</button></div>}
        {error&&<div className="pool-box pool-error" role="alert"><p>{error}</p><button type="button" className="pool-secondary" onClick={()=>{
          if(mode==="challenge")void load();
          else setError("");
        }}>Recarregar mesa</button></div>}
        <details className="pool-box pool-help"><summary><CircleHelp size={16}/> Como jogar</summary><p>A saída não define os grupos. Na primeira tacada válida com bola encaçapada depois da saída, quem joga fica com o grupo da primeira lisa ou listrada que cair. Se caírem dos dois tipos na mesma tacada, vale a primeira. Limpe seu grupo antes de encaçapar a bola 8; derrubá-la cedo demais dá a vitória ao adversário.</p><p>Mire com o mouse e arraste para trás na mesa. No celular, toque para apontar ou deslize na mesa para girar a mira. Puxe a alça dourada para trás ou a barra lateral para baixo. Solte para tacar ou volte ao início para cancelar. Também pode ajustar a força e usar Tacar. No teclado, use as setas e Espaço.</p></details>
      </aside>
    </div>
  </main>;
}
