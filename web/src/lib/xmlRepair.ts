/**
 * Feeds and OPML files that aren't quite XML, which a browser refuses whole over one character. Tried
 * only after the file as it is (as Android's XmlRepair.kt).
 */

/**
 * Without the characters XML has no place for (a feed's name can hold one): a single one makes the whole
 * file unreadable. Left out when writing, and when reading a file that has them.
 */
export const xmlText = (text: string) => text.replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "");

/** [text] with [change] made to everything but CDATA and comments, which stay as they are. */
export function outsideCdata(text: string, change: (part: string) => string): string {
  let out = "";
  let from = 0;
  const copied = /<!--|<!\[CDATA\[/g;
  while (from < text.length) {
    copied.lastIndex = from;
    const next = copied.exec(text);
    if (!next) return out + change(text.slice(from));
    out += change(text.slice(from, next.index));
    const closing = text.indexOf(next[0] === "<!--" ? "-->" : "]]>", next.index + 4);
    const end = closing < 0 ? text.length : closing + 3;
    out += text.slice(next.index, end);
    from = end;
  }
  return out;
}

/** Without forbidden characters, also those written as a number; an emoji written as its two halves whole; a "&" on its own as text. */
export function repairedXml(text: string): string {
  const numbers = xmlText(text)
    .replace(/&#(x[0-9a-f]{4}|\d{5});&#(x[0-9a-f]{4}|\d{5});/gi, (both, first: string, second: string) => {
      const [high, low] = [codeOf(first), codeOf(second)];
      return high >= 0xd800 && high < 0xdc00 && low >= 0xdc00 && low < 0xe000 ? `&#${(high - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000};` : both;
    })
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, number: string) => (allowed(codeOf(number)) ? whole : ""));
  return outsideCdata(numbers, (part) => part.replace(/&(?!(?:[a-z][a-z0-9]{1,31}|#\d{1,7}|#x[0-9a-f]{1,6});)/gi, "&amp;"));
}

const codeOf = (number: string) => (/^x/i.test(number) ? parseInt(number.slice(1), 16) : parseInt(number, 10));
const allowed = (code: number) => code <= 0x10ffff && xmlText(String.fromCodePoint(code)) !== "" && !(code >= 0xd800 && code < 0xe000);

/** How far into a file the feed may start: past a warning of the site's own software. */
const LATEST_START = 5_000;
const MOST_PREFIXES = 100;

/** Prefixes feeds use without saying what they are. */
const NAMESPACES: Record<string, string> = {
  atom: "http://www.w3.org/2005/Atom",
  content: "http://purl.org/rss/1.0/modules/content/",
  dc: "http://purl.org/dc/elements/1.1/",
  itunes: "http://www.itunes.com/dtds/podcast-1.0.dtd",
  media: "http://search.yahoo.com/mrss/",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
};

/** The feed in [text] without what is around it, every prefix it uses declared. Null when there is none. */
export function onlyFeed(text: string): string | null {
  const root = /<(rss|feed|(?:[a-z][\w-]*:)?RDF)(?=[\s>])/i.exec(text.slice(0, LATEST_START));
  if (!root) return null;
  const last = text.lastIndexOf(`</${root[1]}`);
  const end = last < 0 ? -1 : text.indexOf(">", last);
  const feed = text.slice(root.index, end < 0 ? undefined : end + 1);
  const opening = feed.slice(0, Math.max(0, feed.indexOf(">")));
  const used = new Set(Array.from(feed.matchAll(/[<\s]([a-z][\w-]{0,30}):[a-z]/gi), (m) => m[1]));
  const missing = Array.from(used).slice(0, MOST_PREFIXES).filter((prefix) => !/^xml/i.test(prefix) && !new RegExp(`xmlns:${prefix}\\s*=`).test(opening));
  const declared = missing.map((prefix) => ` xmlns:${prefix}="${NAMESPACES[prefix.toLowerCase()] ?? `urn:${prefix}`}"`).join("");
  return feed.slice(0, root[0].length) + declared + feed.slice(root[0].length);
}
