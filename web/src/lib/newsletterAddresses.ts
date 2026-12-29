/**
 * Newsletter addresses (docs/newsletters.md): with a Content account, every tag has an email
 * address, and so does No tag (2026-11-12). The account's feed loader makes them when the apps ask
 * (missingTags); the newsletters sent to one arrive in its feed, called Newsletters, under that tag.
 * Nobody makes, renames, moves or removes one by hand: reconcile keeps the library's newsletter
 * feeds the same as the account's addresses, and removing a tag removes its address. The feed
 * loader knows a tag only by tagHash, never by its name. The same as the Android app's
 * NewsletterAddresses.kt.
 */

import { feedArticleOf } from "./saved";
import { feedFoldersToTags, moveFeed, removeFeed, type Article, type Feed, type Folder, type Library } from "./library";

export interface NewsletterAddress {
  code: string;
  /** tagHash of the tag it belongs to; null: the one without a tag. */
  tagHash: string | null;
  /** The email address to subscribe with, e.g. content+k7q2m9abcdef@in.wim.to. */
  address: string;
  feedUrl: string;
  /** When the feed loader made it (milliseconds); 0 when unknown. */
  createdAt: number;
  /** After Get a new address (2026-11-15): until when the address it had still takes mail (milliseconds); null when none does. */
  oldUntil: number | null;
}

/** How long an address whose tag isn't here is kept: that tag may have been made on another device and not have reached this one. */
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

const FEED = /^https:\/\/[^/]+\/newsletters\/([a-z0-9]{12})\/[0-9a-f]{32}\/?$/;

/** The code of a newsletter address's feed, or null for any other feed. */
export function codeOfFeed(url: string | null | undefined): string | null {
  const match = url?.trim().match(FEED);
  return match ? match[1] : null;
}

export const isNewsletterFeed = (url: string | null | undefined): boolean => codeOfFeed(url) !== null;

const EMAIL = /^https:\/\/[^/]+\/newsletters\/[a-z0-9]{12}\/(?:e\/[0-9a-f]{16}\/[0-9a-f]{32}|[0-9a-f]{32}\/[0-9a-f]{16})\/?$/;

/**
 * Whether `url` is one newsletter email's page (its own link, or the feed's link with its id from
 * before 2026-11-15): such a link is private, so Report a problem never sends it. As Android's isNewsletterEmail.
 */
export const isNewsletterEmail = (url: string | null | undefined): boolean => !!url && EMAIL.test(url.trim());

/** A saved newsletter: its item, its email's own link, and its text when this browser has the email. */
export interface KeptNewsletter {
  key: string;
  url: string;
  html: string | null;
}

/**
 * The saved newsletters of tag `folderId`: removing the tag deletes the emails, so their text goes to
 * the account first. One saved elsewhere, whose email isn't here (yet), is known by the address's code
 * in its link. As Android's NewsletterAddresses.savedIn.
 */
export const savedNewsletters = (lib: Library, folderId: string): KeptNewsletter[] => savedOf(lib, lib.feeds.filter((f) => f.folderId === folderId).map((f) => f.url));

/** The saved newsletters of the feeds `urls`, as savedNewsletters. */
export function savedOf(lib: Library, urls: string[]): KeptNewsletter[] {
  const feeds = new Map(urls.flatMap((url) => (codeOfFeed(url) ? [[url, codeOfFeed(url)] as const] : [])));
  if (feeds.size === 0) return [];
  const codes = new Set(feeds.values());
  return lib.items.flatMap((i) => {
    if (!i.readingList) return [];
    const article = feedArticleOf(i, lib);
    const email = article && feeds.has(article.feedUrl) ? article : null;
    const code = codeOfEmail(i.url);
    return email || (code && codes.has(code)) ? [{ key: i.key, url: i.url, html: email?.html ?? null }] : [];
  });
}

