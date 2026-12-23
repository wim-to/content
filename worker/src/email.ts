/**
 * Signing in with an email address (#166): Content emails a sign-in link, and opening it signs that
 * device or browser in. No password. Instapaper stays a way in for accounts it opened.
 *
 *  - POST /account/email/start  {"email"}: emails a sign-in link. Always
 *                               answers 204, so it says nothing about which addresses have accounts.
 *                               429 when too many were asked for: a few a minute from one IP address
 *                               (MAIL_LIMITER), and one a minute and five an hour for one address,
 *                               whoever asks. The same goes for /add.
 *  - POST /account/email/add    {"email"} with a device key: emails a link that adds the address to
 *                               this account, so either way in opens the same library.
 *  - POST /account/email/finish {"token"} (from the link): for a sign-in, a new device key and the
 *                               address ({"key", "email"}); for an added address, {"email"}, and
 *                               only with a device key of the account it is added to, else 403. 410
 *                               when the link is used or too old; 409 when the address already
 *                               belongs to another account.
 *
 * The link carries a token signed with a key derived from ACCOUNT_KEY: the address, what it is for,
 * when it ends and a random id, so nothing has to be stored before it is opened. Each link works
 * once. Which account an address opens is kept in its own Durable Object, named after an HMAC of the
 * address: it stores the account id, the used link ids and when the last few emails went out, never
 * the address. The emails go out
 * through Resend (RESEND_API_KEY); Resend sees the address and the email. Nothing is logged.
 */

import { accountIdOf, addDeviceKey, allowedOrigins, base64url, corsHeaders, derive, hex, limitedText, plain, TIMEOUT_MS } from "./account";
import type { Env } from "./index";

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** How long a sign-in link works. */
export const LINK_MS = 30 * 60 * 1000;
/** One email a minute to an address, and five an hour, whoever asks for them. */
export const MAIL_GAP_MS = 60 * 1000;
export const MAIL_HOUR_MS = 60 * 60 * 1000;
export const MAILS_PER_HOUR = 5;
/** The longest address accepted (RFC 5321). */
const MAX_EMAIL = 254;
const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const RESEND_URL = "https://api.resend.com/emails";
/** The path the web app and the Android app (an App Link) open a sign-in link at. */
export const LINK_PATH = "/signin";

/** What a link is for: a sign-in, or adding the address to an account. */
export interface LinkClaims {
  email: string;
  /** The account the address is added to; absent for a sign-in. */
  account?: string;
  /** When the link stops working, in milliseconds. */
  expires: number;
  /** A random id, so each link works once. */
  id: string;
}

/** The address as one account knows it: trimmed and in lower case, or null when it isn't one. */
export function normalEmail(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const email = text.trim().toLowerCase();
  return email.length <= MAX_EMAIL && EMAIL_PATTERN.test(email) ? email : null;
}

