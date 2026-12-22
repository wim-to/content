/**
 * Two or three devices, one Content account and one Instapaper account, all in memory, driven by a
 * list of steps (fuzz.test.ts makes them from a seed). Device runs the same functions in the same
 * order as src/lib/app.ts (syncAccountOnce, syncInstapaper, copyHighlights), so what is tested is
 * the merging itself: who changed what, faults in the middle of a sync, and devices that sync
 * through each other.
 *
 * What must be true is worked out per epoch, the time between two moments everything was in sync:
 * an item nobody touched stays exactly as it was; one that only one side touched ends exactly as
 * that side left it; and of one that several sides touched, nothing is lost that nobody removed.
 */

import { SyncError } from "../src/lib/account";
import { copyHighlights } from "../src/lib/highlightCopy";
import { InstapaperError, type Bookmark, type ChangesPage, type InstapaperHighlight, type Tag } from "../src/lib/instapaper";
import { INSTAPAPER_ID, InstapaperSync } from "../src/lib/instapaperSync";
import { addHighlight, changeItem, itemOf, joinDuplicateItems, keyOfLink, removeHighlight, setHighlightNote, setLiked, type Item } from "../src/lib/items";
import * as L from "../src/lib/library";
import { applyChoice, choiceOf } from "../src/lib/saveChoice";
import * as Saved from "../src/lib/saved";
import { emptyServiceSyncState, importService, OwnNotes, syncService, type ServiceSyncState } from "../src/lib/serviceSync";
import { entryIn, SharedNotes, type NotesTarget } from "../src/lib/sharedNotes";
import * as S from "../src/lib/sync";
import { emptyItemSyncState, itemData, localRows, syncItems, type ItemChange, type ItemRow, type ItemsPage, type ItemsWritten, type ItemSyncState } from "../src/lib/syncRows";
import { addTopic, followTopics, removeTopic, renameTopic, topicNamed, topicsForTags } from "../src/lib/topics";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

export interface Cut {
  /** The call of the sync at which it goes wrong. */
  at: number;
  /** offline: the app goes on without this sync; closed: the app is gone and starts from its storage. */
  kind: "offline" | "closed";
  /** The server did what was asked; only the answer is lost. */
  done: boolean;
}

export type Step =
  | { t: "user"; d: number; op: UserOp; k: number; x: number; dt: number }
  | { t: "insta"; op: InstaOp; k: number; x: number; dt: number }
  | { t: "sync"; d: number; look: boolean; cut?: Cut; during?: { at: number; step: Step }[]; brief?: boolean; accountOnly?: boolean; instapaperOnly?: boolean; dt: number }
  /** Signed out and in again on the same account: what was synced is forgotten. */
  | { t: "reset"; d: number; dt: number }
  /** Instapaper's copy forgotten on a device, as when it is connected afresh through the account. */
  | { t: "forgetService"; d: number; dt: number }
  /** Every device on screen while the steps happen. */
  | { t: "live"; steps: Exclude<Step, { t: "live" | "settle" | "sync" }>[]; x: number; dt: number }
  | { t: "settle"; dt: number };

export const USER_OPS = ["save", "save", "save", "remove", "archive", "unarchive", "like", "unlike", "tag", "tag", "untag", "note", "clearNote", "highlight", "highlight", "editHighlight", "removeHighlight", "progress", "addFeed", "removeFeed", "moveFeed", "renameFeed", "read", "unread", "refresh", "addTopic", "renameTopic", "removeTopic", "removeAndSave", "undoRemove"] as const;
export type UserOp = (typeof USER_OPS)[number];
export const INSTA_OPS = ["save", "delete", "archive", "unarchive", "like", "unlike", "tag", "untag", "progress", "highlight", "removeHighlight", "deleteAndSave", "saveTwin"] as const;
export type InstaOp = (typeof INSTA_OPS)[number];

const TAGS = ["Work", "Home", "News", "Later"];
const link = (k: number) => `https://site.example/story-${k}`;
const feedUrl = (k: number) => `https://feed-${k}.example/rss`;

class Closed extends Error {}

// The two servers

class FakeAccount {
  document: { version: number; text: string | null } = { version: 0, text: null };
  itemsVersion = 0;
  /** Told after every save, as the live connection does. */
  onSave: () => void = () => undefined;
  rows = new Map<string, ItemRow>();
  writes: string[] = [];
  /** Who syncs with Instapaper now, and until when. */
  turn: { device: number; until: number } | null = null;
}

interface Mark {
  id: number;
  url: string;
  title: string;
  liked: boolean;
  archived: boolean;
  time: number;
  tags: string[];
  progress: { percentage: number; timestamp: number } | null;
  changed: number;
  highlights: InstapaperHighlight[];
}

/** Instapaper as docs/instapaper.md describes it: one bookmark per exact address, a new id when saved again after a delete. */
export class FakeInstapaper {
  marks = new Map<number, Mark>();
  deleted = new Map<number, number>();
  tagIds = new Map<string, Tag>();
  nextId = 1;
  writes: string[] = [];
  /** Highlights a month through the API. */
  limit = Infinity;
  used = 0;
  month = 0;

  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  private sec = () => Math.floor(this.now() / 1000);

  tag(name: string): Tag {
    const key = name.toLowerCase();
    if (!this.tagIds.has(key)) this.tagIds.set(key, { id: this.tagIds.size + 1, name, slug: key, count: 0 });
    return this.tagIds.get(key)!;
  }

  byUrl = (url: string) => [...this.marks.values()].find((m) => m.url === url);

  bookmark = (m: Mark): Bookmark => ({ id: m.id, url: m.url, title: m.title, description: "", image: null, liked: m.liked, archived: m.archived, time: m.time, folder_id: null, tags: m.tags.map((t) => this.tag(t)), progress: m.progress });

  save(url: string, title?: string, archived = false): Mark {
    let m = this.byUrl(url);
    if (!m) {
      m = { id: this.nextId++, url, title: title ?? `Title of ${url}`, liked: false, archived, time: this.sec(), tags: [], progress: null, changed: 0, highlights: [] };
      this.marks.set(m.id, m);
    } else {
      m.archived = archived;
      if (title) m.title = title;
    }
    return this.touch(m);
  }

  touch(m: Mark): Mark {
    m.changed = this.sec();
    return m;
  }

  delete(id: number) {
    if (this.marks.delete(id)) this.deleted.set(id, this.sec());
  }

  changes(since: number, offset: number, limit: number): ChangesPage {
    const all = [
      ...[...this.marks.values()].filter((m) => m.changed >= since).map((m) => ({ mark: this.bookmark(m), gone: null as number | null })),
      ...[...this.deleted].filter(([, at]) => at >= since).map(([id]) => ({ mark: null, gone: id })),
    ].slice(offset, offset + limit);
    return { bookmarks: all.flatMap((x) => (x.mark ? [x.mark] : [])), deleted_ids: all.flatMap((x) => (x.gone !== null ? [x.gone] : [])) };
  }

