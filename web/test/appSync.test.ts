import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { choiceOf, emptyChoice, type SaveChoice } from "../src/lib/saveChoice";
import type { Library } from "../src/lib/library";
import { FakeServer, FakeStorage } from "./fakeBrowser";

const KEY = "a.secret";
const ME = "me@example.com";
const opml = (...urls: string[]) => `<opml><body>${urls.map((u) => `<outline type="rss" text="${u}" xmlUrl="${u}"/>`).join("")}</body></opml>`;
const A = "https://a.example/feed";
const B = "https://b.example/feed";
const C = "https://c.example/feed";

let storage: FakeStorage;
let server: FakeServer;

/** One browser's channel between its tabs. */
class Channel {
  static open: Channel[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor() {
    Channel.open.push(this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.open) if (other !== this) setTimeout(() => other.onmessage?.({ data }));
  }
}

type App = (typeof import("../src/lib/app"))["app"];

async function openTab(path = "/"): Promise<App> {
  history.replaceState(null, "", path);
  vi.resetModules();
  vi.doMock("../src/lib/storage", () => storage.module());
  const { app } = await import("../src/lib/app");
  await app.init();
  return app;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const feeds = (app: App) => app.get().library.feeds.map((f) => f.url).sort();

function signedIn(key = KEY, email = ME) {
  server.account(key.split(".")[0]);
  storage.stores.kv.set("account", { key, email });
  storage.stores.kv.set("lastAccount", { id: key.split(".")[0], email });
}

/** What the test's tabs still had planned: a tab left open would sync into the next test's server. */
let timers: ReturnType<typeof setTimeout>[] = [];
const realSetTimeout = globalThis.setTimeout;
const realSetInterval = globalThis.setInterval;

beforeEach(() => {
  timers = [];
  const remember = <T extends ReturnType<typeof setTimeout>>(id: T) => (timers.push(id), id);
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) => remember(realSetTimeout(run, ms)));
  vi.stubGlobal("setInterval", (run: () => void, ms?: number) => remember(realSetInterval(run, ms)));
  storage = new FakeStorage();
  server = new FakeServer();
  Channel.open = [];
  vi.stubGlobal("fetch", server.fetch);
  const held = new Map<string, Promise<unknown>>();
  const request = (name: string, run: () => Promise<unknown>) => {
    const next = (held.get(name) ?? Promise.resolve()).then(run, run);
    held.set(name, next);
    return next;
  };
  Object.defineProperty(navigator, "locks", { value: { request }, configurable: true });
  vi.stubGlobal("BroadcastChannel", Channel);
  vi.stubGlobal("WebSocket", class { static OPEN = 1; readyState = 0; close() {} });
});

afterEach(() => {
  timers.forEach((id) => clearTimeout(id));
  vi.unstubAllGlobals();
  vi.doUnmock("../src/lib/storage");
});

describe("one library in several tabs", () => {
  it("a second tab doesn't undo what the first changed and synced", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A, B));
    await settle();
    await one.sync();
    const two = await openTab();
    // The first tab was asleep while the second one worked: it hears nothing.
    Channel.open = Channel.open.slice(1);
    two.removeFeed(A);
    two.importOpml(opml(C));
    await settle();
    await two.sync();
    expect(server.feeds("a").sort()).toEqual([B, C]);

    await one.sync();
    expect(server.feeds("a").sort()).toEqual([B, C]);
    expect(feeds(one)).toEqual([B, C]);
  });

  it("changes in both tabs both stay, and show in both", async () => {
    const one = await openTab();
    const two = await openTab();
    one.importOpml(opml(A));
    two.importOpml(opml(B));
    await settle();
    await settle();
    expect(feeds(one)).toEqual([A, B]);
    expect(feeds(two)).toEqual([A, B]);
    expect(feeds(await openTab())).toEqual([A, B]);
  });
});

describe("storage that fails", () => {
  it("a library that can't be read is not taken for an empty one", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    storage.unreadable = true;
    const two = await openTab();
    expect(two.get().unreadable).toBe(true);
    storage.unreadable = false;
    await two.sync();
    expect(server.feeds("a")).toEqual([A]);
  });

  it("what a sync brought in but couldn't be stored isn't removed for everyone next time", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    server.account("a").document = { version: 5, data: JSON.parse(JSON.stringify({ format: "rss-reader-sync", version: 3, folders: [], feeds: [{ url: A, title: "A" }], settings: {} })) };
    storage.full = true;
    await one.sync();
    expect(one.get().syncStatus).toEqual({ kind: "failed", problem: "storage" });
    storage.full = false;
    const again = await openTab();
    await again.sync();
    expect(server.feeds("a")).toEqual([A]);
    expect(feeds(again)).toEqual([A]);
  });

  it("a save that is cut off isn't sent as this browser's own change next time", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    const account = server.account("a");
    // Another device adds B, and this one's save fails halfway.
    account.document = { version: account.document.version + 1, data: { ...(account.document.data as object), feeds: [{ url: A, title: "A" }, { url: B, title: "B" }] } };
    server.before = (method) => {
      if (method === "PUT") throw new TypeError("offline");
    };
    one.importOpml(opml(C));
    await settle();
    await one.sync();
    expect(feeds(one)).toEqual([A, B, C]);
    server.before = () => undefined;
    // That other device takes B away again.
    account.document = { version: account.document.version + 1, data: { ...(account.document.data as object), feeds: [{ url: A, title: "A" }] } };
    await one.sync();
    expect(server.feeds("a").sort()).toEqual([A, C]);
  });

  it("a page closed while it saves doesn't bring back what another device removes meanwhile", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    const account = server.account("a");
    const row = (version: number, data: unknown) => account.rows.set("read:https://a.example/feed 1", { key: "read:https://a.example/feed 1", version, data });
    row(1, { time: Date.now() });
    account.itemsVersion = 1;
    one.importOpml(opml(A));
    // The page closes during the first save after reading: it never gets an answer.
    one.saveArticle("https://x.example/1", "One", false);
    let closed = false;
    server.before = (method, path) => {
      if (method !== "POST" || path !== "/account/items") return;
      closed = true;
      return new Promise(() => undefined);
    };
    void one.sync();
    await settle();
    await settle();
    expect(closed).toBe(true);
    expect(storage.stores.kv.get("itemsVersion")).toBe(1);
  });

  it("syncs again once a setting that couldn't be stored can be", async () => {
    signedIn();
    const one = await openTab();
    storage.full = true;
    one.updateSettings({ hiddenWords: "x" });
    await settle();
    storage.full = false;
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    expect(server.feeds("a")).toEqual([A]);
  });

  it("a setting changed after a sync with full storage isn't put back by the next one", async () => {
    signedIn();
    const one = await openTab();
    one.updateSettings({ hiddenWords: "first" });
    await one.sync();
    const account = server.account("a");
    const data = structuredClone(account.document.data) as { settings: Record<string, string> };
    data.settings["articles.hiddenWords"] = "football";
    account.document = { version: account.document.version + 1, data };
    storage.full = true;
    await one.sync();
    await settle();
    storage.full = false;
    one.updateSettings({ hiddenWords: "mine" });
    await settle();
    await one.sync();
    await settle();
    expect(one.get().settings.hiddenWords).toBe("mine");
    expect(storage.stores.kv.get("settings")).toMatchObject({ hiddenWords: "mine" });
  });

  it("shared articles stay in the account until they are stored here", async () => {
    signedIn();
    const one = await openTab();
    server.account("a").inbox = [{ id: "1", from: { email: "ann@example.com", name: "" }, items: [{ url: "https://x.example/1", title: "One" }] }];
    let done = false;
    server.before = (_, path) => {
      if (path === "/account/inbox") storage.full = true;
      if (path === "/account/inbox/done") done = true;
    };
    await one.sync();
    expect(done).toBe(false);
  });
});

