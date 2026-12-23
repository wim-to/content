import { describe, expect, it } from "vitest";
import { articleKey, emptyLibrary, mergeFeed, addFeed, newFeed, feedFoldersToTags, type Library } from "../src/lib/library";
import * as S from "../src/lib/sync";
import * as SS from "../src/lib/syncSettings";
import { defaultSettings } from "../src/lib/app";
import { defaultReaderStyle } from "../src/lib/readerStyle";

const feed = (url: string, title = url, folderId: string | null = null): S.SyncFeed => ({ url, title, renamed: false, folderId, siteUrl: null, iconUrl: null });

const base: S.SyncDocument = {
  folders: [
    { id: "f1", title: "News", icon: "folder" },
    { id: "f2", title: "Tech", icon: "folder" },
  ],
  feeds: [feed("a", "a", "f1"), feed("b"), feed("c")],
  settings: {},
};

describe("sync file", () => {
  it("reads the Android app's file and writes the same text", () => {
    // Written by the Android app's SyncDocument.encode.
    const android =
      '{"format":"rss-reader-sync","version":3,"folders":[{"id":"f1","title":"News","icon":"newspaper"}],' +
      '"feeds":[{"url":"https://a.example/feed","title":"A","renamed":true,"folderId":"f1","siteUrl":"https://a.example","iconUrl":null}],' +
      '"settings":{"reader.textSize":"20","theme":"dark"}}';
    const doc = S.decode(android)!;
    expect(doc.feeds[0].renamed).toBe(true);
    expect(S.encode(doc)).toBe(android);
  });

  it("keeps a version 2 file's read marks for per-item sync, and never writes them", () => {
    const old = S.decode('{"format":"rss-reader-sync","version":2,"feeds":[],"read":{"a 1":100}}')!;
    expect(old.legacyRead).toEqual({ "a 1": 100 });
    expect(S.encode(old)).not.toContain('"read"');
    expect(S.decode('{"format":"rss-reader-sync","version":3,"read":{"a 1":100}}')!.legacyRead).toEqual({});
  });

  it("leaves other or newer files alone and skips broken entries", () => {
    expect(S.decode("nope")).toBeNull();
    expect(S.decode('{"format":"rss-reader-sync","version":4}')).toBeNull();
    const doc = S.decode('{"format":"rss-reader-sync","version":1,"folders":[{"id":"","title":"x"}],"feeds":[{"url":"a","folderId":"gone"},{}],"read":{"a 1":5,"a 2":"x"}}')!;
    expect(doc.folders).toEqual([]);
    expect(doc.feeds).toEqual([feed("a")]);
    expect(doc.legacyRead).toEqual({ "a 1": 5 });
  });
});

