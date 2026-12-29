import { describe, expect, it } from "vitest";
import { InstapaperError, type Bookmark, type ChangesPage, type Folder, type Tag } from "../src/lib/instapaper";
import { InstapaperSync } from "../src/lib/instapaperSync";
import { addToReadingList, changeItem, itemOf, joinDuplicateItems, looseKeyOfLink, setLiked, setReadingState, setTags, type Item } from "../src/lib/items";
import { emptyLibrary, type Library } from "../src/lib/library";
import { markNewsletterRead } from "../src/lib/newsletters";
import { emptyServiceSyncState, importService, merge, rekeyed, resendText, ServiceSyncError, syncService, type RemoteChanges, type RemoteEntry, type SavedSyncService, type ServiceSyncState } from "../src/lib/serviceSync";

/** A service in memory: what it has, a cursor per change, and calls that can fail. */
class FakeService implements SavedSyncService {
  readonly progress = true;
  content = false;
  /** The article text each add brought, by address (#247). */
  contents = new Map<string, string | null>();
  entries = new Map<string, RemoteEntry>();
  private changedAt = new Map<string, number>();
  private deletedAt = new Map<string, number>();
  clock = 1;
  nextId = 100;
  failAfter = Infinity;
  calls: string[] = [];

  readonly id: string;

  constructor(id = "instapaper") {
    this.id = id;
  }

  private call(name: string) {
    if (this.failAfter-- <= 0) throw new ServiceSyncError("rateLimit");
    this.calls.push(name);
  }

  /** Another app changes the account. */
  put(entry: RemoteEntry) {
    this.entries.set(entry.remoteId, entry);
    this.changedAt.set(entry.remoteId, ++this.clock);
  }

  delete(id: string) {
    this.entries.delete(id);
    this.deletedAt.set(id, ++this.clock);
  }

  async changes(cursor: string | null): Promise<RemoteChanges> {
    this.call("changes");
    const since = Number(cursor ?? 0);
    return {
      entries: [...this.entries.values()].filter((e) => (this.changedAt.get(e.remoteId) ?? 0) > since),
      deleted: [...this.deletedAt].filter(([, at]) => at > since).map(([id]) => id),
      cursor: String(this.clock),
    };
  }

  /** What it answers for one address or id, always. */
  refuses = new Map<string, string>();
  /** The title its own page gives an article saved without one. */
  pageTitle: string | null = null;

  private refuse(what: string) {
    const problem = this.refuses.get(what);
    if (problem) throw new ServiceSyncError(problem);
  }

  async add(url: string, title: string, tags: string[], archived: boolean, folder: string | null, content: string | null = null): Promise<RemoteEntry> {
    this.call(`add ${url}`);
    this.refuse(url);
    if (title === url && this.pageTitle) title = this.pageTitle;
    this.contents.set(url, content);
    const entry = remote(String(this.nextId++), url, { title, tags, archived, folder });
    this.put(entry);
    return entry;
  }

  async update(have: RemoteEntry, want: RemoteEntry): Promise<RemoteEntry> {
    this.call(`update ${have.remoteId}`);
    this.refuse(have.remoteId);
    const entry = { ...want, remoteId: have.remoteId };
    this.put(entry);
    return entry;
  }

  async replaceContent(have: RemoteEntry, content: string): Promise<RemoteEntry> {
    this.call(`replace ${have.url}`);
    this.contents.set(have.url, content);
    return this.entries.get(have.remoteId)!;
  }

  async remove(id: string): Promise<void> {
    this.call(`remove ${id}`);
    this.delete(id);
  }

  async folderNames(): Promise<string[]> {
    return [...new Set([...this.entries.values()].flatMap((e) => (e.folder ? [e.folder] : [])))];
  }
}

function remote(id: string, url: string, patch: Partial<RemoteEntry> = {}): RemoteEntry {
  return { remoteId: id, url, title: `Title ${id}`, description: "Desc", imageUrl: null, addedAt: 1_000, archived: false, liked: false, tags: [], folder: null, progress: 0, ...patch };
}

/** Connecting imports everything once (the user's choice, #251); then each sync keeps everything in step. */
function setup() {
  const box = { lib: emptyLibrary() as Library, state: emptyServiceSyncState as ServiceSyncState };
  const service = new FakeService();
  const update = (change: (lib: Library) => Library) => (box.lib = change(box.lib));
  const sync = async (editedAt: Record<string, number> = {}, markNewslettersUnread = false) => {
    if (box.state.cursor === null && Object.keys(box.state.rows).length === 0) {
      const imported = await importService(service, box.state, true, update, 5_000);
      box.state = imported.state;
      if (imported.problem) return imported.problem;
    }
    const result = await syncService(service, box.state, update, 5_000, editedAt, new Set(), async () => null, markNewslettersUnread);
    box.state = result.state;
    return result.problem;
  };
  return { box, service, sync, update };
}

