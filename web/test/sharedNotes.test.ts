import { describe, expect, it, vi } from "vitest";
import type { Turn } from "../src/lib/account";
import { addToReadingList, changeItem } from "../src/lib/items";
import { emptyLibrary, type Library } from "../src/lib/library";
import { emptyServiceSyncState, ServiceSyncError, syncService, type RemoteEntry, type ServiceSyncState } from "../src/lib/serviceSync";
import { entryIn, NOTES, notesIn, recordChanges, recordOf, SharedNotes } from "../src/lib/sharedNotes";
import { itemData, readChanges, type ItemChange, type ItemRow, type ItemSyncState } from "../src/lib/syncRows";

const entry = (id: string, more: Partial<RemoteEntry> = {}): RemoteEntry => ({
  remoteId: id,
  url: `https://a.example/${id}`,
  title: id,
  description: "",
  imageUrl: null,
  addedAt: 1,
  archived: false,
  liked: false,
  tags: [],
  folder: null,
  progress: 0,
  ...more,
});

/** An account's items as the server keeps them, with its turn. */
class Account {
  version = 0;
  rows = new Map<string, ItemRow>();
  saves: { keys: string[]; quiet: boolean }[] = [];
  turn: string | null = null;
  /** A row the server finds too large. */
  refuses = "";
  /** Saves arrive, but their answers don't. */
  lost = false;
  /** Runs before a save is looked at. */
  before: () => void = () => undefined;

  put(key: string, data: ItemRow["data"]) {
    this.version++;
    this.rows.set(key, { key, version: this.version, data });
  }

  target(device: string) {
    return {
      readItems: async (since: number) => ({ version: this.version, rows: [...this.rows.values()].filter((r) => r.version > since), more: false }),
      writeItems: async (changes: ItemChange[], how: { together?: boolean; quiet?: boolean } = {}) => {
        this.before();
        const conflicts = changes.filter((c) => (this.rows.get(c.key)?.version ?? 0) !== c.baseVersion).map((c) => this.rows.get(c.key) ?? { key: c.key, version: 0, data: null });
        if (conflicts.length > 0) return { version: this.version, saved: {}, conflicts };
        const refused = changes.filter((c) => c.key === this.refuses).map((c) => c.key);
        changes = changes.filter((c) => !refused.includes(c.key));
        this.version++;
        for (const c of changes) this.rows.set(c.key, { key: c.key, version: this.version, data: c.data });
        this.saves.push({ keys: changes.map((c) => c.key), quiet: how.quiet === true });
        if (this.lost) throw new Error("connection lost");
        return { version: this.version, saved: Object.fromEntries(changes.map((c) => [c.key, this.version])), conflicts: [], refused };
      },
      turn: async (release = false): Promise<Turn> => {
        const granted = this.turn === null || this.turn === device;
        if (granted) this.turn = release ? null : device;
        return { granted, wait: granted ? 0 : 50_000, items: this.version };
      },
    };
  }
}

function device(account: Account, name: string, own: ServiceSyncState = emptyServiceSyncState, user = "1", clock?: () => number) {
  const d = { lib: emptyLibrary(), state: { version: 0, rows: {} } as ItemSyncState, stored: [] as [Library, number][], now: 1_000_000, notes: null as unknown as SharedNotes };
  d.notes = new SharedNotes({
    target: account.target(name),
    user,
    own,
    update: (change) => (d.lib = change(d.lib)),
    tidy: (lib) => lib,
    items: (run) => run({ version: d.state.version, rows: { ...d.state.rows } }),
    keep: async (state) => {
      d.state = { version: state.version, rows: { ...state.rows } };
      d.stored.push([d.lib, state.version]);
    },
    clock: clock ?? (() => d.now),
  });
  return d;
}

const add = (lib: Library, n: number) => addToReadingList(lib, `https://a.example/${n}`, String(n), n)[0];
const KEY = "a.example/1";