export async function handleEmail(request: Request, env: Env, url: URL, fetcher: Fetcher, clock: () => number = Date.now): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins(env).includes(origin)) return plain(403, "Not allowed");
  const cors = origin ? corsHeaders(origin) : {};
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const action = url.pathname.slice("/account/email/".length);
  if (!["start", "add", "finish"].includes(action)) return plain(404, "Not available", cors);
  if (request.method !== "POST") return plain(405, "Not available", cors);
  if (!env.ACCOUNTS || !env.ACCOUNT_KEY) return plain(503, "Accounts aren't set up on this server", cors);
  if (env.LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.LIMITER.limit({ key: `email:${ip}` });
    if (!success) return plain(429, "Too many requests", cors);
  }
  const text = await limitedText(request, 4096);
  if (text === null) return plain(413, "Too large", cors);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return plain(400, "Not JSON", cors);
  }
  if (!body || typeof body !== "object") return plain(400, "Not JSON", cors);

  if (action === "finish") {
    const claims = typeof body.token === "string" ? await readToken(env.ACCOUNT_KEY, body.token, clock()) : null;
    if (!claims) return plain(410, "This link is used or too old", cors);
    return finish(request, env, claims, cors);
  }

  const email = normalEmail(body.email);
  if (!email) return plain(400, "Not an email address", cors);
  if (!env.RESEND_API_KEY) return plain(503, "Email isn't set up on this server", cors);
  let account: string | undefined;
  if (action === "add") {
    account = await signedInAccount(request, env);
    if (!account) return plain(401, "Sign in again", cors);
  }
  // Emails cost the sender's quota and its good name, and anyone can type anyone's address: a few a
  // minute from one IP address, and a pause per address that holds whoever asks.
  if (env.MAIL_LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.MAIL_LIMITER.limit({ key: ip });
    if (!success) return plain(429, "Too many requests", cors);
  }
  const emailId = await emailIdOf(env.ACCOUNT_KEY, email);
  const directory = env.ACCOUNTS.get(env.ACCOUNTS.idFromName(`email:${emailId}`));
  const mail = (release?: number) => directory.fetch("https://account/emailMail", { method: "POST", headers: { "X-Account": emailId }, body: JSON.stringify({ release }) });
  const turn = await mail();
  if (turn.status === 429) return plain(429, "Too many requests", cors);
  if (!turn.ok) return plain(503, "Try again", cors);
  const { at } = (await turn.json()) as { at: number };
  const claims: LinkClaims = { email, ...(account ? { account } : {}), expires: clock() + LINK_MS, id: base64url(crypto.getRandomValues(new Uint8Array(16))) };
  const link = `${webAppOrigin(env)}${LINK_PATH}#token=${await makeToken(env.ACCOUNT_KEY, claims)}`;
  const sent = await sendEmail(env, fetcher, email, link, account ? "add" : "signin");
  if (!sent) {
    // Nothing went out, so it doesn't count: trying again at once is fine.
    await mail(at);
    return plain(502, "The email couldn't be sent", cors);
  }
  return new Response(null, { status: 204, headers: cors });
}

