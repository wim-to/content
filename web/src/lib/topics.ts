/**
 * Topics: one way to group feeds and saved articles, the same as the Android app's Topics.kt. A
 * topic is a Folder (a name and an icon, in the user's order): a feed is in one topic at most
 * (`folderId`), a saved article has any number of them, as its tags (by name, case ignored). The
 * sync file keeps folders and tags as they were; these rules keep the two in step.
 */
import { changeItem, cleanTags, feedArticleFor, isKept, renameTag, type Item } from "./items";
import { isNewsletterFeed } from "./newsletterAddresses";
import type { NewsletterSender } from "./newsletterSenders";
import { chipTag, choosesFolder, feedFoldersToTags, feedTags, inFeedTab, removeFeed, removeFolder, type Feed, type FeedTab, type Folder, type Library, type Selection } from "./library";

const key = (name: string) => name.trim().toLowerCase();

/** The id of the topic made for a tag that has none yet: the same on every device, so two devices make one. */
export const topicIdFor = (name: string) => "topic:" + key(name);

/** The default icon of a topic made for a tag, as on Android (IconCatalog.DEFAULT). */
export const DEFAULT_TOPIC_ICON = "folder";

/**
 * Every tag on a saved article has its topic, and no two topics share a name: a tag without one gets
 * a topic of its own at the end; topics with the same name become the one with the smallest id, where
 * the first of them stood, with the feeds of all: the same one on every device, whatever order each
 * has, or two devices could each remove the other's. The same library when nothing changes. Applied after every change.
 */
export function topicsForTags(lib: Library): Library {
  const byName = new Map<string, Folder>();
  for (const topic of lib.folders) {
    const there = byName.get(key(topic.title));
    if (!there || topic.id < there.id) byName.set(key(topic.title), topic);
  }
  const moved = new Map<string, string>();
  for (const topic of lib.folders) {
    const stays = byName.get(key(topic.title))!;
    if (stays.id !== topic.id) moved.set(topic.id, stays.id);
  }
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const item of lib.items)
    for (const tag of item.tags) {
      const name = tag.trim();
      if (!name || byName.has(key(name)) || seen.has(key(name))) continue;
      seen.add(key(name));
      missing.push(name);
    }
  if (missing.length === 0 && moved.size === 0) return lib;
  const topics = [...new Set(lib.folders.map((f) => byName.get(key(f.title))!))];
  const ids = new Set(topics.map((f) => f.id));
  const added = missing.map((name) => {
    // Taken by a tag that had this name before it was renamed: the next free one, the same on every device.
    let id = topicIdFor(name);
    for (let n = 2; ids.has(id); n++) id = `${topicIdFor(name)}~${n}`;
    ids.add(id);
    return { id, title: name, icon: DEFAULT_TOPIC_ICON };
  });
  const feeds = moved.size === 0 ? lib.feeds : lib.feeds.map((f) => (f.folderId && moved.has(f.folderId) ? { ...f, folderId: moved.get(f.folderId)! } : f));
  return { ...lib, folders: [...topics, ...added], feeds };
}

/**
 * The articles follow the tags another device removed or renamed: `before` is the account's list at
 * the last sync, `after` the list now. Without this, an article that got the tag here meanwhile would
 * make it again (topicsForTags). A name that is still a tag stays. As Android's followTopics.
 */
export function followTopics(lib: Library, before: Folder[], after: Folder[]): Library {
  const names = new Set(after.map((f) => key(f.title)));
  const now = new Map(after.map((f) => [f.id, f.title.trim()]));
  const to = new Map<string, string | null>();
  for (const f of before) if (!names.has(key(f.title))) to.set(key(f.title), now.get(f.id) ?? null);
  if (to.size === 0 || !lib.items.some((i) => i.tags.some((t) => to.has(key(t))))) return lib;
  const follow = (t: string): string[] => {
    const name = to.get(key(t));
    return name === undefined ? [t] : name === null ? [] : [name];
  };
  // An item with nothing else of the user's on it goes with its tag (putItem).
  return { ...lib, items: lib.items.map((i) => (i.tags.some((t) => to.has(key(t))) ? { ...i, tags: cleanTags(i.tags.flatMap(follow)) } : i)).filter(isKept) };
}

