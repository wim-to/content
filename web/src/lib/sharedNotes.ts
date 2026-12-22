/**
 * What was last seen at Instapaper, kept in the Content account and shared by every device
 * (docs/sync.md): a row "ip:<item key>" per article there and one row "ip:" with the cursor. One
 * device at a time syncs with Instapaper (the turn). What it takes in from there goes to the account
 * first, an article and its record in the same save, and only then into its library: so no device
 * ever finds one without the other, and it doesn't matter which device goes on after one that
 * stopped halfway. The same rules as the Android app's services/SharedNotes.kt.
 */

import type { Turn } from "./account";
import { rebase } from "./libraryStore";
import type { Library } from "./library";
import { isLinked, notesOf, ServiceSyncError, STEP_MS, type HighlightLink, type Keeper, type RemoteEntry, type ServiceNotes, type ServiceSyncState } from "./serviceSync";
import { batches, clearSending, ITEM, itemData, MAX_KEY_LENGTH, markSending, readable, readChanges, sameRow, SENDING, takeIn, tooLarge, type ItemChange, type ItemRow, type ItemsTarget, type ItemSyncState, type RowData } from "./syncRows";
import { KEEP_READ_MS } from "./sync";

/** Before an item's key: what was last seen of it at Instapaper. Without a key: the cursor. */
export const NOTES = "ip:";

const HOUR_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 6;
/** Asked again after at most this long while another device has the turn: it may be done long before. */
export const MAX_WAIT_MS = 20_000;
/** How long a turn lasts at the account (TURN_MS in worker/src/account.ts). */
const TURN_MS = 90_000;

export interface NotesTarget extends ItemsTarget {
  turn(release?: boolean): Promise<Turn>;
}

type Core = Pick<RemoteEntry, "title" | "archived" | "liked" | "tags" | "progress">;
const coreOf = (e: Core) => ({ title: e.title, archived: e.archived, liked: e.liked, tags: e.tags, progress: Math.round(e.progress * 1000) });

/** An article's record. */
export function recordOf(e: RemoteEntry, links: Record<string, HighlightLink> | undefined): RowData {
  return {
    id: e.remoteId,
    url: e.url,
    addedAt: e.addedAt,
    ...coreOf(e),
    ...(e.linked === false ? { linked: false } : {}),
    ...(e.want === undefined ? {} : { want: e.want && coreOf(e.want) }),
    ...(links && Object.keys(links).length > 0 ? { highlights: links } : {}),
  };
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const object = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function coreIn(data: Record<string, unknown>): Core {
  return {
    title: text(data.title),
    archived: data.archived === true,
    liked: data.liked === true,
    tags: Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === "string") : [],
    progress: number(data.progress) / 1000,
  };
}

/** The article and highlight links in a record. */
export function entryIn(data: RowData): { entry: RemoteEntry; links: Record<string, HighlightLink> } {
  const entry: RemoteEntry = { remoteId: text(data.id), url: text(data.url), description: "", imageUrl: null, addedAt: number(data.addedAt), folder: null, ...coreIn(data) };
  if (data.linked === false) entry.linked = false;
  const want = object(data.want);
  if (want) entry.want = { ...entry, ...coreIn(want), want: undefined };
  else if (data.want === null) entry.want = null;
  const links: Record<string, HighlightLink> = {};
  for (const [id, value] of Object.entries(object(data.highlights) ?? {})) {
    const link = object(value);
    if (link) links[id] = { remoteId: typeof link.remoteId === "string" ? link.remoteId : null, note: text(link.note), refusedAt: typeof link.refusedAt === "number" ? link.refusedAt : null };
  }
  return { entry, links };
}

/** The notes in the account's rows, or null when there are none for this Instapaper user. */
export function notesIn(rows: Record<string, ItemRow>, user: string): ServiceNotes | null {
  const meta = rows[NOTES]?.data;
  if (!meta || meta.user !== user) return null;
  const notes: ServiceNotes = { cursor: typeof meta.cursor === "string" ? meta.cursor : null, rows: {}, links: {} };
  for (const row of Object.values(rows)) {
    if (!row.key.startsWith(NOTES) || row.key === NOTES || !row.data) continue;
    const key = row.key.slice(NOTES.length);
    const { entry, links } = entryIn(row.data);
    notes.rows[key] = entry;
    if (Object.keys(links).length > 0) notes.links[key] = links;
  }
  return notes;
}