describe("merge", () => {
  it("keeps changes from either side", () => {
    const local = { ...base, feeds: base.feeds.map((f) => (f.url === "a" ? { ...f, title: "A!", renamed: true } : f)) };
    const remote = { ...base, feeds: [...base.feeds, feed("d")] };
    const merged = S.merge(base, local, remote);
    expect(merged.feeds.map((f) => f.url)).toEqual(["a", "b", "c", "d"]);
    expect(merged.feeds[0].title).toBe("A!");
  });

  it("moves a feed along with a topic that became another one with its name", () => {
    const folder = (id: string, title: string) => ({ id, title, icon: "folder" });
    const at = (url: string, folderId: string) => ({ url, title: url, renamed: false, folderId, siteUrl: null, iconUrl: null });
    const before = { folders: [folder("f1", "News")], feeds: [at("a", "f1")], settings: {} };
    const here = { ...before, feeds: [...before.feeds, at("new", "f1")] };
    const merged = S.merge(before, here, { ...before, folders: [folder("a0", " news")], feeds: [at("a", "a0")] });
    expect(merged.feeds.map((f) => f.folderId)).toEqual(["a0", "a0"]);
    expect(S.merge(before, here, { ...before, folders: [], feeds: [at("a", "f1")] }).feeds.at(-1)!.folderId).toBeNull();
  });

  it("keeps removals, and feeds of a removed folder go to no folder", () => {
    const local = { ...base, feeds: base.feeds.filter((f) => f.url !== "b") };
    const remote = { ...base, folders: base.folders.filter((f) => f.id !== "f1") };
    const merged = S.merge(base, local, remote);
    expect(merged.feeds.map((f) => f.url)).toEqual(["a", "c"]);
    expect(merged.feeds[0].folderId).toBeNull();
  });

  it("lets this device win, but an edit beats a removal", () => {
    const local = { ...base, feeds: base.feeds.map((f) => (f.url === "a" ? { ...f, title: "Local", renamed: true } : f)).filter((f) => f.url !== "c") };
    const remote = { ...base, feeds: base.feeds.map((f) => (f.url !== "b" ? { ...f, title: "Remote", renamed: true } : f)) };
    const merged = S.merge(base, local, remote);
    expect(merged.feeds.find((f) => f.url === "a")!.title).toBe("Local");
    expect(merged.feeds.find((f) => f.url === "c")!.title).toBe("Remote");
  });

  it("a feed removed elsewhere stays removed when only its own title, website or icon changed here", () => {
    const local = { ...base, feeds: base.feeds.map((f) => ({ ...f, title: "New", siteUrl: "https://new.example", iconUrl: "https://new.example/i.png" })) };
    const remote = { ...base, feeds: base.feeds.filter((f) => f.url !== "a") };
    expect(S.merge(base, local, remote).feeds.map((f) => f.url)).not.toContain("a");
    expect(S.merge(base, remote, local).feeds.map((f) => f.url)).not.toContain("a");
  });

  it("merges a feed and a tag changed on both sides per field", () => {
    const there = { ...feed("a"), title: "My name", renamed: true, tags: ["news", "tech"] };
    // Found here meanwhile, by itself: its icon, its site and the name it gives itself.
    const here = { ...feed("a"), title: "Automatic", iconUrl: "https://a.example/i.png", siteUrl: "https://a.example", tags: ["news", "daily"] };
    const old = { ...base, folders: [{ id: "f", title: "F", icon: "folder" }], feeds: [{ ...feed("a"), tags: ["news"] }] };
    const local = { ...old, folders: [{ id: "f", title: "F", icon: "star" }], feeds: [here] };
    const remote = { ...old, folders: [{ id: "f", title: "Renamed", icon: "folder" }], feeds: [there] };
    const merged = S.merge(old, local, remote);
    expect(merged.feeds).toEqual([{ ...here, title: "My name", renamed: true, tags: ["news", "daily", "tech"] }]);
    expect(merged.folders).toEqual([{ id: "f", title: "Renamed", icon: "star" }]);
    // The same outcome for the other device, and a tag taken off on one side is off.
    expect(S.merge(old, remote, merged).feeds[0]).toMatchObject({ title: "My name", iconUrl: here.iconUrl });
    expect(S.merge(old, { ...old, feeds: [{ ...there, tags: ["tech"] }] }, local).feeds[0].tags).toEqual(["tech", "daily"]);
  });

  it("takes the order from the side that reordered", () => {
    const local = { ...base, feeds: [...base.feeds].reverse() };
    const remote = { ...base, feeds: [...base.feeds, feed("d")] };
    expect(S.merge(base, local, remote).feeds.map((f) => f.url)).toEqual(["c", "b", "a", "d"]);
    expect(S.merge(base, base, remote).feeds.map((f) => f.url)).toEqual(["a", "b", "c", "d"]);
  });

  it("combines both sides on a first sync", () => {
    const local = { ...S.emptyDocument(), feeds: [feed("a"), feed("x")] };
    const remote = { ...S.emptyDocument(), feeds: [feed("a", "Remote"), feed("y")] };
    const merged = S.merge(null, local, remote);
    expect(merged.feeds.map((f) => f.url)).toEqual(["a", "y", "x"]);
    // In both: as the account has it, not as this device had it when it last signed out.
    expect(merged.feeds[0].title).toBe("Remote");
  });

  it("the read articles of a feed removed on another device keep their mark", () => {
    const article = (id: string, read: boolean) => ({ feedUrl: "a", id, title: id, link: null, author: null, html: "", publishedAt: 5, fetchedAt: 5, read, imageUrl: null });
    const lib = { ...emptyLibrary(), feeds: [{ url: "a", title: "a", siteUrl: null, folderId: null, iconUrl: null, renamed: false }], articles: [article("1", true), article("2", false)] };
    const applied = S.apply(lib, S.emptyDocument());
    expect(applied.articles).toEqual([]);
    expect(applied.readElsewhere).toEqual({ [articleKey(lib.articles[0])]: 5 });
  });
});

