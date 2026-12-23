/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

// The extension's part inside the page (extension/bridge.js), run with stand-ins for the page and `chrome`.
const source = readFileSync(resolve(__dirname, "../../extension/bridge.js"), "utf8");

it("answers and steps aside when the extension was updated while the page was open", () => {
  const sent: unknown[] = [];
  let listener: (event: unknown) => void = () => {};
  const window = { location: { origin: "https://app.example" }, postMessage: (m: unknown) => sent.push(m), addEventListener: (_: string, l: typeof listener) => (listener = l) };
  const document = { documentElement: { dataset: {} as Record<string, string> } };
  const chrome = {
    runtime: {
      getManifest: () => ({ version: "1.2.3" }),
      sendMessage: () => {
        throw new Error("Extension context invalidated.");
      },
    },
  };
  new Function("window", "document", "chrome", source)(window, document, chrome);
  expect(document.documentElement.dataset.contentExtension).toBe("1.2.3");
  listener({ source: window, origin: "https://app.example", data: { source: "content-web", type: "fetch", id: "1", url: "https://example.com/" } });
  expect(sent.at(-1)).toEqual({ source: "content-extension", type: "fetched", id: "1", ok: false, problem: "offline" });
  expect(document.documentElement.dataset.contentExtension).toBeUndefined();
});
