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
export type Replay = { side: Side; shot: Shot; frames: Frame[]; potted: number[] };

type Point = { x: number; y: number };
type Motion = Ball & { vx: number; vy: number };
const D = 2 * RADIUS;
const D2 = D * D;
const HALF_TICK = 0.5;
const STEPS = 625;
const DRAG = 0.065;
const ROLL = 0.998;
const RAIL = 0.84;
const MAX_SPEED = 19;
const STOP = 0.12;
const SHOT_LIMIT = 60;
const FRAME_STEP = 12;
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
  const spacing = D + 0.18;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const id = row === 2 && col === 1 ? 8
        : row === 4 && col === 0 ? rear[0]
        : row === 4 && col === 4 ? rear[1] : shuffled.pop()!;
      balls.push({ id, x: rounded(600 + row * spacing * Math.sqrt(3) / 2), y: rounded(225 + (col - row / 2) * spacing) });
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

function nearPocket(x: number, y: number): boolean {
  if (y > 25 && y < TABLE_H - 25) return false;
  const dy = Math.min(y, TABLE_H - y);
  if (x <= 25 || x >= TABLE_W - 25) return Math.min(x, TABLE_W - x) ** 2 + dy * dy <= 25 ** 2;
  return (x - TABLE_W / 2) ** 2 + dy * dy <= 22 ** 2;
}

export function playShot(game: Match, shot: Shot, capture = true): { match: Match; replay: Replay } {
  const replay: Replay = { side: game.turn, shot, frames: [], potted: [] };
  if (game.winner || !valid(shot)) return { match: game, replay };
  let balls: Motion[] = game.balls.map(ball => ({ ...ball, vx: 0, vy: 0 }));
  const cue = balls.find(ball => ball.id === 0);
  if (!cue) return { match: game, replay };
  cue.vx = Math.cos(shot.angle) * MAX_SPEED * shot.power;
  cue.vy = Math.sin(shot.angle) * MAX_SPEED * shot.power;
  const potted = replay.potted;
  let first: number | undefined;
  let railAfter = false;
  if (capture) replay.frames.push(frame(balls));
  for (let step = 0; step < STEPS; step++) {
    let moving = false;
    for (let n = balls.length - 1; n >= 0; n--) {
      const ball = balls[n];
      if (ball.vx === 0 && ball.vy === 0) continue;
      moving = true;
      ball.x += ball.vx * HALF_TICK; ball.y += ball.vy * HALF_TICK;
      if (nearPocket(ball.x, ball.y)) {
        potted.push(ball.id);
        balls.splice(n, 1);
        continue;
      }
      if (ball.x < RADIUS || ball.x > TABLE_W - RADIUS) {
        if (first !== undefined) railAfter = true;
        ball.x = Math.max(RADIUS, Math.min(TABLE_W - RADIUS, ball.x));
        ball.vx = -ball.vx * RAIL;
      }
      if (ball.y < RADIUS || ball.y > TABLE_H - RADIUS) {
        if (first !== undefined) railAfter = true;
        ball.y = Math.max(RADIUS, Math.min(TABLE_H - RADIUS, ball.y));
        ball.vy = -ball.vy * RAIL;
      }
      const speed = Math.hypot(ball.vx, ball.vy);
      const nextSpeed = speed * ROLL - DRAG * HALF_TICK;
      if (nextSpeed <= STOP) { ball.vx = 0; ball.vy = 0; }
      else { const factor = nextSpeed / speed; ball.vx *= factor; ball.vy *= factor; }
    }
    if (!moving) break;
    for (let j = 0; j < balls.length; j++) for (let k = j + 1; k < balls.length; k++) {
      const a = balls[j]; const b = balls[k];
      if (!a.vx && !a.vy && !b.vx && !b.vy) continue;
      const px = b.x - a.x; const py = b.y - a.y; const d2 = px * px + py * py;
      if (d2 >= D2) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-8 ? px / d : 1, ny = d > 1e-8 ? py / d : 0;
      const gap = (D - d + 0.001) / 2;
      a.x -= nx * gap; a.y -= ny * gap; b.x += nx * gap; b.y += ny * gap;
      const dv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (dv <= 0) continue;
      if (first === undefined && (a.id === 0 || b.id === 0)) first = a.id === 0 ? b.id : a.id;
      const impulse = dv * 0.977;
      a.vx -= impulse * nx; a.vy -= impulse * ny;
      b.vx += impulse * nx; b.vy += impulse * ny;
    }
    if (capture && step % FRAME_STEP === FRAME_STEP - 1) replay.frames.push(frame(balls));
  }
  const after = frame(balls).map(b => ({
    id: b.id,
    x: Math.min(TABLE_W - RADIUS, Math.max(RADIUS, b.x)),
    y: Math.min(TABLE_H - RADIUS, Math.max(RADIUS, b.y)),
  }));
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
    if (black) after.push(spot(after, 8, 600));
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
  if (capture) replay.frames.push(frame(balls), after);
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

function rayLength(cue: Ball, dx: number, dy: number) {
  const tx = dx > 0 ? (TABLE_W - RADIUS - cue.x) / dx : dx < 0 ? (RADIUS - cue.x) / dx : Infinity;
  const ty = dy > 0 ? (TABLE_H - RADIUS - cue.y) / dy : dy < 0 ? (RADIUS - cue.y) / dy : Infinity;
  return Math.max(0, Math.min(tx, ty));
}

export function aimGuide(game: Match, angle: number): Point | null {
  const cue = game.balls.find(ball => ball.id === 0);
  if (!cue || !Number.isFinite(angle)) return null;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let t = rayLength(cue, dx, dy);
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
  const t = (line - a) / (2 * line - b - a);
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
  const required = Math.sqrt(0.17 * (aim.d + travel / (cut * cut)) + 11) / MAX_SPEED;
  if (required > 1.18) return null;
  return {
    angle: Math.atan2(aim.y, aim.x),
    power: Math.max(0.29, Math.min(1, required * 1.09)),
    rank: 160 * cut - aim.d * 0.024 - travel * 0.041 - (bank ? 35 : 0),
  };
}

export function chooseBotShot(game: Match): Shot {
  const cue = game.balls.find(b => b.id === 0);
  if (!cue || game.winner) return { angle: 0, power: 0.55 };
  const legal = game.balls.filter(b => target(game, b.id));
  if (game.shots === 0) return { angle: Math.atan2(225 - cue.y, 600 - cue.x), power: 1 };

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
