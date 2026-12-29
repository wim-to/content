/**
 * The library in IndexedDB (#106): feeds and folders in the key-value store, every article and every
 * item in its own store, so a change writes only what changed (like the Android app's Room tables).
 * On first use the library of older versions (one "library" value, and "saved" for Saved without an
 * account) moves in once and is then deleted.
 */

import { articleKey, emptyLibrary, type Article, type Feed, type Folder, type Library } from "./library";
import { itemsOf, sameItem, type Item } from "./items";
import { mergeItems } from "./syncRows";
import { ARTICLES, db, ITEMS, SYNC_ROWS } from "./storage";
import { apply, documentOf, merge } from "./sync";
import type { ItemRow, ItemSyncState } from "./syncRows";

const KV = "kv";
/** Changes with every write of the library, so a tab sees that another one wrote. */
const REVISION = "libraryRevision";

/** What to write after a change: feeds and folders in full when they changed, else only what changed. */
export interface LibraryChanges {
  feeds: Feed[] | null;
  folders: Folder[] | null;
  articles: Article[];
  deletedArticles: string[];
  items: Item[];
  deletedItems: string[];
  /** The whole map when it changed (it changes only while syncing), else null. */
  readElsewhere: Record<string, number> | null;
}

export function changesBetween(old: Library, next: Library): LibraryChanges {
  const [articles, deletedArticles] = diff(old.articles, next.articles, articleKey, (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const [items, deletedItems] = diff(old.items, next.items, (i) => i.key, sameItem);
  return {
    feeds: old.feeds === next.feeds || JSON.stringify(old.feeds) === JSON.stringify(next.feeds) ? null : next.feeds,
    folders: old.folders === next.folders || JSON.stringify(old.folders) === JSON.stringify(next.folders) ? null : next.folders,
    articles,
    deletedArticles,
    items,
    deletedItems,
    readElsewhere: old.readElsewhere === next.readElsewhere || JSON.stringify(old.readElsewhere) === JSON.stringify(next.readElsewhere) ? null : next.readElsewhere,
  };
}

export const allOf = (lib: Library): LibraryChanges => ({
  feeds: lib.feeds,
  folders: lib.folders,
  articles: lib.articles,
  deletedArticles: [],
  items: lib.items,
  deletedItems: [],
  readElsewhere: lib.readElsewhere,
});

export const isEmpty = (c: LibraryChanges) =>
  c.feeds === null && c.folders === null && c.readElsewhere === null && c.articles.length + c.deletedArticles.length + c.items.length + c.deletedItems.length === 0;

function diff<T>(old: T[], next: T[], key: (t: T) => string, same: (a: T, b: T) => boolean): [T[], string[]] {
  if (old === next) return [[], []];
  const before = new Map(old.map((t) => [key(t), t]));
  const changed = next.filter((t) => {
    const was = before.get(key(t));
    return was === undefined || (was !== t && !same(was, t));
  });
  const kept = new Set(next.map(key));
  return [changed, [...before.keys()].filter((k) => !kept.has(k))];
}

/** A library read from older or damaged storage, made safe to use. */
export function libraryOf(value: Partial<Library> | undefined): Library {
  if (!value) return emptyLibrary();
  return {
    feeds: Array.isArray(value.feeds) ? value.feeds : [],
    folders: Array.isArray(value.folders) ? value.folders : [],
    articles: Array.isArray(value.articles) ? value.articles : [],
    items: itemsOf(value.items),
    readElsewhere: readElsewhereOf(value.readElsewhere),
  };
}

function readElsewhereOf(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, t]) => typeof t === "number"));
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** The stored library. */
export async function loadLibrary(): Promise<Library> {
  const d = await db();
  const tx = d.transaction([KV, ARTICLES, ITEMS], "readonly");
  const kv = tx.objectStore(KV);
  const [feeds, folders, articles, items, readElsewhere] = await Promise.all([
    request(kv.get("feeds")),
    request(kv.get("folders")),
    request(tx.objectStore(ARTICLES).getAll()),
    request(tx.objectStore(ITEMS).getAll()),
    request(kv.get("readElsewhere")),
  ]);
  return libraryOf({ feeds, folders, articles, items, readElsewhere });
}

