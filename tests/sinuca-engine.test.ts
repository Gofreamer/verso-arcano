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
  assert.ok(first.replay.frames.length > 2 && first.replay.frames.length <= 170);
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

test("bot selects an actual one-rail bank with a cushion impact before potting", () => {
  const table = game([
    { id: 0, x: 406, y: 45 }, { id: 9, x: 232, y: 135 }, { id: 8, x: 770, y: 194 },
    { id: 1, x: 273, y: 208 }, { id: 2, x: 514, y: 115 }, { id: 3, x: 125, y: 220 },
    { id: 4, x: 490, y: 123 }, { id: 5, x: 228, y: 268 }, { id: 6, x: 49, y: 107 },
    { id: 7, x: 60, y: 384 },
  ], { turn: "bot", shots: 25 });
  const { match, replay } = playShot(table, chooseBotShot(table));
  const rail = replay.events?.filter(e => e.kind === "rail" && e.ballId === 9);
  const pot = replay.events?.find(e => e.kind === "pocket" && e.ballId === 9);
  assert.equal(rail?.length, 1);
  assert.ok(pot && rail && rail[0].timeMs < pot.timeMs);
  assert.equal(pot.pocket, 4);
  assert.deepEqual(replay.potted, [9]);
  assert.equal(match.turn, "bot");
});

test("a hard grazing collision sends the object ball on the geometric contact normal", () => {
  const origin = { id: 1, x: 511, y: 218 };
  const table = game([{ id: 0, x: 300, y: 200 }, origin, away(8)]);
  const { replay } = playShot(table, { angle: 0, power: 1 });
  const firstFrame = replay.frames.find(f => f.some(b => b.id === 1 && Math.hypot(b.x - origin.x, b.y - origin.y) > 1));
  const ball = firstFrame?.find(b => b.id === 1);
  assert.ok(ball);
  const measured = Math.atan2(ball.y - origin.y, ball.x - origin.x);
  const expected = Math.asin(18 / (RADIUS * 2));
  assert.ok(Math.abs(measured - expected) < Math.PI / 180 * 0.15);
  assert.ok(replay.events?.some(e => e.kind === "ball" && e.ballId === 1));
  const noContact = game([{ id: 0, x: 300, y: 190 }, origin, away(8)]);
  assert.ok(!playShot(noContact, { angle: 0, power: 1 }).replay.events?.some(e => e.kind === "ball" && e.ballId === 1));
});

test("side-pocket jaws distinguish a clean mouth, jaw-in, and a rattle that stays out", () => {
  const check = (x: number) => playShot(game([{ id: 0, x, y: 90 }, away(1), { id: 8, x: 600, y: 355 }]), { angle: -Math.PI / 2, power: 0.63 });
  const middle = check(450), inside = check(470), outside = check(475);
  assert.deepEqual(middle.replay.potted, [0]);
  assert.equal(middle.replay.events?.[0].pocket, 1);
  assert.deepEqual(inside.replay.potted, [0]);
  assert.equal(inside.replay.events?.[0].kind, "rail");
  assert.deepEqual(outside.replay.potted, []);
  assert.equal(outside.replay.events?.[0].kind, "rail");
  const bouncingCue = outside.replay.frames.at(-2)?.find(b => b.id === 0);
  assert.ok(bouncingCue && bouncingCue.y > 100);
  assert.equal(aimGuide(game([{ id: 0, x: 450, y: 90 }]), -Math.PI / 2)?.y, -1);
  assert.ok(aimGuide(game([{ id: 0, x: 475, y: 90 }]), -Math.PI / 2)!.y > 0);
});

test("a full break propagates without overlaps or rail escapes and varies between seeded racks", () => {
  const offsets = [-0.012, 0, 0.012];
  let maximumSpread = 0, pots = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) for (const angle of offsets) {
    const setup = newMatch(seed), shot = { angle, power: 1 };
    const live = playShot(setup, shot), instant = playShot(setup, shot, false);
    assert.deepEqual(live.match, instant.match);
    assert.deepEqual(live.replay.potted, instant.replay.potted);
    assert.equal(instant.replay.frames.length, 0);
    assert.equal(live.replay.frameMs, 25);
    assert.ok(live.replay.frames.length <= 170);
    assert.ok(live.replay.events!.every((e,i,list) => !i || list[i - 1].timeMs <= e.timeMs));
    assert.ok(live.replay.events!.every(e => e.timeMs <= 4125));
    assert.ok(live.replay.events!.length <= 100);
    assert.ok(live.replay.frames.flat().every(b => b.x >= -9.1 && b.x <= TABLE_W + 9.1 && b.y >= -9.1 && b.y <= TABLE_H + 9.1));
    const settled = live.replay.frames.at(-2)!;
    assert.ok(settled.every((a, i) => settled.slice(i + 1).every(b => Math.hypot(a.x-b.x,a.y-b.y) >= 2*RADIUS - 0.10)));
    assert.deepEqual(live.replay.frames.at(-1), live.match.balls);
    maximumSpread = Math.max(maximumSpread, setup.balls.filter(b => b.id && !settled.some(p => p.id === b.id && Math.hypot(p.x - b.x, p.y - b.y) < 88)).length);
    pots += live.replay.potted.filter(id => id !== 0).length;
  }
  assert.ok(maximumSpread >= 6);
  assert.ok(pots > 0);
});

test("low power rolls a short distance; medium power travels farther and decelerates gradually", () => {
  const table = game([{ id: 0, x: 220, y: 210 }, { id: 1, x: 450, y: 330 }, away(8)]);
  const last = (power: number) => playShot(table, { angle: 0, power }).replay.frames.at(-2)![0].x - 220;
  assert.ok(last(0.12) > 20 && last(0.12) < 95);
  assert.ok(last(0.35) > 220 && last(0.35) < 640);
  const points = playShot(table, { angle: 0, power: 0.35 }).replay.frames.slice(0, 35).map(f => f[0].x);
  const velocities = points.slice(1).map((x,i) => x - points[i]);
  assert.ok(velocities.every((n,i) => !i || n <= velocities[i-1] + .03));
});
