import { describe, expect, it } from "vitest";
import type { Item } from "../src/lib/items";
import { chipTags, showsLiked } from "../src/lib/saved";
import { emptyLibrary, feedFoldersToTags, newFeed, type Library } from "../src/lib/library";
import { addTopic, followTopics, feedChipRow, feedChips, inTopicOrder, insertedBefore, moved, removeTopic, reorderTopics, renameTopic, sidebarFeeds, tagWithFeedTopic, topicCounts, topicIdFor, topicNamed, topicNameTaken, topicNames, topicsForTags } from "../src/lib/topics";

const saved = (key: string, ...tags: string[]): Item => ({
  key,
  url: `https://${key}`,
  title: key,
  description: "",
  imageUrl: null,
  feedUrl: null,
  articleId: null,
  createdAt: 1,
  readingList: { state: "toread", addedAt: 1 },
  folder: null,
  service: null,
  bookmark: null,
  liked: false,
  tags,
  note: "",
  highlights: [],
  progress: 0,
});

// The same library as the Android app's TopicsTest.
const library: Library = feedFoldersToTags({
  ...emptyLibrary(),
  feeds: [
    { ...newFeed("https://a/feed", "A"), folderId: "f1" },
    { ...newFeed("https://b/feed", "B"), folderId: "f2" },
    newFeed("https://c/feed", "C"),
  ],
  folders: [
    { id: "f1", title: "Tech", icon: "computer" },
    { id: "f2", title: "News", icon: "newspaper" },
  ],
  items: [saved("x.example/1", "tech", "Recipes"), saved("x.example/2", "News"), saved("x.example/3", "recipes")],
});
const feed = (lib: Library, url: string) => lib.feeds.find((f) => f.url === url)!;
const item = (lib: Library, key: string) => lib.items.find((i) => i.key === key)!;

