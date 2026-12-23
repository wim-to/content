import { SyncError, type ReadAnswer, type WriteAnswer } from "./account";
import { articleKey, DEFAULT_ICON, READ_MARKS_KEPT_MS, sortTime, type Feed, type Library } from "./library";
import { IMPORT_NAMES, INSTAPAPER_TOKEN, joinSettings } from "./syncSettings";

/**
 * The sync file shared with the Android app (docs/sync.md) and the three-way merge, a port of
 * app/src/main/kotlin/.../sync/SyncDocument.kt and SyncMerge.kt.
 */

export interface SyncFolder {
  id: string;
  title: string;
  icon: string;
}

export interface SyncFeed {
  url: string;
  title: string;
  renamed: boolean;
  folderId: string | null;
  siteUrl: string | null;
  iconUrl: string | null;
  /** Its tags (#187); left out of the file when there are none, so older apps read the same. */
  tags?: string[];
}

/**
 * Folders, feeds and settings. Read marks, the reading list and Bookmarks sync per item instead
 * (syncRows.ts, #106).
 */
export interface SyncDocument {
  folders: SyncFolder[];
  feeds: SyncFeed[];
  /** Shared setting name → text value (syncSettings.ts). */
  settings: Record<string, string>;
  /**
   * The read marks of a version 2 file (article key → date in ms), only when reading one: the first
   * sync of this version moves them to per-item sync. Never written.
   */
  legacyRead?: Record<string, number>;
}

export const FORMAT = "rss-reader-sync";
// 2 added settings; 3 moved the read marks to per-item sync (#106). Older apps leave a newer file
// alone and ask to be updated.
export const VERSION = 3;
export const KEEP_READ_MS = READ_MARKS_KEPT_MS;

/** When sync runs while the app is open, the same as the Android app's SyncTiming. */
export const CHANGE_DELAY_MS = 1_000;
/** After another device's save, Instapaper is synced this long after the last one (app.ts, syncTold). */
export const OTHERS_INSTAPAPER_DELAY_MS = 5_000;
/**
 * While the page is visible and the live connection is down, it syncs this often, so changes from
 * other devices still come in. With the live connection they come in at once.
 */
export const VISIBLE_INTERVAL_MS = 60_000;
/** Coming back or the next minute skips sync when it ran this recently. A refresh never does. */
export const MIN_GAP_MS = 10_000;

/** True when a sync is worth doing: never synced, or not within the last MIN_GAP_MS. */
export function syncDue(lastSyncedAt: number | null, now: number): boolean {
  if (lastSyncedAt === null) return true;
  const since = now - lastSyncedAt;
  return since < 0 || since >= MIN_GAP_MS;
}

export const emptyDocument = (): SyncDocument => ({ folders: [], feeds: [], settings: {} });

export function documentOf(lib: Library): SyncDocument {
  return {
    folders: lib.folders.map((f) => ({ id: f.id, title: f.title, icon: f.icon })),
    feeds: lib.feeds.map((f) => ({ url: f.url, title: f.title, renamed: f.renamed, folderId: f.folderId, siteUrl: f.siteUrl, iconUrl: f.iconUrl, ...(f.tags?.length ? { tags: f.tags } : {}) })),
    settings: {},
  };
}

export function encode(doc: SyncDocument): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    folders: doc.folders.map((f) => ({ id: f.id, title: f.title, icon: f.icon })),
    feeds: doc.feeds.map((f) => ({ url: f.url, title: f.title, renamed: f.renamed, folderId: f.folderId, siteUrl: f.siteUrl, iconUrl: f.iconUrl, ...(f.tags?.length ? { tags: f.tags } : {}) })),
    settings: Object.fromEntries(Object.keys(doc.settings).sort().map((k) => [k, doc.settings[k]])),
  });
}

