/**
 * Finds the article in a web page and returns it as simple HTML (paragraphs, headings, lists,
 * quotes, links, text styles, pictures and embedded videos), the way "reader view" in browsers
 * does. Finding the article is Defuddle (https://github.com/kepano/defuddle) as it is; the page only
 * loses what Defuddle can't handle before it (`prepared`). This only keeps what the reader can show (the tags
 * below, absolute links, known video players). The Android app runs this same code (bundled from
 * src/android/), so both apps show the same article. The sample pages in /testdata/articles are
 * checked here.
 */

import { chosenSource, largestFromSrcset, parseSrcset, shortSrcset } from "./srcset";
import Defuddle from "defuddle";
import { embedFor, frameAddress, postQuotesToFrames } from "./embeds";
import { escapeHtml, toPlainText } from "./html";
import { isEmoji, isSameImage } from "./pixels";
import { FIELDSET, shallow } from "./shallow";

/** Below this many characters of text the page is not treated as an article. */
export const MIN_TEXT_LENGTH = 250;

/** Levels of a page that are read: far more than any real page has, and finding the article takes time for each. */
const DEEPEST = 120;

/** Tags kept in the result; other elements are replaced by their content. */
const KEPT_TAGS = new Set([
  "p", "br", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code",
  "em", "i", "strong", "b", "u", "s", "sub", "sup", "a", "hr", "dl", "dt", "dd",
  "figure", "figcaption", "img", "iframe", "video", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
]);
const TABLE_TAGS = new Set(["table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td"]);
/** Numbers these tags keep: a list that starts further on, a cell over several columns. */
const NUMBERS: Record<string, string[]> = { ol: ["start"], li: ["value"], td: ["colspan", "rowspan"], th: ["colspan", "rowspan"] };
/** A cell with more text than this holds a piece of the page: that table is its layout. */
const LONGEST_CELL = 500;
/** Defuddle compares every picture with the ones before it: thousands of them would take minutes. */
const MOST_PICTURES = 1000;

/**
 * What the reader can't show (scripts, drawings, form fields, players without a link), wherever
 * Defuddle leaves them. Everything else Defuddle keeps is shown (#251: no other choices).
 */
const DROPPED_TAGS = new Set(["script", "style", "noscript", "template", "svg", "canvas", "textarea", "select", "input", "button", "object", "audio"]);

