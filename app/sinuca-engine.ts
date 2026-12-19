// Shared deterministic physics for training, previews and authoritative matches.
export const TABLE_W = 900;
export const TABLE_H = 450;
export const RADIUS = 11;
export const POCKETS: { x: number; y: number }[] = [
  { x: 0, y: 0 }, { x: TABLE_W / 2, y: 0 }, { x: TABLE_W, y: 0 },
  { x: 0, y: TABLE_H }, { x: TABLE_W / 2, y: TABLE_H }, { x: TABLE_W, y: TABLE_H },
];
export type Ball = { id: number; x: number; y: number };
export type Shot = { angle: number; power: number };
export type Side = "player" | "bot";
export type Match = { balls: Ball[]; turn: Side; winner: Side | "draw" | null; shots: number; message: string };
export type Frame = Ball[];
export type ReplayEvent = { timeMs: number; kind: "ball" | "rail" | "pocket"; ballId: number; strength: number; pocket?: number };
export type Replay = { side: Side; shot: Shot; frames: Frame[]; potted: number[]; frameMs?: number; events?: ReplayEvent[] };

type Point = { x: number; y: number };
type Motion = Ball & { vx: number; vy: number };
const D = 2 * RADIUS;
const D2 = D * D;
// Velocities are table units per second. Replay time is not tied to a display refresh rate.
const DT = 1 / 120;
const FRAME_STEP = 3;
const FRAME_MS = 25;
const STEPS = 492;
const STOP = 4;
const DRAG = 125;
const ROLL = 0.68;
const RAIL = 0.83;
const JAW = 0.68;
const MAX_SPEED = 1910;
const BREAK_SPEED = 2450;
const FOOT_SPOT = TABLE_W * 0.75;
const SHOT_LIMIT = 60;
const EPS = 1e-8;
const SIDE_MOUTH = 32;
const CORNER_MOUTH = 29;
const JAW_RADIUS = RADIUS + 1.25;
const MID = TABLE_W / 2;
const RAILS = [
  { vertical: false, edge: 0, sign: 1, lo: CORNER_MOUTH, hi: MID - SIDE_MOUTH },
  { vertical: false, edge: 0, sign: 1, lo: MID + SIDE_MOUTH, hi: TABLE_W - CORNER_MOUTH },
  { vertical: false, edge: TABLE_H, sign: -1, lo: CORNER_MOUTH, hi: MID - SIDE_MOUTH },
  { vertical: false, edge: TABLE_H, sign: -1, lo: MID + SIDE_MOUTH, hi: TABLE_W - CORNER_MOUTH },
  { vertical: true, edge: 0, sign: 1, lo: CORNER_MOUTH, hi: TABLE_H - CORNER_MOUTH },
  { vertical: true, edge: TABLE_W, sign: -1, lo: CORNER_MOUTH, hi: TABLE_H - CORNER_MOUTH },
];
const JAWS = RAILS.flatMap(r => [r.lo, r.hi].map(p => r.vertical ? { x: r.edge, y: p } : { x: p, y: r.edge }));
const launchSpeed = (power: number, breaking: boolean) => (breaking ? BREAK_SPEED : MAX_SPEED) * Math.pow(power, 1.23);
const other = (side: Side): Side => side === "player" ? "bot" : "player";
const belongs = (id: number, side: Side) => side === "player" ? id >= 1 && id <= 7 : id >= 9 && id <= 15;
const label = (side: Side) => side === "player" ? "Você" : "O Mestre";
const rounded = (v: number) => Math.round(v * 100) / 100;
const dist2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const isClear = (balls: Ball[], side: Side) => !balls.some(ball => belongs(ball.id, side));
const target = (game: Match, id: number) => isClear(game.balls, game.turn) ? id === 8 : belongs(id, game.turn);
const valid = (s: Shot) => Number.isFinite(s.angle) && Number.isFinite(s.power) && s.power >= 0.12 && s.power <= 1;

