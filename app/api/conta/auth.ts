import "server-only";
import { cookies } from "next/headers";

export async function identity(action: string, body: object) {
  const url = "https://identitytoolkit.googleapis.com/v1/accounts:" + action + "?key=" + process.env.FIREBASE_API_KEY;
  const response = await fetch(url,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if (!response.ok) throw new Error("Firebase recusou a solicitação.");
  return response.json();
}

export async function player() {
  const refresh = (await cookies()).get("casino_login")?.value;
  if (!refresh) return null;
  const response = await fetch("https://securetoken.googleapis.com/v1/token?key="+process.env.FIREBASE_API_KEY,{
    method:"POST",cache:"no-store",body:new URLSearchParams({grant_type:"refresh_token",refresh_token:refresh})
  });
  if (!response.ok) { if(response.status===400) return null; throw new Error("Firebase indisponível"); }
  const token = await response.json();
  const account = (await identity("lookup",{idToken:token.id_token})).users[0];
  const admin = account.email?.toLowerCase() === "richardsiva12@gmail.com" &&
    (account.emailVerified === true || (!!process.env.CASINO_MASTER_UID && account.localId === process.env.CASINO_MASTER_UID));
  return {uid:String(account.localId), email:String(account.email), admin};
}
