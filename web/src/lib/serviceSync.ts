/**
 * Keeps Saved and a connected service in step, everything both ways, as the Android app's
 * services/ServiceSync.kt does (#109, #145). Reader is the library; a service is somewhere it is
 * also kept. Per field: what changed here is sent, what changed there comes in, and when the same
 * field changed on both sides between two rounds the later change wins. A value is never sent just
 * because the two sides differ, or sent back right after it came in, because each row is what was
 * last seen or sent there. One removed from Reader is removed there. Connecting starts with
 * importService, once. A failed call keeps everything and is tried again.
 */

import { instapaperBookmarkId } from "./instapaperLinks";
import { changeItem, cleanKey, cleanTags, itemOf, keyOfLink, looseKeyOfLink, newItem, putItem, type Item } from "./items";
import type { Library } from "./library";
import { isNewsletter } from "./newsletters";
import { mergeTags } from "./syncRows";

/** An article at the service, as far as Saved syncs it. */
export interface RemoteEntry {
  remoteId: string;
  url: string;
  title: string;
  description: string;
  imageUrl: string | null;
  /** When it was saved there, in milliseconds. */
  addedAt: number;
  archived: boolean;
  liked: boolean;
  tags: string[];
  /** Its folder, only while not archived. */
  folder: string | null;
  /** How far it was read, 0 to 1. */
  progress: number;
  /** When it last changed there, in milliseconds; 0 when the service doesn't say. */
  changedAt?: number;
  /** In a row: false for one seen there but not in step (not imported). */
  linked?: boolean;
}

export interface RemoteChanges {
  entries: RemoteEntry[];
  /** Ids deleted at the service since the cursor. */
  deleted: string[];
  cursor: string;
}

/** How recently an item must have been saved for its text to go with it (#247). */
export const CONTENT_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A service Saved can sync with (Instapaper on the web). */
export interface SavedSyncService {
  id: string;
  /** Whether it keeps reading progress. */
  progress: boolean;
  /** Whether it takes the article's text with a new article (#247), so it shows what Content shows. */
  content?: boolean;
  changes(cursor: string | null): Promise<RemoteChanges>;
  add(url: string, title: string, tags: string[], archived: boolean, folder: string | null, content?: string | null): Promise<RemoteEntry>;
  update(have: RemoteEntry, want: RemoteEntry): Promise<RemoteEntry>;
  remove(remoteId: string): Promise<void>;
  /** Gives an article it already has a new text (#468), with `content` only; returns the entry afterwards. */
  replaceContent?(have: RemoteEntry, content: string): Promise<RemoteEntry>;
  /** Its folders by name, for choosing what to import. */
  folderNames(): Promise<string[]>;
}

/** What this browser last saw at the service: its cursor and each article as it had it, by item key. */
export interface ServiceSyncState {
  cursor: string | null;
  rows: Record<string, RemoteEntry>;
}

export const emptyServiceSyncState: ServiceSyncState = { cursor: null, rows: {} };

/**
 * A state's map with its keys as the items have them since #253 (cleanKey). An entry already under
 * that key keeps it; a second one for the same article (the service has it twice) stays under its old
 * key, which no item has any more, so the next sync removes that copy there like any article taken
 * out of Saved. Like the Android app's ServiceSync.rekey.
 */
export function rekeyed<T>(map: Record<string, T>): Record<string, T> {
  if (Object.keys(map).every((k) => cleanKey(k) === k)) return map;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(map)) if (cleanKey(k) === k) out[k] = v;
  for (const [k, v] of Object.entries(map)) {
    const clean = cleanKey(k);
    if (clean !== k) out[clean in out ? k : clean] = v;
  }
  return out;
}

/** Why a sync stopped early: the problem's name, as the service gives it. */
export class ServiceSyncError extends Error {
  readonly problem: string;

  constructor(problem: string) {
    super(problem);
    this.problem = problem;
  }
}

/** A library that lost most of its articles at once is more likely damaged than the user's wish. */
const MAX_SAFE_REMOVALS = 20;
const PROGRESS_STEP = 0.01;
/** Before the service's id: the key of a second copy there of an article in step under another address (takeIn). */
const TWIN = "twin:";

