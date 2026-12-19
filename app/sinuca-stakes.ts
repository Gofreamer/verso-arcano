import type { Match } from "./sinuca-engine";

export const POOL_ENTRY = 1_000;
export const POOL_WIN = 3_000;
export const poolPayout = (winner: Match["winner"]) =>
  winner === "player" ? POOL_WIN : winner === "draw" ? POOL_ENTRY : 0;
