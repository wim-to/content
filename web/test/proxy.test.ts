import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeText, fetchViaProxy, FetchError } from "../src/lib/proxy";

afterEach(() => vi.unstubAllGlobals());

function answer(status: number, body = "", headers: Record<string, string> = {}) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    calls.push(input);
    return new Response(body, { status, headers });
  });
  return calls;
}

describe("loading through the feed loader (proxy.ts)", () => {
  it("asks for an article page as a page", async () => {
    const calls = answer(200, "<p>hi</p>", { "Content-Type": "text/html", "X-Final-Url": "https://a.example/x" });
    const page = await fetchViaProxy("https://a.example/story", true);
    expect(calls[0]).toMatch(/\?url=https%3A%2F%2Fa\.example%2Fstory&kind=page$/);
    expect(page).toEqual({ text: "<p>hi</p>", url: "https://a.example/x" });
    await fetchViaProxy("https://a.example/feed");
    expect(calls[1]).not.toContain("kind=page");
  });

  it("tells a site that blocks the feed loader apart from other problems", async () => {
    answer(403);
    await expect(fetchViaProxy("https://a.example/story", true)).rejects.toMatchObject({ kind: "blocked" });
    answer(404);
    await expect(fetchViaProxy("https://a.example/story")).rejects.toMatchObject({ kind: "notFound" });
    answer(502);
    await expect(fetchViaProxy("https://a.example/story")).rejects.toBeInstanceOf(FetchError);
  });
});

it("a server that calls a latin1 file UTF-8 isn't believed", () => {
  const bytes = Uint8Array.from('<?xml version="1.0" encoding="ISO-8859-1"?><rss><title>Café</title></rss>', (c) => c.charCodeAt(0));
  expect(decodeText(bytes, "text/xml; charset=utf-8")).toContain("Café");
});

describe("a server that calls everything latin1", () => {
  const feed = (encoding: string) => `<?xml version="1.0" encoding="${encoding}"?><rss><title>Café</title></rss>`;
  it("is only believed when the file isn't UTF-8", () => {
    expect(decodeText(new TextEncoder().encode(feed("UTF-8")), "text/xml; charset=ISO-8859-1")).toContain("Café");
    expect(decodeText(Uint8Array.from(feed("UTF-8"), (c) => c.charCodeAt(0)), "text/xml; charset=ISO-8859-1")).toContain("Café");
  });
});