export interface ServiceSyncResult {
  state: ServiceSyncState;
  /** Why it stopped early, or null when everything got through. */
  problem: string | null;
  /** How many articles an import brought in. */
  imported?: number;
}

const isLinked = (row: RemoteEntry | undefined) => row !== undefined && row.linked !== false;

/**
 * One sync with [service]. [update] applies a change to the library as it is right
 * now and returns the result, so changes made during the sync are kept. [editedAt] says when each
 * item last changed here, for "the later change wins"; [elsewhere] holds the items another service
 * keeps in step.
 */
export async function syncService(
  service: SavedSyncService,
  state: ServiceSyncState,
  update: (change: (lib: Library) => Library) => Library,
  now: number,
  editedAt: Record<string, number> = {},
  elsewhere: Set<string> = new Set(),
  /**
   * The text Content shows for a saved item (#247), sent with it when it is new there, or null (the
   * service then fetches the page itself). Only for items saved in the last CONTENT_DAYS days, so
   * connecting doesn't load every article at once. Like ServiceSync.kt.
   */
  textOf: (item: Item) => Promise<string | null> = async () => null,
  /** Mark incoming newsletters as unread (the setting, newsletters.ts): off, they come in read. */
  markNewslettersUnread = false,
  /**
   * Stores the state after each thing done there, with the library it belongs to: a sync that is cut
   * off (the page closed) would otherwise do it again, or take it for a change made there.
   */
  keep: (state: ServiceSyncState) => Promise<void> = async () => undefined,
): Promise<ServiceSyncResult> {
  const rows: Record<string, RemoteEntry> = { ...state.rows };
  let cursor = state.cursor;
  const progress = service.progress;
  const kept = () => keep({ cursor, rows: { ...rows } });
  const problemOf = (e: unknown) => (e instanceof ServiceSyncError ? e.problem : "server");
  try {
    const changes = await service.changes(cursor);
    // A first look without rows here (another device imported): what isn't in Reader yet stays there.
    const adopt = cursor !== null;
    update((lib) => takeIn(lib, rows, changes, progress, now, adopt, editedAt, elsewhere, markNewslettersUnread));
    cursor = changes.cursor;
    await kept();
  } catch (e) {
    return { state: { cursor, rows }, problem: problemOf(e) };
  }
  try {
    let library = update((lib) => lib);
    for (const item of library.items) {
      if (!item.readingList) continue;
      const have = rows[item.key];
      // An article that only exists in Instapaper (a forwarded email, by Instapaper's page) is never
      // saved there again as a link.
      if (!have && instapaperBookmarkId(item.url) !== null) continue;
      if (!have) {
        const recent = now - item.readingList.addedAt <= CONTENT_DAYS * DAY_MS;
        const text = service.content && recent ? await textOf(item).catch(() => null) : null;
        let added = await service.add(item.url, item.title, item.tags, item.readingList.state === "archived", folderOf(item), text);
        const target = { ...entryOf(item, added.remoteId) };
        if (!sameCore(added, target, progress)) added = await service.update(added, target);
        rows[item.key] = { ...added, linked: true };
        await kept();
      } else {
        // In step (again): only what differs from what was last seen or sent goes.
        let want = entryOf(item, have.remoteId);
        if (!isLinked(have)) {
          // There already but never in step (not imported): the two join first, so its tags, like and
          // progress there aren't overwritten with this article's empty ones.
          library = update((lib) => {
            const own = itemOf(lib, item.key);
            return own?.readingList ? put(lib, item.key, own, merge(undefined, entryOf(own, have.remoteId), have, progress), have, now) : lib;
          });
          const joined = itemOf(library, item.key);
          if (!joined?.readingList) continue;
          want = entryOf(joined, have.remoteId);
        }
        const same = sameCore(have, want, progress);
        rows[item.key] = { ...(same ? have : await service.update(have, want)), linked: true };
        if (!same) await kept();
      }
    }
    library = update((lib) => lib);
    const gone = Object.keys(rows).filter((key) => isLinked(rows[key]) && !itemOf(library, key)?.readingList);
    const linked = Object.values(rows).filter(isLinked).length;
    if (gone.length > MAX_SAFE_REMOVALS && gone.length * 2 > linked) return { state: { cursor, rows }, problem: "refused" };
    for (const key of gone) {
      await service.remove(rows[key].remoteId);
      delete rows[key];
      await kept();
    }
  } catch (e) {
    return { state: { cursor, rows }, problem: problemOf(e) };
  }
  return { state: { cursor, rows }, problem: null };
}