describe("topics", () => {
  it("gives every tag its topic, made the same on every device", () => {
    const settled = topicsForTags(library);
    expect(settled.folders.map((f) => f.title)).toEqual(["Tech", "News", "Recipes"]);
    expect(settled.folders[2]).toEqual({ id: "topic:recipes", title: "Recipes", icon: "folder" });
    expect(topicIdFor(" RECIPES ")).toBe("topic:recipes");
    expect(topicsForTags(settled)).toBe(settled);
  });

  it("joins topics with the same name, with the feeds of both", () => {
    const twice = { ...library, folders: [...library.folders, { id: "f3", title: "tech", icon: "star" }], feeds: [...library.feeds, { ...newFeed("https://d/feed", "D"), folderId: "f3" }] };
    const joined = topicsForTags(twice);
    expect(joined.folders.map((f) => f.id)).toEqual(["f1", "f2", "topic:recipes"]);
    expect(feed(joined, "https://d/feed").folderId).toBe("f1");
  });

  it("keeps the same one of two topics on every device, whatever their order", () => {
    const [one, two, news] = [{ id: "a1", title: "Work", icon: "star" }, { id: "b2", title: "work", icon: "star" }, { id: "n", title: "News", icon: "star" }];
    const empty = { ...library, feeds: [], articles: [], items: [] };
    expect(topicsForTags({ ...empty, folders: [two, news, one] }).folders.map((f) => f.id)).toEqual(["a1", "n"]);
    expect(topicsForTags({ ...empty, folders: [one, two, news] }).folders.map((f) => f.id)).toEqual(["a1", "n"]);
  });

  it("never adds a second topic with the same name", () => {
    expect(addTopic(library, "new", " news ")).toBe(library);
    expect(addTopic(library, "new", "  ")).toBe(library);
    expect(addTopic(library, "new", " Sports ", "sports-soccer").folders.at(-1)).toEqual({ id: "new", title: "Sports", icon: "sports-soccer" });
    expect(topicNamed(library, "NEWS")?.id).toBe("f2");
  });

  it("renames a topic on its feeds and saved articles", () => {
    const renamed = renameTopic(topicsForTags(library), "f1", "Technology", "memory");
    expect(renamed.folders[0]).toEqual({ id: "f1", title: "Technology", icon: "memory" });
    expect(feed(renamed, "https://a/feed").tags).toEqual(["Technology"]);
    expect(item(renamed, "x.example/1").tags).toEqual(["Technology", "Recipes"]);
    expect(renameTopic(library, "f1", " ", "memory")).toBe(library);
    // Only the name, or only the icon: the other stays as it is.
    expect(renameTopic(renamed, "f1", null, "star").folders.find((f) => f.id === "f1")).toMatchObject({ title: "Technology", icon: "star" });
    expect(renameTopic(renamed, "f1", "Tech", null).folders.find((f) => f.id === "f1")).toMatchObject({ title: "Tech", icon: "memory" });
  });

  it("won't give a tag another tag's name, so tags are never merged", () => {
    const settled = topicsForTags(library);
    expect(renameTopic(settled, "topic:recipes", " news ", "restaurant")).toBe(settled);
    expect(renameTopic(settled, "f1", "News", "computer")).toBe(settled);
    expect(topicNameTaken(settled.folders, "f1", " news ")).toBe(true);
    expect(topicNameTaken(settled.folders, "f2", "News")).toBe(false);
    expect(topicNameTaken(settled.folders, null, "TECH")).toBe(true);
    expect(topicNameTaken(settled.folders, null, "Sports")).toBe(false);
  });

  it("keeps a removed topic's feeds and saved articles, without it", () => {
    const removed = removeTopic(topicsForTags(library), "f1");
    expect(removed.folders.map((f) => f.id)).toEqual(["f2", "topic:recipes"]);
    expect(feed(removed, "https://a/feed").folderId).toBeNull();
    expect(feed(removed, "https://a/feed").tags ?? []).toEqual([]);
    expect(item(removed, "x.example/1").tags).toEqual(["Recipes"]);
    expect(removed.items).toHaveLength(3);
  });

  it("counts feeds and saved articles per topic, and orders names like the topics", () => {
    const settled = topicsForTags(library);
    expect([...topicCounts(settled)]).toEqual([
      ["f1", { feeds: 1, saved: 1, toRead: 1 }],
      ["f2", { feeds: 1, saved: 1, toRead: 1 }],
      ["topic:recipes", { feeds: 0, saved: 2, toRead: 2 }],
    ]);
    expect(inTopicOrder(settled, ["Zoo", "recipes", "News", "tech"])).toEqual(["tech", "News", "recipes", "Zoo"]);
    expect(topicNames(settled)).toEqual(["Tech", "News", "Recipes"]);
  });

  it("gives a saved feed article its feed's topic", () => {
    const article = { feedUrl: "https://a/feed", id: "1", title: "Post", link: "https://a.example/post", author: null, html: "", publishedAt: null, fetchedAt: 0, read: false, imageUrl: null };
    const lib = { ...topicsForTags(library), articles: [article], items: [...library.items, { ...saved("a.example/post"), url: "https://a.example/post", feedUrl: "https://a/feed", articleId: "1" }] };
    expect(item(tagWithFeedTopic(lib, "a.example/post"), "a.example/post").tags).toEqual(["Tech"]);
    // A link that isn't a feed article gets nothing.
    expect(tagWithFeedTopic(lib, "x.example/2")).toBe(lib);
  });

  it("leaves out Feeds' topic chips with nothing in the tab shown, except the one chosen", () => {
    const article = (feedUrl: string, id: string, read: boolean) => ({ feedUrl, id, title: id, link: null, author: null, html: "", publishedAt: null, fetchedAt: 0, read, imageUrl: null });
    const lib = { ...topicsForTags(library), articles: [article("https://a/feed", "1", false), article("https://b/feed", "2", true)] };
    expect(feedChips(lib, "unread", null)).toEqual(["Tech"]);
    expect([...feedChips(lib, "all", null)].sort()).toEqual(["News", "Tech"]);
    expect(feedChips(lib, "unread", "news")).toEqual(["Tech", "News"]);
  });

  it("leaves out the sidebar's topics and feeds with nothing in the tab shown, except the one chosen", () => {
    const article = (feedUrl: string, id: string, read: boolean) => ({ feedUrl, id, title: id, link: null, author: null, html: "", publishedAt: null, fetchedAt: 0, read, imageUrl: null });
    const base = topicsForTags(library);
    const d = { ...newFeed("https://d/feed", "D"), folderId: "f1", tags: ["Tech"] };
    const lib = { ...base, feeds: [...base.feeds, d], articles: [article("https://a/feed", "1", false), article("https://b/feed", "2", true), article("https://c/feed", "3", true)] };
    const shape = (s: ReturnType<typeof sidebarFeeds>) => ({ topics: s.topics.map((x) => [x.folder.title, x.feeds.map((f) => f.url)]), loose: s.loose.map((f) => f.url) });
    // Unread: News (only a read article), D and C (nothing unread) are left out.
    expect(shape(sidebarFeeds(lib, "unread", { kind: "all" }))).toEqual({ topics: [["Tech", ["https://a/feed"]]], loose: [] });
    // All: everything with articles; D has none.
    expect(shape(sidebarFeeds(lib, "all", { kind: "all" }))).toEqual({ topics: [["Tech", ["https://a/feed"]], ["News", ["https://b/feed"]]], loose: ["https://c/feed"] });
    // The topic or feed chosen stays.
    expect(shape(sidebarFeeds(lib, "unread", { kind: "folder", folderId: "f2" })).topics).toEqual([["Tech", ["https://a/feed"]], ["News", []]]);
    expect(shape(sidebarFeeds(lib, "unread", { kind: "tag", tag: "news" })).topics).toEqual([["Tech", ["https://a/feed"]], ["News", []]]);
    expect(shape(sidebarFeeds(lib, "unread", { kind: "feed", feedUrl: "https://b/feed" })).topics).toEqual([["Tech", ["https://a/feed"]], ["News", ["https://b/feed"]]]);
    expect(shape(sidebarFeeds(lib, "unread", { kind: "feed", feedUrl: "https://c/feed" })).loose).toEqual(["https://c/feed"]);
  });

  it("shows Feeds' chips in one row: the topics, or the topic chosen and its feeds", () => {
    const article = (feedUrl: string, id: string, read: boolean) => ({ feedUrl, id, title: id, link: null, author: null, html: "", publishedAt: null, fetchedAt: 0, read, imageUrl: null });
    const base = topicsForTags(library);
    // A second feed in Tech, with only a read article.
    const d = { ...newFeed("https://d/feed", "D"), tags: ["Tech"] };
    const urls = (feeds: { url: string }[]) => feeds.map((f) => f.url);
    const lib = { ...base, feeds: [...base.feeds, d], articles: [article("https://a/feed", "1", false), article("https://b/feed", "2", true), article("https://d/feed", "3", true)] };
    // Nothing chosen: the topics, no feeds.
    // Nothing chosen and a single chip (Tech, the only one with something unread): no row, it would filter nothing.
    expect(feedChipRow(lib, "unread", { kind: "all" })).toEqual({ topics: ["Tech"], chosenTopic: null, feeds: [], loose: [], chosenFeed: null, shown: false, senders: [], chosenSender: null });
    expect(feedChipRow(lib, "all", { kind: "all" }).shown).toBe(true);
    // An unread article in a feed without a topic: that feed is a chip after the topics, so two chips.
    const withLoose = { ...lib, articles: [...lib.articles, article("https://c/feed", "4", false)] };
    const looseRow = feedChipRow(withLoose, "unread", { kind: "all" });
    expect(urls(looseRow.loose)).toEqual(["https://c/feed"]);
    expect(looseRow.shown).toBe(true);
    // Tech is the only topic with something unread, but in two feeds: its chip stays, as it leads to them.
    const twoFeeds = { ...lib, articles: [...lib.articles, article("https://d/feed", "5", false)] };
    expect(feedChipRow(twoFeeds, "unread", { kind: "all" }).shown).toBe(true);
    // Only that loose feed has something unread: one chip again, no row.
    const onlyLoose = { ...lib, articles: [article("https://c/feed", "4", false)] };
    expect(feedChipRow(onlyLoose, "unread", { kind: "all" }).shown).toBe(false);
    // A topic chosen (in any case): that topic alone, then its feeds with something in the tab shown.
    const tech = feedChipRow(lib, "unread", { kind: "tag", tag: "tech" });
    expect(tech.topics).toEqual(["Tech"]);
    expect(tech.chosenTopic).toBe("Tech");
    expect(tech.shown).toBe(true);
    expect(urls(tech.feeds)).toEqual(["https://a/feed"]);
    expect(urls(feedChipRow(lib, "all", { kind: "tag", tag: "Tech" }).feeds)).toEqual(["https://a/feed", "https://d/feed"]);
    // A feed chosen: its topic is lit and the feed stays, even with nothing in the tab shown.
    const one = feedChipRow(lib, "unread", { kind: "feed", feedUrl: "https://d/feed" });
    expect(one.chosenTopic).toBe("Tech");
    expect(one.chosenFeed).toBe("https://d/feed");
    expect(urls(one.feeds)).toEqual(["https://a/feed", "https://d/feed"]);
    // A feed without a topic: no topic is lit, the topics stay, and it stays a chip (lit) even with
    // nothing in the tab shown, so the row stays.
    const loose = feedChipRow(lib, "unread", { kind: "feed", feedUrl: "https://c/feed" });
    expect(loose.chosenTopic).toBeNull();
    expect(urls(loose.loose)).toEqual(["https://c/feed"]);
    expect(loose.shown).toBe(true);
    // A topic chosen: no loose feeds.
    expect(feedChipRow(withLoose, "unread", { kind: "tag", tag: "Tech" }).loose).toEqual([]);
  });

  it("leaves out Saved's topic chips and Liked with nothing in the state shown, except the chosen ones", () => {
    const archived = { ...saved("x.example/9", "Old"), readingList: { state: "archived" as const, addedAt: 1 }, liked: true };
    const lib = topicsForTags({ ...library, items: [...library.items, archived] });
    expect(chipTags(lib, { tab: { kind: "toread" }, likedOnly: false, tags: [] })).toEqual(["tech", "News", "Recipes"]);
    expect(chipTags(lib, { tab: { kind: "archive" }, likedOnly: false, tags: [] })).toEqual(["Old"]);
    expect(chipTags(lib, { tab: { kind: "archive" }, likedOnly: false, tags: ["tech"] })).toEqual(["tech", "Old"]);
    expect(showsLiked(lib, { tab: { kind: "toread" }, likedOnly: false, tags: [] })).toBe(false);
    expect(showsLiked(lib, { tab: { kind: "archive" }, likedOnly: false, tags: [] })).toBe(true);
    expect(showsLiked(lib, { tab: { kind: "toread" }, likedOnly: true, tags: [] })).toBe(true);
  });
});