/**
 * The saved newsletters whose email is here and goes with its feed when the feeds become `after` (the
 * tag was removed on another device). That device may not have known of the save, and the emails
 * themselves are deleted with the tag, so this can be the last copy. As Android's NewsletterAddresses.savedInGone.
 */
export function savedInGone(lib: Library, after: { url: string }[]): KeptNewsletter[] {
  const stay = new Set(after.map((f) => f.url));
  const gone = lib.feeds.filter((f) => !stay.has(f.url)).map((f) => f.url);
  return savedOf(lib, gone).filter((n) => n.html !== null);
}

/**
 * The newsletters saved lately whose email is here. Their text goes to the account after a sync, as another device may
 * not have the email. As Android's NewsletterAddresses.savedLately.
 */
export function savedLately(lib: Library, now: number): KeptNewsletter[] {
  const lately = new Set(lib.items.filter((i) => i.readingList && i.readingList.addedAt > now - LATELY_MS).map((i) => i.key));
  return lately.size === 0 ? [] : savedOf(lib, lib.feeds.map((f) => f.url)).filter((n) => n.html !== null && lately.has(n.key));
}
const LATELY_MS = 2 * 24 * 60 * 60 * 1000;

/** The code of the address a newsletter email's link (isNewsletterEmail) belongs to; null for any other link. */
export const codeOfEmail = (url: string | null | undefined): string | null =>
  isNewsletterEmail(url) ? (url!.split("/newsletters/")[1]?.split("/")[0] ?? null) : null;

/** The email in its page (isNewsletterEmail's link), whole: extracting an article from it would drop parts. As Android's emailIn. */
export function emailIn(page: string): string | null {
  const start = page.indexOf("<body>");
  const end = page.lastIndexOf("</body>");
  const html = page.slice(start < 0 ? 0 : start + "<body>".length, end < 0 ? undefined : end);
  return html.trim() ? html : null;
}

const SITE = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/?$/i;

/**
 * Who sent `article` of newsletter feed `feed`, shown in its place (in the list and the reader):
 * the sender's name, and the icon (`/favicon.ico`) of the sender's website, which the feed loader
 * takes from their address (worker `senderSite`). Without a website (emails from before
 * 2026-11-15) it keeps the envelope. Null for any other feed, or when the sender is unknown. The
 * same as the Android app's NewsletterAddresses.sender.
 */
/**
 * Whether `shown`, what stands in for `feed`, gets a small envelope on its icon: a newsletter shown
 * with its sender's website icon, so it still reads as a newsletter. Not when the icon is the
 * envelope already, and never for RSS feeds, which are most of the list. As on Android.
 */
export const hasEnvelopeBadge = (feed: Feed | undefined, shown: Feed | null | undefined): boolean =>
  isNewsletterFeed(feed?.url) && !!shown && !isNewsletterFeed(shown.url);

export function senderOf(feed: Feed | undefined, article: Article): Feed | null {
  if (!feed || !isNewsletterFeed(feed.url)) return null;
  const name = article.author?.trim();
  if (!name) return null;
  const host = SITE.exec(article.authorUrl?.trim() ?? "")?.[1]?.toLowerCase();
  if (!host) return { ...feed, title: name };
  return { url: `https://${host}`, title: name, siteUrl: null, folderId: feed.folderId, iconUrl: `https://${host}/favicon.ico`, renamed: false };
}

/** How the feed loader knows a tag: the SHA-256 of its id, in hex (a tag's id can hold its name). Null: No tag. */
export async function tagHash(tagId: string | null): Promise<string | null> {
  if (tagId === null) return null;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tagId)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every tag's hash, by its id. */
export async function tagHashes(folders: Folder[]): Promise<Map<string, string>> {
  return new Map(await Promise.all(folders.map(async (f) => [f.id, (await tagHash(f.id))!] as const)));
}

