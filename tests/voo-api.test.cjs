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
stub("../app/api/cassino/firestore.ts", {
  readState: async path => structuredClone(rows.get(path)),
  commitStates: async writes => {
    beforeCommit?.();
    if (writes.some(w => w.updateTime !== rows.get(w.path)?.updateTime)) return false;
    for (const w of writes) put(w.path, structuredClone(w.value));
    return true;
  },
});
const { GET, POST } = require("../app/api/voo/route.ts");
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
afterEach(() => mock.restoreAll());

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
  assert.equal((await GET()).status,401);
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
  assert.deepEqual((await (await GET()).json()),dto);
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
  const live=(await (await GET()).json()).flight;
  assert.equal(live.phase,"flying");
  assert.equal(live.endedAt,undefined);
  assert.equal(live.crashAt,undefined);
  now=flight.crashAt;
  assert.equal((await post(cash(flight.id))).status,409);
  const end=(await (await GET()).json()).flight;
  assert.equal(end.phase,"crashed");
  assert.equal(end.endedAt,flight.crashAt);
  assert.equal(end.payout,0);
  assert.equal(balance(),initial-flight.stake);
  assert.equal(rows.get(wallet).value.revision,1);
});

test("instant crash allows no cashout at takeoff", async () => {
  const flight=seed({startsAt:now,crashAt:now});
  assert.equal((await post(cash(flight.id))).status,409);
  assert.equal((await (await GET()).json()).flight.multiplier,1);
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
  assert.deepEqual((await (await GET()).json()).flight,ok.flight);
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
