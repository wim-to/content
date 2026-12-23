import { describe, expect, it } from "vitest";
import { MAX_ACCOUNT_BYTES, MAX_ACCOUNT_BYTES_WITH_TEXTS, TooLarge, Account, AccountData, TURN_MS, MAX_DEVICES, MAX_KEY_LENGTH, MAX_ROW_BYTES, MAX_ROWS, MAX_TEXT_BYTES, accountIdOf, addDeviceKey, documentText, isFuller, itemChanges, knownVersionOf, sinceOf, type ItemsPage, type ItemsWritten, type Storage } from "../src/account";
import { handle, type Env } from "../src/index";
import { TOKEN_URL } from "../src/instapaper";

const APP = "https://app.example";
const MASTER = "a-test-master-key-of-at-least-32-characters";

class MemoryStorage implements Storage {
  readonly map = new Map<string, unknown>();
  async get<T>(key: string) {
    return this.map.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T) {
    this.map.set(key, structuredClone(value));
  }
  async delete(key: string) {
    return this.map.delete(key);
  }
  async list<T>({ prefix, start, limit }: { prefix: string; start?: string; limit?: number }) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix) && (start === undefined || k >= start)).sort();
    return new Map(keys.slice(0, limit ?? keys.length).map((k) => [k, this.map.get(k) as T]));
  }
  async deleteAll() {
    this.map.clear();
  }
}

/** Durable Objects in memory: one Account per name, as Cloudflare would keep them. */
function accounts() {
  const objects = new Map<string, { account: Account; storage: MemoryStorage }>();
  const namespace = {
    idFromName: (name: string) => name,
    get: (id: string) => {
      if (!objects.has(id)) {
        const storage = new MemoryStorage();
        const state = { storage, getWebSockets: () => [], getTags: () => [] } as unknown as DurableObjectState;
        objects.set(id, { account: new Account(state, env), storage });
      }
      const { account } = objects.get(id)!;
      return { fetch: (input: string, init?: RequestInit) => account.fetch(new Request(input, init)) };
    },
  } as unknown as DurableObjectNamespace;
  const env: Env = {
    ALLOWED_ORIGINS: APP,
    INSTAPAPER_CLIENT_ID: "client-id",
    INSTAPAPER_CLIENT_SECRET: "client-secret",
    INSTAPAPER_REDIRECT_URI: APP + "/instapaper/callback",
    ACCOUNTS: namespace,
    ACCOUNT_KEY: MASTER,
  };
  return { env, objects };
}

const doc = (read: Record<string, number> = {}) => ({ format: "rss-reader-sync", version: 2, folders: [], feeds: [], read, settings: {} });

/** A new device key for account `userId`, as a sign-in (email.ts) gives one. */
async function signIn(env: Env, userId = 42): Promise<string> {
  return (await addDeviceKey(env, await accountIdOf(MASTER, "email", userId)))!;
}