function generator(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function newMatch(seed = 104729): Match {
  const random = generator(seed);
  const shuffled = Array.from({ length: 15 }, (_, index) => index + 1).filter(id => id !== 8);
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const solid = shuffled.splice(shuffled.findIndex(id => id < 8), 1)[0];
  const stripe = shuffled.splice(shuffled.findIndex(id => id > 8), 1)[0];
  const rear = random() < 0.5 ? [solid, stripe] : [stripe, solid];
  const balls: Ball[] = [{ id: 0, x: 198, y: 225 }];
  const spacing = D + 0.58;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const id = row === 2 && col === 1 ? 8
        : row === 4 && col === 0 ? rear[0]
        : row === 4 && col === 4 ? rear[1] : shuffled.pop()!;
      // Seeded sub-pixel rack spacing mimics the tiny differences between real breaks.
      // Preserve the 8 on the center line and the front/rear spot alignment.
      const dx = (random() * 2 - 1) * 0.23;
      const dy = (random() * 2 - 1) * 0.23;
      balls.push({ id,
        x: rounded(FOOT_SPOT + row * spacing * Math.sqrt(3) / 2 + (row > 0 && row < 4 && id !== 8 ? dx : 0)),
        y: rounded(TABLE_H / 2 + (col - row / 2) * spacing + (row && id !== 8 ? dy : 0)),
      });
    }
  }
  return { balls, turn: "player", winner: null, shots: 0, message: "Você abre a mesa. Joga de lisas; o Mestre joga de listradas." };
}

const frame = (balls: Ball[]): Ball[] => balls.map(({ id, x, y }) => ({ id, x: rounded(x), y: rounded(y) }));
function spot(balls: Ball[], id: number, x: number): Ball {
  const y = TABLE_H / 2;
  const free = (v: Point) => balls.every(b => dist2(b, v) > (D + 0.5) ** 2);
  if (free({ x, y })) return { id, x, y };
  for (let dy = 0; dy <= 168; dy += 24) {
    for (let dx = 0; dx <= 144; dx += 24) {
      for (const sx of [1, -1]) for (const sy of [1, -1]) {
        const pos = { x: x + sx * dx, y: y + sy * dy };
        if (free(pos)) return { id, ...pos };
      }
    }
  }
  for (let a = 72; a < TABLE_W - 72; a += 24) for (let b = 72; b < TABLE_H - 72; b += 24) {
    if (free({ x: a, y: b })) return { id, x: a, y: b };
  }
  return { id, x, y };
}

type Impact = { time: number; kind: "ball"; a: Motion; b: Motion }
  | { time: number; kind: "rail"; a: Motion; nx: number; ny: number; jaw?: Point; wall?: number }
  | { time: number; kind: "pocket"; a: Motion; pocket: number };

// First time two circles can touch, measured against their continuous relative trajectory.
function sweep(x: number, y: number, vx: number, vy: number, r: number, max: number) {
  const approach = x * vx + y * vy;
  if (approach >= -EPS) return Infinity;
  const penetration = x * x + y * y - r * r;
  if (penetration <= 0) return 0;
  const vv = vx * vx + vy * vy;
  if (penetration > (-2 * approach) * max || vv <= EPS) return Infinity;
  const disc = approach * approach - vv * penetration;
  if (disc <= EPS) return Infinity;
  const hit = penetration / (-approach + Math.sqrt(disc));
  return hit <= max ? hit : Infinity;
}

