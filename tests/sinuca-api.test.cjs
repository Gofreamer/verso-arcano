const test = require("node:test");
const assert = require("node:assert/strict");
const { NextRequest } = require("next/server");
const { newMatch } = require("../app/sinuca-engine.ts");

// Isolated test process. Only the account and storage boundaries are replaced.
const rows = new Map();
const wallet = "casino_wallets/user_test";
const game = "casino_pool/user_test";
function put(path, value) {
  rows.set(path, { path, value, updateTime: crypto.randomUUID() });
}
function stub(path, exports) {
  const id = require.resolve(path);
  require.cache[id] = { id, loaded: true, exports };
}
stub("../app/api/conta/auth.ts", { player: async () => ({ uid: "test" }) });
stub("../app/api/cassino/firestore.ts", {
  readState: async path => structuredClone(rows.get(path)),
  commitStates: async writes => {
    if (writes.some(w => w.updateTime !== rows.get(w.path)?.updateTime)) return false;
    for (const w of writes) put(w.path, w.value);
    return true;
  },
});
const { GET, POST } = require("../app/api/sinuca/route.ts");
const post = body => POST(new NextRequest("http://localhost/api/sinuca", {
  method: "POST", headers: {origin:"http://localhost"}, body: JSON.stringify(body),
}));
const start = (entry, previous=null) => ({action:"start", id:crypto.randomUUID(), entry, previous});
const balance = () => rows.get(wallet).value.balance;
test.beforeEach(() => {
  rows.clear();
  put(wallet, {balance:500000, revision:0});
});

test("rejects invalid stakes, insufficient funds and client rewards", async () => {
  for (const entry of [undefined, null, "1000", 999, 1000.5, 500001, -1000]) {
    assert.equal((await post(start(entry))).status, 400);
  }
  assert.equal((await post({...start(1000), payout:3000})).status,400);
  put(wallet,{balance:999,revision:0});
  assert.equal((await post(start(1000))).status,400);
  assert.equal(balance(),999);
  assert.ok(!rows.has(game));
});

test("concurrent start, retry, abandonment and delayed duplicate", async () => {
  const first = start(1000);
  const pair = await Promise.all([post(first),post(first)]);
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
  await post({...first, entry:2000});
  assert.equal(rows.get(game).value.entry,1000);
  assert.equal(balance(),499000);
  for (const current of [first,start(4000,first.id)]) {
    if(current!==first)assert.equal((await post(current)).status,200);
    assert.equal((await post({action:"retire",id:current.id,revision:0})).status,200);
  }
  assert.equal((await post(first)).status,409);
  assert.equal(balance(),495000);
});

