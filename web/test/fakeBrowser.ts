/**
 * What the tabs of one browser share, in memory: the storage behind src/lib/storage.ts, and a
 * Content server with one or more accounts. For tests of the whole store (src/lib/app.ts).
 */

type Values = Map<string, unknown>;

export class FakeStorage {
  readonly stores: Record<string, Values> = { kv: new Map(), articles: new Map(), items: new Map(), syncRows: new Map() };
  /** Writes fail (storage is full) while set. */
  full = false;
  /** Reads fail while set. */
  unreadable = false;

  /**
   * The transaction asked for last: as in a browser, whoever comes after it waits until it is done, also
   * when the page that asked for it has closed meanwhile. Without that a page that let go of its lock
   * could still write under one that had read already.
   */
  private last: Promise<void> = Promise.resolve();

  /** Stands in for src/lib/storage.ts. */
  module() {
    const read = () => {
      if (this.unreadable) throw new Error("unreadable");
    };
    const write = () => {
      if (this.full) throw new Error("full");
    };
    return {
      ARTICLES: "articles",
      ITEMS: "items",
      SYNC_ROWS: "syncRows",
      db: async () => ({ transaction: () => this.transaction() }),
      load: async (key: string) => (await this.last, read(), structuredClone(this.stores.kv.get(key))),
      save: async (key: string, value: unknown) => (await this.last, write(), void this.stores.kv.set(key, structuredClone(value))),
      remove: async (key: string) => (await this.last, write(), void this.stores.kv.delete(key)),
      removeAll: async (prefix: string) => {
        await this.last;
        for (const key of [...this.stores.kv.keys()]) if (key.startsWith(prefix)) this.stores.kv.delete(key);
      },
    };
  }

  private transaction() {
    const tx = { error: null as Error | null, oncomplete: null as (() => void) | null, onerror: null as (() => void) | null, onabort: null as (() => void) | null, objectStore: (name: string) => store(name) };
    const pending: (() => void)[] = [];
    const before = this.last;
    let done = () => undefined as void;
    this.last = new Promise((resolve) => (done = resolve));
    const next = (run: () => void) => void before.then(() => setTimeout(run));
    let asked = 0;
    const answer = (read: () => unknown) => {
      const request = { result: undefined as unknown, error: null as Error | null, onsuccess: null as (() => void) | null, onerror: null as (() => void) | null };
      asked++;
      next(() => {
        asked--;
        if (this.unreadable) {
          request.error = new Error("unreadable");
          return request.onerror?.();
        }
        request.result = structuredClone(read());
        request.onsuccess?.();
      });
      return request;
    };
    const store = (name: string) => ({
      get: (key: string) => answer(() => this.stores[name].get(key)),
      getAll: () => answer(() => [...this.stores[name].values()]),
      put: (value: { key?: string }, key?: string) => pending.push(() => this.stores[name].set(key ?? value.key!, structuredClone(value))),
      delete: (key: string) => pending.push(() => this.stores[name].delete(key)),
      clear: () => pending.push(() => this.stores[name].clear()),
    });
    // Done once every answer has come, with what was written after it.
    const finish = () => {
      if (asked > 0) return void setTimeout(finish);
      if (this.full && pending.length > 0) {
        tx.error = new Error("full");
        done();
        return tx.onabort?.();
      }
      pending.forEach((run) => run());
      done();
      tx.oncomplete?.();
    };
    next(finish);
    return tx;
  }
}

interface Account {
  document: { version: number; data: unknown };
  itemsVersion: number;
  rows: Map<string, { key: string; version: number; data: unknown }>;
  inbox: unknown[];
  /** Who syncs with Instapaper now. */
  turn: { key: string; until: number } | null;
}

export class FakeServer {
  readonly accounts = new Map<string, Account>();
  readonly calls: string[] = [];
  /** Device keys the server no longer knows. */
  readonly refused = new Set<string>();
  /** The stored texts, by account and item. */
  readonly texts = new Map<string, string>();
  /** What an emailed link's token gives. */
  readonly links = new Map<string, { key: string; email: string }>();
  /** Runs before an answer; may throw (offline) or change something meanwhile. */
  before: (method: string, path: string) => void | Promise<void> = () => undefined;

