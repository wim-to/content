import { describe, expect, it, vi } from "vitest";
import { takeIn, type RemoteEntry } from "../src/lib/serviceSync";
import { barPlace } from "../src/lib/barPlace";
import { feedArticleFor } from "../src/lib/items";
import { addFeed, emptyLibrary, mergeFeed, newFeed, sortTime, type Article, type Library } from "../src/lib/library";
import { indexArticles, noFilters, prepareSearch, searchArticles, searchResults } from "../src/lib/search";
import { FIRST_ROWS, firstWhere, moreRows, rowsShown } from "../src/lib/scrollRead";

const A = "https://a.example/feed";
const B = "https://b.example/feed";
const article = (feedUrl: string, id: string, time: number, change: Partial<Article> = {}): Article => ({
  feedUrl, id, title: `Story ${id}`, link: `https://a.example/${id}`, author: null, html: `<p>word${id}</p>`, publishedAt: time, fetchedAt: time, read: false, imageUrl: null, ...change,
});
const library = (articles: Article[]): Library => ({ ...addFeed(addFeed(emptyLibrary(), newFeed(A, "A")), newFeed(B, "B")), articles });

describe("search in many articles", () => {
  it("finds the matches of a picked feed behind hundreds of others", () => {
    const lib = library([...Array.from({ length: 300 }, (_, i) => article(A, `a${i}`, 1000 + i)), article(B, "old", 1)]);
    const hits = searchResults("story", lib, indexArticles(lib), { ...noFilters, scope: "feeds", feedUrls: [B] });
    expect(hits.map((h) => h.kind === "feed" && h.article.id)).toEqual(["old"]);
  });

  it("finds titles at once, and the text once it is prepared", async () => {
    const lib = library([article(A, "fresh", 1)]);
    expect(searchArticles(indexArticles(lib, true), "story")).toHaveLength(1);
    expect(searchArticles(indexArticles(lib, true), "wordfresh")).toHaveLength(0);
    const ready = vi.fn();
    prepareSearch(lib.articles, ready);
    await vi.waitFor(() => expect(ready).toHaveBeenCalled());
    expect(searchArticles(indexArticles(lib, true), "wordfresh")).toHaveLength(1);
  });
});

describe("a long list", () => {
  it("finds the first row past a point", () => {
    const tops = [0, 10, 20, 30];
    expect(firstWhere(4, (i) => tops[i] >= 15)).toBe(2);
    expect(firstWhere(4, () => true)).toBe(0);
    expect(firstWhere(4, () => false)).toBe(4);
    expect(firstWhere(0, () => true)).toBe(0);
  });

  it("starts short, grows, and always holds the open article", () => {
    expect(rowsShown(0, -1, 40)).toBe(40);
    expect(rowsShown(0, -1, 5000)).toBe(FIRST_ROWS);
    expect(rowsShown(0, 900, 5000)).toBeGreaterThan(900);
    expect(rowsShown(400, 3, 5000)).toBe(400);
    expect(moreRows(100)).toBe(200);
    expect(moreRows(1000)).toBe(1200);
  });

  it("finds the feed article behind a link", () => {
    const lib = library([article(A, "1", 1), article(B, "2", 1)]);
    expect(feedArticleFor(lib, "http://www.a.example/2/")?.feedUrl).toBe(B);
    expect(feedArticleFor(lib, "https://a.example/3")).toBeUndefined();
    expect(feedArticleFor(lib, null)).toBeUndefined();
  });
});

it("keeps an article dated in the future where it was first seen", () => {
  const now = 1_800_000_000_000;
  const item = (id: string, publishedAt: number) => ({ id, title: id, link: null, html: "", author: null, imageUrl: null, publishedAt });
  const feed = (...items: ReturnType<typeof item>[]) => ({ title: "A", siteUrl: null, items }) as unknown as Parameters<typeof mergeFeed>[2];
  let lib = mergeFeed(addFeed(emptyLibrary(), newFeed(A, "A")), A, feed(item("event", now + 9e9)), now);
  const first = lib.articles[0].publishedAt;
  lib = mergeFeed(lib, A, feed(item("event", now + 9e9), item("new", now + 86_000_000)), now + 86_400_000);
  expect(lib.articles.find((a) => a.id === "event")?.publishedAt).toBe(first);
  expect([...lib.articles].sort((a, b) => sortTime(b) - sortTime(a))[0].id).toBe("new");
});

describe("barPlace", () => {
  const box = (top: number, bottom = top + 20) => ({ left: 100, width: 40, top, bottom });
  it("is above the selected text, under it near the top, and inside the window over a long one", () => {
    expect(barPlace(box(300), 800)).toEqual({ x: 120, y: 292, shown: true });
    expect(barPlace(box(70), 800)).toEqual({ x: 120, y: 152, shown: true });
    expect(barPlace(box(-500, 2000), 800)).toEqual({ x: 120, y: 122, shown: true });
  });
  it("hides while the text is out of sight", () => {
    expect(barPlace(box(-100), 800).shown).toBe(false);
    expect(barPlace(box(900), 800).shown).toBe(false);
  });
});

it("takes in thousands of articles from Instapaper without holding up the page", () => {
  const entries = Array.from({ length: 5000 }, (_, i): RemoteEntry => ({
    remoteId: String(i), url: `https://site${i % 50}.example/story-${i}`, title: `Story ${i}`, description: "", imageUrl: null, addedAt: i, archived: false, liked: false, tags: [], folder: null, progress: 0, changedAt: i,
  }) as RemoteEntry);
  const lib = library(Array.from({ length: 5000 }, (_, i) => article(A, `${i}`, i)));
  const start = performance.now();
  const taken = takeIn(lib, {}, { entries, deleted: [], cursor: "1" }, true, 5);
  expect(taken.items).toHaveLength(5000);
  // Was about 2 seconds here, and growing with the square of their number.
  expect(performance.now() - start).toBeLessThan(5000);
});
