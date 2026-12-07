import { describe, expect, it } from "vitest";
import { isFuller, resolveText, upgradeText } from "../src/lib/sharedText";

function account() {
  const texts = new Map<string, string>();
  let offline = false;
  let extracted = 0;
  const open = (key: string, page: string | null = "<p>This browser's text</p>", saved = true) =>
    resolveText(
      saved,
      async () => {
        if (offline) throw new Error("offline");
        return texts.get(key) ?? null;
      },
      async () => {
        extracted++;
        return page;
      },
      async (html) => {
        if (offline) throw new Error("offline");
        if (!texts.has(key)) texts.set(key, html);
        return texts.get(key)!;
      },
    );
  return { texts, open, goOffline: () => (offline = true), extractions: () => extracted };
}

describe("one text per saved article (sharedText.ts)", () => {
  it("stores the first device's text, and every device shows that one", async () => {
    const a = account();
    expect(await a.open("x", "<p>Phone</p>")).toBe("<p>Phone</p>");
    const before = a.extractions();
    expect(await a.open("x", "<p>Web</p>")).toBe("<p>Phone</p>");
    expect(a.extractions()).toBe(before);
  });

  it("shows this browser's own text when the account can't be reached", async () => {
    const a = account();
    a.goOffline();
    expect(await a.open("y")).toBe("<p>This browser's text</p>");
    expect(a.texts.size).toBe(0);
  });

  it("doesn't store articles that aren't saved, or pages without an article", async () => {
    const a = account();
    expect(await a.open("z", "<p>Feed only</p>", false)).toBe("<p>Feed only</p>");
    expect(await a.open("w", null)).toBeNull();
    expect(a.texts.size).toBe(0);
  });
});

describe("upgradeText", () => {
  const whole = `<p>${"The whole article, loaded with the sign-in. ".repeat(20)}</p>`;
  const preview = "<p>The first lines, then a paywall.</p>";

  it("replaces a preview with the whole article loaded with the user's sign-ins, never the other way round (#467, #468)", async () => {
    const texts = new Map<string, string>([["a", preview]]);
    let offline = false;
    const upgrade = (key: string, own: string) =>
      upgradeText(
        own,
        async () => {
          if (offline) throw new Error("offline");
          return texts.get(key) ?? null;
        },
        async (html) => {
          texts.set(key, html);
          return true;
        },
      );
    expect(await upgrade("a", whole)).toBe(true);
    expect(texts.get("a")).toBe(whole);
    expect(await upgrade("a", preview)).toBe(false);
    expect(await upgrade("a", whole.replace(/article/g, "story"))).toBe(false);
    expect(texts.get("a")).toBe(whole);
    expect(await upgrade("b", "<p>Short</p>")).toBe(true);
    offline = true;
    texts.set("c", preview);
    expect(await upgrade("c", whole)).toBe(false);
    expect(texts.get("c")).toBe(preview);
  });

  it("counts clearly more text as fuller, not more markup", () => {
    expect(isFuller("<p>x</p>", null)).toBe(true);
    expect(isFuller(whole, preview)).toBe(true);
    expect(isFuller(`<div class="${"x".repeat(5000)}">Short</div>`, "<p>Preview text</p>")).toBe(false);
    expect(isFuller(`<p>${"word ".repeat(110)}</p>`, `<p>${"word ".repeat(100)}</p>`)).toBe(false);
  });
});
