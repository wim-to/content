import { describe, expect, it } from "vitest";
import { feedLinks, findFeed, normalizeUrl, substackPublication } from "../src/lib/discovery";
import { searchIcons, parseIcons } from "../src/lib/icons";
import { emptyLibrary, articlesFor, articlesInTab, feedTabOf, reorderFeedsIn, moveFeedInto, setRead, removeFolder, addFolder, addFeed, newFeed, moveFeed, renameFeed, mergeFeed, reorder, unreadKeys, selectionForUnread, removeFeed, sameSelection, MAX_ARTICLES_PER_FEED, READ_MARKS_KEPT_MS, moveWithinFolder, chipTag, choosesFolder, feedTags, feedTitles, refreshFailures, allOffline, someNames } from "../src/lib/library";
import { importOpml, parseOpml, writeOpml } from "../src/lib/opml";
import { decodeText, FetchError } from "../src/lib/proxy";
import { sanitizeArticle, showsPicture } from "../src/lib/sanitize";
import { parsePageInfo } from "../src/lib/pageInfo";
import { isSameImage } from "../src/lib/pixels";
import { parseSrcset } from "../src/lib/srcset";
import { embedFor, embedOf, postQuotesToFrames, statedHeight, videoEmbed, VERTICAL_SIZE, VIDEO_SIZE } from "../src/lib/embeds";
import { heightFromMessage, playAll, playEmbed } from "../src/lib/embedPlayer";
import { needsFullText, touch, wantsFullText } from "../src/lib/fullArticle";
import { articleKey, type Article } from "../src/lib/library";
import { addToReadingList, keyOfLink, setReadingState } from "../src/lib/items";
import { defaultReaderStyle, MAX_TEXT_SIZE, MIN_TEXT_SIZE, pageBackground, readerStyleOf, withTextSize } from "../src/lib/readerStyle";
import { arrivedAbove, CAUGHT_UP_MIN_HEIGHT, caughtUpAlpha, caughtUpHeight, caughtUpProgress, reachedCaughtUp, scrolledPast, showsCaughtUpEnd } from "../src/lib/scrollRead";
import { pageClass } from "../src/components/readerPage";

describe("discovery", () => {
  it("takes any Substack link for its publication", () => {
    const burkeman = "https://oliverburkeman.substack.com/";
    expect(substackPublication("https://substack.com/@oliverburkeman/note/c-372342871?r=56ok7v")).toBe(burkeman);
    expect(substackPublication("https://substack.com/@OliverBurkeman")).toBe(burkeman);
    expect(substackPublication("https://open.substack.com/pub/oliverburkeman/p/some-post?r=1")).toBe(burkeman);
    expect(substackPublication("https://oliverburkeman.substack.com/p/some-post?utm_source=share")).toBe(burkeman);
    expect(substackPublication("https://substack.com/home/post/p-123")).toBeNull();
    expect(substackPublication("https://substack.com/")).toBeNull();
    expect(substackPublication("https://example.com/@someone")).toBeNull();
    expect(substackPublication("https://notsubstack.com/@someone")).toBeNull();
  });

  it("normalizes addresses", () => {
    expect(normalizeUrl("example.com")).toBe("https://example.com/");
    expect(normalizeUrl("http://example.com/feed")).toBe("https://example.com/feed");
    expect(normalizeUrl("feed://example.com/rss")).toBe("https://example.com/rss");
    expect(normalizeUrl("feed:https://example.com/rss")).toBe("https://example.com/rss");
    expect(normalizeUrl("not a url")).toBeNull();
    expect(normalizeUrl("localhost")).toBeNull();
  });

  it("finds feeds linked from a page, or at common paths", async () => {
    expect(feedLinks('<link rel="alternate" type="application/rss+xml" href="/rss">', "https://a.example/")).toEqual(["https://a.example/rss"]);
    const rss = "<rss><channel><title>A</title></channel></rss>";
    const pages: Record<string, string> = { "https://a.example/": "<html><head></head></html>", "https://a.example/feed": rss };
    const result = await findFeed("a.example", async (url) => {
      if (!(url in pages)) throw new FetchError("notFound");
      return { text: pages[url], url };
    });
    expect(result.kind === "found" && result.url).toBe("https://a.example/feed");
    expect((await findFeed("???", async () => ({ text: "", url: "" }))).kind).toBe("invalid");
  });
});

