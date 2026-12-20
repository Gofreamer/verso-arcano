import test from "node:test";
import assert from "node:assert/strict";
import { aimGuide, chooseBotShot, groupFor, newMatch, playShot, POCKETS, RADIUS, TABLE_H, TABLE_W, type Ball, type Match } from "../app/sinuca-engine";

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
  const nearCushion = travel.findIndex(b => b.y === TABLE_H - RADIUS);
  assert.ok(nearCushion >= 0 && travel[nearCushion + 1].y < travel[nearCushion].y);
  assert.deepEqual(replay.potted, [9]);
  assert.equal(match.turn, "bot");
});

test("central breaks spread the rack without overlaps or different server outcomes", () => {
  for (const power of [.95,1]) {
    const start=newMatch(72);
    const shot={angle:0,power};
    const {match,replay}=playShot(start,shot);
    const silent=playShot(start,shot,false);
    assert.deepEqual(silent.match,match);
    assert.deepEqual(silent.replay.potted,replay.potted);
    assert.equal(silent.replay.frames.length,0);
    const spread=start.balls.slice(1).filter(b=>{
      const end=match.balls.find(v=>v.id===b.id);
      return end && Math.hypot(end.x-b.x,end.y-b.y)>=100;
    });
    assert.ok(spread.length>=6);
    assert.ok(replay.times.at(-1)!>2500 && replay.times.at(-1)!<6000);
    for(const f of replay.frames)for(const [i,a] of f.entries()){
      for(const b of f.slice(i+1))assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>=2*RADIUS-.05);
    }
  }
});

const straight = (offset:number) => playShot(game([
  {id:0,x:198,y:200},{id:1,x:390,y:200+offset}
]),{angle:0,power:.55}).replay.frames.slice(0,-1);

test("head-on transfer and cut preserve tangential motion",()=>{
  const direct=straight(0);
  const hit=direct.findIndex(f=>f[1].x>390);
  assert.ok(direct[hit][0].x<369 && direct[hit+1][1].x-direct[hit][1].x>20);
  const cut=straight(11);
  const i=cut.findIndex(f=>f[1].x>390);
  const [a,b]=cut[i], [c,d]=cut[i+1];
  const ax=c.x-a.x, ay=c.y-a.y, bx=d.x-b.x, by=d.y-b.y;
  assert.ok(ax>0 && ay<0 && bx>0 && by>0);
  assert.ok(Math.abs(by/bx-1/Math.sqrt(3))<.01);
  assert.ok(Math.abs((ax*bx+ay*by)/(Math.hypot(ax,ay)*Math.hypot(bx,by)))<.04);
});

test("a fine edge transfers momentum while exact tangency and a miss do not",()=>{
  assert.ok(straight(21.9).some(f=>f[1].y>223));
  for(const offset of [22,22.1]){
    assert.ok(straight(offset).every(f=>f[1].x===390 && f[1].y===200+offset));
  }
});

test("rolling slows continuously and stronger strokes take longer",()=>{
  let lastTime=0,lastDistance=0;
  for(const power of [.12,.18,.25,.35]){
    const {frames,times}=playShot(game([{id:0,x:198,y:170}]),{angle:0,power}).replay;
    // Rule-based cue replacement after a foul isn't part of the motion.
    assert.equal(times.length,frames.length-1);
    let speed=Infinity;
    for(let i=1;i<times.length;i++){
      const dt=times[i]-times[i-1];
      const dx=frames[i][0].x-frames[i-1][0].x;
      if(!dt){assert.equal(dx,0);continue;}
      const next=dx*1000/dt;
      assert.ok(dt>0 && dx>=0 && next<=speed+2);
      speed=next;
    }
    const distance=frames.at(-2)![0].x-198;
    assert.ok(speed<8 && distance>lastDistance && times.at(-1)!>lastTime);
    lastTime=times.at(-1)!;lastDistance=distance;
  }
});

