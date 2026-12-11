"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatOdds, payout, simulate, type Market } from "./betting";
import { minStake, maxStake, validStake } from "./slot";

type ListedMarket = Omit<Market,"tickets"> & { version: string; tickets: Omit<Market["tickets"][number],"uid">[] };
type Page = { markets: ListedMarket[]; teams: string[]; cursor: string };
type Send = (command: object) => Promise<boolean>;
const money = (value:number) => "US$ " + value.toLocaleString("pt-BR");
const status = {open:"Aberto",closed:"Fechado",settled:"Liquidado",cancelled:"Cancelado"};
const parseOdds = (value:string) => Math.round(Number(value.replace(",",".")) * 100);
const blank = [{label:"",odds:"2,00"},{label:"",odds:"2,00"}];

export default function Bets({ admin, balance, onBalance }: { admin:boolean;balance?:number;onBalance:(value:number)=>void }) {
  const [page,setPage] = useState<Page>();
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const active = useRef(false);

  async function load(cursor = "") {
    const response = await fetch("/api/apostas?" + new URLSearchParams({cursor}),{cache:"no-store"});
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    const next = data as Page;
    setPage(previous => cursor && previous ? {...next,markets:[...previous.markets,...next.markets]} : next);
  }
  function refresh(cursor = "") {
    void load(cursor).catch(error=>setMessage(error.message));
  }
  useEffect(()=>{refresh();},[]);
  async function send(command:object) {
    if (active.current) return false;
    active.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/apostas", {
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(command),
      });
      const data = await response.json();
      if (typeof data.balance === "number") onBalance(data.balance);
      if (!response.ok) {
        if (response.status === 409) await load();
        setMessage(data.error);
        return false;
      }
      setMessage("action" in command && command.action === "close"
        ? "Apostas fechadas. Os bilhetes aceitos aguardam o resultado."
        : "Operação registrada.");
      try { await load(); } catch { setMessage("Operação registrada. Atualize a lista para ver o resultado."); }
      return true;
    } catch {
      setMessage("Não foi possível confirmar a operação. Atualize a lista antes de tentar novamente.");
      return false;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  const Container = admin ? "section" : "main";
  return <Container className="bets-page">
    <header className="game-heading"><div><h1>{admin ? "Mercados de apostas" : "Apostas"}</h1><p>Eventos do RPG · Saldo fictício</p></div>
      <button className="quiet" disabled={busy} onClick={()=>refresh()}>Atualizar mercados</button></header>
    {admin && page && <MarketCreator teams={page.teams} send={send} busy={busy}/>}
    <p role="status">{message}</p>
    {!page && !message && <p>Carregando mercados…</p>}
    {page?.markets.length === 0 && <p>Nenhum mercado publicado.</p>}
    <div className="bets-markets">{[...(page?.markets ?? [])].sort((a,b)=>Number(b.status==="open")-Number(a.status==="open")||b.created.localeCompare(a.created)).map(market=><MarketCard
      key={market.id} market={market} admin={admin} busy={busy} balance={balance} send={send}/>)}</div>
    {page?.cursor && <button className="quiet" disabled={busy} onClick={()=>refresh(page.cursor)}>Carregar mais mercados</button>}
  </Container>;
}