/** What is stored in the same step as the library: values by key (undefined removes one), also what only the account [bound] is for may store. */
export interface Along {
  values: Map<string, unknown>;
  bound: Synced | null;
}

/** What was last synced with the account [key] is of: values, and the item rows that changed (null: gone). */
export interface Synced {
  key: string;
  values: Map<string, unknown>;
  rows: Map<string, ItemRow | null>;
}

/**
 * Writes what changed, all or nothing; [replace] first empties the stores and drops the old values and
 * what was synced. False when what was synced is for another account than the one signed in by now: that
 * part is then left out.
 */
export async function writeLibrary(changes: LibraryChanges, replace = false, revision: string = crypto.randomUUID(), along: Along = { values: new Map(), bound: null }): Promise<boolean> {
  const { bound } = along;
  if (!replace && isEmpty(changes) && along.values.size === 0 && !bound) return true;
  const d = await db();
  const tx = d.transaction([KV, ARTICLES, ITEMS, SYNC_ROWS], "readwrite");
  const kv = tx.objectStore(KV);
  const articles = tx.objectStore(ARTICLES);
  const items = tx.objectStore(ITEMS);
  const rows = tx.objectStore(SYNC_ROWS);
  const values = (all: Map<string, unknown>) => all.forEach((value, key) => (value === undefined ? kv.delete(key) : kv.put(value, key)));
  if (replace) {
    articles.clear();
    items.clear();
    rows.clear();
    for (const key of ["library", "saved", "itemsVersion", "syncBase"]) kv.delete(key);
  }
  if (changes.feeds) kv.put(changes.feeds, "feeds");
  if (changes.folders) kv.put(changes.folders, "folders");
  if (changes.readElsewhere) kv.put(changes.readElsewhere, "readElsewhere");
  for (const key of changes.deletedArticles) articles.delete(key);
  for (const a of changes.articles) articles.put(a, articleKey(a));
  for (const key of changes.deletedItems) items.delete(key);
  for (const i of changes.items) items.put(i);
  if (replace || !isEmpty(changes)) kv.put(revision, REVISION);
  values(along.values);
  let same = true;
  if (bound) {
    const account = kv.get("account");
    account.onsuccess = () => {
      same = (account.result as { key?: unknown } | undefined)?.key === bound.key;
      if (!same) return;
      values(bound.values);
      bound.rows.forEach((row, key) => (row ? rows.put(row) : rows.delete(key)));
    };
  }
  await done(tx);
  return same;
}

/** The revision of the stored library: another one than this tab last read or wrote means another tab changed it. */
export async function libraryRevision(): Promise<string | null> {
  const d = await db();
  const value: unknown = await request(d.transaction(KV, "readonly").objectStore(KV).get(REVISION));
  return typeof value === "string" ? value : null;
}

/**
 * What another tab stored (disk), with what changed in this one since it last read or wrote the
 * library (base to local) on top. A tab that wrote or synced its own older copy would undo the
 * other tab's changes.
 */
