/**
 * Whole web apps (src/lib/app.ts) in made-up browsers: several tabs, two Content accounts, two
 * Instapaper users for each, storage that is full, pages that close halfway. Used by fuzz.test.ts.
 */
import { vi } from "vitest";
import { keyOfLink } from "../src/lib/items";
import { FakeServer, FakeStorage } from "./fakeBrowser";
import { FakeInstapaper, random } from "./syncSimulator";

type App = (typeof import("../src/lib/app"))["app"];
type Kind = "a" | "b";

/** The page's own setTimeout is a fake (fakeTimers). */
const realSetTimeout = globalThis.setTimeout;
const rest = (ms = 0) => new Promise((go) => realSetTimeout(go, ms));

/** The tabs of one browser tell each other of changes. */
export class Channel {
  static open: Channel[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor() {
    Channel.open.push(this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.open) if (other !== this) setTimeout(() => other.onmessage?.({ data }));
  }
}

/** One browser with a storage, its tabs, and the accounts it signs in to. */
class Browser {
  storage = new FakeStorage();
  tabs: Tab[] = [];
  account: Kind = "a";
  channels: Channel[] = [];
  locks = new Map<string, Promise<unknown>>();
}
interface Tab {
  app: App;
  /** A closed page: nothing it still waits for ever comes. */
  closed: boolean;
  close: () => void;
}

export class Store {
  now = Date.now();
  server = new FakeServer();
  instapapers = new Map<string, FakeInstapaper>();
  browsers: Browser[];
  failures: string[] = [];
  log: string[] = [];
  /** Per account: links saved there and never removed. */
  kept: Record<Kind, Set<string>> = { a: new Set(), b: new Set() };
  removed: Record<Kind, Set<string>> = { a: new Set(), b: new Set() };
  edited = new Set<string>();
  /** Accounts whose Instapaper was disconnected or changed somewhere: what stays there then isn't kept in step any more (docs/instapaper.md). */
  loose = new Set<Kind>();
  offline = 0;
  /** After this many calls, this happens, whatever is waiting. */
  trap: { in: number; run: () => void } | null = null;
  private n = 0;

  readonly next: () => number;

  constructor(next: () => number, browsers: number) {
    this.next = next;
    this.browsers = Array.from({ length: browsers }, () => new Browser());
    this.server.account("a");
    this.server.account("b");
    this.server.before = async () => this.call();
  }

  /** Every sign-in has a key of its own, as at the real server: turns with Instapaper go by it. */
  private keys = 0;
  private keyFor = (kind: Kind) => `${kind}.secret${++this.keys}`;

  /** Every browser signed in to account a, with its first page open. */
  async signIn(instapaper?: { token: string; username: string }) {
    for (const b of this.browsers) {
      b.storage.stores.kv.set("account", { key: this.keyFor("a"), email: "a@example.com" });
      b.storage.stores.kv.set("lastAccount", { id: "a", email: "a@example.com" });
      if (instapaper) {
        b.storage.stores.kv.set("instapaper", instapaper);
        b.storage.stores.kv.set("settings", { imports: { instapaper: { at: 1, count: 0, everything: true } } });
      }
      await this.open(b);
    }
  }

  int = (n: number) => Math.floor(this.next() * n);
  pick = <T>(list: readonly T[]): T => list[this.int(list.length)];

  private async call() {
    if (this.trap && this.trap.in-- <= 0) {
      const { run } = this.trap;
      this.trap = null;
      run();
    }
    await rest();
    if (this.offline > 0) {
      this.offline--;
      throw new Error("offline");
    }
  }

  insta(user: string): FakeInstapaper {
    if (!this.instapapers.has(user)) this.instapapers.set(user, new FakeInstapaper(() => Date.now()));
    return this.instapapers.get(user)!;
  }

  fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    if (!url.pathname.startsWith("/instapaper")) return this.server.fetch(input, init);
    await this.call();
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    if (url.pathname === "/instapaper/token") return json({ access_token: `tok.${body.code}`, user: { id: Number(body.code), username: `user${body.code}` } });
    if (!url.pathname.startsWith("/instapaper/api")) return json(null, 502);
    const insta = this.insta(new Headers(init.headers).get("Authorization")!.split(".")[1]);
    const [, what, id, verb] = url.pathname.slice("/instapaper/api".length).split("/");
    const mark = insta.marks.get(Number(id));
    if (what === "tags") return json({ tags: [...insta.tagIds.values()] });
    if (what === "folders") return json({ folders: [] });
    if (what === "highlights") {
      for (const m of insta.marks.values()) m.highlights = m.highlights.filter((h) => h.id !== Number(id));
      return json({});
    }
    if (what === "bookmarks" && !id) {
      if (method === "POST") return json(insta.bookmark(insta.save(body.url, body.title, body.archived ?? false)));
      return json(insta.changes(Number(url.searchParams.get("since")), Number(url.searchParams.get("offset")), 500));
    }
    if (!mark) return json(null, 404);
    if (verb === "highlights") return json(method === "GET" ? mark.highlights : insta.highlight(mark, body.text, body.note ?? "", body.position ?? 0));
    if (verb === "tags") {
      const off = new Set([...insta.tagIds.values()].filter((t) => body.remove_tags.some((r: { id: number }) => r.id === t.id)).map((t) => t.name));
      mark.tags = [...new Set([...mark.tags.filter((t) => !off.has(t)), ...body.add_tags.map((t: { name: string }) => t.name)])];
    } else if (verb === "move") mark.archived = body.section === "archive";
    else if (verb === "like") mark.liked = method === "POST";
    else if (method === "DELETE") return insta.delete(mark.id), json({});
    else {
      if (body.title) mark.title = body.title;
      if (body.progress) mark.progress = body.progress;
    }
    return json(insta.bookmark(insta.touch(mark)));
  };

  async open(b: Browser, path = "/"): Promise<Tab> {
    history.replaceState(null, "", path);
    vi.resetModules();
    const tab = { closed: false } as Tab;
    const real = b.storage.module();
    const dead = new Promise<never>(() => undefined);
    const guard = <A extends unknown[], R>(f: (...args: A) => Promise<R>) => (...args: A): Promise<R> => (tab.closed ? dead : f(...args).then((r) => (tab.closed ? dead : r)));
    vi.doMock("../src/lib/storage", () => ({ ...real, db: guard(real.db), load: guard(real.load), save: guard(real.save), remove: guard(real.remove), removeAll: guard(real.removeAll) }));
    // A closed page lets go of its locks.
    const closing = new Promise<void>((go) => (tab.close = () => ((tab.closed = true), this.endTurn(b, tab), go())));
    vi.doMock("../src/lib/tabs", () => ({
      locked: (name: string, job: () => Promise<unknown>) => {
        const before = b.locks.get(name) ?? Promise.resolve();
        const run = before.then(() => (tab.closed ? dead : job()));
        // Also one that closes while it waits: whoever had the lock before it still has it.
        b.locks.set(name, before.then(() => Promise.race([run.catch(() => undefined), closing])));
        return run;
      },
    }));
    Channel.open = b.channels;
    const { app } = await import("../src/lib/app");
    tab.app = app;
    b.tabs.push(tab);
    const ready = app.init();
    b.channels = Channel.open;
    for (let i = 0; i < 400; i++) {
      if (app.get().signInQuestion) app.confirmSignIn(true);
      if (await Promise.race([ready.then(() => true), rest(1).then(() => false)])) break;
      if (i === 399) this.failures.push("a page never finished opening");
    }
    return tab;
  }

  /** A closed page can't end its turn with Instapaper: the 90 seconds the others then wait are skipped. */
  private endTurn(b: Browser, tab: Tab) {
    const key = tab.app?.get().account?.key;
    if (b.tabs.some((t) => t !== tab && t.app.get().account?.key === key)) return;
    for (const account of this.server.accounts.values()) if (account.turn?.key === key) account.turn = null;
  }

  /** Closed: what it hadn't stored or sent is gone, and that's fine. */
  close(b: Browser, tab: Tab) {
    tab.close();
    b.tabs = b.tabs.filter((t) => t !== tab);
    this.forgive();
  }

  /** Only what reached a storage or the account must stay. */
  private forgive() {
    for (const kind of ["a", "b"] as const) {
      for (const url of this.kept[kind]) if (!this.somewhere(kind, url)) this.kept[kind].delete(url);
      for (const url of this.removed[kind]) if (this.somewhere(kind, url)) this.removed[kind].delete(url);
    }
  }

