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
export type BallGroup = "solids" | "stripes";
export type BotDifficulty = "noobinho" | "especialista" | "infernal";
export type Match = { balls: Ball[]; turn: Side; winner: Side | "draw" | null; shots: number; message: string; playerGroup?: BallGroup | null };
export type Frame = Ball[];
export type Replay = { side: Side; shot: Shot; frames: Frame[]; times: number[]; potted: number[] };

type Point = { x: number; y: number };
type Motion = Ball & { vx: number; vy: number };
const D = 2 * RADIUS;
const D2 = D * D;
// Distances in table units. Time in seconds, replay timestamps in milliseconds.
const HZ = 120;
const DRAG = 205;
const ROLL = .27;
const RAIL = .82;
const NOSE = 5;
const CORNER_GAP = 29;
const SIDE_GAP = 24;
const CORNER_DROP = 17;
const SIDE_DROP_DEPTH = 5;
const SIDE_DROP_HALF = 15;
const MAX_SPEED = 2100;
const POWER_CURVE = 1.22;
const STOP = 1;
const SHOT_LIMIT = 60;
const FRAME_STEP = 3;
const other = (side: Side): Side => side === "player" ? "bot" : "player";
const groupOf = (id: number): BallGroup | null => id >= 1 && id <= 7 ? "solids" : id >= 9 && id <= 15 ? "stripes" : null;
const oppositeGroup = (group: BallGroup): BallGroup => group === "solids" ? "stripes" : "solids";
export function groupFor(game: Match, side: Side): BallGroup | null {
  // Old persisted matches did not store a group. Keep their original sides.
  const player = game.playerGroup === undefined ? "solids" : game.playerGroup;
  return player === null || side === "player" ? player : oppositeGroup(player);
}
const belongs = (id: number, group: BallGroup | null) => group !== null && groupOf(id) === group;
const label = (side: Side) => side === "player" ? "Você" : "O Mestre";
const rounded = (v: number) => Math.round(v * 100) / 100;
const dist2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const isClear = (balls: Ball[], group: BallGroup | null) => !balls.some(ball => group === null ? groupOf(ball.id) !== null : belongs(ball.id, group));
function target(game: Match, id: number, side = game.turn) {
  const group = groupFor(game, side);
  return isClear(game.balls, group) ? id === 8 : group === null ? groupOf(id) !== null : belongs(id, group);
}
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
  return { balls, turn: "player", winner: null, shots: 0, playerGroup: null, message: "Mesa aberta. Você dá a saída; a primeira bola legal depois da saída define os grupos." };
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

function cushionEnd(along: number, horizontal: boolean) {
  const span = horizontal ? TABLE_W : TABLE_H;
  return horizontal && Math.abs(along-span/2)<SIDE_GAP
    ? span/2 + (along<span/2 ? -SIDE_GAP : SIDE_GAP)
    : Math.max(CORNER_GAP, Math.min(span-CORNER_GAP, along));
}

// The cushion ends in round noses. A ball skimming the side opening
// can pass across it. Only a centre crossing the shelf falls.
function cushion(b: Motion, horizontal: boolean) {
  const normal = horizontal ? b.y : b.x;
  const length = horizontal ? TABLE_H : TABLE_W;
  const sign = normal < length/2 ? 1 : -1;
  const depth = sign === 1 ? normal : length-normal;
  if (depth >= RADIUS) return false;
  const along = horizontal ? b.x : b.y;
  const end = cushionEnd(along, horizontal);
  const lateral = along-end;
  const distance = Math.hypot(lateral,depth+NOSE);
  const overlap = RADIUS+NOSE-distance;
  if(overlap<=0)return false;
  const inward = sign*(depth+NOSE)/distance;
  const nx = horizontal ? lateral/distance : inward;
  const ny = horizontal ? inward : lateral/distance;
  const vn = b.vx*nx+b.vy*ny;
  b.x+=nx*overlap; b.y+=ny*overlap;
  if(vn>=0)return false;
  b.vx-=(1+RAIL)*vn*nx;
  b.vy-=(1+RAIL)*vn*ny;
  return true;
}