test("side shelf accepts a clean approach but lets a ball roll across the mouth",()=>{
  const run=(x:number,y:number,angle:number)=>playShot(game([{id:0,x,y}]),{angle,power:.32}).replay;
  const clean=run(450,170,-Math.PI/2);
  assert.deepEqual(clean.potted,[0]);
  const lip=clean.frames.slice(0,-1).filter(f=>f.length).at(-1)![0];
  assert.ok(lip.y<=5 && lip.x===450);
  const across=run(340,12,0);
  assert.deepEqual(across.potted,[]);
  assert.ok(across.frames.some(f=>f[0].x>500 && f[0].y===12));
  const jaw=run(469,170,-Math.PI/2);
  assert.deepEqual(jaw.potted,[]);
  assert.ok(jaw.frames.some(f=>f[0].x<466));
  assert.deepEqual(run(140,140,-3*Math.PI/4).potted,[0]);
});

test("one rail reverses and attenuates the normal velocity",()=>{
  const {frames}=playShot(game([{id:0,x:280,y:100}]),{angle:-Math.PI/2,power:.25}).replay;
  const peak=frames.findIndex(f=>f[0].y===RADIUS);
  assert.ok(peak>0 && frames[peak-1][0].y>RADIUS && frames[peak+1][0].y>RADIUS);
  const stop=frames.at(-2)![0];
  assert.ok(stop.x===280 && stop.y>100 && stop.y<186);
});

test("Especialista and its default preserve the previous production choices", () => {
  // Golden choices recorded from df5dda4dac1d4819b9bfebf198a399f667cdffa7.
  const cases = [
    {seed: 0, angle: -0.17756479139666728, power: 0.3353952134949873},
    {seed: 5, angle: 0.39536972661137704, power: 0.48449812479203763},
    {seed: 19, angle: -1.203474284000372, power: 0.4989956907194696},
  ];
  for (const {seed,angle,power} of cases) {
    const rack = newMatch(seed);
    delete rack.playerGroup; // Saved before open-table rules, retaining player solids.
    const table = playShot(rack, {angle:seed/1000 - .006,power:1},false).match;
    table.turn = "bot";
    const chosen = chooseBotShot(table,"especialista");
    assert.deepEqual(chosen,chooseBotShot(table));
    assert.ok(Math.abs(chosen.angle-angle)<1e-12 && Math.abs(chosen.power-power)<1e-12);
  }
});

test("Noobinho can finish an open straight pot; all levels choose repeatable valid shots", () => {
  const table=game([{id:0,x:450,y:200},{id:9,x:450,y:76},{id:8,x:650,y:280}],{turn:"bot",shots:4});
  const immutable=structuredClone(table);
  for(const level of ["noobinho","especialista","infernal"] as const) {
    const shot = chooseBotShot(table,level);
    assert.deepEqual(shot,chooseBotShot(table,level));
    assert.ok(Number.isFinite(shot.angle) && shot.power>=.12 && shot.power<=1);
    assert.deepEqual(playShot(table,shot,true).match,playShot(table,shot,false).match);
  }
  assert.deepEqual(playShot(table,chooseBotShot(table,"noobinho"),false).replay.potted,[9]);
  assert.deepEqual(table,immutable);
});

test("Infernal finds a cushion escape and pot when Especialista hands the table over", () => {
  const table=game([
    {id:0,x:854.82,y:354.25},{id:3,x:586.45,y:318.37},
    {id:8,x:820.74,y:347.91},{id:15,x:686.47,y:234.68},
  ],{turn:"bot",shots:14});
  const regular=playShot(table,chooseBotShot(table,"especialista"),false);
  const harder=playShot(table,chooseBotShot(table,"infernal"),true);
  assert.deepEqual(regular.replay.potted,[]);
  assert.equal(regular.match.turn,"player");
  assert.deepEqual(harder.replay.potted,[15]);
  assert.equal(harder.match.turn,"bot");
  assert.equal(harder.match.winner,null);
});

