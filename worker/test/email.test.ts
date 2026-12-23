import { afterAll, describe, expect, it, vi } from "vitest";
import { Account, accountIdOf, addDeviceKey, type Storage } from "../src/account";
import { emailContent, emailMail, LINK_MS, MAIL_GAP_MS, MAIL_HOUR_MS, MAILS_PER_HOUR, makeToken, normalEmail, readToken } from "../src/email";
import { handle, type Env } from "../src/index";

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
  async list<T>({ prefix }: { prefix: string }) {
    return new Map([...this.map.entries()].filter(([k]) => k.startsWith(prefix)) as [string, T][]);
  }
  async deleteAll() {
    this.map.clear();
  }
}

/** Durable Objects in memory, and the emails Resend was asked to send. */
function setup() {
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
    RESEND_API_KEY: "re_test",
    WEB_APP_ORIGIN: APP,
  };
  const sent: { url: string; body: { to: string[]; text: string; from: string }; auth: string | null }[] = [];
  const fetcher = async (input: string, init?: RequestInit) => {
    if (input.startsWith("https://api.resend.com/")) {
      sent.push({ url: input, body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get("Authorization") });
      return new Response(JSON.stringify({ id: "x" }));
    }
    // An Instapaper sign-in, for linking an existing account.
    return new Response(JSON.stringify({ access_token: "tok", user: { id: 42, username: "me" } }));
  };
  /** Asks without waiting first: the next email to the same address comes too soon. */
  const postNow = (path: string, body: unknown, key?: string) =>
    handle(
      new Request("https://worker.example" + path, {
        method: "POST",
        headers: { Origin: APP, ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify(body),
      }),
      env,
      fetcher,
    );
  /** Asks an hour after the last time, so the pause between emails to one address is over. */
  const post = (path: string, body: unknown, key?: string) => {
    if (path === "/account/email/start" || path === "/account/email/add") vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    return postNow(path, body, key);
  };
  /** The token of the last link sent. */
  const lastToken = () => /#token=([^\s]+)/.exec(sent[sent.length - 1].body.text)![1];
  return { env, sent, post, postNow, lastToken, fetcher };
}

async function readDoc(env: Env, key: string) {
  return handle(new Request("https://worker.example/account/sync", { headers: { Origin: APP, Authorization: `Bearer ${key}` } }), env, async () => new Response());
}

vi.useFakeTimers({ toFake: ["Date"] });
afterAll(() => void vi.useRealTimers());