function tableImpact(a: Motion, max: number, back = true): Impact | undefined {
  // Away from the perimeter a table collision is impossible this step.
  const reach = Math.max(Math.abs(a.vx), Math.abs(a.vy)) * max + RADIUS + 2;
  if (a.x > reach && a.x < TABLE_W - reach && a.y > reach && a.y < TABLE_H - reach) return undefined;

  let best: Impact | undefined;
  let time = max + EPS;
  const rail = (t: number, nx: number, ny: number, jaw?: Point, wall?: number) => {
    if (t < -EPS || t >= time) return;
    time = Math.max(0, t); best = { time, kind: "rail", a, nx, ny, jaw, wall };
  };
  const pocket = (t: number, index: number) => {
    if (t < -EPS || t >= time) return;
    time = Math.max(0, t); best = { time, kind: "pocket", a, pocket: index };
  };
  for (const r of RAILS) {
    const v = r.vertical ? a.vx : a.vy;
    if (v * r.sign >= -EPS) continue;
    const q = r.vertical ? a.x : a.y;
    const wall = r.edge + r.sign * RADIUS;
    // A simultaneous rack/contact correction can introduce microscopic penetration.
    const rawTime = (wall - q) / v;
    if (rawTime < 0 && Math.abs(wall - q) > 2.5) continue;
    const t = Math.max(0, rawTime);
    const along = r.vertical ? a.y + a.vy * t : a.x + a.vx * t;
    if (along >= r.lo && along <= r.hi) rail(t, r.vertical ? r.sign : 0, r.vertical ? 0 : r.sign, undefined, wall);
  }
  for (const jaw of JAWS) {
    if (Math.abs(a.x - jaw.x) > reach || Math.abs(a.y - jaw.y) > reach) continue;
    const t = sweep(a.x - jaw.x, a.y - jaw.y, a.vx, a.vy, JAW_RADIUS, time);
    if (!Number.isFinite(t) || t >= time) continue;
    // An angled strike on the nose redirects the ball instead of sucking it in.
    const x = a.x + a.vx * t - jaw.x, y = a.y + a.vy * t - jaw.y;
    const length = Math.hypot(x, y);
    if (length > EPS) rail(t, x / length, y / length, jaw);
  }

  // A side pocket accepts only an outward crossing between its two jaws.
  const side = a.vy < -EPS ? 0 : a.vy > EPS ? 1 : -1;
  if (side >= 0) {
    const lip = side === 0 ? -1 : TABLE_H + 1;
    const t = (lip - a.y) / a.vy;
    const x = a.x + a.vx * t;
    if (Math.abs(x - MID) <= SIDE_MOUTH - JAW_RADIUS + 0.8) pocket(t, side === 0 ? 1 : 4);
  }
  // A corner opening lies on the diagonal between the two cushion noses.
  for (const p of [0, 2, 3, 5]) {
    const c = POCKETS[p], sx = c.x === 0 ? 1 : -1, sy = c.y === 0 ? 1 : -1;
    const vx = a.vx * sx, vy = a.vy * sy, v = vx + vy;
    if (v >= -EPS) continue;
    const x = (a.x - c.x) * sx, y = (a.y - c.y) * sy;
    if (x > reach + CORNER_MOUTH || y > reach + CORNER_MOUTH) continue;
    const t = (4 - x - y) / v;
    if (Math.abs((x + vx * t) - (y + vy * t)) <= 21) pocket(t, p);
  }

  // The back of a mouth is a cushion too, not an escape beyond the table.
  if (back) {
    const rim = 9;
    if (a.vx < -EPS) rail((-rim - a.x) / a.vx, 1, 0, undefined, -rim);
    if (a.vx > EPS) rail((TABLE_W + rim - a.x) / a.vx, -1, 0, undefined, TABLE_W + rim);
    if (a.vy < -EPS) rail((-rim - a.y) / a.vy, 0, 1, undefined, -rim);
    if (a.vy > EPS) rail((TABLE_H + rim - a.y) / a.vy, 0, -1, undefined, TABLE_H + rim);
  }
  return best;
}