/** Services whose every iframe is worth a card in the reader, next to the players it knows (embeds.ts); other iframes are usually ads or widgets. */
const KNOWN_EMBEDS =
  /^https?:\/\/(?:[^/?#@]+\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|twitter\.com|x\.com|instagram\.com|spotify\.com|soundcloud\.com|codepen\.io|dailymotion\.com|dai\.ly|tiktok\.com|bsky\.app|embed\.music\.apple\.com|embed\.podcasts\.apple\.com|bandcamp\.com)(?:[:/?#]|$)/i;

/** The article of `html` (downloaded from `pageUrl`) as simple HTML, or null when none is found. */
export function extractArticle(html: string, pageUrl: string): string | null {
  if (!html.trim()) return null;
  let content: string | undefined;
  try {
    // Only the page itself: no site-specific lookups on other servers.
    content = new Defuddle(prepared(new DOMParser().parseFromString(shallow(html, DEEPEST), "text/html")), { url: pageUrl, useAsync: false }).parse().content;
  } catch {
    // A page Defuddle can't handle has no article for the reader.
    return null;
  }
  if (!content) return null;
  const result = introsAsParagraphs(serialize(new DOMParser().parseFromString(`<body>${shallow(content, DEEPEST)}</body>`, "text/html").body, pageUrl).trim()).replace(MARKS, "").replaceAll(JOINER, "\u200D");
  return toPlainText(result).length < MIN_TEXT_LENGTH ? null : result;
}

/** The page without what Defuddle takes very long over or throws away with a word in it. */
function prepared(page: Document): Document {
  for (const audio of Array.from(page.querySelectorAll("audio"))) audio.remove();
  for (const name of ["srcset", "data-srcset", "data-lazy-srcset"]) {
    for (const element of Array.from(page.querySelectorAll(`[${name}]`))) {
      const short = shortSrcset(element.getAttribute(name)!);
      if (short === null) element.removeAttribute(name);
      else element.setAttribute(name, short);
    }
  }
  // Lines with nothing between them are one; Defuddle takes very long over thousands.
  for (const line of Array.from(page.querySelectorAll("hr"))) {
    let next = line.nextSibling;
    if (next?.nodeType === Node.TEXT_NODE && !next.textContent!.trim()) next = next.nextSibling;
    if (next?.nodeName === "HR") line.remove();
  }
  // For Defuddle they are what the page wrote again, but not with thousands of things in one: that takes a browser very long.
  for (const field of Array.from(page.querySelectorAll(`[${FIELDSET}]`))) {
    if (field.childNodes.length > MOST_IN_FIELDSET) continue;
    const set = page.createElement("fieldset");
    set.append(...Array.from(field.childNodes));
    field.replaceWith(set);
  }
  // What Defuddle leaves out with the picture's own words in it: buttons, and a line break between two words.
  for (const button of Array.from(page.querySelectorAll("button"))) {
    if (button.closest("h1, h2, h3, h4, h5, h6")) button.replaceWith(...Array.from(button.childNodes));
    else if (isQuestion(button)) {
      const title = page.createElement("p");
      const strong = page.createElement("strong");
      strong.append(...Array.from(button.childNodes));
      title.append(strong);
      button.replaceWith(title);
    }
  }
  for (const line of Array.from(page.querySelectorAll("h1 br, h2 br, h3 br, h4 br, h5 br, h6 br"))) line.before(" ");
  for (const spare of Array.from(page.querySelectorAll("noscript"))) withoutSpare(spare);
  splitSlowText(page);
  for (const img of Array.from(page.querySelectorAll("img"))) if (isEmoji(img)) img.replaceWith(img.getAttribute("alt") ?? "");
  for (const img of Array.from(page.querySelectorAll("img")).slice(MOST_PICTURES)) img.remove();
  // Hundreds of fields take Defuddle long, and none is part of an article (forms and buttons: shallow.ts).
  for (const field of Array.from(page.querySelectorAll('input:not([type="checkbox" i]), select, textarea')).slice(MOST_FIELDS)) field.remove();
  // Defuddle removes one that is loaded only once you scroll to it: it has no address yet.
  for (const frame of Array.from(page.querySelectorAll("iframe"))) {
    const address = frameAddress(frame);
    if (address) frame.setAttribute("src", address);
  }
  // A list to tick off: Defuddle takes a label for a form's, with the ingredient in it.
  const labels = new Map(Array.from(page.querySelectorAll("li label[for]"), (label) => [label.getAttribute("for")!, label]));
  for (const box of Array.from(page.querySelectorAll('input[type="checkbox" i]'))) {
    // Around it, or beside it (written so to give the box a look of its own): then only in a list, as a menu opens with such a box too.
    const label = box.closest("label") ?? besideBox(box, labels);
    box.remove();
    label?.replaceWith(...Array.from(label.childNodes));
  }
  // Ghost's cards for a link, which Defuddle takes for a bookmark button.
  for (const icon of Array.from(page.querySelectorAll(".kg-bookmark-icon"))) icon.remove();
  for (const site of Array.from(page.querySelectorAll(".kg-bookmark-publisher, .kg-bookmark-author"))) site.before(" ");
  for (const card of Array.from(page.querySelectorAll('[class*="kg-bookmark"]'))) card.removeAttribute("class");
  showPosts(page);
  // A wiki hides its formula behind a picture of it.
  for (const math of Array.from(page.querySelectorAll(".mwe-math-element math"))) math.closest(".mwe-math-element")!.replaceWith(math);
  // Code with an element for each line: they would run together. The inner ones first: a line ends once.
  for (const line of Array.from(page.querySelectorAll('pre div, pre li, pre tr, pre span[style*="display:block" i], pre span[style*="display: block" i]')).reverse()) {
    const next = line.nextSibling;
    const last = line.lastChild;
    // A line break at its end does nothing in a browser, but is one here.
    if (last?.nodeName === "BR" && last.previousSibling) continue;
    if (!line.textContent!.endsWith("\n") && !(next?.nodeType === Node.TEXT_NODE && /^\s*\n/.test(next.textContent!))) line.append("\n");
  }
  // A list of short lines is taken for one of the page's own, and all of the code goes with it.
  for (const list of Array.from(page.querySelectorAll("pre ol, pre ul, pre li")).reverse()) list.replaceWith(...Array.from(list.childNodes));
  // A table of one column is taken apart, and the texts of its cells would run together.
  for (const table of Array.from(page.querySelectorAll("table"))) {
    const rows = Array.from(table.rows);
    if (table.closest("pre") || rows.some((row) => row.cells.length > 1)) continue;
    for (const cell of rows.flatMap((row) => Array.from(row.cells))) {
      if (!cell.textContent!.trim() || Array.from(cell.children).some((child) => BLOCKS.test(child.localName))) continue;
      const line = page.createElement("p");
      line.append(...Array.from(cell.childNodes));
      cell.append(line);
    }
  }
  // A picture whose addresses are only with its versions.
  for (const img of Array.from(page.querySelectorAll("picture > img:not([src], [srcset], [data-src], [data-srcset], [data-lazy-src])"))) {
    const versions = img.parentElement!.querySelector("source[srcset], source[data-srcset]");
    if (versions) img.setAttribute("srcset", versions.getAttribute("srcset") || versions.getAttribute("data-srcset")!);
  }
  const prose = proseOf(page);
  keepParts(page, prose);
  keepAfterBoilerplate(page, prose);
  keepLastSection(prose);
  keepSpaces(page);
  // What comes before the first of the text (author, date, share buttons) is the page's own.
  // In the order of the page: asking of every list whether it comes after a paragraph takes seconds with thousands of them.
  let inText = false;
  for (const part of Array.from(page.querySelectorAll("p, ul, ol, dl"))) {
    if (part.localName !== "p") {
      if (inText && isShortList(part)) itemsOf(part).at(-1)!.append(KEEP);
    } else if (!inText) inText = (part.textContent ?? "").trim().length > SHORT_LINE && !part.closest(PAGE_PARTS);
  }
  return page;
}

/** The label with words that belongs to a box in a list: beside it, or in `byName`, the labels in lists by what they are for. */
const besideBox = (box: Element, byName: Map<string, Element>): Element | undefined => {
  const item = box.closest("li");
  return item ? [byName.get(box.id), box.nextElementSibling, box.previousElementSibling].find((label) => label?.localName === "label" && label.closest("li") === item && /[\p{L}\p{N}]/u.test(label.textContent ?? "")) ?? undefined : undefined;
};

/** A button that opens an answer or a part of the article: its words are that part's title. */
const isQuestion = (button: Element) =>
  button.hasAttribute("aria-expanded") &&
  !button.closest(`form, ${PAGE_PARTS}`) &&
  (/\?\s*$/.test(button.textContent ?? "") ||
    // Not "Expand all", which stands with all of them.
    (button.parentElement!.querySelectorAll("[aria-expanded]").length === 1 && /accordion|faq/i.test(`${button.getAttribute("class") ?? ""} ${button.parentElement!.getAttribute("class") ?? ""}`)));

/**
 * A picture that a `<noscript>` right after or before it has again, for browsers without scripts, comes once: that
 * one, as the other may be a tiny blurred version until the page's script puts the real one there. As Android's
 * ArticleBlocks.withoutSpares.
 */
function withoutSpare(spare: Element) {
  const pictures = spare.querySelectorAll("img");
  if (pictures.length !== 1 || spare.querySelector("iframe, video") || spare.textContent!.trim()) return;
  const own = pictureOf(pictures[0]!);
  if (!own) return;
  for (const side of ["previousSibling", "nextSibling"] as const) {
    let beside = spare[side];
    while (beside && (beside.nodeType === Node.COMMENT_NODE || (beside.nodeType === Node.TEXT_NODE && !beside.textContent!.trim()))) beside = beside[side];
    if (!(beside instanceof Element) || !/^(?:img|picture)$/.test(beside.localName)) continue;
    const shown = beside.localName === "img" ? beside : beside.querySelector("img");
    const address = shown && pictureOf(shown);
    if (!address || !isSameImage(address, own)) continue;
    // A <picture> has its versions beside the picture.
    const versions = [shown, ...Array.from(beside.querySelectorAll("source"))].some((el) => ["srcset", "data-srcset"].some((name) => usable(largestFromSrcset(el.getAttribute(name)) ?? "")));
    if (!versions && address !== own) {
      for (const name of ["alt", "width", "height"]) if (!pictures[0]!.getAttribute(name) && shown.getAttribute(name)) pictures[0]!.setAttribute(name, shown.getAttribute(name)!);
      beside.replaceWith(pictures[0]!.closest("picture") ?? pictures[0]!);
    }
    spare.remove();
    return;
  }
}

const usable = (address: string) => (address && !/^\s*data:/i.test(address) ? address : null);
const pictureOf = (img: Element) => chosenSource(img, usable);

/**
 * Text that Defuddle takes quadratic time over gets a sign in it, taken out again after it: a number of thousands
 * of digits, and dates past the first hundreds (it looks up each in the whole text, to see whether it stands before
 * the article: a list or table with a date in every row).
 */
function splitSlowText(page: Document) {
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  let dates = 0;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (/^(?:script|style)$/.test(node.parentElement!.localName)) continue;
    const before = node.data;
    let text = before.length > LONGEST_NUMBER ? before.replace(LONG_NUMBER, `$&${SPLIT}`) : before;
    if (DATED.test(text) && ++dates > MOST_DATES) text = text.replace(MONTH, `$1${SPLIT}`).replace(YEAR_FIRST, `$1${SPLIT}`);
    if (text !== before) node.data = text;
  }
}

const SPLIT = "\uE001";
const LONGEST_NUMBER = 200;
const LONG_NUMBER = /\d{200}/g;
const MOST_DATES = 300;
const DATED = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,10}\s+\d|\d(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d{4}[-/]\d/i;
const MONTH = /(j(?=an|un|ul)|f(?=eb)|m(?=ar|ay)|a(?=pr|ug)|s(?=ep)|o(?=ct)|n(?=ov)|d(?=ec))/gi;
const YEAR_FIRST = /(\d{3})(?=\d[-/]\d)/g;

/** Paragraphs long enough to be the article's own text, and the elements they are in. */
function proseOf(page: Document): Prose {
  const paragraphs = Array.from(page.querySelectorAll("p, div")).filter((p) => p.localName === "p" || isLine(p)).filter((p) => (p.textContent ?? "").trim().length > LONG_PARAGRAPH && !p.closest(PAGE_PARTS) && !isLink(p));
  return { paragraphs: new Set(paragraphs), holders: new Set(paragraphs.map((p) => p.parentElement!)) };
}
/** Whether a `<div>` is a paragraph (Blogger writes them so). */
const isLine = (div: Element) => Array.from(div.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()) && !Array.from(div.children).some((child) => BLOCKS.test(child.localName));
interface Prose {
  paragraphs: Set<Element>;
  holders: Set<Element>;
}
const LONG_PARAGRAPH = 80;

/**
 * Lines Defuddle takes for the end of the article ("© 2024 …" under a photo, "Originally published in 1962, the
 * novel …"): it removes everything after them. With the article's text going on after one, it gets a sign in it.
 */
function keepAfterBoilerplate(page: Document, prose: Prose) {
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  const lines: Text[] = [];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (node.data.length < LONGEST_LINE && (ENDING.test(node.data) || PLACEHOLDER.test(node.data))) lines.push(node);
  }
  for (const line of lines.slice(0, MOST_LINES)) {
    if (!inProse(line.parentElement!, prose)) continue;
    const parent = line.parentElement!;
    // A widget's own word, standing between the paragraphs; in one, or in a list or table, it is the article's.
    if (PLACEHOLDER.test(line.data)) line.data = /^(?:div|section|span)$/.test(parent.localName) && !parent.closest(IN_TEXT) ? " " : line.data.replace(/\S/, `${SPLIT}$&`);
    else line.data = line.data.replace(ENDING, (words) => words.replace(/\S/, `${SPLIT}$&`)).replace(/comment policy/i, (words) => words.replace(" ", ` ${SPLIT}`));
  }
}
const ENDING = /^\s*(?:this (?:article|story|piece)\s|a version of this\s|originally\s|any re-?use\s|©|affiliate links|thank you for\s)|\bread our comment policy\b/i;
const PLACEHOLDER = /^\s*(?:loading\.{3}|comments|leave a (?:comment|reply))\s*$/i;
const IN_TEXT = "p, li, dt, dd, td, th, h1, h2, h3, h4, h5, h6, a, pre, code, figcaption, blockquote, em, i, strong, b";
/** Defuddle looks at up to 50 words. */
const LONGEST_LINE = 1_000;
const MOST_LINES = 200;