/**
 * Brings in what the service has, once, when it is connected (#145): everything when [everything]
 * (the user's choice, #251), else nothing. Each article arrives where it belongs, as it is; one
 * Reader has already keeps its own values and gains the service's tags. What isn't imported is
 * remembered as seen, so it stays there until it changes.
 */
export async function importService(
  service: SavedSyncService,
  state: ServiceSyncState,
  everything: boolean,
  update: (change: (lib: Library) => Library) => Library,
  now: number,
): Promise<ServiceSyncResult> {
  const rows: Record<string, RemoteEntry> = { ...state.rows };
  let count = 0;
  try {
    const changes = await service.changes(null);
    update((lib) => {
      let result = lib;
      const loose = looseIndex(lib, rows);
      for (const remote of changes.entries) {
        const key = keyFor(result, rows, loose, remote.url);
        if (!key) continue;
        if (!everything) {
          if (!isLinked(rows[key])) rows[key] = { ...remote, linked: false };
          continue;
        }
        const item = itemOf(result, key);
        const local = item?.readingList ? entryOf(item, remote.remoteId) : null;
        result = put(result, key, item, local ? merge(undefined, local, remote, service.progress) : remote, remote, now);
        rows[key] = { ...remote, linked: true };
        count++;
      }
      return result;
    });
    return { state: { cursor: changes.cursor, rows }, problem: null, imported: count };
  } catch (e) {
    return { state, problem: e instanceof ServiceSyncError ? e.problem : "server" };
  }
}