describe("accounts in one browser", () => {
  it("a shared article is saved in the account before it leaves the inbox", async () => {
    signedIn();
    const one = await openTab();
    server.account("a").inbox = [{ id: "1", at: 5, from: { email: "ann@example.com", name: "" }, items: [{ url: "https://x.example/1", title: "One" }] }];
    let rows = -1;
    server.before = (_, path) => {
      if (path === "/account/inbox/done") rows = server.account("a").rows.size;
    };
    await one.sync();
    expect(rows).toBe(1);
  });

  it("a shared article removed from the inbox stays away when the account didn't hear it was taken in", async () => {
    signedIn();
    const one = await openTab();
    server.account("a").inbox = [{ id: "1", at: 5, from: { email: "ann@example.com", name: "" }, items: [{ url: "https://x.example/1", title: "One" }] }];
    server.before = (_, path) => {
      if (path === "/account/inbox/done") throw new Error("offline");
    };
    await one.sync();
    expect(one.get().library.items.length).toBe(1);
    one.clearReceived();
    one.removeFromInbox(one.get().library.items[0].key);
    await one.sync();
    expect(one.get().library.items).toEqual([]);
    expect(one.get().received).toBeNull();
    server.before = () => undefined;
    await one.sync();
    expect(server.account("a").inbox).toEqual([]);
    expect(one.get().library.items).toEqual([]);
  });

  it("opening a shared article reads it in the inbox, however it is opened", async () => {
    signedIn();
    const one = await openTab();
    server.account("a").inbox = [{ id: "1", at: 5, from: { email: "ann@example.com", name: "" }, items: [{ url: "https://x.example/1", title: "One" }] }];
    await one.sync();
    const { itemArticle } = await import("../src/lib/saved");
    one.open(itemArticle(one.get().library.items[0], one.get().library));
    expect(one.get().library.items[0].sharedBy?.read).toBe(true);
  });

  it("what was synced with another account removes nothing from this one", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    const base = storage.stores.kv.get("syncBase") as { account: string };
    expect(base.account).toBe("a");
    // Left over from another account, while this one's library isn't here yet.
    storage.stores.kv.set("syncBase", { ...base, account: "z" });
    storage.stores.kv.set("feeds", []);
    Channel.open = [];
    const two = await openTab();
    await two.sync();
    expect(server.feeds("a")).toEqual([A]);
    expect(feeds(two)).toEqual([A]);
  });

  it("signing out during a sync leaves nothing of the account's sync behind", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    let out: Promise<void> | null = null;
    server.before = (method, path) => {
      if (method === "GET" && path === "/account/items") out ??= one.signOutAccount();
    };
    await one.sync();
    await out;
    expect(storage.stores.kv.get("syncBase")).toBeUndefined();
    expect(storage.stores.kv.get("itemsVersion")).toBeUndefined();
    expect(one.get().syncStatus).toEqual({ kind: "idle" });
  });

  it("signed out on another device, it can ask for a new sign-in link", async () => {
    signedIn();
    const one = await openTab();
    server.refused.add(KEY);
    await one.sync();
    expect(one.get().syncStatus).toMatchObject({ kind: "failed", problem: "signedOut" });
    expect(await one.sendEmailLink(ME)).toBe("sent");
    expect(server.calls.at(-1)).toBe("POST /account/email/start");
  });

  it("another account starts empty, after asking, and nothing of the first goes to it", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "you@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    expect(two.get().signInQuestion).toEqual({ email: "you@example.com", replaces: ME, empty: false });
    two.confirmSignIn(true);
    await opening;
    await two.sync();
    expect(feeds(two)).toEqual([]);
    expect(server.feeds("b")).toEqual([]);
    expect(server.feeds("a")).toEqual([A]);
    // The first tab, still open, writes nothing of the old account any more.
    one.importOpml(opml(C));
    await settle();
    await one.sync();
    expect(server.feeds("a")).toEqual([A]);
    expect([...((storage.stores.kv.get("feeds") as unknown[]) ?? [])]).toEqual([]);
  });

  it("a sync that still runs for the old account leaves nothing behind for the new one", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    server.account("a").itemsVersion = 9;
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "you@example.com" });
    const waiting: (() => void)[] = [];
    server.before = (method, path) => (method === "GET" && path === "/account/items" ? new Promise<void>((resolve) => waiting.push(resolve)) : undefined);
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    void two.sync();
    await settle();
    two.confirmSignIn(true);
    setTimeout(() => {
      server.before = () => undefined;
      waiting.forEach((answer) => answer());
    }, 5);
    await opening;
    await two.sync();
    expect(storage.stores.kv.get("itemsVersion") ?? 0).toBe(0);
    expect(server.feeds("b")).toEqual([]);
    expect(two.get().account?.key).toBe("b.secret");
  });

  it("a switch this browser can't store leaves it with the old account", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "you@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    storage.full = true;
    two.confirmSignIn(true);
    await opening;
    expect(two.get().accountNotice).toBe("failed");
    expect(two.get().account?.key).toBe(KEY);
    storage.full = false;
    await two.sync();
    expect(server.feeds("a")).toEqual([A]);
    expect(server.feeds("b")).toEqual([]);
  });

  it("a link nobody asked for here doesn't take the library along unless you say so", async () => {
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "stranger@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    expect(two.get().signInQuestion).toEqual({ email: "stranger@example.com", replaces: null, empty: false });
    two.confirmSignIn(false);
    await opening;
    expect(two.get().account).toBeNull();
    expect(server.feeds("b")).toEqual([]);
    expect(feeds(two)).toEqual([A]);
  });

  it("a link nobody asked for also asks in an empty browser", async () => {
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "stranger@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: tab } = await import("../src/lib/app");
    expect(tab.get().signInQuestion).toEqual({ email: "stranger@example.com", replaces: null, empty: true });
    expect(tab.get().account).toBeNull();
    tab.confirmSignIn(false);
    await opening;
    expect(tab.get().account).toBeNull();
    // What is added now stays here.
    tab.importOpml(opml(A));
    await settle();
    expect(server.feeds("b")).toEqual([]);
  });

  it("asks again whether to sign in when the page was closed before the answer", async () => {
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "stranger@example.com" });
    void openTab("/signin#token=link");
    await settle();
    server.links.clear();
    for (const closed of [true, false]) {
      const opening = openTab();
      await settle();
      const { app: tab } = await import("../src/lib/app");
      expect(tab.get().signInQuestion).toEqual({ email: "stranger@example.com", replaces: null, empty: true });
      if (closed) continue;
      tab.confirmSignIn(true);
      await opening;
      expect(tab.get().account?.key).toBe("b.secret");
    }
    const later = await openTab();
    expect(later.get().signInQuestion).toBeNull();
    expect(later.get().account?.key).toBe("b.secret");
  });

  it("a key signed out while its question waited replaces nothing", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "stranger@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    server.refused.add("b.secret");
    two.confirmSignIn(true);
    await opening;
    expect(two.get()).toMatchObject({ accountNotice: "failed", signInQuestion: null, account: { key: KEY } });
    expect(feeds(two)).toEqual([A]);
  });

  it("signing in with another link ends the question of an earlier one for that account", async () => {
    server.account("b");
    server.links.set("one", { key: "b.one", email: "you@example.com" });
    server.links.set("two", { key: "b.two", email: "you@example.com" });
    void openTab("/signin#token=one");
    await settle();
    const opening = openTab("/signin#token=two");
    await settle();
    const { app: tab } = await import("../src/lib/app");
    tab.confirmSignIn(true);
    await opening;
    expect(storage.stores.kv.get("signInWaiting")).toBeUndefined();
    const later = await openTab();
    expect(later.get()).toMatchObject({ account: { key: "b.two" }, accountNotice: null, signInQuestion: null });
  });

  it("a question left from an earlier version never signs in to the account that is open", async () => {
    signedIn();
    storage.stores.kv.set("signInWaiting", [{ key: "a.old", email: "you@example.com" }]);
    const tab = await openTab();
    expect(tab.get()).toMatchObject({ account: { key: KEY }, accountNotice: null, signInQuestion: null });
    expect(storage.stores.kv.get("signInWaiting")).toBeUndefined();
  });

  it("a sync doesn't put back a setting that another tab changed", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    one.updateSettings({ theme: "light" }, false);
    await settle();
    // The other tab's change is stored, and this one hasn't read it yet.
    storage.stores.kv.set("settings", { ...(storage.stores.kv.get("settings") as object), theme: "dark" });
    await one.sync();
    await settle();
    expect(storage.stores.kv.get("settings")).toMatchObject({ theme: "dark" });
    Channel.open = [];
    const later = await openTab();
    expect(later.get().settings.lastSyncedAt).toBeGreaterThan(0);
    expect(later.get().settings.theme).toBe("dark");
  });

  it("two links in two tabs each keep their own question", async () => {
    server.account("b");
    server.account("c");
    server.links.set("link", { key: "b.secret", email: "b@example.com" });
    server.links.set("other", { key: "c.secret", email: "c@example.com" });
    const first = openTab("/signin#token=link");
    await settle();
    const { app: one } = await import("../src/lib/app");
    const second = openTab("/signin#token=other");
    await settle();
    const { app: two } = await import("../src/lib/app");
    two.confirmSignIn(false);
    await second;
    one.confirmSignIn(true);
    await first;
    expect(one.get().account?.key).toBe("b.secret");
  });

  it("doesn't ask again after a no", async () => {
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "stranger@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: tab } = await import("../src/lib/app");
    tab.confirmSignIn(false);
    await opening;
    const later = await openTab();
    expect(later.get().signInQuestion).toBeNull();
    expect(later.get().account).toBeNull();
  });

  it("an account deleted on another device and made again gets this browser's library", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    // Deleted elsewhere, and the address signed in again: the same account id, with nothing in it.
    server.accounts.delete("a");
    server.account("a");
    server.refused.add(KEY);
    server.links.set("link", { key: "a.new", email: ME });
    storage.stores.kv.set("signInLinkAsked", ME);
    const two = await openTab("/signin#token=link");
    await two.sync();
    expect(server.feeds("a")).toEqual([A]);
  });

  it("opening the Newsletters page removes no address", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    server.calls.length = 0;
    await one.newsletterAddresses();
    expect(server.calls.some((c) => c.startsWith("DELETE"))).toBe(false);
  });
});