export function rebase(base: Library, local: Library, disk: Library): Library {
  if (local === base) return disk;
  const mine = changesBetween(base, local);
  if (isEmpty(mine)) return disk;
  const lists = mine.feeds || mine.folders ? apply(disk, merge(documentOf(base), documentOf(local), documentOf(disk))) : disk;
  const urls = new Set(lists.feeds.map((f) => f.url));
  const readElsewhere = { ...lists.readElsewhere };
  if (mine.readElsewhere) {
    for (const [key, time] of Object.entries(local.readElsewhere)) if (base.readElsewhere[key] !== time) readElsewhere[key] = time;
    for (const key of Object.keys(base.readElsewhere)) if (!(key in local.readElsewhere)) delete readElsewhere[key];
  }
  const was = new Map(mine.articles.length > 0 ? base.articles.map((a) => [articleKey(a), a]) : []);
  const theirs = new Map(mine.articles.length > 0 ? disk.articles.map((a) => [articleKey(a), a]) : []);
  // New here while another tab heard that it was read on another device: read, and not marked unread there.
  const readThere = (a: Article): Article => {
    const key = articleKey(a);
    if (was.has(key) || theirs.has(key) || !(key in readElsewhere)) return a;
    delete readElsewhere[key];
    return { ...a, read: true };
  };
  // The other way around: this tab heard it, and another one just stored the article.
  const here = mine.readElsewhere ? new Set(base.articles.map(articleKey)) : null;
  const stored = here
    ? lists.articles.map((a) => {
        const key = articleKey(a);
        if (here.has(key) || !(key in readElsewhere)) return a;
        delete readElsewhere[key];
        return { ...a, read: true };
      })
    : lists.articles;
  return {
    ...lists,
    articles: patch(stored, mine.articles.filter((a) => urls.has(a.feedUrl)).map((a) => readThere(readInEither(a, was, theirs))), mine.deletedArticles, articleKey),
    items: patch(lists.items, mine.items.map((i) => bothTabs(base, i, disk)), mine.deletedItems, (i) => i.key),
    readElsewhere,
  };
}

/** An article changed in this tab (its feed brought a new text), with the read mark another tab gave or took meanwhile. */
function readInEither(mine: Article, was: Map<string, Article>, theirs: Map<string, Article>): Article {
  const before = was.get(articleKey(mine));
  const other = theirs.get(articleKey(mine));
  return before && other && mine.read === before.read && other.read !== before.read ? { ...mine, read: other.read } : mine;
}

/** An item changed in this tab, with what another tab (or a sync) changed on it since, also when both just made it. */
function bothTabs(base: Library, mine: Item, disk: Library): Item {
  const was = base.items.find((i) => i.key === mine.key);
  const theirs = disk.items.find((i) => i.key === mine.key);
  return theirs && JSON.stringify(was) !== JSON.stringify(theirs) ? mergeItems(was ?? null, mine, theirs) : mine;
}

function patch<T>(list: T[], changed: T[], deleted: string[], key: (t: T) => string): T[] {
  if (changed.length === 0 && deleted.length === 0) return list;
  const next = new Map(list.map((t) => [key(t), t]));
  for (const k of deleted) next.delete(k);
  for (const t of changed) next.set(key(t), t);
  return [...next.values()];
}

/** What this browser last synced of the account's items (syncRows.ts). */
export async function loadItemSyncState(): Promise<ItemSyncState> {
  const d = await db();
  const tx = d.transaction([KV, SYNC_ROWS], "readonly");
  const [version, rows] = await Promise.all([request(tx.objectStore(KV).get("itemsVersion")), request(tx.objectStore(SYNC_ROWS).getAll())]);
  const out: Record<string, ItemRow> = {};
  for (const r of rows as ItemRow[]) if (typeof r?.key === "string" && typeof r.version === "number" && r.data) out[r.key] = r;
  return { version: typeof version === "number" ? version : 0, rows: out };
}

/** What to store after a sync that started from previous: only the rows that changed. */
export function itemChangesBetween(previous: ItemSyncState, next: ItemSyncState): Map<string, ItemRow | null> {
  const out = new Map<string, ItemRow | null>();
  // Deleted rows aren't kept: saving that key again later costs one conflict, which brings the deletion back.
  for (const key of Object.keys(previous.rows)) if (!next.rows[key]?.data) out.set(key, null);
  for (const row of Object.values(next.rows)) if (row.data && previous.rows[row.key] !== row) out.set(row.key, row);
  return out;
}

/** Forgets what was synced with the account. */
export async function forgetSynced(): Promise<void> {
  const d = await db();
  const tx = d.transaction([KV, SYNC_ROWS], "readwrite");
  tx.objectStore(SYNC_ROWS).clear();
  tx.objectStore(KV).delete("itemsVersion");
  tx.objectStore(KV).delete("syncBase");
  await done(tx);
}
