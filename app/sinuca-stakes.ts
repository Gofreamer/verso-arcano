import type { Match } from "./sinuca-engine";
import { minStake, maxStake } from "./slot";
import { DEFAULT_POOL_DIFFICULTY, POOL_DIFFICULTIES, type PoolDifficulty } from "./api/sinuca/difficulty";

export { minStake, maxStake };
export const LEGACY_ENTRY = 1_000;
export const poolPayout = (winner: Match["winner"], entry: number, difficulty: PoolDifficulty = DEFAULT_POOL_DIFFICULTY) =>
  winner === "player" ? entry * POOL_DIFFICULTIES[difficulty].multiplier : winner === "draw" ? entry : 0;