export function playShot(game: Match, shot: Shot, capture = true): { match: Match; replay: Replay } {
  const replay: Replay = { side: game.turn, shot, frames: [], potted: [], ...(capture ? { frameMs: FRAME_MS, events: [] } : {}) };
  if (game.winner || !valid(shot)) return { match: game, replay };
  const balls: Motion[] = game.balls.map(ball => ({ ...ball, vx: 0, vy: 0 }));
  const cue = balls.find(ball => ball.id === 0);
  if (!cue) return { match: game, replay };
  const speed = launchSpeed(shot.power, game.shots === 0);
  cue.vx = Math.cos(shot.angle) * speed;
  cue.vy = Math.sin(shot.angle) * speed;
  const potted = replay.potted;
  let first: number | undefined;
  let railAfter = false;
  const event = (timeMs: number, kind: ReplayEvent["kind"], ballId: number, normalSpeed: number, pocket?: number) => {
    if (!replay.events || (replay.events.length >= 84 && kind !== "pocket")) return;
    const strength = Math.min(1, normalSpeed / MAX_SPEED);
    if (kind !== "pocket" && strength < 0.022) return;
    replay.events.push({ timeMs: Math.round(timeMs), kind, ballId, strength: rounded(strength), ...(pocket === undefined ? {} : { pocket }) });
  };
  const move = (t: number) => { for (const b of balls) { b.x += b.vx * t; b.y += b.vy * t; } };
  if (capture) replay.frames.push(frame(balls));
  for (let step = 0; step < STEPS; step++) {
    if (!balls.some(b => b.vx || b.vy)) break;
    let remain = DT;
    // A dense break can chain many impacts in one tick. Bound computation, but never tunnel
    // by advancing the unprocessed tail if the contact budget is exhausted.
    for (let hits = 0; remain > EPS && hits < 22; hits++) {
      let best: Impact | undefined;
      let earliest = remain + EPS;
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (a.vx || a.vy) {
          const table = tableImpact(a, earliest);
          if (table && table.time < earliest) { best = table; earliest = table.time; }
        }
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          const vx = a.vx - b.vx, vy = a.vy - b.vy;
          if (!vx && !vy) continue;
          const x = a.x - b.x, y = a.y - b.y;
          if (Math.abs(x) > D + Math.abs(vx) * earliest || Math.abs(y) > D + Math.abs(vy) * earliest) continue;
          const t = sweep(x, y, vx, vy, D, earliest);
          if (t < earliest) { earliest = t; best = { time: t, kind: "ball", a, b }; }
        }
      }
      if (!best || earliest > remain) { move(remain); remain = 0; break; }
      move(earliest);
      remain -= earliest;
      const timeMs = (step * DT + DT - remain) * 1000;
      const { a } = best;
      if (best.kind === "pocket") {
        potted.push(a.id);
        event(timeMs, "pocket", a.id, Math.hypot(a.vx, a.vy), best.pocket);
        balls.splice(balls.indexOf(a), 1);
      } else if (best.kind === "rail") {
        const { nx, ny, jaw, wall } = best;
        const toward = -(a.vx * nx + a.vy * ny);
        if (first !== undefined && toward > EPS) railAfter = true;
        const restitution = jaw ? JAW : RAIL;
        if (toward > EPS) {
          a.vx += nx * (1 + restitution) * toward;
          a.vy += ny * (1 + restitution) * toward;
          a.vx *= 0.994; a.vy *= 0.994;
        }
        if (jaw) { a.x = jaw.x + nx * (JAW_RADIUS + 0.002); a.y = jaw.y + ny * (JAW_RADIUS + 0.002); }
        else if (wall !== undefined) {
          if (nx) a.x = wall + nx * 0.002;
          else a.y = wall + ny * 0.002;
        }
        event(timeMs, "rail", a.id, toward);
      } else {
        const b = best.b;
        const x = b.x - a.x, y = b.y - a.y, distance = Math.hypot(x, y);
        const nx = distance > EPS ? x / distance : 1, ny = distance > EPS ? y / distance : 0;
        const approach = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const overlap = Math.max(0.001, (D - distance + 0.002) / 2);
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        if (approach > EPS) {
          if (first === undefined && (a.id === 0 || b.id === 0)) first = a.id === 0 ? b.id : a.id;
          const transfer = approach * 0.975;
          a.vx -= transfer * nx; a.vy -= transfer * ny;
          b.vx += transfer * nx; b.vy += transfer * ny;
          event(timeMs, "ball", a.id === 0 ? b.id : a.id, approach);
        }
      }
    }
    for (const b of balls) {
      if (!b.vx && !b.vy) continue;
      const v = Math.hypot(b.vx, b.vy);
      const next = Math.max(0, v * Math.exp(-ROLL * DT) - DRAG * DT);
      if (next <= STOP) { b.vx = 0; b.vy = 0; }
      else { const scale = next / v; b.vx *= scale; b.vy *= scale; }
    }
    if (capture && step % FRAME_STEP === FRAME_STEP - 1) replay.frames.push(frame(balls));
  }
  const after = frame(balls);
  const scratch = potted.includes(0);
  const firstLegal = first !== undefined && (game.shots === 0 ? first !== 8 : target(game, first));
  const foul = scratch || !firstLegal || (!railAfter && potted.length === 0);
  const black = potted.includes(8);
  const shots = game.shots + 1;
  let winner: Match["winner"] = null;
  let turn = other(game.turn);
  let message: string;
  if (black && game.shots > 0) {
    winner = !foul && isClear(game.balls, game.turn) ? game.turn : other(game.turn);
    message = winner === game.turn ? label(winner) + " encaçapou a bola 8 e venceu!" : "A bola 8 caiu numa tacada irregular. " + label(winner) + " venceu a mesa.";
  } else {
    if (black) after.push(spot(after, 8, FOOT_SPOT));
    if (foul) {
      const i = after.findIndex(ball => ball.id === 0);
      if (i >= 0) after.splice(i, 1);
      after.unshift(spot(after, 0, 198));
      message = (scratch ? "A branca caiu." : !firstLegal ? "Falta: primeiro contato inválido." : "Falta: nenhuma bola caiu ou tocou a tabela.") + " Branca reposta; vez do adversário.";
    } else if (potted.some(id => belongs(id, game.turn))) {
      turn = game.turn;
      message = label(game.turn) + " encaçapou bola do próprio grupo e continua.";
    } else {
      message = "Mudou a vez: " + (turn === "player" ? "você joga." : "o Mestre joga.");
    }
    if (black) message = "A bola 8 caiu na saída e voltou à mesa. " + message;
    if (shots >= SHOT_LIMIT) { winner = "draw"; message = "Limite de 60 tacadas. A mesa terminou empatada."; }
  }
  if (capture) {
    const settled = frame(balls);
    // The last fixed-time bucket is padded with the settled state when contact ended
    // between samples. Last frame after that is the rule-state (e.g. a spotted cue).
    replay.frames.push(settled);
    replay.frames.push(after);
    replay.events?.sort((a, b) => a.timeMs - b.timeMs);
  }
  return { match: { balls: after, turn, winner, shots, message }, replay };
}

