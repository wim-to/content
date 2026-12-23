import { describe, expect, it, vi } from "vitest";
import { keepPlace, positionOf, progressChanged, progressToStore, scrollFor, takePlace } from "../src/lib/readingProgress";

describe("reading progress of a saved article, as on Android", () => {
  it("is the share of the text scrolled past", () => {
    expect(positionOf(0, 3000, 1000)).toBe(0);
    expect(positionOf(1000, 3000, 1000)).toBe(0.5);
    expect(positionOf(2000, 3000, 1000)).toBe(1);
    expect(positionOf(2500, 3000, 1000)).toBe(1);
    expect(positionOf(0, 800, 1000)).toBeNull();
  });

  it("scrolls back to it on opening, unless barely begun or finished", () => {
    expect(scrollFor(0.5, 3000, 1000)).toBe(1000);
    expect(scrollFor(0.01, 3000, 1000)).toBeNull();
    expect(scrollFor(0.99, 3000, 1000)).toBeNull();
    expect(scrollFor(0.5, 800, 1000)).toBeNull();
  });

  it("stores a change of a hundredth or more", () => {
    expect(progressChanged(0.5, 0.505)).toBe(false);
    expect(progressChanged(0.5, 0.52)).toBe(true);
  });

  it("stores nothing for an article left where it was opened", () => {
    expect(progressToStore(0.2, 0.2)).toBeNull();
    expect(progressToStore(0.2, 0.4)).toBe(0.4);
    expect(progressToStore(null, 0.4)).toBe(0.4);
    expect(progressToStore(0.2, null)).toBeNull();
  });
});

describe("the place in an article when the page is reloaded", () => {
  it("is there once, for that article only", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    keepPlace("a", 0.4, 0.1);
    expect(takePlace("b", 0.1)).toBeNull();
    keepPlace("a", 0.4, 0.1);
    expect(takePlace("a", 0.1)).toBe(0.4);
    expect(takePlace("a", 0.1)).toBeNull();
    // Read further on another device meanwhile.
    keepPlace("a", 0.4, 0.1);
    expect(takePlace("a", 0.8)).toBeNull();
    kept.set("content.place", '["a", 7, 0]');
    expect(takePlace("a", 0)).toBeNull();
    kept.set("content.place", "{");
    expect(takePlace("a", 0)).toBeNull();
    vi.unstubAllGlobals();
  });
});
