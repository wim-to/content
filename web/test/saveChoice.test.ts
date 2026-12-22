import { describe, expect, it } from "vitest";
import { itemOf, putItem } from "../src/lib/items";
import { emptyLibrary, type Library } from "../src/lib/library";
import { applyChoice, choiceOf, emptyChoice, newFolder, isArchived, places, saveNew, tagChoices, tagsLabel, undoSave, withArchived, withoutTopic, withTag, withTopicRenamed, withTyped } from "../src/lib/saveChoice";
import { archiveItem, folderOf, isIn, saveLink } from "../src/lib/saved";

function sample(): Library {
  let lib = saveLink(emptyLibrary(), "https://a.example/1", null, 1)[0];
  lib = saveLink(lib, "https://a.example/2", null, 2, "Work")[0];
  lib = saveLink(lib, "https://a.example/3", null, 3)[0];
  return archiveItem(lib, "a.example/3", true);
}

describe("the save and Organise sheet (#143)", () => {
  it("starts where the item is, with what it has", () => {
    const lib = sample();
    expect(choiceOf(itemOf(lib, "a.example/1")!).place).toEqual({ kind: "toread" });
    expect(choiceOf(itemOf(lib, "a.example/2")!).place).toEqual({ kind: "folder", name: "Work" });
    expect(choiceOf(itemOf(lib, "a.example/3")!).place).toEqual({ kind: "archive" });
  });

  it("offers To read and Archive first, then the folders and a folder being made", () => {
    const folders = ["Brussels", "Research"];
    const names = (ps: ReturnType<typeof places>) => ps.map((p) => (p.kind === "folder" ? p.name : p.kind));
    expect(names(places(folders, { kind: "toread" }))).toEqual(["toread", "archive", "Brussels", "Research"]);
    expect(names(places(folders, { kind: "folder", name: "Later" }))).toEqual(["toread", "archive", "Brussels", "Research", "Later"]);
    expect(places(folders, { kind: "folder", name: "research" })).toHaveLength(4);
  });

  it("joins a new folder with the folder of that name, and ignores a blank one", () => {
    expect(newFolder(" research ", ["Research"])).toEqual({ kind: "folder", name: "Research" });
    expect(newFolder("Later ", ["Research"])).toEqual({ kind: "folder", name: "Later" });
    expect(newFolder("  ", [])).toBeNull();
  });

  it("lands a new save in To read, a folder or the Archive, with its like, tags and note", () => {
    const [, a] = saveNew(emptyLibrary(), "https://b.example/1", "B", 10, emptyChoice);
    expect(isIn(a!, { kind: "toread" })).toBe(true);
    const [, b] = saveNew(emptyLibrary(), "https://b.example/1", null, 10, { ...emptyChoice, place: { kind: "folder", name: "Work" }, liked: true, tags: ["x"], note: " A note " });
    expect(b).toMatchObject({ folder: "Work", liked: true, tags: ["x"], note: "A note" });
    const [, c] = saveNew(emptyLibrary(), "https://b.example/1", null, 10, { ...emptyChoice, place: { kind: "archive" } });
    expect(c?.readingList?.state).toBe("archived");
    expect(saveNew(emptyLibrary(), "not a link", null, 10, emptyChoice)[1]).toBeNull();
  });

  it("organises a saved item, and changes nothing when nothing changed", () => {
    const lib = sample();
    expect(applyChoice(lib, "a.example/2", choiceOf(itemOf(lib, "a.example/2")!))).toBe(lib);
    const moved = applyChoice(lib, "a.example/2", { ...emptyChoice, place: { kind: "folder", name: "Later" }, liked: true, tags: ["a", "A", " b "], note: " Mine " });
    expect(itemOf(moved, "a.example/2")).toMatchObject({ folder: "Later", liked: true, tags: ["a", "b"], note: "Mine" });
    const back = applyChoice(lib, "a.example/3", emptyChoice);
    expect(isIn(itemOf(back, "a.example/3")!, { kind: "toread" })).toBe(true);
    const archived = applyChoice(lib, "a.example/2", { ...choiceOf(itemOf(lib, "a.example/2")!), place: { kind: "archive" } });
    expect(folderOf(itemOf(archived, "a.example/2")!)).toBeNull();
    expect(applyChoice(lib, "gone.example", emptyChoice)).toBe(lib);
  });
});

describe("To read or Archive in the sheet", () => {
  it("moves it in or out of the Archive, and an old folder stays", () => {
    expect(isArchived(emptyChoice)).toBe(false);
    expect(isArchived(withArchived(emptyChoice, true))).toBe(true);
    expect(withArchived({ ...emptyChoice, place: { kind: "archive" } }, false).place).toEqual({ kind: "toread" });
    const inFolder = { ...emptyChoice, place: { kind: "folder" as const, name: "Research" } };
    expect(withArchived(inFolder, false)).toBe(inFolder);
  });

  it("keeps the like, topics and note and saves into the Archive", () => {
    const choice = { ...emptyChoice, liked: true, tags: ["ai"], note: "Mine" };
    expect(withArchived(choice, true)).toEqual({ ...choice, place: { kind: "archive" } });
    const [lib, item] = saveNew(emptyLibrary(), "https://b.example/1", null, 10, withArchived(choice, true));
    expect(item?.readingList?.state).toBe("archived");
    expect(itemOf(lib, "b.example/1")?.tags).toEqual(["ai"]);
    // Just saved from the reader, then Save to Archive: the article moves to the Archive.
    const moved = applyChoice(sample(), "a.example/1", withArchived(choiceOf(itemOf(sample(), "a.example/1")!), true));
    expect(itemOf(moved, "a.example/1")?.readingList?.state).toBe("archived");
  });
});