/** One address from the feed loader's answer, or null when it isn't one. */
export function addressOf(value: unknown): NewsletterAddress | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.code !== "string" || typeof v.address !== "string" || typeof v.feedUrl !== "string" || codeOfFeed(v.feedUrl) !== v.code) return null;
  return {
    code: v.code,
    tagHash: typeof v.tagHash === "string" ? v.tagHash : null,
    address: v.address,
    feedUrl: v.feedUrl,
    createdAt: typeof v.createdAt === "number" ? v.createdAt : 0,
    oldUntil: typeof v.oldUntil === "number" ? v.oldUntil : null,
  };
}

/**
 * Until when `address`'s old address still takes mail, shown under it ("Your old address works
 * until …"); null when it never had a new one or the old one has stopped. As Android's oldAddressUntil.
 */
export function oldAddressUntil(address: NewsletterAddress, now: number): number | null {
  return address.oldUntil !== null && address.oldUntil > now ? address.oldUntil : null;
}

/** The list with `renewed` (Get a new address's answer) in place of the address it replaces: same code, same feed. */
export function withRenewed(addresses: NewsletterAddress[], renewed: NewsletterAddress): NewsletterAddress[] {
  return addresses.map((a) => (a.code === renewed.code ? renewed : a));
}

/** The list `GET /account/newsletters` answers. */
export function addressesOf(value: unknown): NewsletterAddress[] {
  const list = (value as { addresses?: unknown } | null)?.addresses;
  return Array.isArray(list) ? list.flatMap((a) => addressOf(a) ?? []) : [];
}

/** The address of tag `tagId` (null: No tag), if it has one yet. */
export function forTag(addresses: NewsletterAddress[], hashes: Map<string, string>, tagId: string | null): NewsletterAddress | undefined {
  const hash = tagId === null ? null : hashes.get(tagId);
  return hash === undefined ? undefined : addresses.find((a) => a.tagHash === hash);
}

/** The tags (by id, in their order, then null for No tag) that have no address yet: the apps ask the feed loader for these. */
export function missingTags(folders: Folder[], hashes: Map<string, string>, addresses: NewsletterAddress[]): (string | null)[] {
  return [null, ...folders.map((f) => f.id)].filter((id) => !forTag(addresses, hashes, id));
}

/**
 * The feeds of addresses whose tag became part of another one: two devices gave a tag the same name.
 * The feed went along to that tag, and newsletters are still sent to its address, so both stay. A
 * tag that is removed takes its feed along, so such an address has no feed under a tag.
 */
function joined(lib: Library, hashes: Map<string, string>, addresses: NewsletterAddress[]): Set<string> {
  const known = new Set(hashes.values());
  const under = new Set(lib.feeds.filter((f) => f.folderId !== null && lib.folders.some((t) => t.id === f.folderId)).map((f) => f.url));
  return new Set(addresses.filter((a) => a.tagHash !== null && !known.has(a.tagHash) && under.has(a.feedUrl)).map((a) => a.feedUrl));
}

/** The addresses whose tag is gone (removed while offline; not one that is joined): removed from the account once older than ORPHAN_GRACE_MS. */
export function orphans(lib: Library, hashes: Map<string, string>, addresses: NewsletterAddress[], now: number): NewsletterAddress[] {
  const known = new Set(hashes.values());
  const kept = joined(lib, hashes, addresses);
  return addresses.filter((a) => a.tagHash !== null && !known.has(a.tagHash) && !kept.has(a.feedUrl) && now - a.createdAt > ORPHAN_GRACE_MS);
}

/**
 * The library with one newsletter feed per address whose tag is here, under that tag and called
 * `title` (Newsletters, in the app's language, when it is added); the newsletter feeds of any other
 * address are removed (not those of a tag that became part of another), and one that ended up under another tag goes back. `addresses` must be the
 * account's whole list, just read; `hashes` the library's tags'.
 */
