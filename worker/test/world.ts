/** The whole Worker in memory: its Durable Objects, and the emails it asked to send. */
import { Account, type Storage } from "../src/account";
import { handle, type Env } from "../src/index";
export const APP = "https://app.example";
export const MASTER = "a-test-master-key-of-at-least-32-characters";
export class Mem implements Storage {
  map = new Map<string, unknown>();
  async get<T>(k: string) { return this.map.get(k) as T | undefined; }
  async put<T>(k: string, v: T) { this.map.set(k, structuredClone(v)); }
  async delete(k: string) { return this.map.delete(k); }
  async list<T>({ prefix, start, limit }: { prefix: string; start?: string; limit?: number }) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix) && (start === undefined || k >= start)).sort();
    return new Map(keys.slice(0, limit ?? keys.length).map((k) => [k, this.map.get(k) as T]));
  }
  async deleteAll() { this.map.clear(); }
}
export function world() {
  const objects = new Map<string, { account: Account; storage: Mem }>();
  const mails: { to: string; link: string }[] = [];
  const env: Env = { ALLOWED_ORIGINS: APP, WEB_APP_ORIGIN: APP, ACCOUNT_KEY: MASTER, RESEND_API_KEY: "k", NEWSLETTER_ADDRESS: "news@in.example.org" };
  env.ACCOUNTS = { idFromName: (n: string) => n, get: (id: string) => {
    if (!objects.has(id)) { const storage = new Mem(); objects.set(id, { storage, account: new Account({ storage, getWebSockets: () => [], getTags: () => [] } as unknown as DurableObjectState, env) }); }
    const { account } = objects.get(id)!;
    return { fetch: (i: string, init?: RequestInit) => account.fetch(new Request(i, init)) };
  } } as unknown as DurableObjectNamespace;
  const fetcher = async (u: string, init?: RequestInit) => { if (u.includes("resend")) { const b = JSON.parse(init!.body as string); mails.push({ to: b.to[0], link: /#token=(\S+)/.exec(b.text)![1] }); return new Response("{}"); } return new Response("", { status: 404 }); };
  const call = (method: string, path: string, key: string | null, body?: unknown, headers: Record<string, string> = {}) => handle(new Request("https://worker.example" + path, { method, headers: { Origin: APP, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, fetcher);
  const open = async (path: string, email: string, key: string | null = null) => {
    // forget the one-a-minute pause
    for (const [n, o] of objects) if (n.startsWith("email:")) o.storage.map.delete("mailed");
    const r = await call("POST", path, key, { email }); if (r.status !== 204) throw new Error("mail " + r.status);
    return (await (await call("POST", "/account/email/finish", key, { token: mails.at(-1)!.link })).json()) as { key: string; email: string };
  };
  return { env, objects, mails, call, open };
}
