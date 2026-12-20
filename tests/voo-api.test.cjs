const assert = require("node:assert/strict");
const { beforeEach, afterEach, test, mock } = require("node:test");
const { NextRequest } = require("next/server");
const { createFlight, growth } = require("../app/voo-engine.ts");

const rows = new Map();
const user = { uid: "pilot" };
const wallet = "casino_wallets/user_pilot";
const game = "casino_flight/user_pilot";
const initial = 1_000_000.5;
let now, authenticated, duringAuth, beforeCommit;
function put(path, value) {
  rows.set(path, { path, value, updateTime: crypto.randomUUID() });
}
function stub(path, exports) {
  const id = require.resolve(path);
  require.cache[id] = { id, loaded: true, exports };
}
stub("../app/api/conta/auth.ts", { player: async () => {
  duringAuth?.();
  return authenticated ? user : null;
} });
const readState = async path => structuredClone(rows.get(path));
stub("../app/api/cassino/firestore.ts", {
  readState,
  readStatePair: async (first,second) => Promise.all([readState(first), readState(second)]),
  commitStates: async writes => {
    beforeCommit?.();
    if (writes.some(w => w.updateTime !== rows.get(w.path)?.updateTime)) return false;
    for (const w of writes) put(w.path, structuredClone(w.value));
    return true;
  },
});
const { GET, POST } = require("../app/api/voo/route.ts");
const get = (query = "", signal) => GET(new NextRequest("http://localhost/api/voo" + query, {signal}));
const watch = (id, phase, signal) => get(`?watch=${id}&phase=${phase}`, signal);
const turn = () => new Promise(resolve => setImmediate(resolve));
const post = (body, origin = "http://localhost") => POST(new NextRequest("http://localhost/api/voo", {
  method:"POST", headers:{ origin }, body: JSON.stringify(body),
}));
const start = (stake = 1001, previousId = null) => ({ action:"start", id:crypto.randomUUID(), previousId, stake });
const cash = id => ({ action:"cashout", id });
const balance = () => rows.get(wallet).value.balance;
const finish = () => { now = rows.get(game).value.crashAt; };
function seed({startsAt = now, crashAt = startsAt + 8000, stake = 1001} = {}) {
  const flight = { id:crypto.randomUUID(), startsAt, crashAt, stake };
  put(game,flight);
  put(wallet,{ balance:initial-stake, revision:1, rounds:[], email:"preserve@game.example" });
  return flight;
}