function falls(b: Point) {
  const y=Math.min(b.y,TABLE_H-b.y);
  const x=Math.min(b.x,TABLE_W-b.x);
  return x*x+y*y < CORNER_DROP ** 2 || (y<SIDE_DROP_DEPTH && Math.abs(b.x-TABLE_W/2)<SIDE_DROP_HALF);
}

// Rank balls that fall in a single physics substep by crossing time, not
// the rack array's order. Short substeps make interpolation adequate here.
function dropFraction(from: Point, to: Point): number {
  if (falls(from)) return 0;
  let lo = 0, hi = 1;
  for (let n = 0; n < 12; n++) {
    const mid = (lo + hi) / 2;
    if (falls({ x: from.x + (to.x-from.x)*mid, y: from.y + (to.y-from.y)*mid })) hi = mid;
    else lo = mid;
  }
  return hi;
}

// Equal masses exchange normal momentum. Reconstruct the contact normal
// at impact, before penetration, to retain the angle of very thin cuts.
function collide(a:Motion,b:Motion,dt:number) {
  const x=b.x-a.x, y=b.y-a.y;
  const vx=a.vx-b.vx, vy=a.vy-b.vy;
  const distance2=x*x+y*y;
  const approach=x*vx+y*vy;
  const v2=vx*vx+vy*vy;
  if(distance2>=D2 && (approach>=0 || approach+dt*v2<=0))return false;
  const discriminant=approach*approach+v2*(D2-distance2);
  if(distance2>=D2 && discriminant<=0)return false;
  const back=v2 ? Math.min(dt,Math.max(0,(Math.sqrt(Math.max(0,discriminant))-approach)/v2)) : 0;
  const cx=x+back*vx, cy=y+back*vy;
  const length=Math.sqrt(cx*cx+cy*cy);
  const nx=length?cx/length:1, ny=length?cy/length:0;
  const closing=vx*nx+vy*ny;
  const impulse=Math.max(0,closing)*.985;
  const shift=Math.max(0,D-length)/2 + impulse*back;
  a.x-=shift*nx; a.y-=shift*ny;
  b.x+=shift*nx; b.y+=shift*ny;
  a.vx-=impulse*nx; a.vy-=impulse*ny;
  b.vx+=impulse*nx; b.vy+=impulse*ny;
  return impulse>1e-7;
}