describe("Saved and a service (serviceSync.ts)", () => {
  it("one article the service always refuses doesn't keep the others from going", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1"));
    service.put(remote("2", "https://a.example/2"));
    await sync();
    service.refuses.set("https://b.example/bad", "invalid").set("1", "server");
    const [bad] = addToReadingList(box.lib, "https://b.example/bad", "Bad", 2_000);
    const [good] = addToReadingList(bad, "https://b.example/good", "Good", 3_000);
    box.lib = { ...good, items: good.items.filter((i) => i.key !== "a.example/2").map((i) => (i.key === "a.example/1" ? { ...i, liked: true, tags: ["x"] } : i)) };
    expect(await sync()).toBe("invalid");
    expect([...service.entries.values()].map((e) => e.url).sort()).toEqual(["https://a.example/1", "https://b.example/good"]);
    // Tried again each time; once it is taken, nothing is left to send.
    service.refuses.clear();
    expect(await sync()).toBeNull();
    expect([...service.entries.values()].map((e) => e.url).sort()).toEqual(["https://a.example/1", "https://b.example/bad", "https://b.example/good"]);
    expect(service.entries.get("1")!.tags).toEqual(["x"]);
  });

  it("two saved links that are one bookmark there: removing one leaves the other's", async () => {
    const { box, service, sync } = setup();
    await sync();
    box.lib = addToReadingList(addToReadingList(box.lib, "https://t.example/abc", "Story", 1_000)[0], "https://a.example/story", "Story", 2_000)[0];
    await sync();
    // The service follows the short link: both are the bookmark of the article.
    const id = box.state.rows["a.example/story"].remoteId;
    box.state = { ...box.state, rows: { ...box.state.rows, "t.example/abc": { ...box.state.rows["t.example/abc"], remoteId: id } } };
    box.lib = { ...box.lib, items: box.lib.items.filter((i) => i.key !== "t.example/abc") };
    expect(await sync()).toBeNull();
    expect(await sync()).toBeNull();
    expect(service.entries.has(id)).toBe(true);
    expect(box.lib.items.map((i) => i.key)).toEqual(["a.example/story"]);
    box.lib = { ...box.lib, items: [] };
    await sync();
    expect(service.entries.has(id)).toBe(false);
  });

  it("a second link to an article already there leaves its tags, like and place as they are, and gets them", async () => {
    const { box, service, sync } = setup();
    await sync();
    box.lib = addToReadingList(box.lib, "https://a.example/story", "Story", 1_000)[0];
    box.lib = changeItem(setTags(setLiked(box.lib, "a.example/story", true), "a.example/story", ["work"]), "a.example/story", (i) => ({ ...i, progress: 0.6 }));
    await sync();
    const id = box.state.rows["a.example/story"].remoteId;
    // The service follows the short link to the article it has.
    service.add = async (_url, title) => ({ ...service.entries.get(id)!, title });
    box.lib = setTags(addToReadingList(box.lib, "https://t.example/abc", "From a friend", 2_000)[0], "t.example/abc", ["friend"]);
    for (let i = 0; i < 3; i++) expect(await sync()).toBeNull();
    expect([...service.entries.values()]).toMatchObject([{ remoteId: id, title: "Story", liked: true, progress: 0.6 }]);
    expect(service.entries.get(id)!.tags.toSorted()).toEqual(["friend", "work"]);
    expect(itemOf(box.lib, "a.example/story")).toMatchObject({ liked: true, progress: 0.6, title: "Story" });
    expect(itemOf(box.lib, "a.example/story")!.tags).toContain("work");
    expect(itemOf(box.lib, "t.example/abc")).toMatchObject({ liked: true, progress: 0.6, title: "Story" });
  });

  it("a reading place that was only rounded isn't a change here", () => {
    const at = (progress: number, patch: Partial<RemoteEntry> = {}) => remote("1", "https://a.example/1", { progress, ...patch });
    expect(merge(at(0.333), at(1 / 3, { liked: true }), at(0.8), true)).toMatchObject({ progress: 0.8, liked: true });
    expect(merge(at(0.333), at(0.5), at(0.333), true).progress).toBe(0.5);
  });

  it("stops when the service has errors for every article", async () => {
    const { box, service, sync } = setup();
    await sync();
    for (let i = 1; i <= 6; i++) {
      box.lib = addToReadingList(box.lib, `https://b.example/${i}`, "T", i)[0];
      service.refuses.set(`https://b.example/${i}`, "server");
    }
    expect(await sync()).toBe("server");
    expect(service.calls.filter((c) => c.startsWith("add"))).toHaveLength(3);
  });

  it("goes on past any number of refused articles while others get through", async () => {
    const { box, service, sync } = setup();
    await sync();
    for (let i = 1; i <= 9; i++) {
      box.lib = addToReadingList(box.lib, `https://b.example/${i}`, "T", i)[0];
      if (i % 3 !== 0) service.refuses.set(`https://b.example/${i}`, "notApproved");
    }
    expect(await sync()).toBe("notApproved");
    expect(service.entries.size).toBe(3);
  });

  it("an article here with tags that isn't in Saved keeps them when the service brings it in", async () => {
    const { box, service, sync } = setup();
    await sync();
    const [lib] = addToReadingList(box.lib, "https://a.example/1", "T", 1);
    box.lib = { ...lib, items: lib.items.map((i) => ({ ...i, readingList: null, liked: true, tags: ["mine"] })) };
    service.put(remote("1", "https://a.example/1", { tags: ["theirs"] }));
    expect(await sync()).toBeNull();
    expect(box.lib.items[0]).toMatchObject({ liked: true, readingList: { state: "toread" } });
    expect([...box.lib.items[0].tags].sort()).toEqual(["mine", "theirs"]);
    expect([...service.entries.get("1")!.tags].sort()).toEqual(["mine", "theirs"]);
  });

  it("a link saved without a title takes the service's, and doesn't overwrite it there", async () => {
    const { box, service, sync } = setup();
    await sync();
    service.pageTitle = "The page's title";
    const url = "https://b.example/1";
    box.lib = addToReadingList(box.lib, url, url, 1)[0];
    expect(await sync()).toBeNull();
    expect(box.lib.items[0].title).toBe("The page's title");
    expect([...service.entries.values()].map((e) => e.title)).toEqual(["The page's title"]);
    expect(service.calls.filter((c) => c.startsWith("update"))).toEqual([]);
  });

  it("connecting imports the whole account, with folders, likes and tags", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1", { folder: "Work", tags: ["ai"] }));
    service.put(remote("2", "https://a.example/2", { archived: true, liked: true }));
    expect(await sync()).toBeNull();
    expect(itemOf(box.lib, "a.example/1")).toMatchObject({ folder: "Work", tags: ["ai"], readingList: { state: "toread" } });
    expect(itemOf(box.lib, "a.example/2")).toMatchObject({ liked: true, readingList: { state: "archived" } });
  });

  it("sends what changed here, once, and new saves go there", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1"));
    await sync();
    box.lib = setTags(setLiked(box.lib, "a.example/1", true), "a.example/1", ["x"]);
    box.lib = changeItem(box.lib, "a.example/1", (i) => ({ ...i, folder: "Later" }));
    box.lib = addToReadingList(box.lib, "https://b.example/new", "New", 10)[0];
    await sync();
    expect(service.entries.get("1")).toMatchObject({ liked: true, tags: ["x"], folder: "Later" });
    expect([...service.entries.values()].some((e) => e.url === "https://b.example/new")).toBe(true);
    service.calls = [];
    await sync();
    expect(service.calls).toEqual(["changes"]);
  });

  it("sends a new article with Content's text to a service that takes it, only when saved recently (#247)", async () => {
    const day = 24 * 60 * 60 * 1000;
    const now = 30 * day;
    const service = new FakeService();
    service.content = true;
    let lib = addToReadingList(emptyLibrary(), "https://b.example/new", "New", now - day)[0];
    lib = addToReadingList(lib, "https://b.example/old", "Old", now - 8 * day)[0];
    const asked: string[] = [];
    const textOf = async (item: { key: string; title: string }) => {
      asked.push(item.key);
      return `<p>${item.title}</p>`;
    };
    await syncService(service, emptyServiceSyncState, (change) => (lib = change(lib)), now, {}, new Set(), textOf);
    expect(service.contents.get("https://b.example/new")).toBe("<p>New</p>");
    // Saved more than a week ago (connecting brings the backlog): the service fetches the page itself.
    expect(service.contents.get("https://b.example/old")).toBeNull();
    expect(asked).toEqual(["b.example/new"]);
    // No text to be had (offline): added all the same; a service without the feature isn't asked.
    const failing = new FakeService();
    failing.content = true;
    expect((await syncService(failing, emptyServiceSyncState, (change) => (lib = change(lib)), now, {}, new Set(), () => Promise.reject(new Error("offline")))).problem).toBeNull();
    expect(failing.contents.get("https://b.example/new")).toBeNull();
    const plain = new FakeService();
    await syncService(plain, emptyServiceSyncState, (change) => (lib = change(lib)), now, {}, new Set(), () => Promise.reject(new Error("not asked")));
    expect(plain.contents.has("https://b.example/new")).toBe(true);
  });

  it("sends a fuller text again to a service that takes texts and has the article (#468)", async () => {
    const service = new FakeService();
    service.content = true;
    let lib = addToReadingList(emptyLibrary(), "https://b.example/paywalled", "Paywalled", 10)[0];
    const { state } = await syncService(service, emptyServiceSyncState, (change) => (lib = change(lib)), 20, {}, new Set(), async () => "<p>Preview</p>");
    const next = await resendText(service, state, "b.example/paywalled", "<p>Whole article</p>");
    expect(service.contents.get("https://b.example/paywalled")).toBe("<p>Whole article</p>");
    expect(next?.rows["b.example/paywalled"].remoteId).toBe(state.rows["b.example/paywalled"].remoteId);
    // Not there yet: it gets the text when it is added. A service without texts gets nothing.
    expect(await resendText(service, state, "b.example/other", "<p>Text</p>")).toBeNull();
    const plain = new FakeService();
    expect(await resendText(plain, state, "b.example/paywalled", "<p>Text</p>")).toBeNull();
    expect(plain.calls).toEqual([]);
    // A failed call changes nothing; a later fuller text tries again.
    service.failAfter = 0;
    expect(await resendText(service, state, "b.example/paywalled", "<p>Text</p>")).toBeNull();
  });

  it("merges three ways: a change on each side to other fields both stay; the same field, the later change", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1"));
    await sync();
    box.lib = setLiked(box.lib, "a.example/1", true);
    service.put({ ...service.entries.get("1")!, archived: true, title: "There" });
    await sync();
    expect(itemOf(box.lib, "a.example/1")).toMatchObject({ liked: true, title: "There", readingList: { state: "archived" } });
    expect(service.entries.get("1")).toMatchObject({ liked: true, archived: true });
    // Both changed the title; without a time from the service, Reader's stays.
    box.lib = changeItem(box.lib, "a.example/1", (i) => ({ ...i, title: "Here" }));
    service.put({ ...service.entries.get("1")!, title: "Elsewhere" });
    await sync({ "a.example/1": 100 });
    expect(itemOf(box.lib, "a.example/1")?.title).toBe("Here");
    // Changed there later than here: the service's wins.
    box.lib = changeItem(box.lib, "a.example/1", (i) => ({ ...i, title: "Mine" }));
    service.put({ ...service.entries.get("1")!, title: "Theirs", changedAt: 300 });
    await sync({ "a.example/1": 200 });
    expect(itemOf(box.lib, "a.example/1")?.title).toBe("Theirs");
    expect(service.entries.get("1")?.title).toBe("Theirs");
  });

  it("removes there what was removed here, and here what was deleted there unless changed since", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1"));
    service.put(remote("2", "https://a.example/2"));
    await sync();
    box.lib = setReadingState(box.lib, "a.example/1", null);
    await sync();
    expect(service.entries.has("1")).toBe(false);
    box.lib = setLiked(box.lib, "a.example/2", true);
    service.delete("2");
    await sync();
    // Changed here since: it stays, and goes there again.
    expect(itemOf(box.lib, "a.example/2")?.readingList).not.toBeNull();
    expect([...service.entries.values()].some((e) => e.url === "https://a.example/2")).toBe(true);
  });

  it("not importing leaves what the service has there until it changes, and Saved still goes there (#251)", async () => {
    const { box, service, sync, update } = setup();
    service.put(remote("1", "https://a.example/1"));
    service.put(remote("2", "https://a.example/2", { liked: true }));
    box.lib = addToReadingList(box.lib, "https://b.example/1", "Mine", 10)[0];
    const result = await importService(service, box.state, false, update, 5_000);
    box.state = result.state;
    expect(result.imported).toBe(0);
    expect(itemOf(box.lib, "a.example/1")).toBeUndefined();
    await sync();
    expect(itemOf(box.lib, "a.example/1")).toBeUndefined();
    expect(service.entries.size).toBe(3);
    service.put({ ...service.entries.get("1")!, liked: true });
    await sync();
    expect(itemOf(box.lib, "a.example/1")?.readingList?.state).toBe("toread");
  });

  it("a failure keeps everything, and the rest goes next time", async () => {
    const { box, service, sync } = setup();
    box.lib = addToReadingList(addToReadingList(box.lib, "https://b.example/1", "1", 10)[0], "https://b.example/2", "2", 11)[0];
    // The import and the sync each ask for the changes, then one article gets through.
    service.failAfter = 3;
    expect(await sync()).toBe("rateLimit");
    // The other one was asked for, and whether it got there isn't known.
    expect(Object.values(box.state.rows).filter((r) => r.remoteId !== "")).toHaveLength(1);
    service.failAfter = Infinity;
    expect(await sync()).toBeNull();
    expect(service.entries.size).toBe(2);
  });

  it("removes nothing there when most of Saved disappeared at once", async () => {
    const { box, service, sync } = setup();
    for (let i = 0; i < 30; i++) service.put(remote(String(i), `https://a.example/${i}`));
    await sync();
    box.lib = emptyLibrary();
    expect(await sync()).toBe("refused");
    expect(service.entries.size).toBe(30);
  });
});