/** The rows that bring the account's records to [notes]; the cursor goes last, and by itself only once an hour. */
export function recordChanges(notes: ServiceNotes, rows: Record<string, ItemRow>, user: string, now: number): ItemChange[] {
  const out: ItemChange[] = [];
  const add = (key: string, data: RowData | null) => {
    const known = rows[key];
    if (!sameRecord(known?.data ?? null, data)) out.push({ key, baseVersion: known?.version ?? 0, data });
  };
  for (const [key, entry] of Object.entries(notes.rows)) {
    const change = (links?: Record<string, HighlightLink>) => ({ key: NOTES + key, baseVersion: 0, data: recordOf(entry, links) });
    // Without its highlights' links they are matched by their passage again.
    const fits = [change(notes.links[key]), change()].find((c) => !tooLarge(c));
    if (fits) add(fits.key, fits.data);
  }
  for (const [key, row] of Object.entries(rows)) if (key.startsWith(NOTES) && key !== NOTES && row.data && !notes.rows[key.slice(NOTES.length)]) add(key, null);
  const meta = rows[NOTES]?.data;
  if (out.length > 0 || !meta || meta.user !== user || now - number(meta.at) > HOUR_MS) add(NOTES, { user, cursor: notes.cursor, at: now });
  return out;
}

/** The same record, whatever order its fields came back in. */
function sameRecord(a: RowData | null, b: RowData | null): boolean {
  if (!a || !b) return a === b;
  if ("user" in b) return a.user === b.user && a.cursor === b.cursor && a.at === b.at;
  const normal = (data: RowData) => {
    const { entry, links } = entryIn(data);
    return JSON.stringify([recordOf(entry, undefined), Object.keys(links).sort().map((id) => [id, links[id]])]);
  };
  return normal(a) === normal(b);
}

export interface SharedNotesOptions {
  target: NotesTarget;
  /** Whose Instapaper it is. */
  user: string;
  /** What this browser knew by itself, for an account without notes yet (from before they were shared). */
  own: ServiceSyncState;
  update: (change: (lib: Library) => Library) => Library;
  /** The library's own rules after a change (folders to tags, duplicates), applied before it is saved. */
  tidy: (lib: Library) => Library;
  /** Runs with what was last synced of the account's items, while no other sync of them runs. */
  items: <T>(run: (state: ItemSyncState) => Promise<T>) => Promise<T>;
  /** Stores what was last synced, together with the library as it is now. */
  keep: (state: ItemSyncState) => Promise<void>;
  clock?: () => number;
}

export class SharedNotes implements Keeper {
  notes: ServiceNotes;
  private dirty = false;
  private lost = false;
  /** A save got no answer: whether it arrived shows when the account is read again (open). */
  private unsure = false;
  private asked = 0;
  /** The newest record this browser read or saved; another one since is another device's. */
  private seen: number | null = null;
  /** Items the account doesn't take (too large, or changed by a newer version): in this browser only. */
  private readonly left = new Set<string>();
  private readonly o: SharedNotesOptions;
  private readonly clock: () => number;

  constructor(options: SharedNotesOptions) {
    this.o = options;
    this.clock = options.clock ?? Date.now;
    this.notes = notesOf(options.own);
  }

  /** Takes the turn and reads the notes as they are now. How long to wait when another device has it, else null. */
  async open(): Promise<number | null> {
    this.asked = this.clock();
    const turn = await this.o.target.turn();
    if (!turn.granted) return Math.min(MAX_WAIT_MS, Math.max(1_000, turn.wait));
    await this.o.items(async (state) => {
      if (turn.items !== state.version || Object.keys(state.rows).some((key) => key.startsWith(SENDING))) state.version = await readChanges(this.o.target, state, this.clock(), this.o.update, this.o.keep);
      const own = notesOf(this.o.own);
      this.notes = notesIn(state.rows, this.o.user) ?? own;
      // A link too long for the account has no record there: only this browser knows it is at Instapaper.
      for (const [key, row] of Object.entries(own.rows)) if (NOTES.length + key.length > MAX_KEY_LENGTH) this.notes.rows[key] ??= row;
      this.seen = newestRecord(state.rows);
    });
    return null;
  }

