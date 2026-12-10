export const symbols = [
  { id: "tiger", name: "Tigre", weight: 5, payout: 50 },
  { id: "crown", name: "Coroa", weight: 10, payout: 20 },
  { id: "gem", name: "Gema", weight: 15, payout: 12 },
  { id: "moon", name: "Lua", weight: 20, payout: 8 },
  { id: "flame", name: "Chama", weight: 23, payout: 6 },
  { id: "leaf", name: "Folha", weight: 27, payout: 4 },
] as const;

export type SymbolId = typeof symbols[number]["id"];
export type Reels = [SymbolId, SymbolId, SymbolId];
export const stakes = [5, 10, 25, 50, 100] as const;
export const startingBalance = 500;
export const initialReels: Reels = ["crown", "tiger", "gem"];

function drawSymbol(roll: number): SymbolId {
  for (const symbol of symbols) {
    if (roll < symbol.weight) return symbol.id;
    roll -= symbol.weight;
  }
  return "leaf";
}

function randomRoll() {
  const bytes = new Uint8Array(1);
  do { crypto.getRandomValues(bytes); } while (bytes[0] >= 200);
  return bytes[0] % 100;
}

export function spin(stake: number, roll = randomRoll) {
  const reels: Reels = [drawSymbol(roll()), drawSymbol(roll()), drawSymbol(roll())];
  const [first, second, third] = reels;
  const multiplier = first === second && second === third
    ? symbols.find(symbol => symbol.id === first)!.payout
    : first === second || second === third || first === third ? 2 : 0;
  return { reels, multiplier, prize: stake * multiplier };
}

