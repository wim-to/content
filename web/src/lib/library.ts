import { senderKeyOf } from "./senderKey";
import type { ParsedFeed, ParsedItem } from "./feedParser";
import { isKept, keyOfLink, type Item } from "./items";
import { isNewsletterFeed } from "./newsletterAddresses";

/**
 * The user's feeds, folders and articles, and the items on the reading list or in Bookmarks
 * (items.ts), like the Android app's data/Library.kt. Immutable.
 */

export interface Feed {
  url: string;
  title: string;
  siteUrl: string | null;
  folderId: string | null;
  iconUrl: string | null;
  renamed: boolean;
  /** Its tags (#187), which its articles inherit. A feed folder becomes its first tag (feedFoldersToTags). */
  tags?: string[];
}

export interface Folder {
  id: string;
  title: string;
  /** A Material Symbols name, as in the Android app. */
  icon: string;
}

export interface Article {
  feedUrl: string;
  id: string;
  title: string;
  link: string | null;
  author: string | null;
  html: string;
  publishedAt: number | null;
  fetchedAt: number;
  read: boolean;
  imageUrl: string | null;
  /** The author's website, if the feed names it: a newsletter's sender (newsletterAddresses.ts, senderOf). */
  authorUrl?: string | null;
}

export interface Library {
  feeds: Feed[];
  folders: Folder[];
  articles: Article[];
  items: Item[];
  /**
   * Articles read on another device that this one doesn't have (yet): article key → the article's
   * date. They arrive read, and their marks stay in sync until they do (syncRows.ts).
   */
  readElsewhere: Record<string, number>;
}

/** What the list shows: feed articles, or Saved (its tab and filters are the app's savedFilter, saved.ts). */
export type Selection =
  | { kind: "all" }
  | { kind: "folder"; folderId: string }
  | { kind: "feed"; feedUrl: string }
  /** The feeds with one tag (#187): the Feed tab's chips. */
  | { kind: "tag"; tag: string }
  /** One sender in a newsletter feed (newsletterSenders.ts): `key`, with the senders merged into it (`members`, every senderKeyOf it shows). */
  | { kind: "sender"; feedUrl: string; key: string; members: string[] }
  | { kind: "saved" };

export const MAX_ARTICLES_PER_FEED = 200;
/** Longer than any real title or author name. */
export const MAX_NAME_LENGTH = 2_000;
/** Longer than any real address. */
const MAX_LINK_LENGTH = 8_000;
/** An address, or null when it is absurdly long. */
export const shortLink = (url: string | null | undefined): string | null => (url && url.length <= MAX_LINK_LENGTH ? url : null);

/** An article of a broken feed within bounds, or null when even its id is absurdly long: on Android a row that is too large can't be read back. */
function bounded(item: ParsedItem): ParsedItem | null {
  if (item.id.length > MAX_LINK_LENGTH) return null;
  return {
    ...item,
    title: item.title.slice(0, MAX_NAME_LENGTH),
    link: shortLink(item.link),
    author: item.author?.slice(0, MAX_NAME_LENGTH) ?? null,
    imageUrl: shortLink(item.imageUrl),
    authorUrl: shortLink(item.authorUrl),
  };
}
/**
 * Read marks of articles older than this are dropped; sync uses the same. Two years, not 120 days: a
 * feed that posts rarely still lists articles from months back (#245).
 */
export const READ_MARKS_KEPT_MS = 730 * 24 * 60 * 60 * 1000;
export const MAX_HTML_LENGTH = 200_000;
export const DEFAULT_ICON = "folder";

export const emptyLibrary = (): Library => ({ feeds: [], folders: [], articles: [], items: [], readElsewhere: {} });

export const keyOf = (feedUrl: string, id: string) => `${feedUrl} ${id}`;
export const articleKey = (a: Article) => keyOf(a.feedUrl, a.id);

/** What a list is looked up by, made once per list: the library never changes one in place. */
function lookup<T>(keyOfEntry: (entry: T) => string): (list: T[]) => Map<string, T> {
  const made = new WeakMap<T[], Map<string, T>>();
  return (list) => {
    let map = made.get(list);
    if (!map) {
      map = new Map();
      for (const entry of list) if (!map.has(keyOfEntry(entry))) map.set(keyOfEntry(entry), entry);
      made.set(list, map);
    }
    return map;
  };
}