  current = () => this.o.update((lib) => lib);

  take(change: (lib: Library, notes: ServiceNotes) => Library): Promise<Library> {
    return this.o.items(async (state) => {
      this.checkMine(state);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        let before = this.current();
        const notes = notesOf(this.notes);
        const after = this.o.tidy(change(before, notes));
        // The library as the account has it after each save: what is only here meanwhile goes on top of that.
        const land = (next: Library) => {
          const was = before;
          before = next;
          if (next !== was) this.o.update((lib) => rebase(was, lib, next));
        };
        const all = this.changes(after, notes, state.rows);
        const items = new Map(after.items.map((i) => [i.key, i]));
        let ok = true;
        for (const batch of grouped(all)) {
          const conflicts = await this.save(batch, state, before);
          if (conflicts) {
            const rows = conflicts.filter((row) => row.key.startsWith(ITEM));
            for (const row of rows) if (!readable(row)) this.left.add(row.key.slice(ITEM.length));
            if (rows.length > 0) this.o.update((lib) => takeIn(lib, state.rows, rows, this.clock() - KEEP_READ_MS, true));
            await this.o.keep(state);
            ok = false;
            break;
          }
          if (batch !== undefined && batch.length < all.length) {
            const saved = new Map(batch.filter((c) => c.key.startsWith(ITEM)).map((c) => [c.key.slice(ITEM.length), items.get(c.key.slice(ITEM.length))]));
            const rest = before.items.filter((i) => !saved.has(i.key));
            land({ ...before, items: [...rest, ...[...saved.values()].filter((i) => i !== undefined)] });
            await this.o.keep(state);
          }
        }
        if (!ok) continue;
        land(after);
        this.notes = notes;
        await this.o.keep(state);
        return after;
      }
      throw new ServiceSyncError("server");
    });
  }

  note(change: (notes: ServiceNotes) => void) {
    change(this.notes);
    this.dirty = true;
  }

  async flush() {
    if (!this.dirty || this.lost || this.unsure) return;
    await this.o.items(async (state) => {
      this.checkMine(state);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        let again = false;
        this.setApart(this.notes);
        for (const batch of batches(recordChanges(this.notes, state.rows, this.o.user, this.clock()))) again = (await this.save(batch, state)) !== null || again;
        await this.o.keep(state);
        if (!again) break;
      }
    });
    this.dirty = false;
  }

  async tick() {
    if (this.lost) throw new ServiceSyncError("stopped");
    const since = this.clock() - this.asked;
    if (since < STEP_MS) return;
    // Paused for longer than the turn lasts (the computer slept): another device may have gone on, also
    // when it is done by now, so what this one still wanted to do may be out of date.
    if (since >= TURN_MS) this.stop();
    this.asked = this.clock();
    if (!(await this.o.target.turn()).granted) this.stop();
    await this.flush();
  }

  /** Gives the turn back; what it still had to store goes first. */
  async close() {
    await this.flush().catch(() => undefined);
    if (!this.lost) await this.o.target.turn(true).catch(() => undefined);
  }

  /**
   * This browser was frozen, another device had the turn, and the account's own sync already read what
   * that one wrote: no save would conflict any more, and the old notes would go over the newer ones.
   */
  private checkMine(state: ItemSyncState) {
    if (this.seen !== null && newestRecord(state.rows) !== this.seen) this.stop();
  }

  /** Another device goes on: what this one still knows is older than what that one writes. */
  private stop(): never {
    this.lost = true;
    throw new ServiceSyncError("stopped");
  }

  /** The items of [after] the account doesn't have like that yet, each followed by its record; then the cursor. */
  private changes(after: Library, notes: ServiceNotes, rows: Record<string, ItemRow>): ItemChange[] {
    const items = new Map<string, ItemChange>();
    const have = new Set(after.items.map((i) => i.key));
    for (const item of after.items) {
      const key = ITEM + item.key;
      const data = itemData(item);
      const known = rows[key];
      const change = { key, baseVersion: known?.version ?? 0, data };
      if (tooLarge(change)) this.left.add(item.key);
      if (!this.left.has(item.key) && !sameRow(key, data, known?.data ?? null)) items.set(item.key, change);
    }
    for (const row of Object.values(rows)) {
      const key = row.key.startsWith(ITEM) ? row.key.slice(ITEM.length) : null;
      if (key !== null && row.data && !have.has(key) && !this.left.has(key)) items.set(key, { key: row.key, baseVersion: row.version, data: null });
    }
    this.setApart(notes);
    const records = recordChanges(notes, rows, this.o.user, this.clock());
    const out: ItemChange[] = [];
    for (const record of records) {
      const item = items.get(record.key.slice(NOTES.length));
      if (item && record.key !== NOTES) {
        out.push(item);
        items.delete(record.key.slice(NOTES.length));
      }
      if (record.key === NOTES) out.push(...items.values());
      out.push(record);
    }
    return records.length > 0 ? out : [...items.values()];
  }

  /** The other devices don't have an item that is only here: for them it isn't in step, so none of them removes it there. */
  private setApart(notes: ServiceNotes) {
    for (const key of this.left) if (isLinked(notes.rows[key])) notes.rows[key] = { ...notes.rows[key], linked: false };
  }

  /**
   * Saves the rows all together; null when they were, else the rows in the way. [here] is this browser's
   * library, which gets what is new in them only once they are saved.
   */
  private async save(batch: ItemChange[], state: ItemSyncState, here?: Library): Promise<ItemRow[] | null> {
    const quiet = batch.every((c) => c.key.startsWith(NOTES));
    if (here && !quiet) {
      const items = new Map(here.items.map((i) => [ITEM + i.key, i]));
      markSending(state.rows, batch, ({ key }) => (items.has(key) ? itemData(items.get(key)!) : null));
      await this.o.keep(state);
    }
    this.unsure = true;
    const written = await this.o.target.writeItems(batch, { together: true, quiet });
    this.unsure = false;
    clearSending(state.rows, batch.map((c) => c.key));
    if (written.conflicts.length > 0) {
      for (const row of written.conflicts) {
        if (!row.key.startsWith(NOTES)) continue;
        // Removed before this browser looked: saving it again must name that version. One it knew was
        // removed since: Instapaper was disconnected elsewhere, and nothing of that connection comes back.
        if (row.data === null && !state.rows[row.key]?.data) state.rows[row.key] = row;
        else this.stop();
      }
      this.seen = newestRecord(state.rows);
      return written.conflicts;
    }
    for (const change of batch) {
      const version = written.saved[change.key];
      if (version === undefined) continue;
      if (change.data === null) delete state.rows[change.key];
      else state.rows[change.key] = { key: change.key, version, data: change.data };
    }
    this.seen = newestRecord(state.rows);
    // Nothing came in between: no need to read this browser's own rows back.
    if (written.version === state.version + 1) state.version = written.version;
    // The server found an item too large after all: its record, saved already, is put right by the next flush.
    for (const key of written.refused ?? []) {
      if (!key.startsWith(ITEM)) continue;
      this.left.add(key.slice(ITEM.length));
      this.dirty = true;
    }
    return null;
  }
}

/** The version of the newest of Instapaper's records in [rows]; 0 without any. */
function newestRecord(rows: Record<string, ItemRow>): number {
  let newest = 0;
  for (const key in rows) if (key.startsWith(NOTES) && rows[key].version > newest) newest = rows[key].version;
  return newest;
}

/** The changes in saves the account accepts, an item and its record never in two of them. */
const grouped = (changes: ItemChange[]) => batches(changes, (item, record) => item.key.startsWith(ITEM) && record.key === NOTES + item.key.slice(ITEM.length));