function call(env: Env, method: string, path: string, key: string | null, body?: unknown, headers: Record<string, string> = {}) {
  return handle(
    new Request("https://worker.example" + path, {
      method,
      headers: { Origin: APP, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    async () => new Response("unused", { status: 500 }),
  );
}

describe("signing in", () => {
  it("gives every sign-in a new device key to the same account", async () => {
    const { env } = accounts();
    const first = await signIn(env);
    const second = await signIn(env);
    expect(first).toMatch(/^[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
    expect(first.split(".")[0]).toBe(second.split(".")[0]);
    expect((await signIn(env, 43)).split(".")[0]).not.toBe(first.split(".")[0]);
  });

  it("signing in with Instapaper opens no Content account (#215)", async () => {
    const { env } = accounts();
    const response = await handle(
      new Request("https://worker.example/instapaper/token", { method: "POST", body: JSON.stringify({ code: "abc" }) }),
      env,
      async (input) => {
        expect(input).toBe(TOKEN_URL);
        return new Response(JSON.stringify({ access_token: "tok", user: { id: 42 } }));
      },
    );
    expect(await response.json()).toEqual({ access_token: "tok", user: { id: 42, username: "" } });
  });

  it("derives account ids that depend on the secret", async () => {
    const a = await accountIdOf(MASTER, "instapaper", 42);
    expect(a).toBe(await accountIdOf(MASTER, "instapaper", 42));
    expect(a).not.toBe(await accountIdOf(MASTER + "x", "instapaper", 42));
    await expect(accountIdOf("short", "instapaper", 42)).rejects.toThrow();
  });
});

describe("/account/sync", () => {
  it("starts empty, saves, and reads back", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    let response = await call(env, "GET", "/account/sync", key);
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(await response.json()).toEqual({ version: 0, data: null });

    response = await call(env, "PUT", "/account/sync", key, { baseVersion: 0, data: doc({ "f a": 1 }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ version: 1 });

    response = await call(env, "GET", "/account/sync", await signIn(env));
    expect(await response.json()).toEqual({ version: 1, data: doc({ "f a": 1 }) });
  });

  it("answers 304 when the device already has the version", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    await call(env, "PUT", "/account/sync", key, { baseVersion: 0, data: doc() });
    const response = await call(env, "GET", "/account/sync", key, undefined, { "If-None-Match": '"1"' });
    expect(response.status).toBe(304);
    expect(response.headers.get("ETag")).toBe('"1"');
  });

  it("refuses a save based on an old version and returns the current document", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    const laptop = await signIn(env);
    await call(env, "PUT", "/account/sync", phone, { baseVersion: 0, data: doc({ "f a": 1 }) });
    const response = await call(env, "PUT", "/account/sync", laptop, { baseVersion: 0, data: doc({ "f b": 2 }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ version: 1, data: doc({ "f a": 1 }) });
  });

  it("refuses what isn't a sync document", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    expect((await call(env, "PUT", "/account/sync", key, { baseVersion: 0, data: { hello: 1 } })).status).toBe(400);
    expect((await call(env, "PUT", "/account/sync", key, { data: doc() })).status).toBe(400);
  });

  it("refuses unknown keys, other websites, and other methods", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const [account] = key.split(".");
    expect((await call(env, "GET", "/account/sync", null)).status).toBe(401);
    expect((await call(env, "GET", "/account/sync", `${account}.${"A".repeat(43)}`)).status).toBe(401);
    expect((await call(env, "GET", "/account/sync", key, undefined, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await call(env, "POST", "/account/sync", key)).status).toBe(405);
    expect((await call(env, "GET", "/account/device", key)).status).toBe(404);
  });

  it("works for the Android app, which sends no Origin", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const response = await handle(
      new Request("https://worker.example/account/sync", { headers: { Authorization: `Bearer ${key}` } }),
      env,
      async () => new Response(null, { status: 500 }),
    );
    expect(response.status).toBe(200);
  });

  it("stores the document encrypted", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    await call(env, "PUT", "/account/sync", key, { baseVersion: 0, data: doc({ "https://secret.example/feed x": 1 }) });
    const stored = [...objects.values()][0].storage.map.get("document") as { data: Uint8Array };
    expect(new TextDecoder().decode(stored.data)).not.toContain("secret.example");
  });

  it("answers 503 when accounts aren't set up", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    expect((await call({ ...env, ACCOUNTS: undefined }, "GET", "/account/sync", key)).status).toBe(503);
  });
});

