export const TAKEOFF_DELAY_MS = 2200;
export const GROWTH_MS = 6500;
export const MAX_MULTIPLIER = 100;

function hundredths(elapsedMs: number) {
  return Math.floor(100 * Math.min(MAX_MULTIPLIER, Math.exp(Math.max(0, elapsedMs) / GROWTH_MS)));
}

/** Public animation helper; no outcome or timing from the client is trusted by the route. */
export function growth(elapsedMs: number) {
  return hundredths(elapsedMs) / 100;
}

export type Flight = {
  id: string;
  stake: number;
  startsAt: number;
  crashAt: number;
  cashout?: { at: number; multiplier: number; payout: number };
};

function sample(): number {
  return (crypto.getRandomValues(new Uint32Array(1))[0] + 0.5) / 0x1_0000_0000;
}

export function createFlight(id: string, stake: number, now: number, random = sample): Flight {
  const startsAt = now + TAKEOFF_DELAY_MS;
  // Independent draws. Survival to x (before rounding/cap) is 0.97 / x.
  const point = Math.max(1, Math.min(MAX_MULTIPLIER, 0.97 / random()));
  const duration = Math.ceil(Math.log(point) * GROWTH_MS) + (point === MAX_MULTIPLIER ? 1 : 0);
  return { id, stake, startsAt, crashAt: startsAt + duration };
}

export type FlightView = {
  id: string;
  stake: number;
  phase: "waiting" | "flying" | "crashed" | "cashed";
  startsAt: number;
  multiplier: number;
  payout: number;
  endedAt?: number;
};

export function flightView(flight: Flight, now: number): FlightView {
  const { id, stake, startsAt, cashout, crashAt } = flight;
  // The full stored object must never be serialized into a response.
  const common = { id, stake, startsAt };
  if (cashout) return { ...common, phase: "cashed", endedAt: cashout.at, multiplier: cashout.multiplier, payout: cashout.payout };
  if (now >= crashAt) return { ...common, phase: "crashed", endedAt: crashAt, multiplier: growth(crashAt - startsAt), payout: 0 };
  if (now < startsAt) return { ...common, phase: "waiting", multiplier: 1, payout: 0 };
  return { ...common, phase: "flying", multiplier: growth(now - startsAt), payout: 0 };
}

export function cashoutFlight(flight: Flight, at: number): Flight & {cashout: NonNullable<Flight["cashout"]>} | null {
  if (flight.cashout || at < flight.startsAt || at >= flight.crashAt) return null;
  const cents = hundredths(at - flight.startsAt);
  // Calculate from integer hundredths, then round down to whole fictional credits.
  const payout = Math.floor(flight.stake * cents / 100);
  return { ...flight, cashout: { at, multiplier: cents / 100, payout } };
}

export type FlightResponse = {
  balance: number;
  serverNow: number;
  flight: FlightView | null;
  error?: string;
};
