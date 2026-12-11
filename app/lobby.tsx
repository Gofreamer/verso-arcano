import { ArrowUpRight, Spade, Sparkles } from "lucide-react";

export default function Lobby({ choose, balance }: {
  choose: (game: "slot" | "cards") => void;
  balance?: string;
}) {
  return <main className="lobby">
    <header className="lobby-heading">
      <div><p>Verso Arcano</p><h1>Salão de jogos</h1></div>
      <div className="lobby-balance"><span>Saldo fictício</span><strong>{balance ?? "—"}</strong></div>
    </header>
    <div className="lobby-games">
      <button type="button" className="lobby-game lobby-slot" onClick={() => choose("slot")}>
        <span className="lobby-game-copy"><Sparkles size={19}/><span><strong>A Cova do Tigre</strong><small>Caça-níquel de três rolos</small></span><ArrowUpRight size={21}/></span>
      </button>
      <button type="button" className="lobby-game lobby-cards" onClick={() => choose("cards")}>
        <span className="lobby-game-copy"><Spade size={19}/><span><strong>Blackjack</strong><small>Mesa de cartas</small></span><ArrowUpRight size={21}/></span>
      </button>
    </div>
  </main>;
}