test("Infernal wins a majority against Especialista across seeded matches with alternating sides", () => {
  let wins = 0;
  for(let seed=1;seed<=40;seed++) {
    let table = newMatch(9541+seed*11149);
    const hard = seed % 2 ? "bot" : "player";
    while(!table.winner) {
      const shot=chooseBotShot(table,table.turn===hard?"infernal":"especialista");
      table=playShot(table,shot,false).match;
      assert.ok(table.shots<=60);
    }
    if(table.winner===hard) wins++;
  }
  assert.ok(wins>=24,"Infernal wins: "+wins);
});

test("bank preview agrees with the real cushion's damped oblique reflection", () => {
  const cue = { id: 0, x: 150, y: 120 };
  const ready = game([cue, { id: 8, x: 750, y: 380 }]);
  const angle = Math.atan2(-109, 100);
  const guide = aimGuide(ready, angle)!;
  assert.ok(Math.abs(guide.x - 250) < .001);
  assert.ok(Math.abs(guide.y - 11) < .001);
  assert.ok(guide.bank);
  const outSlope = .82 * 109 / 100;
  assert.ok(Math.abs(guide.bank.x - (250 + (TABLE_H - 2 * RADIUS) / outSlope)) < .001);
  assert.ok(Math.abs(guide.bank.y - (TABLE_H - RADIUS)) < .001);

  const replay = playShot(ready, { angle, power: .72 }).replay;
  const moving = replay.frames.map(frame => frame.find(v => v.id === 0)!);
  const after = moving.find(v => v && v.x > 380 && v.y > 40);
  assert.ok(after);
  assert.ok(Math.abs(after.y - (guide.y + (after.x - guide.x) * outSlope)) < 3);
});

test("bank preview stops at first reflected ball and keeps direct hits unchanged", () => {
  const cue = { id: 0, x: 150, y: 120 };
  const angle = Math.atan2(-109, 100);
  const onBank = { id: 1, x: 450, y: RADIUS + 200 * .82 * 109 / 100 };
  const ready = game([cue, onBank, { id: 8, x: 750, y: 380 }]);
  const guide = aimGuide(ready, angle)!;
  assert.equal(guide.target, undefined);
  assert.ok(guide.bank);
  assert.ok(guide.bank.x < onBank.x);
  assert.ok(Math.abs(Math.hypot(guide.bank.x - onBank.x, guide.bank.y - onBank.y) - 2 * RADIUS) < .001);
  const outcome = playShot(ready, { angle, power: .72 }, false);
  assert.doesNotMatch(outcome.match.message, /primeiro contato inválido/);

  const direct = aimGuide(game([white, nearTop(1)]), -Math.PI / 2)!;
  assert.equal(direct.target?.id, 1);
  assert.equal(direct.bank, undefined);
  assert.equal(direct.y, 120 + 2 * RADIUS);
});

test("bank preview reaches a side pocket shelf but never predicts a bounce off an opening", () => {
  const cue = { id: 0, x: 600, y: 280 };
  const blank = game([cue, { id: 8, x: 750, y: 380 }]);
  const angle = Math.atan2(-275, 289 + 439 / .82);
  const guide = aimGuide(blank, angle)!;
  assert.ok(guide.bank);
  assert.ok(Math.abs(guide.x - (TABLE_W - RADIUS)) < .001);
  assert.ok(Math.abs(guide.bank.x - TABLE_W / 2) < .001);
  assert.ok(Math.abs(guide.bank.y - 5) < .001);
  assert.ok(playShot(blank, { angle, power: .8 }, false).replay.potted.includes(0));

  const middle = game([white]);
  for (const point of [[450, 0], [428, 11], [11, 11], [24, 11], [11, TABLE_H - 21]]) {
    const first = aimGuide(middle, Math.atan2(point[1] - white.y, point[0] - white.x));
    assert.ok(first && !first.bank, `unexpected bank while aiming at ${point}`);
  }
});

test("the break keeps the table open and a legal pot of either color keeps the turn", () => {
  assert.equal(newMatch().playerGroup, null);
  assert.equal(groupFor(newMatch(), "player"), null);
  for (const id of [1, 9]) {
    const ready = game([white, nearTop(id), away(8)], {playerGroup: null, shots: 0});
    const result = playShot(ready, up, false);
    assert.deepEqual(result.replay.potted, [id]);
    assert.equal(result.match.turn, "player");
    assert.equal(result.match.playerGroup, null);
    assert.match(result.match.message, /segue aberta/);
  }
});