  private somewhere(kind: Kind, url: string): boolean {
    const row = this.server.account(kind).rows.get(`item:${keyOfLink(url)}`);
    return !!(row?.data as { readingList?: unknown } | undefined)?.readingList || this.browsers.some((b) => b.account === kind && b.storage.stores.items.has(keyOfLink(url)!));
  }

  async act(b: Browser) {
    const tab = this.pick(b.tabs);
    const { app } = tab;
    const kind = b.account;
    if (app.get().account?.key[0] !== kind) return;
    const items = app.get().library.items.filter((i) => i.readingList);
    const item = items.length ? this.pick(items) : null;
    const r = this.int(20);
    const say = (what: string) => this.log.push(`browser ${this.browsers.indexOf(b)} tab ${b.tabs.indexOf(tab)} (${kind}): ${what}`);
    /** An edit beats a removal elsewhere: then it may stay. */
    const edit = (what: string) => (say(`${what} ${item!.url}`), this.removed[kind].delete(item!.url), this.edited.add(item!.url));
    if (r < 6) {
      const url = `https://site.example/${kind}/${this.n++}`;
      say(`save ${url}`);
      app.saveArticle(url, `Story ${url}`, false);
      this.kept[kind].add(url);
    } else if (r < 7 && item) {
      say(`remove ${item.url}`);
      app.removeItem(item.key);
      this.kept[kind].delete(item.url);
      // Edited in another tab or browser that may not have sent it yet: that edit may win.
      if (!this.edited.has(item.url)) this.removed[kind].add(item.url);
    } else if (r < 8 && item) {
      edit("archive");
      app.archiveItem(item.key, item.readingList!.state !== "archived");
    } else if (r < 9 && item) {
      edit("like");
      app.likeItem(item.key, !item.liked);
    } else if (r < 11 && item) {
      edit("highlight");
      app.addHighlight(item.url, item.title, { id: crypto.randomUUID(), quote: `${kind} passage ${this.n++}`, prefix: "", suffix: "", occurrence: 0, note: "", createdAt: Date.now() });
    } else if (r < 12) {
      say("a feed");
      app.importOpml(`<opml><body><outline type="rss" text="${kind}" xmlUrl="https://feed.example/${kind}/${this.n++}"/></body></opml>`);
    } else if (r < 14) {
      say("sync");
      const running = app.sync();
      if (this.next() < 0.7) await Promise.race([running, rest(500)]);
    } else if (r < 15) {
      say("another tab");
      if (b.tabs.length < 2) await this.open(b);
    } else if (r < 16) {
      say("a tab closes");
      this.close(b, tab);
      await this.open(b);
    } else if (r < 17) {
      const calls = this.int(6);
      say(`a tab closes after ${calls} calls`);
      this.trap = { in: calls, run: () => this.close(b, tab) };
      await Promise.race([app.sync(), rest(60)]);
      this.trap = null;
      if (b.tabs.length === 0) await this.open(b);
    } else if (r < 18) {
      say("storage full");
      b.storage.full = true;
      app.saveArticle(`https://site.example/${kind}/${this.n++}`, "While full", false);
      await Promise.race([app.sync(), rest(60)]);
      b.storage.full = false;
    } else if (r < 19) {
      const user = this.userOf(app);
      say(user ? `disconnect Instapaper ${user}` : "connect Instapaper");
      this.loose.add(kind);
      if (user && this.next() < 0.4) await app.disconnectInstapaper();
      else if (!user) await this.connect(b, kind);
    } else await this.switch(b);
    if (app.get().instapaperImportChoice) {
      this.log.push("  import");
      this.import(app, kind);
    }
  }

  /** "Import everything" brings back what is still there. */
  import(app: App, kind: Kind) {
    const user = this.userOf(app);
    if (user) for (const m of this.insta(user).marks.values()) this.removed[kind].delete(m.url);
    app.chooseInstapaperImport(true);
  }

  private userOf = (app: App) => app.get().instapaper?.token.split(".")[1] ?? null;