/** The feeds by address. */
export const feedsByUrl = lookup<Feed>((f) => f.url);
/** The articles by articleKey. */
export const articlesByKey = lookup<Article>(articleKey);

export const sortTime = (a: Article) => a.publishedAt ?? a.fetchedAt;

/**
 * A feed's tag mirrors its folder (#186): feeds are grouped in folders, as in OPML, and the Feed tab's
 * chips filter on that tag. A feed in a folder has the folder's name as its only tag, a feed outside
 * folders none, so moving a feed or renaming a folder moves its chip too. The same library when
 * everything already matches. Applied after every change. Like the Android app's Library.feedFoldersToTags.
 */
export function feedFoldersToTags(lib: Library): Library {
  const titles = new Map(lib.folders.map((f) => [f.id, f.title.trim()]));
  const mirror = (f: Feed): string[] => {
    const title = f.folderId ? titles.get(f.folderId) : undefined;
    return title ? [title] : [];
  };
  const same = (f: Feed) => {
    const want = mirror(f);
    const have = f.tags ?? [];
    return have.length === want.length && have.every((t, i) => t === want[i]);
  };
  if (lib.feeds.every(same)) return lib;
  return {
    ...lib,
    feeds: lib.feeds.map((f) => {
      if (same(f)) return f;
      const want = mirror(f);
      if (want.length) return { ...f, tags: want };
      const rest = { ...f };
      delete rest.tags;
      return rest;
    }),
  };
}

/** The names of the feeds at `urls` (a refresh's failures), in the library's order, for the message that names them. */
/** Every feed failed for want of a connection: that is one problem, not one per feed (as Android's FailedFeeds). */
export const allOffline = (lib: Library, problems: ReadonlyMap<string, string>): boolean =>
  problems.size > 0 && problems.size >= lib.feeds.length && [...problems.values()].every((kind) => kind === "offline");

/** Feed names for a message, at most three: with all of them, a long feed list left no room for the articles. */
export const someNames = (titles: string[]): string => titles.slice(0, 3).join(", ") + (titles.length > 3 ? ", …" : "");

export function feedTitles(lib: Library, urls: Iterable<string>): string[] {
  const wanted = new Set(urls);
  return lib.feeds.filter((f) => wanted.has(f.url)).map((f) => f.title);
}

/**
 * A refresh's failures for its message, as names in the library's order: the feeds whose site blocks
 * the feed loader (Substack blocks it entirely), and the rest. Blocked feeds get their own line that
 * points to the browser extension; with the extension installed it was already tried, so they count
 * as failed then.
 */
export function refreshFailures(lib: Library, problems: ReadonlyMap<string, string>, extension: boolean): { blocked: string[]; failed: string[] } {
  const blocked = extension ? [] : [...problems].filter(([, kind]) => kind === "blocked").map(([url]) => url);
  const failed = [...problems.keys()].filter((url) => !blocked.includes(url));
  return { blocked: feedTitles(lib, blocked), failed: feedTitles(lib, failed) };
}

export function newFeed(url: string, title: string): Feed {
  return { url, title: title || url, siteUrl: null, folderId: null, iconUrl: null, renamed: false };
}

export function addFeed(lib: Library, feed: Feed): Library {
  return lib.feeds.some((f) => f.url === feed.url) ? lib : { ...lib, feeds: [...lib.feeds, feed] };
}

/**
 * Removes a feed with its articles; items saved from it stay. The read ones keep their mark in
 * readElsewhere, so other devices don't see them turn unread and adding the feed again brings them
 * back read (#157).
 */
export function removeFeed(lib: Library, url: string): Library {
  const marks = lib.articles.filter((a) => a.feedUrl === url && a.read).map((a) => [articleKey(a), sortTime(a)] as const);
  return {
    ...lib,
    feeds: lib.feeds.filter((f) => f.url !== url),
    articles: lib.articles.filter((a) => a.feedUrl !== url),
    readElsewhere: marks.length === 0 ? lib.readElsewhere : { ...lib.readElsewhere, ...Object.fromEntries(marks) },
  };
}

/** The user's own name; blank goes back to the feed's title on the next refresh. */
export function renameFeed(lib: Library, url: string, title: string): Library {
  return {
    ...lib,
    feeds: lib.feeds.map((f) => (f.url !== url ? f : title.trim() ? { ...f, title: title.trim(), renamed: true } : { ...f, renamed: false })),
  };
}

