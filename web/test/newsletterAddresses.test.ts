import { describe, expect, it } from "vitest";
import { removeTopic, topicsForTags } from "../src/lib/topics";
import type { Article, Feed, Folder, Library } from "../src/lib/library";
import {
  chosenTag,
  pickFor,
  newsletterActivity,
  NO_TAG,
  addressesOf,
  addressOf,
  codeOfFeed,
  forTag,
  isNewsletterEmail,
  isNewsletterFeed,
  missingTags,
  newsletterRows,
  ORPHAN_GRACE_MS,
  orphans,
  oldAddressUntil,
  reconcile,
  senderOf,
  withRenewed,
  hasEnvelopeBadge,
  tagHash,
  tagHashes,
  type NewsletterAddress,
} from "../src/lib/newsletterAddresses";

const feedOf = (code: string) => `https://w.example/newsletters/${code}/0123456789abcdef0123456789abcdef`;
const tech: Folder = { id: "1", title: "Tech", icon: "folder" };
const news: Folder = { id: "topic:news", title: "News", icon: "folder" };
const feed = (url: string, title: string, folderId: string | null = null, renamed = false): Feed => ({ url, title, siteUrl: null, folderId, iconUrl: null, renamed });
const lib = (feeds: Feed[], folders: Folder[]): Library => ({ feeds, folders, articles: [], items: [], readElsewhere: {} }) as unknown as Library;

async function address(code: string, tagId: string | null, createdAt = 0): Promise<NewsletterAddress> {
  return { code, tagHash: await tagHash(tagId), address: `content+${code}@in.wim.to`, feedUrl: feedOf(code), createdAt, oldUntil: null };
}

