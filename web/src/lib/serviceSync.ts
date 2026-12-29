/**
 * Keeps Saved and a connected service in step, everything both ways, as the Android app's
 * services/ServiceSync.kt does (#109, #145). Reader is the library; a service is somewhere it is
 * also kept. Per field: what changed here is sent, what changed there comes in, and when the same
 * field changed on both sides between two rounds the later change wins. A value is never sent just
 * because the two sides differ, or sent back right after it came in, because each row is what was
 * last seen or sent there. One removed from Reader is removed there. Connecting starts with
 * importService, once. A failed call keeps everything and is tried again.
 *
 * What was last seen or sent (the notes) is kept by a Keeper: with a Content account, in the account
 * itself, one record per article that every device reads and writes in turn (sharedNotes.ts);
 * without one, in this browser (OwnNotes). Before anything is sent, what is about to be sent is
 * written down (`want`), so whoever goes on after a sync that was cut off knows which of what it
 * finds there came from Content.
 */

import { instapaperBookmarkId } from "./instapaperLinks";
import { changeItem, cleanKey, cleanTags, itemOf, keyOfLink, looseKeyOfLink, newItem, putItem, respelledItems, respelledKey, type Item } from "./items";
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
  /**
   * In a row: what was being sent when this was written down, null for a removal. A row without an
   * id is an article being added there. Settled by the next look at the service (takeIn).
   */
  want?: RemoteEntry | null;
}

/** What became of one highlight there: its copy with the note it was last seen or sent with, and when (its note) was refused for the plan's limit. */
export interface HighlightLink {
  remoteId: string | null;
  note: string;
  refusedAt: number | null;
}

export type HighlightLinks = Record<string, Record<string, HighlightLink>>;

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

/** What was last seen at the service: its cursor and each article as it had it, by item key. */
export interface ServiceSyncState {
  cursor: string | null;
  rows: Record<string, RemoteEntry>;
  /** What became of each article's highlights there, by item key and highlight id. */
  links?: HighlightLinks;
}

export type ServiceNotes = Required<ServiceSyncState>;

export const notesOf = (state: ServiceSyncState): ServiceNotes => ({ cursor: state.cursor, rows: { ...state.rows }, links: { ...state.links } });

/** Keeps the notes of a sync together with the library they belong to. */
export interface Keeper {
  readonly notes: ServiceNotes;
  /** The library as it is right now. */
  current(): Library;
  /**
   * Changes the library and the notes in one step; gives the library with the change. It can run
   * more than once (another device changed something), each time on both as they are then.
   */
  take(change: (lib: Library, notes: ServiceNotes) => Library): Promise<Library>;
  /** Changes the notes, to be stored before long. */
  note(change: (notes: ServiceNotes) => void): void;
  /** Stores what note() changed. */
  flush(): Promise<void>;
  /** Before each call to the service: stores now and then, and stops when another device took over. */
  tick(): Promise<void>;
}

/** How often a long sync stores how far it got. */
export const STEP_MS = 30_000;
/** How long the text of an article to send is waited for; without it the article goes there by itself. */
export const TEXT_MS = 20_000;

/** The notes of a browser without a Content account: its own, stored by [store] with the library. */
export class OwnNotes implements Keeper {
  notes: ServiceNotes;
  private dirty = false;
  private stored: number;

  private readonly update: (change: (lib: Library) => Library) => Library;
  private readonly store: (notes: ServiceNotes) => Promise<void>;
  private readonly clock: () => number;

  constructor(state: ServiceSyncState, update: (change: (lib: Library) => Library) => Library, store: (notes: ServiceNotes) => Promise<void> = async () => undefined, clock: () => number = Date.now) {
    this.notes = notesOf(state);
    this.update = update;
    this.store = store;
    this.clock = clock;
    this.stored = clock();
  }

  current = () => this.update((lib) => lib);

  async take(change: (lib: Library, notes: ServiceNotes) => Library): Promise<Library> {
    const notes = notesOf(this.notes);
    const lib = this.update((lib) => change(lib, notes));
    this.notes = notes;
    this.dirty = true;
    await this.flush();
    return lib;
  }

  note(change: (notes: ServiceNotes) => void) {
    change(this.notes);
    this.dirty = true;
  }

  async flush() {
    if (!this.dirty) return;
    await this.store(notesOf(this.notes));
    this.dirty = false;
    this.stored = this.clock();
  }

  async tick() {
    if (this.clock() - this.stored >= STEP_MS) await this.flush();
  }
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
  /** [problem] was only about some articles: the others got through. */
  partly?: boolean;
}

export const isLinked = (row: RemoteEntry | undefined) => row !== undefined && row.linked !== false;