describe("the reader's Tags menu (#156)", () => {
  it("turns a tag on and off, case ignored", () => {
    const choice = { ...emptyChoice, tags: ["News"] };
    expect(withTag(choice, " Brussels ").tags).toEqual(["News", "Brussels"]);
    expect(withTag(choice, "news").tags).toEqual([]);
    expect(withTag(choice, "  ")).toBe(choice);
  });
  it("offers every tag in a steady order, a new one last", () => {
    const all = ["ai", "News"];
    expect(tagChoices(all, [])).toEqual(["ai", "News"]);
    // Turning one on doesn't move it; a tag made in the sheet comes last, once.
    expect(tagChoices(all, ["news"])).toEqual(["ai", "News"]);
    expect(tagChoices(all, ["Brussels", "AI"])).toEqual(["ai", "News", "Brussels"]);
  });
  it("shows the tags, else Liked, else nothing", () => {
    expect(tagsLabel({ ...emptyChoice, liked: true, tags: ["News", "Brussels"] }, "Liked")).toBe("News, Brussels");
    expect(tagsLabel({ ...emptyChoice, liked: true }, "Liked")).toBe("Liked");
    expect(tagsLabel(emptyChoice, "Liked")).toBeNull();
  });
});

describe("Remove right after saving", () => {
  it("takes the save back: gone when new, as it was when saved before", () => {
    const lib = sample();
    const [added, item] = saveLink(lib, "https://b.example/new", "New", 5);
    expect(itemOf(undoSave(added, item!.key, { before: null, made: item }), item!.key)).toBeUndefined();
    const before = itemOf(lib, "a.example/3")!;
    const [again, made] = saveLink(lib, "https://a.example/3", null, 9);
    expect(itemOf(undoSave(again, "a.example/3", { before, made }), "a.example/3")).toEqual(before);
  });
});

describe("Remove right after saving, when another device's changes came in meanwhile", () => {
  it("keeps the article when it turns out to be there already, with all it has", () => {
    const [added, made] = saveLink(sample(), "https://b.example/new", "New", 5);
    const synced = putItem(added, { ...made!, createdAt: 1, note: "Long thoughts", tags: ["ai"] });
    expect(undoSave(synced, made!.key, { before: null, made })).toBe(synced);
  });

  it("puts back only what the save changed", () => {
    const lib = archiveItem(saveLink(sample(), "https://b.example/new", "New", 5)[0], "b.example/new", true);
    const before = itemOf(lib, "b.example/new")!;
    const [again, made] = saveLink(lib, "https://b.example/new", null, 9);
    const synced = putItem(again, { ...made!, note: "From the phone", tags: ["ai"] });
    expect(itemOf(undoSave(synced, before.key, { before, made }), before.key)).toMatchObject({ readingList: { state: "archived" }, note: "From the phone", tags: ["ai"] });
  });

  it("still goes when only the page's own title came in", () => {
    const [added, made] = saveLink(sample(), "https://b.example/new", null, 5);
    const titled = putItem(added, { ...made!, title: "The title" });
    expect(itemOf(undoSave(titled, made!.key, { before: null, made }), made!.key)).toBeUndefined();
    const begun = putItem(added, { ...made!, progress: 0.4 });
    expect(itemOf(undoSave(begun, made!.key, { before: null, made }), made!.key)).toBeUndefined();
  });
});

describe("Save with text still typed", () => {
  it("takes a folder and a tag being typed", () => {
    const choice = { ...emptyChoice, tags: ["News"] };
    const typed = withTyped(choice, " work ", "Brussels", ["Work"]);
    expect(typed.place).toEqual({ kind: "folder", name: "Work" });
    expect(typed.tags).toEqual(["News", "Brussels"]);
    expect(withTyped(choice, "", "news", [])).toBe(choice);
  });
});

describe("topics edited in the sheet (#314)", () => {
  it("follow on the sheet's choice", () => {
    const choice = { ...emptyChoice, tags: ["Tech", "News"] };
    expect(withTopicRenamed(choice, "tech", "Gadgets").tags).toEqual(["Gadgets", "News"]);
    // Renamed to a topic it has already: one tag.
    expect(withTopicRenamed(choice, "Tech", "news").tags).toEqual(["News"]);
    expect(withTopicRenamed(choice, "Recipes", "Food")).toBe(choice);
    expect(withoutTopic(choice, "TECH").tags).toEqual(["News"]);
    expect(withoutTopic(choice, "Recipes")).toBe(choice);
  });

  it("writes only what was changed in the sheet: another device's change meanwhile stays", () => {
    const opened = choiceOf(itemOf(sample(), "a.example/1")!);
    const meanwhile = applyChoice(sample(), "a.example/1", { ...opened, liked: true, tags: ["there"], note: "Theirs" });
    const item = itemOf(applyChoice(meanwhile, "a.example/1", { ...opened, tags: ["here"] }, opened), "a.example/1")!;
    expect(item).toMatchObject({ liked: true, note: "Theirs" });
    expect([...item.tags].sort()).toEqual(["here", "there"]);
  });
});