describe("/account/texts", () => {
  it("keeps the first device's text of an article, and gives every device that one", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    const laptop = await signIn(env);
    const key = "example.com/story";
    expect((await call(env, "GET", `/account/texts?key=${encodeURIComponent(key)}`, phone)).status).toBe(404);
    let response = await call(env, "POST", "/account/texts", phone, { key, html: "<p>From the phone</p>" });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ html: "<p>From the phone</p>" });
    // The laptop extracted the page too, a little differently: the stored one wins and comes back.
    response = await call(env, "POST", "/account/texts", laptop, { key, html: "<p>From the laptop</p>" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ html: "<p>From the phone</p>" });
    response = await call(env, "GET", `/account/texts?key=${encodeURIComponent(key)}`, laptop);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(APP);
    expect(await response.json()).toEqual({ html: "<p>From the phone</p>" });
  });

  it("lets a device with a site's sign-in replace a preview with the whole article, never with less", async () => {
    const { env } = accounts();
    const web = await signIn(env);
    const phone = await signIn(env);
    const key = "example.com/paywalled";
    const preview = "<p>The first lines, then a paywall.</p>";
    const whole = `<p>${"The whole article, loaded with the sign-in. ".repeat(20)}</p>`;
    await call(env, "POST", "/account/texts", web, { key, html: preview });
    // Without replace, the first text still wins.
    let response = await call(env, "POST", "/account/texts", phone, { key, html: whole });
    expect(await response.json()).toEqual({ html: preview });
    response = await call(env, "POST", "/account/texts", phone, { key, html: whole, replace: true });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ html: whole });
    // A preview again (a sign-in that ran out) doesn't replace the whole article.
    response = await call(env, "POST", "/account/texts", web, { key, html: preview, replace: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ html: whole });
    expect(await (await call(env, "GET", `/account/texts?key=${encodeURIComponent(key)}`, web)).json()).toEqual({ html: whole });
  });

  it("lets a saved newsletter's whole email replace an extraction that dropped a little, never the other way", async () => {
    const { env } = accounts();
    const web = await signIn(env);
    const key = "in.example/newsletters/a/e/b";
    const part = `<p>${"The newsletter itself. ".repeat(60)}</p>`;
    const whole = `${part}<p>Your code: SAVE10</p>`;
    await call(env, "POST", "/account/texts", web, { key, html: part });
    let response = await call(env, "POST", "/account/texts", web, { key, html: whole, whole: true });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ html: whole });
    response = await call(env, "POST", "/account/texts", web, { key, html: part, whole: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ html: whole });
  });

  it("measures a text of only unfinished tags in one go", () => {
    const start = Date.now();
    expect(isFuller("<".repeat(400_000), "short")).toBe(true);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it("counts a text as fuller only with clearly more text in it", () => {
    const words = (n: number) => `<p>${"word ".repeat(n)}</p>`;
    expect(isFuller(words(10), null)).toBe(true);
    expect(isFuller(words(400), words(50))).toBe(true);
    // A little more (another extraction of the same page) is not fuller.
    expect(isFuller(words(110), words(100))).toBe(false);
    // Markup doesn't count, only text.
    expect(isFuller(`<div class="${"x".repeat(5000)}">short</div>`, words(10))).toBe(false);
  });

  it("keeps texts per account, and refuses what isn't a text", async () => {
    const { env } = accounts();
    const mine = await signIn(env, 42);
    const other = await signIn(env, 43);
    await call(env, "POST", "/account/texts", mine, { key: "a/1", html: "<p>Mine</p>" });
    expect((await call(env, "GET", "/account/texts?key=a%2F1", other)).status).toBe(404);
    expect((await call(env, "GET", "/account/texts", mine)).status).toBe(400);
    expect((await call(env, "POST", "/account/texts", mine, { key: "a/2" })).status).toBe(400);
    expect((await call(env, "POST", "/account/texts", mine, { key: "a/3", html: "x".repeat(MAX_TEXT_BYTES + 1) })).status).toBe(413);
    expect((await call(env, "GET", "/account/texts?key=a%2F1", null)).status).toBe(401);
  });

  it("goes with the rest of the account's data", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    await call(env, "POST", "/account/texts", phone, { key: "a/1", html: "<p>Text</p>" });
    await call(env, "DELETE", "/account", phone);
    const again = await signIn(env);
    expect((await call(env, "GET", "/account/texts?key=a%2F1", again)).status).toBe(404);
  });
});