/** Null when the text isn't a sync file, or is from a newer version (it is then left alone). */
/** A feed's tags from the file, or nothing when it has none (#187). */
function tagsOf(value: unknown): { tags?: string[] } {
  const tags = Array.isArray(value) ? value.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter((t) => t) : [];
  return tags.length ? { tags } : {};
}

export function decode(text: string): SyncDocument | null {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(root) || root.format !== FORMAT || typeof root.version !== "number" || root.version > VERSION) return null;
  const folders: SyncFolder[] = [];
  for (const f of Array.isArray(root.folders) ? root.folders : []) {
    if (!isObject(f) || typeof f.id !== "string" || !f.id || typeof f.title !== "string" || !f.title.trim()) continue;
    if (folders.some((x) => x.id === f.id)) continue;
    folders.push({ id: f.id, title: f.title, icon: typeof f.icon === "string" && f.icon.trim() ? f.icon : DEFAULT_ICON });
  }
  const folderIds = new Set(folders.map((f) => f.id));
  const feeds: SyncFeed[] = [];
  for (const f of Array.isArray(root.feeds) ? root.feeds : []) {
    if (!isObject(f) || typeof f.url !== "string" || !f.url || feeds.some((x) => x.url === f.url)) continue;
    feeds.push({
      url: f.url,
      title: typeof f.title === "string" && f.title.trim() ? f.title : f.url,
      renamed: f.renamed === true,
      folderId: typeof f.folderId === "string" && folderIds.has(f.folderId) ? f.folderId : null,
      siteUrl: typeof f.siteUrl === "string" && f.siteUrl ? f.siteUrl : null,
      iconUrl: typeof f.iconUrl === "string" && f.iconUrl ? f.iconUrl : null,
      ...tagsOf(f.tags),
    });
  }
  const read: Record<string, number> = {};
  if (isObject(root.read)) for (const [k, v] of Object.entries(root.read)) if (typeof v === "number") read[k] = Math.trunc(v);
  const settings: Record<string, string> = {};
  if (isObject(root.settings)) for (const [k, v] of Object.entries(root.settings)) if (typeof v === "string") settings[k] = v;
  return { folders, feeds, settings, legacyRead: root.version < 3 ? read : {} };
}

const topicKey = (title: string) => title.trim().toLowerCase();

export function merge(base: SyncDocument | null, local: SyncDocument, remote: SyncDocument): SyncDocument {
  const b = base ?? emptyDocument();
  // Without a base (just signed in) nothing says who changed what: both sides' feeds and tags stay,
  // and one that is in both is as the account has it, not as this device had it long ago.
  const own = base ? local : { ...local, folders: underAccount(local.folders, remote.folders, (f) => f.id), feeds: underAccount(local.feeds, remote.feeds, (f) => f.url) };
  const folders = mergeRecords(b.folders, own.folders, remote.folders, (f) => f.id, mergeFolder);
  const folderIds = new Set(folders.map((f) => f.id));
  // A topic that is gone may have become another one with its name (topicsForTags): its feeds go along.
  const names = new Map([...b.folders, ...remote.folders, ...local.folders].map((f) => [f.id, topicKey(f.title)]));
  const byName = new Map(folders.map((f) => [topicKey(f.title), f.id]).reverse() as [string, string][]);
  const feeds = mergeRecords(b.feeds, own.feeds, remote.feeds, (f) => f.url, mergeFeed, ownFeed).map((f) =>
    f.folderId && !folderIds.has(f.folderId) ? { ...f, folderId: byName.get(names.get(f.folderId) ?? "") ?? null } : f,
  );
  // A device without synced settings yet takes the file's, so its defaults don't overwrite them.
  const settings = Object.keys(b.settings).length === 0 ? joinSettings(local.settings, remote.settings) : mergeSettings(b.settings, local.settings, remote.settings);
  return { folders, feeds, settings, legacyRead: remote.legacyRead ?? {} };
}