export function playShot(game: Match, shot: Shot, capture = true): { match: Match; replay: Replay } {
  const replay: Replay = { side: game.turn, shot, frames: [], times: [], potted: [] };
  if (game.winner || !valid(shot)) return { match: game, replay };
  const balls: Motion[] = game.balls.map(ball => ({ ...ball, vx: 0, vy: 0 }));
  const cue = balls.find(ball => ball.id === 0);
  if (!cue) return { match: game, replay };
  const speed = MAX_SPEED * shot.power ** POWER_CURVE;
  cue.vx = Math.cos(shot.angle)*speed;
  cue.vy = Math.sin(shot.angle)*speed;
  const potted = replay.potted;
  const group = groupFor(game, game.turn);
  // Only post-break open tables need substep resolution for simultaneous pots.
  const previous = group === null && game.shots > 0 ? balls.map(b => ({ x: b.x, y: b.y })) : null;
  let first: number | undefined;
  let railAfter = false;
  let elapsed = 0;
  function record() {
    if (!capture) return;
    replay.frames.push(frame(balls));
    replay.times.push(elapsed*1000);
  }
  record();
  let fastest=speed;
  // Each subdivision travels at most two units at the current peak speed.
  // A finite guard exceeds the free rolling time even without viscous drag.
  for(let tick=1;fastest>0 && tick<=HZ*12;tick++){
    const count=Math.ceil(fastest/(2*HZ));
    const dt=1/(count*HZ);
    for(let sub=0;sub<count;sub++){
      elapsed+=dt;
      let hit=false;
      for(let i=0;i<balls.length;i++){
        const b = balls[i];
        if (previous) { previous[i].x = b.x; previous[i].y = b.y; }
        if(!b.vx&&!b.vy)continue;
        const v=Math.sqrt(b.vx*b.vx+b.vy*b.vy);
        const next=Math.max(0,v-(DRAG+ROLL*v)*dt);
        const travel=dt*(1+next/v)/2;
        b.x+=b.vx*travel; b.y+=b.vy*travel;
        const ratio=next<STOP?0:next/v;
        b.vx*=ratio; b.vy*=ratio;
      }
      // Revisit contacts in a packed rack, without applying restitution
      // again to separating pairs or replaying the same swept interval.
      for(let pass=0;pass<5;pass++){
        let changed=false;
        for(let j=0;j<balls.length;j++){
          const a=balls[j];
          const wallX=cushion(a,false), wallY=cushion(a,true);
          if(wallX||wallY){
            if(first!==undefined)railAfter=true;
            changed=hit=true;
          }
          for(let k=j+1;k<balls.length;k++){
            const b=balls[k];
            if(Math.abs(a.x-b.x)>D+1 || Math.abs(a.y-b.y)>D+1)continue;
            if(!a.vx&&!a.vy&&!b.vx&&!b.vy)continue;
            if(!collide(a,b,pass===0?dt:0))continue;
            if(first===undefined && (!a.id||!b.id))first=a.id||b.id;
            changed=hit=true;
          }
        }
        if(!changed)break;
      }
      fastest=0;
      const potStart = potted.length;
      let simultaneous: { id: number; fraction: number }[] | undefined;
      for(let n=balls.length-1;n>=0;n--){
        const b=balls[n];
        if(falls(b)){
          record();
          potted.push(b.id);
          if (previous) (simultaneous ??= []).push({ id: b.id, fraction: dropFraction(previous[n], b) });
          balls.splice(n,1);
          hit=true;
        }else fastest=Math.max(fastest,b.vx*b.vx+b.vy*b.vy);
      }
      if (simultaneous && simultaneous.length > 1) {
        simultaneous.sort((a,b) => a.fraction-b.fraction || a.id-b.id);
        for (let i = 0; i < simultaneous.length; i++) potted[potStart+i] = simultaneous[i].id;
      }
      fastest=Math.sqrt(fastest);
      if(hit || (sub===count-1 && tick%FRAME_STEP===0))record();
      if(!fastest)break;
    }
  }
  const after=frame(balls);
  const scratch = potted.includes(0);
  const firstLegal = first !== undefined && (game.shots === 0 ? first !== 8 : target(game, first));
  const foul = scratch || !firstLegal || (!railAfter && potted.length === 0);
  const black = potted.includes(8);
  const shots = game.shots + 1;
  let winner: Match["winner"] = null;
  let turn = other(game.turn);
  let message: string;
  let playerGroup = game.playerGroup;
  if (black && game.shots > 0) {
    winner = !foul && isClear(game.balls, group) ? game.turn : other(game.turn);
    message = winner === game.turn ? label(winner) + " encaçapou a bola 8 e venceu!" : "A bola 8 caiu numa tacada irregular. " + label(winner) + " venceu a mesa.";
  } else {
    if (black) after.push(spot(after, 8, 600));
    if (foul) {
      const i = after.findIndex(ball => ball.id === 0);
      if (i >= 0) after.splice(i, 1);
      after.unshift(spot(after, 0, 198));
      message = (scratch ? "A branca caiu." : !firstLegal ? "Falta: primeiro contato inválido." : "Falta: nenhuma bola caiu ou tocou a tabela.") + " Branca reposta; vez do adversário.";
    } else {
      const firstGroup = potted.map(groupOf).find(g => g !== null);
      if (group === null && firstGroup) {
        turn = game.turn;
        if (game.shots > 0) {
          playerGroup = game.turn === "player" ? firstGroup : oppositeGroup(firstGroup);
          message = label(game.turn) + " ficou com " + (firstGroup === "solids" ? "as lisas" : "as listradas") + " e continua.";
        } else {
          message = label(game.turn) + " encaçapou na saída e continua. A mesa segue aberta.";
        }
      } else if (potted.some(id => belongs(id, group))) {
        turn = game.turn;
        message = label(game.turn) + " encaçapou bola do próprio grupo e continua.";
      } else {
        message = "Mudou a vez: " + (turn === "player" ? "você joga." : "o Mestre joga.");
      }
    }
    if (black) message = "A bola 8 caiu na saída e voltou à mesa. " + message;
    if (shots >= SHOT_LIMIT) { winner = "draw"; message = "Limite de 60 tacadas. A mesa terminou empatada."; }
  }
  record();
  if (capture) replay.frames.push(after); // Rule-based spotting is outside the timed motion.
  return { match: { balls: after, turn, winner, shots, message, ...(playerGroup === undefined ? {} : { playerGroup }) }, replay };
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

function rayRails(origin: Point, dx: number, dy: number, inset = RADIUS) {
  const tx = dx > 0 ? (TABLE_W - inset - origin.x) / dx : dx < 0 ? (inset - origin.x) / dx : Infinity;
  const ty = dy > 0 ? (TABLE_H - inset - origin.y) / dy : dy < 0 ? (inset - origin.y) / dy : Infinity;
  return { tx, ty, t: Math.max(0, Math.min(tx, ty)) };
}

function rayBall(origin: Point, dx: number, dy: number, radius2: number, center: Point) {
  const bx = center.x - origin.x, by = center.y - origin.y;
  const dot = bx * dx + by * dy, p2 = bx * bx + by * by - dot * dot;
  return dot <= 0 || p2 > radius2 ? Infinity : Math.max(0, dot - Math.sqrt(radius2 - p2));
}

function straightRail(origin: Point, vertical: boolean, tolerance = 0) {
  const along = vertical ? origin.y : origin.x;
  return cushionEnd(along, !vertical) === along
    && cushionEnd(along - tolerance, !vertical) === along - tolerance
    && cushionEnd(along + tolerance, !vertical) === along + tolerance;
}

function reflectedLimit(origin: Point, dx: number, dy: number) {
  const rail = rayRails(origin, dx, dy);
  const end = { x: origin.x + dx * rail.t, y: origin.y + dy * rail.t };
  if (straightRail(end, rail.tx < rail.ty)) return rail.t;
  // The line can cross a pocket mouth, but never goes beyond its capture
  // shelf or a rounded nose. This is the last segment, even on a jaw hit.
  let t = rayRails(origin, dx, dy, 0).t;
  for (const x of [0, TABLE_W]) for (const y of [0, TABLE_H]) {
    t = Math.min(t, rayBall(origin, dx, dy, CORNER_DROP ** 2, { x, y }));
  }
  if (dy) {
    const shelf = ((dy < 0 ? SIDE_DROP_DEPTH : TABLE_H - SIDE_DROP_DEPTH) - origin.y) / dy;
    const sideX = TABLE_W / 2;
    const enterX = dx ? (sideX - Math.sign(dx) * SIDE_DROP_HALF - origin.x) / dx : -Infinity;
    const exitX = dx ? (sideX + Math.sign(dx) * SIDE_DROP_HALF - origin.x) / dx
      : Math.abs(origin.x - sideX) < SIDE_DROP_HALF ? Infinity : -Infinity;
    const enter = Math.max(0, shelf, enterX);
    if (enter < exitX) t = Math.min(t, enter);
  }
  const clipNose = (x: number, y: number) => {
    const hit = rayBall(origin, dx, dy, (RADIUS + NOSE) ** 2, { x, y });
    if (hit + 1e-7 >= rail.t) t = Math.min(t, hit);
  };
  for (const y of [-NOSE, TABLE_H + NOSE]) {
    for (const x of [CORNER_GAP, TABLE_W/2-SIDE_GAP, TABLE_W/2+SIDE_GAP, TABLE_W-CORNER_GAP]) clipNose(x, y);
  }
  for (const x of [-NOSE, TABLE_W + NOSE]) {
    clipNose(x, CORNER_GAP);
    clipNose(x, TABLE_H-CORNER_GAP);
  }
  return t;
}

export function aimGuide(game: Match, angle: number): (Point & {target?: Ball; bank?: Point}) | null {
  const cue = game.balls.find(ball => ball.id === 0);
  if (!cue || !Number.isFinite(angle)) return null;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const rail = rayRails(cue, dx, dy);
  let contact: Ball | undefined;
  let t = rail.t;
  for (const ball of game.balls) {
    if (!ball.id) continue;
    const hit = rayBall(cue, dx, dy, D2, ball);
    if (hit < t) { t = hit; contact = ball; }
  }
  const guide: Point & {target?: Ball; bank?: Point} = { x: cue.x + dx * t, y: cue.y + dy * t, target: contact };
  const vertical = rail.tx < rail.ty;
  // Physics substeps can travel up to two units. Near a rounded end or
  // simultaneous corner approach the incoming direction is not enough.
  if (contact || !straightRail(guide, vertical, 2)) return guide;
  if (cue.x < RADIUS || cue.x > TABLE_W-RADIUS || cue.y < RADIUS || cue.y > TABLE_H-RADIUS) return guide;
  const rx = vertical ? -dx * RAIL : dx, ry = vertical ? dy : -dy * RAIL;
  const mag = Math.hypot(rx, ry);
  const ux = rx / mag, uy = ry / mag;
  let next = reflectedLimit(guide, ux, uy);
  for (const ball of game.balls) {
    if (ball.id) next = Math.min(next, rayBall(guide, ux, uy, D2, ball));
  }
  if (next > 1e-7) guide.bank = { x: guide.x + ux * next, y: guide.y + uy * next };
  return guide;
}

type Candidate = Shot & { rank: number };
function bankPoint(from: Ball, pocket: Point, vertical: boolean, line: number): Point | null {
  const a = vertical ? from.x : from.y, b = vertical ? pocket.x : pocket.y;
  if ((a - line) * (b - line) <= 0 || Math.abs(b - line) < 4) return null;
  // The rail damps only the normal component, widening the outgoing angle.
  const t = (line - a) / (line - a + (line - b)/RAIL);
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
  const path = aim.d + travel/(cut*cut);
  // Estimate launch speed with rolling resistance, then verify by simulation.
  const required = ((Math.sqrt(2*DRAG*path + 120**2) + .7*ROLL*path)/MAX_SPEED)**(1/POWER_CURVE);
  if (required > 1.18) return null;
  return {
    angle: Math.atan2(aim.y, aim.x),
    power: Math.max(0.2, Math.min(1, required * 1.09)),
    rank: 160 * cut - aim.d * 0.024 - travel * 0.041 - (bank ? 35 : 0),
  };
}

function chooseSpecialistShot(game: Match): Shot {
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
    const own = usefulPots(replay.potted, match, game.turn);
    const opposing = rivalPots(replay.potted, match, game.turn);
    let result = match.winner === other(game.turn) ? -10000 : own * 100 - opposing * 23 - (foul ? 90 : 0);
    const nextCue = match.balls.find(b => b.id === 0);
    const nextTargets = match.balls.filter(b => match.turn === game.turn ? target(match, b.id) : belongs(b.id, groupFor(match, game.turn)));
    if (nextCue && nextTargets.length && !foul) {
      const nearest = Math.min(...nextTargets.map(b => dist2(nextCue, b)));
      result += 7 - Math.min(7, nearest / 52000);
    }
    if (result > bestScore) { bestScore = result; best = shot; }
    if (own > 0 && !foul && match.turn === game.turn && result > 102) break;
  }
  return best;
}