describe("newsletter addresses (newsletterAddresses.ts), as on Android", () => {
  it("recognises a newsletter email's page, by its own link and by the old one", () => {
    const id = "0123456789abcdef";
    expect(isNewsletterEmail(`https://w.example/newsletters/k7q2m9abcdef/e/${id}/${"b".repeat(32)}`)).toBe(true);
    expect(isNewsletterEmail(`${feedOf("k7q2m9abcdef")}/${id}`)).toBe(true);
    expect(isNewsletterEmail(feedOf("k7q2m9abcdef"))).toBe(false);
    expect(isNewsletterEmail("https://example.com/article")).toBe(false);
    expect(isNewsletterEmail(null)).toBe(false);
  });

  it("recognises a newsletter address's feed, and reads the feed loader's answer", () => {
    const url = feedOf("k7q2m9abcdef");
    expect(codeOfFeed(url)).toBe("k7q2m9abcdef");
    expect(isNewsletterFeed(url)).toBe(true);
    expect(codeOfFeed("https://example.com/feed.xml")).toBeNull();
    const hash = "a".repeat(64);
    expect(addressesOf({ addresses: [{ code: "k7q2m9abcdef", tagHash: hash, address: "a@b", feedUrl: url, createdAt: 5 }, { code: "x" }] })).toEqual([
      { code: "k7q2m9abcdef", tagHash: hash, address: "a@b", feedUrl: url, createdAt: 5, oldUntil: null },
    ]);
    expect(addressOf({ code: "k7q2m9abcdef", address: "a", feedUrl: url, oldUntil: 99 })?.oldUntil).toBe(99);
    expect(addressOf({ code: "k7q2m9abcdef", tagHash: null, address: "a", feedUrl: url })?.tagHash).toBeNull();
    // A feed address that doesn't belong to the code is refused.
    expect(addressOf({ code: "aaaaaaaaaaaa", address: "a", feedUrl: url })).toBeNull();
  });

  it("after Get a new address: the new address takes the old one's place, and the old one shows until it stops", async () => {
    const first = await address("aaaaaaaaaaaa", "1");
    const other = await address("bbbbbbbbbbbb", null);
    const renewed = { ...first, address: "content+cccccccccccc@in.wim.to", oldUntil: 1000 };
    const list = withRenewed([first, other], renewed);
    expect(list).toEqual([renewed, other]);
    // Same code and feed: the library's Newsletters feed stays as it is.
    expect(list[0].feedUrl).toBe(first.feedUrl);
    expect(oldAddressUntil(renewed, 999)).toBe(1000);
    expect(oldAddressUntil(renewed, 1000)).toBeNull();
    expect(oldAddressUntil(first, 0)).toBeNull();
  });

  it("knows a tag only by a hash of its id, the same as Android's", async () => {
    expect(await tagHash("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await tagHash("topic:news")).not.toContain("news");
    expect(await tagHash(null)).toBeNull();
  });

  it("asks once for every tag's and No tag's address", async () => {
    const hashes = await tagHashes([tech, news]);
    const made = [await address("aaaaaaaaaaaa", "1")];
    expect(missingTags([tech, news], hashes, made)).toEqual(["topic:news", null]);
    expect(missingTags([tech], hashes, [...made, await address("bbbbbbbbbbbb", null)])).toEqual([]);
    expect(forTag(made, hashes, "1")?.code).toBe("aaaaaaaaaaaa");
    expect(forTag(made, hashes, null)).toBeUndefined();
  });

  it("removes an address whose tag is gone after a day, never the one without a tag", async () => {
    const list = [await address("aaaaaaaaaaaa", "gone", 0), await address("bbbbbbbbbbbb", "new", 2 * ORPHAN_GRACE_MS), await address("cccccccccccc", null), await address("dddddddddddd", "1")];
    expect(orphans(lib([], [tech]), await tagHashes([tech]), list, 2 * ORPHAN_GRACE_MS + 1).map((a) => a.code)).toEqual(["aaaaaaaaaaaa"]);
  });

  it("keeps the address of a tag that became part of another, with its feed there", async () => {
    // Two devices called a tag Tech: topicsForTags made them one, the feeds of both under it.
    const twin: Folder = { ...tech, id: "2" };
    const [a, b] = [await address("aaaaaaaaaaaa", "1"), await address("bbbbbbbbbbbb", "2")];
    const both = topicsForTags(lib([feed(a.feedUrl, "Newsletters", "1", true), feed(b.feedUrl, "Newsletters", "2", true)], [tech, twin]));
    expect(both.folders).toEqual([tech]);
    const hashes = await tagHashes(both.folders);
    expect(orphans(both, hashes, [a, b], 2 * ORPHAN_GRACE_MS)).toEqual([]);
    expect(reconcile(both, hashes, [a, b], "Newsletters").feeds.map((f) => [f.url, f.folderId])).toEqual([[a.feedUrl, "1"], [b.feedUrl, "1"]]);
    // Removing the tag removes both.
    const without = removeTopic(both, "1");
    expect(without.feeds).toEqual([]);
    expect(orphans(without, new Map(), [a, b], 2 * ORPHAN_GRACE_MS).map((x) => x.code)).toEqual([a.code, b.code]);
  });

  it("gives the library one Newsletters feed per tag, under that tag", async () => {
    const a = await address("aaaaaaaaaaaa", "1");
    const b = await address("bbbbbbbbbbbb", null);
    const blog = feed("https://example.com/feed.xml", "Blog", "1");
    const hashes = await tagHashes([tech]);
    const result = reconcile(lib([blog], [tech]), hashes, [a, b], "Newsletters");
    expect(result.feeds.map((f) => f.url)).toEqual([blog.url, a.feedUrl, b.feedUrl]);
    const tagged = result.feeds.find((f) => f.url === a.feedUrl)!;
    expect(tagged).toMatchObject({ folderId: "1", title: "Newsletters", renamed: true, tags: ["Tech"] });
    expect(result.feeds.find((f) => f.url === b.feedUrl)!.folderId).toBeNull();
    // Nothing to do: the same library.
    expect(reconcile(result, hashes, [a, b], "Nieuwsbrieven")).toBe(result);
  });

  it("removes newsletter feeds of no address or of a tag that is gone; a moved one goes back", async () => {
    const a = await address("aaaaaaaaaaaa", "1");
    const gone = await address("bbbbbbbbbbbb", "gone");
    const start = lib([feed(a.feedUrl, "Newsletters", "topic:news", true), feed(gone.feedUrl, "Newsletters", null, true), feed(feedOf("cccccccccccc"), "Made by name", "1")], [tech, news]);
    const result = reconcile(start, await tagHashes([tech, news]), [a, gone], "Newsletters");
    expect(result.feeds.map((f) => [f.url, f.folderId])).toEqual([[a.feedUrl, "1"]]);
  });

  it("removing a tag removes its newsletter feed; its other feeds stay without a tag", () => {
    const newsletter = feed(feedOf("aaaaaaaaaaaa"), "Newsletters", "1", true);
    const blog = feed("https://example.com/feed.xml", "Blog", "1");
    const removed = removeTopic(lib([newsletter, blog], [tech]), "1");
    expect(removed.feeds.map((f) => [f.url, f.folderId])).toEqual([[blog.url, null]]);
  });

  it("lists every tag in its order, then No tag, each with its address", async () => {
    const a = await address("aaaaaaaaaaaa", "topic:news");
    const rows = newsletterRows([tech, news], await tagHashes([tech, news]), [a]);
    expect(rows.map((r) => r.topic?.id ?? null)).toEqual(["1", "topic:news", null]);
    expect(rows.map((r) => r.address?.code ?? null)).toEqual([null, "aaaaaaaaaaaa", null]);
  });
});

describe("the Newsletter feed page", () => {
  it("opens the Newsletters page on a feed's tag, else No tag", () => {
    const feeds = [
      { url: "https://in.example/newsletters/aaaaaaaaaaaa/t", title: "Newsletters", folderId: "topic:news" },
      { url: "https://in.example/newsletters/bbbbbbbbbbbb/t", title: "Newsletters", folderId: null },
    ] as Feed[];
    expect(pickFor(feeds, feeds[0].url)).toBe("topic:news");
    expect(pickFor(feeds, feeds[1].url)).toBe(NO_TAG);
    expect(pickFor(feeds, "https://gone.example/feed")).toBe(NO_TAG);
  });

  it("shows the tag picked while it is a tag, else the first tag, else No tag", () => {
    const tags = [tech, news];
    expect(chosenTag(tags, null)).toBe("1");
    expect(chosenTag(tags, "topic:news")).toBe("topic:news");
    expect(chosenTag(tags, NO_TAG)).toBeNull();
    expect(chosenTag(tags, "gone")).toBe("1");
    expect(chosenTag([], null)).toBeNull();
  });

  it("counts a newsletter feed's articles and finds the newest", () => {
    const url = "https://feeds.example/newsletters/aaaaaaaaaaaa/0123456789abcdef0123456789abcdef";
    const article = (feedUrl: string, id: string, publishedAt: number | null, fetchedAt: number): Article => ({ feedUrl, id, title: id, link: null, author: null, html: "", publishedAt, fetchedAt, read: false, imageUrl: null });
    const articles = [article(url, "a", 100, 500), article(url, "b", null, 300), article("https://other.example/feed", "c", 900, 900)];
    expect(newsletterActivity(articles, url)).toEqual({ count: 2, newestAt: 300 });
    expect(newsletterActivity(articles, "https://none.example/feed")).toEqual({ count: 0, newestAt: null });
  });
});

describe("a newsletter's sender", () => {
  const newsletters: Feed = { url: "https://w.example/newsletters/k7q2m9abcdef/0123456789abcdef0123456789abcdef", title: "Newsletters", siteUrl: null, folderId: "1", iconUrl: null, renamed: false };
  const article = (author: string | null, authorUrl: string | null, feedUrl = newsletters.url): Article => ({
    feedUrl,
    id: "1",
    title: "Issue",
    link: null,
    author,
    html: "",
    publishedAt: null,
    fetchedAt: 0,
    read: false,
    imageUrl: null,
    authorUrl,
  });

  it("shows the sender's name and their website's icon", () => {
    expect(senderOf(newsletters, article("The Weekly", "https://Weekly.example/"))).toEqual({
      url: "https://weekly.example",
      title: "The Weekly",
      siteUrl: null,
      folderId: "1",
      iconUrl: "https://weekly.example/favicon.ico",
      renamed: false,
    });
  });

  it("keeps the envelope without the sender's website (older emails)", () => {
    expect(senderOf(newsletters, article("The Weekly", null))).toEqual({ ...newsletters, title: "The Weekly" });
    expect(senderOf(newsletters, article("The Weekly", "http://weekly.example"))).toEqual({ ...newsletters, title: "The Weekly" });
    expect(senderOf(newsletters, article("The Weekly", "https://weekly.example/path"))).toEqual({ ...newsletters, title: "The Weekly" });
  });

  it("leaves the feed as it is without a sender, or for any other feed", () => {
    expect(senderOf(newsletters, article(" ", "https://weekly.example"))).toBeNull();
    expect(senderOf(undefined, article("The Weekly", "https://weekly.example"))).toBeNull();
    const blog: Feed = { ...newsletters, url: "https://blog.example/feed.xml", title: "Blog" };
    expect(senderOf(blog, article("Bo", "https://bo.example", blog.url))).toBeNull();
  });
});

describe("the envelope badge", () => {
  const newsletters: Feed = { url: "https://w.example/newsletters/k7q2m9abcdef/0123456789abcdef0123456789abcdef", title: "Newsletters", siteUrl: null, folderId: null, iconUrl: null, renamed: false };
  it("marks a newsletter shown with its sender's icon, and nothing else", () => {
    const sender: Feed = { ...newsletters, url: "https://weekly.example", title: "The Weekly", iconUrl: "https://weekly.example/favicon.ico" };
    expect(hasEnvelopeBadge(newsletters, sender)).toBe(true);
    expect(hasEnvelopeBadge(newsletters, { ...newsletters, title: "The Weekly" })).toBe(false);
    expect(hasEnvelopeBadge(newsletters, null)).toBe(false);
    const blog: Feed = { ...newsletters, url: "https://blog.example/feed.xml", title: "Blog" };
    expect(hasEnvelopeBadge(blog, blog)).toBe(false);
    expect(hasEnvelopeBadge(undefined, undefined)).toBe(false);
  });

  it("a new address for the same tag takes the newsletters of the old one along", async () => {
    const next = await address("bbbbbbbbbbbb", "1");
    const old = feedOf("aaaaaaaaaaaa");
    const mail = (feedUrl: string, id: string): Article => ({ feedUrl, id, title: id, link: null, author: null, html: "text", publishedAt: 1, fetchedAt: 1, read: false, imageUrl: null });
    const start = { ...lib([feed(old, "Newsletters", "1", true)], [tech]), articles: [mail(old, "1"), mail(old, "2")] };
    const result = reconcile(start, await tagHashes([tech]), [next], "Newsletters");
    expect(result.feeds.map((f) => f.url)).toEqual([next.feedUrl]);
    expect(result.articles.map((a) => [a.feedUrl, a.id])).toEqual([[next.feedUrl, "1"], [next.feedUrl, "2"]]);
  });
});