function MarketCreator({teams,send,busy}:{teams:string[];send:Send;busy:boolean}) {
  const [kind,setKind] = useState<"match"|"custom">("match");
  const [title,setTitle] = useState("");
  const [competition,setCompetition] = useState("");
  const [team,setTeam] = useState("");
  const [options,setOptions] = useState(blank);
  const [pressure,setPressure] = useState(false);
  const [draftPressure,setDraftPressure] = useState<string[]>([]);
  const [draftPreview,setDraftPreview] = useState(false);
  const parsedOptions = options.map(option=>({label:option.label,odds:parseOdds(option.odds),simulated:0}));
  const draftAmounts = options.map((_,index)=>Number(draftPressure[index] ?? 0));
  const validDraft = parsedOptions.every(option=>option.odds>=101&&option.odds<=10_000) &&
    draftAmounts.every(amount=>Number.isSafeInteger(amount)&&amount>=0&&amount<=10_000_000) && draftAmounts.some(Boolean);
  const draft = draftPreview && validDraft ? simulate(parsedOptions,draftAmounts) : null;
  function edit(index:number,key:"label"|"odds",value:string) {
    setOptions(previous=>previous.map((option,i)=>i===index?{...option,[key]:value}:option));
  }
  async function create(event:FormEvent) {
    event.preventDefault();
    const ok = await send({
      action:"create",kind,title:title.trim()||(kind==="match"?options.map(option=>option.label).join(" × "):""),
      competition:competition.trim(),options:parsedOptions, ...(draft && { amounts:draftAmounts }),
    });
    if (ok) {setTitle("");setCompetition("");setOptions(blank);setDraftPressure([]);setDraftPreview(false);}
  }
  return <div className="bets-admin">
    <details className="panel" open><summary>Criar mercado</summary>
      <form className="bets-form" onSubmit={create}>
        <label>Formato<select value={kind} onChange={event=>{setKind(event.target.value as typeof kind);setOptions(blank);}}>
          <option value="match">Confronto ou campeonato</option><option value="custom">Pergunta personalizada</option>
        </select></label>
        <label>{kind==="match"?"Título do mercado (opcional)":"Pergunta"}<input required={kind==="custom"} maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder={kind==="custom"?"Quem vai entrar na luta?":"Final internacional"}/></label>
        <label>Competição ou evento (opcional)<input maxLength={100} value={competition} onChange={e=>setCompetition(e.target.value)}/></label>
        {options.map((option,index)=><div className="bets-pair" key={index}>
          <label>Opção {index+1}<input required maxLength={80} list={kind==="match"?"bet-teams":undefined} value={option.label} onChange={e=>edit(index,"label",e.target.value)}/></label>
          <label>Odd<input required inputMode="decimal" value={option.odds} onChange={e=>edit(index,"odds",e.target.value)}/></label>
        </div>)}
        <datalist id="bet-teams">{teams.map(name=><option key={name} value={name}/>)}</datalist>
        <details><summary>Simular antes de publicar</summary>
          <div className="bets-form">
            {options.map((option,index)=><label key={index}>Pressão simulada em US$ · {option.label || `Opção ${index+1}`}
              <input type="number" min={0} max={10000000} value={draftPressure[index]??"0"} onChange={e=>{
                const value=e.target.value;
                setDraftPressure(values=>options.map((_,i)=>i===index?value:values[i]??"0"));
                setDraftPreview(false);
              }}/></label>)}
            <button type="button" className="quiet" disabled={!validDraft} onClick={()=>setDraftPreview(!draftPreview)}>{draftPreview?"Remover simulação":"Simular odds"}</button>
            {draft && <p role="status">Cotações para publicação · {draft.map((option,index)=>`${option.label||index+1} ${formatOdds(option.odds)}`).join(" · ")}</p>}
          </div>
        </details>
        <div className="bets-actions">
          <button type="button" className="quiet" disabled={options.length>=12} onClick={()=>setOptions([...options,{label:"",odds:"2,00"}])}>Adicionar opção</button>
          {options.length>2 && <button type="button" className="quiet" onClick={()=>setOptions(options.slice(0,-1))}>Remover última</button>}
          {kind==="custom" && <button type="button" className="quiet" onClick={()=>setOptions([{label:"Sim",odds:"2,00"},{label:"Não",odds:"2,00"}])}>Usar Sim / Não</button>}
          <button className="spin" disabled={busy}>Publicar mercado</button>
        </div>
      </form>
    </details>
    <details className="panel" onToggle={event=>setPressure(event.currentTarget.open)}><summary>Times cadastrados ({teams.length})</summary>
      {pressure && <><ul className="team-list">{teams.map(name=><li key={name}>{name}</li>)}</ul><form className="bets-form" onSubmit={async e=>{e.preventDefault();if(await send({action:"team",name:team}))setTeam("");}}>
        <label>Novo time<input value={team} onChange={e=>setTeam(e.target.value)} maxLength={80} required/></label><button className="quiet" disabled={busy}>Cadastrar time</button>
      </form></>}
    </details>
  </div>;
}

