import { describe, expect, it } from "vitest";
import headers from "../public/_headers?raw";
import { PROXY_URL } from "../src/lib/config";

/** The policy the web app is served with (public/_headers), as directive → sources. */
function policy(): Map<string, string[]> {
  const line = headers.split("\n").find((l) => l.trim().startsWith("Content-Security-Policy:"));
  const directives = new Map<string, string[]>();
  for (const part of (line ?? "").replace(/^\s*Content-Security-Policy:/, "").split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives.set(name, sources);
  }
  return directives;
}

describe("the web app's Content-Security-Policy", () => {
  const csp = policy();

  it("runs only the app's own scripts", () => {
    expect(csp.get("default-src")).toEqual(["'none'"]);
    expect(csp.get("script-src")).toEqual(["'self'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("lets the app reach the feed loader, also for live updates", () => {
    const loader = new URL(PROXY_URL);
    expect(csp.get("connect-src")).toContain(loader.origin);
    expect(csp.get("connect-src")).toContain(`wss://${loader.host}`);
  });

  it("lets articles show pictures, sound, video and players from any https site", () => {
    expect(csp.get("img-src")).toContain("https:");
    // The app's own icons, also where it is served without https (a local preview).
    expect(csp.get("img-src")).toContain("'self'");
    expect(csp.get("media-src")).toContain("https:");
    expect(csp.get("frame-src")).toContain("https:");
  });

  it("never allows plain http or everything", () => {
    for (const sources of csp.values()) {
      expect(sources).not.toContain("*");
      expect(sources).not.toContain("http:");
      expect(sources).not.toContain("'unsafe-eval'");
    }
  });
});
