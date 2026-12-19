import { randomInt } from "node:crypto";
export type Hand = {deck:number[]; dealer:number[]; cards:number[]; stake:number; result:string; payout:number};
export function total(cards:number[]) {
  let sum=0, aces=0;
  for(const card of cards){const rank=card%13+1;sum+=Math.min(rank,10);if(rank===1) aces++;}
  return aces && sum+10<=21 ? sum+10 : sum;
}
export function deal(stake:number):Hand{
  const deck=Array.from({length:312},(_,i)=>i%52);
  for(let i=deck.length-1;i>0;i--){const j=randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}
  const cards=[deck.pop()!,deck.pop()!], dealer=[deck.pop()!,deck.pop()!];
  const hand={deck,cards,dealer,stake,result:"",payout:0};
  if(total(cards)===21 || total(dealer)===21){
    if(total(cards)===total(dealer)){hand.result="Empate";hand.payout=stake;}
    else if(total(cards)===21){hand.result="Blackjack";hand.payout=stake*2.5;}
    else hand.result="Blackjack da banca";
  }
  return hand;
}
export function finish(hand:Hand,hit:boolean){
  if(hit) hand.cards.push(hand.deck.pop()!);
  const points=total(hand.cards);
  if(points>21){hand.result="Você estourou";return;}
  if(hit && points<21)return;
  while(total(hand.dealer)<17)hand.dealer.push(hand.deck.pop()!);
  const house=total(hand.dealer);
  hand.result=house>21||points>house?"Você venceu":points===house?"Empate":"A banca venceu";
  hand.payout=hand.result==="Você venceu"?2*hand.stake:hand.result==="Empate"?hand.stake:0;
}

export type BlackjackAction = "hit" | "stand" | "double" | "split" | "insure" | "decline";
type Phase = "insurance" | "player" | "settled";
type PlayerHand = {cards:number[]; stake:number; result:string; payout:number; state:"playing"|"stood"|"bust"|"settled"; split:boolean; splitAces:boolean};
type Insurance = {offered:number; stake:number; payout:number};
export type TableHand = {
  version:2; deck:number[]; dealer:number[]; phase:Phase; hands:PlayerHand[]; active:number;
  stake:number; result:string; payout:number; insurance:Insurance;
};
export type StoredHand = Hand | TableHand;
export const isTableHand = (h:StoredHand): h is TableHand => "version" in h && h.version === 2;

const value = (card:number) => Math.min(card%13+1,10);
const natural = (cards:number[]) => cards.length===2 && total(cards)===21;
const freshShoe = () => {
  const deck=Array.from({length:312},(_,i)=>i%52);
  for(let i=deck.length-1;i>0;i--){const j=randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}
  return deck;
};
// With 80 reserved cards, even four long player hands and the dealer can finish without reshuffling.
export const cutCard = 80;
export function nextShoe(previous?:TableHand) {
  return previous && previous.deck.length>=cutCard ? previous.deck : freshShoe();
}
function draw(deck:number[]){
  const card=deck.pop();
  if(card===undefined)throw new Error("Baralho insuficiente.");
  return card;
}
const newPlayer = (cards:number[],stake:number,split=false,splitAces=false):PlayerHand =>
  ({cards,stake,result:"",payout:0,state:"playing",split,splitAces});