describe("signing in with an email link (#166)", () => {
  it("sends one email a minute to an address, whoever asks", async () => {
    const { sent, post, postNow } = setup();
    expect((await post("/account/email/start", { email: "me@example.com" })).status).toBe(204);
    expect((await postNow("/account/email/start", { email: "ME@example.com" })).status).toBe(429);
    expect(sent).toHaveLength(1);
    // Another address isn't held up, and a minute later the first one isn't either.
    expect((await postNow("/account/email/start", { email: "you@example.com" })).status).toBe(204);
    vi.setSystemTime(Date.now() + MAIL_GAP_MS + 1);
    expect((await postNow("/account/email/start", { email: "me@example.com" })).status).toBe(204);
    expect(sent).toHaveLength(3);
  });

  it("sends five emails an hour to an address", async () => {
    const { sent, post, postNow } = setup();
    await post("/account/email/start", { email: "me@example.com" });
    for (let i = 1; i < MAILS_PER_HOUR; i++) {
      vi.setSystemTime(Date.now() + MAIL_GAP_MS + 1);
      expect((await postNow("/account/email/start", { email: "me@example.com" })).status).toBe(204);
    }
    vi.setSystemTime(Date.now() + MAIL_GAP_MS + 1);
    expect((await postNow("/account/email/start", { email: "me@example.com" })).status).toBe(429);
    expect(sent).toHaveLength(MAILS_PER_HOUR);
    vi.setSystemTime(Date.now() + MAIL_HOUR_MS);
    expect((await postNow("/account/email/start", { email: "me@example.com" })).status).toBe(204);
  });

  it("doesn't count an email that couldn't be sent", async () => {
    const { env, sent, postNow } = setup();
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    const failing = await handle(
      new Request("https://worker.example/account/email/start", { method: "POST", headers: { Origin: APP }, body: JSON.stringify({ email: "me@example.com" }) }),
      env,
      async () => new Response("no", { status: 500 }),
    );
    expect(failing.status).toBe(502);
    expect((await postNow("/account/email/start", { email: "me@example.com" })).status).toBe(204);
    expect(sent).toHaveLength(1);
  });

  it("lets one IP address ask for only a few emails", async () => {
    const { env, sent } = setup();
    const limited: Env = { ...env, MAIL_LIMITER: { limit: async () => ({ success: false }) } };
    const ask = (path: string, body: unknown) => handle(new Request("https://worker.example" + path, { method: "POST", headers: { Origin: APP }, body: JSON.stringify(body) }), limited, async () => new Response("{}"));
    expect((await ask("/account/email/start", { email: "me@example.com" })).status).toBe(429);
    expect(sent).toHaveLength(0);
    // Opening a link isn't an email: it isn't held up.
    expect((await ask("/account/email/finish", { token: "x.y" })).status).toBe(410);
  });

  it("keeps the times of the last hour only, and takes one back", async () => {
    const map = new Map<string, unknown>();
    const storage = { get: async <T,>(k: string) => map.get(k) as T | undefined, put: async <T,>(k: string, v: T) => void map.set(k, v) };
    expect((await emailMail(storage, "{}", 1000)).status).toBe(200);
    expect((await emailMail(storage, "{}", 1000 + MAIL_GAP_MS - 1)).status).toBe(429);
    expect((await emailMail(storage, JSON.stringify({ release: 1000 }), 2000)).status).toBe(204);
    expect(map.get("mailed")).toEqual([]);
    expect((await emailMail(storage, "{}", 2000)).status).toBe(200);
    expect((await emailMail(storage, "{}", 2000 + MAIL_HOUR_MS + 1)).status).toBe(200);
    expect(map.get("mailed")).toEqual([2000 + MAIL_HOUR_MS + 1]);
  });

  it("accepts addresses and keeps them in one form", () => {
    expect(normalEmail("  Me@Example.COM ")).toBe("me@example.com");
    expect(normalEmail("not an address")).toBeNull();
    expect(normalEmail("a@b")).toBeNull();
    expect(normalEmail(42)).toBeNull();
    expect(normalEmail("x".repeat(250) + "@a.be")).toBeNull();
  });

  it("signs tokens that can't be changed and end", async () => {
    const claims = { email: "me@example.com", expires: 1000, id: "abc" };
    const token = await makeToken(MASTER, claims);
    expect(await readToken(MASTER, token, 999)).toEqual(claims);
    expect(await readToken(MASTER, token, 1001)).toBeNull();
    expect(await readToken("another-master-key-of-at-least-32-characters", token, 0)).toBeNull();
    const [payload, mac] = token.split(".");
    const forged = btoa(JSON.stringify({ ...claims, email: "you@example.com" })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    expect(await readToken(MASTER, `${forged}.${mac}`, 0)).toBeNull();
    expect(await readToken(MASTER, `${payload}`, 0)).toBeNull();
  });

  it("emails a link that signs in once", async () => {
    const { env, sent, post, lastToken } = setup();
    const start = await post("/account/email/start", { email: "Me@Example.com" });
    expect(start.status).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.to).toEqual(["me@example.com"]);
    expect(sent[0].auth).toBe("Bearer re_test");
    expect(sent[0].body.text).toContain(`${APP}/signin#token=`);
    const token = lastToken();
    const finish = await post("/account/email/finish", { token });
    expect(finish.status).toBe(200);
    const { key, email } = (await finish.json()) as { key: string; email: string };
    expect(email).toBe("me@example.com");
    expect((await readDoc(env, key)).status).toBe(200);
    // The same link again: used.
    expect((await post("/account/email/finish", { token })).status).toBe(410);
  });

  it("leaves the link usable when signing in with it failed", async () => {
    const { env, post, lastToken } = setup();
    await post("/account/email/start", { email: "me@example.com" });
    const get = env.ACCOUNTS!.get;
    // The account itself can't be reached for a moment; the address's directory can.
    env.ACCOUNTS!.get = ((id: unknown) => (String(id).startsWith("email:") ? get(id as DurableObjectId) : { fetch: async () => new Response("", { status: 500 }) })) as typeof get;
    expect((await post("/account/email/finish", { token: lastToken() })).status).toBe(503);
    env.ACCOUNTS!.get = ((id: unknown) => (String(id).startsWith("email:") ? get(id as DurableObjectId) : { fetch: () => Promise.reject(new Error("overloaded")) })) as typeof get;
    expect((await post("/account/email/finish", { token: lastToken() })).status).toBe(503);
    env.ACCOUNTS!.get = get;
    expect((await post("/account/email/finish", { token: lastToken() })).status).toBe(200);
    expect((await post("/account/email/finish", { token: lastToken() })).status).toBe(410);
  });

  it("opens the same account every time", async () => {
    const { post, lastToken } = setup();
    await post("/account/email/start", { email: "me@example.com" });
    const first = (await (await post("/account/email/finish", { token: lastToken() })).json()) as { key: string };
    await post("/account/email/start", { email: "ME@example.com" });
    const second = (await (await post("/account/email/finish", { token: lastToken() })).json()) as { key: string };
    expect(second.key.split(".")[0]).toBe(first.key.split(".")[0]);
    expect(second.key).not.toBe(first.key);
  });

  it("adds an address to an account, which it then opens", async () => {
    const { env, post, lastToken } = setup();
    const instapaperKey = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    expect((await post("/account/email/add", { email: "me@example.com" })).status).toBe(401);
    expect((await post("/account/email/add", { email: "me@example.com" }, instapaperKey)).status).toBe(204);
    const added = await post("/account/email/finish", { token: lastToken() }, instapaperKey);
    expect(added.status).toBe(200);
    expect(await added.json()).toEqual({ email: "me@example.com" });
    await post("/account/email/start", { email: "me@example.com" });
    const { key } = (await (await post("/account/email/finish", { token: lastToken() })).json()) as { key: string };
    expect(key.split(".")[0]).toBe(instapaperKey.split(".")[0]);
  });

  it("adds an address only where that account is signed in, so nobody is put in someone else's account", async () => {
    const { env, post, lastToken } = setup();
    const asker = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    const other = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 43)))!;
    await post("/account/email/add", { email: "me@example.com" }, asker);
    const token = lastToken();
    expect((await post("/account/email/finish", { token })).status).toBe(403);
    expect((await post("/account/email/finish", { token }, other)).status).toBe(403);
    expect((await post("/account/email/finish", { token }, `${asker.split(".")[0]}.${"A".repeat(43)}`)).status).toBe(403);
    // Refused, not used: it still works where it belongs.
    expect((await post("/account/email/finish", { token }, asker)).status).toBe(200);
  });

  it("doesn't move an address that already opens another account", async () => {
    const { env, post, lastToken } = setup();
    await post("/account/email/start", { email: "me@example.com" });
    await post("/account/email/finish", { token: lastToken() });
    const instapaperKey = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    await post("/account/email/add", { email: "me@example.com" }, instapaperKey);
    expect((await post("/account/email/finish", { token: lastToken() }, instapaperKey)).status).toBe(409);
  });

  it("moves an address off an account that was deleted", async () => {
    const { env, post, lastToken } = setup();
    await post("/account/email/start", { email: "me@example.com" });
    const { key: emailKey } = (await (await post("/account/email/finish", { token: lastToken() })).json()) as { key: string };
    const deleted = await handle(new Request("https://worker.example/account", { method: "DELETE", headers: { Origin: APP, Authorization: `Bearer ${emailKey}` } }), env, async () => new Response());
    expect(deleted.status).toBe(204);
    const instapaperKey = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    await post("/account/email/add", { email: "me@example.com" }, instapaperKey);
    expect((await post("/account/email/finish", { token: lastToken() }, instapaperKey)).status).toBe(200);
    await post("/account/email/start", { email: "me@example.com" });
    const { key } = (await (await post("/account/email/finish", { token: lastToken() })).json()) as { key: string };
    expect(key.split(".")[0]).toBe(instapaperKey.split(".")[0]);
  });

  it("opens the address's own account again after the account it was added to was deleted", async () => {
    const { env, post, lastToken } = setup();
    const signIn = async () => {
      await post("/account/email/start", { email: "me@example.com" });
      const response = await post("/account/email/finish", { token: lastToken() });
      expect(response.status).toBe(200);
      return ((await response.json()) as { key: string }).key;
    };
    const instapaperKey = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    await post("/account/email/add", { email: "me@example.com" }, instapaperKey);
    expect((await post("/account/email/finish", { token: lastToken() }, instapaperKey)).status).toBe(200);
    await handle(new Request("https://worker.example/account", { method: "DELETE", headers: { Origin: APP, Authorization: `Bearer ${instapaperKey}` } }), env, async () => new Response());
    const first = await signIn();
    expect(first.split(".")[0]).not.toBe(instapaperKey.split(".")[0]);
    // And the same one the next time.
    expect((await signIn()).split(".")[0]).toBe(first.split(".")[0]);
  });

  it("keeps a sign-in link usable when the account is restarting", async () => {
    const { env, post, lastToken } = setup();
    const instapaperKey = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    await post("/account/email/add", { email: "me@example.com" }, instapaperKey);
    await post("/account/email/finish", { token: lastToken() }, instapaperKey);
    await post("/account/email/start", { email: "me@example.com" });
    const token = lastToken();
    const ns = env.ACCOUNTS as unknown as { get: (id: string) => { fetch: (input: string, init?: RequestInit) => Promise<Response> } };
    const get = ns.get;
    ns.get = (id) => ({
      fetch: async (input, init) => {
        if (input.endsWith("/holds")) throw new Error("Durable Object reset");
        return get(id).fetch(input, init);
      },
    });
    expect((await post("/account/email/finish", { token })).status).toBe(503);
    ns.get = get;
    expect((await post("/account/email/finish", { token })).status).toBe(200);
  });

  it("doesn't add an address to an account that was deleted after the link was sent", async () => {
    const { env, post, lastToken } = setup();
    const instapaperKey = (await addDeviceKey(env, await accountIdOf(MASTER, "instapaper", 42)))!;
    await post("/account/email/add", { email: "me@example.com" }, instapaperKey);
    const token = lastToken();
    await handle(new Request("https://worker.example/account", { method: "DELETE", headers: { Origin: APP, Authorization: `Bearer ${instapaperKey}` } }), env, async () => new Response());
    expect((await post("/account/email/finish", { token })).status).toBe(410);
    // The address still opens an account of its own.
    await post("/account/email/start", { email: "me@example.com" });
    const { key } = (await (await post("/account/email/finish", { token: lastToken() })).json()) as { key: string };
    expect(key.split(".")[0]).not.toBe(instapaperKey.split(".")[0]);
  });

  it("refuses old links, bad addresses, other websites and other methods", async () => {
    const { env, post, sent } = setup();
    const old = await makeToken(MASTER, { email: "me@example.com", expires: Date.now() - 1, id: "old" });
    expect((await post("/account/email/finish", { token: old })).status).toBe(410);
    expect((await post("/account/email/finish", { token: "nonsense" })).status).toBe(410);
    expect((await post("/account/email/start", { email: "nope" })).status).toBe(400);
    expect(sent).toHaveLength(0);
    const elsewhere = await handle(new Request("https://worker.example/account/email/start", { method: "POST", headers: { Origin: "https://evil.example" }, body: "{}" }), env, async () => new Response());
    expect(elsewhere.status).toBe(403);
    const get = await handle(new Request("https://worker.example/account/email/start", { headers: { Origin: APP } }), env, async () => new Response());
    expect(get.status).toBe(405);
    expect((await post("/account/email/other", {})).status).toBe(404);
  });

  it("says when email isn't set up", async () => {
    const { env, fetcher } = setup();
    const response = await handle(
      new Request("https://worker.example/account/email/start", { method: "POST", headers: { Origin: APP }, body: JSON.stringify({ email: "me@example.com" }) }),
      { ...env, RESEND_API_KEY: undefined },
      fetcher,
    );
    expect(response.status).toBe(503);
  });

  it("writes an email that says what the link does and for how long", () => {
    const { subject, text, html } = emailContent("https://app.example/signin#token=a&b", "signin");
    expect(subject).toBe("Sign in to Content");
    expect(text).toContain("30 minutes");
    // English only (#219).
    expect(text).not.toContain("Open deze link");
    expect(html).not.toContain('lang="nl"');
    expect(html).toContain('href="https://app.example/signin#token=a&amp;b"');
    expect(LINK_MS).toBe(30 * 60 * 1000);
  });
});