beforeEach(() => {
  rows.clear();
  put(wallet,{ balance: initial, revision:0, rounds:[] });
  now=1_900_000_000_000;
  authenticated=true;
  duringAuth=undefined;
  beforeCommit=undefined;
  mock.method(Date,"now",()=>now);
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test("engine creates independent clock-based flight draws and caps growth at 100×", () => {
  const slow = createFlight("one",1000,now,()=>0.7);
  const fasterCrash = createFlight("two",1000,now,()=>0.9);
  const instant = createFlight("three",1000,now,()=>0.999);
  const max = createFlight("four",1000,now,()=>0.001);
  assert.equal(instant.crashAt, instant.startsAt);
  assert.ok(slow.crashAt > fasterCrash.crashAt);
  assert.equal(growth(-1),1);
  assert.equal(growth(max.crashAt-max.startsAt),100);
});

test("requires sign-in, same origin, explicit state ID and whole supported stakes", async () => {
  const command = start();
  assert.equal((await post(command,"https://elsewhere.example")).status,403);
  for (const stake of [null, "1000", 999, 1000.5, 500001, -1]) assert.equal((await post(start(stake))).status,400);
  assert.equal((await post({...command, previousId:undefined})).status,400);
  assert.equal((await post({...command, crashAt:now+60000})).status,400);
  assert.equal((await post({...cash(command.id), multiplier:100})).status,400);
  authenticated=false;
  assert.equal((await get()).status,401);
  assert.equal((await post(command)).status,401);
  assert.equal(balance(),initial);
  assert.equal(rows.has(game),false);
});

test("same-origin start and GET show waiting without predetermined crash data", async () => {
  const response=await post(start());
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const dto=await response.json();
  assert.deepEqual(dto.flight,{
    id:rows.get(game).value.id, stake:1001, phase:"waiting", startsAt:now+2200, multiplier:1,payout:0,
  });
  assert.equal(dto.serverNow,now);
  assert.equal(dto.balance,initial-1001);
  assert.deepEqual((await (await get()).json()),dto);
});

test("a concurrent start and a duplicate charge only once; stale retry cannot replace a newer flight", async () => {
  const first=start(1000);
  const pair=await Promise.all([post(first),post(first)]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  assert.equal((await post({...first,stake:2000})).status,200);
  assert.equal(balance(),initial-1000);
  assert.equal((await post(start(1000,first.id))).status,409);
  finish();
  const second=start(4000,first.id);
  assert.equal((await post(second)).status,200);
  assert.equal((await post(first)).status,409);
  assert.equal((await post(cash(first.id))).status,409);
  assert.equal(balance(),initial-5000);
});

test("reports crash exactly at its boundary; no early or crash-instant payout", async () => {
  const flight=seed({ startsAt:now+2200, crashAt:now+4000 });
  now=flight.startsAt-1;
  assert.equal((await post(cash(flight.id))).status,409);
  now=flight.crashAt-1;
  const live=(await (await get()).json()).flight;
  assert.equal(live.phase,"flying");
  assert.equal(live.endedAt,undefined);
  assert.equal(live.crashAt,undefined);
  now=flight.crashAt;
  assert.equal((await post(cash(flight.id))).status,409);
  const end=(await (await get()).json()).flight;
  assert.equal(end.phase,"crashed");
  assert.equal(end.endedAt,flight.crashAt);
  assert.equal(end.payout,0);
  assert.equal(balance(),initial-flight.stake);
  assert.equal(rows.get(wallet).value.revision,1);
});

test("instant crash allows no cashout at takeoff", async () => {
  const flight=seed({startsAt:now,crashAt:now});
  assert.equal((await post(cash(flight.id))).status,409);
  assert.equal((await (await get()).json()).flight.multiplier,1);
});

test("accepts exact takeoff, uses request receipt despite auth latency, then shows only cashout endpoint", async () => {
  const flight=seed({startsAt:now,crashAt:now+1});
  duringAuth = () => { now=flight.crashAt+5000; };
  const response=await post(cash(flight.id));
  assert.equal(response.status,200);
  const dto=await response.json();
  assert.equal(dto.serverNow,now);
  assert.deepEqual(dto.flight,{
    id:flight.id,startsAt:flight.startsAt,stake:flight.stake,phase:"cashed",
    endedAt:flight.startsAt,multiplier:1,payout:flight.stake,
  });
  assert.equal(balance(),initial);
});

test("single payout survives concurrent duplicate and a late retry and preserves half credits", async () => {
  const flight=seed();
  now=flight.startsAt+3399;
  const multiplier=growth(now-flight.startsAt);
  const payout=Math.floor(flight.stake*Math.round(multiplier*100)/100);
  const pair=await Promise.all([post(cash(flight.id)),post(cash(flight.id))]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  const ok=await pair.find(r=>r.status===200).json();
  assert.equal(ok.flight.payout,payout);
  assert.equal(ok.flight.multiplier,multiplier);
  now=flight.crashAt+9000;
  assert.equal((await post(cash(flight.id))).status,200);
  assert.deepEqual((await (await get()).json()).flight,ok.flight);
  assert.equal(balance(),initial-flight.stake+payout);
  assert.equal(rows.get(wallet).value.revision,2);
  assert.equal(rows.get(wallet).value.email,"preserve@game.example");
});

test("failed wallet CAS cannot settle the game or overwrite another game's balance", async () => {
  const flight=seed();
  beforeCommit=()=>{
    put(wallet,{ ...rows.get(wallet).value, balance:balance()+500, revision:2 });
  };
  const response=await post(cash(flight.id));
  assert.equal(response.status,409);
  assert.equal((await response.json()).flight.phase,"flying");
  assert.equal(rows.get(game).value.cashout,undefined);
  assert.equal(balance(),initial-flight.stake+500);
});

test("watch waits instead of returning a start or crash ahead of the server clock", async () => {
  mock.timers.enable({apis:["setTimeout"]});
  const flight=seed({startsAt:now+100,crashAt:now+800});
  let arrived=false;
  const waiting=watch(flight.id,"waiting").then(response=>{arrived=true;return response;});
  await turn();
  now+=99;
  mock.timers.tick(99);
  await turn();
  assert.equal(arrived,false);
  now++;
  mock.timers.tick(1);
  const takeoff=await (await waiting).json();
  assert.equal(takeoff.serverNow,flight.startsAt);
  assert.equal(takeoff.flight.phase,"flying");
  assert.equal(takeoff.flight.crashAt,undefined);
  assert.equal(takeoff.flight.endedAt,undefined);
  arrived=false;
  const flying=watch(flight.id,"flying").then(response=>{arrived=true;return response;});
  await turn();
  now+=699;
  mock.timers.tick(699);
  await turn();
  assert.equal(arrived,false);
  now++;
  mock.timers.tick(1);
  const result=await (await flying).json();
  assert.equal(result.flight.phase,"crashed");
  assert.equal(result.flight.endedAt,flight.crashAt);
  assert.equal(result.serverNow,flight.crashAt);
  assert.equal(balance(),initial-flight.stake);
});

test("watch revalidates with the winning concurrent cashout before reporting a crash", async () => {
  mock.timers.enable({apis:["setTimeout"]});
  const flight=seed({startsAt:now,crashAt:now+1000});
  const pending=watch(flight.id,"flying");
  await turn();
  now+=500;
  const paid=await (await post(cash(flight.id))).json();
  assert.equal(paid.flight.phase,"cashed");
  now+=500;
  mock.timers.tick(1000);
  const final=await (await pending).json();
  assert.deepEqual(final.flight,paid.flight);
  assert.equal(final.balance,paid.balance);
  assert.equal(rows.get(wallet).value.revision,2);
});

test("watch is auth protected, validates parameters and returns mismatched flight/phase immediately", async () => {
  mock.timers.enable({apis:["setTimeout"]});
  const flight=seed();
  assert.equal((await get("?phase=flying")).status,400);
  assert.equal((await watch(flight.id,"crashed")).status,400);
  const mismatch=await (await watch(crypto.randomUUID(),"flying")).json();
  assert.equal(mismatch.flight.id,flight.id);
  const differentPhase=await (await watch(flight.id,"waiting")).json();
  assert.equal(differentPhase.flight.phase,"flying");
  authenticated=false;
  assert.equal((await watch(flight.id,"flying")).status,401);
});

test("watch abort exits promptly and timeout can re-subscribe without revealing crash", async () => {
  mock.timers.enable({apis:["setTimeout"]});
  const flight=seed({startsAt:now,crashAt:now+40_000});
  const controller=new AbortController();
  const aborted=watch(flight.id,"flying",controller.signal);
  await turn();
  controller.abort();
  assert.equal((await aborted).status,499);
  const capped=watch(flight.id,"flying");
  await turn();
  now+=32_000;
  mock.timers.tick(32_000);
  const snapshot=await (await capped).json();
  assert.equal(snapshot.flight.phase,"flying");
  assert.equal(snapshot.flight.endedAt,undefined);
  assert.equal(snapshot.flight.crashAt,undefined);
  const resumed=watch(flight.id,"flying");
  await turn();
  now+=8_000;
  mock.timers.tick(8_000);
  assert.equal((await (await resumed).json()).flight.phase,"crashed");
});