/** Instapaper's calls in memory, as the Worker forwards them. */
class FakeApi {
  bookmarks: Bookmark[] = [];
  deleted: number[] = [];
  folderList: Folder[] = [{ id: 3, title: "Work", slug: "work", position: 1, public: false, count: 0 }];
  tagList: Tag[] = [{ id: 9, name: "Recipes", slug: "recipes", count: 1 }];
  calls: string[] = [];
  removeFails: InstapaperError | null = null;

  async changesSince(since: number, offset: number, limit: number): Promise<ChangesPage> {
    this.calls.push(`since ${since} ${offset} ${limit}`);
    // A page holds up to `limit` changes, deletions first, as Instapaper counts them.
    const page = [...this.deleted.map((id) => ({ id })), ...this.bookmarks].slice(offset, offset + limit);
    return { bookmarks: page.filter((x): x is Bookmark => "url" in x), deleted_ids: page.filter((x) => !("url" in x)).map((x) => x.id) };
  }
  async folders() {
    return this.folderList;
  }
  async tags() {
    return this.tagList;
  }
  saveRefusesContent = false;
  async save(url: string, title?: string, content?: string): Promise<Bookmark> {
    this.calls.push(`save ${url} ${title ?? ""}${content ? ` +${content}` : ""}`.trim());
    if (content && this.saveRefusesContent) throw new InstapaperError("invalid");
    return bookmark(50, url);
  }
  async setTags(id: number, add: string[], removeIds: number[]): Promise<Tag[]> {
    this.calls.push(`tags ${id} +${add.join(",")} -${removeIds.join(",")}`);
    return add.map((name, i) => ({ id: 100 + i, name, slug: name, count: 1 }));
  }
  async move(id: number, to: "archive" | "home" | number): Promise<Bookmark> {
    this.calls.push(`move ${id} ${to}`);
    return bookmark(id, "https://x");
  }
  async like(id: number, liked: boolean): Promise<Bookmark> {
    this.calls.push(`like ${id} ${liked}`);
    return bookmark(id, "https://x");
  }
  async createFolder(title: string): Promise<Folder> {
    this.calls.push(`folder ${title}`);
    return { id: 7, title, slug: title, position: 2, public: false, count: 0 };
  }
  async updateBookmark(id: number, change: { title?: string; progress?: number; at: number }): Promise<Bookmark> {
    this.calls.push(`update ${id} ${change.title ?? "-"} ${change.progress ?? "-"}`);
    return bookmark(id, "https://x");
  }
  async remove(id: number): Promise<void> {
    this.calls.push(`remove ${id}`);
    if (this.removeFails) throw this.removeFails;
  }
}

