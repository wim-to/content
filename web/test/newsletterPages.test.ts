import { describe, expect, it } from "vitest";
import { parseFeed, type ParsedFeed } from "../src/lib/feedParser";
import { readOn } from "../src/lib/newsletterPages";

const FEED = `https://w.example/newsletters/k7q2m9abcdef/${"0".repeat(32)}`;
const page = (ids: string[], next: string | null): ParsedFeed => ({ title: "Newsletters", siteUrl: null, nextUrl: next, items: ids.map((id) => ({ id, title: id, link: null, author: null, html: "", publishedAt: null, imageUrl: null })) });

/** A feed of three pages, and what was asked for. */
function feed() {
  const asked: string[] = [];
  const pages: Record<string, ParsedFeed> = { [`${FEED}?before=2`]: page(["c", "d"], `${FEED}?before=3`), [`${FEED}?before=3`]: page(["e"], null) };
  return { asked, first: page(["a", "b"], `${FEED}?before=2`), load: async (url: string) => (asked.push(url), pages[url]) };
}

describe("newsletter pages", () => {
  it("reads every page the first time", async () => {
    const { asked, first, load } = feed();
    expect((await readOn(FEED, first, new Set(), load)).items.map((i) => i.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(asked).toHaveLength(2);
  });

  it("stops at what was read before", async () => {
    const { asked, first, load } = feed();
    expect((await readOn(FEED, first, new Set(["b", "c"]), load)).items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(asked).toEqual([]);
    expect((await readOn(FEED, first, new Set(["d", "e"]), load)).items.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("fails as a whole when a page doesn't come, so the rest isn't skipped for good", async () => {
    await expect(readOn(FEED, feed().first, new Set(), async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
  });

  it("follows no other feed's pages, and no page elsewhere", async () => {
    const { asked, first, load } = feed();
    expect((await readOn("https://blog.example/feed", first, new Set(), load)).items).toHaveLength(2);
    expect((await readOn(FEED, page(["a"], "https://evil.example/?before=2"), new Set(), load)).items).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it("finds the next page in the feed", () => {
    const xml = (link: string) => `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>${link}</feed>`;
    expect(parseFeed(xml(`<link rel="next" href="${FEED}?before=2"/>`), FEED).nextUrl).toBe(`${FEED}?before=2`);
    expect(parseFeed(xml(""), FEED).nextUrl).toBeNull();
  });
});
