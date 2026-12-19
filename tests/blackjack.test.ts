import assert from "node:assert/strict";
import {test} from "node:test";
import {
  cutCard,finish,isTableHand,legalBlackjack,nextShoe,playBlackjack,startBlackjack,total,visibleBlackjack,
  type BlackjackAction,type Hand,type TableHand,
} from "../app/api/cassino/cards";

const balance=100_000;
const deal=(cards:number[],stake=1001)=>startBlackjack(stake,[...cards].reverse());
const play=(h:TableHand,action:BlackjackAction,funds=balance)=>{
  const result=playBlackjack(h,action,funds);
  assert.ok(result);
  return result;
};

test("natural pays 3:2 profit with exact half-credit and a regular win pays 1:1",()=>{
  const h=deal([0,7,12,8]);
  assert.equal(h.result,"Blackjack");
  assert.equal(h.payout,2502.5);
  const regular=play(deal([9,9,7,6]),"stand");
  assert.equal(regular.hand.result,"Você venceu");
  assert.equal(regular.payout,2002);
});

test("ordinary and natural pushes return only the initial stake",()=>{
  const ordinary=play(deal([9,9,7,7]),"stand");
  assert.equal(ordinary.hand.result,"Empate");
  assert.equal(ordinary.payout,1001);
  const nat=deal([0,9,12,0]);
  assert.equal(nat.result,"Empate");
  assert.equal(nat.payout,1001);
});

test("dealer peeks on a ten upcard, before player can double",()=>{
  const h=deal([6,9,7,0]);
  assert.equal(h.phase,"settled");
  assert.equal(h.result,"Blackjack da banca");
  assert.deepEqual(legalBlackjack(h,balance),[]);
  assert.equal(playBlackjack(h,"double",balance),null);
});

test("ace insurance hides the hole until decision; pays 2:1 profit on dealer natural only",()=>{
  const h=deal([6,0,7,12]);
  const view=visibleBlackjack(h,balance);
  assert.deepEqual(view.dealer,[0]);
  assert.equal("deck" in view,false);
  assert.equal("split" in view.hands[0],false);
  assert.deepEqual(view.legal,["insure","decline"]);
  assert.equal(view.insurance.offered,500.5);
  const insured=play(h,"insure");
  assert.equal(insured.cost,500.5);
  assert.equal(insured.payout,1501.5);
  assert.equal(insured.hand.result,"Blackjack da banca");
  assert.deepEqual(visibleBlackjack(insured.hand,balance).dealer,[0,12]);
  assert.equal(playBlackjack(insured.hand,"insure",balance),null);
  assert.equal(play(h,"decline").payout,0);
  assert.equal(playBlackjack(h,"insure",500),null);
  const notNatural=play(deal([6,0,7,5]),"insure");
  assert.equal(notNatural.hand.phase,"player");
  assert.equal(notNatural.cost,500.5);
  assert.equal(notNatural.payout,0);
  assert.deepEqual(visibleBlackjack(notNatural.hand,balance).dealer,[0]);
});

test("dealer stands on both hard and soft 17",()=>{
  for(const cards of [[9,9,7,6,2],[9,0,7,5,2]]){
    const initial=deal(cards);
    const r=play(initial,initial.phase==="insurance"?"decline":"stand");
    const settled=r.hand.phase==="player"?play(r.hand,"stand").hand:r.hand;
    assert.equal(total(settled.dealer),17);
    assert.equal(settled.dealer.length,2);
    assert.deepEqual(settled.deck,[2]);
  }
});

test("split up to four hands by equal card value, and settle each once",()=>{
  let h=deal([9,9,12,6,10,11,9,7,8,7]);
  for(let count=2;count<=4;count++){
    const r=play(h,"split");
    assert.equal(r.cost,1001);
    assert.equal(r.payout,0);
    h=r.hand;
    assert.equal(h.hands.length,count);
  }
  assert.ok(!legalBlackjack(h,balance).includes("split"));
  while(h.phase!=="settled"){
    const r=play(h,"stand");
    if(r.hand.phase!=="settled")assert.equal(r.payout,0);
    h=r.hand;
  }
  assert.equal(h.payout,8008);
  assert.deepEqual(h.hands.map(p=>p.result),Array(4).fill("Você venceu"));
  assert.equal(playBlackjack(h,"stand",balance),null);
});

test("split aces get just one card each; 21 is an ordinary win",()=>{
  const r=play(deal([0,9,13,6,9,12]),"split");
  assert.equal(r.cost,1001);
  assert.equal(r.hand.phase,"settled");
  assert.deepEqual(r.hand.hands.map(p=>p.cards.length),[2,2]);
  assert.deepEqual(r.hand.hands.map(p=>[p.result,p.payout]),[["Você venceu",2002],["Você venceu",2002]]);
  assert.deepEqual(legalBlackjack(r.hand,balance),[]);
});

test("doubling adds exactly one initial stake and deals one card, immediately busting or standing",()=>{
  const win=play(deal([4,9,5,6,9,8]),"double");
  assert.equal(win.cost,1001);
  assert.equal(win.payout,4004);
  assert.equal(win.hand.hands[0].stake,2002);
  assert.equal(win.hand.hands[0].cards.length,3);
  assert.deepEqual(win.hand.deck,[8]);
  const bust=play(deal([9,9,5,6,9,8]),"double");
  assert.equal(bust.hand.result,"Você estourou");
  assert.equal(bust.payout,0);
  assert.equal(bust.hand.hands[0].cards.length,3);
  assert.deepEqual(bust.hand.deck,[8]);
});

test("double after non-ace split and no charges/mutation on unavailable actions",()=>{
  const original=deal([7,9,7,6,2,9,1]);
  const snapshot=structuredClone(original);
  assert.equal(playBlackjack(original,"split",1000),null);
  assert.equal(playBlackjack(original,"double",1000),null);
  assert.deepEqual(original,snapshot);
  const split=play(original,"split");
  assert.deepEqual(split.hand.hands[1].cards,[7]); // Future draw is not revealed.
  const double=play(split.hand,"double");
  assert.equal(double.hand.active,1);
  assert.equal(double.hand.hands[0].stake,2002);
  assert.equal(double.hand.hands[1].stake,1001);
  assert.deepEqual(double.hand.hands[1].cards,[7,1]);
});

test("shoe persists between rounds until cut; replenishment has six copies of each card",()=>{
  const h=deal([9,9,7,6]);
  h.deck=Array(cutCard).fill(1);
  assert.strictEqual(nextShoe(h),h.deck);
  h.deck.pop();
  const shoe=nextShoe(h);
  assert.equal(shoe.length,312);
  for(let card=0;card<52;card++)assert.equal(shoe.filter(id=>id===card).length,6);
});

test("legacy active hands still hide the dealer hole, keep hit/stand and preserve payout behavior",()=>{
  const h:Hand={deck:[2],dealer:[9,6],cards:[9,7],stake:1001,result:"",payout:0};
  assert.equal(isTableHand(h),false);
  const view=visibleBlackjack(h,balance);
  assert.deepEqual(view.legal,["hit","stand"]);
  assert.deepEqual(view.dealer,[9]);
  finish(h,false);
  assert.equal(h.result,"Você venceu");
  assert.equal(h.payout,2002);
  assert.deepEqual(visibleBlackjack(h,balance).dealer,[9,6]);
});