/** Whether the article's text is on both sides of `element`: paragraphs beside it, or beside what it is in, or in more of the same element. */
function inProse(element: Element, prose: Prose): boolean {
  for (let at: Element | null = element; at && at.localName !== "body"; at = at.parentElement) {
    const before = proseBeside(at, "previousElementSibling", prose);
    if (!before) continue;
    const after = proseBeside(at, "nextElementSibling", prose);
    if (after && (after.localName === "p" || (after.localName === before.localName && after.className === before.className))) return true;
  }
  return false;
}

function proseBeside(element: Element, side: "previousElementSibling" | "nextElementSibling", prose: Prose): Element | null {
  let left = MOST_BESIDE;
  for (let beside = element[side]; beside && left > 0; beside = beside[side], left--) {
    if (prose.paragraphs.has(beside) || (prose.holders.has(beside) && /^(?:div|section)$/.test(beside.localName))) return beside;
  }
  return null;
}
const MOST_BESIDE = 50;

/**
 * A last heading with a line or two under it is taken for an invitation to subscribe, and a short paragraph before
 * "Related posts" for one too: words to be taken out again make them long enough.
 */
function keepLastSection(prose: Prose) {
  for (const parent of prose.holders) {
    const children = Array.from(parent.children);
    for (const title of children.filter(isHeading).slice(-MOST_LAST)) {
      const before = title.previousElementSibling;
      if (before && /^(?:p|ul|ol|dl|blockquote|table)$/.test(before.localName) && proseBeside(title, "previousElementSibling", prose)) lengthen(before, before.textContent!);
    }
    const heading = children.slice(-MOST_LAST).filter(isHeading).at(-1);
    if (!heading || END_HEADING.test(heading.textContent!.trim()) || !proseBeside(heading, "previousElementSibling", prose)) continue;
    let last: Element | null = null;
    let words = heading.textContent ?? "";
    for (let next = heading.nextElementSibling; next; next = next.nextElementSibling) {
      words += ` ${next.textContent ?? ""}`;
      if (/^(?:p|ul|ol|dl|blockquote)$/.test(next.localName) && next.textContent!.trim()) last = next;
    }
    if (last && words.length <= LONGEST_LAST) lengthen(last, words, true);
  }
}