describe("other devices", () => {
  it("shows a share at once: the live message says the inbox has something", async () => {
    const sockets: { onmessage?: (e: { data: unknown }) => void }[] = [];
    vi.stubGlobal("WebSocket", class { static OPEN = 1; readyState = 1; onmessage?: (e: { data: unknown }) => void; constructor() { sockets.push(this); } send() {} close() {} });
    signedIn();
    await openTab();
    await settle();
    const inboxReads = () => server.calls.filter((c) => c === "GET /account/inbox").length;
    const { document, itemsVersion } = server.account("a");
    const before = inboxReads();
    const say = (more: object) => sockets.at(-1)!.onmessage?.({ data: JSON.stringify({ version: document.version, items: itemsVersion, ...more }) });
    say({});
    await settle();
    expect(inboxReads()).toBe(before);
    say({ inbox: true });
    await settle();
    expect(inboxReads()).toBeGreaterThan(before);
  });

  it("signs them out and stays signed in here; says so when that fails", async () => {
    signedIn();
    const app = await openTab();
    await settle();
    expect(await app.signOutOtherDevices()).toBe(true);
    expect(server.calls).toContain("POST /account/signout-others");
    expect(app.get().account?.key).toBe(KEY);
    server.before = () => { throw new TypeError("offline"); };
    expect(await app.signOutOtherDevices()).toBe(false);
  });

  it("a like in one tab and tags in another on the same article both stay", async () => {
    const one = await openTab();
    one.saveArticle("https://x.example/1", "One", false);
    await settle();
    const two = await openTab();
    // Neither tab hears the other.
    Channel.open = [];
    const open = (app: App, change: Partial<SaveChoice>) => {
      const item = app.get().library.items[0];
      const was = choiceOf(item);
      app.organise(item.key, { ...was, ...change }, was);
    };
    open(one, { liked: true });
    await settle();
    open(two, { tags: ["Work"] });
    await settle();
    expect((await openTab()).get().library.items[0]).toMatchObject({ liked: true, tags: ["Work"] });
  });

  it("a tag removed on another device doesn't come back", async () => {
    signedIn();
    const one = await openTab();
    one.saveArticle("https://x.example/1", "One", false);
    await settle();
    one.organise(one.get().library.items[0].key, { ...emptyChoice, tags: ["Old"] });
    await settle();
    await one.sync();
    const account = server.account("a");
    const data = () => account.document.data as { folders: { title: string }[] };
    expect(data().folders.map((f) => f.title)).toEqual(["Old"]);
    // The other device's list of tags comes in first, then its articles.
    account.document = { version: account.document.version + 1, data: { ...data(), folders: [] } };
    account.itemsVersion++;
    for (const row of account.rows.values()) {
      row.data = JSON.parse(JSON.stringify(row.data).replaceAll('"Old"', ""));
      row.version = account.itemsVersion;
    }
    await one.sync();
    await one.sync();
    expect(data().folders).toEqual([]);
    expect(one.get().library.folders).toEqual([]);
    expect(one.get().library.items[0].tags).toEqual([]);
  });

  it("another account signing in while Instapaper answers gets nothing of the first one", async () => {
    signedIn();
    const one = await openTab();
    one.saveArticle("https://a-only.example/7", "Seven", false);
    await settle();
    Channel.open = [];
    storage.stores.kv.set("instapaper", { token: "insta-a", userId: 1, username: "a" });
    // Article 7 is in step for the first account; the second one doesn't have it.
    const row = { remoteId: "7", url: "https://a-only.example/7", title: "Seven", description: "", imageUrl: null, addedAt: 1, archived: false, liked: false, tags: [], folder: null, progress: 0, linked: true };
    storage.stores.kv.set("instapaperSync", { cursor: "p2:1", rows: { "a-only.example/7": row } });
    storage.stores.kv.set("settings", { ...(storage.stores.kv.get("settings") as object), imports: { instapaper: { everything: true, at: 1, count: 0 } } });
    const told: string[] = [];
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    const account = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname;
      if (!path.startsWith("/instapaper/api")) return account(input, init);
      const at = path.slice("/instapaper/api".length);
      told.push(`${init.method ?? "GET"} ${at}`);
      if (at === "/tags") return new Response(JSON.stringify({ tags: [] }));
      if (at !== "/bookmarks" || (init.method ?? "GET") !== "GET") return new Response("{}", { status: 500 });
      await waiting;
      const bookmark = { id: 8, url: "https://a-only.example/8", title: "Eight", description: "", time: 1, archived: false, liked: false, tags: [], progress: null };
      return new Response(JSON.stringify({ bookmarks: [bookmark], deleted_ids: [] }));
    });
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "you@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    void two.sync();
    await settle();
    await settle();
    expect(told).toContain("GET /bookmarks");
    two.confirmSignIn(true);
    await opening;
    expect(two.get().account?.key).toBe("b.secret");
    const before = told.length;
    answer();
    await settle();
    await two.sync();
    await settle();
    expect(two.get().library.items).toEqual([]);
    expect([...server.account("b").rows.keys()]).toEqual([]);
    expect(told.slice(before).filter((c) => !c.startsWith("GET"))).toEqual([]);
    expect(storage.stores.kv.get("instapaperSync")).toBeUndefined();
  });

  it("what was synced with another Instapaper user removes nothing", async () => {
    signedIn();
    const one = await openTab();
    one.saveArticle("https://a.example/7", "Seven", false);
    await settle();
    Channel.open = [];
    // User 2 is connected, but a tab still stored what it had synced with user 1. User 2 says 7 was deleted there.
    const row = { remoteId: "7", url: "https://a.example/7", title: "Seven", description: "", imageUrl: null, addedAt: 1, archived: false, liked: false, tags: [], folder: null, progress: 0, linked: true };
    storage.stores.kv.set("instapaper", { token: "two", userId: 2, username: "two" });
    storage.stores.kv.set("instapaperSync", { cursor: "p2:1", rows: { "a.example/7": row }, user: "1" });
    storage.stores.kv.set("settings", { ...(storage.stores.kv.get("settings") as object), imports: { instapaper: { everything: true, at: 1, count: 0 } } });
    const account = server.fetch;
    let asked = 0;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname;
      if (!path.startsWith("/instapaper/api")) return account(input, init);
      if (path.endsWith("/bookmarks") && (init.method ?? "GET") === "GET") return asked++, new Response(JSON.stringify({ bookmarks: [], deleted_ids: [7] }));
      return new Response(JSON.stringify({ tags: [], folders: [] }), { status: init.method === "POST" ? 500 : 200 });
    });
    const two = await openTab();
    await two.sync();
    await settle();
    expect(asked).toBeGreaterThan(0);
    expect(two.get().library.items.map((i) => i.url)).toEqual(["https://a.example/7"]);
    expect(two.get().library.items[0].readingList).not.toBeNull();
  });

  it("a change that comes in while the tags sheet is open isn't undone by Save", async () => {
    const one = await openTab();
    one.saveArticle("https://x.example/1", "One", false);
    await settle();
    const { createElement, act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { SaveSheet } = await import("../src/components/SaveSheet");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    const key = one.get().library.items[0].key;
    await act(async () => {
      root.render(createElement(SaveSheet, { onMessage: () => undefined }));
      one.openTopics(key);
    });
    await act(async () => one.organise(key, { ...emptyChoice, tags: ["Phone"], note: "From the phone" }));
    const save = [...document.querySelectorAll("button")].find((b) => b.textContent === "Save")!;
    await act(async () => save.click());
    expect(one.get().sheet).toBeNull();
    expect(one.get().library.items[0]).toMatchObject({ tags: ["Phone"], note: "From the phone" });
    await act(async () => root.unmount());
  });

  it("signing out, adding a hidden word, signing in again keeps the word", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    await one.signOutAccount();
    one.updateSettings({ hiddenWords: "spoiler" });
    await settle();
    signedIn();
    const two = await openTab();
    await two.sync();
    await settle();
    expect(two.get().settings.hiddenWords).toBe("spoiler");
  });

  it("cancel on the extension's save sheet keeps what the phone had on the article", async () => {
    signedIn();
    // This browser synced before; since then the phone saved the article, with a note, highlight, tag.
    const old = await openTab();
    await old.sync();
    await settle();
    const acc = server.account("a");
    const KEY1 = "item:a.example/1";
    acc.itemsVersion++;
    acc.rows.set(KEY1, { key: KEY1, version: acc.itemsVersion, data: { url: "https://a.example/1", title: "T", imageUrl: null, feedUrl: null, articleId: null, createdAt: 1, readingList: { state: "toread", addedAt: 1 }, folder: null, service: null, bookmark: null, liked: true, tags: ["ai"], note: "Long thoughts", highlights: [{ id: "h", quote: "quote", prefix: "", suffix: "", occurrence: 0, note: "n", createdAt: 1 }], progress: 0, sharedBy: null, unread: false } });
    Channel.open = [];
    const tab = await openTab("/?save=https%3A%2F%2Fa.example%2F1&title=T");
    await settle();
    await tab.sync();
    await settle();
    expect(tab.get().sheet?.kind).toBe("justSaved");
    expect(tab.get().library.items[0].note).toBe("Long thoughts"); // the phone's note came in
    tab.undoSave("a.example/1"); // SaveSheet cancel()
    tab.closeSheet();
    await settle();
    await tab.sync();
    await settle();
    expect((acc.rows.get(KEY1)?.data as { note?: string } | null)?.note).toBe("Long thoughts");
  });

  /** Instapaper with [bookmarks], also for other devices; what it was told. */
  const instapaperWith = (bookmarks: { id: number; url: string; [more: string]: unknown }[], onSave?: () => Promise<void>) => {
    const account = server.fetch;
    const told: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname;
      if (!path.startsWith("/instapaper/api")) return account(input, init);
      const at = path.slice("/instapaper/api".length);
      told.push(`${init.method ?? "GET"} ${at}`);
      if (at === "/tags") return new Response(JSON.stringify({ tags: [] }));
      if (at === "/bookmarks" && init.method === "POST" && onSave) {
        await onSave();
        const { url, title } = JSON.parse(String(init.body)) as { url: string; title: string };
        const made = { id: 100 + bookmarks.length, url, title, description: "", time: 1, archived: false, liked: false, tags: [], progress: null };
        bookmarks.push(made);
        return new Response(JSON.stringify(made));
      }
      if (at !== "/bookmarks" || (init.method ?? "GET") !== "GET") return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ bookmarks: bookmarks.map((b) => ({ title: "T", description: "", time: 1, archived: false, liked: false, tags: [], progress: null, ...b })), deleted_ids: [] }));
    });
    return told;
  };

  it("says in Settings what went wrong at Instapaper, also after that signed it out", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    storage.stores.kv.set("settings", { imports: { instapaper: { everything: true, at: 1, count: 0 } } });
    let status = 503;
    const account = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (new URL(input).pathname.startsWith("/instapaper/api") ? new Response("{}", { status }) : account(input, init)));
    const one = await openTab();
    await one.sync();
    await settle();
    expect(one.get().instapaper).not.toBeNull();
    expect(one.get().instapaperProblem).toBe("server");
    status = 401;
    await one.sync();
    await settle();
    expect(one.get().instapaper).toBeNull();
    expect(one.get().instapaperProblem).toBe("auth");
    await one.disconnectInstapaper();
    expect(one.get().instapaperProblem).toBeNull();
  });

  it("what was seen at Instapaper is the account's: the next device isn't asked, and disconnecting removes it", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    instapaperWith([{ id: 7, url: "https://a.example/7" }]);
    const one = await openTab();
    await one.sync();
    expect(one.get().instapaperImportChoice).toBe(true);
    one.chooseInstapaperImport(true);
    await one.sync();
    await settle();
    const rows = server.account("a").rows;
    expect(rows.get("ip:a.example/7")?.data).toMatchObject({ id: "7" });
    expect(rows.get("item:a.example/7")?.data).toBeTruthy();
    // Another browser, with the same account: connected through it.
    Channel.open = [];
    for (const store of Object.values(storage.stores)) store.clear();
    signedIn();
    const two = await openTab();
    await two.sync();
    await settle();
    expect(two.get().instapaper?.token).toBe("t");
    expect(two.get().instapaperImportChoice).toBe(false);
    expect(two.get().settings.imports.instapaper).toBeTruthy();
    expect(two.get().library.items.map((i) => i.url)).toEqual(["https://a.example/7"]);
    await two.disconnectInstapaper();
    await two.sync();
    await settle();
    expect([...rows.values()].filter((r) => r.key.startsWith("ip:") && r.data)).toEqual([]);
    expect(rows.get("item:a.example/7")?.data).toBeTruthy();
    expect(two.get().library.items).toHaveLength(1);
    expect(storage.stores.kv.has("instapaperForget")).toBe(false);
    expect([...storage.stores.syncRows.keys()]).toEqual(["item:a.example/7"]);
  });

  it("waits while another device has the turn with Instapaper", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    server.account("a").turn = { key: "a.other", until: Date.now() + 60_000 };
    const told = instapaperWith([]);
    const one = await openTab();
    await one.sync();
    await settle();
    expect(told).toEqual([]);
    expect(one.get().instapaperBusy).toBe(false);
    expect(one.get().syncStatus.kind).toBe("idle");
  });

  it("waits, and says so, when the account signed this browser out", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    const told = instapaperWith([]);
    server.refused.add(KEY);
    const one = await openTab();
    await one.sync();
    await settle();
    expect(told).toEqual([]);
    expect(one.get().syncStatus).toEqual({ kind: "failed", problem: "signedOut" });
    expect(one.accountFailed()).toBe(true);
  });

  it("gives the turn back when a sync with Instapaper breaks off", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    instapaperWith([]);
    const one = await openTab();
    vi.spyOn(one as unknown as { instapaperRound: () => Promise<string | null> }, "instapaperRound").mockRejectedValue(new Error("broken"));
    await one.sync();
    await settle();
    expect(server.account("a").turn).toBeNull();
  });

  it("stores what a sync took in and what it was based on in one step", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    await settle();
    const account = server.account("a");
    account.itemsVersion++;
    const data = { url: "https://a.example/1", title: "T", imageUrl: null, feedUrl: null, articleId: null, createdAt: 1, readingList: { state: "toread", addedAt: 1 }, folder: null, service: null, bookmark: null, liked: false, tags: [], note: "", highlights: [], progress: 0, sharedBy: null, unread: false };
    account.rows.set("item:a.example/1", { key: "item:a.example/1", version: account.itemsVersion, data });
    // At every moment storage has both or neither.
    const seen = new Set<string>();
    const put = storage.stores.items.set.bind(storage.stores.items);
    storage.stores.items.set = (key, value) => (setTimeout(() => seen.add(`${storage.stores.items.size} ${storage.stores.syncRows.size} ${storage.stores.kv.get("itemsVersion") as number}`)), put(key, value));
    await one.sync();
    await settle();
    expect([...seen][0]).toBe(`1 1 ${account.itemsVersion}`);
  });

  it("a sign-in to Instapaper that couldn't be stored isn't taken for signing out", async () => {
    signedIn();
    instapaperWith([]);
    const one = await openTab();
    await one.sync();
    const account = server.account("a");
    const data = account.document.data as { settings: Record<string, string> };
    const other = JSON.stringify({ token: "new", userId: 1, username: "a" });
    account.document = { version: account.document.version + 1, data: { ...data, settings: { ...data.settings, "services.instapaper.token": other } } };
    storage.full = true;
    await one.sync();
    await settle();
    expect(storage.stores.kv.get("instapaper")).toBeUndefined();
    expect((storage.stores.kv.get("syncBase") as { version: number }).version).toBeLessThan(account.document.version);
    // The page closes; storage has room again.
    storage.full = false;
    Channel.open = [];
    const two = await openTab();
    await two.sync();
    await settle();
    expect(two.get().instapaper?.token).toBe("new");
    expect(JSON.stringify((account.document.data as { settings: object }).settings)).toContain("new");
  });

  it("a link nobody asked for asks first when there is only a connected Instapaper or a hidden word", async () => {
    for (const [key, value] of [["instapaper", { token: "MY-TOKEN", userId: 1, username: "a" }], ["settings", { hiddenWords: "secret" }]] as const) {
      storage = new FakeStorage();
      storage.stores.kv.set(key, value);
      server.account("b");
      server.links.set("link", { key: "b.secret", email: "stranger@example.com" });
      const opening = openTab("/signin#token=link");
      await settle();
      const { app: one } = await import("../src/lib/app");
      expect(one.get().signInQuestion).toEqual({ email: "stranger@example.com", replaces: null, empty: false });
      one.confirmSignIn(false);
      await opening;
      expect(one.get().account).toBeNull();
      expect(server.account("b").document.data).toBeNull();
    }
  });

  /** The server does what a [method] on [path] asks, but the connection is lost before the answer, until what this gives back is called. */
  function answersLost(method: string, path: string) {
    const real = globalThis.fetch;
    let lost = false;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (lost) throw new TypeError("offline");
      const answer = await real(input, init);
      if (init.method === method && new URL(input).pathname === path) {
        lost = true;
        throw new TypeError("connection lost");
      }
      return answer;
    });
    return () => vi.stubGlobal("fetch", real);
  }

  for (const closed of [false, true]) {
    it(`Undo of a removal that arrived while its answer got lost keeps the article (${closed ? "after a restart" : "same page"})`, async () => {
      signedIn();
      let one = await openTab();
      one.saveArticle("https://x.example/1", "One", false);
      await one.sync();
      await settle();
      const back = answersLost("POST", "/account/items");
      const item = one.get().library.items[0];
      one.removeItem(item.key);
      await one.sync();
      await settle();
      expect(server.account("a").rows.get("item:x.example/1")?.data).toBeNull();
      if (closed) {
        Channel.open = [];
        one = await openTab();
      }
      one.restoreItem(item);
      await settle();
      back();
      await one.sync();
      await settle();
      expect(one.get().library.items).toHaveLength(1);
      expect(server.account("a").rows.get("item:x.example/1")?.data).toBeTruthy();
      expect([...storage.stores.syncRows.keys()].filter((k) => k.startsWith("sending:"))).toEqual([]);
    });
  }

  it("a feed added while the answer got lost, then removed, stays removed", async () => {
    signedIn();
    const one = await openTab();
    await one.sync();
    const back = answersLost("PUT", "/account/sync");
    one.importOpml(opml(A));
    await settle();
    await one.sync();
    await settle();
    expect(server.feeds("a")).toEqual([A]);
    one.removeFeed(A);
    await settle();
    back();
    await one.sync();
    await settle();
    expect(feeds(one)).toEqual([]);
    expect(server.feeds("a")).toEqual([]);
  });

  it("an account deleted on another device and made again gets this browser's library, also when the old one can't be asked about", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A));
    one.saveArticle("https://x.example/1", "X", false);
    await settle();
    await one.sync();
    server.accounts.delete("a");
    server.account("a");
    server.refused.add(KEY);
    server.links.set("link", { key: "a.new", email: ME });
    storage.stores.kv.set("signInLinkAsked", ME);
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (String(input).includes("since=999999999999999")) throw new TypeError("offline");
      return real(input, init);
    });
    Channel.open = [];
    const two = await openTab("/signin#token=link");
    await two.sync();
    await settle();
    expect(server.feeds("a")).toEqual([A]);
    expect([...server.account("a").rows.keys()]).toEqual(["item:x.example/1"]);
    expect(two.get().library.items).toHaveLength(1);
  });

  for (const syncedWhileOld of [false, true]) {
    it(`an updated browser doesn't put its default over a setting that is new to it (${syncedWhileOld ? "carried along by the version before" : "not seen before"})`, async () => {
      const [names, unread] = ["articles.newsletterSenders", "articles.newsletterUnread"];
      signedIn();
      const old = await openTab();
      await old.sync();
      await settle();
      const account = server.account("a");
      const doc = structuredClone(account.document.data) as { settings: Record<string, string> };
      const base = storage.stores.kv.get("syncBase") as { version: number; text: string; names: string[] };
      const knew = base.names.filter((name) => name !== names && name !== unread);
      const without = structuredClone(doc);
      delete without.settings[names];
      delete without.settings[unread];
      // Another device uses them.
      doc.settings[names] = "bozar.be\tBozar\t\t0";
      doc.settings[unread] = "true";
      account.document = { version: account.document.version + 1, data: doc };
      storage.stores.kv.set("syncBase", { ...base, names: knew, ...(syncedWhileOld ? { version: account.document.version, text: JSON.stringify(doc) } : { text: JSON.stringify(without) }) });
      Channel.open = [];
      const updated = await openTab();
      await updated.sync();
      await settle();
      expect(updated.get().settings.newsletterUnread).toBe(true);
      expect((account.document.data as { settings: Record<string, string> }).settings).toMatchObject({ [names]: "bozar.be\tBozar\t\t0", [unread]: "true" });
    });
  }

  it("a settings change from another device survives storage that was full for a moment", async () => {
    signedIn();
    const one = await openTab();
    one.saveArticle("https://x.example/1", "One", false);
    await one.sync();
    await settle();
    const account = server.account("a");
    const data = structuredClone(account.document.data) as { settings: Record<string, string> };
    data.settings["articles.hiddenWords"] = "football";
    account.document = { version: account.document.version + 1, data };
    storage.full = true;
    await one.sync();
    expect(one.get().syncStatus).toEqual({ kind: "failed", problem: "storage" });
    storage.full = false;
    // The next change in the library stores what the sync left waiting; then the page closes.
    one.likeItem("x.example/1", true);
    await settle();
    Channel.open = [];
    const two = await openTab();
    await two.sync();
    await settle();
    expect((account.document.data as typeof data).settings["articles.hiddenWords"]).toBe("football");
    expect(two.get().settings.hiddenWords).toBe("football");
  });

  it("an article highlighted here while Instapaper brings it in keeps its tags and like", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    storage.stores.kv.set("settings", { imports: { instapaper: { everything: true, at: 1, count: 0 } } });
    storage.stores.kv.set("instapaperSync", { cursor: "p2:1", rows: {}, user: "1" });
    const told = instapaperWith([{ id: 7, url: "https://a.example/7", tags: [{ id: 1, name: "keep" }], liked: true }]);
    const one = await openTab();
    let once = false;
    server.before = (method, path) => {
      if (method !== "POST" || path !== "/account/items" || once || !told.length) return;
      once = true;
      one.addHighlight("https://a.example/7", "T", { id: "h", quote: "q", prefix: "", suffix: "", occurrence: 0, note: "", createdAt: 5 });
    };
    await one.sync();
    await settle();
    await one.sync();
    await settle();
    expect(once).toBe(true);
    expect(server.account("a").rows.get("item:a.example/7")?.data).toMatchObject({ tags: ["keep"], liked: true });
  });

  it("a browser that slept while Instapaper was disconnected and connected again removes nothing there", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t1", userId: 1, username: "a" });
    const told = instapaperWith([7, 8, 9].map((id) => ({ id, url: `https://a.example/${id}` })));
    let a = await openTab();
    await a.sync();
    a.chooseInstapaperImport(true);
    await a.sync();
    await settle();
    expect(a.get().library.items).toHaveLength(3);
    const sleeping = storage;
    // On another device: disconnected, an article taken out of Saved, the same Instapaper user connected again.
    storage = new FakeStorage();
    signedIn();
    Channel.open = [];
    const b = await openTab();
    await b.sync();
    await settle();
    await b.disconnectInstapaper();
    await b.sync();
    b.removeItem("a.example/7");
    await settle();
    await b.sync();
    await (b as unknown as { setInstapaper(s: object): Promise<void> }).setInstapaper({ token: "t2", userId: 1, username: "a" });
    await b.sync();
    await settle();
    expect(b.get().instapaperImportChoice).toBe(true);
    storage = sleeping;
    Channel.open = [];
    a = await openTab();
    await a.sync();
    await settle();
    await a.sync();
    await settle();
    expect(told.filter((call) => !call.startsWith("GET"))).toEqual([]);
    expect(a.get().instapaperImportChoice).toBe(true);
    expect(a.get().settings.imports).toEqual({});
  });

  it("disconnecting in one tab while another sends to Instapaper leaves nothing of it in the account", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    let hold: Promise<void> | null = null;
    let release = () => {};
    const told = instapaperWith([7, 8, 9].map((id) => ({ id, url: `https://a.example/${id}` })), () => hold ?? Promise.resolve());
    const one = await openTab();
    await one.sync();
    one.chooseInstapaperImport(true);
    await one.sync();
    await settle();
    const two = await openTab();
    await settle();
    await settle();
    hold = new Promise((resolve) => (release = resolve));
    one.saveArticle("https://b.example/1", "New", false);
    await settle();
    void one.sync();
    await vi.waitFor(() => expect(told.at(-1)).toBe("POST /bookmarks"));
    await two.disconnectInstapaper();
    void two.sync();
    const notes = () => [...server.account("a").rows.values()].filter((r) => r.key.startsWith("ip:") && r.data).map((r) => r.key);
    await vi.waitFor(() => expect(notes()).toEqual([]));
    release();
    await settle();
    await settle();
    expect(notes()).toEqual([]);
    // Taken out of Saved while disconnected: it stays at Instapaper when the same user connects again.
    one.removeItem("a.example/7");
    await settle();
    await one.sync();
    await (one as unknown as { setInstapaper(s: object): Promise<void> }).setInstapaper({ token: "t2", userId: 1, username: "a" });
    await one.sync();
    await settle();
    expect(told.filter((call) => call.startsWith("DELETE"))).toEqual([]);
    expect(one.get().instapaperImportChoice).toBe(true);
  });

  it("an account made again keeps this browser's feeds when the server is too busy to say the old key is gone", async () => {
    signedIn();
    const one = await openTab();
    one.importOpml(opml(A, B));
    await settle();
    await one.sync();
    const data = structuredClone(server.account("a").document.data) as { feeds: { url: string }[] };
    server.accounts.delete("a");
    // Made again on another device, which has only B, and saved often since.
    server.account("a").document = { version: 40, data: { ...data, feeds: data.feeds.filter((f) => f.url === B) } };
    server.refused.add(KEY);
    server.links.set("link", { key: "a.new", email: ME });
    storage.stores.kv.set("signInLinkAsked", ME);
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (/since=9\d{14,}/.test(String(input)) ? new Response(null, { status: 503 }) : real(input, init)));
    Channel.open = [];
    const two = await openTab("/signin#token=link");
    await two.sync();
    await settle();
    expect(feeds(two)).toEqual([A, B]);
  });

  it("a switch that couldn't be stored wipes nothing of the old account", async () => {
    server.account("a");
    storage.stores.kv.set("account", { key: KEY, email: ME });
    storage.stores.kv.set("lastAccount", { id: "a", email: ME });
    storage.stores.kv.set("instapaper", { token: "tok", username: "me", userId: 1 });
    const one = await openTab();
    one.importOpml(opml(A));
    one.updateSettings({ hiddenWords: "sport", recipients: ["friend@example.com"] });
    await settle();
    await one.sync();
    const set = () => (server.account("a").document.data as { settings: Record<string, string> }).settings;
    const before = { ...set() };
    server.account("b");
    server.links.set("link", { key: "b.secret", email: "you@example.com" });
    const opening = openTab("/signin#token=link");
    await settle();
    const { app: two } = await import("../src/lib/app");
    storage.full = true;
    two.confirmSignIn(true);
    await opening;
    expect(two.get().accountNotice).toBe("failed");
    storage.full = false;
    await two.sync();
    await settle();
    await two.sync();
    expect(server.feeds("a")).toEqual([A]);
    expect(set()).toEqual(before);
  });

  it("a fuller text sent for an article removed at Instapaper keeps its highlights, tags and like", async () => {
    signedIn();
    storage.stores.kv.set("instapaper", { token: "t", userId: 1, username: "a" });
    // A small Instapaper: a bookmark that is removed and saved again is a new one, without highlights.
    let next = 8;
    let bookmarks = [{ id: 7, url: "https://a.example/7", title: "T", description: "", time: 1, archived: false, liked: true, tags: [{ id: 1, name: "keep" }] as { id: number; name: string }[], progress: null }];
    let deleted: number[] = [];
    const marks = new Map<number, { id: number; text: string; note: string; position: number; time: number }[]>([[7, []]]);
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname;
      if (!path.startsWith("/instapaper/api")) return server.fetch(input, init);
      const at = path.slice("/instapaper/api".length);
      const method = init.method ?? "GET";
      const ok = (v: unknown) => new Response(JSON.stringify(v));
      if (at === "/tags") return ok({ tags: [] });
      const of = /^\/bookmarks\/(\d+)\/highlights$/.exec(at);
      if (of) {
        const list = marks.get(Number(of[1]));
        if (!list) return new Response("{}", { status: 404 });
        if (method === "GET") return ok(list);
        const b = JSON.parse(String(init.body));
        const made = { id: 900 + next++, text: b.text, note: b.note ?? "", position: b.position ?? 0, time: 1 };
        list.push(made);
        return ok(made);
      }
      if (at === "/bookmarks" && method === "POST") {
        const { url } = JSON.parse(String(init.body));
        let b = bookmarks.find((x) => x.url === url);
        if (!b) {
          b = { id: next++, url, title: "T", description: "", time: 2, archived: false, liked: false, tags: [], progress: null };
          bookmarks.push(b);
          marks.set(b.id, []);
        }
        return ok(b);
      }
      if (at === "/bookmarks") return ok({ bookmarks, deleted_ids: deleted });
      return new Response("{}", { status: 500 });
    });
    const one = await openTab();
    await one.sync();
    one.chooseInstapaperImport(true);
    await one.sync();
    await settle();
    one.addHighlight("https://a.example/7", "T", { id: "h", quote: "q", prefix: "", suffix: "", occurrence: 0, note: "my note", createdAt: 5 });
    await settle();
    await one.sync();
    await settle();
    expect(marks.get(7)).toHaveLength(1);
    // Removed at Instapaper; before the next round, the open article's text is replaced by a fuller one.
    bookmarks = [];
    deleted = [7];
    marks.delete(7);
    await (one as unknown as { resendInstapaperText(k: string, c: string): Promise<void> }).resendInstapaperText("a.example/7", "<p>q and more</p>");
    one.lookAtHighlights("a.example/7");
    await one.sync();
    await settle();
    await one.sync();
    await settle();
    expect(one.get().library.items[0].highlights.map((h) => h.note)).toEqual(["my note"]);
    expect(one.get().library.items[0]).toMatchObject({ liked: true, tags: ["keep"] });
  });
});

