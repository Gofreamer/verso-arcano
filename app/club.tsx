"use client";
import {useEffect,useState,type ReactNode} from "react";
import {Spade,Sparkles,Shield,LogOut,House,Trophy,CircleDot,Plane} from "lucide-react";
import Bets from "./bets";
import Lobby from "./lobby";
import Sinuca from "./sinuca";
import Voo from "./voo";
import Blackjack, {type TableHand} from "./blackjack";
type Player={uid:string;email:string;admin:boolean};

type Balance={balance:number;revision:number;hand?:TableHand};
const money=(n:number)=>"US$ "+n.toLocaleString("pt-BR");
class ApiError extends Error {
 constructor(message:string, readonly status:number, readonly wallet?:Balance){super(message);}
}
async function api(path:string,body?:object){
  const res=await fetch("/api/"+path,{cache:"no-store",method:body?"POST":"GET",headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>null);if(!res.ok)throw new ApiError(data?.error||"Falha de conexão.",res.status,data?.wallet);if(!data)throw Error("Resposta inválida.");return data;
}
export default function Club({slot}:{slot:(onBalance:(balance:number)=>void)=>ReactNode}){
 const [user,U]=useState<Player|null>(null),[wallet,W]=useState<Balance>(),[tab,T]=useState("lobby"),[mode,M]=useState("login"),[email,E]=useState(""),[password,P]=useState(""),[busy,B]=useState(true),[msg,S]=useState(""),[stake,A]=useState(1000),[target,Q]=useState(""),[other,O]=useState<Balance>(),[recipient,R]=useState(""),[delta,D]=useState(1000);
 const [players,Players]=useState<{id:string;email:string;balance:number}[]>([]),[cursor,Cursor]=useState("");
 async function list(page=""){const data=await api("cassino",{action:"players",cursor:page});Players(prev=>page?[...prev,...data.players]:data.players);Cursor(data.cursor);}
 async function load(){
   try{
     const {player,wallet:initial}=await api("cassino");
     let w=initial as Balance;
     if(w.revision===0)w=(await api("cassino",{action:"activate",revision:0})).wallet;
     W(w);U(player);
   }catch(e){
     if(e instanceof ApiError&&e.status===401){W(undefined);U(null);return;}
     throw e;
   }
 }
 async function run(work:()=>Promise<void>){B(true);S("");try{await work();}catch(e){S(e instanceof Error?e.message:"Falha de conexão.");}finally{B(false);}}
 useEffect(()=>{void run(load);},[]);
 function choose(id:string){
   if(id===tab||busy)return;
   T(id);S("");
   // Each game with its own route fetches its state on mount. Only Blackjack
   // uses the revision of the wallet kept here, so it must refresh on entry.
   if(id==="cards")void run(load);
   if(id==="admin")void run(()=>list());
 }
 async function action(action:string){
   try{W((await api("cassino",{action,stake,revision:wallet?.revision})).wallet);}
   catch(e){
     if(e instanceof ApiError&&e.wallet)W(e.wallet);
     else if(e instanceof ApiError&&(e.status===409||e.status===503))await load().catch(()=>{});
     throw e;
   }
 }
 if(!user)return <main className="club-login"><section className="hero"><div className="hero-copy"><p className="eyebrow">VERSO ARCANO · CLUBE DE JOGOS</p><h1>A Cova <span>do <em>Tigre</em></span></h1></div></section><form className="club-form panel" onSubmit={e=>{e.preventDefault();void run(async()=>{await api("conta",{action:mode,email,password});if(mode==="recover"){S("Confira sua caixa de entrada.");return;}await load();P("");});}}><h2>{mode==="signup"?"Criar conta":mode==="recover"?"Recuperar acesso":"Entrar no clube"}</h2><label>E-mail<input type="email" autoComplete="email" required value={email} onChange={e=>E(e.target.value)}/></label>{mode!=="recover"&&<label>Senha<input type="password" autoComplete={mode==="signup"?"new-password":"current-password"} required minLength={6} value={password} onChange={e=>P(e.target.value)}/></label>}<button className="spin" disabled={busy}>{busy?"Aguarde…":mode==="recover"?"Enviar link":mode==="signup"?"Cadastrar":"Entrar"}</button><div className="club-links">{["login","signup","recover"].filter(x=>x!==mode).map(x=><button key={x} type="button" onClick={()=>{M(x);S("");}}>{x==="login"?"Entrar":x==="signup"?"Criar conta":"Esqueci a senha"}</button>)}</div><p role="status">{msg}</p></form></main>;
 const hand=wallet?.hand;
 return <div className="club-shell"><header className="club-bar"><div className="club-bar-inner"><button className="club-wordmark" type="button" disabled={busy} onClick={()=>choose("lobby")}>Cova do Tigre</button><nav className="club-nav" aria-label="Mesas do clube">{[["lobby","Salão",House],["slot","Caça-níquel",Sparkles],["cards","Blackjack",Spade],["pool","Sinuca",CircleDot],["flight","Aviãozinho",Plane],["bets","Apostas",Trophy],...(user.admin?[["admin","Administração",Shield]]:[])].map(entry=>{const [id,label,Icon]=entry as [string,string,typeof Spade];return <button key={id} disabled={busy} aria-pressed={tab===id} onClick={()=>choose(id)}><Icon size={16}/>{label}</button>;})}</nav><div className="club-account"><span>Saldo fictício</span><strong>{wallet ? money(wallet.balance) : "—"}</strong></div><button className="club-exit" disabled={busy} onClick={()=>void run(async()=>{await api("conta",{action:"logout"});U(null);W(undefined);O(undefined);T("lobby");M("login");})}><LogOut size={16}/>Sair</button></div></header>
 {msg&&<p className="club-message" role="status">{msg}</p>}
 {tab==="lobby"?<Lobby choose={choose}/>:tab==="bets"?<Bets admin={false} balance={wallet?.balance} onBalance={balance=>W(previous=>previous?{...previous,balance}:previous)}/>:tab==="slot"?slot(balance=>W(previous=>previous?{...previous,balance}:previous)):tab==="flight"?<Voo balance={wallet?.balance} onBalance={balance=>W(previous=>previous?{...previous,balance}:previous)}/>:tab==="pool"?<Sinuca balance={wallet?.balance} onBalance={balance=>W(previous=>previous?{...previous,balance}:previous)}/>:<main><div className="club-heading"><div><p className="eyebrow">VERSO ARCANO</p><h1>{tab==="cards"?"Blackjack":"Tesouraria"}</h1></div></div>
 {tab==="cards"?<Blackjack hand={hand} balance={wallet?.balance} stake={stake} setStake={A} busy={busy} action={move=>void run(()=>action(move))}/>:
 <><section className="panel club-form"><h2>Ajustar carteira</h2><label>Selecionar jogador<select value={target} onChange={e=>{Q(e.target.value);O(undefined);}}><option value="">Escolha uma carteira</option>{players.map(p=><option key={p.id} value={p.id}>{p.email}</option>)}</select></label>{cursor&&<button className="quiet" onClick={()=>void run(()=>list(cursor))}>Carregar mais jogadores</button>}<label>ID do jogador<input value={target} onChange={e=>{Q(e.target.value.trim());O(undefined);}}/></label><button className="quiet" disabled={busy||!target} onClick={()=>void run(async()=>{const d=await api("cassino",{action:"inspect",target});O(d.wallet);R(d.email);})}>Consultar jogador</button>{other&&<><strong>{recipient} · {money(other.balance)}</strong><label>Valor em dólares<input type="number" min="1" step="1" value={delta} onChange={e=>D(Number(e.target.value))}/></label><div className="table-actions">{[1,-1].map(sign=><button className="quiet" key={sign} disabled={busy||!Number.isSafeInteger(delta)||delta<=0||(sign<0&&delta>other.balance)} onClick={()=>void run(async()=>{const d=await api("cassino",{action:"adjust",target,delta:sign*delta,revision:other.revision});O(d.wallet);S("Saldo atualizado.");await load();})}>{sign>0?"Creditar":"Debitar"}</button>)}</div></>}</section><Bets admin balance={wallet?.balance} onBalance={balance=>W(previous=>previous?{...previous,balance}:previous)}/></>}</main>}
 <details className="club-profile"><summary>Minha conta</summary><p>{user.email}</p><p>ID do jogador <code>{user.uid}</code></p></details></div>;
}
