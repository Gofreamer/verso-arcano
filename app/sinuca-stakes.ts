import type { Match } from "./sinuca-engine";
import { minStake, maxStake } from "./slot";

export { minStake, maxStake };
export const LEGACY_ENTRY = 1_000;
export const poolPayout = (winner: Match["winner"], entry: number) =>
  winner === "player" ? entry * 3 : winner === "draw" ? entry : 0;