async function mount(name: string, comp: string, props: object) {
  const { createElement, act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const mod = (await import(`../src/components/${name}.tsx`)) as Record<string, never>;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(mod[comp], props)));
  return { act, root };
}
const button = (text: string) => [...document.querySelectorAll("button")].filter((b) => b.textContent === text || b.getAttribute("aria-label") === text).at(-1)!;
const type = (el: Element, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
afterEach(() => (document.body.innerHTML = ""));

describe("what another device changed while something is open here", () => {
  it("sender page: closing it keeps the name another device gave meanwhile", async () => {
    const one = await openTab();
    const S = await import("../src/lib/newsletterSenders");
    const feedUrl = "https://content-worker.wimvdon.workers.dev/newsletters/abc/feed";
    const article = { feedUrl, id: "n1", title: "Issue", link: "https://x.example/n1", author: "News <a@news.example>", html: "", publishedAt: 1000, fetchedAt: 1000, read: false, imageUrl: null } as never;
    (one as never as { updateLibrary: (f: (l: { articles: unknown[]; feeds: unknown[] }) => unknown) => void }).updateLibrary((l) => ({ ...l, feeds: [{ url: feedUrl, title: "Newsletters", folderId: null, siteUrl: null }], articles: [article] }));
    const sender = S.senderList([], one.get().library.articles, feedUrl)[0];
    expect(sender).toBeTruthy();
    const { act, root } = await mount("Dialogs", "SenderPageDialog", {});
    await act(async () => one.openSenderPage(sender));
    await act(async () => one.editSenders((r) => S.renamedSender(r, sender.key, "From phone")));
    expect(S.decodeSenders(one.get().settings.newsletterSenders)[0]?.name).toBe("From phone"); // it did come in
    await act(async () => button("Done").click()); // nothing typed
    expect(S.decodeSenders(one.get().settings.newsletterSenders)[0]?.name).toBe("From phone");
    await act(async () => root.unmount());
  });

  it("highlight dialog: Save without a change keeps the note another device gave", async () => {
    const one = await openTab();
    one.addHighlight("https://x.example/1", "One", { id: "h", quote: "some words", prefix: "", suffix: "", occurrence: 0, note: "", createdAt: 1 } as never);
    const item = one.get().library.items[0];
    const { itemArticle } = await import("../src/lib/saved");
    const { act, root } = await mount("ArticleView", "ArticleView", { article: { ...itemArticle(item, one.get().library), html: "<p>some words</p>" }, onBack() {}, onMessage() {} });
    await act(async () => [...document.querySelectorAll("button")].find((b) => /1 highlight/i.test(b.textContent ?? ""))!.click());
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("some words"))!.click());
    await act(async () => one.setHighlightNote(item.key, "h", "From phone"));
    await act(async () => button("Save").click());
    expect(one.get().library.items[0].highlights[0].note).toBe("From phone");
    await act(async () => root.unmount());
  });

  it("reading place: an article left open here doesn't undo how far another device read", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(2000);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1000);
    const one = await openTab();
    one.saveArticle("https://x.example/1", "One", false);
    const key = one.get().library.items[0].key;
    one.setProgress(key, 0.2);
    one.storedText = async () => "<p>text</p>";
    const { itemArticle } = await import("../src/lib/saved");
    const { act, root } = await mount("ArticleView", "ArticleView", { article: itemArticle(one.get().library.items[0], one.get().library), onBack() {}, onMessage() {} });
    await act(async () => settle());
    await act(async () => one.setProgress(key, 0.8)); // comes in from the phone
    await act(async () => root.unmount()); // closed here, not scrolled
    vi.restoreAllMocks();
    expect(one.get().library.items[0].progress).toBe(0.8);
  });

  it("tag dialog: a new icon doesn't undo the name another device gave", async () => {
    const one = await openTab();
    const id = one.addFolder("Tech", "folder");
    const { act, root } = await mount("Dialogs", "FolderDialog", { folder: one.get().library.folders[0], onClose() {} });
    await act(async () => one.updateFolder(id, "Technology", "folder"));
    await act(async () => button("Save").click());
    expect(one.get().library.folders[0].title).toBe("Technology");
    await act(async () => root.unmount());
  });

  it("hidden words: Save keeps the word another device added", async () => {
    const one = await openTab();
    const { act, root } = await mount("HiddenWords", "HiddenWordsRow", {});
    await act(async () => document.querySelector("button")!.click());
    await act(async () => one.updateSettings({ hiddenWords: "phone" }));
    await act(async () => type(document.querySelector("input")!, "web"));
    await act(async () => button("Save").click());
    expect(one.get().settings.hiddenWords.split("\n").sort()).toEqual(["phone", "web"]);
    await act(async () => root.unmount());
  });
});