export function reconcile(lib: Library, hashes: Map<string, string>, addresses: NewsletterAddress[], title: string): Library {
  const tagOf = new Map<string, string | null>();
  for (const id of [...lib.folders.map((f) => f.id), null]) {
    const address = forTag(addresses, hashes, id);
    if (address) tagOf.set(address.feedUrl, id);
  }
  const kept = joined(lib, hashes, addresses);
  let result = lib;
  for (const feed of lib.feeds) {
    if (!isNewsletterFeed(feed.url) || kept.has(feed.url)) continue;
    if (!tagOf.has(feed.url)) {
      // Another address for the same tag now (the account was deleted and made again): the newsletters
      // here may be the only copy left, so they move along.
      const next = [...tagOf].find(([, id]) => id === feed.folderId)?.[0];
      if (next) result = moveArticles(result, feed.url, next);
      result = removeFeed(result, feed.url);
    }
    else if (feed.folderId !== tagOf.get(feed.url)) result = moveFeed(result, feed.url, tagOf.get(feed.url)!);
  }
  for (const [url, folderId] of tagOf) {
    if (!result.feeds.some((f) => f.url === url)) {
      const feed: Feed = { url, title, siteUrl: null, folderId, iconUrl: null, renamed: true };
      result = { ...result, feeds: [...result.feeds, feed] };
    }
  }
  return result === lib ? lib : feedFoldersToTags(result);
}

/** The articles of feed `from` as those of `to`; one `to` has already stays as it is there. */
function moveArticles(lib: Library, from: string, to: string): Library {
  const there = new Set(lib.articles.filter((a) => a.feedUrl === to).map((a) => a.id));
  return {
    ...lib,
    articles: lib.articles.filter((a) => a.feedUrl !== from || !there.has(a.id)).map((a) => (a.feedUrl === from ? { ...a, feedUrl: to } : a)),
    items: lib.items.map((i) => (i.feedUrl === from ? { ...i, feedUrl: to } : i)),
  };
}

/** One tag (null: No tag) and its address. */
export interface NewsletterRow {
  topic: Folder | null;
  address: NewsletterAddress | null;
}

/** Newsletter feeds in Settings and in +: every tag in its order, then No tag, each with its address (null: not made yet, or offline). */
export function newsletterRows(folders: Folder[], hashes: Map<string, string>, addresses: NewsletterAddress[]): NewsletterRow[] {
  return [...folders, null].map((topic) => ({ topic, address: forTag(addresses, hashes, topic?.id ?? null) ?? null }));
}

/** How the Newsletter feed page stores a pick of No tag (a tag's id is never empty). */
export const NO_TAG = "";

/**
 * The tag the Newsletter feed page shows (null: No tag): the one picked (an id, or NO_TAG), while
 * it is still a tag; nothing picked yet, or a tag that is gone: the first tag, else No tag.
 */
export function chosenTag(folders: Folder[], picked: string | null): string | null {
  if (picked === NO_TAG) return null;
  if (picked !== null && folders.some((f) => f.id === picked)) return picked;
  return folders[0]?.id ?? null;
}

/** The pick that opens the Newsletters page on a feed's tag: its tag's id, or NO_TAG. */
export function pickFor(feeds: Feed[], feedUrl: string): string {
  return feeds.find((f) => f.url === feedUrl)?.folderId ?? NO_TAG;
}

/** What a tag's Newsletters feed has received: how many newsletters are in the library, and when the newest came (null: none yet). */
export interface NewsletterActivity {
  count: number;
  newestAt: number | null;
}

export function newsletterActivity(articles: Article[], feedUrl: string): NewsletterActivity {
  let count = 0;
  let newestAt: number | null = null;
  for (const a of articles) {
    if (a.feedUrl !== feedUrl) continue;
    count++;
    const at = a.publishedAt ?? a.fetchedAt;
    if (newestAt === null || at > newestAt) newestAt = at;
  }
  return { count, newestAt };
}
