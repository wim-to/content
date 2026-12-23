/**
 * Per-item sync (#106, docs/sync.md), a port of the Android app's sync/SyncRows.kt and
 * sync/ItemSync.kt: one row per item ("item:<item key>") and one per read feed article
 * ("read:<feed url> <article id>"), each with its JSON data, or null when it is gone. No article
 * text: an item row holds the link, title, picture address, memberships, tags, note and highlights;
 * a read row only the article's date.
 */

import { SyncError } from "./account";
import { bothNotes, cleanTags, isWebLink, itemOf as itemByKey, joinItems, putItem, type Highlight, type Item, type SharedBy } from "./items";
import { articleKey, setRead, sortTime, type Article, type Folder, type Library } from "./library";
import { KEEP_READ_MS } from "./sync";

export const ITEM = "item:";
export const READ = "read:";

export type RowData = Record<string, unknown>;

export interface ItemRow {
  key: string;
  version: number;
  data: RowData | null;
}

export interface ItemsPage {
  version: number;
  rows: ItemRow[];
  more: boolean;
}

export interface ItemChange {
  key: string;
  baseVersion: number;
  data: RowData | null;
}

export interface ItemsWritten {
  version: number;
  saved: Record<string, number>;
  conflicts: ItemRow[];
  /** Keys of rows the account found too large to keep: not saved, and not sent again in this sync. */
  refused?: string[];
}

/** The account's items (worker/src/account.ts): AccountClient in the app, a fake in tests. */
export interface ItemsTarget {
  readItems(since: number): Promise<ItemsPage>;
  /**
   * With `together`, a conflict on one keeps them all from being saved; `quiet`: nothing an app shows
   * changed, so the other devices aren't told.
   */
  writeItems(rows: ItemChange[], how?: { together?: boolean; quiet?: boolean }): Promise<ItemsWritten>;
}

/** What this browser last synced of the account's items: the version and every row as synced (the base). */
export interface ItemSyncState {
  version: number;
  rows: Record<string, ItemRow>;
}

export const emptyItemSyncState = (): ItemSyncState => ({ version: 0, rows: {} });

export function itemData(i: Item): RowData {
  return {
    url: i.url,
    title: i.title,
    imageUrl: i.imageUrl,
    feedUrl: i.feedUrl,
    articleId: i.articleId,
    createdAt: i.createdAt,
    readingList: i.readingList ? { state: i.readingList.state, addedAt: i.readingList.addedAt } : null,
    folder: i.folder,
    service: i.service,
    bookmark: i.bookmark ? { addedAt: i.bookmark.addedAt, collection: i.bookmark.collection } : null,
    liked: i.liked,
    tags: i.tags,
    note: i.note,
    highlights: i.highlights.map((h) => ({ id: h.id, quote: h.quote, prefix: h.prefix, suffix: h.suffix, occurrence: h.occurrence, note: h.note, createdAt: h.createdAt })),
    // In thousandths, so both apps write the same number.
    progress: Math.round(i.progress * 1000),
    sharedBy: i.sharedBy ? { email: i.sharedBy.email, name: i.sharedBy.name, at: i.sharedBy.at ?? 0, waits: i.sharedBy.waits === true, read: i.sharedBy.read === true } : null,
    unread: i.unread === true,
  };
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function highlightOf(v: unknown): Highlight | null {
  const m = obj(v);
  const id = str(m?.id);
  const quote = str(m?.quote);
  if (!m || !id || !quote) return null;
  return {
    id,
    quote,
    prefix: str(m.prefix) ?? "",
    suffix: str(m.suffix) ?? "",
    occurrence: Math.max(0, num(m.occurrence) ?? 0),
    note: str(m.note) ?? "",
    createdAt: num(m.createdAt) ?? 0,
  };
}

/** The item an item row describes, or null when the data isn't one; `local` gives what isn't synced (the description). */
export function itemOfRow(key: string, data: RowData, local: Item | undefined): Item | null {
  const url = str(data.url);
  if (!url || !isWebLink(url)) return null;
  const createdAt = num(data.createdAt) ?? 0;
  const reading = obj(data.readingList);
  const bookmark = obj(data.bookmark);
  const state = reading?.state === "toread" || reading?.state === "archived" ? reading.state : null;
  const seen = new Set<string>();
  const imageUrl = str(data.imageUrl);
  return {
    key,
    url,
    title: str(data.title)?.trim() ? str(data.title)! : url,
    description: local?.description ?? "",
    imageUrl: imageUrl?.startsWith("https://") ? imageUrl : null,
    feedUrl: str(data.feedUrl),
    articleId: str(data.articleId),
    createdAt,
    readingList: reading && state ? { state, addedAt: num(reading.addedAt) ?? createdAt } : null,
    folder: str(data.folder)?.trim() || null,
    service: str(data.service) || null,
    bookmark: bookmark ? { addedAt: num(bookmark.addedAt) ?? createdAt, collection: str(bookmark.collection)?.trim() || null } : null,
    liked: data.liked === true,
    tags: cleanTags(Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === "string") : []),
    note: str(data.note) ?? "",
    highlights: (Array.isArray(data.highlights) ? data.highlights : []).flatMap((h) => {
      const parsed = highlightOf(h);
      if (!parsed || seen.has(parsed.id)) return [];
      seen.add(parsed.id);
      return [parsed];
    }),
    progress: Math.min(1, Math.max(0, (Number(data.progress) || 0) / 1000)),
    sharedBy: sharedByOf(data.sharedBy),
    unread: data.unread === true,
  };
}