/** The account of the device key sent along, or undefined when there is none or it no longer works. */
async function signedInAccount(request: Request, env: Env): Promise<string | undefined> {
  const key = /^([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec((request.headers.get("Authorization") ?? "").replace(/^Bearer /, ""));
  if (!key) return undefined;
  const stub = env.ACCOUNTS!.get(env.ACCOUNTS!.idFromName(key[1]));
  const known = await stub.fetch("https://account/knows", { method: "POST", headers: { "X-Account": key[1], "X-Secret": key[2] } });
  return known.ok ? key[1] : undefined;
}

/**
 * What the account [account] is now: "gone" when it holds nothing or isn't the one that had [born]
 * (it was deleted, and made again since), else its own "born"; null when that can't be asked now.
 */
export async function accountNow(ns: DurableObjectNamespace, account: string, born?: string): Promise<{ born: string } | "gone" | null> {
  const held = await ns.get(ns.idFromName(account)).fetch("https://account/holds", { method: "POST", headers: { "X-Account": account } });
  if (held.status === 404) return "gone";
  if (!held.ok) return null;
  const now = (await held.json()) as { born: string };
  // Addresses added before 2026-12-23 remember none.
  return born && born !== now.born ? "gone" : now;
}

/** Uses the link once: a sign-in gets a device key of the address's account, an added address joins its account. */
async function finish(request: Request, env: Env, claims: LinkClaims, cors: Record<string, string>): Promise<Response> {
  const masterKey = env.ACCOUNT_KEY!;
  const ns = env.ACCOUNTS!;
  const emailId = await emailIdOf(masterKey, claims.email);
  const directory = ns.get(ns.idFromName(`email:${emailId}`));
  const own = await accountIdOf(masterKey, "email", emailId);
  let born: string | undefined;
  if (claims.account) {
    // The account that asked to add the address was deleted since: the link no longer adds it anywhere.
    const now = await accountNow(ns, claims.account);
    if (now === "gone") return plain(410, "This link is used or too old", cors);
    if (!now) return plain(503, "Try again", cors);
    // The address's own account keeps its id when it is made again, and is still the address's own.
    if (claims.account !== own) born = now.born;
    // Only where that account is signed in: anyone can ask for a link to someone else's address, and
    // whoever opens it would from then on sign in to the asker's account. The link stays unused.
    if ((await signedInAccount(request, env)) !== claims.account) return plain(403, "Open this link where you're signed in", cors);
  }
  const body = { id: claims.id, expires: claims.expires, account: claims.account ?? own, add: Boolean(claims.account), born };
  const ask = (replace?: string) => directory.fetch("https://account/emailClaim", { method: "POST", headers: { "X-Account": emailId }, body: JSON.stringify({ ...body, replace }) });
  let claim = await ask();
  if (claim.status === 409) {
    // The address opens another account. When that account was deleted, it holds nothing, and the address moves.
    const { current, born: was } = (await claim.json()) as { current: string; born?: string };
    if ((await accountNow(ns, current, was)) !== "gone") return plain(409, "This address belongs to another account", cors);
    claim = await ask(current);
  }
  if (claim.status === 410) return plain(410, "This link is used or too old", cors);
  if (claim.status === 409) return plain(409, "This address belongs to another account", cors);
  if (!claim.ok) return plain(503, "Try again", cors);
  const opens = (await claim.json()) as { account: string; born?: string };
  let account = opens.account;
  // Nobody was signed in, so the link isn't used up: opening it again works.
  const release = async () => {
    await directory.fetch("https://account/emailClaim", { method: "POST", headers: { "X-Account": emailId }, body: JSON.stringify({ ...body, release: true }) }).catch(() => undefined);
    return plain(503, "Try again", cors);
  };
  const ownAccountIfDeleted = async (current: string): Promise<string | null> => {
    if ((await accountNow(ns, current, opens.born)) !== "gone") return current;
    const moved = await directory.fetch("https://account/emailClaim", { method: "POST", headers: { "X-Account": emailId }, body: JSON.stringify({ ...body, leave: current }) });
    return moved.ok ? ((await moved.json()) as { account: string }).account : null;
  };
  if (!claims.account && account !== body.account) {
    // The address was added to another account. When that one was deleted, the address has an account of its own again.
    const opened = await ownAccountIfDeleted(account).catch(() => null);
    if (!opened) return release();
    account = opened;
  }
  if (claims.account) return json({ email: claims.email }, cors);
  // An overloaded or restarting object throws instead of answering.
  const key = await addDeviceKey(env, account).catch(() => null);
  if (!key) return release();
  return json({ key, email: claims.email }, cors);
}

/**
 * The directory side, in the address's own Durable Object: which account the address opens (set the
 * first time) and which links were used. An added address may only join when it has no account yet,
 * or already that one, or when the feed loader found its account deleted (replace names that account).
 * With `release` a link that was just used can be used again: signing in with it failed. With `leave`
 * (the deleted account a sign-in opened) the address gets the account of its own instead. [born] tells
 * the account an address is added to from one made again later under the same id.
 */
export async function emailClaim(storage: { get<T>(key: string): Promise<T | undefined>; put<T>(key: string, value: T): Promise<void>; delete(key: string): Promise<unknown> }, body: string, now: number): Promise<Response> {
  const { id, expires, account, add, replace, release, leave, born } = JSON.parse(body) as {
    id: string;
    expires: number;
    account: string;
    add: boolean;
    replace?: string;
    release?: boolean;
    leave?: string;
    born?: string;
  };
  const used = (await storage.get<Record<string, number>>("used")) ?? {};
  if (release) {
    delete used[id];
    await storage.put("used", used);
    return new Response(null, { status: 204 });
  }
  if (leave !== undefined) {
    const current = await storage.get<string>("account");
    if (current && current !== leave) return json({ account: current });
    await storage.put("account", account);
    // It is only for an account the address was added to; the address's own needs none.
    await storage.delete("born");
    return json({ account });
  }
  if (used[id] || expires < now) return plain(410, "Used");
  let current = await storage.get<string>("account");
  if (add && current && current !== account) {
    if (replace !== current) return new Response(JSON.stringify({ current, born: await storage.get("born") }), { status: 409, headers: { "Content-Type": "application/json" } });
    current = undefined;
  }
  for (const [k, until] of Object.entries(used)) if (until < now) delete used[k];
  used[id] = expires;
  await storage.put("used", used);
  const result = current ?? account;
  if (!current) await storage.put("account", result);
  if (add && born) await storage.put("born", born);
  else if (result === account) await storage.delete("born");
  return json({ account: result, born: await storage.get("born") });
}

/**
 * Whether another email may go to this address now, in the address's own Durable Object: at most one
 * a minute and five an hour. Answers {"at"} and counts it, or 429. With `release` (an earlier
 * "at"), takes that one back: the email was never sent.
 */
export async function emailMail(storage: { get<T>(key: string): Promise<T | undefined>; put<T>(key: string, value: T): Promise<void> }, body: string, now: number): Promise<Response> {
  const { release } = JSON.parse(body || "{}") as { release?: unknown };
  const mailed = ((await storage.get<number[]>("mailed")) ?? []).filter((at) => at > now - MAIL_HOUR_MS && at <= now);
  if (typeof release === "number") {
    const index = mailed.lastIndexOf(release);
    if (index >= 0) mailed.splice(index, 1);
    await storage.put("mailed", mailed);
    return new Response(null, { status: 204 });
  }
  if (mailed.length >= MAILS_PER_HOUR || mailed.some((at) => at > now - MAIL_GAP_MS)) return plain(429, "Too many requests");
  mailed.push(now);
  await storage.put("mailed", mailed);
  return json({ at: now });
}

/** The address's directory name: the same every time, and meaningless without ACCOUNT_KEY. */
export async function emailIdOf(masterKey: string, email: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", await derive(masterKey, "reader-email-id", 32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email)))).slice(0, 32);
}

export async function makeToken(masterKey: string, claims: LinkClaims): Promise<string> {
  const payload = base64url(new TextEncoder().encode(JSON.stringify(claims)));
  return `${payload}.${base64url(new Uint8Array(await sign(masterKey, payload)))}`;
}

/** The claims of a token this server signed and that hasn't ended, else null. */
export async function readToken(masterKey: string, token: string, now: number): Promise<LinkClaims | null> {
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra !== undefined || token.length > 2048) return null;
  const key = await crypto.subtle.importKey("raw", await derive(masterKey, "reader-email-link", 32), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  let ok = false;
  try {
    ok = await crypto.subtle.verify("HMAC", key, fromBase64url(mac), new TextEncoder().encode(payload));
  } catch {
    return null;
  }
  if (!ok) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as LinkClaims;
    if (typeof claims.email !== "string" || typeof claims.expires !== "number" || typeof claims.id !== "string") return null;
    return claims.expires >= now ? claims : null;
  } catch {
    return null;
  }
}

async function sign(masterKey: string, payload: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", await derive(masterKey, "reader-email-link", 32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
}

function fromBase64url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Where sign-in links point: the web app (the Android app opens the same address as an App Link). */
function webAppOrigin(env: Env): string {
  return (env.WEB_APP_ORIGIN ?? allowedOrigins(env)[0] ?? "").replace(/\/$/, "");
}

/**
 * The sign-in email, in English only (#219): the one text that isn't in every language, since the
 * address alone doesn't say which language to write in.
 */
export function emailContent(link: string, kind: "signin" | "add"): { subject: string; text: string; html: string } {
  const subject = kind === "signin" ? "Sign in to Content" : "Add this address to Content";
  const action = kind === "signin" ? "sign in to Content" : "add this address to your Content account";
  const text = `Open this link to ${action}:\n${link}\n\nIt works once, for 30 minutes. Didn't ask for it? Ignore this email.\n`;
  const safe = link.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const html = `<p>Open this link to ${action}:</p><p><a href="${safe}">${kind === "signin" ? "Sign in" : "Add address"}</a></p><p>It works once, for 30 minutes. Didn't ask for it? Ignore this email.</p>`;
  return { subject, text, html };
}

async function sendEmail(env: Env, fetcher: Fetcher, to: string, link: string, kind: "signin" | "add"): Promise<boolean> {
  const { subject, text, html } = emailContent(link, kind);
  try {
    const answer = await fetcher(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM ?? "Content <hey@wim.to>", to: [to], subject, text, html }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return answer.ok;
  } catch {
    return false;
  }
}

function json(value: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { ...headers, "Content-Type": "application/json" } });
}