/** Per setting: a change in this browser wins, otherwise the other devices' value (or its removal). */
function mergeSettings(base: Record<string, string>, local: Record<string, string>, remote: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const joined = joinSettings(local, remote);
  for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const value = local[k] === base[k] ? remote[k] : local[k];
    // Disconnected here (Instapaper refused the old sign-in) while another device connected again:
    // the new connection counts, else every device would lose it.
    const reconnected = k === INSTAPAPER_TOKEN && local[k] === "" && remote[k] !== base[k] && remote[k];
    // New to this browser (the app was updated) while another device used it already: what is here is
    // the default, not a choice.
    const isNew = base[k] === undefined && local[k] !== undefined && remote[k] !== undefined && k !== INSTAPAPER_TOKEN && !IMPORT_NAMES.includes(k);
    if (reconnected) out[k] = remote[k];
    else if (isNew) out[k] = joined[k];
    else if (value !== undefined) out[k] = value;
  }
  return out;
}

/** This device's records, each as the account has it when it has it too. */
function underAccount<T>(local: T[], remote: T[], key: (t: T) => string): T[] {
  const there = new Map(remote.map((t) => [key(t), t]));
  return local.map((t) => there.get(key(t)) ?? t);
}

function same<T>(a: T | undefined, b: T | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** What changed on one side counts; changed on both, this browser's. */
function changed<T>(base: T, local: T, remote: T): T {
  return same(local, base) ? remote : local;
}

function mergeFolder(base: SyncFolder | undefined, local: SyncFolder, remote: SyncFolder): SyncFolder {
  return { ...local, title: changed(base?.title, local.title, remote.title)!, icon: changed(base?.icon, local.icon, remote.icon)! };
}

/** A feed changed on both sides, per field: an icon found here doesn't undo a name or tag given elsewhere. */
function mergeFeed(base: SyncFeed | undefined, local: SyncFeed, remote: SyncFeed): SyncFeed {
  const name = (f: SyncFeed) => ({ title: f.title, renamed: f.renamed });
  // The user's own name goes before one the feed gives itself.
  const named = remote.renamed && !local.renamed && !base?.renamed ? name(remote) : changed(base && name(base), name(local), name(remote))!;
  const old = base?.tags ?? [];
  const [here, there] = [local.tags ?? [], remote.tags ?? []];
  const tags = [...here.filter((tag) => there.includes(tag) || !old.includes(tag)), ...there.filter((tag) => !here.includes(tag) && !old.includes(tag))];
  return {
    url: local.url,
    ...named,
    folderId: changed(base?.folderId ?? null, local.folderId, remote.folderId),
    siteUrl: changed(base?.siteUrl ?? null, local.siteUrl, remote.siteUrl),
    iconUrl: changed(base?.iconUrl ?? null, local.iconUrl, remote.iconUrl),
    ...tagsOf(tags),
  };
}

/** A feed without what the app fills in itself: a new title, website or icon doesn't bring back a feed removed elsewhere. */
const ownFeed = (f: SyncFeed): SyncFeed => ({ ...f, title: f.renamed ? f.title : "", siteUrl: null, iconUrl: null });

/** With `own` for what counts as an edit against a removal: the user's own part of a record. */
function mergeRecords<T>(base: T[], local: T[], remote: T[], key: (t: T) => string, both: (base: T | undefined, local: T, remote: T) => T, own: (t: T) => T = (t) => t): T[] {
  const b = new Map(base.map((t) => [key(t), t]));
  const l = new Map(local.map((t) => [key(t), t]));
  const r = new Map(remote.map((t) => [key(t), t]));
  const edited = (before: T | undefined, left: T | undefined) => (before && left && same(own(before), own(left)) ? undefined : left);
  const merged = new Map<string, T>();
  for (const k of new Set([...l.keys(), ...r.keys(), ...b.keys()])) {
    const pick = same(l.get(k), b.get(k)) ? r.get(k) : same(r.get(k), b.get(k)) ? l.get(k) : l.has(k) && r.has(k) ? both(b.get(k), l.get(k)!, r.get(k)!) : edited(b.get(k), l.get(k) ?? r.get(k));
    if (pick !== undefined) merged.set(k, pick);
  }
  const baseOrder = base.map(key).filter((k) => l.has(k));
  const localOrder = local.map(key).filter((k) => b.has(k));
  const localOrderChanged = !same(baseOrder, localOrder);
  const [first, second] = localOrderChanged ? [local, remote] : [remote, local];
  const order = new Set<string>();
  for (const k of [...first.map(key), ...second.map(key)]) if (merged.has(k)) order.add(k);
  return [...order].map((k) => merged.get(k)!);
}

/** This device's side. */
export function localDocument(lib: Library): SyncDocument {
  return documentOf(lib);
}

/**
 * Makes the library match the merged document: folders and feeds (removed ones lose their
 * articles). A version 2 file's read marks are kept for the articles this browser doesn't have, so
 * per-item sync takes them over.
 */
export function apply(lib: Library, merged: SyncDocument): Library {
  const existing = new Map(lib.feeds.map((f) => [f.url, f]));
  const feeds: Feed[] = merged.feeds.map((f) => {
    const old = existing.get(f.url);
    return {
      url: f.url,
      title: f.title,
      renamed: f.renamed,
      folderId: f.folderId,
      siteUrl: f.siteUrl ?? old?.siteUrl ?? null,
      iconUrl: f.iconUrl ?? old?.iconUrl ?? null,
      ...(f.tags?.length ? { tags: f.tags } : {}),
    };
  });
  const urls = new Set(feeds.map((f) => f.url));
  const articles = lib.articles.filter((a) => urls.has(a.feedUrl));
  const have = new Set(articles.map(articleKey));
  // The read articles of a feed removed on another device keep their mark, as in removeFeed (#157):
  // without it this device would tell the account they are unread.
  const marks = lib.articles.filter((a) => a.read && !urls.has(a.feedUrl)).map((a) => [articleKey(a), sortTime(a)] as const);
  const legacy = Object.entries(merged.legacyRead ?? {}).filter(([k]) => !have.has(k) && !(k in lib.readElsewhere));
  return {
    ...lib,
    feeds,
    articles: articles.length === lib.articles.length ? lib.articles : articles,
    folders: merged.folders.map((f) => ({ ...f })),
    readElsewhere: legacy.length + marks.length === 0 ? lib.readElsewhere : { ...lib.readElsewhere, ...Object.fromEntries(legacy), ...Object.fromEntries(marks) },
  };
}

export function hasNewFeeds(lib: Library, merged: SyncDocument): boolean {
  return merged.feeds.some((f) => !lib.feeds.some((x) => x.url === f.url));
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The document as this browser last saved or read it, with the account's version of it. */
export interface SyncBase {
  version: number;
  text: string;
  /** The account it was synced with (its id); missing in one from an older version. */
  account?: string;
  /** What this browser was saving on top of it: it can have arrived while the answer got lost. */
  sending?: string;
  /** The settings the app knew then; missing in one from an older version. A setting it learned since was never synced here. */
  names?: string[];
}

export interface SyncTarget {
  read(knownVersion: number | null): Promise<ReadAnswer>;
  write(baseVersion: number, text: string): Promise<WriteAnswer>;
}

/** Saves after another device's save are tried again this often, then given up until next time. */
const MAX_ATTEMPTS = 4;

/** A record that arrived and was changed elsewhere since, per field: what is as it was sent arrived. */
function fields<T extends object>(known: T, sent: T, now: T): T {
  const names = Object.keys({ ...sent, ...known, ...now }) as (keyof T)[];
  return Object.fromEntries(names.map((name) => [name, same(sent[name], now[name]) ? sent[name] : known[name]]).filter(([, value]) => value !== undefined)) as T;
}

/**
 * The base, now that the account has [now]: where that is what this browser was sending, it arrived.
 * Another device may have changed something else in it since.
 */
function reached(base: SyncDocument | null, sent: SyncDocument, now: SyncDocument): SyncDocument | null {
  if (encode(sent) === encode(now)) return now;
  if (!base) return null;
  const records = <T extends object>(known: T[], mine: T[], there: T[], key: (t: T) => string): T[] => {
    const [k, s, r] = [known, mine, there].map((list) => new Map(list.map((t) => [key(t), t])));
    return [...new Set([...k.keys(), ...s.keys()])].flatMap((id) => {
      const [old, mine, there] = [k.get(id), s.get(id), r.get(id)];
      const value = same(mine, there) ? mine : old && mine && there ? fields(old, mine, there) : old;
      return value === undefined ? [] : [value];
    });
  };
  const settings = records(Object.entries(base.settings), Object.entries(sent.settings), Object.entries(now.settings), ([name]) => name);
  return {
    folders: records(base.folders, sent.folders, now.folders, (f) => f.id),
    feeds: records(base.feeds, sent.feeds, now.feeds, (f) => f.url),
    settings: Object.fromEntries(settings),
  };
}

/** The base without the settings this app didn't know when it was stored: carried along then, never this browser's. */
export function withoutNew(base: SyncBase, known: string[]): SyncBase {
  const learned = base.names ? known.filter((name) => !base.names!.includes(name)) : [];
  const doc = decode(base.text);
  if (!doc || !learned.some((name) => name in doc.settings)) return base;
  const without = (d: SyncDocument) => encode({ ...d, settings: Object.fromEntries(Object.entries(d.settings).filter(([name]) => !learned.includes(name))) });
  const sent = base.sending ? decode(base.sending) : null;
  // Read afresh: the account's document may be the same, but not what it means here.
  return { ...base, version: -1, text: without(doc), ...(sent ? { sending: without(sent) } : {}) };
}

/**
 * One sync: reads the account's document, lets mergeIn merge it into this browser's library (it
 * gets the base and the remote document, applies the result and returns it), and saves the result
 * when it differs. When another device saved in between, merges again with that document. Returns
 * the new base; `keep` stores the base in between, before each save.
 */
export async function syncRound(
  target: SyncTarget,
  saved: SyncBase | null,
  mergeIn: (base: SyncDocument | null, remote: SyncDocument | null) => SyncDocument,
  keep: (base: SyncBase) => Promise<void> = async () => undefined,
): Promise<SyncBase> {
  let base = saved ? decode(saved.text) : null;
  const sent = saved?.sending ? decode(saved.sending) : null;
  let answer: ReadAnswer | WriteAnswer = await target.read(saved && base ? saved.version : null);
  if (answer.kind !== "unchanged" && answer.text !== null) {
    const now = decode(answer.text);
    if (now && sent) base = reached(base, sent, now);
    // Versions only go up: the account was deleted and made again, and nothing was synced with this one.
    if (saved && answer.version < saved.version) base = null;
  }
  for (let attempt = 1; ; attempt++) {
    const remote = answer.kind === "unchanged" ? base : answer.text === null ? null : decode(answer.text);
    if (answer.kind !== "unchanged" && answer.text !== null && !remote) throw new SyncError("unreadableFile");
    // Without a document there is nothing to merge with: this browser's library becomes it.
    const out = mergeIn(remote ? base : null, remote);
    const text = encode(out);
    if (remote && encode(remote) === text) return { version: answer.version, text };
    // What was merged in is in the library now. Kept as the base before saving, so when the save
    // fails, the next sync doesn't take it for this browser's own change.
    await keep({ version: answer.version, text: remote ? encode(remote) : "", sending: text });
    const result = await target.write(answer.version, text);
    if (result.kind === "saved") return { version: result.version, text };
    if (attempt >= MAX_ATTEMPTS) throw new SyncError("server");
    // What was just merged in is this browser's state now, so it is the base for the next try.
    base = remote;
    answer = result;
  }
}