describe("signing out and deleting", () => {
  it("forgets only this device on sign-out", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    const laptop = await signIn(env);
    expect((await call(env, "POST", "/account/signout", phone)).status).toBe(204);
    expect((await call(env, "GET", "/account/sync", phone)).status).toBe(401);
    expect((await call(env, "GET", "/account/sync", laptop)).status).toBe(200);
  });

  it("deletes the document and every device", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    const laptop = await signIn(env);
    await call(env, "PUT", "/account/sync", phone, { baseVersion: 0, data: doc() });
    expect((await call(env, "DELETE", "/account", phone)).status).toBe(204);
    expect((await call(env, "GET", "/account/sync", laptop)).status).toBe(401);
    const again = await signIn(env);
    expect(await (await call(env, "GET", "/account/sync", again)).json()).toEqual({ version: 0, data: null });
  });
});

describe("AccountData", () => {
  it("lets only one of two simultaneous saves win", async () => {
    const data = new AccountData(new MemoryStorage(), MASTER, "0".repeat(32));
    const results = await Promise.all([data.write(0, JSON.stringify(doc({ a: 1 }))), data.write(0, JSON.stringify(doc({ b: 1 })))]);
    expect(results.map((r) => r.kind).sort()).toEqual(["conflict", "saved"]);
  });

  it("can't open a document under another account id", async () => {
    const storage = new MemoryStorage();
    await new AccountData(storage, MASTER, "0".repeat(32)).write(0, JSON.stringify(doc()));
    await expect(new AccountData(storage, MASTER, "1".repeat(32)).read(null)).rejects.toThrow();
  });

  it("keeps at most MAX_DEVICES devices, forgetting the one unused the longest", async () => {
    let now = 0;
    const data = new AccountData(new MemoryStorage(), MASTER, "0".repeat(32), () => now);
    const first = await data.addDevice();
    for (let i = 0; i < MAX_DEVICES; i++) {
      now += 1;
      await data.addDevice();
    }
    expect(await data.knows(first)).toBe(false);
  });

  it("a device that drops off the list takes its push address along", async () => {
    let now = 0;
    const data = new AccountData(new MemoryStorage(), MASTER, "0".repeat(32), () => now);
    const first = await data.addDevice();
    await data.setPushTarget(first, { kind: "web", endpoint: "https://push.example/first" });
    expect(await data.pushTargets()).toHaveLength(1);
    for (let i = 0; i < MAX_DEVICES; i++) {
      now += 1;
      await data.addDevice();
    }
    expect(await data.pushTargets()).toEqual([]);
  });
});

describe("helpers", () => {
  it("reads the version from If-None-Match", () => {
    expect(knownVersionOf('"3"')).toBe(3);
    expect(knownVersionOf('W/"12"')).toBe(12);
    expect(knownVersionOf("7")).toBe(7);
    expect(knownVersionOf("*")).toBeNull();
    expect(knownVersionOf(null)).toBeNull();
  });

  it("accepts only sync documents", () => {
    expect(documentText(JSON.stringify({ baseVersion: 2, data: doc() }))).toEqual({ baseVersion: 2, text: JSON.stringify(doc()) });
    expect(documentText("nope")).toBeNull();
    expect(documentText(JSON.stringify({ baseVersion: -1, data: doc() }))).toBeNull();
    expect(documentText(JSON.stringify({ baseVersion: 1.5, data: doc() }))).toBeNull();
  });
});