function bookmark(id: number, url: string | null, patch: Partial<Bookmark> = {}): Bookmark {
  return { id, url, title: `T${id}`, description: "D", image: "https://img/x.jpg", liked: false, archived: false, time: 1_755_000_000, folder_id: null, tags: [], ...patch };
}

describe("newsletters from Instapaper", () => {
  it("with the setting off, one that arrives comes in read", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1"));
    expect(await sync()).toBeNull();
    service.put(remote("2", "https://www.instapaper.com/read/2"));
    expect(await sync()).toBeNull();
    expect(itemOf(box.lib, "instapaper.com/read/2")?.unread ?? false).toBe(false);
  });

  it("with the setting on, one that arrives after connecting waits unread, one from the import doesn't", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://www.instapaper.com/read/1"));
    expect(await sync({}, true)).toBeNull();
    expect(itemOf(box.lib, "instapaper.com/read/1")?.unread ?? false).toBe(false);
    // Arrived since: a newsletter, unread; an article with an address, or one archived there, isn't.
    service.put(remote("2", "https://www.instapaper.com/read/2"));
    service.put(remote("3", "https://a.example/3"));
    service.put(remote("4", "https://www.instapaper.com/read/4", { archived: true }));
    expect(await sync({}, true)).toBeNull();
    expect(itemOf(box.lib, "instapaper.com/read/2")?.unread).toBe(true);
    expect(itemOf(box.lib, "a.example/3")?.unread ?? false).toBe(false);
    expect(itemOf(box.lib, "instapaper.com/read/4")?.unread ?? false).toBe(false);
    // A change there later doesn't make it unread again once read.
    box.lib = markNewsletterRead(box.lib, "instapaper.com/read/2");
    service.put({ ...service.entries.get("2")!, liked: true });
    expect(await sync({}, true)).toBeNull();
    expect(itemOf(box.lib, "instapaper.com/read/2")?.unread).toBe(false);
    // Archived there: read.
    service.put(remote("5", "https://www.instapaper.com/read/5"));
    await sync({}, true);
    expect(itemOf(box.lib, "instapaper.com/read/5")?.unread).toBe(true);
    service.put({ ...service.entries.get("5")!, archived: true });
    await sync({}, true);
    expect(itemOf(box.lib, "instapaper.com/read/5")?.unread).toBe(false);
  });
});