export function moveFeed(lib: Library, url: string, folderId: string | null): Library {
  const target = folderId && lib.folders.some((f) => f.id === folderId) ? folderId : null;
  return { ...lib, feeds: lib.feeds.map((f) => (f.url === url ? { ...f, folderId: target } : f)) };
}

/**
 * Moves a feed up or down among the feeds of its own folder (or those outside folders), as Manage
 * feeds shows them; swapping with a feed in another folder would change nothing you can see.
 */
export function moveWithinFolder(lib: Library, url: string, delta: number): Library {
  const feed = lib.feeds.find((f) => f.url === url);
  if (!feed) return lib;
  const group = lib.feeds.filter((f) => f.folderId === feed.folderId);
  const other = group[group.indexOf(feed) + delta];
  if (!other) return lib;
  const a = lib.feeds.indexOf(feed);
  const b = lib.feeds.indexOf(other);
  const feeds = [...lib.feeds];
  [feeds[a], feeds[b]] = [feeds[b], feeds[a]];
  return { ...lib, feeds };
}

/**
 * The feeds of one folder (null: those outside folders) in a new order, by address (a drag in
 * Manage feeds), like Android's reorderFeedsIn. The other feeds keep their places: this folder's
 * feeds take the same slots in the list.
 */
export function reorderFeedsIn(lib: Library, folderId: string | null, urls: string[]): Library {
  const slots = lib.feeds.flatMap((f, i) => ((f.folderId ?? null) === folderId ? [i] : []));
  const inFolder = slots.map((i) => lib.feeds[i]);
  const picked = urls.flatMap((u) => inFolder.filter((f) => f.url === u));
  const ordered = [...picked, ...inFolder.filter((f) => !picked.includes(f))];
  if (ordered.every((f, i) => f === inFolder[i])) return lib;
  const feeds = [...lib.feeds];
  slots.forEach((slot, i) => (feeds[slot] = ordered[i]));
  return { ...lib, feeds };
}

/**
 * A feed dragged into another folder (null: none) in Manage feeds, like Android's moveFeedInto: it
 * moves there, and that folder's feeds take the order `urls` (with the feed among them).
 */
export function moveFeedInto(lib: Library, url: string, folderId: string | null, urls: string[]): Library {
  const moved = moveFeed(lib, url, folderId);
  return reorderFeedsIn(moved, moved.feeds.find((f) => f.url === url)?.folderId ?? null, urls);
}

export function setFeedIcon(lib: Library, url: string, iconUrl: string): Library {
  return { ...lib, feeds: lib.feeds.map((f) => (f.url === url ? { ...f, iconUrl } : f)) };
}

/** Moves a feed or folder one place up or down. */
export function reorder<T>(list: T[], index: number, delta: number): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(to, 0, item);
  return copy;
}

export function addFolder(lib: Library, folder: Folder): Library {
  if (!folder.title.trim() || lib.folders.some((f) => f.id === folder.id)) return lib;
  return { ...lib, folders: [...lib.folders, { ...folder, title: folder.title.trim() }] };
}

export function updateFolder(lib: Library, id: string, title: string, icon: string): Library {
  if (!title.trim()) return lib;
  return { ...lib, folders: lib.folders.map((f) => (f.id === id ? { ...f, title: title.trim(), icon } : f)) };
}

/** Removes a folder; its feeds stay, without a folder. */
export function removeFolder(lib: Library, id: string): Library {
  return {
    ...lib,
    folders: lib.folders.filter((f) => f.id !== id),
    feeds: lib.feeds.map((f) => (f.folderId === id ? { ...f, folderId: null } : f)),
  };
}

/**
 * Which articles of feed `feedUrl` stay past MAX_ARTICLES_PER_FEED (2026-11-15): in a newsletter
 * feed, the unread ones and the ones the user kept (Saved, liked, tagged, a note or a highlight). A
 * newsletter has no copy elsewhere once its email has left the feed loader (KEEP, KEEP_DAYS), so
 * dropping it would lose it. Other feeds keep their newest MAX_ARTICLES_PER_FEED only: their
 * articles are web pages, and a busy feed would otherwise grow without end. As on Android.
 */
