import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("French punctuation never starts a line", () => {
  const text = readFileSync("src/lib/i18n.ts", "utf8");
  const start = text.indexOf("const fr: Pack");
  const french = text.slice(start, text.indexOf("\n};", start));
  expect(french.length).toBeGreaterThan(1000);
  expect(french.match(/.{0,20} [?!:;»](?=[\s"`<.)]).{0,20}|.{0,20}« .{0,20}/g) ?? []).toEqual([]);
});