describe("library", () => {
  const parsed = (ids: string[]) => ({ title: "Feed", siteUrl: null, items: ids.map((id, i) => ({ id, title: id, link: null, author: null, html: "", publishedAt: 100 + i, imageUrl: null })) });
  const lib: Library = mergeFeed(addFeed(emptyLibrary(), newFeed("a", "a")), "a", parsed(["1", "2"]), 1000);

  it("articles read elsewhere arrive read, and a version 2 file's marks are kept for the missing ones", () => {
    const old = S.decode('{"format":"rss-reader-sync","version":2,"feeds":[{"url":"a"}],"read":{"a 1":100,"a 9":5}}')!;
    const applied = S.apply(lib, S.merge(null, S.localDocument(lib), old));
    expect(applied.readElsewhere).toEqual({ "a 9": 5 });
    const later = mergeFeed(applied, "a", parsed(["1", "2", "9"]), 2000);
    expect(later.articles.find((x) => x.id === "9")!.read).toBe(true);
    expect(later.readElsewhere).toEqual({});
  });

  it("applies the merged document and syncing twice changes nothing", () => {
    const merged: S.SyncDocument = { folders: [], feeds: [feed("a", "Feed"), feed("new")], settings: {} };
    const applied = S.apply(lib, merged);
    expect(applied.feeds.map((f) => f.url)).toEqual(["a", "new"]);
    expect(S.hasNewFeeds(lib, merged)).toBe(true);
    const doc = S.localDocument(applied);
    expect(S.apply(applied, S.merge(doc, doc, doc))).toEqual(applied);
  });
});

describe("sync timing", () => {
  it("syncs when never synced, or when the last sync is more than a few seconds ago", () => {
    const now = 1_000_000;
    expect(S.syncDue(null, now)).toBe(true);
    expect(S.syncDue(now, now)).toBe(false);
    expect(S.syncDue(now - S.MIN_GAP_MS + 1, now)).toBe(false);
    expect(S.syncDue(now - S.MIN_GAP_MS, now)).toBe(true);
    expect(S.syncDue(now - S.VISIBLE_INTERVAL_MS, now)).toBe(true);
    expect(S.syncDue(now + 5_000, now)).toBe(true);
  });
});