export function keptBeyondCap(lib: Library, feedUrl: string): (a: Article) => boolean {
  if (!isNewsletterFeed(feedUrl)) return () => false;
  const keptIds = new Set(lib.items.filter((i) => i.feedUrl === feedUrl && i.articleId !== null && isKept(i)).map((i) => i.articleId));
  const keptLinks = new Set(lib.items.filter(isKept).map((i) => i.key));
  return (a) => !a.read || keptIds.has(a.id) || keptLinks.has(keyOfLink(a.link) ?? "");
}

/**
 * Applies a fresh download of a feed: new articles arrive unread (or read when another device read
 * them, readElsewhere), known ones keep their read state; at most MAX_ARTICLES_PER_FEED newest are
 * kept, and in a newsletter feed also the unread and saved ones (keptBeyondCap). Read ones that no longer fit keep their mark in readElsewhere (#157): leaving this browser
 * doesn't make them unread elsewhere. Marks older than READ_MARKS_KEPT_MS go, and articles that old
 * the feed lists are read (#317).
 */
/** A date in the future counts as now, and stays the moment it was first seen, or the article would be the newest again at every refresh. */
const noLaterThan = (published: number, before: number | null, now: number): number => (published <= now ? published : Math.min(before ?? now, now));

/**
 * Whether a feed adds at its end (a serial's chapters) instead of at its start. `arrived` says, in the
 * feed's order, when each known article came in: then what came in later stands lower.
 */
export const addsAtTheEnd = (arrived: number[]): boolean => arrived.slice(1).reduce((sum, time, i) => sum + Math.sign(time - arrived[i]), 0) > 0;

export const mergeFeed = (lib: Library, feedUrl: string, parsed: ParsedFeed, now: number): Library => mergeFeeds(lib, new Map([[feedUrl, parsed]]), now);

/**
 * The downloads of a refresh at once. There can be a hundred thousand read marks (`readElsewhere`), so
 * they are copied and looked through once here, not for every feed.
 */
export function mergeFeeds(lib: Library, downloads: ReadonlyMap<string, ParsedFeed>, now: number): Library {
  const marks = { all: lib.readElsewhere, copied: false };
  let out = lib;
  for (const [url, parsed] of downloads) out = mergeOne(out, url, parsed, now, marks);
  if (out === lib) return lib;
  const oldest = now - READ_MARKS_KEPT_MS;
  const stale = Object.keys(marks.all).filter((k) => marks.all[k] < oldest);
  if (stale.length > 0) {
    if (!marks.copied) marks.all = { ...marks.all };
    for (const k of stale) delete marks.all[k];
  }
  return { ...out, readElsewhere: marks.all };
}