function settle(h:TableHand, dealerNatural=false) {
  // No more dealer draws if all player hands busted, or only a natural needs paying.
  if(!dealerNatural && h.hands.some(p=>p.state!=="bust" && (p.split || !natural(p.cards)))){
    while(total(h.dealer)<17)h.dealer.push(draw(h.deck)); // Stand on hard and soft 17.
  }
  const house=total(h.dealer);
  for(const p of h.hands){
    const points=total(p.cards), playerNatural=!p.split && natural(p.cards);
    if(points>21)p.result="Você estourou";
    else if(dealerNatural){
      if(playerNatural){p.result="Empate";p.payout=p.stake;}
      else p.result="Blackjack da banca";
    }else if(playerNatural){p.result="Blackjack";p.payout=p.stake*2.5;}
    else if(house>21 || points>house){p.result="Você venceu";p.payout=p.stake*2;}
    else if(points===house){p.result="Empate";p.payout=p.stake;}
    else p.result="A banca venceu";
    p.state="settled";
  }
  h.insurance.payout=dealerNatural ? h.insurance.stake*3 : 0; // Stake back plus 2:1.
  h.payout=h.insurance.payout+h.hands.reduce((sum,p)=>sum+p.payout,0);
  h.result=h.hands.length===1?h.hands[0].result:"Rodada concluída";
  h.phase="settled";
}
function afterPeek(h:TableHand) {
  const up=value(h.dealer[0]), dealerNatural=(up===1 || up===10) && natural(h.dealer);
  if(dealerNatural || natural(h.hands[0].cards))settle(h,dealerNatural);
  else h.phase="player";
}
export function startBlackjack(stake:number, shoe:readonly number[]=freshShoe()):TableHand {
  const deck=[...shoe];
  const first=draw(deck),up=draw(deck),second=draw(deck),hole=draw(deck);
  const h:TableHand={
    version:2, deck, dealer:[up,hole], phase:"player", hands:[newPlayer([first,second],stake)],
    active:0, stake, result:"", payout:0,
    // Fictional credits support exact halves for odd stakes, both here and at 3:2.
    insurance:{offered:value(up)===1?stake/2:0,stake:0,payout:0},
  };
  if(h.insurance.offered)h.phase="insurance";
  else afterPeek(h);
  return h;
}
export function legalBlackjack(h:TableHand,balance:number):BlackjackAction[] {
  if(h.phase==="settled")return [];
  if(h.phase==="insurance")return balance>=h.insurance.offered?["insure","decline"]:["decline"];
  const p=h.hands[h.active];
  const legal:BlackjackAction[]=["hit","stand"];
  if(p.cards.length===2 && !p.splitAces && balance>=p.stake){
    legal.push("double");
    if(h.hands.length<4 && value(p.cards[0])===value(p.cards[1]))legal.push("split");
  }
  return legal;
}
function advance(h:TableHand){
  if(h.hands[h.active].state==="playing")return;
  for(let next=h.active+1;next<h.hands.length;next++){
    const p=h.hands[next];
    if(p.state!=="playing")continue;
    h.active=next;
    if(p.cards.length===1)p.cards.push(draw(h.deck));
    if(total(p.cards)<21)return;
    p.state="stood";
  }
  settle(h);
}
// The only additional charge is computed from the stored hand. Failed actions never mutate it.
export function playBlackjack(hand:TableHand,action:BlackjackAction,balance:number) {
  if(!legalBlackjack(hand,balance).includes(action))return null;
  const h=structuredClone(hand);
  const p=h.hands[h.active];
  let cost=0;
  if(action==="insure" || action==="decline"){
    if(action==="insure")h.insurance.stake=cost=h.insurance.offered;
    afterPeek(h);
  }else if(action==="split"){
    cost=p.stake;
    const aces=value(p.cards[0])===1;
    const first=newPlayer([p.cards[0],draw(h.deck)],p.stake,true,aces);
    const second=newPlayer(aces?[p.cards[1],draw(h.deck)]:[p.cards[1]],p.stake,true,aces);
    for(const child of [first,second])if(aces || total(child.cards)===21)child.state="stood";
    h.hands.splice(h.active,1,first,second);
    advance(h);
  }else {
    if(action==="double"){cost=p.stake;p.stake+=cost;}
    if(action!=="stand")p.cards.push(draw(h.deck));
    const points=total(p.cards);
    if(points>21)p.state="bust";
    else if(points===21 || action!=="hit")p.state="stood";
    advance(h);
  }
  return {hand:h,cost,payout:h.phase==="settled"?h.payout:0};
}
export function visibleBlackjack(h:StoredHand,balance:number) {
  if(!isTableHand(h)){
    return {
      cards:h.cards,dealer:h.result?h.dealer:[h.dealer[0]],result:h.result,stake:h.stake,payout:h.payout,
      phase:h.result?"settled":"player",hands:[{cards:h.cards,stake:h.stake,result:h.result,payout:h.payout}],
      active:0,legal:h.result?[]:["hit","stand"],insurance:{offered:0,stake:0,payout:0},
    };
  }
  return {
    cards:h.hands[h.active].cards,dealer:h.phase==="settled"?h.dealer:[h.dealer[0]],
    result:h.result,stake:h.stake,payout:h.payout,phase:h.phase,
    hands:h.hands.map(({cards,stake,result,payout,state})=>({cards,stake,result,payout,state})),
    active:h.active,legal:legalBlackjack(h,balance),insurance:h.insurance,
  };
}
