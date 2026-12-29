/**
 * Takes the usual email chrome out of a newsletter's HTML before it is shown (2026-11-15): a "View
 * in browser" link near the top, hidden preheader text, and spacer pictures. Only for articles of a
 * Newsletters feed, never for ordinary RSS articles. Conservative: what is not clearly chrome stays.
 * The same rules as the Android app's `EmailCleanup.kt`.
 */

// These stop at the next "<" or the next "<a", so an email that repeats an unclosed tag thousands of
// times can't make them start over from every one (which froze the page).
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?![a-zA-Z0-9])([^<>]*)>/g;
const ANCHOR = /<a\b[^<>]*>((?:(?!<a\b)[\s\S])*?)<\/a\s*>/gi;
const IMAGE = /<img\b[^<>]*>/gi;
const STYLE_ATTR = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const SRC_ATTR = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const ANY_TAG = /<[^<>]*>/g;
const RICH_INNER = /<(?:img|a|table)\b/i;
const SPACES = /\s+/g;
const INVISIBLE = /[\u200B-\u200D\u00A0\u2060]/g;

/** Elements whose hiding is judged; others (tables, lists, links) are left alone. */
const HIDEABLE = new Set(["div", "span", "p", "td", "center", "font"]);

/** How much text a weakly hidden element may hold and still count as a preheader. */
const PREHEADER_MAX = 500;

/** And with its tags and invisible filler at most this much HTML. */
const PREHEADER_SOURCE_MAX = 50_000;

/** A "view in browser" link counts when at most this much text comes before it. */
const TOP_TEXT = 400;

/** Longest link text read as a "view in browser" link. */
const LINK_MAX = 80;

