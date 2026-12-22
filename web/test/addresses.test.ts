import { expect, it } from "vitest";
import { webLink } from "../src/lib/feedParser";

const files = import.meta.glob<string>("../../testdata/addresses.txt", { eager: true, query: "?raw", import: "default" });

/** testdata/addresses.txt holds for both apps: the phone has its own code for this (WebAddress.kt). */
it("writes addresses as the phone does", () => {
  const lines = Object.values(files)[0].split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  expect(lines.length).toBeGreaterThan(20);
  for (const line of lines) {
    const [base, link, expected] = line.split(" | ");
    expect(webLink(base, link), line).toBe(expected === "-" ? null : expected);
  }
});