/** The topics in a new order, by id (#314: dragging their chips); topics not named keep their place at the end. As Android's reorderTopics. */
export function reorderTopics(lib: Library, ids: string[]): Library {
  const byId = new Map(lib.folders.map((f) => [f.id, f]));
  const ordered = [...new Set(ids)].flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const rest = lib.folders.filter((f) => !ordered.includes(f));
  const result = [...ordered, ...rest];
  return result.every((f, i) => f === lib.folders[i]) ? lib : { ...lib, folders: result };
}

/** `list` with the entry at `from` moved to `to`; the same list when either is out of range. As Android's ChipOrder.moved. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/** `list` with `item` put before `before` (at the end when `before` is null or not there). */
export function insertedBefore<T>(list: T[], item: T, before: T | null): T[] {
  const out = list.filter((x) => x !== item);
  const at = before === null ? -1 : out.indexOf(before);
  out.splice(at < 0 ? out.length : at, 0, item);
  return out;
}

/** The topic with this name (case ignored), or undefined. */
export const topicNamed = (lib: Library, name: string) => lib.folders.find((f) => key(f.title) === key(name));

/** A new topic at the end, or the library as it is when the name is blank or taken (case ignored). */
export function addTopic(lib: Library, id: string, title: string, icon: string = DEFAULT_TOPIC_ICON): Library {
  if (!title.trim() || topicNamed(lib, title)) return lib;
  return { ...lib, folders: [...lib.folders, { id, title: title.trim(), icon }] };
}


/**
 * Whether `title` is the name of a tag other than `id` (null: a new tag), case and spaces around it
 * ignored. Tags aren't merged by giving one another's name (2026-11-15), so the tag dialog says the
 * name is taken instead of saving it. As Android's nameTaken.
 */
export function topicNameTaken(folders: Folder[], id: string | null, title: string): boolean {
  return folders.some((f) => f.id !== id && key(f.title) === key(title));
}

/**
 * Renames a topic and sets its icon (null: stays as it is), on its feeds and on every saved article that has it. The name
 * of another topic changes nothing (topicNameTaken): tags are never merged.
 */
export function renameTopic(lib: Library, id: string, title: string | null, icon: string | null): Library {
  const topic = lib.folders.find((f) => f.id === id);
  const clean = (title ?? topic?.title ?? "").trim();
  if (!topic || !clean || topicNameTaken(lib.folders, id, clean)) return lib;
  const updated = { ...lib, folders: lib.folders.map((f) => (f.id === id ? { ...f, title: clean, icon: icon ?? f.icon } : f)) };
  return feedFoldersToTags(renameTag(updated, topic.title, clean));
}

/**
 * Removes a topic: its feeds stay, without a topic, except its newsletter feed, which goes with it
 * (newsletterAddresses.ts); its saved articles stay, without it.
 */
export function removeTopic(lib: Library, id: string): Library {
  const topic = lib.folders.find((f) => f.id === id);
  if (!topic) return lib;
  const withoutNewsletters = lib.feeds.filter((f) => f.folderId === id && isNewsletterFeed(f.url)).reduce((l, f) => removeFeed(l, f.url), lib);
  const out = removeFolder(withoutNewsletters, id);
  const has = (i: Item) => i.tags.some((t) => key(t) === key(topic.title));
  return feedFoldersToTags({ ...out, items: out.items.map((i) => (has(i) ? { ...i, tags: i.tags.filter((t) => key(t) !== key(topic.title)) } : i)).filter(isKept) });
}

/** How many feeds and how many saved articles (To read and Archive) each topic has, by id. */
export function topicCounts(lib: Library): Map<string, { feeds: number; saved: number; toRead: number }> {
  return new Map(
    lib.folders.map((t) => [
      t.id,
      {
        feeds: lib.feeds.filter((f) => f.folderId === t.id).length,
        saved: lib.items.filter((i) => i.readingList !== null && i.tags.some((x) => key(x) === key(t.title))).length,
        toRead: lib.items.filter((i) => i.readingList?.state === "toread" && i.tags.some((x) => key(x) === key(t.title))).length,
      },
    ]),
  );
}

