/** Loads feeds and pages through the Cloudflare Worker (worker/), because browsers block most of them otherwise. */

import { PROXY_URL } from "./config";
import { extensionPresent, fetchViaExtension } from "./extension";

/** "blocked": the site refuses the feed loader (a bot check or a block of data centers). "busy": the feed loader itself takes no more for a moment. */
export type FetchProblem = "offline" | "notFound" | "server" | "tooLarge" | "blocked" | "busy";

export class FetchError extends Error {
  readonly kind: FetchProblem;

  constructor(kind: FetchProblem) {
    super(kind);
    this.kind = kind;
  }
}

export interface Fetched {
  text: string;
  url: string;
}

/**
 * Loads `url`; `page` asks for an article page as a browser would. With the browser extension
 * installed (#168), an article page comes from the user's own browser (their sign-ins included),
 * and a feed the feed loader is refused comes that way too; otherwise through the Worker.
 * An http address is loaded over https, as on Android: the feed loader only takes those.
 */
export async function fetchViaProxy(address: string, page = false): Promise<Fetched> {
  const url = address.trim().replace(/^http:\/\//i, "https://");
  if (page && extensionPresent()) {
    const own = await fromExtension(url);
    if (own) return own;
  }
  try {
    return await fromWorker(url, page);
  } catch (e) {
    if (!page && e instanceof FetchError && e.kind === "blocked" && extensionPresent()) {
      const own = await fromExtension(url);
      if (own) return own;
    }
    throw e;
  }
}

/** The page from the extension, or null when it couldn't (the Worker is asked then). */
async function fromExtension(url: string): Promise<Fetched | null> {
  try {
    const answer = await fetchViaExtension(url);
    return { text: decodeText(answer.bytes, answer.contentType), url: answer.url };
  } catch {
    return null;
  }
}

/** The feed loader gives up on a site well before this; a connection that died without a word would hold up every later refresh. */
const TIMEOUT_MS = 90_000;

/** Loads `url` through the Worker. */
async function fromWorker(url: string, page: boolean): Promise<Fetched> {
  let response: Response;
  try {
    response = await fetch(`${PROXY_URL}/?url=${encodeURIComponent(url)}${page ? "&kind=page" : ""}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new FetchError("offline");
  }
  if (response.status === 404) throw new FetchError("notFound");
  if (response.status === 403) throw new FetchError("blocked");
  if (response.status === 413) throw new FetchError("tooLarge");
  if (response.status === 429) throw new FetchError("busy");
  if (!response.ok) throw new FetchError("server");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    // Cut off halfway.
    throw new FetchError("offline");
  }
  return { text: decodeText(bytes, response.headers.get("Content-Type") ?? ""), url: response.headers.get("X-Final-Url") ?? url };
}

/** The byte order mark a UTF-16 text begins with: what its declaration says can't be read before that. */
const utf16 = (bytes: Uint8Array): string | null => (bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null);

const WESTERN = new Set(["iso-8859-1", "latin1", "us-ascii", "ascii", "windows-1252"]);

function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Whether the letters beyond ASCII are UTF-8 but for a broken one here and there. */
function mostlyUtf8(bytes: Uint8Array): boolean {
  const text = new TextDecoder("utf-8").decode(bytes);
  const broken = text.match(/\ufffd/g)?.length ?? 0;
  return broken === 0 || broken < (text.match(/[^\0-\x7f]/g)?.length ?? 0) - broken;
}

/** Decodes with the charset from the header, the XML declaration or the HTML meta tag, else UTF-8. */
export function decodeText(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 4096));
  const declared =
    // Readable here and still saying UTF-16: it was saved as something else than it says.
    /<\?xml[^>]*encoding=["']((?!utf-16)[\w-]+)["']/i.exec(head)?.[1] ?? /<meta[^>]+charset=["']?((?!utf-16)[\w-]+)/i.exec(head)?.[1];
  let charset =
    utf16(bytes) ??
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    declared ??
    "utf-8";
  // Called UTF-8 while it isn't: a file that names another charset knows better.
  if (/^utf-?8$/i.test(charset) && declared && !mostlyUtf8(bytes)) charset = declared;
  // Many servers say latin1 of everything. A file that is UTF-8, and doesn't say anything else itself, is UTF-8.
  if (WESTERN.has(charset.toLowerCase()) && /^utf-?8$/i.test(declared ?? "utf-8") && isUtf8(bytes)) charset = "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
