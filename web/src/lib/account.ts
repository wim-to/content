/**
 * The user's Reader account on the feed loader (worker/src/account.ts, docs/account.md): one
 * synced document per account, read and saved with a version so two devices never overwrite each
 * other, and a live connection that says when another device saved. Signing in with Instapaper
 * gives this browser its key (instapaper.ts).
 */

import { addressOf, addressesOf, tagHash, type NewsletterAddress } from "./newsletterAddresses";
import { PROXY_URL } from "./config";
import type { SharedBy } from "./items";
import { inboxOf, type InboxMessage, type SharedArticle } from "./sharing";
import type { ItemChange, ItemRow, ItemsPage, ItemsWritten, RowData } from "./syncRows";

export type SyncProblem = "offline" | "signedOut" | "server" | "unreadableFile" | "notSetUp" | "storage" | "tooSoon";

export class SyncError extends Error {
  readonly problem: SyncProblem;

  constructor(problem: SyncProblem) {
    super(problem);
    this.problem = problem;
  }
}

export type ReadAnswer = { kind: "unchanged"; version: number } | { kind: "document"; version: number; text: string | null };
export type WriteAnswer = { kind: "saved"; version: number } | { kind: "conflict"; version: number; text: string | null };

export interface Turn {
  granted: boolean;
  wait: number;
  items: number;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
/** A connection that hangs would otherwise hold every later sync back. Long enough for a big library on a slow line. */
const TIMEOUT_MS = 120_000;
const browserFetch: Fetch = (input, init) => fetch(input, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init });

export class AccountClient {
  private readonly key: string;
  private readonly doFetch: Fetch;
  private readonly base: string;

  constructor(key: string, doFetch: Fetch = browserFetch, base = PROXY_URL) {
    this.key = key;
    this.doFetch = doFetch;
    this.base = base;
  }

  /** The document and its version, or "unchanged" when knownVersion is still the latest. */
  async read(knownVersion: number | null): Promise<ReadAnswer> {
    const response = await this.call("/account/sync", { headers: knownVersion === null ? {} : { "If-None-Match": `"${knownVersion}"` } });
    if (response.status === 304) return { kind: "unchanged", version: knownVersion ?? 0 };
    return { kind: "document", ...(await documentOf(response)) };
  }