  /** Instapaper users 10 and 11 are account a's, 20 and 21 b's. */
  private async connect(b: Browser, kind: Kind) {
    const user = (kind === "a" ? 10 : 20) + this.int(2);
    sessionStorage.setItem("instapaper-sign-in-state", "s");
    const tab = await this.open(b, `/instapaper/callback?code=${user}&state=s`);
    this.log.push(`  connected ${tab.app.get().instapaper?.token} ${tab.app.get().instapaperNotice}`);
    for (let i = 0; i < 40 && !tab.app.get().instapaperImportChoice; i++) await rest(1);
    if (tab.app.get().instapaperImportChoice) this.import(tab.app, kind);
  }

  /** Another account signs in, while a sync of the first may be waiting for any answer. */
  private async switch(b: Browser) {
    const to: Kind = b.account === "a" ? "b" : "a";
    this.loose.add("a").add("b");
    const old = this.pick(b.tabs);
    const wait = this.int(8);
    this.log.push(`browser ${this.browsers.indexOf(b)}: to account ${to} after ${wait} calls`);
    if (this.next() < 0.5) await Promise.race([old.app.sync(), rest(100)]);
    const reached = new Promise<void>((go) => (this.trap = { in: wait, run: go }));
    void old.app.sync();
    await Promise.race([reached, rest(60)]);
    this.trap = null;
    const others = b.tabs;
    b.tabs = [];
    this.server.links.set(`to-${to}`, { key: this.keyFor(to), email: `${to}@example.com` });
    const tab = await this.open(b, `/signin#token=to-${to}`);
    if (tab.app.get().account?.key[0] === to) {
      // What this browser hadn't sent stayed with the old account's library here, which is gone.
      b.account = to;
      // The other tabs load again; what they still wait for may come first.
      if (this.next() < 0.5) await rest(5);
      others.forEach((t) => t.close());
      this.forgive();
    } else b.tabs = [...others, ...b.tabs];
  }

  async settle() {
    this.offline = 0;
    this.trap = null;
    await rest(30);
    // Turns of pages that closed in the middle of one: the 90 seconds the others then wait are skipped.
    const busy = new Set(this.browsers.flatMap((b) => b.tabs.filter((t) => t.app.get().instapaperBusy).map((t) => t.app.get().account?.key)));
    for (const account of this.server.accounts.values()) if (account.turn && !busy.has(account.turn.key)) account.turn = null;
    for (let round = 0; round < 4; round++)
      for (const b of this.browsers) for (const { app } of b.tabs) {
        if (!(await Promise.race([app.sync().then(() => true), rest(3000).then(() => false)]))) this.failures.push("a sync never ends");
        if (app.get().instapaperImportChoice) this.import(app, b.account);
        await rest(15);
      }
    this.check();
  }

  private check() {
    const fail = (text: string) => this.failures.push(text);
    for (const b of this.browsers) {
      const other = b.account === "a" ? "/b/" : "/a/";
      const held = JSON.stringify(Object.values(b.storage.stores).map((m) => [...m]));
      if (held.includes(`site.example${other}`) || held.includes(`feed.example${other}`)) fail(`account ${other}'s things are in ${b.account}'s browser storage`);
      const want = [...this.server.account(b.account).rows.values()].filter((r) => r.key.startsWith("item:") && (r.data as { readingList?: unknown } | null)?.readingList).map((r) => (r.data as { url: string }).url).sort();
      for (const { app } of b.tabs) {
        const have = app.get().library.items.filter((i) => i.readingList).map((i) => i.url).sort();
        if (JSON.stringify(have) !== JSON.stringify(want)) fail(`a tab of ${b.account} has ${have}, its account ${want} (${JSON.stringify(app.get().syncStatus)})`);
        const user = this.userOf(app);
        if (user && !this.loose.has(b.account)) {
          const there = [...this.insta(user).marks.values()].map((m) => m.url).sort();
          if (JSON.stringify(there) !== JSON.stringify(have)) fail(`Instapaper ${user} has ${there}, ${b.account} has ${have}`);
        }
      }
      for (const url of this.kept[b.account]) if (!want.includes(url)) fail(`${url} is lost`);
      for (const url of this.removed[b.account]) if (want.includes(url)) fail(`${url} came back`);
    }
    for (const kind of ["a", "b"] as const) {
      const other = kind === "a" ? "/b/" : "/a/";
      const { rows, document } = this.server.account(kind);
      if (JSON.stringify([[...rows], document]).includes(`.example${other}`)) fail(`account ${kind} holds the other's things`);
    }
    for (const [user, insta] of this.instapapers) for (const m of insta.marks.values()) if (m.url.includes(user[0] === "1" ? "/b/" : "/a/")) fail(`Instapaper ${user} got ${m.url}`);
  }
}

