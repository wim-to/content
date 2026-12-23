import { describe, expect, it } from "vitest";
import { checkTarget, handle, type Env } from "../src/index";
import { MAX_BYTES, USER_AGENT } from "../src/limits";

const env: Env = { ALLOWED_ORIGINS: "https://app.example, http://localhost:5173" };
const ask = (url: string, init: RequestInit = {}) =>
  new Request("https://worker.example/?url=" + encodeURIComponent(url), { headers: { Origin: "https://app.example" }, ...init });

function site(responses: Record<string, () => Response>) {
  const seen: string[] = [];
  const fetcher = async (input: string) => {
    seen.push(input);
    const answer = responses[input];
    if (!answer) throw new Error("offline");
    return answer();
  };
  return { fetcher, seen };
}

const feed = () => new Response("<rss/>", { headers: { "Content-Type": "application/rss+xml" } });

describe("handle", () => {
  it("passes a feed back with CORS headers and its final address", async () => {
    const { fetcher } = site({ "https://a.example/feed": feed });
    const response = await handle(ask("https://a.example/feed"), env, fetcher);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<rss/>");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
    expect(response.headers.get("X-Final-Url")).toBe("https://a.example/feed");
  });

  it("refuses other sites and requests without an origin", async () => {
    const { fetcher, seen } = site({});
    const other = new Request("https://worker.example/?url=https://a.example/feed", { headers: { Origin: "https://evil.example" } });
    expect((await handle(other, env, fetcher)).status).toBe(403);
    expect((await handle(new Request("https://worker.example/?url=https://a.example/feed"), env, fetcher)).status).toBe(403);
    expect(seen).toEqual([]);
  });

  it("answers the browser's preflight and refuses other methods", async () => {
    const { fetcher } = site({});
    expect((await handle(ask("https://a.example/feed", { method: "OPTIONS" }), env, fetcher)).status).toBe(204);
    expect((await handle(ask("https://a.example/feed", { method: "POST" }), env, fetcher)).status).toBe(405);
  });

  it("follows redirects, over https only", async () => {
    const { fetcher } = site({
      "https://a.example/old": () => new Response(null, { status: 301, headers: { Location: "/new" } }),
      "https://a.example/new": feed,
      "https://a.example/feed": feed,
      "https://a.example/bad": () => new Response(null, { status: 302, headers: { Location: "http://a.example/feed" } }),
      "https://a.example/garbled": () => new Response(null, { status: 302, headers: { Location: "https://[" } }),
    });
    const moved = await handle(ask("https://a.example/old"), env, fetcher);
    expect(moved.status).toBe(200);
    expect(moved.headers.get("X-Final-Url")).toBe("https://a.example/new");
    // One to http:// is asked for over https: this site list has nothing at its http address.
    const upgraded = await handle(ask("https://a.example/bad"), env, fetcher);
    expect(upgraded.status).toBe(200);
    expect(upgraded.headers.get("X-Final-Url")).toBe("https://a.example/feed");
    // A Location that isn't an address is a bad redirect, not a crash (which would lose the CORS headers).
    const garbled = await handle(ask("https://a.example/garbled"), env, fetcher);
    expect(garbled.status).toBe(502);
    expect(garbled.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
  });

  it("says the site couldn't be reached when its answer breaks off", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([60]));
        controller.error(new Error("reset"));
      },
    });
    const { fetcher } = site({ "https://a.example/cut": () => new Response(broken, { headers: { "Content-Type": "text/html" } }) });
    const response = await handle(ask("https://a.example/cut"), env, fetcher);
    expect(response.status).toBe(502);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
  });

  it("refuses pictures, other files and bodies that are too large", async () => {
    const { fetcher } = site({
      "https://a.example/program": () => new Response("MZ<rss>", { headers: { "Content-Type": "application/octet-stream" } }),
      "https://a.example/feed.bin": () => new Response("\ufeff\n<rss/>", { headers: { "Content-Type": "application/octet-stream" } }),
      "https://a.example/pic": () => new Response("x", { headers: { "Content-Type": "image/png" } }),
      "https://a.example/big": () => new Response("x", { headers: { "Content-Type": "text/html", "Content-Length": String(MAX_BYTES + 1) } }),
      "https://a.example/huge": () => new Response(new Uint8Array(MAX_BYTES + 1), { headers: { "Content-Type": "text/html" } }),
    });
    expect((await handle(ask("https://a.example/pic"), env, fetcher)).status).toBe(415);
    expect((await handle(ask("https://a.example/program"), env, fetcher)).status).toBe(415);
    expect((await handle(ask("https://a.example/feed.bin"), env, fetcher)).status).toBe(200);
    expect((await handle(ask("https://a.example/big"), env, fetcher)).status).toBe(413);
    expect((await handle(ask("https://a.example/huge"), env, fetcher)).status).toBe(413);
  });

  it("reads a feed whose server calls it something odd, never media", async () => {
    const types = ["application/force-download", "text/x-opml", "utf-8", "application/unknown"];
    for (const type of [...types, "image/png", "video/mp4", " Audio/mpeg"]) {
      const { fetcher } = site({ "https://a.example/odd": () => new Response("<rss/>", { headers: { "Content-Type": type } }), "https://a.example/other": () => new Response("PK..", { headers: { "Content-Type": type } }) });
      expect((await handle(ask("https://a.example/odd"), env, fetcher)).status, type).toBe(types.includes(type) ? 200 : 415);
      expect((await handle(ask("https://a.example/other"), env, fetcher)).status, type).toBe(415);
    }
  });

  it("reports missing pages and unreachable sites", async () => {
    const { fetcher } = site({ "https://a.example/gone": () => new Response("", { status: 404 }) });
    expect((await handle(ask("https://a.example/gone"), env, fetcher)).status).toBe(404);
    expect((await handle(ask("https://down.example/feed"), env, fetcher)).status).toBe(502);
  });

  it("says when a site blocks the feed loader, so the web app can tell the reader", async () => {
    const { fetcher } = site({
      "https://a.example/forbidden": () => new Response("no", { status: 403 }),
      "https://a.example/busy": () => new Response("", { status: 429 }),
      "https://a.example/check": () => new Response("<title>Just a moment...</title>", { headers: { "Content-Type": "text/html", "cf-mitigated": "challenge" } }),
      "https://a.example/broken": () => new Response("", { status: 500 }),
    });
    for (const path of ["forbidden", "busy", "check"]) {
      const response = await handle(ask(`https://a.example/${path}`), env, fetcher);
      expect(response.status, path).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example");
    }
    expect((await handle(ask("https://a.example/broken"), env, fetcher)).status).toBe(502);
  });

  it("asks for an article page as a browser does, in the reader's languages", async () => {
    const sent: RequestInit[] = [];
    const fetcher = async (_input: string, init?: RequestInit) => {
      sent.push(init ?? {});
      return new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
    };
    const page = new Request("https://worker.example/?kind=page&url=" + encodeURIComponent("https://a.example/story"), {
      headers: { Origin: "https://app.example", "Accept-Language": "nl-BE,nl;q=0.9,en;q=0.8" },
    });
    expect((await handle(page, env, fetcher)).status).toBe(200);
    const headers = sent[0].headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(USER_AGENT);
    expect(headers["User-Agent"]).toMatch(/^Mozilla\/5\.0 \(compatible; Reader/);
    expect(headers.Accept).toMatch(/^text\/html/);
    expect(headers["Accept-Language"]).toBe("nl-BE,nl;q=0.9,en;q=0.8");
    // A feed is asked for as a feed, without the reader's languages.
    await handle(new Request("https://worker.example/?url=" + encodeURIComponent("https://a.example/feed"), { headers: { Origin: "https://app.example", "Accept-Language": "nl" } }), env, fetcher);
    const feedHeaders = sent[1].headers as Record<string, string>;
    expect(feedHeaders.Accept).toMatch(/^application\/rss\+xml/);
    expect(feedHeaders["Accept-Language"]).toBeUndefined();
  });

  it("stops at the rate limit", async () => {
    const { fetcher } = site({ "https://a.example/feed": feed });
    const limited: Env = { ...env, LIMITER: { limit: async () => ({ success: false }) } };
    expect((await handle(ask("https://a.example/feed"), limited, fetcher)).status).toBe(429);
  });
});

describe("checkTarget", () => {
  it("accepts public https addresses", () => {
    expect(checkTarget("https://a.example/feed?x=1#top")).toBe("https://a.example/feed?x=1");
  });

  it("refuses everything else", () => {
    for (const bad of [
      null,
      "",
      "not a url",
      "http://a.example/feed",
      "ftp://a.example/feed",
      "https://localhost/feed",
      "https://localhost./feed",
      "https://printer.local./",
      "https://127.0.0.1/feed",
      "https://10.0.0.1/feed",
      "https://[::1]/feed",
      "https://printer.local/",
      "https://intranet/",
      "https://user:pw@a.example/",
      "https://a.example:8443/",
    ]) {
      expect(checkTarget(bad), String(bad)).toBeNull();
    }
  });
});