  highlight(m: Mark, text: string, note: string, position: number): InstapaperHighlight {
    const made = { id: this.nextId++, text, note, position, time: this.sec() };
    m.highlights.push(made);
    return made;
  }

  allowed(): boolean {
    const month = Math.floor(this.now() / (30 * DAY));
    if (month !== this.month) [this.month, this.used] = [month, 0];
    return this.used++ < this.limit;
  }
}

// A device, as app.ts

interface Disk {
  lib: L.Library;
  base: S.SyncBase | null;
  items: ItemSyncState;
  service: ServiceSyncState;
}

const emptyDisk = (): Disk => ({ lib: L.emptyLibrary(), base: null, items: emptyItemSyncState(), service: emptyServiceSyncState });

/** updateLibrary's rules after every change. */
function tidy(lib: L.Library, tagsToo = true): L.Library {
  const joined = joinDuplicateItems(Saved.foldersToTags(lib));
  return L.feedFoldersToTags(tagsToo ? topicsForTags(joined) : joined);
}

class Device {
  disk = emptyDisk();
  lib = L.emptyLibrary();
  editedAt: Record<string, number> = {};
  removed: Item | null = null;
  busy = new Set<string>();
  private life = 0;

  readonly id: number;
  readonly world: World;

  constructor(id: number, world: World) {
    this.id = id;
    this.world = world;
  }

  get android(): boolean {
    return this.world.options.android?.includes(this.id) ?? false;
  }

  /** Set while the app is on screen (live): a change is synced a moment later. */
  soon: ((from: "user" | "service" | "account" | "turn") => void) | null = null;

  update(change: (lib: L.Library) => L.Library, from: "user" | "service" | "account", tagsToo = true) {
    const before = this.lib;
    const library = tidy(change(before), tagsToo);
    if (library === before) return;
    const old = new Map(before.items.map((i) => [i.key, i]));
    if (from === "user") for (const i of library.items) if (old.get(i.key) !== i) this.editedAt[i.key] = this.world.now;
    this.lib = library;
    this.disk.lib = library;
    const document = (lib: L.Library) => S.encode(S.documentOf(lib));
    // As scheduleSync; the Android app compares the articles by what they hold.
    const items = this.android ? JSON.stringify(before.items) !== JSON.stringify(library.items) : before.items !== library.items;
    if (this.soon && (from !== "account" || this.android) && (items || document(before) !== document(library) || before.articles.some((a, i) => a.read !== library.articles[i]?.read))) this.soon(from);
  }

  /** The app is gone: it starts again from what it stored. */
  restart() {
    this.life++;
    this.lib = this.disk.lib;
    this.editedAt = {};
    this.removed = null;
  }

  async sync(step: Extract<Step, { t: "sync" }>): Promise<void> {
    const lock = step.instapaperOnly && this.android ? "instapaper" : "account";
    if (this.busy.has(lock)) return;
    this.busy.add(lock);
    const w = this.world;
    const life = this.life;
    let calls = 0;
    const alive = () => {
      if (this.life !== life) throw new Closed();
    };
    /** Every call and every write to storage goes through here: other things happen first, and it may go wrong. */
    const point = async <T>(run: () => T, offline: () => Error, storage = false): Promise<T> => {
      alive();
      if (!storage) await w.latency();
      const n = calls++;
      for (const { at, step: other } of step.during ?? []) if (at === n) await w.run(other, true);
      alive();
      const cut = step.cut?.at === n ? step.cut : undefined;
      if (!cut) {
        const answer = run();
        if (!storage) await w.latency();
        return answer;
      }
      if (cut.kind === "offline" && storage) return run();
      if (cut.done) run();
      if (cut.kind === "offline") throw offline();
      this.restart();
      throw new Closed();
    };
    const store = (write: (disk: Disk) => void) => point(() => write(this.disk), () => new Error(), true);
    try {
      let failed = false;
      if (!step.instapaperOnly) await this.syncAccount(point, store).catch((e: unknown) => {
        if (!(e instanceof SyncError)) throw e;
        failed = true;
        w.problems.push(e.problem);
      });
      alive();
      if (step.accountOnly || failed) return;
      await this.syncInstapaper(point, store, alive, step.look);
    } catch (e) {
      if (!(e instanceof Closed) && this.life === life) throw e;
    } finally {
      this.busy.delete(lock);
    }
  }

  private async syncAccount(point: Point, store: Store) {
    const { account } = this.world;
    const offline = () => new SyncError("offline");
    const target: S.SyncTarget = {
      read: (known) => point(() => (known === account.document.version ? { kind: "unchanged", version: known } : { kind: "document", ...account.document }), offline),
      write: (base, text) =>
        point(() => {
          if (base !== account.document.version) return { kind: "conflict", ...account.document };
          account.writes.push("document");
          account.document = { version: base + 1, text };
          account.onSave();
          return { kind: "saved", version: base + 1 };
        }, offline),
    };
    const topicChanges: [L.Folder[], L.Folder[]][] = [];
    const next = await S.syncRound(
      target,
      this.disk.base,
      (base, remote) => {
        const local = S.localDocument(this.lib);
        const merged = remote ? S.merge(base, local, remote) : local;
        if (base) topicChanges.push([base.folders, merged.folders]);
        this.update((lib) => S.apply(base ? followTopics(lib, base.folders, merged.folders) : lib, merged), "account", false);
        return merged;
      },
      (base) => store((d) => (d.base = base)),
    );
    await store((d) => (d.base = next));
    const update = (change: (lib: L.Library) => L.Library) => {
      this.update(change, "account", false);
      return this.lib;
    };
    const keep = this.keepItems(store);
    await this.alone(async () => keep(await syncItems(this.items(point), this.disk.items, this.world.now, update, keep)));
    this.update((lib) => topicChanges.reduce((l, [before, after]) => followTopics(l, before, after), lib), "account");
  }

  /** Deleted rows aren't kept in storage (writeItemSyncState). */
  private keepItems = (store: Store) => (state: ItemSyncState) => store((d) => (d.items = { version: state.version, rows: Object.fromEntries(Object.entries(state.rows).filter(([, r]) => r.data)) }));