const WEAK_HIDDEN = /(?:^|;)(?:max-height:0(?:px)?|opacity:0|font-size:0(?:px)?|mso-hide:all)(?:;|$)/;
/** Hidden by more than its letters' size: mail builders also set that to 0 around columns, which then set their own. */
const WEAK_HIDDEN_OTHERWISE = /(?:^|;)(?:max-height:0(?:px)?|opacity:0|mso-hide:all)(?:;|$)/;
const OWN_SIZE = /font-size\s*:\s*0*(?:\.0*)?[1-9]/i;
const PIXEL_STYLE = /(?:^|;)(?:width|height):[01](?:px)?(?:;|$)/;
const SPACER_NAME = /(?:^|\/)(?:spacer|space|blank|transparent|clear|shim|1x1|pixel|px)[a-z0-9_.-]*\.(?:gif|png)(?:\?|#|$)/;

/** Whole link texts (lower case, trimmed) that mean "view this email in your browser". */
const VIEW_ONLINE_PARTS = [
  String.raw`(?:view|read|open|see|show|display)(?: (?:this|the|our|my))?(?: (?:email|e-mail|newsletter|message|mail|version|post|issue))?` +
    String.raw` (?:online|on the web|as a web ?page|in (?:your |a |the |my )?(?:web )?browser|in browser)`,
  String.raw`(?:view|see|open) (?:the |our )?(?:web|online|browser) version`,
  String.raw`(?:web|online|browser) version`,
  String.raw`click here to (?:view|read|open|see) (?:this |the )?(?:email |e-mail |newsletter |message )?(?:online|in (?:your |a |the )?browser)`,
  String.raw`bekijk(?: (?:deze|de|dit))?(?: (?:e-?mail|nieuwsbrief|mail|bericht))? (?:online|in (?:je|uw|de) browser|in browser)`,
  String.raw`(?:online|in (?:je|uw|de) browser) (?:bekijken|lezen|openen)`,
  String.raw`(?:lees|open) (?:online|in (?:je|uw|de) browser)`,
  String.raw`(?:bekijk (?:de )?)?(?:online|web|browser) ?versie`,
  String.raw`(?:voir|lire|afficher|ouvrir)(?: (?:ce|cet|cette|le|la|l'))?(?: (?:mail|e-?mail|message|newsletter|courriel|version))? ` +
    String.raw`(?:en ligne|dans (?:votre |le |un )?navigateur|sur (?:le |votre )?(?:web|navigateur))`,
  String.raw`version (?:en ligne|web)`,
  String.raw`(?:im|in (?:ihrem|deinem|einem)) browser (?:ansehen|anzeigen|öffnen|lesen)`,
  String.raw`(?:diese )?(?:e-?mail|nachricht|newsletter) (?:im|in (?:ihrem|deinem)) browser (?:ansehen|anzeigen|öffnen)`,
  String.raw`online (?:ansehen|lesen|anzeigen)`,
  String.raw`(?:browser|web|online)-?version`,
  String.raw`(?:ver|leer|abrir)(?: (?:este|esta|el|la|nuestro))?(?: (?:correo|mensaje|email|e-mail|boletín|newsletter|versión))? ` +
    String.raw`(?:en línea|online|en (?:el |tu |su |un )?(?:navegador|explorador))`,
  String.raw`versión (?:web|en línea|online)`,
  String.raw`(?:visualizza|vedi|leggi|apri)(?: (?:questa|questo|la|il))?(?: (?:email|e-mail|mail|newsletter|messaggio|versione))? ` +
    String.raw`(?:online|in linea|(?:nel|sul|nel tuo|sul tuo) browser|sul web)`,
  String.raw`versione (?:online|web)`,
];
const VIEW_ONLINE = new RegExp("^(?:" + VIEW_ONLINE_PARTS.join("|") + ")$");

/** Words that lead into a "view in browser" link, taken away with it when they stand right before it. */
const LEAD_IN = new RegExp(
  String.raw`(?:having trouble (?:viewing|reading|seeing) this (?:email|e-mail|message|newsletter)|trouble (?:viewing|reading|seeing) this (?:email|e-mail|message|newsletter)|` +
    String.raw`can['’]?t see this (?:email|e-mail|message|newsletter)(?: properly| correctly)?|is this (?:email|e-mail|message) not displaying (?:properly|correctly)|` +
    String.raw`problemen met (?:het )?(?:bekijken|weergeven|lezen) van (?:deze|dit) (?:e-?mail|bericht|nieuwsbrief)|` +
    String.raw`wordt (?:deze|dit) (?:e-?mail|bericht|nieuwsbrief) niet (?:goed|correct) weergegeven)[?:.!,]?\s*(?:-|–|—)?\s*$`,
  "i",
);

/** The longest such words, with room to spare. */
const LEAD_IN_MAX = 200;

const TRIMMED = "<>›»«→←-–—|.:!()[]•·";

function normalize(style: string): string {
  return style.toLowerCase().replace(/\s+/g, "").replace(/!important/g, "");
}

/** True when an inline style gives a picture a width or height of 0 or 1 pixel: a tracking pixel or spacer. */
export function isPixelStyle(style: string | null | undefined): boolean {
  return style != null && PIXEL_STYLE.test(normalize(style));
}

function styleOf(attrs: string): string | null {
  const m = STYLE_ATTR.exec(attrs);
  return m ? normalize(m[1] ?? m[2] ?? "") : null;
}

function textLength(html: string): number {
  return html.replace(ANY_TAG, "").replace(SPACES, " ").trim().length;
}

/** The newsletter's HTML without the email chrome. */
export function cleanEmail(html: string): string {
  return removeSpacers(removeViewInBrowser(removeHidden(html)));
}

/** For each opening tag the place in `tokens` of the closing tag that balances it, or -1. */
function endsOf(tokens: RegExpExecArray[]): number[] {
  const ends = tokens.map(() => -1);
  const open = new Map<string, number[]>();
  tokens.forEach((t, i) => {
    if (t[0].endsWith("/>")) return;
    const name = t[2].toLowerCase();
    const same = open.get(name) ?? [];
    open.set(name, same);
    if (t[1] === "") return void same.push(i);
    const start = same.pop();
    if (start !== undefined) ends[start] = i;
  });
  return ends;
}

/** Hidden preheader text: elements hidden by their inline style, with what is in them. */
export function removeHidden(html: string): string {
  const tokens = Array.from(html.matchAll(TAG));
  const ends = endsOf(tokens);
  let out = "";
  let copied = 0;
  let i = 0;
  while (i < tokens.length) {
    const open = tokens[i];
    const name = open[2].toLowerCase();
    // A picture hidden by itself: only there to be loaded.
    if (open[1] === "" && name === "img" && styleOf(open[3])?.includes("display:none")) {
      out += html.substring(copied, open.index!);
      copied = open.index! + open[0].length;
      i++;
      continue;
    }
    const style = open[1] === "" && HIDEABLE.has(name) && !open[0].endsWith("/>") ? styleOf(open[3]) : null;
    const strong = style !== null && style.includes("display:none");
    const weak = style !== null && WEAK_HIDDEN.test(style);
    if (!strong && !weak) {
      i++;
      continue;
    }
    // Its end: the closing tag of the same name that balances this one; none, and it stays.
    const j = ends[i];
    // Hidden another way than "display:none", it is short: what is longer needs no reading.
    if (j < 0 || (!strong && tokens[j].index! - open.index! > PREHEADER_SOURCE_MAX)) {
      i++;
      continue;
    }
    const start = open.index! + open[0].length;
    const inner = html.substring(start, tokens[j].index!);
    // Display none is hidden for sure; the other signs also hide a wrapper around pictures, so they only count for plain text.
    if (!strong && (RICH_INNER.test(inner) || textLength(inner) > PREHEADER_MAX || (!WEAK_HIDDEN_OTHERWISE.test(style!) && OWN_SIZE.test(inner)))) {
      i++;
      continue;
    }
    out += html.substring(copied, open.index!);
    copied = tokens[j].index! + tokens[j][0].length;
    i = j + 1;
  }
  return out + html.substring(copied);
}

function linkText(inner: string): string {
  const text = inner
    .replace(ANY_TAG, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/g, "’")
    .replace(INVISIBLE, " ")
    .replace(SPACES, " ")
    .trim();
  let a = 0;
  let b = text.length;
  const trimmed = (c: string) => TRIMMED.includes(c) || /\s/.test(c);
  while (a < b && trimmed(text[a])) a++;
  while (b > a && trimmed(text[b - 1])) b--;
  return text.substring(a, b).toLowerCase();
}

/** `html` with head, styles and comments blanked out, at the same length. One without an end stays. */
function blankSkipped(html: string): string {
  // Only A to Z: "İ" becomes two characters, and every place after it would be off by one.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const start = /<head\b|<style\b|<!--/g;
  const without = new Set<string>();
  let out = "";
  let copied = 0;
  for (let m = start.exec(lower); m; m = start.exec(lower)) {
    const end = m[0] === "<!--" ? "-->" : `</${m[0].slice(1)}`;
    if (without.has(end)) continue;
    let at = lower.indexOf(end, m.index + m[0].length);
    if (at >= 0 && end !== "-->") at = lower.indexOf(">", at);
    if (at < 0) {
      without.add(end);
      continue;
    }
    const after = at + (end === "-->" ? end.length : 1);
    out += html.substring(copied, m.index) + " ".repeat(after - m.index);
    copied = after;
    start.lastIndex = after;
  }
  return out + html.substring(copied);
}

/** A "View in browser" link (and "Having trouble viewing this email?" right before it) near the top. */
export function removeViewInBrowser(html: string): string {
  // The same text with head, styles and comments blanked out, to measure how far down a link is.
  const scan = blankSkipped(html);
  const found: RegExpExecArray[] = [];
  for (const m of scan.matchAll(ANCHOR)) {
    const label = linkText(m[1]);
    if (label.length > LINK_MAX || !VIEW_ONLINE.test(label)) continue;
    // The links after this one are even further down.
    if (textLength(scan.substring(0, m.index)) > TOP_TEXT) break;
    found.push(m);
  }
  if (found.length === 0) return html;
  let out = "";
  let copied = 0;
  for (const m of found) {
    let start = m.index!;
    const before = html.substring(copied, start);
    const textStart = before.lastIndexOf(">") + 1;
    // Only the end of the text: looking at all of a long one, every run of spaces in it again, froze the page.
    const text = before.substring(textStart).trimEnd();
    const from = Math.max(0, text.length - LEAD_IN_MAX);
    const lead = LEAD_IN.exec(text.substring(from));
    if (lead) start = copied + textStart + from + lead.index;
    out += html.substring(copied, start);
    copied = m.index! + m[0].length;
  }
  return out + html.substring(copied);
}

/** Spacer pictures: one named like spacer.gif, or sized 0 or 1 pixel in its style. */
export function removeSpacers(html: string): string {
  return html.replace(IMAGE, (text) => {
    const srcMatch = SRC_ATTR.exec(text);
    const src = (srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? "") : "").toLowerCase();
    const styleMatch = STYLE_ATTR.exec(text);
    const style = styleMatch ? (styleMatch[1] ?? styleMatch[2] ?? "") : null;
    return isPixelStyle(style) || SPACER_NAME.test(src) ? "" : text;
  });
}