describe("addresses, notifications and imports", () => {
  it("more tags than an account can have addresses: No tag and the first ones still get theirs", async () => {
    signedIn();
    const list: { code: string; tagHash: string | null }[] = [];
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (new URL(input).pathname !== "/account/newsletters") return real(input, init);
      if ((init.method ?? "GET") === "GET") return new Response(JSON.stringify({ addresses: list }), { status: 200 });
      if (list.length >= 3) return new Response("Too many addresses", { status: 409 });
      const code = String(list.length).padStart(12, "a");
      const made = { code, tagHash: JSON.parse(init.body as string).tagHash, address: `content+${code}@in.example`, feedUrl: `https://w.example/newsletters/${code}/${"0".repeat(32)}`, createdAt: Date.now(), oldUntil: null };
      list.push(made);
      return new Response(JSON.stringify(made), { status: 201 });
    });
    const app = await openTab();
    for (let i = 0; i < 5; i++) app.addFolder(`Tag ${i}`, "folder");
    await settle();
    await app.sync();
    expect(list.some((a) => a.tagHash === null)).toBe(true);
    expect(await app.newsletterAddresses()).toHaveLength(3);
    expect(app.get().library.feeds).toHaveLength(3);
  });

  it("deleting the account's data turns off its notifications in this browser", async () => {
    signedIn();
    let sub: object | null = { endpoint: "https://push.example/1", unsubscribe: async () => ((sub = null), true) };
    const registration = { pushManager: { getSubscription: async () => sub } };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { addEventListener() {}, getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration) } });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", { permission: "granted" });
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (init.method === "DELETE" && new URL(input).pathname === "/account" ? new Response(null, { status: 204 }) : real(input, init)));
    try {
      const app = await openTab();
      await settle();
      expect(await app.notificationsOn()).toBe(true);
      expect(await app.deleteAccountData()).toBe(true);
      await settle();
      expect(await app.notificationsOn()).toBe(false);
    } finally {
      delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    }
  });

  it("a feed's name from an imported file stays, as one given here", async () => {
    const one = await openTab();
    one.importOpml(`<opml><body><outline text="My name" xmlUrl="${A}"/><outline text="${B}" xmlUrl="${B}"/></body></opml>`);
    expect(one.get().library.feeds.map((f) => !!f.renamed)).toEqual([true, false]);
  });
});

