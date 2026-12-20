import "server-only";
import { sign } from "node:crypto";
import type { Wallet } from "../../slot";

let access: { token: string; expiresAt: number } | undefined;

async function authorize() {
  if (access && Date.now() < access.expiresAt) return access.token;
  const endpoint = "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claim = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({
    iss: process.env.FIREBASE_CLIENT_EMAIL,
    aud: endpoint,
    scope: "https://www.googleapis.com/auth/datastore",
    iat: now,
    exp: now + 3_600,
  });
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replaceAll("\\n", "\n");
  if (!privateKey || !process.env.FIREBASE_CLIENT_EMAIL) throw new Error("Firestore indisponível");
  const signature = sign("RSA-SHA256", Buffer.from(claim), privateKey).toString("base64url");
  const response = await fetch(endpoint, {
    method: "POST",
    cache: "no-store",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: claim + "." + signature,
    }),
  });
  if (!response.ok) throw new Error("Autenticação do Firestore falhou: " + response.status);
  const data = await response.json() as { access_token: string; expires_in: number };
  access = { token: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000 };
  return access.token;
}

async function request(id: string, update?: { wallet: Wallet; updateTime?: string }) {
  const project = process.env.FIREBASE_PROJECT_ID;
  if (!project) throw new Error("Projeto Firebase indisponível");
  const url = new URL(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/casino_wallets/${id}`);
  if (update) {
    if (update.updateTime) url.searchParams.set("currentDocument.updateTime", update.updateTime);
    else url.searchParams.set("currentDocument.exists", "false");
  }
  return fetch(url, {
    method: update ? "PATCH" : "GET",
    cache: "no-store",
    headers: { Authorization: "Bearer " + await authorize(), "Content-Type": "application/json" },
    body: update ? JSON.stringify({ fields: { state: { stringValue: JSON.stringify(update.wallet) } } }) : undefined,
  });
}

export async function readWallet(id: string) {
  const response = await request(id);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Leitura do Firestore falhou: " + response.status);
  const document = await response.json() as { updateTime: string; fields: { state: { stringValue: string } } };
  return { updateTime: document.updateTime, wallet: JSON.parse(document.fields.state.stringValue) as Wallet };
}

export async function writeWallet(id: string, wallet: Wallet, updateTime?: string) {
  const response = await request(id, { wallet, updateTime });
  if ([404, 409, 412].includes(response.status)) return false;
  if (response.status === 400) {
    const body = await response.json().catch(() => null) as { error?: { status?: string } } | null;
    if (body?.error?.status === "FAILED_PRECONDITION") return false;
  }
  if (!response.ok) throw new Error("Gravação do Firestore falhou: " + response.status);
  return true;
}

export async function listPlayers(cursor:string) {
  const project=process.env.FIREBASE_PROJECT_ID;
  const endpoint=new URL("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents/casino_wallets");
  endpoint.searchParams.set("pageSize","100");
  if(cursor)endpoint.searchParams.set("pageToken",cursor);
  const response=await fetch(endpoint,{cache:"no-store",headers:{Authorization:"Bearer "+await authorize()}});
  if(!response.ok)throw Error("Listagem indisponível");
  const data=await response.json() as {nextPageToken?:string;documents?:{name:string;fields:{state:{stringValue:string}}}[]};
  return {players:(data.documents??[]).filter(d=>d.name.split("/").pop()?.startsWith("user_")).map(d=>{
    const w=JSON.parse(d.fields.state.stringValue);
    return {id:d.name.split("/").pop()!.slice(5),email:String(w.email),balance:Number(w.balance)};
  }),cursor:data.nextPageToken??""};
}

type StateRecord<T> = { path: string; updateTime: string; value: T };
type StateDocument = { name: string; updateTime: string; fields: { state: { stringValue: string } } };
function decodeState<T>(doc: StateDocument): StateRecord<T> {
  return { path: doc.name.split("/documents/")[1], updateTime: doc.updateTime, value: JSON.parse(doc.fields.state.stringValue) as T };
}
function database() {
  if (!process.env.FIREBASE_PROJECT_ID) throw Error("Projeto Firebase indisponível.");
  return "projects/" + process.env.FIREBASE_PROJECT_ID + "/databases/(default)/documents";
}
async function firestoreFetch(suffix: string, body?: object, token?: string) {
  return fetch("https://firestore.googleapis.com/v1/" + database() + suffix, {
    cache: "no-store", method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + (token ?? await authorize()), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}
export async function readState<T>(path: string, token?: string) {
  const response = await firestoreFetch("/" + path, undefined, token);
  if (response.status === 404) return null;
  if (!response.ok) throw Error("Leitura indisponível.");
  return decodeState<T>(await response.json());
}
/** Share one OAuth exchange when loading two records in a single request. */
export async function readStatePair<T,U>(first: string, second: string) {
  const token = await authorize();
  return Promise.all([readState<T>(first, token), readState<U>(second, token)]);
}
export async function listStates<T>(collection: string, cursor: string) {
  const query = new URLSearchParams({ pageSize: "50" });
  if (cursor) query.set("pageToken",cursor);
  const response = await firestoreFetch("/" + collection + "?" + query);
  if (!response.ok) throw Error("Listagem indisponível.");
  const result = await response.json() as { documents?: StateDocument[]; nextPageToken?: string };
  return { records: (result.documents ?? []).map(decodeState<T>), cursor: result.nextPageToken ?? "" };
}
export async function commitStates(writes: { path: string; value: object; updateTime?: string }[]) {
  const response = await firestoreFetch(":commit", { writes: writes.map(write => ({
    update: { name: database() + "/" + write.path, fields: { state: { stringValue: JSON.stringify(write.value) } } },
    currentDocument: write.updateTime ? { updateTime: write.updateTime } : { exists: false },
  })) });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (["ABORTED","FAILED_PRECONDITION","ALREADY_EXISTS","NOT_FOUND"].includes(body?.error?.status)) return false;
    throw Error("Gravação indisponível.");
  }
  return true;
}