describe("/account/items (#106)", () => {
  const row = (key: string, baseVersion: number, data: unknown) => ({ key, baseVersion, data });
  const items = async (env: Env, key: string, since = 0) => (await (await call(env, "GET", `/account/items?since=${since}`, key)).json()) as ItemsPage;
  const write = async (env: Env, key: string, rows: unknown[]) => {
    const response = await call(env, "POST", "/account/items", key, { rows });
    expect(response.status).toBe(200);
    return (await response.json()) as ItemsWritten;
  };

  it("starts empty, saves rows and sends the changes since a version", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    const laptop = await signIn(env);
    expect(await items(env, phone)).toEqual({ version: 0, rows: [], more: false });

    expect(await write(env, phone, [row("item:a", 0, { title: "A" }), row("read:f 1", 0, { time: 5 })])).toEqual({
      version: 1,
      saved: [
        { key: "item:a", version: 1 },
        { key: "read:f 1", version: 1 },
      ],
      conflicts: [],
      refused: [],
    });
    expect(await write(env, phone, [row("item:a", 1, { title: "A2" })])).toMatchObject({ version: 2 });

    const all = await items(env, laptop);
    expect(all.version).toBe(2);
    expect(all.rows).toEqual([
      { key: "read:f 1", version: 1, data: { time: 5 } },
      { key: "item:a", version: 2, data: { title: "A2" } },
    ]);
    expect((await items(env, laptop, 1)).rows).toEqual([{ key: "item:a", version: 2, data: { title: "A2" } }]);
    expect(await items(env, laptop, 2)).toEqual({ version: 2, rows: [], more: false });
  });

  it("returns a row changed by another device as a conflict, and saves the others", async () => {
    const { env } = accounts();
    const phone = await signIn(env);
    const laptop = await signIn(env);
    await write(env, phone, [row("item:a", 0, { title: "phone" })]);
    const answer = await write(env, laptop, [row("item:a", 0, { title: "laptop" }), row("item:b", 0, { title: "B" })]);
    expect(answer.saved).toEqual([{ key: "item:b", version: 2 }]);
    expect(answer.conflicts).toEqual([{ key: "item:a", version: 1, data: { title: "phone" } }]);
    // Merged and sent again with the version it now knows.
    expect((await write(env, laptop, [row("item:a", 1, { title: "both" })])).saved).toEqual([{ key: "item:a", version: 3 }]);
  });

  it("keeps deleted rows as null, so other devices learn of the removal", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    await write(env, key, [row("item:a", 0, { title: "A" })]);
    await write(env, key, [row("item:a", 1, null)]);
    expect((await items(env, key)).rows).toEqual([{ key: "item:a", version: 2, data: null }]);
    // Made again: the device that doesn't know the removal gets a conflict with it.
    const answer = await write(env, key, [row("item:a", 0, { title: "again" })]);
    expect(answer.conflicts).toEqual([{ key: "item:a", version: 2, data: null }]);
  });

  it("pages between saves", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => row(`read:${from + i}`, 0, { time: i }));
    await write(env, key, many(0, MAX_ROWS));
    await write(env, key, many(MAX_ROWS, 10));
    const first = await items(env, key);
    expect(first).toMatchObject({ version: 1, more: true });
    expect(first.rows).toHaveLength(MAX_ROWS);
    const second = await items(env, key, first.version);
    expect(second).toMatchObject({ version: 2, more: false });
    expect(second.rows).toHaveLength(10);
  });

  it("stores rows encrypted, under ids that don't show the key", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    await write(env, key, [row("item:secret.example/story", 0, { url: "https://secret.example/story" })]);
    const stored = [...objects.values()][0].storage.map;
    for (const [name, value] of stored) {
      expect(name).not.toContain("secret");
      const bytes = (value as { data?: Uint8Array })?.data;
      if (bytes) expect(new TextDecoder().decode(bytes)).not.toContain("secret.example");
    }
  });

  it("leaves out a row that is too large and saves the rest", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const longKey = "item:" + "k".repeat(MAX_KEY_LENGTH);
    const answer = await call(env, "POST", "/account/items", key, { rows: [row("item:a", 0, { title: "A" }), row("item:big", 0, { note: "x".repeat(MAX_ROW_BYTES) }), row(longKey, 0, { title: "B" })] });
    expect(answer.status).toBe(200);
    const written = (await answer.json()) as ItemsWritten & { refused: string[] };
    expect(written.saved.map((s) => s.key)).toEqual(["item:a"]);
    expect(written.refused).toEqual(["item:big", longKey]);
    const page = (await (await call(env, "GET", "/account/items?since=0", key)).json()) as ItemsPage;
    expect(page.rows.map((r) => r.key)).toEqual(["item:a"]);
    // Only rows that are too large: nothing is saved, and it still isn't an error.
    const none = await call(env, "POST", "/account/items", key, { rows: [row("item:big", 0, { note: "x".repeat(MAX_ROW_BYTES) })] });
    expect(none.status).toBe(200);
    expect(((await none.json()) as { refused: string[] }).refused).toEqual(["item:big"]);
  });

  it("refuses what isn't a list of rows", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    expect((await call(env, "POST", "/account/items", key, { rows: [row("a", -1, null)] })).status).toBe(400);
    expect((await call(env, "GET", "/account/items?since=x", key)).status).toBe(400);
    expect((await call(env, "PUT", "/account/items", key, { rows: [] })).status).toBe(405);
    expect(itemChanges(JSON.stringify({ rows: [row("a", 0, null), row("a", 0, null)] }))).toBeNull();
    expect(itemChanges(JSON.stringify({ rows: [row("a", 0, [1])] }))).toBeNull();
    expect(itemChanges(JSON.stringify({ rows: Array.from({ length: MAX_ROWS + 1 }, (_, i) => row(`k${i}`, 0, null)) }))).toBeNull();
    expect(itemChanges(JSON.stringify({ rows: [row("a", 0, { x: 1 })] }))).toEqual({ changes: [{ key: "a", baseVersion: 0, data: { x: 1 } }], refused: [], together: false, quiet: false });
    expect(sinceOf("https://x/account/items")).toBe(0);
    expect(sinceOf("https://x/account/items?since=12")).toBe(12);
  });

  it("deletes the rows with the account", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    await write(env, key, [row("item:a", 0, { title: "A" })]);
    await call(env, "DELETE", "/account", key);
    const again = await signIn(env);
    expect(await items(env, again)).toEqual({ version: 0, rows: [], more: false });
  });
});

