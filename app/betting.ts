export const initialTeams = ["Platinum","Weigon","Rainbow Rox Six","Morning Star","Asgard","Bastard Gran Tubarões XYZ","La Pantera","Ghost's","KOF 12","salvatore"];
export type Option = { label: string; odds: number; simulated: number };
export type Ticket = { uid: string; id: string; choice: number; stake: number; odds: number; payout: number };
export type Market = {
  id: string; title: string; competition: string; kind: "match" | "custom"; created: string;
  status: "open" | "closed" | "settled" | "cancelled"; options: Option[]; moved: boolean;
  winner?: number; tickets: Ticket[];
};
export const formatOdds = (value: number) => (value / 100).toFixed(2).replace(".", ",");
export const payout = (stake: number, odds: number) => Math.floor(stake * odds / 100);

export function simulate(options: Option[], amounts: number[]) {
  const weights = options.map((option,index) => 1_000_000 / option.odds + amounts[index] / 100);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return options.map((option,index) => ({
    ...option,
    simulated: option.simulated + amounts[index],
    odds: Math.min(10_000, Math.max(101, Math.round(100 * total / (weights[index] * 1.05)))),
  }));
}