  /** The account's items, as worker/src/account.ts. */
  private items(point: Point): NotesTarget {
    const { account } = this.world;
    const offline = () => new SyncError("offline");
    return {
      readItems: (since: number): Promise<ItemsPage> =>
        point(() => {
          const rows = [...account.rows.values()].filter((r) => r.version > since).sort((a, b) => a.version - b.version);
          return { version: account.itemsVersion, rows: structuredClone(rows), more: false };
        }, offline),
      writeItems: (changes: ItemChange[], { together = false, quiet = false } = {}): Promise<ItemsWritten> =>
        point(() => {
          const version = account.itemsVersion + 1;
          const out: ItemsWritten = { version, saved: {}, conflicts: [] };
          for (const c of changes) {
            const there = account.rows.get(c.key);
            if ((there?.version ?? 0) !== c.baseVersion) out.conflicts.push(structuredClone(there ?? { key: c.key, version: 0, data: null }));
          }
          const refused = new Set(together && out.conflicts.length > 0 ? changes.map((c) => c.key) : out.conflicts.map((c) => c.key));
          for (const c of changes) {
            if (refused.has(c.key)) continue;
            account.rows.set(c.key, structuredClone({ key: c.key, version, data: c.data }));
            account.writes.push(c.key);
            out.saved[c.key] = version;
          }
          if (Object.keys(out.saved).length === 0) return { ...out, version: account.itemsVersion };
          account.itemsVersion = version;
          if (!quiet) account.onSave();
          return out;
        }, offline),
      turn: (release = false) =>
        point(() => {
          const now = this.world.now;
          const taken = account.turn && account.turn.device !== this.id && account.turn.until > now;
          if (!taken) account.turn = release ? null : { device: this.id, until: now + 90_000 };
          return { granted: !taken, wait: taken ? account.turn!.until - now : 0, items: account.itemsVersion };
        }, offline),
    };
  }

  private async syncInstapaper(point: Point, store: Store, alive: () => void, look: boolean) {
    const w = this.world;
    const service = new InstapaperSync(w.api(point), () => w.now);
    const update = (change: (lib: L.Library) => L.Library) => {
      alive();
      this.update(change, "service");
      return this.lib;
    };
    const old = w.options.old?.includes(this.id) ?? false;
    const notes = old ? new OwnNotes(this.disk.service, update, (own) => store((d) => (d.service = structuredClone(own)))) : new SharedNotes({
      target: this.items(point),
      user: "1",
      own: this.disk.service,
      update,
      tidy,
      items: (run) => this.alone(() => run({ version: this.disk.items.version, rows: { ...this.disk.items.rows } })),
      keep: this.keepItems(store),
      clock: () => w.now,
    });
    const wait = notes instanceof OwnNotes ? null : await notes.open().catch((e: unknown) => {
      if (!(e instanceof SyncError)) throw e;
      w.problems.push(e.problem);
      return -1;
    });
    alive();
    if (wait === -1) return;
    if (wait !== null) return this.soon?.("turn");
    if (!w.imported && Object.keys(notes.notes.rows).length === 0) {
      const imported = await importService(service, emptyServiceSyncState, true, update, w.now, notes);
      alive();
      if (imported.problem) return notes instanceof OwnNotes ? undefined : notes.close();
      w.imported = true;
    }
    const result = await syncService(service, emptyServiceSyncState, update, w.now, { ...this.editedAt }, new Set(), async () => null, false, notes);
    alive();
    const problem = result.problem ?? (await copyHighlights(service, INSTAPAPER_ID, notes, w.now, { has: () => look }));
    alive();
    if (problem) w.problems.push(problem);
    if (!(notes instanceof OwnNotes)) await notes.close();
    alive();
    await store((d) => (d.service = notes.notes));
  }

  private last: Promise<unknown> = Promise.resolve();

  /** One at a time: the account's items and what is known of them. */
  private alone<T>(run: () => Promise<T>): Promise<T> {
    const next = this.last.then(run);
    this.last = next.catch(() => undefined);
    return next;
  }
}

type Point = <T>(run: () => T, offline: () => Error, storage?: boolean) => Promise<T>;
type Store = (write: (disk: Disk) => void) => Promise<void>;

// What the user does

/** What an action did besides the change itself: what was taken away on purpose, so its loss is no bug. */
interface Change {
  lib: L.Library;
  /** Item key → what of it was removed: a tag ("tag:work"), a highlight ("h:<passage>"), "note", "liked", or all of it ("*"). */
  removed?: [key: string, what: string][];
  /** A tag renamed or removed on everything. */
  tagGone?: string;
}

function userChange(d: Device, op: UserOp, k: number, x: number, unique: number, now: number): ((lib: L.Library) => Change) | null {
  const key = keyOfLink(link(k))!;
  const item = itemOf(d.lib, key);
  const tag = TAGS[x % TAGS.length];
  const topic = topicNamed(d.lib, tag);
  const highlight = item?.highlights[x % Math.max(1, item.highlights.length)];
  const saved = item?.readingList ? item : undefined;
  const choose = (change: Partial<ReturnType<typeof choiceOf>>, removed: [string, string][] = []) => (lib: L.Library) => {
    const it = itemOf(lib, key);
    return { lib: it ? applyChoice(lib, key, { ...choiceOf(it), ...change }) : lib, removed };
  };
  const plain = (change: (lib: L.Library) => L.Library, removed: [string, string][] = []) => (lib: L.Library): Change => ({ lib: change(lib), removed });
  switch (op) {
    case "save":
      return saved ? null : plain((lib) => Saved.saveLink(lib, link(k), `Story ${k}`, now)[0]);
    case "remove":
      if (!saved) return null;
      d.removed = saved;
      return plain((lib) => Saved.removeSaved(lib, key), [[key, "*"]]);
    case "undoRemove": {
      const was = d.removed;
      if (!was || itemOf(d.lib, was.key)) return null;
      return plain((lib) => ({ ...lib, items: [...lib.items.filter((i) => i.key !== was.key), was] }));
    }
    case "removeAndSave":
      return saved ? plain((lib) => Saved.saveLink(Saved.removeSaved(lib, key), link(k), `Story ${k}`, now)[0], [[key, "*"]]) : null;
    case "archive":
    case "unarchive":
      return saved && (saved.readingList!.state === "archived") !== (op === "archive") ? plain((lib) => Saved.archiveItem(lib, key, op === "archive")) : null;
    case "like":
      return saved && !saved.liked ? plain((lib) => setLiked(lib, key, true)) : null;
    case "unlike":
      return saved?.liked ? plain((lib) => setLiked(lib, key, false), [[key, "liked"]]) : null;
    case "tag":
      return saved && !saved.tags.some((t) => t.toLowerCase() === tag.toLowerCase()) ? (lib) => choose({ tags: [...(itemOf(lib, key)?.tags ?? []), tag] })(lib) : null;
    case "untag": {
      const off = saved?.tags[x % Math.max(1, saved.tags.length)];
      return off ? (lib) => choose({ tags: (itemOf(lib, key)?.tags ?? []).filter((t) => t !== off) }, [[key, `tag:${off.toLowerCase()}`]])(lib) : null;
    }
    case "note":
      return saved ? choose({ note: `note ${unique}` }, [[key, "note"]]) : null;
    case "clearNote":
      return saved?.note ? choose({ note: "" }, [[key, "note"]]) : null;
    case "highlight": {
      // Sometimes the passage another device marks too.
      const quote = x % 4 === 0 ? `shared passage ${k}` : `passage ${unique}`;
      if (saved?.highlights.some((h) => h.quote === quote)) return null;
      return plain((lib) => addHighlight(lib, link(k), `Story ${k}`, { id: `h${unique}`, quote, prefix: "", suffix: "", occurrence: 0, note: x % 3 === 0 ? `hn ${unique}` : "", createdAt: now }, now));
    }
    case "editHighlight":
      return highlight && saved ? plain((lib) => setHighlightNote(lib, key, highlight.id, x % 2 ? `hn ${unique}` : ""), [[key, `hn:${highlight.quote}`]]) : null;
    case "removeHighlight":
      return highlight && saved ? plain((lib) => removeHighlight(lib, key, highlight.id), [[key, `h:${highlight.quote}`]]) : null;
    case "progress":
      return saved ? plain((lib) => changeItem(lib, key, (i) => ({ ...i, progress: ((x % 9) + 1) / 10 }))) : null;
    case "addFeed":
      return d.lib.feeds.some((f) => f.url === feedUrl(k)) ? null : plain((lib) => L.mergeFeed(L.addFeed(lib, { ...L.newFeed(feedUrl(k), `Feed ${k}`), folderId: topic?.id ?? null }), feedUrl(k), articlesOf(k, now), now));
    case "refresh":
      return d.lib.feeds.some((f) => f.url === feedUrl(k)) ? plain((lib) => L.mergeFeed(lib, feedUrl(k), articlesOf(k, now), now)) : null;
    case "removeFeed":
      return d.lib.feeds.some((f) => f.url === feedUrl(k)) ? plain((lib) => L.removeFeed(lib, feedUrl(k))) : null;
    case "moveFeed":
      return d.lib.feeds.some((f) => f.url === feedUrl(k)) ? plain((lib) => L.moveFeed(lib, feedUrl(k), topicNamed(lib, tag)?.id ?? null)) : null;
    case "renameFeed":
      return d.lib.feeds.some((f) => f.url === feedUrl(k)) ? plain((lib) => L.renameFeed(lib, feedUrl(k), `Mine ${unique}`)) : null;
    case "read":
    case "unread": {
      const a = d.lib.articles.filter((y) => y.read === (op === "unread"))[x % 7];
      return a ? plain((lib) => L.setRead(lib, new Set([L.articleKey(a)]), op === "read")) : null;
    }
    case "addTopic":
      return topic ? null : plain((lib) => addTopic(lib, `uuid-${unique}`, tag, "star"));
    case "renameTopic": {
      const to = x % 3 ? `${TAGS[(x >> 2) % TAGS.length]}` : `Topic ${unique}`;
      if (!topic || topicNamed(d.lib, to)) return null;
      return (lib) => ({ lib: renameTopic(lib, topicNamed(lib, tag)?.id ?? "", to, "star"), tagGone: tag.toLowerCase() });
    }
    case "removeTopic":
      return topic ? (lib) => ({ lib: removeTopic(lib, topicNamed(lib, tag)?.id ?? ""), tagGone: tag.toLowerCase() }) : null;
  }
}

