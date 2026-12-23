import { escapeHtml } from "./html";
import { feedKey, normalizeUrl } from "./discovery";
import { replaceHtmlEntities } from "./feedParser";
import { isNewsletterFeed } from "./newsletterAddresses";
import { addFeed, addFolder, newFeed, type Library } from "./library";

export interface OpmlEntry {
  url: string;
  title: string;
  folder: string | null;
}

/**
 * Without the characters XML has no place for (a feed's name can hold one): a single one makes the whole
 * file unreadable. Left out when writing, and when reading a file that has them.
 */
export const xmlText = (text: string) => text.replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "");

/** An attribute whose name may be written in other capitals (xmlurl). */
const named = (el: Element, name: string) => el.getAttribute(name) ?? Array.from(el.attributes).find((a) => a.name.toLowerCase() === name.toLowerCase())?.value;

/** Reads the feeds of an OPML file, with the folder (the nearest outline around it that isn't a feed, as on Android) each is in. */
export function parseOpml(text: string): OpmlEntry[] {
  const parse = (xml: string) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    return doc.getElementsByTagName("parsererror").length > 0 ? null : doc.documentElement;
  };
  const clean = xmlText(text).trimStart();
  // Hand-made files: HTML's entities, and a "&" that belongs to a name or an address.
  const root = parse(clean) ?? parse(replaceHtmlEntities(clean.replace(/&(?!(?:[a-z][a-z0-9]{1,31}|#\d{1,7}|#x[0-9a-f]{1,6});)/gi, "&amp;")));
  if (root?.localName.toLowerCase() !== "opml") return [];
  const body = Array.from(root.children).find((c) => c.localName.toLowerCase() === "body") ?? root;
  const entries: OpmlEntry[] = [];
  const walk = (el: Element, folder: string | null) => {
    for (const outline of Array.from(el.children).filter((c) => c.localName.toLowerCase() === "outline")) {
      const written = named(outline, "xmlUrl")?.trim();
      // As when adding a feed: only https loads (http:// and feed:// addresses become it).
      const url = written ? normalizeUrl(written) : null;
      const title = (named(outline, "title")?.trim() || named(outline, "text")?.trim()) ?? "";
      if (url) entries.push({ url, title, folder });
      // Feeds can also be inside another feed's outline: they are in the folder that one is in.
      walk(outline, written ? folder : title || null);
    }
  };
  walk(body, null);
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.url) && seen.add(e.url));
}

/**
 * The feeds and tags as an OPML file. Without the Newsletters feeds: whoever has such an address
 * can read the newsletters, and the file is made to be handed on.
 */
export function writeOpml(title: string, lib: Library): string {
  const own = lib.feeds.filter((f) => !isNewsletterFeed(f.url));
  const line = (f: { url: string; title: string }, indent: string) =>
    `${indent}<outline type="rss" text="${escapeHtml(f.title)}" title="${escapeHtml(f.title)}" xmlUrl="${escapeHtml(f.url)}"/>`;
  const parts = [`<?xml version="1.0" encoding="UTF-8"?>`, `<opml version="2.0">`, `  <head><title>${escapeHtml(title)}</title></head>`, `  <body>`];
  for (const folder of lib.folders) {
    const feeds = own.filter((f) => f.folderId === folder.id);
    parts.push(`    <outline text="${escapeHtml(folder.title)}" title="${escapeHtml(folder.title)}">`);
    feeds.forEach((f) => parts.push(line(f, "      ")));
    parts.push(`    </outline>`);
  }
  own.filter((f) => !f.folderId).forEach((f) => parts.push(line(f, "    ")));
  parts.push(`  </body>`, `</opml>`, "");
  return xmlText(parts.join("\n"));
}

/** Adds the entries' feeds and folders (matched by title). Returns the library and how many feeds were new. */
export function importOpml(lib: Library, entries: OpmlEntry[], newId: () => string): [Library, number] {
  let out = lib;
  let added = 0;
  const known = new Set(lib.feeds.map((f) => feedKey(f.url)));
  for (const e of entries) {
    const key = feedKey(e.url);
    if (known.has(key)) continue;
    known.add(key);
    let folderId: string | null = null;
    if (e.folder) {
      const existing = out.folders.find((f) => f.title.toLowerCase() === e.folder!.toLowerCase());
      folderId = existing?.id ?? newId();
      if (!existing) out = addFolder(out, { id: folderId, title: e.folder, icon: "folder" });
    }
    // Its name in the file may be one the user gave: it stays, as after renaming the feed here.
    out = addFeed(out, { ...newFeed(e.url, e.title), folderId, renamed: !!e.title && e.title !== e.url });
    added++;
  }
  return [out, added];
}
