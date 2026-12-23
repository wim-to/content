import { expect, it } from "vitest";
import { addFeed, articleKey, emptyLibrary, mergeFeed, newFeed, setRead } from "../src/lib/library";
import { rebase } from "../src/lib/libraryStore";

const FEED = "https://a.example/feed";
const at = Date.now() - 1000;
const parsed = (html: string) => ({ title: "F", siteUrl: null, items: [{ id: "1", title: "x", link: "https://a.example/1", author: null, html, publishedAt: at, imageUrl: null }] });

it("an article one tab refreshed keeps the read mark another tab gave or took meanwhile", () => {
  const unread = mergeFeed(addFeed(emptyLibrary(), newFeed(FEED, "F")), FEED, parsed("one"), Date.now());
  const read = setRead(unread, new Set([articleKey(unread.articles[0])]), true);
  const after = (base: typeof unread, disk: typeof unread) => rebase(base, mergeFeed(base, FEED, parsed("two"), Date.now()), disk).articles.map((a) => [a.html, a.read]);
  expect(after(unread, read)).toEqual([["two", true]]);
  expect(after(read, unread)).toEqual([["two", false]]);
});