function unit(a: Point, b: Point) {
  const d = Math.sqrt(dist2(a, b));
  return d > 1e-7 ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d, d } : null;
}

function pathFree(a: Point, b: Point, balls: Ball[], excludeA: number, excludeB: number) {
  const v = unit(a, b);
  if (!v) return false;
  return balls.every(ball => {
    if (ball.id === excludeA || ball.id === excludeB) return true;
    const p = Math.max(0, Math.min(v.d, (ball.x - a.x) * v.x + (ball.y - a.y) * v.y));
    return (a.x + v.x * p - ball.x) ** 2 + (a.y + v.y * p - ball.y) ** 2 > (D + 0.25) ** 2;
  });
}

export function aimGuide(game: Match, angle: number): Point | null {
  const cue = game.balls.find(ball => ball.id === 0);
  if (!cue || !Number.isFinite(angle)) return null;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const hit = tableImpact({ ...cue, vx: dx, vy: dy }, TABLE_W + TABLE_H);
  let t = hit?.time ?? TABLE_W + TABLE_H;
  for (const ball of game.balls) {
    if (!ball.id) continue;
    const bx = ball.x - cue.x, by = ball.y - cue.y;
    const dot = bx * dx + by * dy, p2 = bx * bx + by * by - dot * dot;
    if (dot <= 0 || p2 > D2) continue;
    t = Math.min(t, Math.max(0, dot - Math.sqrt(D2 - p2)));
  }
  return { x: cue.x + dx * t, y: cue.y + dy * t };
}

type Candidate = Shot & { rank: number };
function bankPoint(from: Ball, pocket: Point, vertical: boolean, line: number): Point | null {
  const a = vertical ? from.x : from.y, b = vertical ? pocket.x : pocket.y;
  if ((a - line) * (b - line) <= 0 || Math.abs(b - line) < 4) return null;
  const t = (line - a) / (line - (b - line) / RAIL - a);
  if (t <= 0 || t >= 1) return null;
  const u = vertical ? from.y + (pocket.y - from.y) * t : from.x + (pocket.x - from.x) * t;
  if (u < 41 || u > (vertical ? TABLE_H : TABLE_W) - 41 || (!vertical && Math.abs(u - TABLE_W / 2) < 35)) return null;
  return vertical ? { x: line, y: u } : { x: u, y: line };
}

function potCandidate(cue: Ball, ball: Ball, pocket: Point, balls: Ball[], bank?: Point): Candidate | null {
  const to = unit(ball, bank ?? pocket);
  if (!to || !pathFree(ball, bank ?? pocket, balls, ball.id, 0)
    || (bank && !pathFree(bank, pocket, balls, ball.id, 0))) return null;
  const ghost = { x: ball.x - to.x * D, y: ball.y - to.y * D };
  if (ghost.x < RADIUS || ghost.x > TABLE_W - RADIUS || ghost.y < RADIUS || ghost.y > TABLE_H - RADIUS) return null;
  const aim = unit(cue, ghost);
  if (!aim || !pathFree(cue, ghost, balls, 0, ball.id)) return null;
  const cut = aim.x * to.x + aim.y * to.y;
  if (cut < (bank ? 0.48 : 0.26)) return null;
  const travel = to.d + (bank ? Math.sqrt(dist2(bank, pocket)) * 1.3 : 0);
  const slowDistance = travel + 22;
  let needed = 0, maximum = MAX_SPEED * cut;
  const stoppingDistance = (v: number) => (v - DRAG / ROLL * Math.log1p(v * ROLL / DRAG)) / ROLL;
  if (stoppingDistance(maximum) < slowDistance) return null;
  for (let i = 0; i < 10; i++) {
    const mid = (needed + maximum) / 2;
    if (stoppingDistance(mid) < slowDistance) needed = mid; else maximum = mid;
  }
  const requiredSpeed = (needed + maximum) / 2 / (0.975 * cut) + DRAG * aim.d / Math.max(180, needed / cut) + ROLL * aim.d * 0.95;
  const required = Math.pow(requiredSpeed / MAX_SPEED, 1 / 1.23);
  if (required > 1.23) return null;
  return {
    angle: Math.atan2(aim.y, aim.x),
    power: Math.max(0.24, Math.min(1, required * 1.07)),
    rank: 160 * cut - aim.d * 0.024 - travel * 0.041 - (bank ? 35 : 0),
  };
}

