import {NextRequest,NextResponse} from "next/server";
import {player} from "../conta/auth";
import {finish,isTableHand,nextShoe,playBlackjack,startBlackjack,visibleBlackjack,type StoredHand} from "./cards";
import {readWallet,writeWallet,listPlayers} from "./firestore";
import {startingBalance,validStake,spin,type Wallet} from "../../slot";

type Account=Wallet & {hand?:StoredHand;email?:string;adjustments?:{by:string;delta:number;at:string}[]};
const empty=():Account=>({balance:startingBalance,revision:0,rounds:[]});
function visible(w:Account){
  const h=w.hand;
  return {balance:w.balance,revision:w.revision,rounds:w.rounds,hand:h?visibleBlackjack(h,w.balance):null};
}
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(){
  try{
    const user=await player();if(!user)return json({error:"Entre para jogar."},401);
    const record=await readWallet("user_"+user.uid);
    return json({wallet:visible(record?.wallet??empty()),player:user});
  }catch{return json({error:"Carteira indisponível."},503);}
}
export async function POST(req:NextRequest){
  if(req.headers.get("origin")!==req.nextUrl.origin)return json({error:"Origem inválida."},403);
  try{
    const user=await player();if(!user)return json({error:"Entre para jogar."},401);
    const b=await req.json();
    if(b.action==="players")return user.admin?json(await listPlayers(typeof b.cursor==="string"?b.cursor:"")):json({error:"Acesso restrito."},403);
    const managing=b.action==="inspect"||b.action==="adjust";
    if(managing&&!user.admin)return json({error:"Acesso restrito."},403);
    if(managing && !/^[a-zA-Z0-9_-]{1,128}$/.test(b.target??""))return json({error:"ID de jogador inválido."},400);
    const id="user_"+(managing?b.target:user.uid);
    const record=await readWallet(id);
    if(managing&&!record)return json({error:"Carteira ainda não ativada."},404);
    const w:Account=record?.wallet??empty();
    if(b.action==="inspect")return json({wallet:visible(w),email:w.email});
    if(b.revision!==w.revision)return json({error:"Carteira atualizada em outra aba. Confira o saldo.",wallet:visible(w)},409);
    if(b.action==="activate" && record)return json({wallet:visible(w)});
    if(b.action==="adjust"){
      if(!Number.isSafeInteger(b.delta)||!b.delta||w.balance+b.delta<0||Math.abs(w.balance+b.delta)>Number.MAX_SAFE_INTEGER/4)return json({error:"Ajuste inválido ou saldo insuficiente."},400);
      w.balance+=b.delta;w.adjustments=[{by:user.uid,delta:b.delta,at:new Date().toISOString()},...(w.adjustments??[])].slice(0,25);
    }else if(b.action==="deal"||b.action==="spin"){
      if(!validStake(b.stake)||w.balance<b.stake)return json({error:"Confira a aposta e o saldo."},400);
      if(b.action==="deal"&&w.hand&&!w.hand.result)return json({error:"Conclua sua mão em andamento."},400);
      w.balance-=b.stake;
      if(b.action==="deal"){
        w.hand=startBlackjack(b.stake,nextShoe(w.hand && isTableHand(w.hand)?w.hand:undefined));
        w.balance+=w.hand.payout;
      }else{const round={...spin(b.stake),id:crypto.randomUUID(),stake:b.stake};w.balance+=round.prize;w.rounds=[round,...w.rounds].slice(0,8);}
    }else if(b.action==="hit"||b.action==="stand"||b.action==="double"||b.action==="split"||b.action==="insure"||b.action==="decline"){
      if(!w.hand||w.hand.result)return json({error:"A mão terminou.",wallet:visible(w)},400);
      if(isTableHand(w.hand)){
        const played=playBlackjack(w.hand,b.action,w.balance);
        if(!played)return json({error:"Ação indisponível para esta mão ou saldo insuficiente.",wallet:visible(w)},400);
        w.hand=played.hand;
        w.balance+=played.payout-played.cost;
      }else{
        if(b.action!=="hit" && b.action!=="stand")return json({error:"Nesta mão antiga, você só pode pedir carta ou parar.",wallet:visible(w)},400);
        finish(w.hand,b.action==="hit");w.balance+=w.hand.payout;
      }
    }else if(b.action!=="activate")return json({error:"Ação inválida."},400);
    if(!managing)w.email=user.email;
    w.revision++;
    if(!await writeWallet(id,w,record?.updateTime))return json({error:"Carteira atualizada. Recarregue antes de continuar."},409);
    return json({wallet:visible(w),email:w.email});
  }catch{return json({error:"Não foi possível atualizar a carteira. Recarregue para conferir."},503);}
}