/** Written down as being added there; whether it got there isn't known yet. */
const isAdding = (row: RemoteEntry | undefined) => row !== undefined && row.remoteId === "";

/** So many server errors in a row mean the service has a problem, not the article. */
const MAX_SERVER_ERRORS = 3;

/**
 * What a service refused in one sync. An article it always refuses must not keep the ones after it from
 * going: those go on, and it is tried again next time. Like Refusals in ServiceSync.kt.
 */
export class Refusals {
  /** The first one, or null. */
  problem: string | null = null;
  private serverErrors = 0;

  /** A call got through: the service works. */
  worked() {
    this.serverErrors = 0;
  }

  /** Whether the sync goes on after [problem]: it was about one article. */
  passes(problem: string): boolean {
    const one = problem === "server" || problem === "notApproved" ? ++this.serverErrors < MAX_SERVER_ERRORS : problem === "invalid" || problem === "refused";
    if (one) this.problem ??= problem;
    return one;
  }

  /** What [call] gives, or null when the service refused it for this article. */
  async around<T>(call: () => Promise<T>): Promise<T | null> {
    try {
      const done = await call();
      this.worked();
      return done;
    } catch (e) {
      if (!this.passes(problemOf(e))) throw e;
      return null;
    }
  }
}

export const problemOf = (e: unknown) => (e instanceof ServiceSyncError ? e.problem : "server");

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
  keeper: Keeper = new OwnNotes(state, update),
): Promise<ServiceSyncResult> {
  const progress = service.progress;
  let problem: string | null = null;
  const refusals = new Refusals();
  try {
    const changes = await service.changes(keeper.notes.cursor);
    const library = await keeper.take((lib, notes) => {
      const before = { ...notes.rows };
      // A first look without rows here (another device imported): what isn't in Reader yet stays there.
      const adopt = notes.cursor !== null;
      const taken = takeIn(lib, notes.rows, changes, progress, now, adopt, editedAt, elsewhere, markNewslettersUnread);
      notes.cursor = changes.cursor;
      notes.links = linksInStep(notes.links, before, notes.rows);
      return joinSeen(taken, notes.rows, progress, now);
    });
    problem = await send(service, library, keeper, now, textOf, refusals);
  } catch (e) {
    problem = problemOf(e);
  }
  // What got through is kept, also when the rest didn't.
  await keeper.flush().catch((e: unknown) => (problem ??= problemOf(e)));
  return problem === null && refusals.problem ? { state: keeper.notes, problem: refusals.problem, partly: true } : { state: keeper.notes, problem };
}

/**
 * Saved articles the service has but that were never in step (not imported): the two join, so its
 * tags, like and progress there aren't overwritten with this article's empty ones.
 */
function joinSeen(lib: Library, rows: Record<string, RemoteEntry>, progress: boolean, now: number): Library {
  let result = lib;
  for (const item of lib.items) {
    const have = rows[item.key];
    if (!item.readingList || !have || isLinked(have)) continue;
    result = put(result, item.key, item, merge(undefined, entryOf(item, have.remoteId), have, progress), have, now);
    rows[item.key] = { ...have, linked: true };
  }
  return result;
}

