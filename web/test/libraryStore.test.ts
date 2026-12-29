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

it("an article that is new here while another tab heard it was read elsewhere is read, and that mark stays in the account", () => {
  const base = { ...emptyLibrary(), feeds: [{ url: FEED, title: "F", siteUrl: null, folderId: null, iconUrl: null, renamed: false }] };
  const local = mergeFeed(base, FEED, parsed("one"), Date.now());
  const key = articleKey(local.articles[0]!);
  const after = rebase(base, local, { ...base, readElsewhere: { [key]: 5, other: 6 } });
  expect(after.articles.map((a) => a.read)).toEqual([true]);
  expect(after.readElsewhere).toEqual({ other: 6 });
  // This tab heard it, and the other one stored the article.
  const heard = { ...base, readElsewhere: { [key]: 5, other: 6 } };
  const turned = rebase(base, heard, local);
  expect(turned.articles.map((a) => a.read)).toEqual([true]);
  expect(turned.readElsewhere).toEqual({ other: 6 });
});