/** The library after what changed at the service; [rows] then holds the service's articles as seen now. */
export function takeIn(
  lib: Library,
  rows: Record<string, RemoteEntry>,
  changes: RemoteChanges,
  progress: boolean,
  now: number,
  adopt = true,
  editedAt: Record<string, number> = {},
  elsewhere: Set<string> = new Set(),
  /** Mark incoming newsletters as unread (the setting, newsletters.ts). */
  markNewslettersUnread = false,
): Library {
  let result = lib;
  const byRemoteId = new Map(Object.entries(rows).map(([key, e]) => [e.remoteId, key]));
  const loose = looseIndex(lib, rows);
  for (const remote of changes.entries) {
    let key = byRemoteId.get(remote.remoteId) ?? keyFor(result, rows, loose, remote.url);
    if (!key) continue;
    if (key.startsWith(TWIN)) {
      // A second copy there: it waits, until it changes while the first is gone.
      const main = keyOfLink(remote.url);
      if (!main) continue;
      const twin = rows[key];
      if (isLinked(rows[main]) || sameCore(twin, remote, progress)) {
        rows[key] = { ...remote, linked: false };
        continue;
      }
      delete rows[key];
      rows[main] = twin;
      key = main;
    }
    const base = rows[key];
    const item = itemOf(result, key);
    const saved = item?.readingList ? item : undefined;
    const linked = isLinked(base);
    // Saved there a second time under another address (tracking parameters): the one in step counts,
    // else this one's empty tags and like would pass for changes. It is remembered, to take over when the first goes.
    if (linked && base.remoteId !== remote.remoteId && base.url !== remote.url && !changes.deleted.includes(base.remoteId)) {
      rows[TWIN + remote.remoteId] = { ...remote, linked: false };
      continue;
    }
    const changedThere = !base || !sameCore(base, remote, progress);
    let link = linked;
    if (saved && linked) {
      // In step: per field, what changed there comes in. Removed there and saved again it is a new
      // bookmark, to read from the start: its tags and like weren't taken off, so ours stay.
      const savedAgain = base.remoteId !== remote.remoteId && changes.deleted.includes(base.remoteId);
      const own = entryOf(saved, remote.remoteId);
      const seen = savedAgain ? { ...base, archived: own.archived, progress: own.progress, liked: false, tags: [] } : base;
      const remoteLater = (remote.changedAt ?? 0) > 0 && (remote.changedAt ?? 0) > (editedAt[key] ?? 0);
      result = put(result, key, saved, merge(seen, own, remote, progress, remoteLater), remote, now);
    } else if (saved) {
      // The same link in both, not in step yet: it joins.
      result = put(result, key, saved, merge(undefined, entryOf(saved, remote.remoteId), remote, progress), remote, now);
      link = true;
    } else if (linked) {
      // Taken out of Saved here and not sent yet: it stays out, unless it changed there since.
      if (changedThere) result = put(result, key, item, remote, remote, now);
    } else if (base) {
      // Seen there but not in step (not imported): only a change there brings it in.
      if (changedThere) {
        result = put(result, key, item, remote, remote, now);
        link = true;
      }
    } else if (adopt) {
      result = put(result, key, item, remote, remote, now);
      // An email that just arrived there (a newsletter) waits unread, with the setting on (newsletters.ts).
      if (markNewslettersUnread && !item && isNewsletter(remote.url) && !remote.archived) result = changeItem(result, key, (i) => ({ ...i, unread: true }));
      link = true;
    }
    rows[key] = { ...remote, linked: link };
  }
  for (const gone of changes.deleted) {
    const key = byRemoteId.get(gone);
    if (!key) continue;
    const base = rows[key];
    // Saved again there since, under a new id: that one is in step now, not deleted.
    if (base && base.remoteId !== gone) continue;
    delete rows[key];
    const item = itemOf(result, key);
    if (!base || !isLinked(base) || !item?.readingList) continue;
    // Only one of two copies was removed there: the other takes its place, and it stays in Saved.
    const twin = Object.keys(rows).find((k) => k.startsWith(TWIN) && !changes.deleted.includes(rows[k].remoteId) && keyOfLink(rows[k].url) === key);
    if (twin) {
      const other = rows[twin];
      delete rows[twin];
      rows[key] = { ...other, linked: true };
      result = put(result, key, item, merge(undefined, entryOf(item, other.remoteId), other, progress), other, now);
      continue;
    }
    // Changed here since: the edit stays (and is sent again); otherwise it leaves Saved.
    if (!sameCore(base, entryOf(item, base.remoteId), progress)) continue;
    // Another service keeps it in step: it stays in Saved.
    if (elsewhere.has(key)) continue;
    result = putItem(result, { ...item, readingList: null, folder: null, liked: false, tags: [] });
  }
  return result;
}

/**
 * Three-way merge of the core: a field changed on one side takes that side's value; changed on
 * both, the later change wins ([remoteLater]: the service's; otherwise Reader's). Tags as a set.
 */
/**
 * Saved items not yet in step with this service, by their link without tracking parameters: where an
 * article the service has but this browser hasn't linked can belong. Another device may have sent it,
 * and the service may keep its link without those parameters; matching only the exact link then made
 * a second item (a duplicate here, not at the service). Like the Android app's ServiceSync.looseIndex.
 */
export function looseIndex(lib: Library, rows: Record<string, RemoteEntry>): Map<string, string> {
  const index = new Map<string, string>();
  for (const item of lib.items) {
    if (!item.readingList || isLinked(rows[item.key])) continue;
    const loose = looseKeyOfLink(item.url);
    if (loose && !index.has(loose)) index.set(loose, item.key);
  }
  return index;
}

/** The item a service's link belongs to: the same link, else a saved item from [loose] not yet linked, else a new one. */
export function keyFor(lib: Library, rows: Record<string, RemoteEntry>, loose: Map<string, string>, url: string): string | null {
  const exact = keyOfLink(url);
  if (!exact) return null;
  if (itemOf(lib, exact) || rows[exact]) return exact;
  const looseKey = looseKeyOfLink(url);
  const match = looseKey ? loose.get(looseKey) : undefined;
  return match && !isLinked(rows[match]) ? match : exact;
}