describe("synced settings", () => {
  it("carry what was imported, in the Android app's text, and drop the scopes from before", () => {
    const record = { at: 5, count: 12, everything: false };
    const values = SS.syncedSettings({ ...settings, imports: { instapaper: record } }, { "services.instapaper.scope": "*", "services.raindrop.imported": "x" });
    expect(Object.keys(values).filter((k) => k.startsWith("services."))).toEqual(["services.instapaper.imported"]);
    expect(values["services.instapaper.imported"]).toBe('{"at":5,"count":12,"everything":false}');
    expect(SS.applySynced(defaultSettings, values).imports.instapaper).toEqual(record);
    expect(SS.applySynced(defaultSettings, { "services.instapaper.imported": "x" })).toEqual(defaultSettings);
    // A record from before #251 had no choice: everything was imported.
    expect(SS.applySynced(defaultSettings, { "services.instapaper.imported": '{"at":5,"count":2,"folders":null,"archive":true}' }).imports.instapaper).toEqual({ at: 5, count: 2, everything: true });
  });

  const settings = {
    ...defaultSettings,
    theme: "dark" as const,
    fullArticles: false,
    showImages: false,
    listView: "large" as const,
    readerStyle: { ...defaultReaderStyle, font: "sans" as const, textSize: 22 },
  };

  it("go into the file and back, and files without them still read", () => {
    const doc = { ...S.emptyDocument(), settings: { theme: "dark", "reader.textSize": "20" } };
    const text = S.encode(doc);
    expect(text).toContain('"version":3');
    expect(S.decode(text)).toEqual({ ...doc, legacyRead: {} });
    expect(S.decode('{"format":"rss-reader-sync","version":1}')!.settings).toEqual({});
    expect(S.decode('{"format":"rss-reader-sync","version":2,"settings":{"theme":"light","bad":5}}')!.settings).toEqual({ theme: "light" });
  });

  it("how it looks goes under web., what it does under articles., and comes back the same", () => {
    const mine = { ...settings, markReadOnScroll: true, alwaysOpenWebsite: true, newsletterUnread: true, hiddenWords: "crypto, apple watch", newsletterSenders: "bozar.be\tBozar\t\t0", readerStyle: { ...settings.readerStyle, spacing: "relaxed" as const, background: "sepia" as const, autoDark: true } };
    const values = SS.syncedSettings(mine);
    expect(values).toEqual({
      "web.theme": "dark",
      "web.reader.font": "sans",
      "web.reader.textSize": "22",
      "web.reader.spacing": "relaxed",
      "web.reader.background": "sepia",
      "web.reader.autoDark": "true",
      "articles.fullArticles": "false",
      "web.showImages": "false",
      "articles.markReadOnScroll": "true",
      "articles.alwaysOpenWebsite": "true",
      "articles.newsletterUnread": "true",
      "web.listView": "large",
      "articles.hiddenWords": "crypto, apple watch",
      "articles.newsletterSenders": "bozar.be\tBozar\t\t0",
      "sharing.recipients": "[]",
    });
    expect(SS.applySynced(defaultSettings, values)).toEqual(mine);
  });

  it("leave the Android app's settings, and names older versions wrote, alone", () => {
    const fromElsewhere = {
      "android.theme": "Light", "android.fullArticles": "true", "android.hiddenWords": "ai", "android.listView": "Small",
      theme: "light", "reader.font": "serif", "reader.textSize": "16", "reader.background": "sepia", showImages: "true", listView: "small",
    };
    expect(SS.applySynced(settings, fromElsewhere)).toEqual(settings);
    // They stay in the file for the Android app.
    expect(SS.syncedSettings(settings, fromElsewhere)["android.theme"]).toBe("Light");
  });

  it("read Load full articles and Mark as read on scroll shared before once, then drop them", () => {
    const before = { [SS.LEGACY_FULL_ARTICLES]: "false", [SS.LEGACY_MARK_READ_ON_SCROLL]: "true" };
    const applied = SS.applySynced(defaultSettings, before);
    expect(applied.fullArticles).toBe(false);
    expect(applied.markReadOnScroll).toBe(true);
    expect(SS.applySynced(defaultSettings, { ...before, [SS.FULL_ARTICLES]: "true" }).fullArticles).toBe(true);
    const saved = SS.syncedSettings(defaultSettings, before);
    expect(SS.LEGACY_FULL_ARTICLES in saved).toBe(false);
    expect(SS.LEGACY_MARK_READ_ON_SCROLL in saved).toBe(false);
  });

  it("share what the app does with the Android app, read from the web's names of before until then", () => {
    const before = { [SS.OWN_FULL_ARTICLES]: "false", [SS.OWN_MARK_READ_ON_SCROLL]: "true", [SS.OWN_HIDDEN_WORDS]: "crypto" };
    const applied = SS.applySynced(defaultSettings, before);
    expect(applied.fullArticles).toBe(false);
    expect(applied.markReadOnScroll).toBe(true);
    expect(applied.hiddenWords).toBe("crypto");
    // The shared names win once there; the phone's words reach the web.
    expect(SS.applySynced(defaultSettings, { ...before, [SS.HIDDEN_WORDS]: "ai" }).hiddenWords).toBe("ai");
    expect(SS.applySynced(defaultSettings, { [SS.ALWAYS_OPEN_WEBSITE]: "true" }).alwaysOpenWebsite).toBe(true);
    // Saving writes only the shared names.
    const saved = SS.syncedSettings(applied, before);
    for (const name of Object.keys(before)) expect(name in saved).toBe(false);
    expect(saved[SS.HIDDEN_WORDS]).toBe("crypto");
  });

  it("keep names the web app doesn't know and ignore bad values", () => {
    const values = SS.syncedSettings(settings, { "android.only": "true", [SS.FULL_ARTICLES]: "true" });
    expect(values["android.only"]).toBe("true");
    expect(values[SS.FULL_ARTICLES]).toBe("false");
    const bad = { [SS.FULL_ARTICLES]: "yes", [SS.MARK_READ_ON_SCROLL]: "1", [SS.THEME]: "purple", [SS.READER_TEXT_SIZE]: "99", [SS.LIST_VIEW]: "Large" };
    expect(SS.applySynced(settings, bad)).toEqual(settings);
  });

  it("carry the Instapaper sign-in only when given, else the file's stays", () => {
    expect(SS.INSTAPAPER_TOKEN in SS.syncedSettings(settings)).toBe(false);
    expect(SS.syncedSettings(settings, {}, "t")[SS.INSTAPAPER_TOKEN]).toBe("t");
    expect(SS.syncedSettings(settings, { [SS.INSTAPAPER_TOKEN]: "t" })[SS.INSTAPAPER_TOKEN]).toBe("t");
    expect(SS.syncedSettings(settings, { [SS.INSTAPAPER_TOKEN]: "t" }, "")[SS.INSTAPAPER_TOKEN]).toBe("");
  });

  it("leave out Unread or All, which is navigation", () => {
    const values = SS.syncedSettings({ ...settings, unreadOnly: false });
    expect("unreadOnly" in values).toBe(false);
    expect(SS.applySynced({ ...settings, unreadOnly: true }, { unreadOnly: "false" }).unreadOnly).toBe(true);
  });

  it("merge per setting; a device without synced settings takes the file's", () => {
    const b = { ...base, settings: { theme: "system", fullArticles: "true", "instapaper.token": "t" } };
    const local = { ...b, settings: { ...b.settings, theme: "dark" } };
    const remote = { ...b, settings: { theme: "light", fullArticles: "false" } };
    expect(S.merge(b, local, remote).settings).toEqual({ theme: "dark", fullArticles: "false" });
    const fresh = { ...base, settings: { theme: "system", listView: "medium" } };
    expect(S.merge(null, fresh, { ...base, settings: { theme: "dark" } }).settings).toEqual({ theme: "dark", listView: "medium" });
  });
});

