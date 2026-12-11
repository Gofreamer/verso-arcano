import { NextRequest,NextResponse } from "next/server";
import { identity,player } from "./auth";
export async function GET() {
  return NextResponse.json({player:await player()},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(req:NextRequest) {
  if(req.headers.get("origin")!==req.nextUrl.origin) return new Response(null,{status:403});
  const data=await req.json().catch(()=>null);
  const result=NextResponse.json({ok:true});
  if(data?.action==="logout"){result.cookies.delete("casino_login");return result;}
  if(!["login","signup","recover","verify"].includes(data?.action)||typeof data.email!=="string") return new Response(null,{status:400});
  try {
    if(data.action==="recover"){await identity("sendOobCode",{requestType:"PASSWORD_RESET",email:data.email});return result;}
    const auth=await identity(data.action==="signup"?"signUp":"signInWithPassword",{email:data.email,password:data.password,returnSecureToken:true});
    if(data.action==="signup" || data.action==="verify") await identity("sendOobCode",{requestType:"VERIFY_EMAIL",idToken:auth.idToken});
    result.cookies.set("casino_login",auth.refreshToken,{httpOnly:true,secure:req.nextUrl.protocol==="https:",sameSite:"strict",path:"/",maxAge:60*60*24*30});
    return result;
  } catch {return NextResponse.json({error:"Confira seu e-mail e senha ou tente novamente mais tarde."},{status:400});}
}