test("the first legal post-break pot assigns its color to the shooter on either side", () => {
  for (const side of ["player", "bot"] as const) for (const id of [1, 9]) {
    const ready = game([white, nearTop(id), away(8)], {playerGroup: null, turn: side});
    const result = playShot(ready, up);
    assert.equal(result.match.turn, side);
    assert.equal(groupFor(result.match, side), id === 1 ? "solids" : "stripes");
    assert.equal(groupFor(result.match, side === "player" ? "bot" : "player"), id === 1 ? "stripes" : "solids");
    assert.deepEqual(result.replay.potted, [id]);
    assert.equal(ready.playerGroup, null);
    assert.deepEqual(result.match, playShot(ready, up, false).match);
  }
});

test("two colors in one shot select the first actual pot, not the ball array's order", () => {
  const balls = [
    {id:0,x:404.15146462619305,y:147.34282464487478},
    {id:1,x:463.24831261485815,y:43.60813682433218},
    {id:9,x:452.48927991092205,y:74.96873777825385},
    {id:8,x:750,y:340},
  ];
  const shot = {angle:-1.1023685615308212,power:0.46285486362874506};
  for (const order of [balls, [balls[0], balls[2], balls[1], balls[3]]]) {
    const result = playShot(game(order, {playerGroup: null, turn: "bot"}), shot);
    assert.deepEqual(result.replay.potted, [1, 9]);
    assert.equal(result.match.playerGroup, "stripes");
    assert.equal(result.match.turn, "bot");
  }
});

test("an open-table scratch never assigns a group; the early black does not assign one either", () => {
  const scratch = playShot(game([white, away(1), away(8)], {playerGroup: null}), up);
  assert.deepEqual(scratch.replay.potted, [0]);
  assert.equal(scratch.match.playerGroup, null);
  assert.equal(scratch.match.turn, "bot");
  const early = playShot(game([white, nearTop(8), away(1)], {playerGroup: null}), up);
  assert.deepEqual(early.replay.potted, [8]);
  assert.equal(early.match.playerGroup, null);
  assert.equal(early.match.winner, "bot");
  const last = playShot(game([white, nearTop(8)], {playerGroup: null}), up);
  assert.equal(last.match.playerGroup, null);
  assert.equal(last.match.winner, "player");
});

test("inverted groups determine first-contact fouls and eligibility for the 8", () => {
  const reversed = {playerGroup: "stripes"} as const;
  const foul = playShot(game([white, nearTop(1), away(9), {id:8,x:650,y:250}], reversed), up);
  assert.match(foul.match.message, /^Falta: primeiro contato/);
  const early = playShot(game([white, nearTop(8), away(9)], reversed), up);
  assert.equal(early.match.winner, "bot");
  const clear = playShot(game([white, nearTop(8), away(1)], reversed), up);
  assert.equal(clear.match.winner, "player");
  const legacy = playShot(game([white, nearTop(1), away(8)]), up);
  assert.equal(legacy.match.turn, "player");
  assert.equal(legacy.match.playerGroup, undefined);
  assert.equal(groupFor(legacy.match, "player"), "solids");
});

test("every bot tier can claim solids on an open table and play its actual group thereafter", () => {
  for (const difficulty of ["noobinho", "especialista", "infernal"] as const) {
    for (const playerGroup of [null, "stripes", "solids"] as const) {
      const id = playerGroup === "solids" ? 9 : 1;
      const ready = game([{id:0,x:450,y:220}, {id,x:450,y:90}, {id:8,x:750,y:330}],
        {playerGroup, turn:"bot"});
      const result = playShot(ready, chooseBotShot(ready, difficulty), false);
      assert.deepEqual(result.replay.potted, [id], difficulty);
      assert.equal(result.match.turn, "bot");
      assert.equal(groupFor(result.match, "bot"), id === 1 ? "solids" : "stripes");
    }
  }
});