export function chooseBotShot(game: Match): Shot {
  const cue = game.balls.find(b => b.id === 0);
  if (!cue || game.winner) return { angle: 0, power: 0.55 };
  const legal = game.balls.filter(b => target(game, b.id));
  if (game.shots === 0) return { angle: Math.atan2(TABLE_H / 2 - cue.y, FOOT_SPOT - cue.x), power: 1 };

  const planned: Candidate[] = [];
  const banks: [boolean, number][] = [[true, RADIUS], [true, TABLE_W - RADIUS], [false, RADIUS], [false, TABLE_H - RADIUS]];
  for (const ball of legal) for (const pocket of POCKETS) {
    const straight = potCandidate(cue, ball, pocket, game.balls);
    if (straight) planned.push(straight);
    for (const [vertical, line] of banks) {
      const bank = bankPoint(ball, pocket, vertical, line);
      if (!bank) continue;
      const candidate = potCandidate(cue, ball, pocket, game.balls, bank);
      if (candidate) planned.push(candidate);
    }
  }
  planned.sort((a, b) => b.rank - a.rank);
  const candidates: Shot[] = [];
  for (const c of planned.slice(0, 4)) {
    candidates.push({ angle: c.angle, power: c.power });
    candidates.push({ angle: c.angle, power: Math.min(1, c.power + 0.13) });
    candidates.push({ angle: c.angle, power: Math.max(0.2, c.power - 0.10) });
  }
  const contact = legal.map(b => ({ b, d2: dist2(cue, b) })).sort((a, b) => a.d2 - b.d2);
  for (const { b } of contact.slice(0, 4)) {
    const heading = Math.atan2(b.y - cue.y, b.x - cue.x);
    for (const off of [0, -0.045, 0.045]) candidates.push({ angle: heading + off, power: 0.79 });
  }
  if (planned.length === 0) {
    for (const { b } of contact.slice(0, 2)) {
      for (const [vertical, line] of banks) {
        const bounce = bankPoint(cue, b, vertical, line);
        if (bounce && pathFree(cue, bounce, game.balls, 0, b.id)) {
          candidates.push({ angle: Math.atan2(bounce.y - cue.y, bounce.x - cue.x), power: 0.92 });
        }
      }
    }
  }
  let best: Shot = candidates[0] ?? { angle: 0, power: 0.7 };
  let bestScore = -Infinity;
  for (const shot of candidates.slice(0, 22)) {
    const { match, replay } = playShot(game, shot, false);
    if (match.winner === game.turn) return shot;
    const foul = match.message.startsWith("Falta") || replay.potted.includes(0);
    const own = replay.potted.filter(id => belongs(id, game.turn)).length;
    const opposing = replay.potted.filter(id => belongs(id, other(game.turn))).length;
    let result = match.winner === other(game.turn) ? -10000 : own * 100 - opposing * 23 - (foul ? 90 : 0);
    const nextCue = match.balls.find(b => b.id === 0);
    const nextTargets = match.balls.filter(b => match.turn === game.turn ? target(match, b.id) : belongs(b.id, game.turn));
    if (nextCue && nextTargets.length && !foul) {
      const nearest = Math.min(...nextTargets.map(b => dist2(nextCue, b)));
      result += 7 - Math.min(7, nearest / 52000);
    }
    if (result > bestScore) { bestScore = result; best = shot; }
    if (own > 0 && !foul && match.turn === game.turn && result > 102) break;
  }
  return best;
}