/** One feed's download; what changes in the read marks goes in `marks`, and not in the library it gives. */
function mergeOne(lib: Library, feedUrl: string, parsed: ParsedFeed, now: number, marks: { all: Library["readElsewhere"]; copied: boolean }): Library {
  const feed = lib.feeds.find((f) => f.url === feedUrl);
  if (!feed) return lib;
  const existing = new Map(lib.articles.filter((a) => a.feedUrl === feedUrl).map((a) => [a.id, a]));
  const seen = new Set<string>();
  const incoming: Article[] = [];
  // A feed that lists more than fits: without dates only its own order says what is new. What stands past
  // the oldest article known here was left out before: not new, or it came back at every refresh.
  const places = parsed.items.flatMap((i, place) => (existing.has(i.id) ? [place] : []));
  const over = existing.size >= MAX_ARTICLES_PER_FEED && parsed.items.length > MAX_ARTICLES_PER_FEED && places.length > 0;
  const upwards = over && addsAtTheEnd(places.map((place) => existing.get(parsed.items[place].id)!.fetchedAt));
  const leftOut = (place: number) => over && (upwards ? place < places[0] : place > places[places.length - 1]);
  for (const [place, full] of parsed.items.entries()) {
    const item = bounded(full);
    if (!item || seen.has(item.id)) continue;
    if (item.publishedAt === null && leftOut(place)) continue;
    seen.add(item.id);
    const old = existing.get(item.id);
    const written = item.publishedAt ?? old?.publishedAt ?? null;
    const published = written === null ? null : noLaterThan(written, old?.publishedAt ?? null, now);
    incoming.push({
      feedUrl,
      id: item.id,
      title: item.title,
      link: item.link,
      author: item.author,
      html: item.html.slice(0, MAX_HTML_LENGTH),
      publishedAt: published,
      fetchedAt: old?.fetchedAt ?? now,
      // Too old to have a read mark (#317): read, or it would come back unread on every new device;
      // one that already came back is read at the next refresh.
      read: (old?.read ?? keyOf(feedUrl, item.id) in marks.all) || (published !== null && published < now - READ_MARKS_KEPT_MS),
      imageUrl: item.imageUrl ?? old?.imageUrl ?? null,
      authorUrl: item.authorUrl ?? null,
    });
  }
  const kept = [...existing.values()].filter((a) => !seen.has(a.id));
  const keeps = keptBeyondCap(lib, feedUrl);
  // Of articles that came in together, the ones that go first are the feed's oldest.
  const feedArticles = [...(upwards ? incoming.toReversed() : incoming), ...kept].sort((a, b) => sortTime(b) - sortTime(a)).filter((a, i) => i < MAX_ARTICLES_PER_FEED || keeps(a));
  const updated: Feed = {
    ...feed,
    title: feed.renamed ? feed.title : parsed.title.trim().slice(0, MAX_NAME_LENGTH) || feed.title,
    siteUrl: shortLink(parsed.siteUrl) ?? feed.siteUrl,
  };
  // Arrived: the article itself carries its read state now.
  const stays = new Set(feedArticles.map(articleKey));
  const arrived = [...stays].filter((k) => k in marks.all);
  const left = [...existing.values()].filter((a) => a.read && !stays.has(articleKey(a)));
  if (arrived.length > 0 || left.length > 0) {
    if (!marks.copied) marks.all = { ...marks.all };
    marks.copied = true;
    for (const k of arrived) delete marks.all[k];
    for (const a of left) marks.all[articleKey(a)] = sortTime(a);
  }
  return {
    ...lib,
    feeds: lib.feeds.map((f) => (f.url === feedUrl ? updated : f)),
    articles: [...lib.articles.filter((a) => a.feedUrl !== feedUrl), ...feedArticles],
  };
}

export function setRead(lib: Library, keys: Set<string>, read: boolean): Library {
  return { ...lib, articles: lib.articles.map((a) => (keys.has(articleKey(a)) && a.read !== read ? { ...a, read } : a)) };
}

export function includes(lib: Library, selection: Selection, a: Article): boolean {
  switch (selection.kind) {
    case "all":
      return feedsByUrl(lib.feeds).has(a.feedUrl);
    case "folder":
      return feedsByUrl(lib.feeds).get(a.feedUrl)?.folderId === selection.folderId;
    case "feed":
      return a.feedUrl === selection.feedUrl;
    case "sender": {
      const key = senderKeyOf(a);
      return a.feedUrl === selection.feedUrl && key !== null && selection.members.includes(key);
    }
    case "tag":
      return (feedsByUrl(lib.feeds).get(a.feedUrl)?.tags ?? []).some((t) => t.toLowerCase() === selection.tag.toLowerCase());
    case "saved":
      return false;
  }
}

/**
 * Switching from All to Unread (2026-11-02), as on Android: a chosen tag, folder or feed with nothing
 * unread lets go (All), since its chip isn't there in Unread; one with unread articles stays chosen.
 */
export function selectionForUnread(lib: Library, selection: Selection): Selection {
  if (selection.kind === "all" || selection.kind === "saved") return selection;
  return lib.articles.some((a) => !a.read && includes(lib, selection, a)) ? selection : { kind: "all" };
}

export function unreadKeys(lib: Library, selection: Selection): Set<string> {
  return new Set(lib.articles.filter((a) => !a.read && includes(lib, selection, a)).map(articleKey));
}

/** Feeds' two tabs, as on Android: the articles still unread, and all of them. */
export type FeedTab = "unread" | "all";

/**
 * Whether a chip in Feeds (a topic or a feed) shows the unread dot: only in All, where the chips
 * with nothing unread show too; in Unread every chip has something unread, so it would say nothing.
 * Never on Feed in the navigation. As on Android (FeedChips.showsUnreadDot).
 */
export const showsUnreadDot = (tab: FeedTab, unread: number): boolean => tab === "all" && unread > 0;

/** The tab stored as `settings.unreadOnly` (true: Unread). */
export const feedTabOf = (unreadOnly: boolean): FeedTab => (unreadOnly ? "unread" : "all");