describe("an email that only Instapaper has", () => {
  it("is never saved there again as a link", async () => {
    const { box, service, sync } = setup();
    await sync();
    // In Saved by Instapaper's page (it came from there), with no row: deleted there, or rows forgotten.
    box.lib = addToReadingList(box.lib, "https://www.instapaper.com/read/77", "A newsletter", 1)[0];
    service.calls = [];
    expect(await sync()).toBeNull();
    expect(service.calls.some((c) => c.startsWith("add"))).toBe(false);
  });
});

describe("Instapaper as Saved's service (instapaperSync.ts)", () => {
  it("reads every change since the cursor, page by page, with deletions and progress, and no folders (#187)", async () => {
    const api = new FakeApi();
    api.bookmarks = [...Array.from({ length: 499 }, (_, i) => bookmark(i + 1, `https://a.example/${i}`)), bookmark(600, "https://b.example/x", { folder_id: 3, progress: { percentage: 0.42 }, tags: [{ id: 9, name: "Recipes", slug: "recipes", count: 1 }] }), bookmark(601, null)];
    api.deleted = [900];
    const sync = new InstapaperSync(api, () => 1_755_000_600_000);
    const changes = await sync.changes("p2:1755000000");
    // A page counts its bookmarks and deletions, as on Android.
    expect(api.calls).toEqual(["since 1755000000 0 500", "since 1755000000 500 500"]);
    // 499 and both from the second page: the private one without an address (a forwarded email)
    // comes in with Instapaper's page as its address.
    expect(changes.entries).toHaveLength(501);
    expect(changes.entries.at(-1)?.url).toBe("https://www.instapaper.com/read/601");
    expect(changes.deleted).toEqual(["900"]);
    expect(changes.entries[499]).toMatchObject({ folder: null, tags: ["Recipes"], progress: 0.42, addedAt: 1_755_000_000_000 });
    // The next one starts a little before this one.
    expect(changes.cursor).toBe("p2:" + (1_755_000_600 - 300));
  });

  it("goes by the server's clock, so a fast one here skips nothing", async () => {
    const api = Object.assign(new FakeApi(), { answeredAt: 1_755_000_600_000 });
    const sync = new InstapaperSync(api, () => 1_755_009_600_000);
    expect((await sync.changes("p2:1755000000")).cursor).toBe("p2:" + (1_755_000_600 - 300));
    // One stored before by a fast clock: everything is read once.
    api.calls = [];
    await sync.changes("p2:1755009300");
    expect(api.calls[0]).toBe("since 1 0 500");
  });

  it("reads everything once after a cursor from before emails came in as they do now", async () => {
    for (const old of ["1755000000", "p:1755000000"]) {
      const api = new FakeApi();
      const sync = new InstapaperSync(api, () => 1_755_000_600_000);
      const changes = await sync.changes(old);
      expect(api.calls[0]).toBe("since 1 0 500");
      expect(changes.cursor.startsWith("p2:")).toBe(true);
    }
  });

  it("brings in private content by Instapaper's page, whatever address it has", async () => {
    const api = new FakeApi();
    // An instapaper-private:// address (a forwarded email), another that isn't a web address, one
    // marked private, and an ordinary article.
    api.bookmarks = [bookmark(1, "instapaper-private://email/abc"), bookmark(2, "ftp://x.example/2"), bookmark(3, "https://mail.example/x", { private_source: "email" }), bookmark(4, "https://a.example/4")];
    const changes = await new InstapaperSync(api).changes(null);
    expect(changes.entries.map((e) => e.url)).toEqual(["https://www.instapaper.com/read/1", "https://www.instapaper.com/read/2", "https://www.instapaper.com/read/3", "https://a.example/4"]);
  });

  it("adds with tags, or into the archive, never into a folder (#187)", async () => {
    const api = new FakeApi();
    const sync = new InstapaperSync(api);
    await sync.changes(null);
    api.calls = [];
    const filed = await sync.add("https://c.example/1", "C", ["x"], false, "New");
    expect(api.calls).toEqual(["save https://c.example/1 C", "tags 50 +x -"]);
    expect(filed.folder).toBeNull();
    api.calls = [];
    const archived = await sync.add("https://c.example/2", "https://c.example/2", [], true, null);
    expect(api.calls).toEqual(["save https://c.example/2", "move 50 archive"]);
    expect(archived.archived).toBe(true);
  });

  it("adds with Content's text, or the link alone when Instapaper refuses the text (#247)", async () => {
    const api = new FakeApi();
    const sync = new InstapaperSync(api);
    await sync.changes(null);
    api.calls = [];
    await sync.add("https://c.example/1", "C", [], false, null, "<p>Text</p>");
    expect(api.calls).toEqual(["save https://c.example/1 C +<p>Text</p>"]);
    api.calls = [];
    api.saveRefusesContent = true;
    expect((await sync.add("https://c.example/2", "D", [], false, null, "<p>Long</p>")).remoteId).toBe("50");
    expect(api.calls).toEqual(["save https://c.example/2 D +<p>Long</p>", "save https://c.example/2 D"]);
  });

  it("updates only what changed: like, tags by id, the archive, title and progress (never a folder)", async () => {
    const api = new FakeApi();
    const sync = new InstapaperSync(api, () => 2_000_000);
    await sync.changes(null);
    api.calls = [];
    const have = remote("5", "https://a/5", { tags: ["Recipes"], folder: null });
    await sync.update(have, { ...have, liked: true, tags: ["new"], folder: "Work", title: "Better", progress: 0.5 });
    expect(api.calls).toEqual(["like 5 true", "tags 5 +new -9", "update 5 Better 0.5"]);
    api.calls = [];
    await sync.update(have, { ...have, archived: true });
    expect(api.calls).toEqual(["move 5 archive"]);
  });

  it("removing one already gone counts as removed; signed out stops the sync", async () => {
    const api = new FakeApi();
    const sync = new InstapaperSync(api);
    api.removeFails = new InstapaperError("invalid");
    await sync.remove("5");
    api.removeFails = new InstapaperError("auth");
    await expect(sync.remove("5")).rejects.toMatchObject({ problem: "auth" });
  });
});