function MarketCard({ market, admin, busy, balance, send }: {market:ListedMarket;admin:boolean;busy:boolean;balance?:number;send:Send}) {
  const [choice,setChoice] = useState<number>();
  const [stake,setStake] = useState(String(minStake));
  const [amounts,setAmounts] = useState<string[]>(market.options.map(()=> "0"));
  const [manual,setManual] = useState<string[]>();
  const [preview,setPreview] = useState(false);
  const [resolution,setResolution] = useState<"settle"|"cancel">();
  const betId = useRef<string | undefined>(undefined);
  const selected = choice === undefined ? undefined : market.options[choice];
  const vector = amounts.map(Number);
  const validSimulation = vector.every(amount=>Number.isInteger(amount)&&amount>=0&&amount<=10_000_000)&&vector.some(Boolean);
  const simulated = preview && validSimulation ? simulate(market.options,vector) : null;
  const command = (action:string, extra = {}) => send({action,id:market.id,version:market.version,...extra});
  const wager = Number(stake);

  return <article className="panel market-card">
    <header><div><small>{market.competition || (market.kind==="match"?"Confronto":"Mercado personalizado")}</small><h2>{market.title}</h2></div><span className="bet-status" data-status={market.status}>{status[market.status]}</span></header>
    {market.moved && <p className="bet-note">Movimento simulado da casa</p>}
    {market.status === "closed" && <p className="bet-note">Apostas encerradas. Os bilhetes aceitos aguardam a definição do vencedor.</p>}
    <div className="bet-options">{market.options.map((option,index)=><button key={index} type="button" disabled={busy||market.status!=="open"}
      aria-pressed={choice===index} onClick={()=>{setChoice(index);betId.current=undefined;}}>
      <span>{option.label}{market.winner===index ? " · Vencedor" : ""}</span><strong>{formatOdds(option.odds)}</strong>
    </button>)}</div>
    {!admin && selected && market.status==="open" && <form className="bets-form bet-ticket" onSubmit={async event=>{
      event.preventDefault();
      betId.current ??= crypto.randomUUID();
      if (await command("bet",{choice,stake:wager,odds:selected.odds,ticket:betId.current})) {setChoice(undefined);betId.current=undefined;}
    }}>
      <label>Valor em US$<input type="number" min={minStake} max={maxStake} step={1} required value={stake} onChange={e=>{setStake(e.target.value);betId.current=undefined;}}/></label>
      <p>Retorno potencial <strong>{validStake(wager)?money(payout(wager,selected.odds)):"—"}</strong></p>
      <button className="spin" disabled={busy||!validStake(wager)||wager>(balance??0)}>Apostar em {selected.label}</button>
      {validStake(wager)&&wager>(balance??0)&&<small>Saldo insuficiente.</small>}
    </form>}
    {market.tickets.length>0 && <details className="ticket-history"><summary>Minhas apostas ({market.tickets.length})</summary><ul>
      {market.tickets.map(ticket=><li key={ticket.id}><span>{market.options[ticket.choice].label} · {formatOdds(ticket.odds)} · {money(ticket.stake)}</span>
        <strong>{market.status==="settled"||market.status==="cancelled"?money(ticket.payout):"Pendente"}</strong></li>)}
    </ul></details>}
    {admin && (market.status==="open"||market.status==="closed") && <div className="market-admin">
      {market.status==="open" && <details><summary>Odds e simulação</summary>
        <p className="bet-note">A simulação altera as cotações futuras. As apostas registradas mantêm a odd aceita.</p>
        <div className="bets-form">
          {market.options.map((option,index)=><div className="bets-pair" key={index}>
            <label>{option.label} · Odd manual<input inputMode="decimal" value={manual?.[index]??formatOdds(option.odds)} onChange={e=>{
              const values=manual??market.options.map(o=>formatOdds(o.odds));
              setManual(values.map((value,i)=>i===index?e.target.value:value));
            }}/></label>
            <label>Pressão simulada em US$<input type="number" min={0} max={10000000} value={amounts[index]} onChange={e=>{setAmounts(values=>values.map((v,i)=>i===index?e.target.value:v));setPreview(false);}}/></label>
          </div>)}
          {simulated && <ul>{simulated.map((option,index)=><li key={index}>{option.label} · {formatOdds(market.options[index].odds)} → <strong>{formatOdds(option.odds)}</strong></li>)}</ul>}
          <div className="bets-actions">
            <button className="quiet" disabled={busy||!manual} onClick={async()=>{if(manual&&await command("odds",{odds:manual.map(parseOdds)})){setManual(undefined);setPreview(false);}}}>Salvar odds manuais</button>
            <button className="quiet" disabled={busy||!validSimulation} onClick={()=>setPreview(true)}>Simular odds</button>
            <button className="spin" disabled={busy||!simulated} onClick={async()=>{if(await command("simulate",{amounts:vector})){setPreview(false);setAmounts(market.options.map(()=> "0"));setManual(undefined);}}}>Aplicar simulação</button>
          </div>
        </div>
      </details>}
      <div className="bets-actions">
        {market.status==="open" ? <button className="quiet" disabled={busy} onClick={async()=>{
          if (await command("close")) {setChoice(undefined);setResolution(undefined);setPreview(false);}
        }}>Fechar apostas</button>
          : <button className="quiet" disabled={busy} onClick={()=>setResolution("settle")}>Definir vencedor</button>}
        <button className="quiet" disabled={busy} onClick={()=>setResolution("cancel")}>Cancelar mercado</button>
      </div>
      {resolution && <form className="bets-form" onSubmit={async e=>{e.preventDefault();if(await command(resolution,{choice}))setResolution(undefined);}}>
        {resolution==="settle"?<label>Vencedor<select required value={choice??""} onChange={e=>setChoice(e.target.value===""?undefined:Number(e.target.value))}>
          <option value="">Escolha o resultado</option>{market.options.map((option,index)=><option key={index} value={index}>{option.label}</option>)}
        </select></label>:<p>Todas as apostas deste mercado serão devolvidas.</p>}
        <div className="bets-actions"><button type="button" className="quiet" onClick={()=>setResolution(undefined)}>Voltar</button>
          <button className="spin" disabled={busy}>{resolution==="settle"?"Confirmar resultado e pagar":"Confirmar cancelamento"}</button></div>
      </form>}
    </div>}
  </article>;
}