describe("feed tags (#187)", () => {
  it("go into the file and back, and are left out when there are none", () => {
    const doc: S.SyncDocument = { folders: [], feeds: [{ ...feed("https://a/feed"), tags: ["News"] }, feed("https://b/feed")], settings: {} };
    const text = S.encode(doc);
    expect(text).toContain('"iconUrl":null,"tags":["News"]}');
    expect(text.match(/"tags"/g)).toHaveLength(1);
    expect(S.decode(text)!.feeds).toEqual(doc.feeds);
  });
  it("a feed's tag always mirrors its folder (#186)", () => {
    const lib: Library = {
      ...emptyLibrary(),
      folders: [{ id: "f1", title: "News", icon: "folder" }],
      feeds: [
        { ...newFeed("https://a/feed", "A"), folderId: "f1" },
        { ...newFeed("https://b/feed", "B"), folderId: "f1", tags: ["Old"] },
        newFeed("https://c/feed", "C"),
      ],
    };
    const moved = feedFoldersToTags(lib);
    expect(moved.feeds.map((f) => f.tags)).toEqual([["News"], ["News"], undefined]);
    expect(feedFoldersToTags(moved)).toBe(moved);
    // The folder renamed: the tag follows.
    const renamed = feedFoldersToTags({ ...moved, folders: [{ id: "f1", title: "World", icon: "folder" }] });
    expect(renamed.feeds[0].tags).toEqual(["World"]);
  });
});

describe("Instapaper connected again elsewhere", () => {
  it("wins over this device signing out of the refused one", () => {
    const doc = (token: string): S.SyncDocument => ({ folders: [], feeds: [], settings: { [SS.INSTAPAPER_TOKEN]: token } });
    expect(S.merge(doc("old"), doc(""), doc("new")).settings?.[SS.INSTAPAPER_TOKEN]).toBe("new");
    // Disconnected here, nothing new there: disconnected.
    expect(S.merge(doc("old"), doc(""), doc("old")).settings?.[SS.INSTAPAPER_TOKEN]).toBe("");
  });
});