/** Names (tags) in the order of their topics; a name without a topic comes after them, alphabetically. */
export function inTopicOrder(lib: Library, names: string[]): string[] {
  const position = new Map<string, number>();
  lib.folders.forEach((f, i) => {
    if (!position.has(key(f.title))) position.set(key(f.title), i);
  });
  const rank = (n: string) => position.get(key(n)) ?? Number.MAX_SAFE_INTEGER;
  return [...names].sort((a, b) => rank(a) - rank(b) || a.toLowerCase().localeCompare(b.toLowerCase()));
}

/** Every topic's name, in the user's order: what the save and Organise sheets offer. */
export const topicNames = (lib: Library) => lib.folders.map((f) => f.title);

/** The icon of each topic, by its name in lower case. */
export const topicIcons = (lib: Library) => new Map(lib.folders.map((f) => [key(f.title), f.icon]));

/**
 * A saved feed article gets its feed's topic (as Android's tagWithFeedFolder), in the spelling of
 * the topic. Nothing for a link that isn't a feed article, or a feed without a topic.
 */
export function tagWithFeedTopic(lib: Library, itemKey: string): Library {
  const item = lib.items.find((i) => i.key === itemKey);
  const article = item && ((item.feedUrl && item.articleId && lib.articles.find((a) => a.feedUrl === item.feedUrl && a.id === item.articleId)) || feedArticleFor(lib, item.url));
  const feed = article && lib.feeds.find((f) => f.url === article.feedUrl);
  const topic = feed?.folderId ? lib.folders.find((f) => f.id === feed.folderId) : undefined;
  if (!item || !topic?.title.trim() || item.tags.some((t) => key(t) === key(topic.title))) return lib;
  return changeItem(lib, itemKey, (i) => ({ ...i, tags: cleanTags([...i.tags, topic.title.trim()]) }));
}

/**
 * Feeds' topic chips: the topics with articles in the tab shown (unread ones in Unread, read ones
 * in Read), in the user's order; one with nothing to show is left out, except the one chosen. Like Android's feedChips.
 */
export function feedChips(lib: Library, tab: FeedTab, chosen: string | null): string[] {
  const byUrl = new Map(lib.feeds.map((f) => [f.url, f]));
  return feedTags(lib).filter(
    (tag) =>
      (chosen !== null && key(tag) === key(chosen)) ||
      lib.articles.some((a) => inFeedTab(a, tab) && (byUrl.get(a.feedUrl)?.tags ?? []).some((t) => key(t) === key(tag))),
  );
}

/** Feeds' one chip row (see feedChipRow). */
export interface FeedChipRow {
  /** The topic chips: all of them (feedChips), or only the chosen one. */
  topics: string[];
  /** The topic shown chosen: the topic picked, or the topic of the feed picked. */
  chosenTopic: string | null;
  /** The chosen topic's feeds, after it in the same row; empty without a topic. */
  feeds: Feed[];
  /** The feeds without a topic, after the topics (none while a topic is chosen), as on Android. */
  loose: Feed[];
  /** The feed picked, if any. */
  chosenFeed: string | null;
  /**
   * Whether the row shows: only with more than one chip (a single one would show what the list already
   * shows: every article is in a topic or a loose feed, each a chip), as on Android; a single topic
   * with two or more feeds stays, as it leads to them; always with something chosen, so it can be let go.
   */
  shown: boolean;
  /** The senders shown as chips, each after its newsletter feed's chip (sendersOf), as on Android. */
  senders: NewsletterSender[];
  /** The sender picked, by its key. */
  chosenSender: string | null;
}

/**
 * Feeds' chip row, one row as on Android: without a topic chosen, the topics (feedChips) then the
 * feeds without a topic that have something in the tab shown (the feed picked stays); with one
 * (or one of its feeds), that topic alone, then its feeds that have something in the tab shown (the
 * feed picked stays). Tapping a feed shows it alone, tapping it again the whole topic; tapping the
 * topic lets go of it, and the topics come back.
 */
export function feedChipRow(lib: Library, tab: FeedTab, selection: Selection, senders: NewsletterSender[] = []): FeedChipRow {
  const row = topicRow(lib, tab, selection);
  // Each newsletter feed in the row: its senders after it, chips of their own like feeds, every one,
  // also when it is the only one, as on Android.
  const chosenSender = selection.kind === "sender" ? selection.key : null;
  const inRow = new Set([...row.feeds, ...row.loose].map((f) => f.url));
  return { ...row, senders: senders.filter((s) => inRow.has(s.feedUrl)), chosenSender };
}