const EPOCH = Date.UTC(2026, 0, 1);

/** A feed that always lists the same articles, and one more every few days. */
function articlesOf(k: number, now: number) {
  const count = 3 + Math.floor((now - EPOCH) / (5 * DAY));
  return {
    title: `Feed ${k}`,
    siteUrl: `https://feed-${k}.example`,
    items: Array.from({ length: Math.min(8, count) }, (_, i) => ({ id: `a${i}`, title: `Article ${i}`, link: `https://feed-${k}.example/${i}`, author: null, html: "", publishedAt: EPOCH + i * 5 * DAY, imageUrl: null })),
  } as unknown as Parameters<typeof L.mergeFeed>[2];
}

// The world: what happened, and what must be true

interface View {
  state: string;
  liked: boolean;
  tags: string[];
  note: string;
  highlights: string[];
  progress: number;
}

const viewOf = (i: Item | undefined): View | null =>
  i && Saved.isIn(i, { kind: "all" })
    ? { state: i.readingList!.state, liked: i.liked, tags: i.tags.map((t) => t.toLowerCase()).sort(), note: i.note, highlights: i.highlights.map((h) => `${h.quote}|${h.note}`).sort(), progress: Math.round(i.progress * 10) / 10 }
    : null;

export interface SimOptions {
  /** Devices with a version from before what was seen at Instapaper was shared: each keeps its own notes and takes no turn. */
  old?: number[];
  devices: number;
  /** Highlights Instapaper takes a month. */
  limit?: number;
  /** These devices are on screen (live) as the Android app: Instapaper syncs by itself (ServiceManager.kt), two seconds after a change here and five after one another device made. */
  android?: number[];
}

export class World {
  now = EPOCH + 60 * DAY;
  account = new FakeAccount();
  insta = new FakeInstapaper(() => this.now);
  imported = false;
  devices: Device[];
  failures: string[] = [];
  problems: string[] = [];
  log: string[] = [];
  steps = 0;
  private unique = 1;
  /** Since everything was last in sync. */
  private start = L.emptyLibrary();
  private shadows = new Map<number, L.Library>();
  private touched = new Map<string, Set<number>>();
  private touchedFeeds = new Map<string, Set<number>>();
  private touchedReads = new Map<string, Set<number>>();
  /** Article → read or unread, as a device last left it. */
  private lastRead = new Map<string, boolean>();
  private touchedTopics = new Set<number>();
  private removed = new Set<string>();
  private tagsGone = new Set<string>();
  private added: { key: string; what: string }[] = [];
  private loose = new Set<string>();
  private forgot = false;

  readonly options: SimOptions;

  constructor(options: SimOptions) {
    this.options = options;
    this.insta.limit = options.limit ?? Infinity;
    this.devices = Array.from({ length: options.devices }, (_, i) => new Device(i, this));
  }