export function merge(base: RemoteEntry | undefined, local: RemoteEntry, remote: RemoteEntry, progress: boolean, remoteLater = false): RemoteEntry {
  const pick = <T>(b: T | undefined, l: T, r: T): T => (l === b ? r : r === b || b === undefined ? l : remoteLater ? r : l);
  const folder = sameName(local.folder, base?.folder ?? null)
    ? remote.folder
    : !base || sameName(remote.folder, base.folder)
      ? local.folder
      : remoteLater
        ? remote.folder
        : local.folder;
  const merged: RemoteEntry = {
    ...local,
    title: pick(base?.title, local.title, remote.title),
    archived: pick(base?.archived, local.archived, remote.archived),
    // Never in step before: a like or progress on either side stays.
    liked: base ? pick(base.liked, local.liked, remote.liked) : local.liked || remote.liked,
    tags: mergeTags(base?.tags ?? [], local.tags, remote.tags),
    folder,
    progress: !progress ? local.progress : base ? pick(base.progress, local.progress, remote.progress) : Math.max(local.progress, remote.progress),
  };
  return merged.archived ? { ...merged, folder: null } : merged;
}

/** A saved item as a service entry. */
export function entryOf(item: Item, remoteId: string): RemoteEntry {
  return {
    remoteId,
    url: item.url,
    title: item.title,
    description: item.description,
    imageUrl: item.imageUrl,
    addedAt: item.readingList?.addedAt ?? item.createdAt,
    archived: item.readingList?.state === "archived",
    liked: item.liked,
    tags: item.tags,
    folder: folderOf(item),
    progress: item.progress,
  };
}

/** The same core: archived, liked, title, folder and tags (case ignored), and progress when it syncs. */
export function sameCore(a: RemoteEntry, b: RemoteEntry, progress: boolean): boolean {
  const tags = (t: string[]) => [...new Set(t.map((x) => x.toLowerCase()))].sort().join("\n");
  return (
    a.archived === b.archived &&
    a.liked === b.liked &&
    a.title === b.title &&
    sameName(a.folder, b.folder) &&
    tags(a.tags) === tags(b.tags) &&
    (!progress || Math.abs(a.progress - b.progress) < PROGRESS_STEP)
  );
}

const folderOf = (i: Item) => (i.readingList?.state === "toread" && i.folder?.trim() ? i.folder.trim() : null);

const sameName = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

function put(lib: Library, key: string, item: Item | undefined, entry: RemoteEntry, remote: RemoteEntry, now: number): Library {
  const base = item ?? newItem(lib, remote.url, remote.title, now, remote.description, remote.imageUrl);
  if (!base) return lib;
  return putItem(lib, {
    ...base,
    key,
    title: entry.title.trim() || base.title,
    description: base.description || remote.description,
    imageUrl: base.imageUrl ?? remote.imageUrl,
    readingList: { state: entry.archived ? "archived" : "toread", addedAt: base.readingList?.addedAt ?? remote.addedAt },
    liked: entry.liked,
    tags: cleanTags(entry.tags),
    folder: entry.archived ? null : entry.folder,
    progress: Math.min(1, Math.max(0, entry.progress)),
  });
}

/**
 * Sends a service that takes texts the new text of an article it has (#468): the whole article,
 * loaded with the user's sign-ins after a preview went there. The state with what the service has
 * now, or null when there was nothing to send it to or it failed (the next fuller text tries again).
 * As the Android app's `ServiceSync.resendText`.
 */
export async function resendText(service: SavedSyncService, state: ServiceSyncState, key: string, content: string): Promise<ServiceSyncState | null> {
  const have = state.rows[key];
  if (!service.content || !service.replaceContent || !have || have.linked === false) return null;
  try {
    const now = await service.replaceContent(have, content);
    // Only the text went there. What else the answer shows was changed there: the next sync takes that in.
    return { ...state, rows: { ...state.rows, [key]: { ...have, remoteId: now.remoteId, linked: true } } };
  } catch {
    return null;
  }
}
