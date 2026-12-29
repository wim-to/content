/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The extension's fetching part is a plain script (extension/background.js). It is run here with a
// stand-in for `chrome`, to check which addresses it agrees to fetch with the browser's cookies.
const source = readFileSync(resolve(__dirname, "../../extension/background.js"), "utf8");
const listener = () => ({ addListener: () => {} });
const chrome = { runtime: { onMessage: listener(), onInstalled: listener() }, contextMenus: { onClicked: listener() } };
const { allowed, load } = new Function("chrome", "fetch", `${source}\nreturn { allowed, load };`)(chrome, async () => {
  throw new Error("no fetch expected");
}) as { allowed: (url: string) => boolean; load: (url: string) => Promise<{ ok: boolean; problem?: string }> };

describe("the extension's fetch", () => {
  it("takes https pages on the public web", () => {
    expect(allowed("https://example.com/article?id=1")).toBe(true);
    expect(allowed("https://news.example.co.uk:443/a")).toBe(true);
  });

  it("refuses what a feed could use to reach this computer or network", () => {
    for (const url of [
      "http://example.com/",
      "https://localhost/admin",
      "https://localhost./admin",
      "https://printer.local/",
      "https://wiki.internal/",
      "https://192.168.1.1/",
      "https://[::1]/",
      "https://intranet/",
      "https://example.com:8443/",
      "https://user:pass@example.com/",
      "file:///etc/passwd",
      "not an address",
    ]) {
      expect(allowed(url), url).toBe(false);
    }
  });

  it("doesn't fetch a refused address", async () => {
    expect(await load("https://192.168.1.1/")).toEqual({ ok: false, problem: "notAllowed" });
  });

  it("stops at 10 MB instead of taking in all of a huge file", async () => {
    const megabyte = new Uint8Array(1024 * 1024);
    const answer = (most: number) => {
      let sent = 0;
      const body = new ReadableStream<Uint8Array>({ pull: (to) => (sent++ < most ? to.enqueue(megabyte) : to.close()) });
      const own = new Function("chrome", "fetch", `${source}\nreturn load;`)(chrome, async () => new Response(body)) as typeof load;
      return own("https://example.com/a").then((result) => ({ ...result, sent }));
    };
    expect(await answer(3)).toMatchObject({ ok: true });
    const huge = await answer(500);
    expect(huge).toMatchObject({ ok: false, problem: "tooLarge" });
    expect(huge.sent).toBeLessThan(20);
  });
});