  /** The calls InstapaperSync makes, each at a point where things can go wrong. */
  api(point: Point) {
    const { insta } = this;
    const offline = () => new InstapaperError("offline");
    const at = <T>(run: () => T) => point(run, offline);
    const mark = (id: number): Mark => {
      const m = insta.marks.get(id);
      if (!m) throw new InstapaperError("invalid");
      return m;
    };
    const write = (what: string) => void insta.writes.push(what);
    return {
      changesSince: (since: number, offset = 0, limit = 500) => at(() => insta.changes(since, offset, limit)),
      folders: () => at(() => []),
      tags: () => at(() => [...insta.tagIds.values()].map((t) => ({ ...t }))),
      save: (url: string, title?: string) => at(() => (write(`save ${url}`), insta.bookmark(insta.save(url, title)))),
      setTags: (id: number, add: string[], removeIds: number[]) =>
        at(() => {
          const m = mark(id);
          write(`tags ${id} +${add} -${removeIds}`);
          const off = new Set([...insta.tagIds.values()].filter((t) => removeIds.includes(t.id)).map((t) => t.name.toLowerCase()));
          m.tags = [...m.tags.filter((t) => !off.has(t.toLowerCase())), ...add.filter((t) => !m.tags.some((x) => x.toLowerCase() === t.toLowerCase()))];
          m.tags.forEach((t) => insta.tag(t));
          return insta.bookmark(insta.touch(m)).tags;
        }),
      move: (id: number, to: "archive" | "home" | number) => at(() => (write(`move ${id} ${to}`), (mark(id).archived = to === "archive"), insta.bookmark(insta.touch(mark(id))))),
      like: (id: number, liked: boolean) => at(() => (write(`like ${id} ${liked}`), (mark(id).liked = liked), insta.bookmark(insta.touch(mark(id))))),
      updateBookmark: (id: number, change: { title?: string; progress?: number; at: number }) =>
        at(() => {
          const m = mark(id);
          write(`update ${id} ${JSON.stringify(change)}`);
          if (change.title !== undefined) m.title = change.title;
          if (change.progress !== undefined) m.progress = { percentage: change.progress, timestamp: change.at };
          return insta.bookmark(insta.touch(m));
        }),
      remove: (id: number) => at(() => (write(`remove ${id}`), mark(id), insta.delete(id))),
      highlights: (id: number) => at(() => structuredClone(mark(id).highlights)),
      addHighlight: (id: number, text: string, note: string, position: number) =>
        at(() => {
          const m = mark(id);
          if (!insta.allowed()) throw new InstapaperError("notApproved");
          write(`highlight ${id} ${text}`);
          return structuredClone(insta.highlight(m, text, note, position));
        }),
      deleteHighlight: (id: number) =>
        at(() => {
          write(`unhighlight ${id}`);
          const m = [...insta.marks.values()].find((x) => x.highlights.some((h) => h.id === id));
          if (!m) throw new InstapaperError("invalid");
          m.highlights = m.highlights.filter((h) => h.id !== id);
        }),
    };
  }

  async run(step: Step, inside = false): Promise<void> {
    this.steps++;
    this.now += step.dt;
    if (step.t === "settle") return this.settle();
    if (step.t === "live") return inside ? undefined : this.live(step);
    if (step.t === "insta") return this.instaStep(step.op, step.k, step.x);
    const d = this.devices[step.d % this.devices.length];
    switch (step.t) {
      case "user":
        return this.userStep(d, step.op, step.k, step.x);
      case "sync":
        if (!inside || !d.busy) await this.visit(d, step);
        return;
      case "reset":
        if (d.busy) return;
        this.forgot = true;
        d.disk = { ...d.disk, base: null, items: emptyItemSyncState() };
        return;
      case "forgetService":
        if (d.busy || !this.imported) return;
        this.forgot = true;
        d.disk = { ...d.disk, service: emptyServiceSyncState };
        return;
    }
  }

  /** A device opened: it syncs, and once more a second later when Instapaper changed something here, unless it is closed before that. */
  private async visit(d: Device, step: Extract<Step, { t: "sync" }>) {
    let again = false;
    if (!d.soon) d.soon = (from) => (again ||= from !== "turn");
    else return d.sync(step);
    await d.sync(step);
    for (let i = 0; again && !step.brief && i < 5; i++) {
      again = false;
      this.now += 1_000;
      await d.sync({ t: "sync", d: d.id, look: false, dt: 0 });
    }
    d.soon = null;
  }

  // Every device on screen at the same time, on a clock of their own

  private waiting: { at: number; go: () => void }[] = [];
  private pace: (() => number) | null = null;
  /** How often the devices synced while on screen. */
  liveSyncs = 0;

  /** How long half a call takes. Nothing, unless the devices are on screen (live). */
  latency = (): Promise<void> => (this.pace ? this.sleep(this.pace()) : Promise.resolve());

  private sleep = (ms: number) => new Promise<void>((go) => void this.waiting.push({ at: this.now + ms, go }));

  private async pass(until: number) {
    for (;;) {
      // Everything that can go on without waiting does.
      await new Promise((go) => setImmediate(go));
      const next = this.waiting.reduce<{ at: number; go: () => void } | null>((a, b) => (a && a.at <= b.at ? a : b), null);
      if (!next || next.at > until) break;
      this.waiting = this.waiting.filter((x) => x !== next);
      this.now = Math.max(this.now, next.at);
      next.go();
    }
    this.now = Math.max(this.now, until);
  }

  /**
   * All devices on screen, as app.ts: a change syncs a second later, a save by one syncs the others at
   * once (Instapaper a while after the last), and a sync asked for during a sync follows it. The steps happen with their own pauses in
   * between; then the devices must come to rest by themselves within `rest`.
   */
  private async live(step: Extract<Step, { t: "live" }>) {
    const next = random(step.x);
    this.pace = () => 40 + Math.floor(next() * 160);
    const known = (d: Device) => `${d.disk.base?.version ?? 0} ${d.disk.items.version}`;
    const running = new Map<string, boolean>();
    let last = this.now;
    const full = new Set<Device>();
    const later = new Map<Device, number>();
    /** The syncs that run, each until it needs no more round. */
    const loops = new Map<string, Promise<void>>();
    const sync = (d: Device, told = false, instapaperOnly = false): Promise<void> => {
      if (told && !d.android) {
        const mine = (later.get(d) ?? 0) + 1;
        later.set(d, mine);
        void this.sleep(S.OTHERS_INSTAPAPER_DELAY_MS).then(() => void (mine === later.get(d) && d.soon && sync(d)));
      }
      const lock = `${d.id} ${instapaperOnly}`;
      if (!told) full.add(d);
      const loop = loops.get(lock);
      if (loop) {
        running.set(lock, true);
        return loop;
      }
      const started = (async () => {
        do {
          running.set(lock, false);
          last = this.now;
          this.liveSyncs++;
          // As ServiceManager: what is here goes to the account first.
          if (instapaperOnly) await sync(d);
          await d.sync({ t: "sync", d: d.id, look: false, dt: 0, instapaperOnly, accountOnly: !instapaperOnly && (!full.delete(d) || d.android) });
        } while (running.get(lock));
        loops.delete(lock);
      })();
      loops.set(lock, started);
      return started;
    };
    const stops: (() => void)[] = [];
    for (const d of this.devices) {
      let timer = 0;
      let services = 0;
      d.soon = (from) => {
        // Another device syncs with Instapaper: asked again a while later.
        if (from === "turn") return void this.sleep(5_000).then(() => void (d.soon && sync(d, false, d.android)));
        if (from !== "account") {
          const mine = ++timer;
          void this.sleep(S.CHANGE_DELAY_MS).then(() => void (mine === timer && d.soon && sync(d)));
        }
        if (!d.android) return;
        const mine = ++services;
        void this.sleep(from === "account" ? S.OTHERS_INSTAPAPER_DELAY_MS : 2_000).then(() => void (mine === services && d.soon && sync(d, false, true)));
      };
      stops.push(() => (d.soon = null));
      void sync(d);
      if (d.android) void sync(d, false, true);
    }
    this.account.onSave = () => {
      const saved = `${this.account.document.version} ${this.account.itemsVersion}`;
      for (const d of this.devices) void this.latency().then(() => void (d.soon && known(d) !== saved && sync(d, true)));
    };
    for (const inner of step.steps) {
      await this.pass(this.now + inner.dt);
      await this.run({ ...inner, dt: 0 }, true);
    }
    const from = this.now;
    await this.pass(from + 3 * MIN);
    if (last > from + 1.5 * MIN) this.failures.push(`the devices keep syncing: ${this.liveSyncs} syncs`);
    for (const stop of stops) stop();
    this.account.onSave = () => undefined;
    await this.pass(this.now + MIN);
    this.pace = null;
  }