/** What [work] gives, or null when it takes longer than [ms]. */
function within<T>(ms: number, work: Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Sends what in [library] differs from what was last seen or sent. Gives the problem it stopped at, if any. */
async function send(service: SavedSyncService, library: Library, keeper: Keeper, now: number, textOf: (item: Item) => Promise<string | null>, refusals: Refusals): Promise<string | null> {
  const { rows } = keeper.notes;
  // An article that only exists in Instapaper (a forwarded email, by Instapaper's page) is never
  // saved there again as a link.
  const adds = library.items.filter((i) => i.readingList && !rows[i.key] && instapaperBookmarkId(i.url) === null);
  const updates = library.items.filter((i) => i.readingList && isLinked(rows[i.key]) && !sameCore(rows[i.key], entryOf(i, ""), service.progress));
  const gone = Object.keys(rows).filter((key) => isLinked(rows[key]) && !itemOf(library, key)?.readingList);
  const tooMany = gone.length > MAX_SAFE_REMOVALS && gone.length * 2 > Object.values(rows).filter(isLinked).length;
  if (tooMany) gone.length = 0;
  if (adds.length + updates.length + gone.length > 0) {
    keeper.note((notes) => {
      for (const i of adds) notes.rows[i.key] = { ...entryOf(i, ""), linked: false };
      for (const i of updates) notes.rows[i.key] = { ...notes.rows[i.key], want: entryOf(i, notes.rows[i.key].remoteId) };
      for (const key of gone) notes.rows[key] = { ...notes.rows[key], want: null };
    });
    await keeper.flush();
  }
  // Taken out of Saved, or put back, in the meantime: the next sync sees to it.
  const saved = (key: string) => !!itemOf(keeper.current(), key)?.readingList;
  for (const item of [...adds, ...updates]) {
    const { [item.key]: row } = keeper.notes.rows;
    const settled = (entry: RemoteEntry | null) =>
      keeper.note((notes) => {
        if (entry) notes.rows[item.key] = { ...entry, linked: true, want: undefined };
        else delete notes.rows[item.key];
      });
    if (!saved(item.key)) {
      settled(isAdding(row) ? null : row);
      continue;
    }
    if (isAdding(row)) {
      const recent = now - item.readingList!.addedAt <= CONTENT_DAYS * DAY_MS;
      // The turn is kept while the page loads, and one that never answers doesn't use it up.
      await keeper.tick();
      const text = service.content && recent ? await within(TEXT_MS, textOf(item).catch(() => null)) : null;
      await keeper.tick();
      const added = await refusals.around(() => service.add(item.url, item.title, item.tags, item.readingList!.state === "archived", folderOf(item), text));
      if (!added) continue;
      // Saved without a title (its address stands in): the service's title is better.
      const titled = item.title === item.url && added.title.trim() !== "" && added.title !== item.url;
      // It has this article already, from another link here (a short link and where it goes): the two join, as at a first meeting.
      const own = entryOf(item, added.remoteId);
      const other = Object.entries(keeper.notes.rows).find(([key, r]) => key !== item.key && r.remoteId === added.remoteId)?.[1];
      const joint = other && { ...merge(undefined, own, { ...other, want: undefined }, service.progress), title: other.title };
      const target = joint ?? { ...own, ...(titled ? { title: added.title } : {}) };
      const sent = sameCore(added, target, service.progress) ? added : await refusals.around(() => service.update(added, target));
      if (!sent) continue;
      settled(sent);
      if (joint) {
        await keeper.take((lib) => {
          const here = itemOf(lib, item.key);
          return here?.readingList ? put(lib, here.key, here, merge(own, entryOf(here, added.remoteId), joint, service.progress), joint, now) : lib;
        });
      } else if (titled) {
        await keeper.take((lib) =>
          changeItem(lib, item.key, (i) =>
            i.title !== i.url ? i : { ...i, title: added.title, description: i.description.trim() ? i.description : added.description, imageUrl: i.imageUrl ?? added.imageUrl },
          ),
        );
      }
    } else {
      await keeper.tick();
      const sent = await refusals.around(() => service.update(row, entryOf(item, row.remoteId)));
      if (sent) settled(sent);
    }
  }
  for (const key of gone) {
    if (saved(key)) {
      keeper.note((notes) => void (notes.rows[key] = { ...notes.rows[key], want: undefined }));
      continue;
    }
    await keeper.tick();
    // Two links that the service keeps as one article (a short link and where it goes): the other one is still in Saved.
    const shared = Object.entries(keeper.notes.rows).some(([other, row]) => other !== key && isLinked(row) && row.remoteId === keeper.notes.rows[key].remoteId && saved(other));
    const removed = await refusals.around(async () => {
      if (!shared) await service.remove(keeper.notes.rows[key].remoteId);
      return true;
    });
    if (removed) keeper.note((notes) => void delete notes.rows[key]);
  }
  return tooMany ? "refused" : null;
}

/**
 * What was known of an article there, now that the service shows it as [remote]: of what was being
 * sent, the part that got there counts as sent.
 */
function settle(row: RemoteEntry, remote: RemoteEntry, progress: boolean): RemoteEntry {
  const adding = isAdding(row);
  const want = adding ? row : row.want;
  const { want: _, ...known } = row;
  if (!want) return known;
  // Just added it has only what its address brought.
  const base = adding ? { ...remote, archived: false, liked: false, tags: [], progress: 0, linked: true } : known;
  const has = (list: string[], tag: string) => list.some((t) => t.toLowerCase() === tag.toLowerCase());
  return {
    ...base,
    // Saved without a title (its address stood in): the service's comes in.
    title: remote.title === want.title || (adding && want.title === want.url) ? want.title : base.title,
    archived: remote.archived === want.archived ? want.archived : base.archived,
    liked: remote.liked === want.liked ? want.liked : base.liked,
    folder: sameName(remote.folder, want.folder) ? want.folder : base.folder,
    progress: !progress || Math.abs(remote.progress - want.progress) < PROGRESS_STEP ? want.progress : base.progress,
    tags: [...base.tags.filter((t) => has(want.tags, t) || has(remote.tags, t)), ...want.tags.filter((t) => !has(base.tags, t) && has(remote.tags, t))],
  };
}

/**
 * The links of the articles that are still the same bookmark at the service. An article removed there
 * and saved again is a new one without the old highlights: with the old links they would look deleted
 * there, and be deleted here. Without them they are sent again.
 */
export function linksInStep(links: HighlightLinks, before: Record<string, { remoteId: string }>, after: Record<string, { remoteId: string }>): HighlightLinks {
  return Object.fromEntries(Object.entries(links).filter(([key]) => after[key] !== undefined && before[key]?.remoteId === after[key].remoteId));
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
  keeper: Keeper = new OwnNotes(state, update),
): Promise<ServiceSyncResult> {
  let count = 0;
  try {
    const changes = await service.changes(null);
    await keeper.take((lib, notes) => {
      const { rows } = notes;
      count = 0;
      notes.cursor = changes.cursor;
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
    return { state: keeper.notes, problem: null, imported: count };
  } catch (e) {
    return { state: keeper.notes, problem: problemOf(e) };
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
  const byRemoteId = new Map(Object.entries(rows).flatMap(([key, e]) => (isAdding(e) ? [] : [[e.remoteId, key] as const])));
  const loose = looseIndex(lib, rows);
  for (const remote of changes.entries) {
    let key = byRemoteId.get(remote.remoteId) ?? keyFor(result, rows, loose, remote.url);
    if (!key) continue;
    if (key.startsWith(TWIN)) {
      // A second copy there: it waits, until it changes while the first is gone.
      const main = keyOfLink(remote.url);
      if (!main) continue;
      const twin = rows[key];
      const item = itemOf(result, main);
      if (isLinked(rows[main]) || sameCore(twin, remote, progress)) {
        // What changed on it there counts for the article all the same.
        if (item?.readingList && isLinked(rows[main])) result = put(result, main, item, merge(twin, entryOf(item, remote.remoteId), remote, progress), remote, now);
        rows[key] = { ...remote, linked: false };
        continue;
      }
      delete rows[key];
      rows[main] = twin;
      key = main;
    }
    const base = rows[key] && settle(rows[key], remote, progress);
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
        result = put(result, key, item, joined(item, remote), remote, now);
        link = true;
      }
    } else if (adopt) {
      result = put(result, key, item, joined(item, remote), remote, now);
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
    // Removed there by a sync of ours that was cut off, and saved again here since: it is sent again.
    if (base.want === null) continue;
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
    // A bookmark keeps its like and tags, as on Android.
    result = putItem(result, item.bookmark ? { ...item, readingList: null, folder: null } : { ...item, readingList: null, folder: null, liked: false, tags: [] });
  }
  // What was being sent and doesn't show there never arrived: it is looked at afresh.
  for (const [key, row] of Object.entries(rows)) {
    if (isAdding(row)) delete rows[key];
    else if (row.want !== undefined) {
      const { want: _, ...known } = row;
      rows[key] = known;
    }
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
  // Being added there when that was cut off, and taken out of Saved since.
  for (const [key, row] of Object.entries(rows)) {
    const loose = isAdding(row) ? looseKeyOfLink(row.url) : null;
    if (loose && !index.has(loose)) index.set(loose, key);
  }
  // Made here, once: per article taken in, finding these again froze the page with thousands of them.
  for (const [written, item] of respelledItems(lib.items)) index.set(WRITTEN + written, item.key);
  return index;
}

/** Before the key a link has as browsers write it, in [looseIndex]: an item whose link was stored with its accents as typed. */
const WRITTEN = "written:";

/** The item a service's link belongs to: the same link, else a saved item from [loose] not yet linked, else a new one. */
export function keyFor(lib: Library, rows: Record<string, RemoteEntry>, loose: Map<string, string>, url: string): string | null {
  const exact = keyOfLink(url);
  if (!exact) return null;
  if (itemOf(lib, exact) || rows[exact]) return exact;
  const looseKey = looseKeyOfLink(url);
  const written = respelledKey(url, exact);
  const match = (looseKey ? loose.get(looseKey) : undefined) ?? loose.get(WRITTEN + exact) ?? (written && itemOf(lib, written) ? written : undefined);
  return match && !isLinked(rows[match]) ? match : exact;
}

const ROUNDED = 0.001;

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
    // What is known of the last sync can be rounded (sharedNotes.ts).
    progress: !progress ? local.progress : base ? pick(base.progress, Math.abs(local.progress - base.progress) < ROUNDED ? base.progress : local.progress, remote.progress) : Math.max(local.progress, remote.progress),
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

/** What comes in for [item], here but not in Saved: its own tags and like stay, next to the service's. */
const joined = (item: Item | undefined, remote: RemoteEntry): RemoteEntry =>
  item ? { ...remote, liked: item.liked || remote.liked, tags: mergeTags([], item.tags, remote.tags) } : remote;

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
