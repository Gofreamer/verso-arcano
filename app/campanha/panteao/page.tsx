import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Heading, Empty } from "@/components/ui";
import { read, session } from "@/lib/auth";

export default async function Pantheon() {
  const {db,master}=await session();
  const gods=read(await db.from("pantheon").select("*"));
  return <div className="pantheon-wiki">
    <Heading label="CRENÇAS E TRADIÇÕES" title="Panteão">
      <p className="pantheon-intro">As crenças dos povos, os divinos a quem dirigem suas preces e as tradições que dão forma aos seus cultos.</p>
    </Heading>
    <div className="pantheon-preface">
      <span className="pantheon-kicker">O culto pelas esferas</span>
      <p>Nos templos, os fiéis se reúnem diante de uma esfera. Algumas vezes, uma voz responde. Fora dela, as manifestações são raras. As aparências dos divinos permanecem desconhecidas para o público. Apenas os mais íntimos já os viram.</p>
    </div>
    {!gods.length && <Empty>Os registros do Panteão ainda não foram publicados.</Empty>}
    {[{id:"general",title:"Os grandes cultos",description:"Os sete deuses mais cultuados entre os povos."},
      {id:"elven",title:"Divindades Élficas",description:"Thes'ni e Oth'raun são os deuses cultuados pelos elfos. Ao lado deles, o Escolhido ocupa uma condição sagrada ao receber a presença de ambos no trono."}].map(group=>{
      const entries=gods.filter(god=>(god.tradition ?? "general")===group.id);
      if(!entries.length) return null;
      return <section className="pantheon-tradition" id={group.id} key={group.id}>
        <div className="pantheon-section-heading"><h2>{group.title}</h2><span>{entries.length} artigos disponíveis</span></div>
        <p className="pantheon-tradition-description">{group.description}</p>
    <div className="pantheon-grid">{entries.map(god=><Link className="deity-card" data-deity={god.color} href={"/campanha/panteao/"+god.id} key={god.id}>
      <div className="deity-orb-stage" aria-hidden="true">{god.throne ? <div className="deity-throne"/> : <><div className="deity-orb"/><span className="deity-orb-base"/></>}</div>
      <div className="deity-card-content">
        <span className="pantheon-kicker">{god.domains}</span><h2>{god.name}</h2><p className="deity-title">{god.title}</p>
        <p className="deity-summary">{god.summary}</p>
        <span className="deity-read">{master && !god.published ? "Artigo oculto · Editar" : "Consultar registro"}<ArrowUpRight size={15}/></span>
      </div>
    </Link>)}</div></section>;
    })}
    <p className="pantheon-footnote">As esferas ilustram os meios de culto. As cores são uma convenção visual deste arquivo.</p>
  </div>;
}