  private shadow(actor: number): L.Library {
    return this.shadows.get(actor) ?? this.start;
  }

  private note(actor: number, before: L.Library, after: L.Library) {
    const add = (map: Map<string, Set<number>>, key: string) => map.set(key, (map.get(key) ?? new Set()).add(actor));
    const keys = new Set([...before.items, ...after.items].map((i) => i.key));
    for (const key of keys) {
      const [b, a] = [itemOf(before, key), itemOf(after, key)];
      if (JSON.stringify(b) === JSON.stringify(a)) continue;
      add(this.touched, key);
      for (const what of factsOf(a)) if (!factsOf(b).includes(what)) this.added.push({ key, what });
    }
    for (const url of new Set([...before.feeds, ...after.feeds].map((f) => f.url))) if (JSON.stringify(before.feeds.find((f) => f.url === url)) !== JSON.stringify(after.feeds.find((f) => f.url === url))) add(this.touchedFeeds, url);
    if (JSON.stringify(before.folders) !== JSON.stringify(after.folders)) this.touchedTopics.add(actor);
    const [rb, ra] = [readKeys(before), readKeys(after)];
    for (const key of new Set([...rb, ...ra])) if (rb.has(key) !== ra.has(key)) {
      add(this.touchedReads, key);
      this.lastRead.set(key, ra.has(key));
    }
  }

  private userStep(d: Device, op: UserOp, k: number, x: number) {
    const change = userChange(d, op, k, x, this.unique++, this.now);
    if (!change) return;
    const before = d.lib;
    const answer = change(before);
    this.log.push(`device ${d.id}: ${op} ${k} ${x}`);
    d.update(() => answer.lib, "user");
    this.note(d.id, before, d.lib);
    this.shadows.set(d.id, tidy(change(this.shadow(d.id)).lib));
    for (const [key, what] of answer.removed ?? []) this.removed.add(`${key} ${what}`);
    if (answer.tagGone) this.tagsGone.add(answer.tagGone);
  }

  /** Something the user does in Instapaper's own apps; its effect on the item as docs/instapaper.md says. */
  private instaStep(op: InstaOp, k: number, x: number) {
    const { insta } = this;
    const actor = -1;
    const url = link(k);
    const key = keyOfLink(url)!;
    const m = insta.byUrl(url);
    const tag = TAGS[x % TAGS.length];
    const before = this.shadow(actor);
    const saveThere = (lib: L.Library) => Saved.saveLink(lib, url, `Title of ${url}`, this.now)[0];
    const done = (lib: L.Library, removed: string[] = []) => {
      this.log.push(`Instapaper: ${op} ${k} ${x}`);
      const after = tidy(lib);
      this.note(actor, before, after);
      this.shadows.set(actor, after);
      this.touched.set(key, (this.touched.get(key) ?? new Set()).add(actor));
      for (const what of removed) this.removed.add(`${key} ${what}`);
    };
    const change = (f: (i: Item) => Item, removed: string[] = []) => {
      insta.touch(m!);
      done(changeItem(before, key, f), removed);
    };
    if (op === "save") {
      if (m) return;
      insta.save(url);
      // Taken out of Saved before, with a note or highlights still on it: a new bookmark, from the start.
      if (itemOf(before, key)) this.loose.add(key);
      return done(saveThere(before));
    }
    if (op === "saveTwin") {
      const twin = `${url}?utm_source=mail`;
      if (insta.byUrl(twin)) return;
      insta.save(twin);
      this.loose.add(key);
      return done(itemOf(before, key) ? before : saveThere(before));
    }
    if (!m) return;
    switch (op) {
      case "delete":
        insta.delete(m.id);
        this.loose.add(key);
        return done(before, ["*"]);
      case "deleteAndSave":
        insta.delete(m.id);
        insta.save(url);
        this.loose.add(key);
        // What was only there went with the old bookmark.
        return done(before, this.added.filter((a) => a.key === key).map((a) => a.what));
      case "archive":
      case "unarchive":
        m.archived = op === "archive";
        return change((i) => ({ ...i, readingList: i.readingList && { ...i.readingList, state: m.archived ? "archived" : "toread" } }));
      case "like":
      case "unlike":
        m.liked = op === "like";
        return change((i) => ({ ...i, liked: m.liked }), m.liked ? [] : ["liked"]);
      case "tag":
        if (m.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) return;
        m.tags = [...m.tags, tag];
        insta.tag(tag);
        return change((i) => ({ ...i, tags: [...i.tags, tag] }));
      case "untag": {
        const off = m.tags[x % Math.max(1, m.tags.length)];
        if (!off) return;
        m.tags = m.tags.filter((t) => t !== off);
        return change((i) => ({ ...i, tags: i.tags.filter((t) => t.toLowerCase() !== off.toLowerCase()) }), [`tag:${off.toLowerCase()}`]);
      }
      case "progress":
        m.progress = { percentage: ((x % 9) + 1) / 10, timestamp: Math.floor(this.now / 1000) };
        return change((i) => ({ ...i, progress: m.progress!.percentage! }));
      case "highlight": {
        const quote = `there ${this.unique++}`;
        insta.highlight(m, quote, "", 0);
        return change((i) => ({ ...i, highlights: [...i.highlights, { id: quote, quote, prefix: "", suffix: "", occurrence: 0, note: "", createdAt: this.now }] }));
      }
      case "removeHighlight": {
        const off = m.highlights[x % Math.max(1, m.highlights.length)];
        if (!off) return;
        m.highlights = m.highlights.filter((h) => h !== off);
        // Two devices highlighted the same passage, each with its own note: the other one stays.
        const other = m.highlights.some((h) => h.text === off.text);
        return change((i) => ({ ...i, highlights: i.highlights.filter((h) => h.quote !== off.text || (other && h.note !== off.note)) }), [`h:${off.text}`]);
      }
    }
  }