  account(id: string): Account {
    if (!this.accounts.has(id)) this.accounts.set(id, { document: { version: 0, data: null }, itemsVersion: 0, rows: new Map(), inbox: [], turn: null });
    return this.accounts.get(id)!;
  }

  feeds(id: string): string[] {
    return ((this.account(id).document.data as { feeds?: { url: string }[] } | null)?.feeds ?? []).map((f) => f.url);
  }

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    this.calls.push(`${method} ${url.pathname}`);
    await this.before(method, url.pathname);
    const json = (status: number, body: unknown) => new Response(status === 204 || status === 304 ? null : JSON.stringify(body), { status });
    const body = typeof init.body === "string" ? JSON.parse(init.body) : null;
    if (url.pathname === "/account/email/finish") {
      const link = this.links.get(body.token);
      return link ? json(200, link) : json(410, null);
    }
    if (url.pathname === "/account/email/start") return json(204, null);
    if (!url.pathname.startsWith("/account")) return json(502, null);
    const key = (headers.get("Authorization") ?? "").replace("Bearer ", "");
    const account = this.accounts.get(key.split(".")[0]);
    if (!account || this.refused.has(key)) return json(401, null);
    if (url.pathname === "/account/texts") {
      const at = `${key.split(".")[0]} ${body?.key ?? url.searchParams.get("key")}`;
      if (method === "GET") return this.texts.has(at) ? json(200, { html: this.texts.get(at) }) : json(404, null);
      if (!this.texts.has(at) || (body.replace && body.html.length >= this.texts.get(at)!.length * 1.2 + 200)) {
        this.texts.set(at, body.html);
        return json(201, { html: body.html });
      }
      return json(200, { html: this.texts.get(at) });
    }
    switch (`${method} ${url.pathname}`) {
      case "GET /account/sync":
        return headers.get("If-None-Match") === `"${account.document.version}"` ? json(304, null) : json(200, account.document);
      case "PUT /account/sync":
        if (body.baseVersion !== account.document.version) return json(409, account.document);
        account.document = { version: account.document.version + 1, data: body.data };
        return json(200, { version: account.document.version });
      case "GET /account/items":
        return json(200, { version: account.itemsVersion, rows: [...account.rows.values()].filter((r) => r.version > Number(url.searchParams.get("since"))), more: false });
      case "POST /account/items": {
        const saved = [];
        const stale = (row: { key: string; baseVersion: number }) => (account.rows.get(row.key)?.version ?? 0) !== row.baseVersion;
        const conflicts = body.rows.filter(stale).map((row: { key: string }) => account.rows.get(row.key) ?? { key: row.key, version: 0, data: null });
        if (!(body.together && conflicts.length > 0)) {
          for (const row of body.rows.filter((r: { key: string; baseVersion: number }) => !stale(r))) {
            account.rows.set(row.key, { key: row.key, version: account.itemsVersion + 1, data: row.data });
            saved.push({ key: row.key, version: account.itemsVersion + 1 });
          }
        }
        if (saved.length > 0) account.itemsVersion++;
        return json(200, { version: account.itemsVersion, saved, conflicts });
      }
      case "POST /account/turn": {
        const taken = account.turn && account.turn.key !== key && account.turn.until > Date.now();
        if (!taken) account.turn = body?.release ? null : { key, until: Date.now() + 90_000 };
        return json(200, { granted: !taken, wait: taken ? account.turn!.until - Date.now() : 0, items: account.itemsVersion });
      }
      case "GET /account/inbox":
        return json(200, { messages: account.inbox });
      case "POST /account/inbox/done":
        account.inbox = [];
        return json(204, null);
      case "POST /account/signout":
      case "POST /account/signout-others":
        return json(204, null);
      default:
        return json(503, null);
    }
  };
}
