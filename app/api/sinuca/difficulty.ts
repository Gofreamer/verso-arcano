export const POOL_DIFFICULTY_IDS = ["noobinho", "especialista", "infernal"] as const;
export type PoolDifficulty = typeof POOL_DIFFICULTY_IDS[number];
export const DEFAULT_POOL_DIFFICULTY: PoolDifficulty = "especialista";

export const POOL_DIFFICULTIES: Record<PoolDifficulty, {
  label: string;
  maxStake: number | null;
  // Total returned on a win, including the original stake.
  multiplier: number;
}> = {
  noobinho: { label: "Noobinho", maxStake: 3_000, multiplier: 3 },
  especialista: { label: "Especialista", maxStake: 500_000, multiplier: 3 },
  infernal: { label: "Infernal", maxStake: null, multiplier: 9 },
};

// The shared wallet stores exact half credits (blackjack 3:2).
export const validPoolWalletBalance = (balance: number) =>
  balance >= 0 && Number.isSafeInteger(balance * 2);

export function poolStakeCeiling(difficulty: PoolDifficulty, balance: number) {
  if (!validPoolWalletBalance(balance)) return 0;
  const mode = POOL_DIFFICULTIES[difficulty];
  const payoutRoom = Number.MAX_SAFE_INTEGER / 2 - balance;
  return Math.floor(Math.min(balance, mode.maxStake ?? Infinity, payoutRoom / (mode.multiplier - 1)));
}