  private async settle() {
    // Later than Instapaper's five minute margin, and with the last faults behind it.
    this.now += 10 * MIN;
    let quiet = false;
    for (let round = 0; round < 10 && !quiet; round++) {
      this.account.writes = [];
      this.insta.writes = [];
      this.problems = [];
      const before = this.devices.map((d) => JSON.stringify(d.lib));
      for (const d of this.devices) {
        this.now += 11_000;
        await this.visit(d, { t: "sync", d: d.id, look: true, dt: 0 });
      }
      quiet = this.account.writes.length + this.insta.writes.length + this.problems.length === 0 && this.devices.every((d, i) => JSON.stringify(d.lib) === before[i]);
    }
    if (!quiet) this.failures.push(`never settles: account ${this.account.writes}; Instapaper ${this.insta.writes}; ${this.problems}`);
    this.check();
    this.start = this.devices[0].lib;
    this.shadows.clear();
    this.touched.clear();
    this.touchedFeeds.clear();
    this.touchedReads.clear();
    this.lastRead.clear();
    this.touchedTopics.clear();
    this.removed.clear();
    this.tagsGone.clear();
    this.added = [];
    this.loose.clear();
    this.forgot = false;
    this.log.push("settle");
  }

  private fail = (text: string) => void this.failures.push(text);

  private check() {
    const first = this.devices[0].lib;
    const text = (lib: L.Library) => JSON.stringify({ document: S.encode(S.documentOf(lib)), rows: [...localRows(lib, 0)].filter(([k]) => k.startsWith("item:")).sort(([a], [b]) => (a < b ? -1 : 1)), read: [...localRows(lib, 0).keys()].filter((k) => k.startsWith("read:")).sort() });
    for (const d of this.devices.slice(1)) if (text(d.lib) !== text(first)) this.fail(`devices differ:\n  ${text(first)}\n  ${text(d.lib)}`);
    this.checkInstapaper(first);
    // The items
    for (const key of new Set([...this.start.items, ...first.items, ...[...this.shadows.values()].flatMap((l) => l.items)].map((i) => i.key))) {
      const now = viewOf(itemOf(first, key));
      const actors = [...(this.touched.get(key) ?? [])];
      const exact = actors.length === 0 ? this.start : actors.length === 1 && !this.forgot && !this.loose.has(key) ? this.shadow(actors[0]) : null;
      // A tag renamed or removed on one side counts for every item, also what another side tagged meanwhile.
      if (exact && this.tagsGone.size === 0) {
        const want = viewOf(itemOf(exact, key));
        if (JSON.stringify(want) !== JSON.stringify(now)) this.fail(`${key} (${actors.length ? `only touched by ${who(actors[0])}` : "touched by nobody"})\n  want ${JSON.stringify(want)}\n  have ${JSON.stringify(now)}`);
      }
      if (this.removed.has(`${key} *`)) continue;
      const have = factsOf(itemOf(first, key));
      const facts = [...factsOf(itemOf(this.start, key)), ...this.added.filter((a) => a.key === key).map((a) => a.what)];
      for (const what of new Set(facts)) {
        if (have.includes(what) || this.removed.has(`${key} ${what}`)) continue;
        if (what.startsWith("tag:") && this.tagsGone.has(what.slice(4))) continue;
        if (what.startsWith("note ") && this.removed.has(`${key} note`)) {
          // Overwritten on purpose, or two devices wrote one: this device's wins.
          continue;
        }
        if (what.startsWith("hn:")) {
          const quote = what.slice(3).split("|")[0];
          if (this.removed.has(`${key} hn:${quote}`) || this.removed.has(`${key} h:${quote}`)) continue;
        }
        this.fail(`${key} lost ${what} (touched by ${actors.map(who).join(", ") || "nobody"})\n  have ${JSON.stringify(now)}`);
      }
      const quotes = (itemOf(first, key)?.highlights ?? []).map((h) => h.quote);
      if (new Set(quotes).size !== quotes.length && !this.sharedPassages(key)) this.fail(`${key} has a highlight twice: ${quotes}`);
    }
    this.checkFeeds(first);
  }

  /** Two devices marked the same passage while apart: two highlights, each with its own note. */
  private sharedPassages = (key: string) => (this.touched.get(key)?.size ?? 0) > 1 || itemOf(this.start, key)?.highlights.some((h) => h.quote.startsWith("shared")) || itemOf(this.devices[0].lib, key)!.highlights.filter((h) => h.quote.startsWith("shared")).length > 1;

  private checkInstapaper(lib: L.Library) {
    const { insta } = this;
    const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
    for (const item of lib.items) {
      if (!item.readingList) continue;
      const mine = [...insta.marks.values()].filter((m) => keyOfLink(m.url) === item.key);
      if (mine.length === 0) {
        this.fail(`${item.key} isn't at Instapaper`);
        continue;
      }
      if (mine.length > 1) continue;
      const m = mine[0];
      const tags = (t: string[]) => t.map((x) => x.toLowerCase()).sort().join();
      if (m.archived !== (item.readingList.state === "archived") || m.liked !== item.liked || tags(m.tags) !== tags(item.tags) || !near(m.progress?.percentage ?? 0, item.progress) || m.title !== item.title)
        this.fail(`${item.key} differs at Instapaper:\n  here ${JSON.stringify(itemData(item))}\n  there ${JSON.stringify(m)}`);
      for (const h of m.highlights) if (!item.highlights.some((i) => i.quote === h.text)) this.fail(`${item.key} misses Instapaper's highlight ${h.text}`);
      if (insta.limit === Infinity) for (const h of item.highlights) if (!m.highlights.some((i) => i.text === h.quote && (i.note ?? "") === h.note) && !this.twice(item, h.quote)) this.fail(`${item.key}'s highlight ${h.quote}|${h.note} isn't at Instapaper: ${JSON.stringify(m.highlights)}`);
      const texts = m.highlights.map((h) => h.text);
      if (new Set(texts).size !== texts.length && !texts.some((t) => this.twice(item, t))) this.fail(`${item.key} has a highlight twice at Instapaper: ${texts}`);
    }
    for (const m of insta.marks.values()) if (!itemOf(lib, keyOfLink(m.url)!)?.readingList && !this.notImported(m)) this.fail(`${m.url} is at Instapaper but not in Saved`);
  }

  private twice = (item: Item, quote: string) => item.highlights.filter((h) => h.quote === quote).length > 1;

  /** Seen by a device whose copy was forgotten: "what isn't in Reader yet stays there". */
  private notImported = (m: Mark) => this.devices.some((d) => Object.values(d.disk.service.rows).some((r) => r.remoteId === String(m.id) && r.linked === false)) || [...this.account.rows.values()].some((r) => r.key.startsWith("ip:") && r.data && entryIn(r.data).entry.remoteId === String(m.id) && r.data.linked === false);

