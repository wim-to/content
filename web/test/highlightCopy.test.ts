import { describe, expect, it } from "vitest";
import { copyHighlights, linksInStep, notCopied, pendingCopy, RETRY_MS, syncHighlights, type HighlightLink, type HighlightService, type RemoteHighlight } from "../src/lib/highlightCopy";
import { InstapaperError } from "../src/lib/instapaper";
import { InstapaperSync } from "../src/lib/instapaperSync";
import { addToReadingList, changeItem, type Highlight } from "../src/lib/items";
import { emptyLibrary } from "../src/lib/library";
import { OwnNotes, ServiceSyncError } from "../src/lib/serviceSync";

/** Highlights at a service in memory, with a limit on how many it makes. */
class Fake implements HighlightService {
  have = new Map<string, RemoteHighlight>();
  made = 0;
  listed = 0;
  fail: string | null = null;
  limit: number;

  constructor(limit = Infinity) {
    this.limit = limit;
  }

  async highlights(): Promise<RemoteHighlight[]> {
    this.listed++;
    return [...this.have.values()];
  }

  async addHighlight(_remoteId: string, text: string, note: string, position: number): Promise<RemoteHighlight> {
    if (this.fail) throw new ServiceSyncError(this.fail);
    if (this.made >= this.limit) throw new ServiceSyncError("limit");
    this.made++;
    const h = { remoteId: `r${this.made}`, text, note, position };
    this.have.set(h.remoteId, h);
    return h;
  }

  async removeHighlight(id: string): Promise<void> {
    this.have.delete(id);
  }

  sync(highlights: Highlight[], links: Record<string, HighlightLink>, now = 0, look = false) {
    return syncHighlights(this, "instapaper", "1", highlights, links, now, look);
  }
}

const h = (id: string, quote: string, note = "", createdAt = 0): Highlight => ({ id, quote, prefix: "", suffix: "", occurrence: 0, note, createdAt });