describe("a record of an article at Instapaper", () => {
  it("comes back as it went", () => {
    const e = entry("5", { archived: true, tags: ["x"], progress: 0.25, linked: false, want: { ...entry("5"), liked: true } });
    const links = { h: { remoteId: "r", note: "n", refusedAt: null } };
    const back = entryIn(JSON.parse(JSON.stringify(recordOf(e, links))));
    expect(back.links).toEqual(links);
    expect(back.entry).toMatchObject({ remoteId: "5", archived: true, tags: ["x"], progress: 0.25, linked: false, want: { liked: true, archived: false } });
    expect(entryIn(recordOf(entry("5", { want: null }), undefined)).entry.want).toBeNull();
    expect("want" in entryIn(recordOf(entry("5"), undefined)).entry).toBe(false);
  });

  it("isn't sent again when nothing changed, also not with its fields in another order", () => {
    const notes = { cursor: "c", rows: { [KEY]: entry("1") }, links: {} };
    const rows: Record<string, ItemRow> = {};
    for (const c of recordChanges(notes, rows, "1", 0)) rows[c.key] = { key: c.key, version: 1, data: Object.fromEntries(Object.entries(c.data!).reverse()) };
    expect(Object.keys(rows)).toEqual([NOTES + KEY, NOTES]);
    expect(recordChanges({ ...notes, cursor: "later" }, rows, "1", 60_000)).toEqual([]);
    expect(recordChanges({ ...notes, cursor: "later" }, rows, "1", 2 * 60 * 60_000).map((c) => c.key)).toEqual([NOTES]);
  });

  it("drops its highlights when they don't fit, and matches them by passage again", () => {
    const links = { h: { remoteId: "r", note: "x".repeat(400_000), refusedAt: null } };
    const [record] = recordChanges({ cursor: null, rows: { [KEY]: entry("1") }, links: { [KEY]: links } }, {}, "1", 0);
    expect(record.data).toMatchObject({ id: "1" });
    expect(record.data).not.toHaveProperty("highlights");
  });

  it("of another Instapaper user counts for nothing", () => {
    const rows = { [NOTES]: { key: NOTES, version: 1, data: { user: "2", cursor: "c", at: 0 } }, [NOTES + KEY]: { key: NOTES + KEY, version: 1, data: recordOf(entry("1"), undefined) } };
    expect(notesIn(rows, "1")).toBeNull();
    expect(notesIn(rows, "2")?.rows[KEY].remoteId).toBe("1");
    expect(recordChanges({ cursor: null, rows: {}, links: {} }, rows, "1", 0).map((c) => [c.key, c.data === null])).toEqual([[NOTES + KEY, true], [NOTES, false]]);
  });
});

