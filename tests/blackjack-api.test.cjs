const test = require("node:test");
const assert = require("node:assert/strict");
const { NextRequest } = require("next/server");

let account, version;
function stub(path,exports) {
  const id=require.resolve(path);
  require.cache[id]={id,loaded:true,exports};
}
stub("../app/api/conta/auth.ts",{player:async()=>({uid:"test",email:"teste@example.invalid",admin:false})});
stub("../app/api/cassino/firestore.ts",{
  readWallet:async()=>({wallet:structuredClone(account),updateTime:version}),
  writeWallet:async(_id,value,old)=>{
    if(old!==version)return false;
    account=structuredClone(value);version=String(Number(version)+1);
    return true;
  },
  listPlayers:async()=>({players:[],cursor:""}),
});
const {POST,GET}=require("../app/api/cassino/route.ts");
const post=(action,revision,stake=1000)=>POST(new NextRequest("http://localhost/api/cassino",
  {method:"POST",headers:{Origin:"http://localhost"},body:JSON.stringify({action,revision,stake})}));
const deck=(draws,balance=8000)=>{
  version="1";
  account={balance,revision:1,rounds:[],hand:{version:2,deck:[...Array(80).fill(3),...draws.slice().reverse()],
    dealer:[],phase:"settled",hands:[],active:0,stake:1000,result:"Empate",payout:0,insurance:{offered:0,stake:0,payout:0}}};
};
const wallet=async result=>(await result.json()).wallet;

test("HTTP: divide, dobra e encerra, sem carta fechada nem liberação dupla",async()=>{
  // Dois 8, banca 6+10, divisão puxa 3; dobra puxa 10. Segunda mão puxa 2, banca tira 9.
  deck([7,5,20,9,2,9,1,8]);
  let r=await post("deal",1);assert.equal(r.status,200);
  let w=await wallet(r);
  assert.equal(w.balance,7000);
  assert.deepEqual(w.hand.dealer,[5]);
  assert.equal("deck" in w.hand,false);
  assert.ok(w.hand.legal.includes("split"));
  const splits=await Promise.all([post("split",2),post("split",2)]);
  assert.deepEqual(splits.map(r=>r.status).sort(),[200,409]);
  w=await wallet(splits.find(r=>r.status===200));
  assert.equal(w.balance,6000);
  assert.equal(w.hand.hands.length,2);
  assert.deepEqual(w.hand.dealer,[5]);
  w=await wallet(await post("double",3));
  assert.equal(w.balance,5000);assert.equal(w.hand.active,1);assert.equal(w.hand.hands[0].cards.length,3);
  assert.ok(w.hand.legal.includes("stand"));
  w=await wallet(await post("stand",4));
  assert.equal(w.balance,11000);assert.equal(w.hand.payout,6000);assert.equal(w.hand.phase,"settled");
  assert.deepEqual(w.hand.dealer,[5,9,8]);assert.equal("deck" in w.hand,false);
  assert.equal((await post("stand",4)).status,409);
  assert.equal((await post("stand",5)).status,400);
  assert.equal((await wallet(await GET())).balance,11000);
});

test("HTTP: seguro exige saldo, aceita meia ficha e não revela a carta antes da escolha",async()=>{
  deck([8,0,19,9],1200);
  let w=await wallet(await post("deal",1,1001));
  assert.deepEqual(w.hand.dealer,[0]);assert.deepEqual(w.hand.legal,["decline"]);assert.equal(w.hand.insurance.offered,500.5);
  assert.equal((await post("insure",2)).status,400);assert.equal(account.balance,199);assert.equal(account.revision,2);
  w=await wallet(await post("decline",2));assert.equal(w.hand.phase,"settled");assert.equal(w.balance,199);

  deck([8,0,19,9],8000);
  w=await wallet(await post("deal",1,1001));
  assert.ok(w.hand.legal.includes("insure"));
  w=await wallet(await post("insure",2));
  assert.equal(w.balance,8000);assert.deepEqual(w.hand.dealer,[0,9]);
  assert.equal(w.hand.insurance.stake,500.5);assert.equal(w.hand.insurance.payout,1501.5);
  assert.equal((await post("insure",2)).status,409);
});