/** Whether an article belongs in a tab. */
export const inFeedTab = (a: Article, tab: FeedTab) => tab === "all" || !a.read;

/**
 * The articles of one of Feeds' tabs, newest first. Articles in `keep` (read or marked unread
 * during this visit) stay where they were, so rows don't jump away under your finger.
 */
export function articlesInTab(lib: Library, selection: Selection, tab: FeedTab, keep: Set<string> = new Set()): Article[] {
  return lib.articles.filter((a) => includes(lib, selection, a) && (inFeedTab(a, tab) || keep.has(articleKey(a)))).sort((a, b) => sortTime(b) - sortTime(a));
}

export function articlesFor(lib: Library, selection: Selection, unreadOnly: boolean, keep: Set<string> = new Set()): Article[] {
  return lib.articles
    .filter((a) => includes(lib, selection, a) && (!unreadOnly || !a.read || keep.has(articleKey(a))))
    .sort((a, b) => sortTime(b) - sortTime(a));
}

/** Unread counts per feed url; folders and All add them up. */
export function unreadByFeed(lib: Library): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of lib.articles) if (!a.read) counts.set(a.feedUrl, (counts.get(a.feedUrl) ?? 0) + 1);
  return counts;
}

/** How many articles of a tag's feeds are unread, from the counts per feed. */
export const unreadInTag = (lib: Library, counts: ReadonlyMap<string, number>, tag: string): number =>
  lib.feeds.reduce((n, f) => (f.tags?.some((x) => x.toLowerCase() === tag.toLowerCase()) ? n + (counts.get(f.url) ?? 0) : n), 0);

/** The same feed, folder, All or Saved. */
export function sameSelection(a: Selection, b: Selection): boolean {
  if (a.kind === "folder" && b.kind === "folder") return a.folderId === b.folderId;
  if (a.kind === "feed" && b.kind === "feed") return a.feedUrl === b.feedUrl;
  if (a.kind === "sender" && b.kind === "sender") return a.feedUrl === b.feedUrl && a.key === b.key;
  if (a.kind === "tag" && b.kind === "tag") return a.tag.toLowerCase() === b.tag.toLowerCase();
  return a.kind === b.kind;
}

export function selectionExists(lib: Library, s: Selection): Selection {
  if (s.kind === "folder" && !lib.folders.some((f) => f.id === s.folderId)) return { kind: "all" };
  if ((s.kind === "feed" || s.kind === "sender") && !lib.feeds.some((f) => f.url === s.feedUrl)) return { kind: "all" };
  if (s.kind === "tag" && !feedTags(lib).some((t) => t.toLowerCase() === s.tag.toLowerCase())) return { kind: "all" };
  return s;
}

/** Every feed tag (#187), sorted (case ignored): the Feed tab's chips. */
/**
 * The chip a selection shows as chosen: its tag, or a folder's name, which is its feeds' tag (#201).
 * So a folder picked in the menu lights up its chip, as picking the chip does. Like chipTag on Android.
 */
export function chipTag(lib: Library, selection: Selection): string | null {
  if (selection.kind === "tag") return selection.tag;
  if (selection.kind === "folder") return lib.folders.find((f) => f.id === selection.folderId)?.title ?? null;
  return null;
}

/** Whether a folder's row in the menu is the one chosen: picked there, or its chip picked (same feeds). */
export function choosesFolder(selection: Selection, folder: Folder): boolean {
  if (selection.kind === "folder") return selection.folderId === folder.id;
  return selection.kind === "tag" && selection.tag.toLowerCase() === folder.title.toLowerCase();
}

/**
 * The feeds' tags in the order of the folders they mirror, as Manage and the menu list them; a tag
 * without a folder (from an older app) comes after them, alphabetically. Case is ignored.
 */
export function feedTags(lib: Library): string[] {
  const seen = new Map<string, string>();
  for (const f of lib.feeds) for (const t of f.tags ?? []) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  const position = new Map<string, number>();
  lib.folders.forEach((f, i) => {
    const k = f.title.trim().toLowerCase();
    if (!position.has(k)) position.set(k, i);
  });
  const rank = (t: string) => position.get(t.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
  return [...seen.values()].sort((a, b) => rank(a) - rank(b) || a.toLowerCase().localeCompare(b.toLowerCase()));
}