describe("reordering topics by their chips (#314)", () => {
  const lib = (): Library => {
    let l = emptyLibrary();
    for (const name of ["A", "B", "C"]) l = addTopic(l, name.toLowerCase(), name);
    return l;
  };

  it("puts the topics in the order of the ids, the others after", () => {
    expect(reorderTopics(lib(), ["c", "a"]).folders.map((f) => f.id)).toEqual(["c", "a", "b"]);
    expect(reorderTopics(lib(), ["b", "x", "b"]).folders.map((f) => f.id)).toEqual(["b", "a", "c"]);
    const same = lib();
    expect(reorderTopics(same, ["a", "b", "c"])).toBe(same);
  });

  it("moves one entry and keeps the others in order", () => {
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    // A chip dropped from another group: before the chip it was dropped on, else at the end.
    expect(insertedBefore(["a", "b"], "x", "b")).toEqual(["a", "x", "b"]);
    expect(insertedBefore(["a", "b"], "x", null)).toEqual(["a", "b", "x"]);
    expect(insertedBefore([], "x", "gone")).toEqual(["x"]);
    const same = ["a", "b"];
    expect(moved(same, 0, 5)).toBe(same);
    expect(moved(same, 1, 1)).toBe(same);
  });
});

describe("tags removed or renamed on another device", () => {
  const folder = (id: string, title: string) => ({ id, title, icon: "folder" });
  const tagged = (tags: string[], folders = [folder("a", "Work")]) => ({ ...emptyLibrary(), folders, items: [{ key: "k", tags } as Item] });

  it("go from the articles that got them here meanwhile, or are renamed there", () => {
    expect(followTopics(tagged(["work", "Home"]), [folder("a", "Work")], []).items[0].tags).toEqual(["Home"]);
    expect(followTopics(tagged(["Work"]), [folder("a", "Work")], [folder("a", "Job")]).items[0].tags).toEqual(["Job"]);
  });

  it("take an item along that had nothing else on it, as removing a tag here does", () => {
    const lib = { ...emptyLibrary(), folders: [{ id: "a", title: "Work", icon: "folder" }], items: [{ ...saved("x.example/1", "Work"), readingList: null }, saved("x.example/2", "Work")] };
    expect(followTopics(lib, lib.folders, []).items.map((i) => i.key)).toEqual(["x.example/2"]);
    expect(removeTopic(lib, "a").items.map((i) => i.key)).toEqual(["x.example/2"]);
  });

  it("stay when the name is still a tag, or was never one of the account's", () => {
    for (const lib of [tagged(["Work"]), tagged(["New"])]) expect(followTopics(lib, [folder("a", "Work")], [folder("b", "work")])).toBe(lib);
  });

  it("a tag with the first name of a renamed tag gets an id of its own", () => {
    const lib = topicsForTags(tagged(["Work"], [folder(topicIdFor("Work"), "Job")]));
    expect(lib.folders.map((f) => [f.id, f.title])).toEqual([["topic:work", "Job"], ["topic:work~2", "Work"]]);
  });
});