describe("devices that aren't signed in any more (2026-12-21)", () => {
  const row = { key: "i:1", baseVersion: 0, data: { a: 1 } };

  it("signs out every other device and keeps this one", async () => {
    const { env } = accounts();
    const mine = await signIn(env);
    const other = await signIn(env);
    const someone = await signIn(env, 7);
    expect((await call(env, "POST", "/account/signout-others", mine)).status).toBe(204);
    expect((await call(env, "GET", "/account/sync", mine)).status).toBe(200);
    expect((await call(env, "GET", "/account/sync", other)).status).toBe(401);
    expect((await call(env, "GET", "/account/sync", someone)).status).toBe(200);
    expect((await call(env, "POST", "/account/signout-others", other)).status).toBe(401);
    expect((await call(env, "GET", "/account/signout-others", mine)).status).toBe(405);
  });

  it("closes the live connection of a device that was signed out, not the others'", async () => {
    const { env, objects } = accounts();
    const mine = await signIn(env);
    const other = await signIn(env);
    const { account } = objects.get(mine.slice(0, 32))!;
    const hash = async (key: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key.split(".")[1])))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const sockets = [mine, other].map((key) => ({ key, closed: 0, sent: [] as string[], close(code: number) { this.closed = code; }, send(text: string) { this.sent.push(text); } }));
    const tags = new Map(await Promise.all(sockets.map(async (s) => [s, [await hash(s.key)]] as const)));
    Object.assign((account as unknown as { state: object }).state, { getWebSockets: () => sockets, getTags: (s: (typeof sockets)[number]) => tags.get(s)! });
    await call(env, "POST", "/account/signout", other);
    expect(sockets.map((s) => s.closed)).toEqual([0, 4401]);
  });

  it("stores no more for an account that holds too much, and still deletes", async () => {
    const storage = Object.assign(new MemoryStorage(), { sql: { databaseSize: 0 } });
    const data = new AccountData(storage, MASTER, "a".repeat(32));
    expect((await data.writeItems([row])).saved).toHaveLength(1);
    await data.writeText("k", "<p>Hi</p>");
    storage.sql.databaseSize = MAX_ACCOUNT_BYTES_WITH_TEXTS + 1;
    await expect(data.writeText("other", "<p>Hi</p>")).rejects.toThrow(TooLarge);
    expect((await data.writeText("k", "<p>Hi</p>")).html).toBe("<p>Hi</p>");
    expect((await data.writeItems([{ ...row, key: "two" }])).saved).toHaveLength(1);
    storage.sql.databaseSize = MAX_ACCOUNT_BYTES + 1;
    await expect(data.writeItems([{ ...row, key: "three" }])).rejects.toThrow(TooLarge);
    expect((await data.writeItems([{ key: "two", baseVersion: 2, data: null }])).saved).toHaveLength(1);
  });

  it("a full account deletes what comes with something new, and gives the texts' room back", async () => {
    const storage = Object.assign(new MemoryStorage(), { sql: { databaseSize: 0 } });
    const data = new AccountData(storage, MASTER, "a".repeat(32));
    await data.writeItems([{ ...row, key: "item:one" }, { ...row, key: "item:two" }]);
    await data.writeText("one", "<p>Hi</p>");
    await data.writeText("two", "<p>Hi</p>");
    await data.writeItems([{ key: "item:one", baseVersion: 1, data: null }]);
    expect(await data.readText("one")).toBe("<p>Hi</p>");
    storage.sql.databaseSize = MAX_ACCOUNT_BYTES + 1;
    const mixed = [{ key: "item:two", baseVersion: 1, data: null }, { ...row, key: "item:three" }];
    await expect(data.writeItems(mixed, undefined, true)).rejects.toThrow(TooLarge);
    expect(await data.readText("two")).toBe("<p>Hi</p>");
    await expect(data.writeItems(mixed)).rejects.toThrow(TooLarge);
    expect(await data.readText("two")).toBeNull();
    const rows = (await data.readItems(0)).rows;
    expect(rows.find((r) => r.key === "item:two")?.data).toBeNull();
    expect(rows.some((r) => r.key === "item:three")).toBe(false);
  });

  it("a save still waiting when the account is deleted brings nothing back", async () => {
    const storage = new MemoryStorage();
    const data = new AccountData(storage, MASTER, "a".repeat(32));
    const secret = await data.addDevice();
    const gone = data.deleteAll();
    const late = await Promise.allSettled([
      data.write(0, JSON.stringify(doc()), secret),
      data.writeItems([row], secret),
      data.writeText("k", "<p>Hi</p>", false, secret),
      data.setPushTarget(secret, { kind: "fcm", token: "t" }),
      data.removeOtherDevices(secret),
    ]);
    await gone;
    expect(late.map((r) => r.status)).toEqual(Array(5).fill("rejected"));
    expect(storage.map.size).toBe(0);
  });

  it("writes a save's rows at once, so one cut off halfway leaves none", async () => {
    const storage = new MemoryStorage();
    const data = new AccountData(storage, MASTER, "a".repeat(32));
    await data.writeItems([row]);
    // Durable Object storage writes together what is asked for without waiting in between.
    let asked = 0;
    let first: number | null = null;
    const put = storage.put.bind(storage);
    storage.put = async (key, value) => {
      asked++;
      if (first === null) {
        first = 0;
        queueMicrotask(() => (first = asked));
      }
      return put(key, value);
    };
    await data.writeItems([{ ...row, baseVersion: 1 }, { ...row, key: "i:2" }, { ...row, key: "i:3" }]);
    expect(first).toBe(7);
  });
});