/** A heading, or one with its "edit" link in an element of their own (Wikipedia). */
const isHeading = (element: Element) => HEADING.test(element.localName) || (element.localName === "div" && element.children.length <= 2 && HEADING.test(element.firstElementChild?.localName ?? ""));
const HEADING = /^h[1-6]$/;

/** Gives the last words of the article enough of them; not a line of links, or one that invites to something. */
function lengthen(last: Element, words: string, titled = false) {
  const text = last.textContent!.trim();
  if (!text || text.length > LONGEST_LAST || isLink(last) || INVITES.test(words)) return;
  const item = /^(?:ul|ol|dl)$/.test(last.localName) ? last.lastElementChild : last.localName === "table" ? Array.from(last.querySelectorAll("td")).at(-1) : null;
  // A line without an end may be a button or a name, but not under a title of its own ("Rating", "4/5").
  if (!item && !titled && !/[.!?…。！？]["'”’»)」]*\s*$/.test(text)) return;
  (item ?? last).append(` ${FILLER}`.repeat(50));
}
const MOST_LAST = 10;
const LONGEST_LAST = 400;
const INVITES = /subscri|newsletter|sign[- ]?up|log ?in|follow us|donat|support (?:us|our)|sponsor|download|share this|comment|contact|cookie|copyright|©|all rights|related|read more|more from|about the author|abonne|inschrijv|schrijf je in|nieuwsbrief|volg ons|anmeld|suscr|inscri|iscri|seguici|folge uns|suivez|síguenos|\bjoin\b|\bmember(?:ship)?\b|coffee|\bapp\b|\bdemo\b|\btrial\b|premium|up next|inbox|word lid|mitglied|membre\b/i;
/** What stands over the page's own parts after the article. */
const END_HEADING =
  /^(?:\d+ )?(?:comments?|responses?|replies|reacties|kommentare|commentaires|comentarios|commenti)\b|^leave a |^(?:related|recent|popular|latest|more|other|similar) (?:posts?|articles?|stories|news|reading|content|from|on|like|links)\b|^(?:read|see) (?:next|also|more)\b|^(?:lees ook|lees meer|gerelateerd|lire aussi|à lire|mehr zum|lesen sie|leggi anche|lee también)|^about the author|^share\b|^(?:newsletter|subscribe|follow us|tags|advertisement)\b/i;

/**
 * What stands between the article's paragraphs is the article's, unless it says otherwise: Defuddle goes by words in
 * names and in short texts, and takes "The mayor agreed to share the bill." or the chapter "Error handling" for the page's own.
 */
function keepParts(page: Document, prose: Prose) {
  // A chapter named after its heading (Sphinx, Pelican): "error-handling", "next-steps".
  for (const part of Array.from(page.querySelectorAll("section[id], div[id]"))) {
    const heading = part.firstElementChild;
    if (!heading || !HEADING.test(heading.localName) || END_HEADING.test(heading.textContent!.trim()) || part.closest(PAGE_PARTS)) continue;
    const name = plainName(part.id);
    const title = plainName(heading.textContent!.slice(0, 200));
    // Also with a number before it ("3. Error handling") or a link sign after it.
    if (name.length >= 3 && (title.startsWith(name) || title.endsWith(name))) part.removeAttribute("id");
  }
  const parents = new Set([...prose.holders, ...Array.from(prose.holders, (holder) => holder.parentElement!).filter(Boolean)]);
  for (const parent of parents) {
    if (parent.localName === "html" || OWN_PART.test(namesOf(parent))) continue;
    const children = Array.from(parent.children);
    const isText = children.map((child) => prose.paragraphs.has(child) || (prose.holders.has(child) && /^(?:div|section)$/.test(child.localName) && !OWN_PART.test(namesOf(child))));
    const first = isText.indexOf(true);
    if (first < 0) continue;
    const last = isText.lastIndexOf(true);
    const kinds = new Set(children.filter((child, i) => isText[i] && child.localName !== "p").map((child) => `${child.localName} ${child.className}`));
    children.forEach((child, i) => {
      if (i < first || (i > last && !kinds.has(`${child.localName} ${child.className}`))) return;
      // The first and the last of the text have it on one side only: what is after the article often looks like that.
      if (first === last && isText[i]) return;
      if (/^(?:nav|header|footer|form|button|script|style|noscript|template|a|span|br|img|iframe)$/.test(child.localName) || OWN_PART.test(namesOf(child))) return;
      const text = child.textContent!.trim();
      if (isLink(child) || (text.length <= LONGEST_LAST && INVITES.test(text) && !isText[i] && !/^(?:p|h[1-6]|ul|ol)$/.test(child.localName) && child.querySelectorAll("li").length < 2)) return;
      if (child.localName === "aside" && !NOTE.test(namesOf(child))) return;
      const part = child.localName === "aside" ? page.createElement("div") : child;
      if (part !== child) {
        part.append(...Array.from(child.childNodes));
        child.replaceWith(part);
      }
      for (const inner of [part, ...(RISKY.test(namesOf(child)) ? Array.from(part.querySelectorAll("[class]")).slice(0, MOST_INNER) : [])]) {
        const names = namesOf(inner);
        if (RISKY.test(names) && !OWN_PART.test(names)) for (const name of NAMES) inner.removeAttribute(name);
      }
      // Defuddle leaves alone what has this in its name.
      part.classList.add("font");
    });
  }
  // "Related work" isn't "Related posts".
  for (const heading of Array.from(page.querySelectorAll("h2, h3, h4"))) {
    const text = heading.firstChild;
    if (text?.nodeType !== Node.TEXT_NODE || !/^\s*(?:related|more|see|read|about|further)\s/i.test((text as Text).data) || END_HEADING.test(heading.textContent!.trim()) || !proseBeside(heading, "nextElementSibling", prose)) continue;
    (text as Text).data = (text as Text).data.replace(/\S/, `$&${SPLIT}`);
  }
}
const NAMES = ["class", "id", "data-component", "data-test", "data-testid", "data-test-id", "data-qa", "data-cy"];
const namesOf = (element: Element) => NAMES.map((name) => element.getAttribute(name) ?? "").join(" ").replace(/([a-z])([A-Z])/g, "$1-$2");
const plainName = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Names of what isn't the article, also between its paragraphs. */
const OWN_PART =
  /(?:^|[\s_-])(?:shar(?:e|ing)|social|newsletter|subscri\w*|sign-?up|promo\w*|advert\w*|ads?|sponsor\w*|comments?|respond|related|recommend\w*|recirc\w*|trending|author|byline|meta|metadata|cookies?|paywall|toc|table-of-contents|nav\w*|menu|breadcrumbs?|sidebar|hidden|sr-only|visually-hidden|screen-reader\w*|modal|popup|pull-?quote|pull|cta|log-?in|register|donat\w*|ratings?|tags?|likes?|reactions?|poll|teasers?|outbrain|taboola|print-only|lees-?ook|read-?(?:also|next)|prev\w*|pagination|more-(?:stories|articles|posts|news|from|on|like\w*))(?:$|[\s_-])/i;
/** Names Defuddle removes that are often the article's own. */
const RISKY = /takeaway|carousel|slider|tabs|card|read-?more|more[-_]|next[-_]|error|discussion|licen[sc]e|loading|collection|profile|popular|favorite|feedback|button-?wrapper|relevant|topic|disclaimer|permission|hero|interlude|intro|terms/i;
/** An `<aside>` that belongs to the text: Defuddle removes them all. */
const NOTE = /note|tip|info|callout|warning|caution|danger|important|admonition|takeaway|key|box|fact/i;
const MOST_INNER = 200;

/**
 * Defuddle puts a space between a formatted word and the text it touches ("un<em>real</em>"), removes one before
 * a dot ("the .NET framework") and takes joined emoji apart.
 */
function keepSpaces(page: Document) {
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) if (node.data) texts.push(node);
  const joined: Text[] = [];
  texts.forEach((text, i) => {
    const data = text.data;
    if (/ [.:;!?,](?=[\p{L}\p{N}()-])|\u200D/u.test(data) && !text.parentElement!.closest("pre, code, script, style")) {
      text.data = data.replace(/ (?=[.:;!?,][\p{L}\p{N}()-])/gu, ` ${SPLIT}`).replace(/(?<=\S)\u200D(?=\S)/g, JOINER);
    }
    const next = texts[i + 1];
    if (next && touch(text, next)) joined.push(text);
  });
  for (const text of joined) text.data += OPEN;
}

/** Whether two texts are one word or phrase on the page, with only formatting between them. */
function touch(text: Text, next: Text): boolean {
  if (text.parentElement === next.parentElement || /[\s,.!?:;([“‘'—–]$/.test(text.data) || /^[\s,.!?:;)\]”’'—–]/.test(next.data)) return false;
  const [inner, outer] = text.parentElement!.contains(next) ? [next, text] : [text, next];
  const block = outer.parentElement!;
  if (!block.contains(inner)) return false;
  let top: Element = inner.parentElement!;
  let isSpan = false;
  for (let at = top; at !== block; at = at.parentElement!) {
    if (!FORMATS.has(at.localName) || (at.localName === "a" && !/^https?:|^\//i.test(at.getAttribute("href") ?? ""))) return false;
    if (at.localName === "span") isSpan = true;
    top = at;
  }
  if ((inner === text ? top.nextSibling : top.previousSibling) !== outer) return false;
  // A site can give an element room of its own ("<strong>Weight</strong>12 kg", "<span class=label>Update</span>The …"):
  // between letters only within a word, or in a language without spaces.
  const [from, to] = [text.data.slice(-2), next.data.slice(0, 2)];
  const letters = /[\p{L}\p{N}]$/u.test(from) && /^[\p{L}\p{N}]/u.test(to);
  if (letters ? !(UNSPACED.test(from.slice(-1)) || UNSPACED.test(to[0]!) || /^\p{Ll}/u.test(to) || /\p{N}$/u.test(from) === /^\p{N}/u.test(to) && /^\p{N}/u.test(to) || inner.data.trim().length <= 2) : isSpan) return false;
  return !!block.closest("p, li, td, th, dd, dt, blockquote, figcaption") && !block.closest("pre, code, sup, sub, h1, h2, h3, h4, h5, h6");
}
const UNSPACED = /[\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
const FORMATS = new Set(["em", "i", "strong", "b", "u", "s", "a", "span", "mark", "abbr", "q", "del", "ins", "strike", "dfn", "var", "kbd"]);

/** Posts that a service's script would draw: Defuddle takes one in an element of its own for something beside the article. */
function showPosts(page: Document) {
  for (const quote of Array.from(page.querySelectorAll("blockquote[class]")).slice(0, MOST_POSTS)) {
    const written = postQuotesToFrames(quote.outerHTML);
    const instagram = quote.classList.contains("instagram-media") && INSTAGRAM_POST.exec(quote.getAttribute("data-instgrm-permalink") ?? "");
    let post: Element | null = null;
    if (instagram || written.startsWith("<iframe")) {
      post = page.createElement("iframe");
      post.setAttribute("src", instagram ? `https://www.instagram.com/${instagram[1]}/embed` : frameAddress(new DOMParser().parseFromString(written, "text/html").querySelector("iframe")!)!);
    } else if (/^twitter-(?:tweet|video)$/.test(quote.classList.item(0) ?? "")) {
      post = quote;
      quote.removeAttribute("class");
    }
    if (!post) continue;
    let place: Element = quote;
    while (place.parentElement && /^(?:div|figure)$/.test(place.parentElement.localName) && isOnlyPost(place)) place = place.parentElement;
    place.replaceWith(post);
  }
}
const INSTAGRAM_POST = /^https:\/\/(?:www\.)?instagram\.com\/((?:p|reel|tv)\/[A-Za-z0-9_-]+)/;

const MOST_POSTS = 500;
const MOST_BESIDE_POST = 20;

/** Whether nothing to read stands beside a post in its element. */
const isOnlyPost = (post: Element) => post.parentNode!.childNodes.length <= MOST_BESIDE_POST && Array.from(post.parentNode!.childNodes).every((node) => node === post || node.nodeType === Node.COMMENT_NODE || node.nodeName === "SCRIPT" || !(node.textContent?.trim() || (node instanceof Element && node.matches("img, iframe, video, picture"))));

/** Defuddle removes a short list as the page's own (date, author, share buttons) unless an item ends a sentence. Taken out again after it. */
const KEEP = "\uE000.";
/** After it Defuddle puts no space. */
const OPEN = "\uE002(";
const FILLER = "\uE003";
/** Stands for the sign that joins emoji, which Defuddle removes. */
const JOINER = "\uE004";
const MARKS = /\uE000\.|\uE001|\uE002\(| ?\uE003/g;

const BLOCKS = /^(?:p|h[1-6]|ul|ol|dl|blockquote|pre|figure|table|div|hr|section|article)$/;

/** More than any article's page needs. */
/** Things in one fieldset. */
const MOST_IN_FIELDSET = 1_000;
const MOST_FIELDS = 100;

const PAGE_PARTS = "header, footer, nav, aside";

const itemsOf = (list: Element) => Array.from(list.children).filter((item) => (list.localName === "dl" ? item.localName === "dd" : item.localName === "li"));

/** Whether Defuddle may take a list of the article for one of the page: a few words an item, and nothing a page's own list has. */
function isShortList(list: Element): boolean {
  // First, so that nothing below reads a long text.
  if (list.children.length > MOST_SHORT_ITEMS || (list.textContent ?? "").length >= LONGEST_SHORT_LIST) return false;
  const items = itemsOf(list);
  return (
    items.length > 0 &&
    // A gallery's items are only pictures.
    items.every((item) => ((item.textContent ?? "").trim() !== "" || item.querySelector("img") !== null) && !ABOUT_ARTICLE.test(item.textContent!)) &&
    !items.every((item) => (item.textContent ?? "").trim() !== "" && isLink(item)) &&
    !list.closest(`li, td, th, ${PAGE_PARTS}`) &&
    !list.querySelector("time, button") &&
    !/meta|share|social|tag|byline|author|date|crumb|related|menu/i.test(`${list.getAttribute("class") ?? ""} ${list.id} ${list.parentElement?.getAttribute("class") ?? ""}`)
  );
}

/** Defuddle leaves longer lists alone: 8 items, and as many names in a list with them. */
const MOST_SHORT_ITEMS = 32;
/** What a page says of the article itself: a date, a time, how long reading takes, who wrote it. */
const ABOUT_ARTICLE = /\b(?:19|20)\d{2}\b|\b\d{1,2}:\d{2}\b|\d\s*[Mm]in[a-z]{0,8}\.? (?:read|lees|lecture|Lesezeit|de lectura|di lettura)|^\s*(?:[Bb]y|[Dd]oor|[Vv]on|[Pp]ar|[Pp]or|[Dd]i)\s+\p{Lu}/u;
/** An item that is (almost) only a link: a share button, a tag, another article. */
const isLink = (item: Element) => Array.from(item.querySelectorAll("a")).reduce((sum, a) => sum + (a.textContent ?? "").trim().length, 0) * 2 > (item.textContent ?? "").trim().length;

/** A paragraph shorter than this may be a line about the article (its author, its date). */
const SHORT_LINE = 40;
/** Defuddle leaves lists of more than 30 words alone. */
const LONGEST_SHORT_LIST = 600;

// ---- Writing the result -------------------------------------------------------------------

function serialize(el: Element, pageUrl: string): string {
  let out = "";
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out += escapeHtml((child as Text).data);
    else if (child.nodeType === Node.ELEMENT_NODE) out += serializeElement(child as Element, pageUrl);
  }
  return out;
}

function serializeElement(el: Element, pageUrl: string): string {
  const tag = el.localName;
  if (DROPPED_TAGS.has(tag)) return "";
  if (tag === "math") return formula(el);
  if (tag === "q") return `“${serialize(el, pageUrl)}”`;
  if (tag === "del" || tag === "strike") return `<s>${serialize(el, pageUrl)}</s>`;
  if (!KEPT_TAGS.has(tag)) return serialize(el, pageUrl);
  if (TABLE_TAGS.has(tag) && !hasData(tag === "table" ? el : el.closest("table"))) {
    const inner = serialize(el, pageUrl);
    // A cell's loose text is a paragraph of its own, or it would run into the next cell's.
    return (tag === "td" || tag === "th") && !/^\s*<(?:p|h[1-6]|ul|ol|blockquote|pre|figure|table|div|hr)\b/i.test(inner) && inner.trim() ? `<p>${inner}</p>` : inner;
  }
  if (tag === "br" || tag === "hr") return `<${tag}>`;
  if (tag === "img") {
    let out = "<img";
    for (const name of ["src", "data-src", "data-lazy-src"]) {
      const value = el.getAttribute(name);
      const url = value !== null ? absolute(pageUrl, value) : null;
      if (url) out += attr(name, url);
    }
    for (const name of ["srcset", "data-srcset"]) {
      const value = el.getAttribute(name);
      if (value !== null) out += attr(name, resolveSrcset(pageUrl, value));
    }
    for (const name of ["width", "height", "alt"]) {
      const value = el.getAttribute(name);
      if (value !== null) out += attr(name, value);
    }
    return `${out}>`;
  }
  if (tag === "iframe") {
    const raw = frameAddress(el);
    const src = raw !== null ? absolute(pageUrl, raw) : null;
    return src && (KNOWN_EMBEDS.test(src) || (embedFor(src, pageUrl)?.kind ?? "other") !== "other") ? `<iframe${attr("src", src)}></iframe>` : "";
  }
  if (tag === "video") {
    const raw = el.getAttribute("src") ?? el.querySelector("source[src]")?.getAttribute("src") ?? null;
    const src = raw !== null ? absolute(pageUrl, raw) : null;
    if (!src) return "";
    const posterRaw = el.getAttribute("poster");
    const poster = posterRaw !== null ? absolute(pageUrl, posterRaw) : null;
    return `<video${attr("src", src)}${poster ? attr("poster", poster) : ""}></video>`;
  }
  if (tag === "a") {
    const raw = el.getAttribute("href");
    // Defuddle makes "#top" absolute; an anchor in the page itself is no link for the reader.
    const href = raw !== null && !inPage(pageUrl, raw) ? absolute(pageUrl, raw) : null;
    const inner = serialize(el, pageUrl);
    return href ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner;
  }
  const numbers = (NUMBERS[tag] ?? []).map((name) => (/^\d{1,4}$/.test(el.getAttribute(name) ?? "") ? attr(name, el.getAttribute(name)!) : "")).join("");
  return `<${tag}${numbers}>${serialize(el, pageUrl)}</${tag}>`;
}

/** A formula as its source (TeX), which reads better than its signs one after the other: neither app can draw one in a full article. */
function formula(math: Element): string {
  const source = math.getAttribute("data-latex") || math.getAttribute("alttext") || math.querySelector('annotation[encoding*="tex" i]')?.textContent;
  for (const note of Array.from(math.querySelectorAll("annotation, annotation-xml"))) note.remove();
  const text = (source?.trim() || math.textContent || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const written = `<code>${escapeHtml(text)}</code>`;
  return math.getAttribute("display") === "block" && !math.closest("p, li, td, th, dd, dt, figcaption, h1, h2, h3, h4, h5, h6") ? `<p>${written}</p>` : written;
}

const dataTables = new WeakMap<Element, boolean>();

/** Whether a table holds data to read in columns, and doesn't only lay out the page (one column, or whole pieces of the page in its cells). */
function hasData(table: Element | null): boolean {
  if (!table) return false;
  const known = dataTables.get(table);
  if (known !== undefined) return known;
  const cells = Array.from(table.querySelectorAll("td, th"));
  const filled = (cell: Element) => Boolean(cell.textContent?.trim() || cell.querySelector("img"));
  const data =
    !table.querySelector("table") &&
    cells.every((cell) => (cell.textContent ?? "").length <= LONGEST_CELL) &&
    Array.from(table.querySelectorAll("tr")).some((row) => Array.from(row.children).filter(filled).length > 1);
  dataTables.set(table, data);
  return data;
}

/** A heading this long that ends a sentence is a paragraph, wherever it is. */
const LONG_HEADING = 100;

/**
 * An intro a site marks up as a heading (De Standaard's `<h2 class="story-intro">`, #364) as a bold
 * paragraph: it reads as the start of the text, not a title, and Instapaper keeps it (it drops a
 * heading at the top as the article's title). A heading is such an intro when it ends a sentence
 * (., ?, ! or …, a closing quote after it) and opens the article (after its pictures) or is longer than [LONG_HEADING];
 * real headings ("Zonde van de schil") stay.
 */
export function introsAsParagraphs(html: string): string {
  // Whether there was text before, kept while going through the headings (reading everything before each again took long).
  let opening = true;
  let read = 0;
  return html.replace(/<(h[1-6])>([\s\S]*?)<\/\1>/g, (heading, _tag: string, inner: string, offset: number) => {
    const text = toPlainText(inner);
    // Only pictures (and their captions) before it.
    const opens = opening && toPlainText(html.slice(read, offset).replace(/<figure>[\s\S]*?<\/figure>/g, "")) === "";
    opening = opens && text === "";
    read = offset + heading.length;
    if (!/[.!?…]["'”’»)]*$/.test(text)) return heading;
    return opens || text.length > LONG_HEADING ? `<p><strong>${inner}</strong></p>` : heading;
  });
}

const attr = (name: string, value: string) => ` ${name}="${escapeHtml(value)}"`;

function resolveSrcset(base: string, srcset: string): string {
  return parseSrcset(srcset)
    .flatMap(({ url: raw, descriptor }) => {
      const url = absolute(base, raw);
      if (!url) return [];
      return [descriptor ? `${url} ${descriptor}` : url];
    })
    .join(", ");
}

/** Whether `href` only jumps within the page at `pageUrl` (`#top`, or the page's own address with a #part). */
function inPage(pageUrl: string, href: string): boolean {
  const url = absolute(pageUrl, href);
  if (href.trim().startsWith("#")) return true;
  return url !== null && url.includes("#") && url.split("#")[0] === new URL(pageUrl).toString().split("#")[0];
}

/** An absolute http(s) or mailto address, or null for in-page anchors, scripts and anything else. */
function absolute(base: string, href: string): string | null {
  const trimmed = href.trim();
  if (trimmed.startsWith("#") || /^javascript:/i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed.replace(/ /g, "%20"), base);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}