describe("no duplicates from links kept without tracking parameters", () => {
  it("an article another device sent joins the saved one when connecting", async () => {
    const { box, service, sync } = setup();
    box.lib = addToReadingList(box.lib, "https://a.example/1?utm_source=rss&id=7", "One", 10)[0];
    service.put(remote("9", "https://a.example/1?id=7"));
    expect(await sync()).toBeNull();
    expect(box.lib.items.filter((i) => i.readingList)).toHaveLength(1);
    expect(box.state.rows["a.example/1?id=7"]?.remoteId).toBe("9");
    expect(service.entries.size).toBe(1);
  });
  it("after connecting too, a new article there finds the saved one", async () => {
    const { box, service, sync } = setup();
    box.state = { ...box.state, cursor: "0" };
    box.lib = addToReadingList(box.lib, "https://www.b.example/post/?utm_medium=feed", "Post", 10)[0];
    service.put(remote("3", "https://b.example/post"));
    expect(await sync()).toBeNull();
    expect(box.lib.items.filter((i) => i.readingList)).toHaveLength(1);
    expect(Object.values(box.state.rows).filter((r) => r.remoteId === "3")).toHaveLength(1);
    expect(service.entries.size).toBe(1);
  });
  it("the same article twice there, with and without tracking parameters, becomes one here and there (#253)", async () => {
    const { box, service, sync } = setup();
    const old = "a.example/1?utm_source=flipboard";
    const item = (key: string, url: string, addedAt: number, tags: string[]): Item => ({
      key, url, title: "One", description: "", imageUrl: null, feedUrl: null, articleId: null, createdAt: addedAt,
      readingList: { state: "archived", addedAt }, folder: null, service: null, bookmark: null, liked: false, tags, note: "", highlights: [], progress: 0,
    });
    box.lib = { ...emptyLibrary(), items: [item(old, "https://a.example/1?utm_source=flipboard", 10, ["tv"]), item("a.example/1", "https://a.example/1", 20, [])] };
    service.put(remote("1", "https://a.example/1?utm_source=flipboard", { archived: true, tags: ["tv"] }));
    service.put(remote("2", "https://a.example/1", { archived: true }));
    box.state = { cursor: String(service.clock), rows: { [old]: { ...service.entries.get("1")!, linked: true }, "a.example/1": { ...service.entries.get("2")!, linked: true } } };

    // What the app does when it reads the library and this state.
    box.lib = joinDuplicateItems(box.lib);
    box.state = { ...box.state, rows: rekeyed(box.state.rows) };
    expect(await sync()).toBeNull();

    expect(box.lib.items.map((i) => i.key)).toEqual(["a.example/1"]);
    expect(box.lib.items[0].tags).toEqual(["tv"]);
    expect([...service.entries.keys()]).toEqual(["2"]);
    expect(service.entries.get("2")!.tags).toEqual(["tv"]);
    expect(Object.keys(box.state.rows)).toEqual(["a.example/1"]);
  });
  it("a row from before under a key with tracking parameters moves to the item's new key", () => {
    expect(Object.keys(rekeyed({ "a.example/1?utm_source=x": remote("1", "https://a.example/1?utm_source=x") }))).toEqual(["a.example/1"]);
    const clean = { "a.example/1": remote("1", "https://a.example/1") };
    expect(rekeyed(clean)).toBe(clean);
  });
  it("tracking parameters don't make another article, other parameters do", () => {
    expect(looseKeyOfLink("http://www.a.example/x/?utm_source=rss&id=2&fbclid=z")).toBe(looseKeyOfLink("https://a.example/x?id=2"));
    expect(looseKeyOfLink("https://a.example/x?utm_campaign=y")).toBe("a.example/x");
    expect(looseKeyOfLink("https://a.example/x?id=2")).not.toBe(looseKeyOfLink("https://a.example/x?id=3"));
  });
});