  /** Saves text (a sync document) unless another device saved after baseVersion. */
  async write(baseVersion: number, text: string): Promise<WriteAnswer> {
    const response = await this.call("/account/sync", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: `{"baseVersion":${baseVersion},"data":${text}}`,
    }, [409]);
    if (response.status === 409) return { kind: "conflict", ...(await documentOf(response)) };
    const body = (await response.json().catch(() => null)) as { version?: unknown } | null;
    if (typeof body?.version !== "number") throw new SyncError("server");
    return { kind: "saved", version: body.version };
  }

  /** The item rows changed after items version `since` (#106, syncRows.ts). */
  async readItems(since: number): Promise<ItemsPage> {
    const body = (await (await this.call(`/account/items?since=${since}`, {})).json().catch(() => null)) as { version?: unknown; rows?: unknown; more?: unknown } | null;
    if (!body || typeof body.version !== "number") throw new SyncError("server");
    return { version: body.version, rows: rowsOf(body.rows), more: body.more === true };
  }

  /** Saves item rows; those another device changed first come back as conflicts. */
  async writeItems(rows: ItemChange[], how: { together?: boolean; quiet?: boolean } = {}): Promise<ItemsWritten> {
    const response = await this.call("/account/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows, ...how }) });
    const body = (await response.json().catch(() => null)) as { version?: unknown; saved?: unknown; conflicts?: unknown; refused?: unknown } | null;
    if (!body || typeof body.version !== "number") throw new SyncError("server");
    const saved: Record<string, number> = {};
    for (const s of Array.isArray(body.saved) ? body.saved : []) {
      if (typeof s?.key === "string" && typeof s.version === "number") saved[s.key] = s.version;
    }
    const refused = Array.isArray(body.refused) ? body.refused.filter((key): key is string => typeof key === "string") : [];
    return { version: body.version, saved, conflicts: rowsOf(body.conflicts), refused };
  }

  /**
   * Asks for the turn to sync with Instapaper: one device at a time does. It lasts a minute and a
   * half, and longer when asked again; `release` gives it back. `wait` is how long another device
   * has it at most, `items` the items version.
   */
  async turn(release = false): Promise<Turn> {
    const response = await this.call("/account/turn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(release ? { release } : {}) });
    const body = (await response.json().catch(() => null)) as { granted?: unknown; wait?: unknown; items?: unknown } | null;
    if (typeof body?.granted !== "boolean" || typeof body.items !== "number") throw new SyncError("server");
    return { granted: body.granted, wait: typeof body.wait === "number" ? body.wait : 0, items: body.items };
  }

  /** The name on email's Gravatar profile (#234), which the feed loader looks up; "" when there is none. */
  async profileName(email: string): Promise<string> {
    const response = await this.call("/account/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }) });
    return profileNameOf(await response.json().catch(() => null));
  }

  /** The feed loader's VAPID public key for notifications (#235), or null when it has none. */
  async pushKey(): Promise<string | null> {
    const response = await this.call("/account/push/key", {}, [404]);
    if (response.status === 404) return null;
    const key = ((await response.json().catch(() => null)) as { publicKey?: unknown } | null)?.publicKey;
    return typeof key === "string" && key ? key : null;
  }

  /** Gives the feed loader this browser's push address (#235), or with null takes it back. */
  async setPush(endpoint: string | null): Promise<void> {
    if (endpoint === null) await this.call("/account/push", { method: "DELETE" });
    else await this.call("/account/push", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "web", endpoint }) });
  }

  /** Whether email has a Content account (#167), to say so before sharing with it. */
  async hasAccount(email: string): Promise<boolean> {
    const response = await this.call("/account/share/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }) });
    return ((await response.json().catch(() => null)) as { exists?: unknown } | null)?.exists === true;
  }

  /** Shares articles with the Content user at `to` (#167), as `from`; false when the address has no account. */
  async share(to: string, from: SharedBy, items: SharedArticle[]): Promise<boolean> {
    const body = { to: to.trim(), from: { email: from.email, name: from.name }, items };
    const response = await this.call("/account/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, [404]);
    return response.status !== 404;
  }

  /** This account's newsletter addresses (docs/newsletters.md). */
  async newsletters(): Promise<NewsletterAddress[]> {
    const body: unknown = await (await this.call("/account/newsletters", {})).json().catch(() => null);
    // An answer that was cut off isn't an empty list: that would remove every newsletter feed here.
    if (!Array.isArray((body as { addresses?: unknown } | null)?.addresses)) throw new SyncError("server");
    return addressesOf(body);
  }

  /** The newsletter address of tag `tagId` (null: No tag): made the first time, else the one it has. Only a hash of the id is sent. */
  async createNewsletter(tagId: string | null): Promise<NewsletterAddress> {
    const response = await this.call("/account/newsletters", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tagHash: await tagHash(tagId) }) });
    const made = addressOf(await response.json().catch(() => null));
    if (!made) throw new SyncError("server");
    return made;
  }

  /**
   * Get a new address (2026-11-15): newsletter address `code` (its tag's) gets a new email address; the
   * one it had still takes mail for 14 days. Same code, same feed, so nothing in the library changes.
   */
  async renewNewsletter(code: string): Promise<NewsletterAddress> {
    const response = await this.call("/account/newsletters/new", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    const renewed = addressOf(await response.json().catch(() => null));
    if (!renewed || renewed.code !== code) throw new SyncError("server");
    return renewed;
  }

  /** Removes newsletter address `code`: it stops taking mail and its emails are deleted. Gone already is fine. */
  async deleteNewsletter(code: string): Promise<void> {
    await this.call(`/account/newsletters?code=${encodeURIComponent(code)}`, { method: "DELETE" }, [404]);
  }

  /** What other Content users shared with this account and no device has taken in yet. */
  async inbox(): Promise<InboxMessage[]> {
    return inboxOf(await (await this.call("/account/inbox", {})).json().catch(() => null));
  }

  /** Takes messages out of the inbox once they are in the library. */
  async inboxDone(ids: string[]): Promise<void> {
    await this.call("/account/inbox/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
  }

  /** The text stored for item `key` (one per saved article, shared by every device), or null when none is. */
  async text(key: string): Promise<string | null> {
    const response = await this.call(`/account/texts?key=${encodeURIComponent(key)}`, {}, [404]);
    if (response.status === 404) return null;
    return htmlOf(await response.json().catch(() => null));
  }

  /** Stores `html` as item `key`'s text unless one is there already; gives back the one that is stored. */
  async storeText(key: string, html: string): Promise<string | null> {
    const response = await this.call("/account/texts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, html }) });
    return htmlOf(await response.json().catch(() => null));
  }

  /**
   * Stores a saved newsletter's whole email as item `key`'s text, also over one with less in it (an
   * extraction); the feed loader decides. Gives back the one that is stored.
   */
  async storeEmail(key: string, html: string): Promise<string | null> {
    const response = await this.call("/account/texts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, html, whole: true }) });
    return htmlOf(await response.json().catch(() => null));
  }

  /**
   * Replaces item `key`'s stored text with `html`, loaded with the user's own sign-ins (#467, #468),
   * when it has clearly more text than the stored one (the feed loader decides, as `isFuller` does);
   * true when it did, or when the item had none yet.
   */
  async replaceText(key: string, html: string): Promise<boolean> {
    const response = await this.call("/account/texts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, html, replace: true }) });
    return response.status === 201;
  }

  /** Forgets this browser's key on the server. */
  async signOut(): Promise<void> {
    await this.call("/account/signout", { method: "POST" });
  }

  /** Forgets every other device's key on the server. */
  async signOutOthers(): Promise<void> {
    await this.call("/account/signout-others", { method: "POST" });
  }

  /** Deletes everything the account keeps, on every device's behalf. */
  async deleteAll(): Promise<void> {
    await this.call("/account", { method: "DELETE" });
  }

  private async call(path: string, init: RequestInit, alsoOk: number[] = []): Promise<Response> {
    let response: Response;
    try {
      response = await this.doFetch(this.base + path, {
        ...init,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${this.key}` },
        cache: "no-store",
      });
    } catch {
      throw new SyncError("offline");
    }
    if (response.ok || response.status === 304 || alsoOk.includes(response.status)) return response;
    throw new SyncError(response.status === 401 ? "signedOut" : response.status === 503 ? "notSetUp" : response.status === 429 ? "tooSoon" : "server");
  }
}

function htmlOf(body: unknown): string | null {
  const html = (body as { html?: unknown } | null)?.html;
  return typeof html === "string" ? html : null;
}

export function rowsOf(value: unknown): ItemRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r) => {
    if (typeof r?.key !== "string" || typeof r.version !== "number") return [];
    const data = typeof r.data === "object" && r.data !== null && !Array.isArray(r.data) ? (r.data as RowData) : null;
    return [{ key: r.key, version: r.version, data }];
  });
}

async function documentOf(response: Response): Promise<{ version: number; text: string | null }> {
  const body = (await response.json().catch(() => null)) as { version?: unknown; data?: unknown } | null;
  if (!body || typeof body.version !== "number") throw new SyncError("server");
  return { version: body.version, text: body.data === null || body.data === undefined ? null : JSON.stringify(body.data) };
}

/** How long to wait before connecting again after the live connection dropped (doubling, capped). */
export function retryDelay(failures: number): number {
  return Math.min(60_000, 2_000 * 2 ** Math.max(0, failures - 1));
}

/** The live connection's address: the WebSocket can't send headers, so the key goes along. */
export function liveUrl(key: string, base = PROXY_URL): string {
  return `${base.replace(/^http/, "ws")}/account/live?key=${encodeURIComponent(key)}`;
}

/** What a live message says: the document's version and the items version (null from servers before #106). */
export interface LiveVersions {
  document: number;
  items: number | null;
  /** Something was shared with this account: it waits in its inbox, which the versions don't show. */
  inbox?: boolean;
}

/** The versions in a live message, or null. */
export function versionOf(message: unknown): LiveVersions | null {
  if (typeof message !== "string") return null;
  try {
    const value = JSON.parse(message) as { version?: unknown; items?: unknown; inbox?: unknown };
    return typeof value.version === "number" ? { document: value.version, items: typeof value.items === "number" ? value.items : null, ...(value.inbox === true ? { inbox: true } : {}) } : null;
  } catch {
    return null;
  }
}

const PING_MS = 45_000;

/**
 * The live connection while the page is visible: calls onVersion with the versions after every save
 * by another device (and the current ones right after connecting). Reconnects by itself until stopped.
 */
export class LiveUpdates {
  private socket: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private failures = 0;
  private running = false;
  private readonly key: string;
  private readonly onVersion: (versions: LiveVersions) => void;

  constructor(key: string, onVersion: (versions: LiveVersions) => void) {
    this.key = key;
    this.onVersion = onVersion;
  }

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  stop() {
    this.running = false;
    if (this.retry) clearTimeout(this.retry);
    if (this.ping) clearInterval(this.ping);
    this.retry = null;
    this.ping = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close(1000);
  }

  private connect() {
    let socket: WebSocket;
    try {
      socket = new WebSocket(liveUrl(this.key));
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = socket;
    // Whether anything came in since the last ping.
    let heard = true;
    socket.onopen = () => {
      this.failures = 0;
      heard = true;
      this.ping = setInterval(() => {
        // Not even the server's "pong" since the last ping: the connection is gone (another network, a
        // router that forgot it), which the browser itself can take many minutes to say.
        if (!heard) return lost();
        heard = false;
        if (socket.readyState === WebSocket.OPEN) socket.send("ping");
      }, PING_MS);
    };
    socket.onmessage = (event) => {
      heard = true;
      const version = versionOf(event.data);
      if (version !== null) this.onVersion(version);
    };
    const lost = (code?: number) => {
      // Said once per connection: a dead one closes later, when the next is already there.
      if (this.socket !== socket) return;
      if (this.ping) clearInterval(this.ping);
      this.ping = null;
      this.socket = null;
      socket.close();
      // 4401: the account was deleted; the next sync says so.
      if (code !== 4401) this.scheduleRetry();
    };
    socket.onclose = (event) => lost(event.code);
  }

  private scheduleRetry() {
    if (!this.running) return;
    this.failures++;
    this.retry = setTimeout(() => {
      this.retry = null;
      if (this.running) this.connect();
    }, retryDelay(this.failures));
  }
}

/** Signed in to a Content account (#166): this browser's device key, and the email address when there is one. */
export interface AccountSession {
  key: string;
  email: string | null;
}

/** Where an emailed sign-in link opens the web app. */
export const SIGNIN_PATH = "/signin";

/** What an emailed link gave (#166): a device key for a sign-in (null when it added the address), and the address. */
export interface EmailLinkResult {
  key: string | null;
  email: string;
}

/** Why an emailed link couldn't be used. */
export type EmailLinkProblem = "expired" | "taken" | "otherAccount" | "failed";

/**
 * Whether signing in with key `after` leaves the account of key `before` for another one (an emailed
 * link for another address while signed in). A device key is "<account id>.<secret>".
 */
export function switchesAccount(before: string | null | undefined, after: string | null | undefined): boolean {
  return Boolean(before && after && before.split(".")[0] !== after.split(".")[0]);
}

/** The account this browser last signed in to (kept in this browser only): what the browser holds belongs to that one. */
export interface LastAccount {
  id: string;
  email: string | null;
}

export function lastAccountOf(session: AccountSession): LastAccount {
  return { id: session.key.split(".")[0], email: session.email };
}

/**
 * Whether what this browser holds belongs to another account than `after`, the one signing in, so it
 * must not be combined with it: `last`, the account this browser last signed in to, is another one
 * (another id and another email address, so someone who deleted their account data and signs in
 * again keeps what is here; Android's AccountSwitch says the same). `before` is the key signed in
 * now, for a browser that didn't remember yet. A browser that
 * never had an account (`last` empty) holds nobody else's library: that one is combined.
 */
export function belongsToAnother(before: string | null | undefined, last: LastAccount | null | undefined, after: AccountSession): boolean {
  if (!last?.id) return switchesAccount(before, after.key);
  if (last.id === after.key.split(".")[0]) return false;
  const email = (e: string | null) => e?.trim().toLowerCase() || null;
  return !(email(last.email) && email(last.email) === email(after.email));
}

/** The token of an emailed link's address part ("#token=..."), or null. */
export function emailLinkToken(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return params.get("token") || null;
}

/**
 * Emails a sign-in link to email (#166, worker/src/email.ts); with a device key, a link that adds
 * the address to that account. Throws a SyncError when it couldn't be sent.
 */
export async function sendEmailLink(email: string, key: string | null, doFetch: Fetch = browserFetch, base = PROXY_URL): Promise<void> {
  let response: Response;
  try {
    response = await doFetch(base + (key ? "/account/email/add" : "/account/email/start"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ email: email.trim() }),
    });
  } catch {
    throw new SyncError("offline");
  }
  if (!response.ok) throw new SyncError(response.status === 401 ? "signedOut" : response.status === 503 ? "notSetUp" : response.status === 429 ? "tooSoon" : "server");
}

/** Newer than any account's rows, and still a number the server takes (sinceOf in worker/src/account.ts): only the key matters. */
const NO_ROWS_SINCE = 999_999_999_999_999;

/** Whether the server no longer knows key: signed out, or its account was deleted. Null when it couldn't be asked, or gave no real answer (busy). */
export async function keyRefused(key: string, doFetch: Fetch = browserFetch, base = PROXY_URL): Promise<boolean | null> {
  return new AccountClient(key, doFetch, base).readItems(NO_ROWS_SINCE).then(
    () => false,
    (e) => (e instanceof SyncError && e.problem === "signedOut" ? true : null),
  );
}

/**
 * Uses an emailed link's token: a sign-in or an added address, or why it didn't work. `key` is the
 * account signed in here: an address is only added to that one, so nobody's address ends up in
 * someone else's account by opening a link.
 */
export async function finishEmailLink(token: string, key: string | null, doFetch: Fetch = browserFetch, base = PROXY_URL): Promise<EmailLinkResult | EmailLinkProblem> {
  try {
    const response = await doFetch(base + "/account/email/finish", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ token }),
    });
    if (response.status === 403) return "otherAccount";
    if (response.status === 410) return "expired";
    if (response.status === 409) return "taken";
    if (!response.ok) return "failed";
    const body = (await response.json().catch(() => null)) as { key?: unknown; email?: unknown } | null;
    if (typeof body?.email !== "string" || !body.email) return "failed";
    return { key: typeof body.key === "string" && body.key ? body.key : null, email: body.email };
  } catch {
    return "failed";
  }
}

/** The name in the feed loader's answer to /account/profile (#234): {"name"}, or "" when there is none. */
export function profileNameOf(body: unknown): string {
  const name = (body as { name?: unknown } | null)?.name;
  return typeof name === "string" ? name.trim() : "";
}

/** The account's picture (#166): Gravatar's for the address (SHA-256 of it, trimmed and in lower case); 404 when it has none. */
export async function gravatarUrl(email: string, size = 96): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.trim().toLowerCase()));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `https://gravatar.com/avatar/${hash}?s=${size}&d=404`;
}


/** Runs `ask` again after a while when the feed loader says that these are too many questions in a minute. */
export async function whenAllowed<T>(ask: () => Promise<T>, tries = 6, wait = 15_000): Promise<T> {
  for (let left = tries; ; left--) {
    try {
      return await ask();
    } catch (e) {
      if (left <= 1 || !(e instanceof SyncError) || e.problem !== "tooSoon") throw e;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