describe("library", () => {
  it("names the feeds a refresh couldn't reach, in the library's order", () => {
    const lib = addFeed(addFeed(emptyLibrary(), newFeed("https://a/feed", "A")), newFeed("https://b/feed", "B"));
    expect(feedTitles(lib, ["https://b/feed", "https://a/feed", "https://gone"])).toEqual(["A", "B"]);
    expect(feedTitles(lib, [])).toEqual([]);
  });

  it("puts feeds whose site blocks the feed loader on a line of their own, unless the extension already tried", () => {
    let lib = emptyLibrary();
    for (const [url, title] of [["https://a/feed", "A"], ["https://b.substack.com/feed", "B"], ["https://c.substack.com/feed", "C"]]) lib = addFeed(lib, newFeed(url, title));
    const problems = new Map([["https://c.substack.com/feed", "blocked"], ["https://a/feed", "notFound"], ["https://b.substack.com/feed", "blocked"]]);
    expect(refreshFailures(lib, problems, false)).toEqual({ blocked: ["B", "C"], failed: ["A"] });
    expect(refreshFailures(lib, problems, true)).toEqual({ blocked: [], failed: ["A", "B", "C"] });
    expect(refreshFailures(lib, new Map(), false)).toEqual({ blocked: [], failed: [] });
  });

  it("says it once when there is no connection, and names at most three feeds", () => {
    let lib = emptyLibrary();
    for (const url of ["a", "b", "c", "d"]) lib = addFeed(lib, newFeed(url, url.toUpperCase()));
    const offline = new Map(["a", "b", "c", "d"].map((url) => [url, "offline"]));
    expect(allOffline(lib, offline)).toBe(true);
    expect(allOffline(lib, new Map([...offline, ["b", "notFound"]]))).toBe(false);
    expect(allOffline(lib, new Map([["a", "offline"]]))).toBe(false);
    expect(allOffline(emptyLibrary(), new Map())).toBe(false);
    expect(someNames(["A", "B", "C"])).toBe("A, B, C");
    expect(someNames(["A", "B", "C", "D"])).toBe("A, B, C, …");
  });

  it("doesn't bring old articles without a date back from a feed with more than it keeps", () => {
    const items = Array.from({ length: 300 }, (_, i) => ({ id: `i${i}`, title: `T${i}`, link: null, author: null, html: "", publishedAt: null, imageUrl: null }));
    const feed = (list: typeof items) => ({ title: "A", siteUrl: null, items: list });
    let lib = mergeFeed(addFeed(emptyLibrary(), newFeed("a", "A")), "a", feed(items), 10);
    const first = lib.articles.map((a) => a.id).sort();
    lib = mergeFeed(lib, "a", feed(items), 20);
    expect(lib.articles.map((a) => a.id).sort()).toEqual(first);
    lib = mergeFeed(lib, "a", feed([{ ...items[0], id: "new" }, ...items]), 30);
    expect(lib.articles.filter((a) => a.fetchedAt === 30).map((a) => a.id)).toEqual(["new"]);
    // None of them known: the site gave them all other ids.
    lib = mergeFeed(lib, "a", feed(items.map((i) => ({ ...i, id: `x${i.id}` }))), 40);
    expect(lib.articles.filter((a) => a.fetchedAt === 40).length).toBeGreaterThan(100);
  });

  it("keeps absurdly long titles and addresses of a broken feed out of storage", () => {
    const long = "https://a.example/" + "x".repeat(3_000_000);
    const item = { id: "1", title: long, link: long, author: long, html: "", publishedAt: 1, imageUrl: long, authorUrl: long };
    const { articles } = mergeFeed(addFeed(emptyLibrary(), newFeed("a", "A")), "a", { title: "A", siteUrl: null, items: [item, { ...item, id: long }] }, 10);
    expect(articles).toHaveLength(1);
    expect(articles[0]).toMatchObject({ id: "1", link: null, imageUrl: null, authorUrl: null });
    expect(articles[0].title.length + articles[0].author!.length).toBeLessThan(10_000);
  });

  it("handles folders, renames, read state and the Unread filter", () => {
    let lib = addFolder(emptyLibrary(), { id: "f", title: " News ", icon: "folder" });
    lib = addFeed(lib, newFeed("a", "A"));
    lib = moveFeed(lib, "a", "f");
    lib = mergeFeed(lib, "a", { title: "Feed A", siteUrl: null, items: [{ id: "1", title: "t", link: null, author: null, html: "", publishedAt: 5, imageUrl: null }] }, 10);
    expect(lib.folders[0].title).toBe("News");
    expect(lib.feeds[0].title).toBe("Feed A");
    lib = renameFeed(lib, "a", "Mine");
    lib = mergeFeed(lib, "a", { title: "Feed A", siteUrl: null, items: [] }, 20);
    expect(lib.feeds[0].title).toBe("Mine");
    expect(unreadKeys(lib, { kind: "folder", folderId: "f" }).size).toBe(1);
    lib = setRead(lib, new Set(["a 1"]), true);
    expect(articlesFor(lib, { kind: "all" }, true)).toEqual([]);
    expect(articlesFor(lib, { kind: "all" }, true, new Set(["a 1"])).length).toBe(1);
    // Feeds' tabs (as on Android): Unread and All, and kept articles stay put.
    expect(articlesInTab(lib, { kind: "all" }, "unread")).toEqual([]);
    expect(articlesInTab(lib, { kind: "all" }, "all").length).toBe(1);
    expect(articlesInTab(lib, { kind: "all" }, "unread", new Set(["a 1"])).length).toBe(1);
    expect(feedTabOf(true)).toBe("unread");
    // To Unread: a folder or feed with nothing unread lets go; one with unread articles stays chosen.
    expect(selectionForUnread(lib, { kind: "folder", folderId: "f" })).toEqual({ kind: "all" });
    expect(selectionForUnread(lib, { kind: "feed", feedUrl: "a" })).toEqual({ kind: "all" });
    const unread = setRead(lib, new Set(["a 1"]), false);
    expect(selectionForUnread(unread, { kind: "feed", feedUrl: "a" })).toEqual({ kind: "feed", feedUrl: "a" });
    expect(selectionForUnread(lib, { kind: "saved" })).toEqual({ kind: "saved" });
    // Manage feeds' drag: one folder's feeds in a new order, the others keeping their places.
    const feed = (url: string, folderId: string | null) => ({ ...newFeed(url, url), folderId });
    const four = { ...emptyLibrary(), feeds: [feed("a", "f"), feed("b", null), feed("c", "f"), feed("d", "f")] };
    expect(reorderFeedsIn(four, "f", ["d", "a"]).feeds.map((f) => f.url)).toEqual(["d", "b", "a", "c"]);
    expect(reorderFeedsIn(four, "f", ["a", "c", "d"])).toBe(four);
    expect(reorderFeedsIn(four, null, ["b"])).toBe(four);
    // Dragged into another folder (or out of every one), in the place it was dropped.
    const withFolder = { ...four, folders: [{ id: "f", title: "F", icon: "folder" }] };
    const into = moveFeedInto(withFolder, "b", "f", ["a", "b", "c", "d"]);
    expect(into.feeds.find((f) => f.url === "b")?.folderId).toBe("f");
    expect(into.feeds.map((f) => f.url)).toEqual(["a", "b", "c", "d"]);
    const out = moveFeedInto(withFolder, "c", null, ["c", "b"]);
    expect(out.feeds.filter((f) => f.folderId === null).map((f) => f.url)).toEqual(["c", "b"]);
    lib = removeFolder(lib, "f");
    expect(lib.feeds[0].folderId).toBeNull();
    expect(reorder([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(reorder([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});

describe("read marks that leave this browser (#157)", () => {
  const items = (...ids: [string, number][]) => ids.map(([id, publishedAt]) => ({ id, title: id, link: null, author: null, html: "", publishedAt, imageUrl: null }));
  it("keeps the mark of a read article that no longer fits, not of an unread one", () => {
    let lib = addFeed(emptyLibrary(), newFeed("a", "A"));
    lib = mergeFeed(lib, "a", { title: "A", siteUrl: null, items: items(["old", 1], ["gone", 2]) }, 1000);
    lib = setRead(lib, new Set(["a old"]), true);
    const many = Array.from({ length: MAX_ARTICLES_PER_FEED }, (_, i) => [`n${i}`, 100 + i] as [string, number]);
    lib = mergeFeed(lib, "a", { title: "A", siteUrl: null, items: items(...many) }, 2000);
    expect(lib.articles.some((x) => x.id === "old")).toBe(false);
    expect(lib.readElsewhere).toEqual({ "a old": 1 });
  });
  it("keeps a newsletter feed's unread and saved newsletters past the cap, but not read ones or other feeds' (2026-11-15)", () => {
    const newsletters = "https://w.example/newsletters/aaaaaaaaaaaa/0123456789abcdef0123456789abcdef";
    const page = (id: string) => `https://w.example/newsletters/aaaaaaaaaaaa/e/${id.padEnd(16, "0")}/${"b".repeat(32)}`;
    const many = Array.from({ length: MAX_ARTICLES_PER_FEED }, (_, i) => [`n${i}`, 100 + i] as [string, number]);
    for (const [url, newsletter] of [[newsletters, true], ["a", false]] as const) {
      let lib = addFeed(emptyLibrary(), newFeed(url, "Newsletters"));
      const old = items(["unread", 1], ["saved", 2], ["read", 3]).map((x) => ({ ...x, link: page(x.id === "saved" ? "5a" : x.id === "read" ? "3e" : "1a") }));
      lib = mergeFeed(lib, url, { title: "N", siteUrl: null, items: old }, 1000);
      lib = setRead(lib, new Set([`${url} saved`, `${url} read`]), true);
      lib = addToReadingList(lib, page("5a"), "Saved one", 1000)[0];
      // The feed loader no longer lists them, and many newer ones came.
      lib = mergeFeed(lib, url, { title: "N", siteUrl: null, items: items(...many) }, 2000);
      const ids = lib.articles.map((x) => x.id);
      expect(ids.includes("unread")).toBe(newsletter);
      expect(ids.includes("saved")).toBe(newsletter);
      expect(ids.includes("read")).toBe(false);
      expect(ids.filter((id) => id.startsWith("n")).length).toBe(MAX_ARTICLES_PER_FEED);
      // Once read and taken out of Saved, the next refresh lets it go.
      lib = setReadingState(setRead(lib, new Set([`${url} unread`]), true), keyOfLink(page("5a"))!, null);
      lib = mergeFeed(lib, url, { title: "N", siteUrl: null, items: items(...many) }, 3000);
      expect(lib.articles.length).toBe(MAX_ARTICLES_PER_FEED);
    }
  });
  it("a full feed without dates: what was left out stays away, new articles come, whatever its order", () => {
    const listed = (ids: number[]) => ({ title: "A", siteUrl: null, items: ids.map((n) => ({ ...items([`n${n}`, 1])[0], publishedAt: null })) });
    const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    const cap = MAX_ARTICLES_PER_FEED;
    for (const newestFirst of [true, false]) {
      const order = (ids: number[]) => listed(newestFirst ? ids.toReversed() : ids);
      let lib = addFeed(emptyLibrary(), newFeed("a", "A"));
      for (const n of [cap - 1, cap, cap + 1, cap + 2]) lib = mergeFeed(lib, "a", order(upTo(n)), n);
      const ids = () => new Set(lib.articles.map((a) => a.id));
      expect(ids().has(`n${cap + 2}`)).toBe(true);
      const before = ids();
      expect(before.size).toBe(cap);
      lib = mergeFeed(lib, "a", order(upTo(cap + 2)), 9000);
      expect(ids()).toEqual(before);
    }
  });
  it("a feed without dates that lists only its latest keeps bringing new articles once it is full", () => {
    const listed = (ids: string[]) => ({ title: "A", siteUrl: null, items: ids.map((id) => ({ ...items([id, 1])[0], publishedAt: null })) });
    const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => `n${from + i}`);
    for (const newestFirst of [true, false]) {
      let lib = addFeed(emptyLibrary(), newFeed("a", "A"));
      for (let turn = 0; turn < 20; turn++) {
        // A pinned one on top, and 20 others that are all new since the last refresh.
        const latest = range(turn * 20, 20);
        lib = mergeFeed(lib, "a", listed(["pinned", ...(newestFirst ? latest.toReversed() : latest)]), 100 + turn);
        const ids = new Set(lib.articles.map((a) => a.id));
        expect(latest.every((id) => ids.has(id))).toBe(true);
      }
    }
  });
  it("drops marks older than the sync keeps", () => {
    const day = 24 * 60 * 60 * 1000;
    const lib = addFeed({ ...emptyLibrary(), readElsewhere: { "x 1": 10 * day, "x 2": 800 * day } }, newFeed("a", "A"));
    expect(mergeFeed(lib, "a", { title: "A", siteUrl: null, items: items(["1", 1]) }, 800 * day).readElsewhere).toEqual({ "x 2": 800 * day });
  });
  it("lets new articles older than the read marks are kept arrive read (#317)", () => {
    const day = 24 * 60 * 60 * 1000;
    const now = 1000 * day;
    const lib = mergeFeed(addFeed(emptyLibrary(), newFeed("a", "A")), "a", { title: "A", siteUrl: null, items: items(["ancient", now - READ_MARKS_KEPT_MS - day], ["recent", now - 30 * day]) }, now);
    expect(lib.articles.map((x) => [x.id, x.read])).toEqual([["recent", false], ["ancient", true]]);
    // One that already came back unread is read at the next refresh.
    const again = mergeFeed(setRead(lib, new Set(["a ancient"]), false), "a", { title: "A", siteUrl: null, items: items(["ancient", now - READ_MARKS_KEPT_MS - day]) }, now + day);
    expect(again.articles.find((x) => x.id === "ancient")?.read).toBe(true);
  });
  it("keeps a removed feed's read marks, so adding it again brings them back read", () => {
    let lib = addFeed(emptyLibrary(), newFeed("a", "A"));
    lib = mergeFeed(lib, "a", { title: "A", siteUrl: null, items: items(["1", 5], ["2", 6]) }, 10);
    lib = removeFeed(setRead(lib, new Set(["a 2"]), true), "a");
    expect(lib.readElsewhere).toEqual({ "a 2": 6 });
    lib = mergeFeed(addFeed(lib, newFeed("a", "A")), "a", { title: "A", siteUrl: null, items: items(["1", 5], ["2", 6]) }, 20);
    expect(lib.articles.map((x) => [x.id, x.read])).toEqual([["2", true], ["1", false]]);
  });
  it("knows the same selection", () => {
    expect(sameSelection({ kind: "folder", folderId: "f" }, { kind: "folder", folderId: "f" })).toBe(true);
    expect(sameSelection({ kind: "feed", feedUrl: "a" }, { kind: "feed", feedUrl: "b" })).toBe(false);
    expect(sameSelection({ kind: "all" }, { kind: "saved" })).toBe(false);
  });
  it("treats a folder and its chip as one choice", () => {
    const lib = { ...emptyLibrary(), folders: [{ id: "f1", title: "Tech", icon: "folder" }, { id: "f2", title: "News", icon: "folder" }] };
    expect(chipTag(lib, { kind: "folder", folderId: "f1" })).toBe("Tech");
    expect(chipTag(lib, { kind: "tag", tag: "news" })).toBe("news");
    expect(chipTag(lib, { kind: "folder", folderId: "gone" })).toBeNull();
    expect(chipTag(lib, { kind: "all" })).toBeNull();
    expect(choosesFolder({ kind: "folder", folderId: "f1" }, lib.folders[0])).toBe(true);
    expect(choosesFolder({ kind: "tag", tag: "TECH" }, lib.folders[0])).toBe(true);
    expect(choosesFolder({ kind: "tag", tag: "Tech" }, lib.folders[1])).toBe(false);
    expect(choosesFolder({ kind: "feed", feedUrl: "a" }, lib.folders[0])).toBe(false);
  });
  it("lists the feed chips in the folders' order, not alphabetically", () => {
    const feed = (url: string, tags: string[]) => ({ ...newFeed(url, url), tags });
    const lib = {
      ...emptyLibrary(),
      folders: [{ id: "f1", title: "Tech", icon: "folder" }, { id: "f2", title: "News", icon: "folder" }, { id: "f3", title: "Art", icon: "folder" }],
      feeds: [feed("a", ["news"]), feed("b", ["Tech"]), feed("c", ["Zoo"]), feed("d", ["Old"]), feed("e", ["Art"])],
    };
    expect(feedTags(lib)).toEqual(["Tech", "news", "Art", "Old", "Zoo"]);
  });
});

describe("moving feeds in Manage feeds", () => {
  it("swaps with the next feed of the same folder, not one elsewhere", () => {
    let lib = addFolder(emptyLibrary(), { id: "f", title: "F", icon: "folder" });
    for (const u of ["a", "b", "c"]) lib = addFeed(lib, newFeed(u, u));
    lib = moveFeed(moveFeed(lib, "a", "f"), "c", "f");
    expect(moveWithinFolder(lib, "a", 1).feeds.map((f) => f.url)).toEqual(["c", "b", "a"]);
    expect(moveWithinFolder(lib, "c", 1)).toBe(lib);
    expect(moveWithinFolder(lib, "b", -1)).toBe(lib);
  });
});

describe("opml", () => {
  it("imports folders and exports them again", () => {
    const text = `<?xml version="1.0"?><opml version="2.0"><body>
      <outline text="News"><outline type="rss" text="A" xmlUrl="https://a.example/feed"/></outline>
      <outline type="rss" title="B" xmlUrl="https://b.example/feed"/>
      <outline type="rss" title="B again" xmlUrl="https://b.example/feed"/>
    </body></opml>`;
    const entries = parseOpml(text);
    expect(entries).toEqual([
      { url: "https://a.example/feed", title: "A", folder: "News" },
      { url: "https://b.example/feed", title: "B", folder: null },
    ]);
    const [lib, added] = importOpml(emptyLibrary(), entries, () => "id1");
    expect(added).toBe(2);
    expect(parseOpml(writeOpml("Reader", lib))).toEqual(entries);
    expect(parseOpml("<html/>")).toEqual([]);
    // Hand-made files: an empty first line, HTML's entities, a bare "&", names in capitals.
    const loose = `\n  <?xml version="1.0"?><OPML><BODY><OUTLINE text="Caf&eacute; &amp; B&B" xmlurl="https://a.example/feed?a=1&b=2"/></BODY></OPML>`;
    expect(parseOpml(loose)).toMatchObject([{ title: "Café & B&B", url: "https://a.example/feed?a=1&b=2" }]);
  });
});

describe("opml from other apps", () => {
  const file = (encoding: string) => `<?xml version="1.0" encoding="${encoding}"?><opml version="1.0"><body><outline text="Actualités"><outline text="Café" xmlUrl="https://a.example/feed"/></outline></body></opml>`;
  const read = [{ url: "https://a.example/feed", title: "Café", folder: "Actualités" }];

  it("is read in the encoding it was written in", () => {
    expect(parseOpml(decodeText(Uint8Array.from(Buffer.from(file("ISO-8859-1"), "latin1")), ""))).toEqual(read);
    expect(parseOpml(decodeText(Uint8Array.from(Buffer.from("\ufeff" + file("UTF-16"), "utf16le")), ""))).toEqual(read);
    // Says UTF-16 but was saved as UTF-8.
    expect(parseOpml(decodeText(Uint8Array.from(Buffer.from(file("UTF-16"), "utf8")), ""))).toEqual(read);
  });

  it("is written and read with a character XML has no place for in a name", () => {
    const lib = { ...emptyLibrary(), feeds: [newFeed("https://a.example/feed", "A\u0008B 😀")] };
    expect(parseOpml(writeOpml("Feeds", lib)).map((e) => e.title)).toEqual(["AB 😀"]);
    expect(parseOpml('<opml><body><outline text="A\u0008B" xmlUrl="https://a.example/feed"/></body></opml>').map((e) => e.title)).toEqual(["AB"]);
  });

  it("finds the feeds inside another feed's outline", () => {
    const text = '<opml><body><outline text="News"><outline text="A" xmlUrl="https://a.example/feed"><outline text="B" xmlUrl="https://b.example/feed"/></outline></outline></body></opml>';
    expect(parseOpml(text).map((e) => [e.title, e.folder])).toEqual([["A", "News"], ["B", "News"]]);
  });
});

describe("opml addresses", () => {
  it("imports http and feed addresses as https, the only one that loads", () => {
    const text = `<opml><body><outline xmlUrl="http://a.example/feed" text="A"/><outline xmlUrl="feed://b.example/rss" text="B"/><outline xmlUrl="https://a.example/feed" text="A again"/></body></opml>`;
    expect(parseOpml(text).map((e) => e.url)).toEqual(["https://a.example/feed", "https://b.example/rss"]);
  });

  it("leaves newsletter addresses out of the export: whoever has one can read them", () => {
    const secret = `https://loader.example/newsletters/abcdefghjkmn/${"0".repeat(32)}`;
    const [lib] = importOpml(emptyLibrary(), [{ url: "https://a.example/feed", title: "A", folder: null }, { url: secret, title: "Newsletters", folder: null }], () => "id");
    expect(writeOpml("Reader", lib)).not.toContain("newsletters");
    expect(writeOpml("Reader", lib)).toContain("https://a.example/feed");
  });
});

describe("sanitize", () => {
  it("removes scripts and handlers, fixes links and pictures", () => {
    const html = sanitizeArticle(
      '<p onclick="x()">Hi <a href="/more">more</a></p><script>alert(1)</script><img src="http://a.example/p.jpg"><img src="data:image/png;base64,xx">',
      "https://a.example/post",
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
    expect(html).toContain('href="https://a.example/more"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('src="https://a.example/p.jpg"');
    expect(html).not.toContain("data:");
  });

  it("turns players and embeds into cards that carry their players", () => {
    const html = sanitizeArticle(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"><p>fallback</p></iframe><iframe src="//player.vimeo.com/video/123"></iframe>' +
        '<iframe src="https://posts.example/embed/9"></iframe><iframe src="javascript:alert(1)"></iframe><video poster="/p.jpg"><source src="/v.mp4"></video>',
      "https://a.example/post",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("iframe, video, source")).toBeNull();
    expect(html).not.toContain("javascript:");
    const cards = Array.from(doc.querySelectorAll("a.embed")).map((a) => [a.getAttribute("href"), a.querySelector("img")?.getAttribute("src") ?? null, a.getAttribute("target")]);
    expect(cards).toEqual([
      ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", "_blank"],
      ["https://vimeo.com/123", null, "_blank"],
      ["https://posts.example/embed/9", null, "_blank"],
      ["https://a.example/v.mp4", "https://a.example/p.jpg", "_blank"],
    ]);
    expect(doc.querySelector("a.embed img")?.getAttribute("referrerpolicy")).toBe("no-referrer");
    // The players the reader shows in their place; the unknown embed has none and only opens.
    expect(Array.from(doc.querySelectorAll("a.embed")).map((a) => a.getAttribute("data-player"))).toEqual([
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1",
      "https://player.vimeo.com/video/123",
      null,
      "https://a.example/v.mp4",
    ]);
  });

  it("puts the player in a clicked card's place, sandboxed, with Open in … under it", () => {
    document.body.innerHTML = sanitizeArticle('<p>a</p><iframe src="https://open.spotify.com/embed/track/abc"></iframe><iframe src="https://posts.example/1"></iframe>', "https://a.example/post");
    const [spotify, other] = Array.from(document.querySelectorAll<HTMLAnchorElement>("a.embed"));
    expect(spotify.textContent).toContain("Spotify");
    expect(playEmbed(other)).toBe(false);
    expect(playEmbed(spotify)).toBe(true);
    const frame = document.querySelector<HTMLIFrameElement>(".embed-player iframe")!;
    expect(frame.getAttribute("src")).toBe("https://open.spotify.com/embed/track/abc");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
    expect(frame.style.height).toBe("352px");
    const open = document.querySelector<HTMLAnchorElement>(".embed-open")!;
    expect(open.getAttribute("href")).toBe("https://open.spotify.com/track/abc");
    expect(open.textContent).toBe("Open in Spotify");
    expect(document.querySelectorAll("a.embed")).toHaveLength(1);
  });

  it("shows every player straight away, without playing it, and keeps cards without one", () => {
    document.body.innerHTML = sanitizeArticle(
      '<iframe src="https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/1"></iframe><iframe src="https://bandcamp.com/EmbeddedPlayer/album=1/size=large/"></iframe>' +
        '<iframe src="https://posts.example/1"></iframe><video src="/v.mp4"></video>',
      "https://a.example/post",
    );
    playAll(document.body);
    const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>(".embed-player iframe")).map((f) => f.getAttribute("src"));
    expect(frames).toEqual(["https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/1", "https://bandcamp.com/EmbeddedPlayer/album=1/size=large/"]);
    expect(document.querySelector<HTMLVideoElement>(".embed-player video")?.autoplay).toBe(false);
    expect(Array.from(document.querySelectorAll("a.embed")).map((a) => a.getAttribute("href"))).toEqual(["https://posts.example/1"]);
  });

  it("knows the article already shows its picture, also with & in the address", () => {
    const url = "https://img.example/a.jpg?w=800&h=400";
    const html = sanitizeArticle(`<p>x</p><img src="${url}">`, "https://a.example/post");
    expect(html).toContain("&amp;");
    expect(showsPicture(html, url)).toBe(true);
    expect(showsPicture(html, "https://img.example/b.jpg")).toBe(false);
    expect(showsPicture(html, "https://img.example/a-1024x683.jpg?w=300")).toBe(true);
  });

  // Android's ArticleBlocksTest has the same ones.
  it("knows the same picture by a name that says something", () => {
    const substack = "https://substackcdn.com/image/fetch/w_1456,c_limit/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F1a2b_1200x800.png";
    expect(isSameImage(substack, "https://substack-post-media.s3.amazonaws.com/public/images/1a2b_1200x800.png")).toBe(true);
    expect(isSameImage("https://a.com/wp/photo-1024x768.jpg", "https://a.com/wp/photo.jpg?w=2000")).toBe(true);
    expect(isSameImage("https://a.com/x/photo@2x.png", "https://cdn.a.com/photo.png")).toBe(true);
    expect(isSameImage("https://i3.ytimg.com/vi/abc/hqdefault.jpg", "https://i.ytimg.com/vi/abc/hqdefault.jpg")).toBe(true);
    expect(isSameImage("https://i3.ytimg.com/vi/abc/hqdefault.jpg", "https://i.ytimg.com/vi/xyz/hqdefault.jpg")).toBe(false);
    expect(isSameImage("https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=400", "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=2000")).toBe(true);
    expect(isSameImage("https://a.com/image.php?id=5", "https://a.com/image.php?id=5")).toBe(true);
    expect(isSameImage("https://a.com/image.php?id=5", "https://a.com/image.php?id=6")).toBe(false);
    expect(isSameImage("https://a.com/1/large", "https://a.com/2/large")).toBe(false);
    // Names that many sites give every picture.
    expect(isSameImage("https://i.guim.co.uk/img/a/master/5000.jpg?width=140", "https://i.guim.co.uk/img/a/master/5000.jpg?width=700")).toBe(true);
    for (const name of ["5000.jpg", "hqdefault.jpg", "image.png", "image-asset.jpeg", "IMAGE-2.png"]) expect(isSameImage(`https://a.com/1/${name}`, `https://a.com/2/${name}`), name).toBe(false);
    expect(isSameImage("https://a.com/_next/image?url=%2Fimg%2Fcat.jpg&w=640&q=75", "https://a.com/_next/image?w=1200&url=%2Fimg%2Fcat.jpg")).toBe(true);
    expect(isSameImage("https://a.com/_next/image?url=%2Fimg%2Fcat.jpg&w=640", "https://a.com/_next/image?url=%2Fimg%2Fdog.jpg&w=640")).toBe(false);
  });

  it("takes a page's title, not that of a drawing in it", () => {
    expect(parsePageInfo("<body><svg><title>Logo</title></svg><p>x</p>", "https://a.example/").title).toBeNull();
    expect(parsePageInfo("<title> Page </title><body><svg><title>Logo</title></svg>", "https://a.example/").title).toBe("Page");
  });

  it("waits for a tap before loading a Mastodon post: any website can be its server", () => {
    document.body.innerHTML = sanitizeArticle(
      '<iframe src="https://anyone.example/@a/1/embed"></iframe><iframe src="https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/1"></iframe>',
      "https://a.example/post",
    );
    playAll(document.body);
    expect(Array.from(document.querySelectorAll(".embed-player iframe")).map((f) => f.getAttribute("src"))).toEqual(["https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/1"]);
    const card = document.querySelector<HTMLAnchorElement>("a.embed")!;
    expect([card.getAttribute("data-kind"), card.getAttribute("data-waits")]).toEqual(["mastodon", "true"]);
    playEmbed(card);
    expect(document.querySelectorAll(".embed-player iframe")).toHaveLength(2);
  });

  it("loads nothing of a video before Play, and follows the pictures' rules for it", () => {
    const clean = (html: string) => sanitizeArticle(html, "https://a.example/post");
    document.body.innerHTML = clean('<video src="/v.mp4" poster="/p.jpg" autoplay></video>');
    playAll(document.body);
    const video = document.querySelector<HTMLVideoElement>(".embed-player video")!;
    expect([video.preload, video.getAttribute("poster")]).toEqual(["none", "https://a.example/p.jpg"]);
    const pixels = [
      '<video src="/v.mp4" width="1" height="1"></video>',
      '<video src="/v.mp4" style="width:1px;height:1px"></video>',
      '<video src="https://pixel.wp.com/v.gif"></video>',
      '<video><source src="https://pixel.wp.com/v.gif"></video>',
    ];
    for (const html of pixels) expect(clean(`<p>x</p>${html}`), html).not.toMatch(/v\.mp4|pixel\.wp/);
    expect(clean('<video poster="https://pixel.wp.com/p.gif"><source src="https://pixel.wp.com/v.gif"><source src="/v.mp4"></video>')).toMatch(/^(?!.*pixel\.wp).*a\.example\/v\.mp4/s);
  });

  it("only links to a player with an address no service has", () => {
    const long = embedFor("https://www.youtube.com/embed/dQw4w9WgXcQ?x=" + "a".repeat(5000), "https://a.example/")!;
    expect([long.kind, long.player]).toEqual(["other", null]);
  });

  it("knows the posts, maps, pens and GIFs of the common services, as Android does", () => {
    const bluesky = embedOf("https://embed.bsky.app/embed/did:plc:abc123/app.bsky.feed.post/3kxyz");
    expect([bluesky.kind, bluesky.url, bluesky.player, bluesky.size?.fitsContent]).toEqual(["bluesky", "https://bsky.app/profile/did:plc:abc123/post/3kxyz", "https://embed.bsky.app/embed/did:plc:abc123/app.bsky.feed.post/3kxyz", true]);
    const mastodon = embedOf("https://mastodon.social/@Gargron/112345678901234567/embed");
    expect([mastodon.kind, mastodon.url]).toEqual(["mastodon", "https://mastodon.social/@Gargron/112345678901234567"]);
    const threads = embedOf("https://www.threads.com/@zuck/post/C8abc_1/embed");
    expect([threads.kind, threads.url]).toEqual(["threads", "https://www.threads.net/@zuck/post/C8abc_1"]);
    const reddit = embedOf("https://embed.reddit.com/r/Android/comments/1abcde/some_title/?utm_source=embedv2");
    expect([reddit.kind, reddit.url, reddit.player]).toEqual(["reddit", "https://www.reddit.com/r/Android/comments/1abcde/some_title/", "https://embed.reddit.com/r/Android/comments/1abcde/some_title/?embed=true"]);
    const twitch = embedOf("https://player.twitch.tv/?video=v123456&parent=example.com&autoplay=true");
    expect([twitch.kind, twitch.url, twitch.player]).toEqual(["twitch", "https://www.twitch.tv/videos/123456", "https://player.twitch.tv/?video=v123456&parent=content.wim.to&autoplay=false"]);
    expect(embedOf("https://clips.twitch.tv/embed?clip=FunnyClip&parent=example.com").url).toBe("https://clips.twitch.tv/FunnyClip");
    expect(embedOf("https://www.google.com/maps/embed?pb=!1m18!1m12").kind).toBe("googleMaps");
    expect(embedOf("https://www.google.co.uk/maps/embed?pb=!1m18").kind).toBe("googleMaps");
    expect(embedOf("https://maps.google.be/maps/embed?pb=!1m18").kind).toBe("googleMaps");
    // Only Google's own domains: "google." followed by someone else's site is not Google.
    expect(embedOf("https://www.google.evil.example/maps/embed?pb=!1m18").kind).not.toBe("googleMaps");
    expect(embedOf("https://www.google.co.nl/maps/embed?pb=!1m18").kind).not.toBe("googleMaps");
    const pen = embedOf("https://codepen.io/someone/embed/preview/abcDEF?default-tab=result");
    expect([pen.kind, pen.url, pen.size?.height]).toEqual(["codepen", "https://codepen.io/someone/pen/abcDEF", 400]);
    // It starts its author's scripts as soon as it is there: only after a click.
    expect(pen.waits).toBe(true);
    const gif = embedOf("https://giphy.com/embed/xT9IgG50Fb7Mi0prBC");
    expect([gif.kind, gif.url]).toEqual(["giphy", "https://giphy.com/gifs/xT9IgG50Fb7Mi0prBC"]);
    expect(embedOf("https://example.com/@me/123/other").kind).toBe("other");
  });

  it("turns posts written for a service's script into their players, and keeps other quotes", () => {
    const html = postQuotesToFrames(
      '<blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:abc123/app.bsky.feed.post/3kxyz" data-bluesky-cid="x"><p>Hello</p></blockquote>' +
        '<blockquote class="mastodon-embed" data-embed-url="https://mastodon.social/@Gargron/1123/embed"><a href="https://mastodon.social/@Gargron/1123">Post</a></blockquote>' +
        '<blockquote class="text-post-media" data-text-post-permalink="https://www.threads.net/@zuck/post/C8abc" data-text-post-version="0"><a href="x">Post</a></blockquote>' +
        '<blockquote class="reddit-embed-bq" data-embed-height="500"><a href="https://www.reddit.com/r/Android/comments/1abcde/some_title/">Title</a></blockquote>' +
        '<blockquote class="bluesky-embed"><p>No address</p></blockquote><blockquote><p>A plain quote</p></blockquote>',
    );
    const doc = new DOMParser().parseFromString(sanitizeArticle(html, "https://a.example/post"), "text/html");
    expect(Array.from(doc.querySelectorAll("a.embed")).map((a) => a.getAttribute("data-kind"))).toEqual(["bluesky", "mastodon", "threads", "reddit"]);
    expect(doc.querySelector('a.embed[data-kind="bluesky"]')?.getAttribute("data-fits")).toBe("true");
    expect(Array.from(doc.querySelectorAll("blockquote")).map((q) => q.textContent)).toEqual(["No address", "A plain quote"]);
  });

  it("gives Bandcamp's player the height its site gives it, or one that fits its address", () => {
    const html = sanitizeArticle(
      '<iframe style="border: 0; width: 100%; height: 120px;" src="https://bandcamp.com/EmbeddedPlayer/album=1/size=large/bgcol=333333/artwork=none/tracklist=false/transparent=true/" seamless></iframe>',
      "https://a.example/post",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("a.embed")?.getAttribute("data-height")).toBe("120");
    expect(embedFor("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/", "https://a.example/", 208)?.size?.height).toBe(208);
    const height = (src: string) => embedOf(src).size?.height;
    expect(height("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/tracklist=false/")).toBe(470);
    expect(height("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/artwork=small/")).toBe(120);
    expect(height("https://bandcamp.com/EmbeddedPlayer/album=1/size=small/")).toBe(42);
    expect(height("https://bandcamp.com/EmbeddedPlayer/album=1/")).toBe(120);
    expect(embedOf("https://open.spotify.com/embed/track/abc", 80).size?.height).toBe(352);
  });

  it("reads the height a site gives an iframe, in pixels only", () => {
    expect(statedHeight(null, "border: 0; width: 100%; height: 120px;")).toBe(120);
    expect(statedHeight("470", "height:120px")).toBe(120);
    expect(statedHeight("208", null)).toBe(208);
    expect(statedHeight("208px", "width: 100%")).toBe(208);
    expect(statedHeight("100%", "max-height: 300px")).toBeNull();
    expect(statedHeight("5", null)).toBeNull();
    expect(statedHeight(null, null)).toBeNull();
  });

  it("reads the height a post's frame asks for, within bounds", () => {
    expect(heightFromMessage({ id: "a", height: 480.2 })).toBe(481);
    expect(heightFromMessage({ type: "setHeight", id: 1, height: 600 })).toBe(600);
    expect(heightFromMessage('{"type":"resize.embed","data":512}')).toBe(512);
    expect(heightFromMessage('{"type":"MEASURE","details":{"height":700}}')).toBe(700);
    expect(heightFromMessage({ height: 99999 })).toBe(3000);
    expect(heightFromMessage({ height: 10 })).toBeNull();
    expect(heightFromMessage("not json")).toBeNull();
    expect(heightFromMessage({ type: "other" })).toBeNull();
  });

  it("leaves out pictures and embed previews when Show images is off, but keeps the cards", () => {
    const html = sanitizeArticle('<p>Text<img src="https://a.example/p.jpg"></p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>', "https://a.example/post", false);
    expect(html).not.toContain("<img");
    expect(html).toContain('class="embed"');
    expect(html).toContain("Text");
  });
});

describe("full articles from the web", () => {
  it("keeps small pictures small and drops tracking pixels", () => {
    const html = sanitizeArticle(
      '<p>Hi <img src="https://a.example/smile.png" width="16" height="16"> there</p>' +
        '<img src="https://a.example/photo.jpg" width="1200" height="800" style="width:100%">' +
        '<img src="https://a.example/logo.png" height="24">' +
        '<img src="https://s.w.org/images/core/emoji/15/svg/1f600.svg">' +
        '<img src="https://a.example/p.gif" width="1" height="1"><img src="https://stats.wordpress.com/b.gif">' +
        '<img src="https://a.example/wide.jpg" width="100%">',
      "https://a.example/post",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const images = Array.from(doc.querySelectorAll("img")).map((img) => [img.getAttribute("src"), img.getAttribute("width"), img.getAttribute("class")]);
    expect(images).toEqual([
      ["https://a.example/smile.png", "16", "small"],
      ["https://a.example/photo.jpg", "1200", null],
      ["https://a.example/logo.png", "24", "small"],
      ["https://s.w.org/images/core/emoji/15/svg/1f600.svg", "20", "small"],
      ["https://a.example/wide.jpg", null, null],
    ]);
    // The height only where it keeps room for a picture of which both are known.
    expect(Array.from(doc.querySelectorAll("[height]")).map((img) => [img.getAttribute("src"), img.getAttribute("height")])).toEqual([["https://a.example/photo.jpg", "800"]]);
  });

  it("uses the largest picture a lazy-loading page offers", () => {
    const html = sanitizeArticle(
      '<img src="data:image/gif;base64,R0lGOD" data-src="/lazy.jpg"><img src="/s.jpg" srcset="/s.jpg 400w, /l.jpg 1600w, /m.jpg 800w">',
      "https://a.example/post",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(Array.from(doc.querySelectorAll("img")).map((img) => img.getAttribute("src"))).toEqual(["https://a.example/lazy.jpg", "https://a.example/l.jpg"]);
    expect(html).not.toContain("srcset");
  });

  it("keeps the commas in Substack's picture addresses", () => {
    const srcset = "https://substackcdn.com/image/fetch/$s_!aB1c!,w_424,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png 424w, https://substackcdn.com/image/fetch/$s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png 1456w,https://substackcdn.com/image/fetch/$s_!aB1c!,w_848,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png 848w";
    expect(parseSrcset(srcset)).toEqual([
      { url: "https://substackcdn.com/image/fetch/$s_!aB1c!,w_424,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png", descriptor: "424w" },
      { url: "https://substackcdn.com/image/fetch/$s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png", descriptor: "1456w" },
      { url: "https://substackcdn.com/image/fetch/$s_!aB1c!,w_848,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png", descriptor: "848w" },
    ]);
    expect(parseSrcset("a.jpg, b.jpg 2x")).toEqual([{ url: "a.jpg", descriptor: "" }, { url: "b.jpg", descriptor: "2x" }]);
    expect(parseSrcset(" a,b.jpg,, ")).toEqual([{ url: "a,b.jpg", descriptor: "" }]);
    const html = sanitizeArticle(`<figure><picture><source srcset="${srcset}"><img src="https://substackcdn.com/image/fetch/$s_!aB1c!,w_848,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png" srcset="${srcset}" width="1456"></picture></figure>`, "https://x.substack.com/p/post");
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("https://substackcdn.com/image/fetch/$s_!aB1c!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fpic.png");
  });

  it("turns two line breaks into a paragraph gap, and keeps a single one", () => {
    const html = sanitizeArticle("<div>One<br><br>Two<br/> <br>Three<br>still three</div>", "https://a.example/");
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll(".gap")).toHaveLength(2);
    expect(doc.querySelectorAll("br")).toHaveLength(1);
    expect(doc.body.textContent).toBe("OneTwo Threestill three");
  });

  it("keeps sound players, under the pictures' rules", () => {
    const html = sanitizeArticle(
      '<audio autoplay src="/episode.mp3"><track src="https://a.example/t.vtt"></audio>' +
        '<audio controls><source src="http://cdn.example/a.ogg"><source src="https://stats.wordpress.com/b.mp3"></audio>' +
        '<audio src="javascript:alert(1)"></audio><audio src="https://pixel.wp.com/c.mp3"></audio><source src="https://a.example/stray.mp3">',
      "https://blog.example/post",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const players = Array.from(doc.querySelectorAll("audio"));
    expect(players).toHaveLength(2);
    expect(players[0].getAttribute("src")).toBe("https://blog.example/episode.mp3");
    expect(players[0].getAttribute("preload")).toBe("none");
    expect(players[0].hasAttribute("controls")).toBe(true);
    expect(players[0].hasAttribute("autoplay")).toBe(false);
    expect(players[0].querySelector("track")).toBeNull();
    // http becomes https; the tracking address goes.
    expect(Array.from(players[1].querySelectorAll("source")).map((x) => x.getAttribute("src"))).toEqual(["https://cdn.example/a.ogg"]);
    expect(doc.querySelectorAll("source")).toHaveLength(1);
  });

  it("holds a picture's other versions to the pictures' rules", () => {
    const html = sanitizeArticle(
      '<picture><source srcset="/a.webp 400w, /b.webp 800w" type="image/webp"><source srcset="https://doubleclick.net/x.png"><img src="/a.jpg"></picture>',
      "https://blog.example/post",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(Array.from(doc.querySelectorAll("source")).map((x) => x.getAttribute("srcset"))).toEqual(["https://blog.example/a.webp 400w, https://blog.example/b.webp 800w"]);
    expect(sanitizeArticle('<picture><source srcset="https://a.example/a.webp"><img src="https://a.example/a.jpg"></picture>', "https://blog.example/", false)).not.toContain("a.webp");
  });

  it("drops sizes from everything but pictures", () => {
    expect(sanitizeArticle('<table width="900"><tr><td height="40">x</td></tr></table>', "https://a.example/")).not.toMatch(/width|height/);
  });
});

describe("embeds", () => {
  it("finds YouTube and Vimeo videos in their player addresses", () => {
    expect(embedFor("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0", "https://a.example/")?.url).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(embedFor("https://youtu.be/dQw4w9WgXcQ", "https://a.example/")?.kind).toBe("youtube");
    expect(embedFor("https://vimeo.com/video/42", "https://a.example/")).toEqual({ kind: "vimeo", url: "https://vimeo.com/42", thumbnailUrl: null, player: "https://player.vimeo.com/video/42", size: VIDEO_SIZE });
    expect(embedFor("http://posts.example/1", "https://a.example/")).toEqual({ kind: "other", url: "https://posts.example/1", thumbnailUrl: null });
    expect(embedFor("", "https://a.example/")).toBeNull();
    expect(videoEmbed(null, "/p.jpg", "https://a.example/")).toBeNull();
  });

  it("knows the major players, as on Android", () => {
    const base = "https://a.example/";
    const track = embedFor("//open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC?utm_source=generator", base)!;
    expect([track.kind, track.url, track.player, track.size]).toEqual(["spotify", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC", { aspect: 16 / 9, height: 352 }]);
    expect(embedFor("https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M", base)?.size?.height).toBe(352);
    expect(embedFor("https://open.spotify.com/embed-podcast/episode/abc", base)?.url).toBe("https://open.spotify.com/episode/abc");
    const cloud = embedFor("https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/artist/song&color=%23ff5500", base)!;
    expect([cloud.kind, cloud.url, cloud.size?.height]).toEqual(["soundcloud", "https://soundcloud.com/artist/song", 166]);
    const daily = embedFor("https://www.dailymotion.com/embed/video/x8abc12", base)!;
    expect([daily.kind, daily.url, daily.player]).toEqual(["dailymotion", "https://www.dailymotion.com/video/x8abc12", "https://www.dailymotion.com/embed/video/x8abc12"]);
    expect(embedFor("https://geo.dailymotion.com/player.html?video=x8abc12", base)?.url).toBe("https://www.dailymotion.com/video/x8abc12");
    const song = embedFor("https://embed.music.apple.com/be/album/name/123?i=456", base)!;
    expect([song.kind, song.url, song.size?.height]).toEqual(["appleMusic", "https://music.apple.com/be/album/name/123?i=456", 175]);
    expect(embedFor("https://embed.music.apple.com/be/album/name/123", base)?.size?.height).toBe(450);
    expect(embedFor("https://embed.podcasts.apple.com/us/podcast/show/id1", base)?.kind).toBe("applePodcasts");
    expect(embedFor("https://bandcamp.com/EmbeddedPlayer/album=1/size=large/", base)?.kind).toBe("bandcamp");
    const tikTok = embedFor("https://www.tiktok.com/embed/v2/7212345678901234567", base)!;
    expect([tikTok.player, tikTok.size]).toEqual(["https://www.tiktok.com/player/v1/7212345678901234567", VERTICAL_SIZE]);
    expect(embedFor("https://www.youtube.com/live/abcdefgh123", base)?.kind).toBe("youtube");
    // Posts need their sites' scripts: a card that opens the post, no player.
    expect(embedFor("https://platform.twitter.com/embed/Tweet.html?dnt=true&id=1234567890", base)).toEqual({ kind: "x", url: "https://x.com/i/status/1234567890", thumbnailUrl: null });
    expect(embedFor("https://www.instagram.com/p/Cabc_12/embed/captioned", base)).toEqual({ kind: "instagram", url: "https://www.instagram.com/p/Cabc_12/", thumbnailUrl: null });
  });
});

describe("full articles", () => {
  const long = "<p>" + "word ".repeat(400) + "</p>";

  it("loads the page for short texts and for teasers that link to their article", () => {
    expect(needsFullText("<p>Short summary.</p>", "https://a.example/post")).toBe(true);
    expect(needsFullText(long, "https://a.example/post")).toBe(false);
    expect(needsFullText(long + '<a href="http://www.a.example/post/#more">Read full article</a>', "https://a.example/post")).toBe(true);
    expect(needsFullText(long + '<a href="https://a.example/other">Elsewhere</a>', "https://a.example/post")).toBe(false);
    expect(needsFullText(long, null)).toBe(false);
    // A video with its player has nothing more on its page.
    expect(needsFullText('<iframe src="https://www.youtube.com/embed/1"></iframe><p>Short.</p>', "https://www.youtube.com/watch?v=1")).toBe(false);
    expect(needsFullText("", "https://www.youtube.com/watch?v=1")).toBe(true);
    // WordPress puts these under whole articles too.
    expect(needsFullText(long + '<p>The post <a href="https://a.example/post/">T</a> appeared first on <a href="https://a.example">A</a>.</p>', "https://a.example/post")).toBe(false);
    expect(needsFullText(long + '<p><a href="https://a.example/post/#comments">3 comments</a></p>', "https://a.example/post")).toBe(false);
    expect(needsFullText(long + '<p>So they say.<a href="https://a.example/post#fn1">1</a></p>', "https://a.example/post")).toBe(false);
    expect(needsFullText(long + '<p><a href="https://a.example/post#xtor=RSS-1">Read on</a></p>', "https://a.example/post#xtor=RSS-1")).toBe(true);
    expect(needsFullText(long + '<p><a href="https://a.example/post#rss">Read on</a></p>', "https://a.example/post#rss")).toBe(true);
    expect(needsFullText(long + '<p><a href="https://a.example/post#continue-reading">Read on</a></p>', "https://a.example/post")).toBe(true);
    expect(needsFullText(long + '<p><a href="https://a.example/post#more-12">Read on</a></p>', "https://a.example/post")).toBe(true);
    expect(needsFullText(long + '<p><a href="https://a.example/post?utm_source=rss&amp;utm_medium=feed">Read on</a></p>', "https://a.example/post")).toBe(true);
    expect(needsFullText(long + '<p><a href="https://a.example/post">Read on</a></p>', "https://a.example/post/?utm_source=rss")).toBe(true);
    expect(needsFullText(long + '<p><a href="https://a.example/post?page=2">Read on</a></p>', "https://a.example/post")).toBe(false);
    expect(needsFullText(long + '<p><a href="https://a.example/post/">Read more</a></p><p><a href="https://a.example/">A</a></p>', "https://a.example/post")).toBe(true);
  });

  it("starts with the full article for summaries, always when saved (#208)", () => {
    expect(wantsFullText(true, true, true, false)).toBe(true);
    expect(wantsFullText(false, true, true, false)).toBe(false);
    expect(wantsFullText(false, false, true, false)).toBe(true);
    expect(wantsFullText(false, true, true, true)).toBe(true);
    expect(wantsFullText(true, true, false, true)).toBe(false);
  });

  it("keeps the most recently opened articles", () => {
    let index = {};
    const removed: string[] = [];
    for (const [i, link] of ["a", "b", "c", "a", "d"].entries()) {
      const result = touch(index, link, i, 3);
      index = result.index;
      removed.push(...result.removed);
    }
    expect(Object.keys(index).sort()).toEqual(["a", "c", "d"]);
    expect(removed).toEqual(["b"]);
  });
});

describe("reader style", () => {
  it("keeps text sizes in range and repairs stored styles", () => {
    expect(withTextSize(defaultReaderStyle, 99).textSize).toBe(MAX_TEXT_SIZE);
    expect(withTextSize(defaultReaderStyle, 1).textSize).toBe(MIN_TEXT_SIZE);
    expect(readerStyleOf(undefined)).toEqual(defaultReaderStyle);
    expect(readerStyleOf({ font: "sans", textSize: 40, spacing: "wide", background: "sepia", autoDark: "yes" })).toEqual({
      ...defaultReaderStyle,
      font: "sans",
      textSize: MAX_TEXT_SIZE,
      background: "sepia",
    });
  });

  it("uses the dark page when Auto dark is on and the app is dark", () => {
    const sepia = { ...defaultReaderStyle, background: "sepia" as const };
    expect(pageBackground(sepia, true)).toBe("sepia");
    expect(pageBackground({ ...sepia, autoDark: true }, true)).toBe("dark");
    expect(pageBackground({ ...sepia, autoDark: true }, false)).toBe("sepia");
  });

  it("gives the sepia page its own colours, not Tailwind's sepia filter", () => {
    const sepia = pageClass({ ...defaultReaderStyle, background: "sepia" }, false);
    // "sepia" is a Tailwind class that puts a yellow photo filter over the whole page;
    // index.css gives .reader-sepia the page's colours.
    expect(sepia).toBe("reader-sepia");
  });
});

describe("mark as read on scroll", () => {
  it("marks the unread articles above the first one on screen", () => {
    const article = (id: string, read: boolean) => ({ feedUrl: "f", id, title: id, link: null, html: "", imageUrl: null, author: null, publishedAt: null, fetchedAt: 0, read }) as unknown as Article;
    const list = [article("1", false), article("2", true), article("3", false), article("4", false)];
    const all = new Set(list.map(articleKey));
    expect([...scrolledPast(list, 3, all)]).toEqual([articleKey(list[0]), articleKey(list[2])]);
    expect(scrolledPast(list, 0, all).size).toBe(0);
    expect(scrolledPast(list, -1, all).size).toBe(0);
  });

  it("leaves articles that were never on screen, like new ones arriving above", () => {
    const article = (id: string) => ({ feedUrl: "f", id, title: id, link: null, html: "", imageUrl: null, author: null, publishedAt: null, fetchedAt: 0, read: false }) as unknown as Article;
    const list = [article("new"), article("1"), article("2")];
    expect([...scrolledPast(list, 2, new Set([articleKey(list[1]), articleKey(list[2])]))]).toEqual([articleKey(list[1])]);
  });

  it("goes back to the top when new articles arrive above the ones on screen (#394)", () => {
    const before = ["a", "b", "c", "d"];
    expect(arrivedAbove(before, ["new", "a", "b", "c", "d"], ["c", "d"])).toBe(true);
    expect(arrivedAbove(before, ["a", "new", "b", "c", "d"], ["c", "d"])).toBe(true);
    expect(arrivedAbove(before, ["a", "b", "c", "d", "new"], ["b", "c"])).toBe(false);
    expect(arrivedAbove(before, ["a", "c", "d"], ["c", "d"])).toBe(false);
    expect(arrivedAbove(before, ["a", "new", "b"], ["a", "new", "b"])).toBe(false);
    expect(arrivedAbove([], ["new", "a"], ["a"])).toBe(false);
  });

  it("ends Unread in All caught up only with Mark as read on scroll and articles, as on Android", () => {
    expect(showsCaughtUpEnd(true, true, 3)).toBe(true);
    expect(showsCaughtUpEnd(false, true, 3)).toBe(false);
    expect(showsCaughtUpEnd(true, false, 3)).toBe(false);
    expect(showsCaughtUpEnd(true, true, 0)).toBe(false);
  });

  it("brings All caught up in over the last stretch, and with a short list only once you scroll", () => {
    // Far under the last articles: nothing; halfway up the stretch: half; at the top: all.
    expect(caughtUpProgress(900, 240, 2000)).toBe(0);
    expect(caughtUpProgress(120, 240, 2000)).toBe(0.5);
    expect(caughtUpProgress(0, 240, 2000)).toBe(1);
    expect(caughtUpProgress(-5, 240, 2000)).toBe(1);
    // A short list: All caught up rests 100 px from the top, so nothing shows before scrolling.
    expect(caughtUpProgress(100, 240, 100)).toBe(0);
    expect(caughtUpProgress(50, 240, 100)).toBe(0.5);
    expect(caughtUpProgress(0, 240, 0)).toBe(1);
    expect(caughtUpAlpha(0.5)).toBe(0.25);
    expect(caughtUpAlpha(1)).toBe(1);
  });

  it("is reached at the top, as tall as the list's window", () => {
    expect(reachedCaughtUp(0)).toBe(true);
    expect(reachedCaughtUp(0.6)).toBe(true);
    expect(reachedCaughtUp(12)).toBe(false);
    expect(caughtUpHeight(800, 24)).toBe(776);
    expect(caughtUpHeight(100, 24)).toBe(CAUGHT_UP_MIN_HEIGHT);
  });
});

describe("icons", () => {
  it("parses the Android app's icon list and searches it", () => {
    const icons = parseIcons("# comment\nfolder\tfiles\tM0 0h1\nsports-soccer\tsports, activities\tM1 1|M2 2\n");
    expect(icons.get("sports-soccer")!.paths).toEqual(["M1 1", "M2 2"]);
    expect(searchIcons(icons, "soccer").map((i) => i.name)).toEqual(["sports-soccer"]);
    expect(searchIcons(icons, "").map((i) => i.name)).toEqual(["folder", "sports-soccer"]);
  });
});

describe("hostile feed markup", () => {
  it("doesn't freeze on thousands of unclosed tags", () => {
    for (const tag of ["<iframe ", "<iframe>", "<img ", '<blockquote class="']) {
      const started = Date.now();
      sanitizeArticle(`<p>ok</p>${tag.repeat(20_000)}`, "https://a.example/post");
      expect(Date.now() - started).toBeLessThan(3000);
    }
  });

  it("finds no post in thousands of unclosed post quotes, quickly", () => {
    const started = Date.now();
    const html = '<blockquote class="bluesky-embed">'.repeat(20_000);
    expect(postQuotesToFrames(html)).toBe(html);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("still tidies an ordinary iframe with fallback text", () => {
    const html = sanitizeArticle('<iframe src="https://www.youtube.com/embed/abc"><p>fallback</p></iframe>', "https://a.example/post");
    expect(html).not.toContain("fallback");
  });
});

describe("details of other people's files", () => {
  it("reads an OPML entry with an empty title by its text", () => {
    const [feed] = parseOpml('<opml><body><outline title="" text="Tech"><outline title="" text="Blog" xmlUrl="https://a.example/feed"/></outline></body></opml>');
    expect(feed).toMatchObject({ title: "Blog", folder: "Tech" });
  });

  it("keeps a YouTube playlist and the code of an unlisted Vimeo video", () => {
    expect(embedOf("https://www.youtube.com/embed/videoseries?list=PLabc").player).toContain("list=PLabc");
    expect(embedOf("https://player.vimeo.com/video/123456?h=abcdef").player).toContain("h=abcdef");
  });
});

it("a busy feed loader or a dropped connection isn't taken for a site without a feed", async () => {
  const site = (kind: "busy" | "offline" | "notFound") => (url: string) => (url === "https://a.example/" ? Promise.resolve({ text: "<html></html>", url }) : Promise.reject(new FetchError(kind)));
  expect(await findFeed("a.example", site("busy"))).toMatchObject({ kind: "failed", error: { kind: "busy" } });
  expect(await findFeed("a.example", site("offline"))).toMatchObject({ kind: "failed", error: { kind: "offline" } });
  expect(await findFeed("a.example", site("notFound"))).toEqual({ kind: "none" });
});