describe("notifications in the web app", () => {
  let sub: object | null;
  const install = (on: boolean) => {
    const make = () => ({ endpoint: "https://push.example/1", unsubscribe: async () => ((sub = null), true) });
    sub = on ? make() : null;
    const registration = { pushManager: { getSubscription: async () => sub, subscribe: async () => (sub = make()) } };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { addEventListener() {}, getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration) } });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
  };
  afterEach(() => { delete (navigator as unknown as Record<string, unknown>).serviceWorker; });

  it("get this browser's address to the server again after signing in again", async () => {
    install(true); signedIn();
    const one = await openTab();
    server.refused.add(KEY);
    await one.sync();
    expect(one.get().syncStatus).toMatchObject({ problem: "signedOut" });
    await one.sendEmailLink(ME);
    server.links.set("t", { key: "a.new", email: ME });
    const two = await openTab("/signin#token=t");
    await settle(); await two.sync(); await settle();
    const three = await openTab(); await settle();
    expect(three.get().account?.key).toBe("a.new");
    const on = await three.notificationsOn();
    const told = server.calls.filter((c) => c.includes("/account/push"));
    expect(on).toBe(true);
    expect(told.length).toBeGreaterThan(0);
  });

  it("stay off when the server could not be told", async () => {
    install(false); signedIn();
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const p = new URL(input).pathname;
      if (p === "/account/push/key") return new Response(JSON.stringify({ publicKey: "BNxDkb73QhMVGb40MyiJtum9jpTaOHqeEmpxRWuVRvHiF-0dKAJarvVQxJoM6AUVeopOE4rOKo859OK-wcTK8Sk" }));
      if (p === "/account/push") throw new Error("offline");
      return real(input, init);
    });
    const one = await openTab();
    const r = await one.turnOnNotifications();
    const on = await one.notificationsOn();
    expect(r).toBe("failed");
    expect(on).toBe(false);
  });
});

