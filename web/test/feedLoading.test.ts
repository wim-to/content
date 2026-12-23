// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer, FakeStorage } from "./fakeBrowser";
import { emptyChoice } from "../src/lib/saveChoice";

/** The whole app against a pretend browser: how it loads feeds and pages through the feed loader. */
type App = (typeof import("../src/lib/app"))["app"];
const A = "https://a.example/feed";
const B = "https://b.example/feed";

let storage: FakeStorage;
let server: FakeServer;
let asked: string[];
let answer: (url: string) => Promise<Response>;

const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const page = (url: string, body: string, type = "text/html") => new Response(body, { headers: { "X-Final-Url": url, "Content-Type": type } });
const feedOf = (url: string) =>
  page(
    url,
    `<rss version="2.0"><channel><title>F</title><link>https://a.example</link><item><title>Real title</title><link>https://a.example/1</link><guid>1</guid><description>x</description></item></channel></rss>`,
    "application/rss+xml",
  );
const story = `<article>${"<p>Some long paragraph of text that is an article, really it is.</p>".repeat(20)}</article>`;
const opml = (...urls: string[]) => `<opml><body>${urls.map((u) => `<outline type="rss" text="${u}" xmlUrl="${u}"/>`).join("")}</body></opml>`;

async function openTab(path = "/"): Promise<App> {
  history.replaceState(null, "", path);
  vi.resetModules();
  vi.doMock("../src/lib/storage", () => storage.module());
  const { app } = await import("../src/lib/app");
  await app.init();
  return app;
}

beforeEach(() => {
  storage = new FakeStorage();
  server = new FakeServer();
  asked = [];
  answer = async (url) => feedOf(url);
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input).searchParams.get("url");
    if (!url) return server.fetch(input, init);
    asked.push(url);
    // The feed loader takes only https addresses.
    return url.startsWith("https:") ? answer(url) : new Response("no", { status: 400 });
  });
  Object.defineProperty(navigator, "locks", { value: undefined, configurable: true });
  vi.stubGlobal("BroadcastChannel", class { postMessage() {} });
  vi.stubGlobal("WebSocket", class { static OPEN = 1; readyState = 0; close() {} });
  // The wait for a busy feed loader, without the waiting.
  const later = globalThis.setTimeout;
  vi.stubGlobal("setTimeout", (f: () => void, ms?: number) => later(f, ms === 15_000 ? 0 : ms));
});
afterEach(() => vi.unstubAllGlobals());

describe("loading feeds and pages", () => {
  it("follows a feed once, however a file writes its address", async () => {
    const app = await openTab();
    app.importOpml(opml("https://a.example/caf%C3%A9"));
    app.importOpml(opml("https://A.example/caf%c3%a9", "https://b.example/feed"));
    expect(app.get().library.feeds.map((f) => f.url)).toEqual(["https://a.example/caf%C3%A9", "https://b.example/feed"]);
  });

  it("loads the full text behind an http link over https", async () => {
    const app = await openTab();
    answer = async (url) => page(url, `<html><body>${story}</body></html>`);
    expect(await app.articleText("http://a.example/2")).toBeTruthy();
    expect(asked).toEqual(["https://a.example/2"]);
  });

  it("loads feeds that were added while a refresh ran", async () => {
    const app = await openTab();
    app.importOpml(opml(A));
    await settle(200);
    answer = async (url) => {
      await settle(100);
      return feedOf(url);
    };
    const refresh = app.refresh(false);
    await settle(20);
    app.importOpml(opml(B));
    await refresh;
    await settle(300);
    expect(asked).toContain(B);
    expect(app.get().refreshing).toBe(false);
  });

  it("asks again when the feed loader is busy, so a long list of feeds loads whole", async () => {
    const app = await openTab();
    const refused = new Set<string>();
    answer = async (url) => {
      if (Number(/f(\d+)/.exec(url)?.[1] ?? 0) < 10 || refused.has(url)) return feedOf(url);
      refused.add(url);
      return new Response("Too many requests", { status: 429 });
    };
    const urls = Array.from({ length: 14 }, (_, i) => `https://f${i}.example/feed`);
    app.importOpml(opml(...urls));
    await vi.waitFor(() => expect(new Set(app.get().library.articles.map((a) => a.feedUrl)).size).toBe(14), 4000);
    expect(refused.size).toBe(4);
    expect(app.get().problems.size).toBe(0);
  });
});

describe("the title of a saved link", () => {
  it("is the feed article's when the browser extension sends none", async () => {
    const app = await openTab();
    app.importOpml(opml(A));
    await settle(200);
    const again = await openTab("/?save=" + encodeURIComponent("https://a.example/1") + "&title=");
    await settle();
    expect(again.get().library.items.map((i) => i.title)).toEqual(["Real title"]);
  });

  it("is the page's own for an added link, with its description and picture", async () => {
    const app = await openTab();
    answer = async (url) =>
      page(url, `<html><head><title>Page title</title><meta name="description" content="About it"><meta property="og:image" content="/p.jpg"></head><body>${story}</body></html>`);
    app.saveNew("https://z.example/story", emptyChoice);
    await vi.waitFor(() => expect(app.get().library.items[0]).toMatchObject({ title: "Page title", description: "About it", imageUrl: "https://z.example/p.jpg" }));
  });
});