describe("signing in to an account that has a setting empty", () => {
  const doc = (settings: Record<string, string>) => ({ folders: [], feeds: [], settings });
  const token = JSON.stringify({ token: "t", username: "u" });
  const mine = { [SS.HIDDEN_WORDS]: "spoiler", [SS.NEWSLETTER_SENDERS]: "x", [SS.RECIPIENTS]: '["a@b.example"]', [SS.INSTAPAPER_TOKEN]: token };

  it("keeps what this device has", () => {
    const empty = { [SS.HIDDEN_WORDS]: "", [SS.NEWSLETTER_SENDERS]: "", [SS.RECIPIENTS]: "[]", [SS.INSTAPAPER_TOKEN]: "" };
    expect(S.merge(null, doc(mine), doc(empty)).settings).toEqual(mine);
  });

  it("takes the account's when it has one", () => {
    expect(S.merge(null, doc(mine), doc({ [SS.HIDDEN_WORDS]: "football" })).settings).toEqual({ ...mine, [SS.HIDDEN_WORDS]: "football" });
  });

  it("follows the account once in sync: emptied elsewhere is emptied here", () => {
    expect(S.merge(doc(mine), doc(mine), doc({ ...mine, [SS.HIDDEN_WORDS]: "" })).settings[SS.HIDDEN_WORDS]).toBe("");
  });
});

describe("the question whether to import from Instapaper", () => {
  const name = SS.importName("instapaper");
  const record = '{"at":1,"count":2,"everything":true}';
  const base = { [SS.INSTAPAPER_TOKEN]: "old", [name]: record };

  it("comes back after disconnecting: the import before it is forgotten in the account too", () => {
    expect(SS.syncedSettings(defaultSettings, base, "")).not.toHaveProperty(name);
    expect(SS.syncedSettings(defaultSettings, base, "new")).not.toHaveProperty(name);
    expect(SS.applySynced(defaultSettings, { ...base, [SS.INSTAPAPER_TOKEN]: "" }).imports).toEqual({});
  });

  it("isn't asked again while the connection stays", () => {
    expect(SS.syncedSettings(defaultSettings, base, "old")[name]).toBe(record);
    expect(SS.syncedSettings(defaultSettings, base)[name]).toBe(record);
    expect(SS.applySynced(defaultSettings, base).imports.instapaper.at).toBe(1);
  });
  it("isn't answered by another device's import of the connection before", () => {
    const old = SS.applySynced(defaultSettings, base);
    expect(SS.applySynced(old, { [SS.INSTAPAPER_TOKEN]: "new" }, true).imports).toEqual({});
    expect(SS.applySynced(old, { [SS.INSTAPAPER_TOKEN]: "new", [name]: record }, true).imports.instapaper.at).toBe(1);
  });
});

describe("a save that arrived while its answer got lost", () => {
  const doc = (title: string, folderId: string | null): S.SyncDocument => ({ folders: base.folders, feeds: [{ ...feed("https://a.example/feed", title, folderId), renamed: true }], settings: {} });

  it("can be undone after another device changed something else of the same feed", async () => {
    let server = { version: 1, text: S.encode(doc("T1", "f1")) };
    let base: S.SyncBase = { version: 1, text: server.text };
    let local = doc("T2", "f1");
    let lose = true;
    const target = {
      read: async (k: number | null) => (k === server.version ? { kind: "unchanged" as const, version: k } : { kind: "document" as const, ...server }),
      write: async (b: number, text: string) => {
        if (b !== server.version) return { kind: "conflict" as const, ...server };
        server = { version: b + 1, text };
        if (lose) throw new Error("lost");
        return { kind: "saved" as const, version: server.version };
      },
    };
    const mergeIn = (b: S.SyncDocument | null, r: S.SyncDocument | null) => (r ? (local = S.merge(b, local, r)) : local);
    await S.syncRound(target, base, mergeIn, async (b) => void (base = b)).catch(() => 0);
    lose = false;
    server = { version: server.version + 1, text: S.encode(doc("T2", "f2")) }; // B moves the feed
    local = { ...local, feeds: local.feeds.map((f) => ({ ...f, title: "T1" })) }; // A undoes its rename
    base = await S.syncRound(target, base, mergeIn, async (b) => void (base = b));
    expect(S.decode(server.text)!.feeds[0]).toMatchObject({ title: "T1", folderId: "f2" });
  });
});