it("typed address and 'sent' message survive the minute's sync while signed out there", async () => {
  signedIn();
  const one = await openTab();
  server.refused.add(KEY);
  await one.sync();
  await settle();
  const { act, root } = await mount("Dialogs", "SettingsDialog", { open: true, onOpenChange() {}, onManageFeeds() {}, onManageTopics() {}, onMessage() {} });
  await act(async () => [...document.querySelectorAll("button")].find((b) => /Account/i.test(b.textContent ?? ""))!.click());
  const input = () => document.querySelector<HTMLInputElement>("#account-email");
  expect(input()).toBeTruthy();
  await act(async () => type(input()!, "me@exam"));
  expect(input()!.value).toBe("me@exam");
  const real = server.fetch;
  let called = 0;
  vi.stubGlobal("fetch", async (...a: any[]) => { called++; await new Promise((r) => setTimeout(r, 150)); return (real as any)(...a); });
  let p: Promise<void>;
  await act(async () => { p = one.sync(); await new Promise((r) => setTimeout(r, 40)); });
  const during = [one.get().syncStatus.kind, input() ? "form" : "no form"];
  await act(async () => { await p; });
  const after = [called, one.get().syncStatus.kind, input()?.value];
  await act(async () => root.unmount());
  expect([during, after]).toEqual([["failed", "form"], [1, "failed", "me@exam"]]);
});