for(const entry of [undefined,500000]) {
  test("single payout from stored entry " + (entry ?? "legacy"), async () => {
    const {id}=start(entry);
    const match={...newMatch(72),shots:2,playerGroup:"solids",balls:[{id:0,x:450,y:250},{id:8,x:450,y:120}]};
    if (entry === undefined) delete match.playerGroup; // genuinely old stored row
    put(game,{id,match,revision:2,payout:0,...(entry?{entry}:{})});
    assert.equal((await (await GET()).json()).game.difficulty,"especialista");
    const shot={action:"shot",id,revision:2,angle:-Math.PI/2,power:.46};
    assert.equal((await post({...shot,entry:3000})).status,400);
    const pair=await Promise.all([post(shot),post(shot)]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    assert.equal((await post(shot)).status,409);
    await post({...shot,revision:3});
    assert.equal(balance(),500000+3*(entry??1000));
    assert.equal(rows.get(wallet).value.revision,1);
  });
}
test("draw returns the original maximum entry", async () => {
  const cmd=start(500000);
  assert.equal((await post(cmd)).status,200);
  assert.equal(balance(),0);
  const active=rows.get(game).value;
  put(game,{...active,match:{...active.match,shots:59}});
  await post({action:"shot",id:cmd.id,revision:0,angle:Math.PI,power:.12});
  assert.equal(rows.get(game).value.match.winner,"draw");
  assert.equal(balance(),500000);
});

test("shared wallet preserves a half credit left by blackjack", async () => {
  put(wallet, {balance: 2500.5, revision: 0});
  const cmd=start(1000);
  assert.equal((await post(cmd)).status,200);
  assert.equal(balance(),1500.5);
  const active=rows.get(game).value;
  put(game,{...active,match:{...active.match,shots:59}});
  assert.equal((await post({action:"shot",id:cmd.id,revision:0,angle:Math.PI,power:.12})).status,200);
  assert.equal(balance(),2500.5);
});

test("mode-specific stake ceilings and valid explicit mode", async () => {
  put(wallet, {balance: 2_000_000.5, revision:0});
  for (const [entry, difficulty] of [[3_001,"noobinho"],[500_001,"especialista"],[1_000,"lenda"],[2_000_001,"infernal"]]) {
    assert.equal((await post({...start(entry),difficulty})).status,400);
  }
  assert.equal(balance(),2_000_000.5);
  for (const [entry,difficulty] of [[3_000,"noobinho"],[500_000,"especialista"],[1_000_001,"infernal"]]) {
    const oldGame=rows.get(game)?.value;
    const first={...start(entry,oldGame?.id),difficulty};
    const response=await post(first);
    assert.equal(response.status,200);
    assert.equal((await response.json()).game.difficulty,difficulty);
    assert.equal((await post({action:"retire",id:first.id,revision:0})).status,200);
  }
  assert.equal(balance(),496_999.5);
});

test("mode locked when opening a challenge and no client override during turns", async () => {
  const first={...start(3000),difficulty:"noobinho"};
  assert.equal((await post(first)).status,200);
  for (const retry of [{...first,difficulty:"infernal"},{...start(1000),difficulty:"infernal"}]) {
    const response=await post(retry);
    const {game:current} = await response.json();
    assert.equal(current.difficulty,"noobinho");
    assert.equal(current.id,first.id);
  }
  assert.equal((await post({action:"bot",id:first.id,revision:0,difficulty:"infernal"})).status,400);
  assert.equal(balance(),497_000);
});

for (const [difficulty, multiplier, entry] of [["noobinho",3,3_000],["especialista",3,500_000],["infernal",9,712_345]]) {
  test(`wins in ${difficulty} return ${multiplier} times the stake once`, async () => {
    const {id}=start(entry);
    const match={...newMatch(72),shots:2,playerGroup:"solids",balls:[{id:0,x:450,y:250},{id:8,x:450,y:120}]};
    put(game,{id,match,revision:2,payout:0,entry,difficulty});
    assert.equal((await (await GET()).json()).game.difficulty,difficulty);
    const shot={action:"shot",id,revision:2,angle:-Math.PI/2,power:.46};
    const pair=await Promise.all([post(shot),post(shot)]);
    assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
    assert.equal(balance(),500_000+multiplier*entry);
    assert.equal(rows.get(game).value.payout,multiplier*entry);
  });
}

test("infernal draw returns original stake; overflow rejected without charges", async () => {
  put(wallet, {balance: Number.MAX_SAFE_INTEGER/2-2_000, revision:0});
  const huge={...start(1_000),difficulty:"infernal"};
  assert.equal((await post(huge)).status,400);
  assert.equal(balance(),Number.MAX_SAFE_INTEGER/2-2_000);
  put(wallet, {balance: 777_777.5, revision:0});
  const first={...start(777_777),difficulty:"infernal"};
  assert.equal((await post(first)).status,200);
  assert.equal(balance(),0.5);
  const active=rows.get(game).value;
  put(game,{...active,match:{...active.match,shots:59}});
  assert.equal((await post({action:"shot",id:first.id,revision:0,angle:Math.PI,power:.12})).status,200);
  assert.equal(rows.get(game).value.match.winner,"draw");
  assert.equal(balance(),777_777.5);
});

test("the server uses the stored difficulty to play the bot turn", async () => {
  const {chooseBotShot}=require("../app/sinuca-engine.ts");
  for (const difficulty of ["noobinho","especialista","infernal"]) {
    const {id}=start(1000);
    const match={...newMatch(72),shots:2,turn:"bot",balls:[{id:0,x:360,y:310},{id:8,x:450,y:130},{id:9,x:430,y:120}]};
    put(game,{id,match,revision:2,payout:0,entry:1000,difficulty});
    const reply = await (await post({action:"bot",id,revision:2})).json();
    assert.equal(reply.game.difficulty, difficulty);
    assert.deepEqual(reply.replay.shot, chooseBotShot(match,difficulty));
  }
});

test("server stores an open rack and persists the shooter's group after the first legal pot", async () => {
  const next=start(1000);
  const opened = await (await post(next)).json();
  assert.equal(opened.game.match.playerGroup,null);
  const cue={id:0,x:450,y:250}, stripes={id:11,x:450,y:120};
  const active=rows.get(game).value;
  put(game,{...active,revision:3,match:{
    ...active.match,shots:3,turn:"player",balls:[cue,stripes,{id:1,x:760,y:275},{id:8,x:625,y:348}]
  }});
  const shot={action:"shot",id:next.id,revision:3,angle:-Math.PI/2,power:.46};
  assert.equal((await post({...shot,playerGroup:"solids"})).status,400);
  const result=await (await post(shot)).json();
  assert.deepEqual(result.replay.potted,[11]);
  assert.equal(result.game.match.playerGroup,"stripes");
  assert.equal(result.game.match.turn,"player");
  assert.equal((await (await GET()).json()).game.match.playerGroup,"stripes");
  assert.equal(balance(),499_000);
});

test("in an open challenge a ball potted by the bot gives the human the opposite group", async () => {
  const next=start(1000);
  assert.equal((await post(next)).status,200);
  const active=rows.get(game).value;
  put(game,{...active,revision:3,match:{
    ...active.match,shots:3,turn:"bot",
    balls:[{id:0,x:450,y:250},{id:1,x:450,y:120},{id:11,x:795,y:279},{id:8,x:625,y:348}]
  }});
  const result=await (await post({action:"bot",id:next.id,revision:3})).json();
  assert.deepEqual(result.replay.potted,[1]);
  assert.equal(result.game.match.playerGroup,"stripes");
  assert.equal(result.game.match.turn,"bot");
  assert.equal(balance(),499_000);
});