// Difficulty changes the bot's decisions only. All resulting shots use playShot.
const CUSHIONS: [boolean, number][] = [[true, RADIUS], [true, TABLE_W - RADIUS], [false, RADIUS], [false, TABLE_H - RADIUS]];
const clampPower = (p: number) => Math.min(1, Math.max(0.12, p));
const legalBalls = (game: Match) => game.balls.filter(b => target(game, b.id));
const usefulPots = (potted: number[], result: Match, side: Side) => {
  const group = groupFor(result, side);
  return potted.filter(id => group === null ? groupOf(id) !== null : belongs(id, group)).length;
};
const rivalPots = (potted: number[], result: Match, side: Side) =>
  potted.filter(id => belongs(id, groupFor(result, other(side)))).length;

function boardSeed(game: Match) {
  let h = Math.imul(game.shots + 1, 0x9e3779b1);
  for (const b of game.balls) {
    h ^= Math.imul(b.id + 1, 8011) ^ Math.imul(Math.round(b.x * 100), 5113) ^ Math.imul(Math.round(b.y * 100), 7099);
    h = Math.imul(h, 0x85ebca6b) ^ (h >>> 13);
  }
  return h >>> 0;
}

function chooseBeginnerShot(game: Match, cue: Ball): Shot {
  const random = generator(boardSeed(game));
  const legal = legalBalls(game);
  const options: Candidate[] = [];
  for (const ball of legal) for (const pocket of POCKETS) {
    const c = potCandidate(cue, ball, pocket, game.balls);
    if (c) options.push(c);
  }
  options.sort((a,b) => b.rank - a.rank);
  // Usually sees the obvious pot. Sometimes chooses another look or misjudges pace.
  const choice = random() < .76 ? 0 : Math.min(options.length - 1, 1 + Math.floor(random() * 2));
  const plan = options[choice];
  if (plan) {
    const clean = random() < .29 || plan.rank > 133;
    const wobble = clean ? .002 : .013 + random() * .020;
    return {
      angle: plan.angle + wobble * (random() * 2 - 1),
      power: clampPower(plan.power * (clean ? 1.08 : .87 + random() * .38)),
    };
  }

  // On a closed table the beginner still tries to hit a legal ball; no shot clairvoyance.
  const ordered = legal.slice().sort((a,b) => dist2(a,cue) - dist2(b,cue));
  const ball = ordered.find(b => pathFree(cue,b,game.balls,0,b.id)) ?? ordered[0];
  if (!ball) return { angle: 0, power: .48 };
  const heading = Math.atan2(ball.y - cue.y, ball.x - cue.x);
  const distance = Math.sqrt(dist2(ball,cue));
  return { angle: heading + (random() * 2 - 1) * Math.min(.034, 7 / Math.max(1,distance)),
    power: Math.min(.94, .47 + distance / 1850 + random() * .16) };
}

