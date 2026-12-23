import { expect, it } from "vitest";
import { feedKey } from "../src/lib/discovery";
import { parseOpml } from "../src/lib/opml";

const files = import.meta.glob<string>("../../testdata/feed-addresses.txt", { eager: true, query: "?raw", import: "default" });

/** testdata/feed-addresses.txt holds for both apps: the phone has its own code for this (FeedDiscovery.kt). */
it("knows the same feed by its address as the phone does", () => {
  const lines = Object.values(files)[0].split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  expect(lines.length).toBeGreaterThan(10);
  for (const line of lines) {
    const [one, two, expected] = line.split(" | ");
    expect(feedKey(one) === feedKey(two) ? "same" : "other", line).toBe(expected);
  }
});

it("reads a file of feeds without a body", () => {
  const file = '<opml version="1.0"><outline text="News"><outline type="rss" text="A" xmlUrl="https://a.example/feed"/></outline></opml>';
  expect(parseOpml(file)).toEqual([{ url: "https://a.example/feed", title: "A", folder: "News" }]);
});