describe("articles that are new to each other", () => {
  it("one removed there and saved again stays, with its tags and like", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1", { liked: true, tags: ["ai"] }));
    await sync();
    service.delete("1");
    service.put(remote("2", "https://a.example/1"));
    expect(await sync()).toBeNull();
    expect(itemOf(box.lib, "a.example/1")).toMatchObject({ liked: true, tags: ["ai"], readingList: { state: "toread" } });
    expect(box.state.rows["a.example/1"].remoteId).toBe("2");
    await sync();
    expect(service.entries.get("2")).toMatchObject({ liked: true, tags: ["ai"] });
  });

  it("one not imported that is saved here later joins what the service has", async () => {
    const service = new FakeService();
    service.put(remote("1", "https://a.example/1", { liked: true, tags: ["ai"], progress: 0.7 }));
    let lib: Library = emptyLibrary();
    const update = (change: (l: Library) => Library) => (lib = change(lib));
    let state = (await importService(service, emptyServiceSyncState, false, update, 5_000)).state;
    lib = addToReadingList(lib, "https://a.example/1", null, 10)[0];
    state = (await syncService(service, state, update, 5_000, {}, new Set(), async () => null)).state;
    expect(service.entries.get("1")).toMatchObject({ liked: true, tags: ["ai"], progress: 0.7 });
    expect(itemOf(lib, "a.example/1")).toMatchObject({ liked: true, tags: ["ai"], progress: 0.7 });
    expect(state.rows["a.example/1"].linked).toBe(true);
  });

  it("sending a fuller text hides no change made there meanwhile", async () => {
    const { box, service, sync } = setup();
    service.content = true;
    service.put(remote("1", "https://a.example/1"));
    await sync();
    service.put(remote("1", "https://a.example/1", { liked: true }));
    box.state = (await resendText(service, box.state, "a.example/1", "<p>Full</p>"))!;
    await sync();
    expect(itemOf(box.lib, "a.example/1")!.liked).toBe(true);
  });

  it("one archived, removed there and saved again to read, is to read", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1", { archived: true, tags: ["ai"], progress: 1 }));
    await sync();
    service.delete("1");
    service.put(remote("2", "https://a.example/1"));
    await sync();
    expect(itemOf(box.lib, "a.example/1")).toMatchObject({ tags: ["ai"], progress: 0, readingList: { state: "toread" } });
    expect(service.entries.get("2")).toMatchObject({ archived: false, tags: ["ai"] });
  });

  it("a tag taken off here stays off when the service has the article twice", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1", { tags: ["x"] }));
    await sync();
    box.lib = setTags(box.lib, "a.example/1", []);
    service.put(remote("2", "https://a.example/1", { tags: ["x"] }));
    await sync();
    expect(itemOf(box.lib, "a.example/1")!.tags).toEqual([]);
  });
  it("removing one of two copies there keeps the article", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1", { liked: true, tags: ["x"] }));
    await sync();
    service.put(remote("2", "https://a.example/1?utm_source=x"));
    await sync();
    service.delete("1");
    await sync();
    expect(itemOf(box.lib, "a.example/1")).toMatchObject({ liked: true, tags: ["x"], readingList: { state: "toread" } });
    // The one that is left is in step now.
    expect(service.entries.get("2")).toMatchObject({ liked: true, tags: ["x"] });
    expect(Object.keys(box.state.rows)).toEqual(["a.example/1"]);
    service.delete("2");
    await sync();
    expect(itemOf(box.lib, "a.example/1")?.readingList ?? null).toBeNull();
  });

  it("an article removed here doesn't come back from its second copy there, until that changes", async () => {
    const { box, service, sync } = setup();
    service.put(remote("1", "https://a.example/1"));
    await sync();
    service.put(remote("2", "https://a.example/1?utm_source=x"));
    await sync();
    box.lib = changeItem(box.lib, "a.example/1", (i) => ({ ...i, readingList: null }));
    await sync();
    service.put(remote("2", "https://a.example/1?utm_source=x"));
    await sync();
    expect(itemOf(box.lib, "a.example/1")?.readingList ?? null).toBeNull();
    service.put(remote("2", "https://a.example/1?utm_source=x", { liked: true }));
    await sync();
    expect(box.lib.items.filter((i) => i.readingList).map((i) => [i.key, i.liked])).toEqual([["a.example/1", true]]);
  });
});
