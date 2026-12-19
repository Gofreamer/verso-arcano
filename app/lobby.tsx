import { ArrowUpRight, CircleDot, Plane, Spade, Sparkles } from "lucide-react";

export default function Lobby({ choose }: {
  choose: (game: "slot" | "cards" | "pool" | "flight") => void;

}) {
  return <main className="lobby">
    <header className="lobby-heading">
      <div><p>Verso Arcano</p><h1>Salão de jogos</h1></div>

    </header>
    <div className="lobby-games">
      <button type="button" className="lobby-game lobby-slot" onClick={() => choose("slot")}>
        <span className="lobby-game-copy"><Sparkles size={19}/><span><strong>A Cova do Tigre</strong><small>Caça-níquel de três rolos</small></span><ArrowUpRight size={21}/></span>
      </button>
      <button type="button" className="lobby-game lobby-cards" onClick={() => choose("cards")}>
        <span className="lobby-game-copy"><Spade size={19}/><span><strong>Blackjack</strong><small>Mesa de cartas</small></span><ArrowUpRight size={21}/></span>
      </button>
      <button type="button" className="lobby-game lobby-pool" onClick={() => choose("pool")}>
        <span className="lobby-game-copy"><CircleDot size={19}/><span><strong>Sinuca do Tigre</strong><small>Bola 8 contra o mestre da mesa</small></span><ArrowUpRight size={21}/></span>
      </button>
      <button type="button" className="lobby-game lobby-flight" onClick={() => choose("flight")}>
        <span className="lobby-game-copy"><Plane size={19}/><span><strong>Aviãozinho da Cova</strong><small>Retire as fichas antes de o avião sumir</small></span><ArrowUpRight size={21}/></span>
      </button>
    </div>
  </main>;
}