describe("syncing with Instapaper one device at a time (#489)", () => {
  const turn = async (env: Env, key: string, body?: unknown) => (await (await call(env, "POST", "/account/turn", key, body)).json()) as { granted: boolean; wait: number; items: number };

  it("gives one device the turn, until it gives it back", async () => {
    const { env } = accounts();
    const [mine, other] = [await signIn(env), await signIn(env)];
    expect(await turn(env, mine)).toEqual({ granted: true, wait: 0, items: 0 });
    const refused = await turn(env, other);
    expect(refused.granted).toBe(false);
    expect(refused.wait).toBeGreaterThan(0);
    expect(refused.wait).toBeLessThanOrEqual(TURN_MS);
    // Asked again it lasts longer; another device can't give it back.
    expect((await turn(env, mine)).granted).toBe(true);
    await turn(env, other, { release: true });
    expect((await turn(env, other)).granted).toBe(false);
    await turn(env, mine, { release: true });
    expect((await turn(env, other)).granted).toBe(true);
    expect((await call(env, "POST", "/account/turn", null)).status).toBe(401);
    expect((await call(env, "GET", "/account/turn", mine)).status).toBe(405);
  });

  it("passes the turn on when the device that had it is gone", async () => {
    let now = 1_000;
    const data = new AccountData(new MemoryStorage(), MASTER, "a".repeat(32), () => now);
    const [mine, other] = [await data.addDevice(), await data.addDevice()];
    await data.turn(mine);
    now += TURN_MS - 1;
    expect(await data.turn(other)).toEqual({ granted: false, wait: 1, items: 0 });
    now += 1;
    expect((await data.turn(other)).granted).toBe(true);
    expect((await data.turn(mine)).granted).toBe(false);
  });

  it("saves rows together or not at all", async () => {
    const { env } = accounts();
    const key = await signIn(env);
    const save = async (rows: unknown[], together: boolean) => (await (await call(env, "POST", "/account/items", key, { rows, together })).json()) as ItemsWritten;
    await save([{ key: "a", baseVersion: 0, data: { n: 1 } }], true);
    const rows = [{ key: "a", baseVersion: 0, data: { n: 2 } }, { key: "b", baseVersion: 0, data: { n: 2 } }];
    expect(await save(rows, true)).toMatchObject({ version: 1, saved: [], conflicts: [{ key: "a", version: 1, data: { n: 1 } }] });
    expect(await save(rows, false)).toMatchObject({ version: 2, saved: [{ key: "b", version: 2 }], conflicts: [{ key: "a" }] });
  });

  it("tells the live connections about a save, unless it is a quiet one", async () => {
    const { env, objects } = accounts();
    const key = await signIn(env);
    const sent: string[] = [];
    Object.assign((objects.get(key.slice(0, 32))!.account as unknown as { state: object }).state, { getWebSockets: () => [{ send: (text: string) => sent.push(text), close: () => undefined }] });
    await call(env, "POST", "/account/items", key, { rows: [{ key: "ip:a", baseVersion: 0, data: {} }], quiet: true });
    expect(sent).toEqual([]);
    await call(env, "POST", "/account/items", key, { rows: [{ key: "item:a", baseVersion: 0, data: {} }] });
    expect(sent).toEqual(['{"version":0,"items":2}']);
  });

  it("signing out a device of a deleted account leaves nothing behind", async () => {
    const storage = new MemoryStorage();
    const data = new AccountData(storage, MASTER, "a".repeat(32));
    const secret = await data.addDevice();
    await data.deleteAll();
    await data.removeDevice(secret);
    expect(storage.map.size).toBe(0);
  });
});