let timers: ReturnType<typeof setTimeout>[] = [];

/** Stops what the pages of a test still planned. */
export function stopTimers() {
  timers.forEach((id) => clearTimeout(id));
  timers = [];
}

/** The page's timers: long waits take at most `longest`, after going `faster` times as fast. */
export function fakeTimers(longest = 10, faster = 1) {
  const remember = <T extends ReturnType<typeof setTimeout>>(id: T) => (timers.push(id), id);
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) => remember(realSetTimeout(run, Math.min((ms ?? 0) / faster, longest))));
  vi.stubGlobal("setInterval", () => 0);
  vi.stubGlobal("WebSocket", class { static OPEN = 1; readyState = 0; close() {} });
  vi.stubGlobal("BroadcastChannel", Channel);
  sessionStorage.clear();
}

/** Random actions in `browsers` browsers, then everything syncs and is compared. */
export async function simulateStore(seed: number, length: number, browsers: number): Promise<Store> {
  const world = new Store(random(seed), browsers);
  vi.stubGlobal("fetch", world.fetch);
  await world.signIn();
  for (let i = 0; i < length && world.failures.length === 0; i++) {
    await world.act(world.pick(world.browsers));
    if (world.next() < 0.6) await rest(world.int(4) * 5);
    if (world.next() < 0.1) world.offline = world.int(4);
  }
  if (world.failures.length === 0) await world.settle();
  stopTimers();
  return world;
}

/** How much faster than real the pages on screen go. */
const FASTER = 10;

/**
 * Two browsers on screen with the live connection and the same Instapaper, at a tenth of the real
 * waits: `first`, then `second` after `gap` ms. Gives the saved articles in both browsers, the
 * account and at Instapaper, and how often the account was written long after the last change.
 */
export async function onScreen(seed: number, first: (app: App) => void, second: (app: App) => void, gap: number) {
  const began = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => began + (performance.now() - from) * FASTER);
  const from = performance.now();
  fakeTimers(60_000, FASTER);
  const sockets = new Set<{ onmessage: ((e: { data: string }) => void) | null }>();
  vi.stubGlobal("WebSocket", class {
    static OPEN = 1;
    readyState = 1;
    onmessage: ((e: { data: string }) => void) | null = null;
    constructor() {
      sockets.add(this);
    }
    send() {}
    close() {
      sockets.delete(this);
    }
  });
  const next = random(seed);
  const world = new Store(next, 2);
  const account = world.server.account("a");
  const wait = (ms: number) => rest(ms / FASTER);
  let writes = 0;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const before = `${account.document.version} ${account.itemsVersion}`;
    await wait(40 + next() * 160);
    const answer = await world.fetch(input, init);
    if (`${account.document.version} ${account.itemsVersion}` !== before && init?.method && init.method !== "GET") {
      writes++;
      for (const s of sockets) void wait(40 + next() * 160).then(() => s.onmessage?.({ data: JSON.stringify({ version: account.document.version, items: account.itemsVersion }) }));
    }
    await wait(40 + next() * 160);
    return answer;
  });
  await world.signIn({ token: "tok.10.x", username: "user10" });
  const apps = world.browsers.map((b) => b.tabs[0].app);
  await wait(15_000);
  first(apps[0]);
  await wait(gap);
  second(apps[0]);
  await wait(30_000);
  const until = writes;
  await wait(20_000);
  const still = writes - until;
  const saved = apps.map((app) => app.get().library.items.filter((i) => i.readingList).map((i) => i.url));
  const there = [...world.insta("10").marks.values()].map((m) => m.url);
  stopTimers();
  world.browsers.forEach((b) => b.tabs.forEach((t) => t.close()));
  clock.mockRestore();
  return { saved, there, still };
}