/** The sender chips after newsletter feed `feedUrl`'s chip. */
export const sendersOf = (row: FeedChipRow, feedUrl: string): NewsletterSender[] => row.senders.filter((s) => s.feedUrl === feedUrl);

/**
 * Whether feed `feedUrl` gets a chip of its own: not a newsletter feed with senders, which shows its
 * senders instead (its own chip would only repeat them), unless it is the one chosen, as on Android.
 */
export const showsFeedChip = (row: FeedChipRow, feedUrl: string): boolean =>
  sendersOf(row, feedUrl).length === 0 || (row.chosenFeed === feedUrl && row.chosenSender === null);

function topicRow(lib: Library, tab: FeedTab, selection: Selection): FeedChipRow {
  const chosenFeed = selection.kind === "feed" || selection.kind === "sender" ? selection.feedUrl : null;
  const single = chosenFeed === null ? undefined : lib.feeds.find((f) => f.url === chosenFeed);
  const all = feedTags(lib);
  const picked = chipTag(lib, selection);
  const ofFeed = single?.tags?.find((tag) => all.some((t) => key(t) === key(tag))) ?? single?.tags?.[0] ?? null;
  const chosen = picked ?? ofFeed;
  if (chosen === null) {
    const topics = feedChips(lib, tab, null);
    const loose = lib.feeds.filter((f) => (f.tags ?? []).length === 0 && (f.url === chosenFeed || lib.articles.some((a) => a.feedUrl === f.url && inFeedTab(a, tab))));
    const hasSome = (f: Feed) => lib.articles.some((a) => a.feedUrl === f.url && inFeedTab(a, tab));
    const soleTopicFeeds =
      topics.length === 1 && loose.length === 0 ? lib.feeds.filter((f) => (f.tags ?? []).some((t) => key(t) === key(topics[0])) && hasSome(f)).length : 0;
    const shown = chosenFeed !== null || topics.length + loose.length > 1 || soleTopicFeeds > 1;
    return { topics, chosenTopic: null, feeds: [], loose, chosenFeed, shown, senders: [], chosenSender: null };
  }
  // The topic's own spelling, as its chip has it elsewhere.
  const name = all.find((t) => key(t) === key(chosen)) ?? chosen;
  const feeds = lib.feeds.filter(
    (f) =>
      (f.tags ?? []).some((t) => key(t) === key(name)) &&
      (f.url === chosenFeed || lib.articles.some((a) => a.feedUrl === f.url && inFeedTab(a, tab))),
  );
  return { topics: [name], chosenTopic: name, feeds, loose: [], chosenFeed, shown: true, senders: [], chosenSender: null };
}

/** One topic in the sidebar's Feeds list (see sidebarFeeds). */
export interface SidebarTopic {
  folder: Folder;
  /** Its feeds the sidebar lists while the topic is open. */
  feeds: Feed[];
}

/**
 * The sidebar's Feeds list, the same rule as the chips (feedChips, feedChipRow) and Android: the
 * topics, their feeds and the feeds without a topic that have articles in the tab shown (in Unread
 * a topic with nothing unread is left out); the topic or feed chosen stays, so it never disappears
 * under your pointer.
 */
export function sidebarFeeds(lib: Library, tab: FeedTab, selection: Selection): { topics: SidebarTopic[]; loose: Feed[] } {
  const withArticles = new Set(lib.articles.filter((a) => inFeedTab(a, tab)).map((a) => a.feedUrl));
  const chosenFeed = selection.kind === "feed" || selection.kind === "sender" ? selection.feedUrl : null;
  const keeps = (f: Feed) => f.url === chosenFeed || withArticles.has(f.url);
  const topics = lib.folders.flatMap((folder) => {
    const all = lib.feeds.filter((f) => f.folderId === folder.id);
    const feeds = all.filter(keeps);
    if (all.length === 0 || (feeds.length === 0 && !choosesFolder(selection, folder))) return [];
    return [{ folder, feeds }];
  });
  const loose = lib.feeds.filter((f) => (!f.folderId || !lib.folders.some((x) => x.id === f.folderId)) && keeps(f));
  return { topics, loose };
}