type ElitePlan = Candidate & { key: string };
function chooseEliteShot(game: Match, cue: Ball): Shot {
  const legal = legalBalls(game);
  const central: ElitePlan[] = [];
  const alternate: ElitePlan[] = [];
  const save = (bag: ElitePlan[], plan: Candidate | null, key: string) => {
    if (plan) bag.push({...plan,key});
  };
  for (const ball of legal) for (const [n, pocket] of POCKETS.entries()) {
    const id = ball.id + "/" + n;
    save(central, potCandidate(cue,ball,pocket,game.balls), id);
    const pocketAxis = n === 1 || n === 4 ? {x: 1,y: 0} :
      {x: Math.SQRT1_2, y: (pocket.x < TABLE_W / 2) === (pocket.y < TABLE_H / 2) ? -Math.SQRT1_2 : Math.SQRT1_2};
    for (const d of [-7, 7]) {
      const edge = {x:pocket.x + d * pocketAxis.x,y:pocket.y + d * pocketAxis.y};
      save(alternate, potCandidate(cue,ball,edge,game.balls), id);
    }
    for (const [i,[vertical,line]] of CUSHIONS.entries()) {
      const bank = bankPoint(ball,pocket,vertical,line);
      if (bank) save(central,potCandidate(cue,ball,pocket,game.balls,bank),id + "/" + i);
    }
  }
  central.sort((a,b) => b.rank-a.rank);
  alternate.sort((a,b) => b.rank-a.rank);

  // Simulate different pace choices to play position, not just whichever pot lands first.
  const candidates: Shot[] = [];
  const seen = new Set<string>();
  const add = (angle: number, power: number) => {
    const normalized = Math.atan2(Math.sin(angle),Math.cos(angle));
    const p = clampPower(power);
    const key = normalized.toFixed(4) + "/" + p.toFixed(3);
    if (!seen.has(key)) { seen.add(key); candidates.push({angle:normalized,power:p}); }
  };
  for (const c of central.slice(0,6)) add(c.angle,c.power);
  for (const c of central.slice(0,3)) { add(c.angle,c.power-.10); add(c.angle,c.power+.15); }
  const used = new Set<string>();
  for (const c of alternate) {
    if (used.has(c.key)) continue;
    used.add(c.key);
    add(c.angle,c.power);
    add(c.angle,c.power+.12);
    if (used.size >= 2) break;
  }
  const contact = legal.slice().sort((a,b) => dist2(a,cue)-dist2(b,cue));
  const visible = contact.filter(b => pathFree(cue,b,game.balls,0,b.id));
  const direct = visible.length ? visible : contact;
  if (!visible.length) {
    // Escape a snooker by measuring possible one-rail paths to a legal first contact.
    for (const ball of contact.slice(0,3)) for (const [vertical,line] of CUSHIONS) {
      const bounce = bankPoint(cue,ball,vertical,line);
      if (!bounce || !pathFree(cue,bounce,game.balls,0,ball.id) || !pathFree(bounce,ball,game.balls,0,ball.id)) continue;
      const angle = Math.atan2(bounce.y-cue.y,bounce.x-cue.x);
      add(angle,.91);
      add(angle + .014,.96);
      add(angle - .014,.92);
    }
  }
  for (const b of direct.slice(0,4)) {
    const heading = Math.atan2(b.y-cue.y,b.x-cue.x);
    for (const offset of [0,-.047,.047]) add(heading+offset,.79);
  }

  function position(result: Match): number {
    const nextCue = result.balls.find(b => b.id === 0);
    if (!nextCue) return 0;
    let best = 0;
    let looks = 0;
    for (const b of legalBalls(result)) for (const pocket of POCKETS) {
      const p = potCandidate(nextCue,b,pocket,result.balls);
      if (!p) continue;
      looks++;
      best = Math.max(best,(p.rank + 45) / (0.78 + p.power * .5));
    }
    return best + Math.min(looks,5) * 7;
  }

  let best = candidates[0] ?? {angle:0,power:.70};
  let value = -Infinity;
  // Dense positions cost more per simulation, so keep their budget lower.
  // No replays, recursion, wall-clock decisions or unbounded search.
  const cap = game.balls.length >= 12 ? 14 : 22;
  for (const shot of candidates.slice(0,cap)) {
    const {match,replay} = playShot(game,shot,false);
    if (match.winner === game.turn) return shot;
    const lost = match.winner === other(game.turn);
    const foul = /^Falta|^A branca caiu/.test(match.message) || replay.potted.includes(0);
    const own = usefulPots(replay.potted, match, game.turn);
    const opposing = rivalPots(replay.potted, match, game.turn);
    const stays = match.turn === game.turn;
    let score = lost ? -1e6 : match.winner === "draw" ? 50 :
      own * 290 - opposing * 86 - (foul ? 340 : 0) + (stays ? 100 : 0);
    if (!foul && match.winner === null) {
      const positional = position(match);
      score += stays ? positional * .61 : -positional * .47;
    }
    if (score > value) { value = score; best = shot; }
    // A strong pot that leaves an open next shot is enough. Don't search for
    // an imaginary perfection after position is already secured.
    if (stays && !foul && (score > 515 || (score > 474 && match.balls.length > 9))) break;
  }
  return best;
}

export function chooseBotShot(game: Match, difficulty: BotDifficulty = "especialista"): Shot {
  if (difficulty === "especialista") return chooseSpecialistShot(game);
  const cue = game.balls.find(b => b.id === 0);
  if (!cue || game.winner || game.shots === 0) return chooseSpecialistShot(game);
  return difficulty === "noobinho" ? chooseBeginnerShot(game,cue) : chooseEliteShot(game,cue);
}