describe("syncing highlights with a service (#164)", () => {
  it("copies new highlights and links them", async () => {
    const service = new Fake();
    const all = [h("a", "One"), h("b", "Two", "note", 1)];
    const synced = await service.sync(all, {});
    expect(synced.problem).toBeNull();
    expect([...service.have.values()].map((r) => r.text).sort()).toEqual(["One", "Two"]);
    expect(pendingCopy(all, synced.links, 0)).toBe(false);
  });

  it("costs no call with nothing to send, unless asked to look", async () => {
    const links = { a: { remoteId: "r1", note: "", refusedAt: null } };
    expect(pendingCopy([h("a", "One")], links, 0)).toBe(false);
    expect(pendingCopy([h("a", "One", "changed")], links, 0)).toBe(true);
    expect(pendingCopy([], links, 0)).toBe(true);
    const service = new Fake();
    service.have.set("r1", { remoteId: "r1", text: "One", note: "" });
    await service.sync([h("a", "One")], links);
    expect(service.listed).toBe(0);
    await service.sync([h("a", "One")], links, 0, true);
    expect(service.listed).toBe(1);
  });

  it("links a passage that is already there instead of copying it", async () => {
    const service = new Fake();
    service.have.set("x", { remoteId: "x", text: "It’s here", note: "" });
    const synced = await service.sync([h("a", "It's here")], {});
    expect(service.made).toBe(0);
    expect(synced.links.a.remoteId).toBe("x");
  });

  it("takes in a highlight made there", async () => {
    const service = new Fake();
    service.have.set("r9", { remoteId: "r9", text: " A passage ", note: "Their note", position: 2, createdAt: 5000 });
    const synced = await service.sync([], {}, 0, true);
    expect(synced.highlights).toEqual([{ id: "instapaper-r9", quote: "A passage", prefix: "", suffix: "", occurrence: 2, note: "Their note", createdAt: 5000 }]);
    expect(service.made).toBe(0);
    expect(pendingCopy(synced.highlights, synced.links, 0)).toBe(false);
  });

  it("deletes here what was deleted there", async () => {
    const service = new Fake();
    const first = await service.sync([h("a", "One"), h("b", "Two")], {});
    service.have.delete(first.links.a.remoteId!);
    const second = await service.sync(first.highlights, first.links, 0, true);
    expect(second.highlights.map((x) => x.id)).toEqual(["b"]);
    expect(second.links.a).toBeUndefined();
  });

  it("follows a highlight another device sent again under a new id, instead of deleting it", async () => {
    const service = new Fake();
    const { links } = await service.sync([h("a", "One")], {});
    // The other device changed the note: Instapaper's copy is made again.
    await service.removeHighlight("r1");
    await service.addHighlight("1", "One", "new", 0);
    const synced = await service.sync([h("a", "One")], links, 0, true);
    expect(synced.highlights).toEqual([h("a", "One", "new")]);
    expect(synced.links).toEqual({ a: { remoteId: "r2", note: "new", refusedAt: null } });
    expect(service.have.size).toBe(1);
  });

  it("sends nothing again when the changed note came through the account first", async () => {
    const service = new Fake();
    const { links } = await service.sync([h("a", "One")], {});
    await service.removeHighlight("r1");
    await service.addHighlight("1", "One", "new", 0);
    const synced = await service.sync([h("a", "One", "new")], links, 0, true);
    expect(synced.links.a.remoteId).toBe("r2");
    expect([...service.have.keys()]).toEqual(["r2"]);
  });

  it("takes in a note changed there, unless it changed here too", async () => {
    const service = new Fake();
    const first = await service.sync([h("a", "One", "old")], {});
    const id = first.links.a.remoteId!;
    service.have.set(id, { ...service.have.get(id)!, note: "theirs" });
    const taken = await service.sync(first.highlights, first.links, 0, true);
    expect(taken.highlights[0].note).toBe("theirs");
    service.have.set(id, { ...service.have.get(id)!, note: "theirs again" });
    const both = await service.sync([h("a", "One", "mine")], taken.links, 0, true);
    expect(both.highlights[0].note).toBe("mine");
    expect([...service.have.values()].map((r) => r.note)).toEqual(["mine"]);
  });

  it("makes the highlight again for a changed note, and deletes one deleted here", async () => {
    const service = new Fake();
    const first = await service.sync([h("a", "One")], {});
    const second = await service.sync([h("a", "One", "new note")], first.links);
    expect([...service.have.values()].map((r) => r.note)).toEqual(["new note"]);
    const third = await service.sync([], second.links);
    expect(service.have.size).toBe(0);
    expect(third.links).toEqual({});
  });

  it("keeps what the limit refused and tries it again a day later", async () => {
    const service = new Fake(1);
    const all = [h("a", "One", "", 1), h("b", "Two", "", 2), h("c", "Three", "", 3)];
    const synced = await service.sync(all, {}, 1000);
    expect(synced.problem).toBeNull();
    expect(notCopied(synced.links)).toEqual(new Set(["b", "c"]));
    // Refused on a device whose clock is months ahead: it doesn't wait until then.
    expect(pendingCopy(all, synced.links, 1000 - 90 * RETRY_MS)).toBe(true);
    expect(pendingCopy(all, synced.links, 1000 + RETRY_MS - 1)).toBe(false);
    expect(pendingCopy(all, synced.links, 1000 + RETRY_MS)).toBe(true);
    service.limit = 3;
    const later = await service.sync(all, synced.links, 1000 + RETRY_MS);
    expect(notCopied(later.links).size).toBe(0);
    expect(service.have.size).toBe(3);
  });

  it("a passage the service refuses doesn't keep the others from going", async () => {
    const service = new Fake();
    const add = service.addHighlight.bind(service);
    service.addHighlight = async (id: string, text: string, note: string, position: number) => {
      if (text === "Bad") throw new ServiceSyncError("invalid");
      return add(id, text, note, position);
    };
    const all = [h("a", "Bad", "", 1), h("b", "Good", "", 2)];
    const synced = await service.sync(all, {}, 1000);
    expect(synced.problem).toBeNull();
    expect([...service.have.values()].map((r) => r.text)).toEqual(["Good"]);
    expect(notCopied(synced.links)).toEqual(new Set(["a"]));
    expect(pendingCopy(all, synced.links, 1000 + RETRY_MS)).toBe(true);
  });

  it("stops at another problem and keeps what got through", async () => {
    const service = new Fake();
    service.fail = "offline";
    const synced = await service.sync([h("a", "One")], {});
    expect(synced.problem).toBe("offline");
    expect(pendingCopy([h("a", "One")], synced.links, 0)).toBe(true);
  });

  it("lands what a sync changed on the highlights as they are now", async () => {
    const service = new Fake();
    service.have.set("r1", { remoteId: "r1", text: "One", note: "" });
    service.have.set("r2", { remoteId: "r2", text: "Two", note: "old" });
    const links = { a: { remoteId: "r1", note: "", refusedAt: null }, b: { remoteId: "r2", note: "old", refusedAt: null } };
    let lib = addToReadingList(emptyLibrary(), "https://a.example/1", "T", 1)[0];
    const [{ key }] = lib.items;
    const set = (highlights: Highlight[]) => (lib = changeItem(lib, key, (i) => ({ ...i, highlights })));
    set([h("a", "One"), h("b", "Two", "old")]);
    // Deleted and added there; here one is added and a note changed while Instapaper answers.
    service.have.delete("r1");
    service.have.set("r9", { remoteId: "r9", text: "New", note: "" });
    const answer = service.highlights.bind(service);
    service.highlights = async () => {
      const all = await answer();
      set([h("a", "One"), h("b", "Two", "mine"), h("c", "Three")]);
      return all;
    };
    const row = { remoteId: "1", url: "https://a.example/1", title: "T", description: "", imageUrl: null, addedAt: 1, archived: false, liked: false, tags: [], folder: null, progress: 0, linked: true };
    const keeper = new OwnNotes({ cursor: "c", rows: { [key]: row }, links: { [key]: links } }, (change) => (lib = change(lib)));
    expect(await copyHighlights(service, "instapaper", keeper, 0, new Set([key]))).toBeNull();
    expect(lib.items[0].highlights.map((x) => [x.quote, x.note])).toEqual([["Two", "mine"], ["Three", ""], ["New", ""]]);
    expect([...service.have.values()].map((r) => [r.text, r.note]).sort()).toEqual([["New", ""], ["Three", ""], ["Two", "mine"]]);
  });

  it("names Instapaper's refusal the limit", async () => {
    const api = {
      addHighlight: async () => {
        throw new InstapaperError("notApproved");
      },
    } as unknown as ConstructorParameters<typeof InstapaperSync>[0];
    await expect(new InstapaperSync(api).addHighlight("1", "One", "", 0)).rejects.toMatchObject({ problem: "limit" });
  });

  it("keeps a highlight whose changed note could not be sent, here and on another device", async () => {
    const service = new Fake(1);
    const { links } = await service.sync([h("a", "One")], {});
    // The old one is deleted there first, then the month's limit is reached.
    const changed = [h("a", "One", "new")];
    const failed = await service.sync(changed, links);
    expect(failed.highlights).toEqual(changed);
    for (const known of [failed.links, links]) {
      expect((await service.sync(changed, known, RETRY_MS * 2, true)).highlights).toEqual(changed);
    }
    service.limit = 9;
    await service.sync(changed, links, RETRY_MS * 2, true);
    expect([...service.have.values()].map((r) => r.note)).toEqual(["new"]);
  });

  it("forgets the links of an article that is another bookmark now", () => {
    const link = { a: { remoteId: "r1", note: "", refusedAt: null } };
    const links = { same: link, again: link, gone: link };
    const before = { same: { remoteId: "1" }, again: { remoteId: "2" }, gone: { remoteId: "3" } };
    expect(linksInStep(links, before, { same: { remoteId: "1" }, again: { remoteId: "9" } })).toEqual({ same: link });
  });

  it("doesn't take in a second copy of a highlight it has", async () => {
    const service = new Fake();
    const { links } = await service.sync([h("a", "One")], {});
    service.have.set("other", { remoteId: "other", text: "One", note: "", position: 0 });
    const synced = await service.sync([h("a", "One")], links, 0, true);
    expect(synced.highlights.map((x) => x.id)).toEqual(["a"]);
    expect(service.have.size).toBe(2);
  });
});

describe("the same passage highlighted here and at the service before they met", () => {
  it("keeps the notes of both", async () => {
    const service = new Fake();
    service.have.set("r", { remoteId: "r", text: "One", note: "there", position: 0 });
    const synced = await service.sync([h("a", "One", "here")], {}, 0, true);
    expect(synced.highlights).toHaveLength(1);
    expect(synced.highlights[0].note).toContain("here");
    expect(synced.highlights[0].note).toContain("there");
    expect([...service.have.values()].map((r) => r.note)).toEqual([synced.highlights[0].note]);
  });

  it("links the one at the same place first, when the words are marked in several", async () => {
    const service = new Fake();
    service.have.set("r2", { remoteId: "r2", text: "One", note: "second", position: 1 });
    service.have.set("r1", { remoteId: "r1", text: "One", note: "first", position: 0 });
    const synced = await service.sync([h("a", "One"), { ...h("b", "One"), occurrence: 1 }], {}, 0, true);
    expect(synced.highlights.map((x) => x.note)).toEqual(["first", "second"]);
  });
});