function sharedByOf(v: unknown): SharedBy | null {
  const m = obj(v);
  const email = str(m?.email);
  return m && email ? { email, name: str(m.name) ?? "", at: num(m.at) ?? 0, waits: m.waits === true, read: m.read === true } : null;
}

export const readData = (time: number): RowData => ({ time });

export const readTimeOf = (data: RowData | null | undefined): number | null => (data ? num(data.time) : null);

/** Whether a key is of a row this browser makes from its library (item and read rows). */
const ofLibrary = (key: string) => key.startsWith(ITEM) || key.startsWith(READ);

/** This browser's data for a row. A read mark older than keepSince counts as gone; unknown kinds stay as they were (base). */
export function localRow(lib: Library, key: string, keepSince: number, base: RowData | null, articles?: Map<string, Article>): RowData | null {
  if (key.startsWith(ITEM)) {
    const item = itemByKey(lib, key.slice(ITEM.length));
    return item ? itemData(item) : null;
  }
  if (key.startsWith(READ)) {
    const k = key.slice(READ.length);
    const article = (articles ?? new Map(lib.articles.map((a) => [articleKey(a), a]))).get(k);
    const own = article ? (article.read ? sortTime(article) : null) : (lib.readElsewhere[k] ?? null);
    // Another device may date the article later: the mark goes only once it is old by both dates.
    const time = own === null ? null : Math.max(own, readTimeOf(base) ?? own);
    return time !== null && time >= keepSince ? readData(time) : null;
  }
  return base;
}

/** Every row the library has now (item and read rows), by key. */
export function localRows(lib: Library, keepSince: number): Map<string, RowData> {
  const rows = new Map<string, RowData>();
  for (const item of lib.items) rows.set(ITEM + item.key, itemData(item));
  const have = new Set<string>();
  for (const a of lib.articles) {
    const k = articleKey(a);
    have.add(k);
    if (a.read && sortTime(a) >= keepSince) rows.set(READ + k, readData(sortTime(a)));
  }
  for (const [k, time] of Object.entries(lib.readElsewhere)) if (!have.has(k) && time >= keepSince) rows.set(READ + k, readData(time));
  return rows;
}