  private checkFeeds(first: L.Library) {
    if (this.forgot) return;
    const feed = (lib: L.Library, url: string) => {
      const f = lib.feeds.find((x) => x.url === url);
      return f ? JSON.stringify([f.title, f.renamed]) : null;
    };
    for (const url of new Set([...this.start.feeds, ...first.feeds].map((f) => f.url).concat([...this.touchedFeeds.keys()]))) {
      const actors = [...(this.touchedFeeds.get(url) ?? [])];
      if (actors.length > 1) continue;
      const want = feed(actors.length ? this.shadow(actors[0]) : this.start, url);
      if (want !== feed(first, url)) this.fail(`feed ${url} (${actors.length ? `only touched by ${who(actors[0])}` : "touched by nobody"}): want ${want}, have ${feed(first, url)}`);
    }
    // A tag one device made, renamed or removed.
    if (this.touchedTopics.size <= 1 && ![...this.touched.values()].some((a) => a.size > 1 || a.has(-1))) {
      const topics = (lib: L.Library) => lib.folders.map((f) => f.title.toLowerCase()).sort().join();
      const want = topics(this.touchedTopics.size ? this.shadow([...this.touchedTopics][0]) : this.start);
      if (topics(first) !== want) this.fail(`tags in the list: want ${want}, have ${topics(first)}`);
    }
    for (const item of first.items) for (const t of item.tags) if (!topicNamed(first, t)) this.fail(`${item.key}'s tag ${t} isn't in the list of tags`);
    const reads = readKeys(first);
    for (const key of new Set([...readKeys(this.start), ...reads, ...this.touchedReads.keys()])) {
      const actors = [...(this.touchedReads.get(key) ?? [])];
      if (actors.length > 1) continue;
      const want = this.lastRead.get(key) ?? readKeys(this.start).has(key);
      if (want !== reads.has(key)) this.fail(`${key} (${actors.length ? `only touched by ${who(actors[0])}` : "touched by nobody"}) should be ${want ? "read" : "unread"}`);
    }
  }
}

const who = (actor: number) => (actor < 0 ? "Instapaper" : `device ${actor}`);

/** What the user put on an item, one by one. */
function factsOf(i: Item | undefined): string[] {
  if (!i) return [];
  return [
    ...(i.readingList ? ["saved"] : []),
    ...(i.liked ? ["liked"] : []),
    ...i.tags.map((t) => `tag:${t.toLowerCase()}`),
    ...(i.note ? [`note ${i.note}`] : []),
    ...i.highlights.map((h) => `h:${h.quote}`),
    ...i.highlights.filter((h) => h.note).map((h) => `hn:${h.quote}|${h.note}`),
  ];
}

const readKeys = (lib: L.Library) => new Set([...localRows(lib, 0).keys()].filter((k) => k.startsWith("read:")));

export async function simulate(steps: Step[], options: SimOptions): Promise<World> {
  const world = new World(options);
  for (const step of [...steps, { t: "settle", dt: 0 } as Step]) {
    await world.run(step);
    if (world.failures.length > 0) break;
  }
  return world;
}

// Random steps

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Mix {
  devices: number;
  length: number;
  items: number;
  /** Chances from 0 to 1. */
  cuts: number;
  through: number;
  /** What a cut can be; both when left out. */
  kinds?: Cut["kind"][];
  /** Whether a cut call may have reached the server. */
  answersLost?: boolean;
  resets: number;
  /** How often a device is closed within a second after its sync. */
  brief?: number;
  /** How often the devices are on screen together. */
  live?: number;
  /** The same link twice at Instapaper, with tracking parameters. */
  twins: boolean;
}

export function randomSteps(seed: number, mix: Mix): Step[] {
  const next = random(seed);
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)];
  const wait = () => pick([1_000, 1_000, 20_000, 2 * MIN, 20 * MIN, 3 * 60 * MIN, DAY + MIN]);
  const insta = INSTA_OPS.filter((o) => mix.twins || o !== "saveTwin");
  const act = (dt: number): Step => (next() < 0.7 ? { t: "user", d: int(mix.devices), op: pick(USER_OPS), k: int(mix.items), x: int(1000), dt } : { t: "insta", op: pick(insta), k: int(mix.items), x: int(1000), dt });
  const sync = (inner: boolean): Step => {
    const cut: Cut | undefined = next() < mix.cuts ? { at: int(16), kind: pick(mix.kinds ?? (["offline", "closed"] as const)), done: next() < 0.5 && mix.answersLost !== false } : undefined;
    const during = !inner && next() < mix.through ? Array.from({ length: 1 + int(3) }, () => ({ at: int(12), step: next() < 0.4 ? sync(true) : act(pick([0, 500])) })) : undefined;
    const brief = !!mix.brief && next() < mix.brief;
    return { t: "sync", d: int(mix.devices), look: next() < 0.3, ...(brief ? { brief } : {}), dt: inner ? 0 : wait(), ...(cut ? { cut } : {}), ...(during ? { during } : {}) };
  };
  const steps: Step[] = [];
  for (let i = 0; i < mix.length; i++) {
    const r = next();
    if (mix.live && next() < mix.live) steps.push({ t: "live", x: int(1000), dt: wait(), steps: Array.from({ length: 1 + int(4) }, () => act(pick([0, 300, 1_000, 3_000, 10_000])) as Exclude<Step, { t: "live" | "settle" | "sync" }>) });
    else if (r < 0.55) steps.push(act(wait()));
    else if (r < 0.88) steps.push(sync(false));
    else if (r < 0.88 + mix.resets) steps.push({ t: next() < 0.5 ? "reset" : "forgetService", d: int(mix.devices), dt: 1_000 });
    else if (r > 0.94) steps.push({ t: "settle", dt: 1_000 });
  }
  return steps;
}

/** The shortest list of steps that still fails, without the faults it doesn't need. */
export async function shrink(steps: Step[], fails: (steps: Step[]) => Promise<boolean>): Promise<Step[]> {
  let best = steps;
  const attempt = async (candidate: Step[]) => (await fails(candidate)) && ((best = candidate), true);
  for (let again = true; again; ) {
    again = false;
    for (let size = Math.max(1, best.length >> 1); size >= 1; size >>= 1) for (let i = 0; i < best.length; ) if (await attempt([...best.slice(0, i), ...best.slice(i + size)])) again = true; else i += size;
    for (let i = 0; i < best.length; i++) {
      const s = best[i];
      const swap = (step: Step) => attempt([...best.slice(0, i), step, ...best.slice(i + 1)]);
      if (s.t === "sync") {
        if (s.cut) { const { cut: _cut, ...rest } = s; if (await swap(rest)) again = true; }
        const now = best[i] as typeof s;
        for (const one of now.during ?? []) {
          const during = ((best[i] as typeof s).during ?? []).filter((o) => o !== one);
          const { during: _during, ...rest } = best[i] as typeof s;
          if (await swap(during.length ? { ...rest, during } : rest)) again = true;
        }
      }
      if (s.t === "live") for (const one of s.steps) {
        const now = best[i] as typeof s;
        if (await swap({ ...now, steps: now.steps.filter((o) => o !== one) })) again = true;
      }
      if (best[i].dt > 1_000 && (await swap({ ...best[i], dt: 1_000 }))) again = true;
    }
  }
  return best;
}