describe("saved newsletters", () => {
  const code = "k7q2m9abcdef";
  const feed = `https://w.example/newsletters/${code}/${"0".repeat(32)}`;
  const link = `https://w.example/newsletters/${code}/e/${"1".repeat(16)}/${"2".repeat(32)}`;
  const text = `<p>${"word ".repeat(500)}THE END</p>`;

  async function withNewsletter(html = text, savedAt = 20) {
    const { addFeed, addFolder, mergeFeed, newFeed } = await import("../src/lib/library");
    const { saveLink } = await import("../src/lib/saved");
    const app = await openTab();
    const change = (app as unknown as { updateLibrary: (run: (lib: Library) => Library) => void }).updateLibrary.bind(app);
    change((lib) => {
      const tagged = addFeed(addFolder(lib, { id: "t1", title: "News", icon: "folder" }), { ...newFeed(feed, "Newsletters"), folderId: "t1" });
      const filled = mergeFeed(tagged, feed, { title: "Newsletters", siteUrl: null, items: [{ id: "1", title: "Letter", link, author: null, html, publishedAt: 5, imageUrl: null }] }, 10);
      return saveLink(filled, link, "Letter", savedAt)[0];
    });
    return app;
  }

  it("have their text in the account before their tag and its emails go", async () => {
    signedIn();
    const app = await withNewsletter();
    const key = app.get().library.items[0].key;
    expect(await app.removeFolder("t1")).toBe(true);
    expect(app.get().library.feeds).toHaveLength(0);
    expect(app.get().library.items).toHaveLength(1);
    expect(await app.storedText(key)).toBe(text);
    await settle();
    expect(server.calls.indexOf("POST /account/texts")).toBeLessThan(server.calls.indexOf("DELETE /account/newsletters"));
  });

  it("have their text in the account soon after they are saved, for a device without the email", async () => {
    signedIn();
    const app = await withNewsletter(text, Date.now());
    const key = app.get().library.items[0].key;
    await app.sync();
    await settle();
    expect(await app.storedText(key)).toBe(text);
  });

  it("stay readable here when the account's data are deleted, also once their tag is gone", async () => {
    signedIn();
    const app = await withNewsletter();
    const real = server.fetch;
    expect(await app.removeFolder("t1")).toBe(true);
    let gone = false;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (init.method === "DELETE" && new URL(input).pathname === "/account") gone = true;
      return gone ? new Response(null, { status: init.method === "DELETE" ? 204 : 404 }) : real(input, init);
    });
    expect(await app.deleteAccountData()).toBe(true);
    expect(await app.articleText(link)).toBe(text);
  });

  it("don't keep the account's data from being deleted when it takes no more questions for a moment", async () => {
    signedIn();
    const app = await withNewsletter();
    const real = server.fetch;
    expect(await app.removeFolder("t1")).toBe(true);
    let [refused, gone] = [0, false];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname;
      if (path === "/account/texts" && refused++ < 2) return new Response(null, { status: 429 });
      if (init.method === "DELETE" && path === "/account") gone = true;
      return gone ? new Response(null, { status: init.method === "DELETE" ? 204 : 404 }) : real(input, init);
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const deleted = app.deleteAccountData();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await deleted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    expect(refused).toBeGreaterThan(2);
    expect(await app.articleText(link)).toBe(text);
  });

  it("replace a shorter text stored before their tag goes", async () => {
    signedIn();
    const app = await withNewsletter();
    const key = app.get().library.items[0].key;
    await app.storeText(key, text.replace("THE END", ""));
    expect(await app.removeFolder("t1")).toBe(true);
    expect(await app.storedText(key)).toBe(text);
  });

  it("saved on another device have their email loaded before their tag goes, whole", async () => {
    signedIn();
    const app = await withNewsletter();
    const key = app.get().library.items[0].key;
    (app as unknown as { updateLibrary: (run: (lib: Library) => Library) => void }).updateLibrary((lib) => ({ ...lib, articles: [] }));
    const real = server.fetch;
    let page: () => Response = () => new Response("", { status: 500 });
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (new URL(input).searchParams.get("url") === link ? page() : real(input, init)));
    expect(await app.removeFolder("t1")).toBe(false);
    page = () => new Response(`<!doctype html><html><head><title>Letter</title></head><body>${text}</body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    expect(await app.articleText(link)).toBe(text);
    expect(await app.removeFolder("t1")).toBe(true);
    expect(await app.storedText(key)).toBe(text);
  });

  /** Another device removes the tag, and with it the address and its emails. */
  function removedElsewhere() {
    const account = server.account("a");
    const doc = account.document.data as { folders: unknown[]; feeds: unknown[] };
    account.document = { version: account.document.version + 1, data: { ...doc, folders: [], feeds: [] } };
  }

  /** The email's page answers with `page`. */
  function pageOf(page: () => Response) {
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (new URL(input).searchParams.get("url") === link ? page() : real(input, init)));
  }

  it("longer than what is kept here go to the account whole, or as they are here once the email is gone", async () => {
    signedIn();
    const long = `<p>${"word ".repeat(60_000)}THE END</p>`;
    const app = await withNewsletter(long);
    const key = app.get().library.items[0].key;
    pageOf(() => new Response(`<html><body>${long}</body></html>`, { headers: { "Content-Type": "text/html" } }));
    expect(await app.removeFolder("t1")).toBe(true);
    expect((await app.storedText(key))!.length).toBe(long.length);

    storage.stores.kv.delete("library");
    server.texts.clear();
    vi.stubGlobal("fetch", server.fetch);
    const later = await withNewsletter(long);
    pageOf(() => new Response("", { status: 404 }));
    expect(await later.removeFolder("t1")).toBe(true);
    expect((await later.storedText(later.get().library.items[0].key))!.length).toBe(200_000);
  });

  it("keep their text when another device removed their tag", async () => {
    signedIn();
    const app = await withNewsletter();
    await app.sync();
    removedElsewhere();
    await app.sync();
    expect(app.get().syncStatus.kind).toBe("idle");
    expect(app.get().library.feeds).toHaveLength(0);
    expect(app.get().library.articles).toHaveLength(0);
    expect(await app.storedText(app.get().library.items[0].key)).toBe(text);
  });

  it("keep their text in this browser when the account doesn't take it", async () => {
    signedIn();
    const app = await withNewsletter();
    await app.sync();
    removedElsewhere();
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (new URL(input).pathname === "/account/texts" ? new Response("", { status: 507 }) : real(input, init)));
    await app.sync();
    expect(app.get().syncStatus.kind).toBe("idle");
    expect(app.get().library.feeds).toHaveLength(0);
    expect(await app.articleText(link)).toBe(text);
    // Articles that can be loaded again make room for others; this text can't be.
    const { keep } = await import("../src/lib/fullArticleStore");
    for (let i = 0; i < 120; i++) await keep(`https://e.com/${i}`, "x");
    expect(await app.articleText(link)).toBe(text);
  });

  it("keep their email while neither the account nor this browser can store the text", async () => {
    signedIn();
    const app = await withNewsletter();
    await app.sync();
    removedElsewhere();
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => (new URL(input).pathname === "/account/texts" ? new Response("", { status: 507 }) : real(input, init)));
    storage.full = true;
    await app.sync();
    storage.full = false;
    expect(app.get().library.articles).toHaveLength(1);
    expect(app.get().syncStatus.kind).toBe("failed");
  });

  it("have their text in the account before an address without a tag goes", async () => {
    signedIn();
    const app = await withNewsletter();
    (app as unknown as { updateLibrary: (run: (lib: Library) => Library) => void }).updateLibrary((lib) => ({ ...lib, feeds: [], folders: [], articles: [] }));
    const real = server.fetch;
    const old = { code, tagHash: "0".repeat(64), address: `content+${code}@in.example`, feedUrl: feed, createdAt: 1, oldUntil: null };
    let page: () => Response = () => new Response("", { status: 500 });
    const deleted: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      if (url.searchParams.get("url") === link) return page();
      if (url.pathname !== "/account/newsletters") return real(input, init);
      if (init.method === "DELETE") deleted.push(url.search);
      return Response.json({ addresses: deleted.length ? [] : [old] });
    });
    await app.sync();
    expect(deleted).toHaveLength(0);
    page = () => new Response(`<html><body>${text}</body></html>`, { headers: { "Content-Type": "text/html" } });
    (app as unknown as { newsletterFailed: null }).newsletterFailed = null;
    await app.sync();
    expect(deleted).toHaveLength(1);
    expect(await app.storedText(app.get().library.items[0].key)).toBe(text);
  });

  it("keep their tag when their text can't be stored", async () => {
    signedIn();
    const app = await withNewsletter();
    const said: string[] = [];
    app.onMessage((message) => said.push(message));
    const real = server.fetch;
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (new URL(input).pathname === "/account/texts") throw new Error("offline");
      return real(input, init);
    });
    expect(await app.removeFolder("t1")).toBe(false);
    expect(app.get().library.folders.map((f) => f.title)).toEqual(["News"]);
    expect(app.get().library.feeds).toHaveLength(1);
    expect(said.join()).toContain("News wasn’t removed");
    expect(server.calls).not.toContain("DELETE /account/newsletters");
  });
});

it("Escape in a dialog ends the typing first, then closes it", async () => {
  await openTab();
  const { createElement, act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { Dialog } = await import("../src/components/ui/dialog");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let closed = 0;
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(Dialog, { open: true, onOpenChange: () => closed++, title: "Note", closeLabel: "Close" } as never, createElement("textarea", { defaultValue: "" }))));
  const field = document.querySelector("textarea")!;
  const escape = () => act(async () => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  await act(async () => (field.focus(), type(field, "A long thought")));
  await escape();
  expect(closed).toBe(0);
  await escape();
  expect(closed).toBe(1);
  await act(async () => root.unmount());
});

describe("an article removed after its tag was renamed or removed, while another device was off", () => {
  const U = "https://site.example/story";
  const saved = (app: App) => app.get().library.items.filter((i) => i.readingList).map((i) => i.url);
  /** Two devices with two articles tagged Work, both in sync. */
  async function twoDevices() {
    signedIn();
    const one = await openTab();
    one.addFolder("Work", "folder");
    for (const u of [U, U + "2"]) one.saveArticle(u, "Story", false);
    await settle();
    for (const i of one.get().library.items) one.restoreItem({ ...i, tags: ["Work"] });
    await settle();
    await one.sync();
    await settle();
    storage = new FakeStorage();
    signedIn("a.two");
    Channel.open = [];
    const two = await openTab();
    await two.sync();
    await settle();
    expect(saved(two)).toHaveLength(2);
    const retag = async (app: App, how: string) => {
      const id = app.get().library.folders[0].id;
      if (how === "renamed") app.updateFolder(id, "Job", null);
      else await app.removeFolder(id);
      await settle();
    };
    return { one, two, key: one.get().library.items.find((i) => i.url === U)!.key, retag };
  }

  for (const how of ["renamed", "removed"]) {
    for (const first of ["tag", "article"]) {
      it(`stays removed (tag ${how}, ${first} first)`, async () => {
        const { one, two, key, retag } = await twoDevices();
        if (first === "tag") await retag(one, how);
        else one.removeItem(key);
        await settle();
        await one.sync();
        if (first === "tag") one.removeItem(key);
        else await retag(one, how);
        await settle();
        await one.sync();
        await two.sync();
        await settle();
        await one.sync();
        expect([saved(one), saved(two)]).toEqual([[U + "2"], [U + "2"]]);
      });
    }
    it(`stays removed when the other device ${how} the tag`, async () => {
      const { one, two, key, retag } = await twoDevices();
      two.removeItem(key);
      await settle();
      await retag(one, how);
      await one.sync();
      await two.sync();
      await one.sync();
      expect([saved(one), saved(two)]).toEqual([[U + "2"], [U + "2"]]);
    });
  }

  for (const how of ["renamed", "removed"]) {
    it(`comes back when the other device moved it to another tag (${how})`, async () => {
      const { one, two, key, retag } = await twoDevices();
      two.addFolder("Home", "folder");
      two.restoreItem({ ...two.get().library.items.find((i) => i.key === key)!, tags: ["Home"] });
      await settle();
      await retag(one, how);
      one.removeItem(key);
      await settle();
      await one.sync();
      await two.sync();
      await one.sync();
      expect(saved(one).sort()).toEqual([U, U + "2"]);
      expect(one.get().library.items.find((i) => i.key === key)!.tags).toEqual(["Home"]);
    });
  }

  it("comes back with a note written on the other device", async () => {
    const { one, two, key, retag } = await twoDevices();
    two.restoreItem({ ...two.get().library.items.find((i) => i.key === key)!, note: "Keep this" });
    await settle();
    await retag(one, "renamed");
    one.removeItem(key);
    await settle();
    await one.sync();
    await two.sync();
    await one.sync();
    expect(saved(one).sort()).toEqual([U, U + "2"]);
    expect(one.get().library.items.find((i) => i.key === key)).toMatchObject({ note: "Keep this", tags: ["Job"] });
  });
});
