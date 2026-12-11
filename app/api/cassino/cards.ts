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