describe("what was seen at Instapaper, shared by the account's devices", () => {
  it("one device at a time has the turn", async () => {
    const account = new Account();
    const [a, b] = [device(account, "a"), device(account, "b")];
    expect(await a.notes.open()).toBeNull();
    expect(await b.notes.open()).toBe(20_000);
    await a.notes.close();
    expect(await b.notes.open()).toBeNull();
  });

  it("an article and its record are saved together, before this device shows it", async () => {
    const account = new Account();
    const [a, b] = [device(account, "a"), device(account, "b")];
    await a.notes.open();
    account.before = () => expect(a.lib.items).toEqual([]);
    await a.notes.take((lib, notes) => {
      notes.rows[KEY] = entry("1");
      notes.cursor = "c1";
      return add(lib, 1);
    });
    expect(account.saves).toEqual([{ keys: ["item:" + KEY, NOTES + KEY, NOTES], quiet: false }]);
    expect(a.lib.items).toHaveLength(1);
    // Stored at once with what was synced.
    expect(a.stored.at(-1)).toEqual([a.lib, account.version]);
    await a.notes.close();
    await b.notes.open();
    expect(b.notes.notes).toMatchObject({ cursor: "c1", rows: { [KEY]: { remoteId: "1" } } });
    expect(b.lib.items).toHaveLength(1);
  });

  it("a change another device saved meanwhile is taken in first, and nothing is lost", async () => {
    const account = new Account();
    const a = device(account, "a");
    a.lib = add(a.lib, 1);
    await a.notes.open();
    await a.notes.take((lib, notes) => ((notes.rows[KEY] = entry("1")), lib));
    const other = changeItem(a.lib, KEY, (i) => ({ ...i, note: "theirs" })).items[0];
    let once = true;
    account.before = () => {
      if (once) account.put("item:" + KEY, itemData(other));
      once = false;
    };
    await a.notes.take((lib) => changeItem(lib, KEY, (i) => ({ ...i, liked: true })));
    expect(a.lib.items[0]).toMatchObject({ note: "theirs", liked: true });
    expect(account.rows.get("item:" + KEY)?.data).toMatchObject({ note: "theirs", liked: true });
  });

  it("a change made here while it saves stays, and isn't in what was synced", async () => {
    const account = new Account();
    const a = device(account, "a");
    a.lib = add(a.lib, 1);
    await a.notes.open();
    account.before = () => (a.lib = changeItem(a.lib, KEY, (i) => ({ ...i, note: "typed" })));
    await a.notes.take((lib, notes) => ((notes.rows[KEY] = entry("1")), changeItem(lib, KEY, (i) => ({ ...i, liked: true }))));
    expect(a.lib.items[0]).toMatchObject({ note: "typed", liked: true });
    expect(a.state.rows["item:" + KEY].data).toMatchObject({ liked: true });
    expect(a.state.rows["item:" + KEY].data?.note ?? "").toBe("");
  });

  it("costs no save when nothing changed, and a quiet one when only a record did", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    await a.notes.take((lib, notes) => ((notes.rows[KEY] = entry("1")), add(lib, 1)));
    const saves = account.saves.length;
    await a.notes.take((lib) => lib);
    expect(account.saves).toHaveLength(saves);
    a.notes.note((notes) => (notes.rows[KEY] = entry("1", { liked: true })));
    await a.notes.flush();
    expect(account.saves.at(-1)).toEqual({ keys: [NOTES + KEY], quiet: true });
  });

  it("stops when another device got the turn", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    account.turn = "b";
    a.now += 40_000;
    await expect(a.notes.tick()).rejects.toThrow(ServiceSyncError);
    a.notes.note((notes) => (notes.rows[KEY] = entry("1")));
    await a.notes.close();
    expect(account.saves).toEqual([]);
    expect(account.turn).toBe("b");
  });

  it("starts from what this browser knew, once: after that the account's counts", async () => {
    const account = new Account();
    const a = device(account, "a", { cursor: "mine", rows: { [KEY]: entry("1") } });
    await a.notes.open();
    expect(a.notes.notes.cursor).toBe("mine");
    await a.notes.take((lib) => add(lib, 1));
    await a.notes.close();
    const b = device(account, "b", { cursor: "old", rows: { "a.example/9": entry("9") } });
    await b.notes.open();
    expect(Object.keys(b.notes.notes.rows)).toEqual([KEY]);
  });

  it("an article too large for the account stays here, and no other device removes it there", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    await a.notes.take((lib, notes) => {
      notes.rows[KEY] = entry("1");
      return changeItem(add(lib, 1), KEY, (i) => ({ ...i, note: "x".repeat(600_000) }));
    });
    expect(a.lib.items).toHaveLength(1);
    expect(account.rows.has("item:" + KEY)).toBe(false);
    expect(account.rows.get(NOTES + KEY)?.data).toMatchObject({ linked: false });
  });

  it("splits a large take into saves, an article never without its record", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    const all = Array.from({ length: 700 }, (_, i) => i + 1);
    await a.notes.take((lib, notes) => {
      for (const n of all) notes.rows[`a.example/${n}`] = entry(String(n));
      return all.reduce(add, lib);
    });
    expect(account.saves.length).toBeGreaterThan(1);
    for (const { keys } of account.saves) {
      expect(keys.length).toBeLessThanOrEqual(500);
      for (const key of keys.filter((k) => k.startsWith("item:"))) expect(keys).toContain(NOTES + key.slice("item:".length));
    }
    expect(account.saves.at(-1)?.keys.at(-1)).toBe(NOTES);
    expect(a.lib.items).toHaveLength(700);
  });

  it("keeps every save within what the server takes, wherever an article falls in it", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    // Two are in the account already: only their records go, so an article falls on the last place of
    // the first save and a record on that of the second.
    await a.notes.take((lib) => add(add(lib, 1), 400));
    account.saves = [];
    await a.notes.take((lib, notes) => {
      for (let n = 1; n <= 900; n++) notes.rows[`a.example/${n}`] = entry(String(n));
      return Array.from({ length: 900 }, (_, i) => i + 1).filter((n) => n !== 1 && n !== 400).reduce(add, lib);
    });
    expect(account.saves.length).toBeGreaterThan(2);
    for (const { keys } of account.saves) {
      expect(keys.length).toBeLessThanOrEqual(500);
      for (const key of keys.filter((k) => k.startsWith("item:"))) expect(keys).toContain(NOTES + key.slice("item:".length));
    }
  });

  const big = (lib: Library) => changeItem(add(lib, 1), KEY, (i) => ({ ...i, note: "x".repeat(600_000) }));

  it("an article too large for the account that is added at Instapaper isn't in step for the other devices", async () => {
    const account = new Account();
    const a = device(account, "a");
    a.lib = big(a.lib);
    await a.notes.open();
    await a.notes.take((lib) => lib);
    // Added there, and written down.
    a.notes.note((notes) => (notes.rows[KEY] = entry("1", { linked: true })));
    await a.notes.close();
    expect(account.rows.has("item:" + KEY)).toBe(false);
    expect(account.rows.get(NOTES + KEY)?.data).toMatchObject({ id: "1", linked: false });
  });

  it("an article the server finds too large isn't in step for the other devices either", async () => {
    const account = new Account();
    account.refuses = "item:" + KEY;
    const a = device(account, "a");
    await a.notes.open();
    await a.notes.take((lib, notes) => ((notes.rows[KEY] = entry("1")), add(lib, 1)));
    await a.notes.close();
    expect(a.lib.items).toHaveLength(1);
    expect(account.rows.get(NOTES + KEY)?.data).toMatchObject({ linked: false });
  });

  it("stops after a pause longer than its turn: another device may have gone on", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    a.now += 10 * 60_000;
    await expect(a.notes.tick()).rejects.toThrow(ServiceSyncError);
    a.notes.note((notes) => (notes.rows[KEY] = entry("1")));
    await a.notes.close();
    expect(account.saves).toEqual([]);
  });

  it("knows from this browser what is at Instapaper of an article whose link is too long for the account", async () => {
    const account = new Account();
    const long = `a.example/${"x".repeat(3000)}`;
    const a = device(account, "a");
    await a.notes.open();
    await a.notes.take((lib, notes) => ((notes.rows[long] = entry("7")), lib));
    await a.notes.close();
    const again = device(account, "a", { cursor: "c", rows: { [long]: entry("7"), [KEY]: entry("1") } });
    await again.notes.open();
    expect(Object.keys(again.notes.notes.rows).map((k) => k.length)).toEqual([long.length]);
  });

  it("an article whose page never answers goes to Instapaper without its text, and the rest too", async () => {
    vi.useFakeTimers();
    try {
      const account = new Account();
      const sent: string[] = [];
      const service = {
        progress: true,
        content: true,
        changes: async (cursor: string | null) => ({ entries: [], deleted: [], cursor: cursor ?? "1" }),
        add: async (url: string, title: string, tags: string[]) => (sent.push(url), entry(url.split("/").pop()!, { url, title, tags })),
        update: async (_: RemoteEntry, target: RemoteEntry) => target,
        remove: async () => undefined,
      };
      const a = device(account, "a", undefined, undefined, Date.now);
      a.lib = [1, 2, 3, 4, 5, 6].reduce(add, a.lib);
      await a.notes.open();
      a.notes.note((n) => (n.cursor = "1"));
      const syncing = syncService(service as never, emptyServiceSyncState, (c) => (a.lib = c(a.lib)), 2, {}, new Set(), () => new Promise(() => undefined), false, a.notes);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect((await syncing).problem).toBeNull();
      expect(sent).toHaveLength(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes on, and gives the turn back, after a save that arrived while its answer got lost", async () => {
    const account = new Account();
    const a = device(account, "a");
    await a.notes.open();
    account.lost = true;
    await expect(a.notes.take((lib, notes) => ((notes.rows[KEY] = entry("1")), (notes.cursor = "1"), add(lib, 1)))).rejects.toThrow();
    await a.notes.close();
    account.lost = false;
    expect(account.turn).toBeNull();
    const again = device(account, "a");
    again.state = a.state;
    await again.notes.open();
    expect(again.lib.items.map((i) => i.key)).toEqual([KEY]);
    expect(again.notes.notes.rows[KEY]?.remoteId).toBe("1");
  });

  it("brings nothing of an old connection back when Instapaper was disconnected elsewhere", async () => {
    const account = new Account();
    const b = device(account, "b");
    const keys = [1, 2, 3].map((n) => `a.example/${n}`);
    await b.notes.open();
    await b.notes.take((lib, notes) => {
      keys.forEach((key, i) => (notes.rows[key] = entry(String(i + 1))));
      notes.cursor = "500";
      return [1, 2, 3].reduce(add, lib);
    });
    for (const key of [...account.rows.keys()]) if (key.startsWith(NOTES)) account.put(key, null);
    b.notes.note((notes) => (notes.rows[keys[0]] = entry("1", { liked: true })));
    await expect(b.notes.flush()).rejects.toThrow(ServiceSyncError);
    await b.notes.close();
    expect([...account.rows.values()].filter((row) => row.key.startsWith(NOTES) && row.data)).toEqual([]);
  });

  it("a device frozen for longer than its turn writes nothing over the next one's, also once it read the account again", async () => {
    const account = new Account();
    const [a, b] = [device(account, "a"), device(account, "b")];
    await a.notes.open();
    await a.notes.take((lib, notes) => ((notes.rows[KEY] = entry("1")), (notes.cursor = "100"), add(lib, 1)));
    a.notes.note((notes) => (notes.rows[KEY] = entry("1", { tags: ["old"] })));
    account.turn = null;
    await b.notes.open();
    await b.notes.take((lib, notes) => ((notes.rows["a.example/2"] = entry("2")), (notes.cursor = "900"), add(lib, 2)));
    await b.notes.close();
    // The account's own sync runs first, so no save would conflict any more.
    a.state.version = await readChanges(account.target("a"), a.state, a.now, (change) => (a.lib = change(a.lib)), async () => undefined);
    await expect(a.notes.flush()).rejects.toThrow(ServiceSyncError);
    await expect(a.notes.take((lib) => lib)).rejects.toThrow(ServiceSyncError);
    expect(account.rows.get(NOTES + "a.example/2")?.data).toBeTruthy();
    expect(account.rows.get(NOTES)?.data).toMatchObject({ cursor: "900" });
  });
});