/** Two rows' data mean the same (each app may write its JSON a little differently). */
export function sameRow(key: string, a: RowData | null, b: RowData | null): boolean {
  if (a === null || b === null) return a === b;
  if (key.startsWith(ITEM)) {
    const k = key.slice(ITEM.length);
    const x = itemOfRow(k, a, undefined);
    const y = itemOfRow(k, b, undefined);
    return JSON.stringify(x && itemData(x)) === JSON.stringify(y && itemData(y));
  }
  // A mark is a mark whatever its time: an article without a date counts from when each device
  // downloaded it, so comparing times would make two devices rewrite each other's row for ever.
  if (key.startsWith(READ)) return (readTimeOf(a) === null) === (readTimeOf(b) === null);
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The tags in the list now, and what this sync's document says became of the ones no longer in it: their new
 * names, or none when they were removed. All in lower case.
 */
export interface TagsNow {
  listed: Set<string>;
  became: Map<string, Set<string>>;
}

/** What became of the tags in each list `before`, by the list `after` it (each pair of one sync). */
export function becameOf(changes: [Folder[], Folder[]][]): Map<string, Set<string>> {
  const name = (f: Folder) => f.title.trim().toLowerCase();
  const names = new Map<string, Set<string>>();
  for (const f of changes.flat(2)) names.set(f.id, (names.get(f.id) ?? new Set()).add(name(f)));
  const out = new Map<string, Set<string>>();
  for (const [before] of changes) for (const f of before) out.set(name(f), new Set([...(out.get(name(f)) ?? []), ...names.get(f.id)!]));
  return out;
}

/**
 * Three-way merge of one row: whatever differs from base on one side is a change on that side and
 * wins; both changed, this browser wins, except that an edit by the user beats a removal. Items merge per
 * field, tags as a set and highlights per highlight. Items without a base are combined (combineItems).
 */
export function mergeRow(key: string, base: RowData | null, local: RowData | null, remote: RowData | null, tags: TagsNow = { listed: new Set(), became: new Map() }): RowData | null {
  if (sameRow(key, local, base)) return remote;
  if (sameRow(key, remote, base) || sameRow(key, local, remote)) return local;
  if (local === null || remote === null) {
    const left = local ?? remote;
    return base && left && key.startsWith(ITEM) && !editedByUser(key.slice(ITEM.length), base, left, tags) ? null : left;
  }
  if (!key.startsWith(ITEM)) return local;
  const k = key.slice(ITEM.length);
  const b = base ? itemOfRow(k, base, undefined) : null;
  const l = itemOfRow(k, local, undefined);
  const r = itemOfRow(k, remote, undefined);
  if (!l) return remote;
  if (!r) return local;
  return itemData(mergeItems(b, l, r));
}

/**
 * Whether an item differs from its base by something the user did to that article, which keeps it when it is
 * removed elsewhere. Not: a title or picture the app found, or a tag of the
 * article that is no longer in the list of tags: it was removed there, or renamed. Another tag than its new
 * name is the user's; when this sync doesn't know the new name (the one before stopped halfway), one is let through.
 */
function editedByUser(k: string, base: RowData, left: RowData, tags: TagsNow): boolean {
  const b = itemOfRow(k, base, undefined);
  const l = itemOfRow(k, left, undefined);
  if (!b || !l) return true;
  const less = (from: string[], other: string[]) => from.map((t) => t.toLowerCase()).filter((t) => !other.some((o) => o.toLowerCase() === t));
  const gone = less(b.tags, l.tags);
  if (gone.some((t) => tags.listed.has(t))) return true;
  const added = less(l.tags, b.tags).filter((t) => !gone.some((g) => tags.became.get(g)?.has(t)));
  if (added.length > gone.filter((t) => !tags.became.has(t)).length) return true;
  return !eq(itemData({ ...l, tags: b.tags, title: b.title, imageUrl: b.imageUrl }), itemData(b));
}

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The same article here and in the account, never synced with each other (the first sync after
 * signing in, or saved on two devices at once). Nothing says which side changed what, so an empty
 * value here is no change and never wins: everything of the user's on either stays, and where both
 * have something else (the title, archived or not), the account's counts.
 */
export function combineItems(l: Item, r: Item): Item {
  const own = new Map(l.highlights.map((h) => [h.id, h]));
  const sameShare = l.sharedBy && r.sharedBy && l.sharedBy.at === r.sharedBy.at && l.sharedBy.email === r.sharedBy.email;
  const joined = joinItems(r, l);
  return {
    ...joined,
    note: bothNotes(r.note, l.note),
    highlights: joined.highlights.map((h) => ({ ...h, note: bothNotes(h.note, own.get(h.id)?.note ?? "") })),
    sharedBy: sameShare ? mergeShared(null, l.sharedBy!, r.sharedBy!) : joined.sharedBy,
    unread: l.unread === true && r.unread === true,
  };
}

export function mergeItems(b: Item | null, l: Item, r: Item): Item {
  if (!b) return combineItems(l, r);
  const pick = <K extends keyof Item>(field: K): Item[K] => (eq(l[field], b[field]) ? r[field] : l[field]);
  return {
    ...l,
    url: pick("url"),
    title: pick("title"),
    imageUrl: pick("imageUrl"),
    feedUrl: pick("feedUrl"),
    articleId: pick("articleId"),
    createdAt: Math.min(l.createdAt, r.createdAt),
    readingList: pick("readingList"),
    folder: pick("folder"),
    // Once kept in a service it stays there.
    service: pick("service") ?? l.service ?? r.service,
    bookmark: pick("bookmark"),
    liked: pick("liked"),
    tags: mergeTags(b.tags, l.tags, r.tags),
    note: pick("note"),
    highlights: mergeHighlights(b.highlights, l.highlights, r.highlights),
    progress: pick("progress"),
    // Who shared it: once known it stays; the latest share, read and in the inbox follow the side that changed it.
    sharedBy: l.sharedBy && r.sharedBy ? mergeShared(b.sharedBy ?? null, l.sharedBy, r.sharedBy) : (l.sharedBy ?? r.sharedBy ?? null),
    // Read on either device is read: nothing makes a newsletter unread again.
    unread: l.unread === true && r.unread === true,
  };
}

/** The latest share. Two devices that took in the same one: read or removed on either is read or removed. */
function mergeShared(base: SharedBy | null, local: SharedBy, remote: SharedBy): SharedBy {
  if (eq(local, base)) return remote;
  if (eq(remote, base)) return local;
  if (local.at === remote.at && local.email === remote.email) return { ...local, read: local.read || remote.read, waits: local.waits && remote.waits };
  return (remote.at ?? 0) > (local.at ?? 0) ? remote : local;
}

/** Tags as a set: each side's additions and removals both count (case ignored). */
export function mergeTags(base: string[], local: string[], remote: string[]): string[] {
  const has = (list: string[], tag: string) => list.some((t) => t.toLowerCase() === tag.toLowerCase());
  const kept = local.filter((t) => has(remote, t) || !has(base, t));
  const added = remote.filter((t) => !has(local, t) && !has(base, t));
  return cleanTags([...kept, ...added]);
}

/** Highlights per id: a change on one side wins; both changed, this browser; an edit beats a removal. */
export function mergeHighlights(base: Highlight[], local: Highlight[], remote: Highlight[]): Highlight[] {
  const b = new Map(base.map((h) => [h.id, h]));
  const l = new Map(local.map((h) => [h.id, h]));
  const r = new Map(remote.map((h) => [h.id, h]));
  const ids = [...new Set([...local.map((h) => h.id), ...remote.map((h) => h.id), ...base.map((h) => h.id)])];
  return ids
    .flatMap((id) => {
      const pick = eq(l.get(id), b.get(id)) ? r.get(id) : eq(r.get(id), b.get(id)) ? l.get(id) : (l.get(id) ?? r.get(id));
      return pick ? [pick] : [];
    })
    .sort((x, y) => x.createdAt - y.createdAt);
}

/**
 * The library after taking a row's merged data: an item row puts or removes the item; a read row
 * marks the article read or unread, or, for an article this browser doesn't have, remembers it in
 * readElsewhere. An article older than keepSince whose mark was dropped stays as it is.
 */
export function applyRow(lib: Library, key: string, data: RowData | null, keepSince: number): Library {
  if (key.startsWith(ITEM)) {
    const itemKey = key.slice(ITEM.length);
    const local = itemByKey(lib, itemKey);
    const item = data ? itemOfRow(itemKey, data, local) : null;
    if (item) return putItem(lib, item);
    if (data || !local) return lib;
    return { ...lib, items: lib.items.filter((i) => i.key !== itemKey) };
  }
  if (key.startsWith(READ)) return applyReads(lib, new Map([[key.slice(READ.length), readTimeOf(data)]]), keepSince);
  return lib;
}

/** Read marks (article key → date, null: unread) in one step, so thousands of them stay quick. */
export function applyReads(lib: Library, reads: Map<string, number | null>, keepSince: number): Library {
  if (reads.size === 0) return lib;
  const read = new Set<string>();
  const unread = new Set<string>();
  const elsewhere = { ...lib.readElsewhere };
  let elsewhereChanged = false;
  const articles = new Map(lib.articles.map((a) => [articleKey(a), a]));
  for (const [k, time] of reads) {
    const article = articles.get(k);
    if (article) {
      if (time === null && sortTime(article) < keepSince) continue;
      (time !== null ? read : unread).add(k);
    } else if (time === null) {
      if (k in elsewhere) {
        delete elsewhere[k];
        elsewhereChanged = true;
      }
    } else if (elsewhere[k] !== time) {
      elsewhere[k] = time;
      elsewhereChanged = true;
    }
  }
  let result = lib;
  if (read.size > 0) result = setRead(result, read, true);
  if (unread.size > 0) result = setRead(result, unread, false);
  return elsewhereChanged ? { ...result, readElsewhere: elsewhere } : result;
}

/**
 * Before a row's key: what this browser is saving of it, stored with the base before it is sent. A save
 * can arrive while its answer gets lost; the next sync then finds its own row in the account. Without
 * this it would take that for another device's change, and undo what the user did here since.
 */
export const SENDING = "sending:";

/**
 * Notes what is about to be sent (only what the library makes: item and read rows). [here] is what this
 * browser has of a row, where a sync with Instapaper sends more than that.
 */
export function markSending(base: Record<string, ItemRow>, changes: ItemChange[], here: (change: ItemChange) => RowData | null = (change) => change.data) {
  for (const change of changes) {
    if (!ofLibrary(change.key)) continue;
    const key = SENDING + change.key;
    base[key] = { key, version: 0, data: { row: here(change) } };
  }
}

/** The answer came, or a full read showed what arrived. Whether there was anything to forget. */
export function clearSending(base: Record<string, ItemRow>, keys: string[] = Object.keys(base)): boolean {
  let any = false;
  for (const k of keys) {
    const key = k.startsWith(SENDING) ? k : SENDING + k;
    if (key in base) any = delete base[key];
  }
  return any;
}

/**
 * What a row was last synced as, now that the account has [remote]: where that is what this browser was
 * sending, it arrived. Another device may have changed more of it since, so items are looked at per
 * field, and tags and highlights one by one.
 */
function reached(key: string, known: RowData | null, sending: ItemRow | undefined, remote: RowData | null): RowData | null {
  if (!sending) return known;
  const sent = (sending.data?.row ?? null) as RowData | null;
  if (sameRow(key, sent, remote)) return remote;
  // Without a base they are combined: another device may have saved the same article by itself.
  if (!key.startsWith(ITEM) || !sent || !remote || !known) return known;
  const list = (row: RowData, field: string) => (Array.isArray(row[field]) ? (row[field] as unknown[]) : []);
  const agreed = (field: string, id: (value: unknown) => string) => {
    const of = (row: RowData) => new Map(list(row, field).map((v) => [id(v), v]));
    const [k, s, r] = [of(known), of(sent), of(remote)];
    return [...new Set([...k.keys(), ...s.keys()])].flatMap((x) => {
      const value = eq(s.get(x), r.get(x)) ? s.get(x) : k.get(x);
      return value === undefined ? [] : [value];
    });
  };
  const out: RowData = { ...known };
  for (const field of Object.keys(sent)) if (eq(sent[field], remote[field])) out[field] = sent[field];
  out.tags = agreed("tags", (t) => String(t).toLowerCase());
  out.highlights = agreed("highlights", (h) => String(obj(h)?.id));
  return out;
}

/** Saves after other devices' changes are tried again this often, then given up until next time. */
const MAX_ATTEMPTS = 4;
/** At most this many rows per save (the account's limit). */
const BATCH = 500;
/** The account refuses a save over 4 MB (worker/src/account.ts); well under it. */
const BATCH_BYTES = 3 * 1024 * 1024;
/** The account keeps no row with a longer key or more data than this (worker/src/account.ts). */
export const MAX_KEY_LENGTH = 2048;
export const MAX_ROW_BYTES = 64 * 1024;

/** Whether the account would refuse this row for its size. Such a row stays on this device only. */
export function tooLarge(change: ItemChange): boolean {
  return change.key.length > MAX_KEY_LENGTH || (change.data !== null && JSON.stringify(change.data).length > MAX_ROW_BYTES);
}

/** Whether this version understands the row's data. */
export const readable = (row: ItemRow): boolean => row.data === null || !row.key.startsWith(ITEM) || itemOfRow(row.key.slice(ITEM.length), row.data, undefined) !== null;

/**
 * The library after merging rows from the account into it; base then holds them as synced. Rows
 * this browser already has at that version (its own saves coming back) are skipped. A deleted row
 * is kept in base only with keepDeleted (a conflict): saving that key again must name the deletion's
 * version.
 */
export function takeIn(lib: Library, base: Record<string, ItemRow>, rows: ItemRow[], keepSince: number, keepDeleted = false, became: TagsNow["became"] = new Map()): Library {
  let result = lib;
  // Taking a row in only changes that row's article, so the articles as they were still answer for the others.
  const articles = new Map(lib.articles.map((a) => [articleKey(a), a]));
  const tags: TagsNow = { listed: new Set(lib.folders.map((f) => f.title.trim().toLowerCase())), became };
  // Read marks are applied together at the end: one at a time would be slow with thousands.
  const reads = new Map<string, number | null>();
  for (const row of rows) {
    const known = base[row.key];
    if (known && known.version >= row.version) continue;
    // Data this version can't read is left alone: neither applied nor taken as the base.
    if (!readable(row)) continue;
    const was = reached(row.key, known?.data ?? null, base[SENDING + row.key], row.data);
    clearSending(base, [row.key]);
    const local = localRow(result, row.key, keepSince, was, articles);
    const merged = mergeRow(row.key, was, local, row.data, tags);
    if (!sameRow(row.key, merged, local)) {
      if (row.key.startsWith(READ)) reads.set(row.key.slice(READ.length), readTimeOf(merged));
      else result = applyRow(result, row.key, merged, keepSince);
    }
    if (row.data === null && !keepDeleted) delete base[row.key];
    else base[row.key] = row;
  }
  return applyReads(result, reads, keepSince);
}

/**
 * Whether a read mark this browser no longer sends was taken off by the user, and not just grown
 * old. Only that is told to the account: a mark that is old by this browser's clock or dates may
 * still be recent on another device, which would show the article as unread again.
 */
function markedUnread(key: string, articles: Map<string, Article>): boolean {
  const article = articles.get(key.slice(READ.length));
  // Without the article nobody can have marked it unread here.
  return article !== undefined && !article.read;
}

/** The rows whose data in this browser differs from what was last synced, to save. */
export function itemChanges(lib: Library, base: Record<string, ItemRow>, keepSince: number): ItemChange[] {
  const local = localRows(lib, keepSince);
  const out: ItemChange[] = [];
  for (const [key, data] of local) {
    const known = base[key];
    if (!sameRow(key, data, known?.data ?? null)) out.push({ key, baseVersion: known?.version ?? 0, data });
  }
  let articles: Map<string, Article> | undefined;
  for (const [key, known] of Object.entries(base)) {
    if (local.has(key) || !ofLibrary(key)) continue;
    if (known.data === null) continue;
    articles ??= new Map(lib.articles.map((a) => [articleKey(a), a]));
    if (key.startsWith(READ) && !markedUnread(key, articles)) continue;
    out.push({ key, baseVersion: known.version, data: null });
  }
  return out;
}

/**
 * Read marks grown old leave what this browser remembers of the account, without a word to the
 * account itself (see markedUnread). Should the article count as recent again later, saving its
 * mark meets the account's row and takes that as the base.
 */
export function forgetOldReads(lib: Library, base: Record<string, ItemRow>, keepSince: number): void {
  let articles: Map<string, Article> | undefined;
  for (const [key, known] of Object.entries(base)) {
    if (!key.startsWith(READ) || known.data === null) continue;
    articles ??= new Map(lib.articles.map((a) => [articleKey(a), a]));
    if (localRow(lib, key, keepSince, known.data, articles)) continue;
    if (!markedUnread(key, articles)) delete base[key];
  }
}

/**
 * The changes in saves the account accepts: at most BATCH rows and about BATCH_BYTES each. Two in a
 * row that are `joined` always go in the same save.
 */
export function batches(changes: ItemChange[], joined: (first: ItemChange, second: ItemChange) => boolean = () => false): ItemChange[][] {
  const units: ItemChange[][] = [];
  for (const change of changes) {
    const unit = units[units.length - 1];
    if (unit && joined(unit[unit.length - 1], change)) unit.push(change);
    else units.push([change]);
  }
  const out: ItemChange[][] = [];
  let size = 0;
  for (const unit of units) {
    const bytes = unit.reduce((sum, change) => sum + new TextEncoder().encode(JSON.stringify(change)).length, 0);
    const last = out[out.length - 1];
    if (!last || last.length + unit.length > BATCH || size + bytes > BATCH_BYTES) {
      out.push([...unit]);
      size = bytes;
    } else {
      last.push(...unit);
      size += bytes;
    }
  }
  return out;
}

/** Reads the rows changed since the state's version and merges them in; its rows then hold them. Gives the version read. */
export async function readChanges(
  target: ItemsTarget,
  state: ItemSyncState,
  now: number,
  update: (change: (lib: Library) => Library) => Library,
  keep: (state: ItemSyncState) => Promise<void>,
  became?: TagsNow["became"],
): Promise<number> {
  for (let { version } = state; ; ) {
    const page = await target.readItems(version);
    if (page.version < version) {
      // Versions only go up: the account was deleted and made again, and nothing was synced with this one.
      for (const key of Object.keys(state.rows)) delete state.rows[key];
      version = 0;
      continue;
    }
    if (page.rows.length > 0) update((lib) => takeIn(lib, state.rows, page.rows, now - KEEP_READ_MS, false, became));
    version = page.version;
    // Everything is read: what isn't there by now never arrived.
    const settled = !page.more && clearSending(state.rows);
    if (page.rows.length > 0 || settled) await keep({ version, rows: { ...state.rows } });
    if (!page.more) return version;
  }
}

/**
 * One per-item sync: reads the rows changed since the last sync and merges them in, then saves the
 * rows this browser changed; a conflict is merged the same way and saved again. `update` changes
 * the library in one step and returns it. Returns the new state, to keep for the next sync. `keep`
 * stores it after each step: what was merged in is in the library then, so it must be in the base
 * too. Else a sync that is cut off (offline, the page closed) makes the next one take it for this
 * browser's own change, and undo what another device did meanwhile.
 */
export async function syncItems(
  target: ItemsTarget,
  state: ItemSyncState,
  now: number,
  update: (change: (lib: Library) => Library) => Library,
  keep: (state: ItemSyncState) => Promise<void> = async () => undefined,
  became?: TagsNow["became"],
): Promise<ItemSyncState> {
  const base: Record<string, ItemRow> = { ...state.rows };
  const keepSince = now - KEEP_READ_MS;
  const version = await readChanges(target, { version: state.version, rows: base }, now, update, keep, became);
  // Rows too large for the account (a very long link, very many highlights) are left out, so the
  // others still sync; they are looked at again next time.
  const refused = new Set<string>();
  for (let attempt = 0; ; attempt++) {
    let changes: ItemChange[] = [];
    update((lib) => {
      changes = itemChanges(lib, base, keepSince).filter((change) => !refused.has(change.key) && (!tooLarge(change) || !refused.add(change.key)));
      return lib;
    });
    if (changes.length === 0) break;
    if (attempt >= MAX_ATTEMPTS) throw new SyncError("server");
    for (const batch of batches(changes)) {
      markSending(base, batch);
      await keep({ version, rows: { ...base } });
      const written = await target.writeItems(batch);
      clearSending(base, batch.map((change) => change.key));
      for (const key of written.refused ?? []) refused.add(key);
      for (const change of batch) {
        const saved = written.saved[change.key];
        if (saved === undefined) continue;
        if (change.data === null) delete base[change.key];
        else base[change.key] = { key: change.key, version: saved, data: change.data };
      }
      // One this version can't read can't be merged: left alone too, else it would hold up every sync.
      for (const row of written.conflicts) if (!readable(row)) refused.add(row.key);
      if (written.conflicts.length > 0) update((lib) => takeIn(lib, base, written.conflicts, keepSince, true, became));
      await keep({ version, rows: { ...base } });
    }
  }
  update((lib) => {
    forgetOldReads(lib, base, keepSince);
    return lib;
  });
  return { version, rows: base };
}
