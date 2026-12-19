import test from "node:test";
import assert from "node:assert/strict";
import { aimGuide, chooseBotShot, newMatch, playShot, POCKETS, RADIUS, TABLE_H, TABLE_W, type Ball, type Match } from "../app/sinuca-engine";

const game = (balls: Ball[], overrides: Partial<Match> = {}): Match => ({
  balls, turn: "player", winner: null, shots: 2, message: "", ...overrides,
});
const up = { angle: -Math.PI / 2, power: 0.46 };
const white = { id: 0, x: 450, y: 250 };
const nearTop = (id: number) => ({ id, x: 450, y: 120 });
const away = (id: number) => ({ id, x: 645, y: 260 });

test("rack is deterministic but seeded; black is central and rear corners have one of each set", () => {
  const a = newMatch(123);
  assert.deepEqual(newMatch(123), a);
  assert.notDeepEqual(newMatch(951), a);
  assert.deepEqual(a.balls.map(ball => ball.id).sort((x, y) => x - y), Array.from({ length: 16 }, (_, id) => id));
  assert.equal(a.balls.find(ball => ball.id === 8)?.y, TABLE_H / 2);
  const tail = a.balls.filter(ball => ball.x === Math.max(...a.balls.map(v => v.x))).sort((x, y) => x.y - y.y);
  assert.notEqual(tail[0].id < 8, tail.at(-1)!.id < 8);
  assert.equal(POCKETS.length, 6);
});

test("guide stops at the first ball, or the rail if the path is clear", () => {
  const ready = game([white, nearTop(1)]);
  const point = aimGuide(ready, -Math.PI / 2);
  assert.ok(point && Math.abs(point.x - 450) < 0.001);
  assert.ok(point && Math.abs(point.y - (120 + 2 * RADIUS)) < 0.001);
  const rail = aimGuide(ready, 0);
  assert.ok(rail && Math.abs(rail.x - (TABLE_W - RADIUS)) < 0.001);
});

test("sunk own ball keeps the turn; replay and state agree and input is unchanged", () => {
  const before = game([white, nearTop(1), away(8), away(9)]);
  before.balls[3] = { id: 9, x: 645, y: 320 };
  const pristine = structuredClone(before);
  const first = playShot(before, up);
  assert.deepEqual(first, playShot(before, up));
  assert.deepEqual(first.match, playShot(before, up, false).match);
  assert.deepEqual(first.replay.potted, [1]);
  assert.equal(first.match.turn, "player");
  assert.deepEqual(first.replay.frames.at(-1), first.match.balls);
  assert.ok(first.replay.frames.length > 2 && first.replay.frames.length <= 55);
  assert.deepEqual(before, pristine);
});

test("no contact and a scratch both hand the turn over and replace the cue ball", () => {
  const noContact = playShot(game([white, away(1), away(8)]), { angle: Math.PI, power: 0.12 });
  assert.equal(noContact.match.turn, "bot");
  assert.match(noContact.match.message, /primeiro contato inválido/);
  assert.equal(noContact.match.balls[0].id, 0);
  const scratch = playShot(game([{ id: 0, x: 450, y: 90 }, away(1)]), { ...up, power: 0.60 });
  assert.deepEqual(scratch.replay.potted, [0]);
  assert.equal(scratch.match.turn, "bot");
  assert.match(scratch.match.message, /branca caiu/i);
  assert.equal(scratch.match.balls.filter(ball => ball.id === 0).length, 1);
});

test("black on break is spotted, early black loses and cleared group can win", () => {
  const balls = [white, nearTop(8), away(1)];
  const breakShot = playShot(game(balls, { shots: 0 }), up);
  assert.equal(breakShot.match.winner, null);
  assert.ok(breakShot.match.balls.some(ball => ball.id === 8));
  assert.equal(playShot(game(balls), up).match.winner, "bot");
  assert.equal(playShot(game([white, nearTop(8), away(9)]), up).match.winner, "player");
});

test("invalid throws and completed matches cannot advance; limit finishes as a draw", () => {
  const ready = game([white, nearTop(1), away(8)]);
  assert.equal(playShot(ready, { angle: NaN, power: 1 }).match, ready);
  assert.equal(playShot(ready, { angle: 0, power: 1.01 }).match, ready);
  const done = game(ready.balls, { winner: "player" });
  assert.equal(playShot(done, up).match, done);
  assert.equal(playShot(game(ready.balls, { shots: 59 }), up).match.winner, "draw");
});

test("Mestre can execute a controlled cut and finish a cleared table", () => {
  const cut = game([{ id: 0, x: 605, y: 280 }, { id: 9, x: 500, y: 165 }, { id: 8, x: 620, y: 230 }], { turn: "bot" });
  assert.ok(playShot(cut, chooseBotShot(cut), false).replay.potted.includes(9));
  const end = game([white, nearTop(8)], { turn: "bot" });
  assert.equal(playShot(end, chooseBotShot(end), false).match.winner, "bot");
});

test("Mestre defeats a simple nearest-ball player across eight seeded tables", () => {
  let wins = 0;
  for (let seed = 1; seed <= 8; seed++) {
    let table = newMatch(seed);
    while (!table.winner) {
      assert.ok(table.shots < 60);
      const cue = table.balls.find(ball => ball.id === 0)!;
      const solids = table.balls.filter(ball => ball.id >= 1 && ball.id <= 7);
      const closest = solids.sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))[0]
        ?? table.balls.find(ball => ball.id === 8)!;
      const playerShot = { angle: Math.atan2(closest.y - cue.y, closest.x - cue.x), power: table.shots ? 0.65 : 1 };
      table = playShot(table, table.turn === "bot" ? chooseBotShot(table) : playerShot, false).match;
    }
    if (table.winner === "bot") wins++;
  }
  assert.ok(wins >= 7, "Won only " + wins + " of 8 seed cases");
});

test("Mestre can use a cushion without moving balls outside the physics", () => {
  const table = game([
    { id: 0, x: 310, y: 202 }, { id: 9, x: 548, y: 399 }, { id: 8, x: 327, y: 175 },
    { id: 1, x: 548, y: 174 }, { id: 2, x: 805, y: 92 }, { id: 3, x: 778, y: 312 },
    { id: 4, x: 770, y: 160 }, { id: 5, x: 600, y: 96 }, { id: 6, x: 223, y: 246 },
    { id: 7, x: 598, y: 359 },
  ], { turn: "bot", shots: 25 });
  const { match, replay } = playShot(table, chooseBotShot(table));
  const travel = replay.frames.flatMap(f => f.filter(b => b.id === 9));
  const nearCushion = travel.findIndex(b => b.y > TABLE_H - RADIUS - 2);
  assert.ok(nearCushion >= 0 && travel[nearCushion + 1].y < travel[nearCushion].y);
  assert.deepEqual(replay.potted, [9]);
  assert.equal(match.turn, "bot");
});