/** A cell with more text than this holds a piece of the email: that table is its layout. */
const LONGEST_CELL = 500;
const DEEPEST_TABLE = 50;
const TABLE_PARTS = "table, thead, tbody, tfoot, tr, colgroup, col";
const CELLS = "td, th, caption";
const NOT_IN_DATA = "table, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre";
/** Cells with at most this much text and nothing but text in them (a menu) go on one line, as on Android. */
const LONGEST_ON_A_LINE = 100;
const BLOCK = "p, div, section, article, aside, header, footer, nav, main, address, details, li, dt, dd, h1, h2, h3, h4, h5, h6, ul, ol, dl, blockquote, pre, figure, table, hr, center";

/**
 * Emails are laid out with tables in tables, which the reader would show as boxes in boxes. Their cells become
 * paragraphs, one under the other, or a line when they are only words; a table with data stays one.
 */
export function withoutLayoutTables(root: DocumentFragment) {
  const tables = Array.from(root.querySelectorAll("table"));
  const depths = new Map<Element, number>();
  for (const table of tables) {
    const depth = (depths.get(table.parentElement?.closest("table") ?? table) ?? 0) + 1;
    // No real email: every level moves all that is in it.
    if (depth > DEEPEST_TABLE) return;
    depths.set(table, depth);
  }
  // Only a table keeps a link in a link apart from the one around it.
  const linkInLink = (table: Element) => table.querySelector("a") !== null && table.closest("a") !== null;
  const layout = new Set(tables.filter((table) => !hasData(table) && !linkInLink(table)));
  const inLayout = (part: Element) => {
    const table = part.closest("table");
    return table === null || layout.has(table);
  };
  // Looked up first: taking one table apart changes in which table the parts of the next one are.
  const cells = Array.from(root.querySelectorAll(CELLS)).filter(inLayout);
  const parts = Array.from(root.querySelectorAll(TABLE_PARTS)).filter(inLayout);
  const ofRows = new Map<Element, Element[]>();
  for (const cell of cells) {
    const row = cell.parentElement;
    if (row?.localName !== "tr") continue;
    const same = ofRows.get(row);
    if (same) same.push(cell);
    else ofRows.set(row, [cell]);
  }
  const written = new Set<Element>();
  for (const [row, all] of ofRows) {
    const filled = all.filter((cell) => cell.textContent?.trim());
    if (filled.length < 2 || all.some((cell) => cell.querySelector(`img, svg, math, audio, video, .embed, ${BLOCK}`)) || filled.some((cell) => cell.textContent!.trim().length > LONGEST_ON_A_LINE)) continue;
    const line = row.ownerDocument.createElement("p");
    for (const [i, cell] of filled.entries()) line.append(i > 0 ? " · " : "", contentsOf(cell));
    row.replaceChildren(line);
    for (const cell of all) written.add(cell);
  }
  for (const cell of cells) {
    if (written.has(cell)) continue;
    const block = cell.ownerDocument.createElement(cell.querySelector(BLOCK) ? "div" : "p");
    const direction = cell.getAttribute("dir");
    if (direction) block.setAttribute("dir", direction);
    block.append(contentsOf(cell));
    if (block.textContent?.trim() || block.querySelector("*")) cell.replaceWith(block);
    else cell.remove();
  }
  for (const part of parts) part.replaceWith(contentsOf(part));
}

/** What is in `element`, taken out of it. */
function contentsOf(element: Element): DocumentFragment {
  const contents = element.ownerDocument.createDocumentFragment();
  while (element.firstChild) contents.append(element.firstChild);
  return contents;
}

/** Whether `table` compares things: at least two rows with text in several cells, no parts of a text in it, and pictures only when its columns have names. */
function hasData(table: Element): boolean {
  if (table.getAttribute("role") === "presentation" || table.querySelector(NOT_IN_DATA)) return false;
  const cells = Array.from(table.querySelectorAll("td, th"));
  if (cells.some((cell) => (cell.textContent ?? "").length > LONGEST_CELL)) return false;
  const rows = Array.from(table.querySelectorAll("tr")).filter((row) => Array.from(row.children).filter((cell) => cell.textContent?.trim()).length > 1);
  return rows.length > 1 && (table.querySelector("th") !== null || !table.querySelector("img"));
}
