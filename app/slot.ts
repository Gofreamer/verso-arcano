export const symbols = [
  { id: "tiger", name: "Tigre", weight: 5, payout: 450, pair: 0 },
  { id: "crown", name: "Coroa", weight: 10, payout: 60, pair: 0 },
  { id: "gem", name: "Gema", weight: 15, payout: 24, pair: 0 },
  { id: "moon", name: "Lua", weight: 20, payout: 14, pair: 2 },
  { id: "flame", name: "Chama", weight: 23, payout: 8, pair: 2 },
  { id: "leaf", name: "Folha", weight: 27, payout: 6, pair: 0 },
] as const;

export type SymbolId = typeof symbols[number]["id"];
export type Reels = [SymbolId, SymbolId, SymbolId];
export const minStake = 1_000;
export const maxStake = 500_000;
export const startingBalance = 1_000_000;
export const initialReels: Reels = ["crown", "tiger", "gem"];
export const rtp = symbols.reduce((total, symbol) => {
  const probability = symbol.weight / 100;
  return total + probability ** 3 * symbol.payout + 3 * probability ** 2 * (1 - probability) * symbol.pair;
}, 0);
export const hitRate = symbols.reduce((total, symbol) => {
  const probability = symbol.weight / 100;
  return total + probability ** 3 + (symbol.pair ? 3 * probability ** 2 * (1 - probability) : 0);
}, 0);

export type Round = ReturnType<typeof spin> & { id: string; stake: number };
export type Wallet = { balance: number; revision: number; rounds: Round[] };

export function validStake(stake: unknown): stake is number {
  return typeof stake === "number" && Number.isSafeInteger(stake) && stake >= minStake && stake <= maxStake;
}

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
  const repeated = first === second || first === third ? first : second === third ? second : null;
  const symbol = symbols.find(symbol => symbol.id === repeated);
  const multiplier = first === second && second === third
    ? symbol!.payout
    : symbol?.pair ?? 0;
  return { reels, multiplier, prize: stake * multiplier };
}

