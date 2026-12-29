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
  if (!html.trim() || ASKS_FIRST.test(pageUrl)) return null;
  const started = Date.now();
  let first = extracted(html, pageUrl, null);
  // Defuddle tries again by itself when it finds little; what was added for its sake can hide that from it.
  const found = wordsOf(first.html);
  if (!first.isKnownSite && found < SHORT_ARTICLE && first.words > 1.5 * found && Date.now() - started <= LONGEST_FIRST_MS) {
    const plain = extracted(html, pageUrl, null, true);
    if (wordsOf(plain.html) > 1.5 * found) first = plain;
  }
  // The second time it is shown where the article is; not for a page that took long, or one that Defuddle knows.
  const missed = Date.now() - started > LONGEST_FIRST_MS || (first.html !== null && first.isKnownSite) ? null : missedParts(first.parts, first.html);
  if (!missed) return first.html;
  const second = extracted(html, pageUrl, missed);
  const count = (article: string | null) => (article === null ? 0 : foundParts(missed.map((i) => first.parts[i]!), article).filter(Boolean).length);
  return count(second.html) > count(first.html) && isMore(second.html!, first.html, first.main) ? second.html : first.html;
}
/**
 * Whether an article says what another one says and more. One that doesn't is only better when it is much longer and
 * the first one didn't come from [main], the page's own `<article>`: else the readers' comments could take its place.
 */
function isMore(article: string, than: string | null, main = ""): boolean {
  if (than === null) return true;
  const paragraphs = Array.from(new DOMParser().parseFromString(than, "text/html").querySelectorAll("p, li, blockquote, td"), (p) => letters(p.textContent!)).filter((text) => text.length > LONG_PARAGRAPH);
  const text = letters(toPlainText(article));
  return paragraphs.filter((paragraph) => text.includes(paragraph)).length * 2 >= paragraphs.length || (wordsOf(article) > 3 * wordsOf(than) && paragraphs.filter((paragraph) => main.includes(paragraph)).length < 3);
}
const LONGEST_FIRST_MS = 4_000;
const wordsOf = (article: string | null) => (article === null ? 0 : countWords(toPlainText(article)));

/** Where a site sends you instead of the article, to choose cookies or sign in. */
const ASKS_FIRST = /^https?:\/\/(?:(?:consent|myprivacy)\.|(?:login|signin|auth|accounts|sso|idp)\.[^?#]*\?(?:[^#]*&)?\w*(?:url|uri|return|redirect|continue|next|dest|target|goto|service|state|client_id)\w*=)/i;

interface Extracted {
  html: string | null;
  parts: Part[];
  /** How many words the long paragraphs of the page have. */
  words: number;
  isKnownSite: boolean;
  /** The text of the page's `<article>` with a title in it. */
  main: string;
}

/** One go at it. `where`: which parts of the page (partsOf) are the article's, when that is known. `plain`: leave more of it to Defuddle. */
function extracted(html: string, pageUrl: string, where: number[] | null, plain = false): Extracted {
  let content: string | undefined;
  const links: string[] = [];
  let parts: Part[] = [];
  let words = 0;
  let isKnownSite = false;
  let main = "";
  const none = () => ({ html: null, parts, words, isKnownSite, main });
  try {
    // Only the page itself: no site-specific lookups on other servers.
    const page = new DOMParser().parseFromString(shallow(html, DEEPEST), "text/html");
    main = letters(Array.from(page.querySelectorAll("article")).find((a) => a.querySelector("h1") && a.querySelectorAll("p").length >= 3)?.textContent ?? "");
    ({ parts, words } = prepared(page, pageUrl, links, where, plain));
    const result = new Defuddle(page, { url: pageUrl, useAsync: false }).parse();
    content = result.content;
    isKnownSite = result.extractorType !== undefined;
  } catch {
    // A page Defuddle can't handle has no article for the reader.
    return none();
  }
  if (!content) return none();
  content = content.replace(KEPT_LINKS, (_, i: string) => escapeHtml(links[Number(i)] ?? "#"));
  const result = introsAsParagraphs(serialize(new DOMParser().parseFromString(`<body>${shallow(content, DEEPEST)}</body>`, "text/html").body, pageUrl).trim()).replace(MARKS, "").replaceAll(JOINER, "\u200D");
  const text = toPlainText(result);
  // A sign of Chinese or Japanese says about as much as three letters.
  return text.length + 2 * (text.match(SIGNS)?.length ?? 0) < MIN_TEXT_LENGTH ? none() : { html: result, parts, words, isKnownSite, main };
}

const SIGNS = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;

/** Takes out of the page what Defuddle takes very long over or throws away with a word in it; the parts its article may have. */
function prepared(page: Document, pageUrl: string, links: string[], where: number[] | null, plain: boolean): { parts: Part[]; words: number } {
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
  showAnswers(page);
  // A forum's quote of an earlier post, and its card for a link (Discourse): Defuddle removes every <aside>.
  for (const aside of Array.from(page.querySelectorAll("aside.quote, aside.onebox"))) {
    const part = page.createElement("div");
    part.append(...Array.from(aside.childNodes));
    aside.replaceWith(part);
  }
  // Google's own kind of pages has its own kind of picture.
  for (const picture of Array.from(page.querySelectorAll("amp-img[src]"))) {
    const img = page.createElement("img");
    for (const name of ["src", "srcset", "alt", "width", "height"]) if (picture.hasAttribute(name)) img.setAttribute(name, picture.getAttribute(name)!);
    picture.replaceWith(img);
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
  // A wiki's boxes of links to its other articles, under the article.
  for (const box of Array.from(page.querySelectorAll("div.navbox, table.navbox"))) {
    let after = box.nextElementSibling;
    for (let left = MOST_BESIDE; after && left > 0 && !(after.localName === "p" && after.textContent!.trim().length > LONG_PARAGRAPH); left--) after = after.nextElementSibling;
    // One between its paragraphs is a table of the text.
    if (after?.localName !== "p") box.remove();
  }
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
  // A picture without words gets the text beside it as its caption when that has "text" in its name: the text then comes twice.
  for (const figure of Array.from(page.querySelectorAll("figure"))) {
    if (figure.querySelector("img") && !figure.querySelector("figcaption") && !figure.textContent!.trim()) figure.append(page.createElement("figcaption"));
  }
  for (const span of Array.from(page.querySelectorAll("span"))) {
    if (span.children.length === 1 && /^(?:img|picture)$/.test(span.children[0]!.localName) && !span.textContent!.trim()) span.replaceWith(...Array.from(span.childNodes));
  }
  // A question about cookies: on a page with little else it would be the article.
  for (const box of Array.from(page.querySelectorAll(CHOICES))) {
    if (box.isConnected && box.textContent!.length < LONGEST_CHOICE && /cookies?\b/i.test(box.textContent!) && box.querySelector("button, input") && !isAboutChoices(box) && !/(?:^|\s)(?:h-?entry|post|(?:category|tag)-)/i.test(box.className)) box.remove();
  }
  keepFigureTexts(page);
  let prose = proseOf(page);
  const parts = partsOf(page, prose, pageUrl);
  const words = Array.from(prose.paragraphs).reduce((sum, p) => sum + countWords(p.textContent!), 0);
  if (where) {
    markArticle(page, where.flatMap((i) => parts[i]?.element ?? []));
    prose = proseOf(page);
  } else keepOneArticle(page, prose, pageUrl);
  keepHeaderTitles(page, prose);
  if (!plain) keepParts(page, prose);
  keepInSentences(page, pageUrl, links, prose);
  keepAfterBoilerplate(page, prose);
  if (!plain) keepLastSection(prose);
  keepSpaces(page);
  // What comes before the first of the text (author, date, share buttons) is the page's own.
  // In the order of the page: asking of every list whether it comes after a paragraph takes seconds with thousands of them.
  let inText = false;
  for (const part of Array.from(page.querySelectorAll("p, ul, ol, dl"))) {
    if (part.localName !== "p") {
      if (inText && isShortList(part)) itemsOf(part).at(-1)!.append(KEEP);
    } else if (!inText) inText = (part.textContent ?? "").trim().length > SHORT_LINE && !part.closest(PAGE_PARTS);
  }
  return { parts, words };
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

/** Opens the answers that wait for a click on their question: Defuddle leaves out what is hidden. */
function showAnswers(page: Document) {
  for (const title of Array.from(page.querySelectorAll('[aria-expanded="false"]')).slice(0, MOST_ANSWERS)) {
    const heading = title.closest("h2, h3, h4, h5, h6, dt");
    if ((!heading && !isQuestion(title)) || title.closest(PAGE_PARTS) || END_HEADING.test((heading ?? title).textContent!.trim())) continue;
    const panel = page.getElementById(title.getAttribute("aria-controls") ?? "") ?? (heading ?? title).nextElementSibling;
    if (!panel?.matches(HIDDEN) || panel.closest(PAGE_PARTS) || panel.closest(CHOICES) || isLink(panel)) continue;
    for (const name of ["hidden", "aria-hidden", "style"]) panel.removeAttribute(name);
  }
  // Without such a mark: what is hidden right under a question, and under the titles like it ("Shipping").
  const kinds = new Set<string>();
  const kind = (heading: Element, panel: Element) => `${kindOf(heading)} ${kindOf(panel)}`;
  const hidden: [Element, Element][] = [];
  for (const heading of Array.from(page.querySelectorAll("h2, h3, h4, h5, h6, dt")).slice(0, MOST_ANSWERS)) {
    const panel = heading.nextElementSibling;
    if (!panel?.matches(HIDDEN) || END_HEADING.test(heading.textContent!.trim()) || panel.closest(PAGE_PARTS) || panel.closest(CHOICES) || panel.querySelector("form, input") || isLink(panel)) continue;
    hidden.push([heading, panel]);
    if (/\?\s*$/.test(heading.textContent!)) kinds.add(kind(heading, panel));
  }
  for (const [heading, panel] of hidden) {
    if (!kinds.has(kind(heading, panel))) continue;
    for (const name of ["hidden", "aria-hidden", "style"]) panel.removeAttribute(name);
  }
  // Webflow's questions, which are made of its menus.
  for (const list of Array.from(page.querySelectorAll("nav.w-dropdown-list"))) {
    if (!list.querySelector("p") || list.parentElement!.closest(PAGE_PARTS)) continue;
    const answer = page.createElement("div");
    answer.append(...Array.from(list.childNodes));
    const question = list.previousElementSibling;
    if (question) {
      const title = page.createElement("p");
      title.textContent = question.textContent!.trim();
      question.replaceWith(title);
    }
    list.replaceWith(answer);
  }
}
const MOST_ANSWERS = 500;
const LONGEST_CHOICE = 5_000;
/** Whether a box is a chapter, a recipe or an article, also one about cookies, and not only a question about them. */
function isAboutChoices(box: Element): boolean {
  if (box.querySelector(`article, h1, main, header, nav, pre, ${ENTRIES}`)) return true;
  const texts = Array.from(box.querySelectorAll("p"), (p) => p.textContent!.trim()).filter((text) => text.length > LONG_PARAGRAPH);
  // A policy or a video that waits for a yes has a button too, but more to say, or something else.
  if (texts.length >= 6 || texts.filter((text) => !ON_CHOICES.test(text)).length >= 3) return true;
  if (Array.from(box.querySelectorAll("button, input")).some((button) => [button.textContent!, button.getAttribute("value") ?? "", button.getAttribute("aria-label") ?? ""].some((words) => ANSWER.test(words.trim())))) return false;
  const title = box.firstElementChild;
  return box.querySelector("ul, ol") !== null || texts.length >= 3 || (HEADING.test(title?.localName ?? "") && box.id.length > 0 && plainName(title!.textContent!.slice(0, 200)).includes(plainName(box.id)));
}
const ON_CHOICES = /cookies?\b|consent|\bdata\b|privacy|partners|gegevens|daten|données|datos|\bdati\b/i;
/** What a button says that answers the question. */
const ANSWER = /ac+ept|akzept|accett|acept|agree|allow|reject|refus|decline|deny|consent|akkoord|toestaan|toestemm|weiger|zustimm|ablehn|erlaub|autoris|rechaz|permitir|rifiut|consenti|got it|necessary|(?:save|confirm|manage) (?:my |your )?(?:choices?|preferences?|settings?|selection)|voorkeuren|einstellungen|préférences|preferencias|preferenze|^(?:ok(?:ay|é)?|close|continue|i understand|sluiten|begrepen|doorgaan|schließen|verstanden|weiter|fermer|j.ai compris|continuer|cerrar|entendido|continuar|chiudi|ho capito|continua)[.!]?$/i;
/** Boxes that ask about cookies; never a heading or a paragraph with the word in its name. */
const CHOICES = ["cookie", "consent", "gdpr"].map((name) => `:is(div, section, aside, dialog, form):is([class*="${name}" i], [id*="${name}" i])`).join(", ");

/** Text beside a picture in its figure, which isn't its caption (Nature explains a figure so): Defuddle keeps only the caption. */
function keepFigureTexts(page: Document) {
  for (const figure of Array.from(page.querySelectorAll("figure")).slice(0, MOST_PICTURES)) {
    if (!figure.querySelector("img, picture, svg") || figure.querySelector("figure")) continue;
    const texts = figure.querySelector("figcaption") ? "p, blockquote" : "blockquote";
    const own = Array.from(figure.querySelectorAll(texts)).filter((text) => !text.closest(`figcaption, video, audio, noscript, object, ${HIDDEN}`) && !/credit|copyright|source|vjs-/i.test(namesOf(text)) && !text.parentElement!.closest("p, blockquote") && !text.querySelector("img, picture, svg, iframe") && !isLink(text) && text.textContent!.trim());
    figure.after(...own);
  }
}

/** A piece of the page's text that an article should have: a paragraph, or a block without one. */
interface Part {
  element: Element;
  /** From its text, to look it up in what came out. */
  words: string[];
  kind: string;
  isBlock: boolean;
  /** The block it is in, or is. */
  entry: Element | null;
}

/** The paragraphs of the page that may be the article's, and what is written in blocks like theirs without one ("The good", "The bad"). */
function partsOf(page: Document, prose: Prose, pageUrl: string): Part[] {
  const titles = page.querySelectorAll("h1");
  const title = titles.length === 1 ? titles[0]! : null;
  const own = new Map<Element, boolean>();
  const isOwn = (element: Element | null): boolean => {
    if (!element || element.localName === "body") return false;
    let known = own.get(element);
    if (known === undefined) {
      // Most of the text, and hardly any beside it: many comments aren't the article for that.
      const count = prose.counts.get(element) ?? 0;
      const isMost = (count * 2 >= prose.paragraphs.size && prose.paragraphs.size - count < 4) || element.contains(title);
      known = isOwn(element.parentElement) || (!isMost && (OWN_PART.test(namesOf(element)) || element.matches(HIDDEN) || (element.matches(ENTRIES) && isTeaser(element, pageUrl))));
      own.set(element, known);
    }
    return known;
  };
  const paragraphs = Array.from(prose.paragraphs).slice(0, MOST_PARTS).filter((paragraph) => !isOwn(paragraph));
  const kinds = new Set(paragraphs.map((paragraph) => paragraph.closest(ENTRIES)).filter((entry) => entry !== null).map(kindOf));
  const blocks = Array.from(page.querySelectorAll(ENTRIES))
    .slice(0, MOST_PARTS)
    .filter((block) => !prose.counts.has(block) && kinds.has(kindOf(block)) && !isOwn(block) && !block.closest(PAGE_PARTS) && letters(block.textContent!).length > 0);
  const part = (element: Element, kind: string, isBlock: boolean): Part => {
    const text = letters(element.textContent!.slice(0, 2_000));
    const middle = Math.max(0, Math.floor(text.length / 2) - 30);
    return { element, words: isBlock ? [text.slice(-30)] : [text.slice(5, 65), text.slice(middle, middle + 60)], kind, isBlock, entry: element.closest(ENTRIES) };
  };
  return [...paragraphs.map((paragraph) => part(paragraph, kindOf(paragraph.parentElement!), false)), ...blocks.map((block) => part(block, "", true))];
}
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const MOST_PARTS = 1_000;

/**
 * Which parts the article should have had, when a good deal of them isn't in `html`; else null. Those are the ones that
 * did come out, the ones between those, and the ones in the same kind of element: Defuddle takes one block for all of
 * the article where a site writes several (around an ad), or one post for a whole discussion.
 */
function missedParts(parts: Part[], html: string | null): number[] | null {
  const isIn = html === null ? parts.map(() => false) : foundParts(parts, html);
  const paragraphs = parts.flatMap((part, i) => (part.isBlock ? [] : [i]));
  const found = paragraphs.filter((i) => isIn[i]);
  // A box without a name of its own can be anything's: a card, a comment.
  const kinds = new Set(found.map((i) => parts[i]!.kind).filter((kind) => !kind.endsWith(" ")));
  const wanted = found.length === 0 ? paragraphs : paragraphs.filter((i) => isIn[i] || kinds.has(parts[i]!.kind) || (i > found[0]! && i < found.at(-1)!));
  const blocks = parts.flatMap((part, i) => (part.isBlock ? [i] : []));
  const missing = wanted.length - found.length;
  // A whole block is missing, however short, beside others that aren't.
  const shown = new Set(found.map((i) => parts[i]!.entry));
  const isBlockMissing = found.length > 0 && [...wanted, ...blocks].some((i) => !isIn[i] && parts[i]!.entry !== null && !shown.has(parts[i]!.entry));
  // Without an article the page has to have a good deal of text: else it is a message ("Page not found").
  if ((found.length === 0 ? wanted.length + blocks.length < 4 : wanted.length < 2) || (missing * 4 <= wanted.length && !isBlockMissing)) return null;
  return [...wanted, ...blocks];
}

/** Which of the parts are in `html`. */
function foundParts(parts: Part[], html: string): boolean[] {
  const text = letters(toPlainText(html));
  let at = 0;
  return parts.map(({ words }) =>
    words.some((some) => {
      // They come in the page's order: mostly a little further on.
      const found = text.indexOf(some, at);
      if (found < 0) return at > 0 && text.includes(some);
      at = found;
      return true;
    }),
  );
}

/**
 * Teasers and comments in an `<article>` of their own after the main one are no articles: Defuddle takes several together
 * for a list, and shows it all. Only what is surely one: the updates of a live blog and the parts of a split article stay.
 */
function keepOneArticle(page: Document, prose: Prose, pageUrl: string) {
  const articles = Array.from(page.querySelectorAll("article"));
  const main = articles.find((article) => (prose.counts.get(article) ?? 0) >= 3 && !isTeaser(article, pageUrl));
  if (!main || main.parentElement!.closest("article")) return;
  const longest = prose.counts.get(main)!;
  const isOther = (article: Element) => {
    if (main.contains(article) || (prose.counts.get(article) ?? 0) >= longest) return false;
    for (let at: Element | null = article; at && !at.contains(main); at = at.parentElement) if (OWN_PART.test(namesOf(at))) return true;
    return isTeaser(article, pageUrl);
  };
  const others = articles.slice(articles.indexOf(main) + 1).filter(isOther);
  // With as much to say as the main one it is the main one that is an introduction: to a list of reviews, profiles, answers.
  if (others.filter((other) => !isAfter(other, main)).reduce((sum, other) => sum + (prose.counts.get(other) ?? 0), 0) > longest) return;
  for (const other of others.reverse()) {
    const part = page.createElement("div");
    for (const { name, value } of Array.from(other.attributes)) part.setAttribute(name, value);
    part.append(...Array.from(other.childNodes));
    other.replaceWith(part);
  }
}

/** Whether an `<article>` after the `main` one is in a part of the page that says it isn't the article's: "Latest news", comments. */
function isAfter(article: Element, main: Element): boolean {
  for (let at: Element | null = article; at && !at.contains(main); at = at.parentElement) {
    // Its own name says little: "author-profile", "article-card" in a list of them.
    if (at !== article && OWN_PART.test(namesOf(at))) return true;
    let beside = at.previousElementSibling;
    for (let left = MOST_BESIDE; beside && beside !== main && left > 0 && !isHeading(beside); left--) beside = beside.previousElementSibling;
    if (beside && beside !== main && isHeading(beside) && END_HEADING.test(beside.textContent!.trim())) return true;
  }
  return false;
}

/** Makes what holds all of `elements` the page's one article, for Defuddle to find. */
function markArticle(page: Document, elements: Element[]) {
  const blocks = new Set(elements.map((element) => element.closest(ENTRIES)));
  let place = elements[0]!.parentElement!;
  while (place.localName !== "body" && !elements.every((element) => place.contains(element))) place = place.parentElement!;
  for (const entry of Array.from(page.querySelectorAll(`${ENTRIES}, #post, #article-content, #content, [role="article"]`)).reverse()) {
    entry.classList.remove(...ENTRY_NAMES);
    if (/^(?:post|article-content|content)$/.test(entry.id)) entry.removeAttribute("id");
    if (entry.getAttribute("role") === "article") entry.removeAttribute("role");
    if (entry.localName !== "article") continue;
    const part = page.createElement("div");
    for (const { name, value } of Array.from(entry.attributes)) part.setAttribute(name, value);
    part.append(...Array.from(entry.childNodes));
    entry.replaceWith(part);
    if (entry === place) place = part;
    if (blocks.delete(entry)) blocks.add(part);
  }
  // As one running text: Defuddle takes a short last block for something of the page.
  for (const block of blocks) if (block && block !== place && place.contains(block) && block.localName === "div") block.replaceWith(...Array.from(block.childNodes));
  const article = page.createElement("article");
  article.id = "post";
  article.append(...Array.from(place.childNodes));
  place.append(article);
}
/** Names Defuddle looks for before an `<article>`. */
const ENTRY_NAMES = ["post-content", "post-body", "article-content", "js-article-content", "article_post", "article-wrapper", "entry-content", "content-article", "instapaper_body", "post", "markdown-body"];
const ENTRIES = [...ENTRY_NAMES.map((name) => `.${name}`), "article"].join(", ");
/** Those for a whole article with its title, as the teaser of another one has it; the others hold the text of one. */
const WHOLE_ENTRIES = ".post, .article_post, .article-wrapper, article";
/** As the title of something, that is on another page. */
const LINK_AWAY = 'a[href]:not([href*="#"])';

/** Whether a block is about something on another page: its title is a link, or it is a few lines with a "Read more". */
function isTeaser(block: Element, pageUrl: string): boolean {
  // What it begins with; a link in a chapter's title further on is only that.
  const first = Array.from(block.querySelectorAll("h1, h2, h3, h4, p")).find((element) => !(HEADING.test(element.localName) && NAMED_AFTER.test(`${namesOf(element)} ${element.querySelector("a")?.className ?? ""}`)) && ( element.localName !== "p" || element.textContent!.trim().length > LONG_PARAGRAPH));
  const title = first && first.localName !== "p" ? (first.querySelector(LINK_AWAY) ?? first.closest(LINK_AWAY)) : null;
  if (title && block.contains(title)) {
    const to = addressOf(title.getAttribute("href")!, pageUrl);
    if (to !== null) {
      const [at, here] = [new URL(to), new URL(pageUrl)];
      // An update of a live blog has a page of its own under this one's. A list of the best lamps goes to the makers' sites.
      if (at.host === here.host) return !(here.pathname.length > 1 && at.pathname.startsWith(here.pathname.replace(/\/$/, "")));
      return block.matches(WHOLE_ENTRIES);
    }
  }
  if (block.textContent!.length > LONGEST_TEASER || !block.querySelector("h1, h2, h3, h4")) return false;
  return Array.from(block.querySelectorAll("a[href]")).some((link) => {
    const address = addressOf(link.getAttribute("href")!, pageUrl);
    // A permalink says when; a link to share it goes to another site.
    return address !== null && !link.closest("p, li, td, figure") && /\p{L}{4}/u.test(link.textContent!) && !address.includes("#") && new URL(address).host === new URL(pageUrl).host;
  });
}
const LONGEST_TEASER = 500;
/** A heading that says who wrote a post on a forum (XenForo). */
const NAMED_AFTER = /(?:^|[\s_-])(?:user-?(?:name)?|message-name|poster|member)(?:$|[\s_-])/i;

/** Titles of parts in a `<header>` of their own, as in a live blog: Defuddle removes each header. */
function keepHeaderTitles(page: Document, prose: Prose) {
  const titled = Array.from(page.querySelectorAll("header")).filter((header) => header.querySelector("h2, h3, h4") && !header.querySelector("h1") && !header.parentElement!.closest(PAGE_PARTS));
  const inText = titled.filter((header) => proseBeside(header, "nextElementSibling", prose));
  // An update of a line or two has its title too.
  const kinds = new Set(inText.length > 1 ? inText.map((header) => kindOf(header.parentElement!)) : []);
  const headers = titled.filter((header) => inText.includes(header) || kinds.has(kindOf(header.parentElement!)));
  for (const header of headers) if (headers.length > 1 || proseBeside(header, "previousElementSibling", prose)) header.before(...Array.from(header.querySelectorAll("h2, h3, h4")));
}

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
      const whole = pictures[0]!.closest("picture");
      // The other one can stand in the same <picture>.
      beside.replaceWith(whole && spare.contains(whole) ? whole : pictures[0]!);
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
  const prose = { paragraphs: new Set(paragraphs), holders: new Set(paragraphs.map((p) => p.parentElement!)) };
  return { ...prose, counts: countProse(prose.paragraphs) };
}
/** Whether a `<div>` is a paragraph (Blogger writes them so). */
function isLine(div: Element): boolean {
  const texts = Array.from(div.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent!.trim());
  // Also with a list or code after a long text, as a post on a forum (phpBB) has it.
  return texts.some((text) => text.length > LONG_PARAGRAPH) || (texts.some(Boolean) && !Array.from(div.children).some((child) => BLOCKS.test(child.localName)));
}
interface Prose {
  paragraphs: Set<Element>;
  holders: Set<Element>;
  /** How many of the paragraphs are in each element, at any depth. */
  counts: Map<Element, number>;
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
    if (node.data.length < LONGEST_LINE && (ENDING.test(node.data) || PLACEHOLDER.test(node.data) || AD.test(node.data))) lines.push(node);
  }
  for (const line of lines.slice(0, MOST_LINES)) {
    const parent = line.parentElement!;
    if (!AD.test(line.data) && !inProse(parent, prose)) continue;
    // A widget's own word, standing between the paragraphs; in one, or in a list or table, it is the article's.
    if (AD.test(line.data)) line.data = parent.closest("li, td, th, dd, dt, h1, h2, h3, h4, h5, h6, a, pre, code, figcaption, blockquote") || /[\p{L}\p{N}]/u.test((parent.closest("p, div, section, article, main, body") ?? parent).textContent!.replace(line.data, "")) ? line.data : " ";
    else if (PLACEHOLDER.test(line.data)) line.data = /^(?:div|section|span)$/.test(parent.localName) && !parent.closest(IN_TEXT) ? " " : line.data.replace(/\S/, `${SPLIT}$&`);
    else line.data = line.data.replace(ENDING, (words) => words.replace(/\S/, `${SPLIT}$&`)).replace(/comment policy/i, (words) => words.replace(" ", ` ${SPLIT}`));
  }
}
const ENDING = /^\s*(?:this (?:article|story|piece)\s|a version of this\s|originally\s|any re-?use\s|©|affiliate links|thank you for\s)|\bread our comment policy\b/i;
const PLACEHOLDER = /^\s*(?:loading\.{3}|comments|leave a (?:comment|reply))\s*$/i;
/** All that a line above an ad says. */
const AD = /^\s*(?:(?:skip )?advertisement|advertisement[.:]? scroll to continue(?: reading)?|scroll to continue(?: reading)?|(?:article|story) continues below(?: advertisement)?|advertentie|reclame|anzeige|werbung|publicité|publicidad|pubblicità)[.:]?\s*$/i;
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
    if (prose.paragraphs.has(beside) || (prose.counts.has(beside) && /^(?:div|section)$/.test(beside.localName))) return beside;
  }
  return null;
}
const MOST_BESIDE = 50;

/**
 * A last heading with a line or two under it is taken for an invitation to subscribe, and a short paragraph before
 * "Related posts" for one too: words to be taken out again make them long enough.
 */
function keepLastSection(prose: Prose) {
  // Some sites give every paragraph an element of its own (the BBC): then what holds those.
  const holders = new Set(
    Array.from(prose.holders, (holder) => {
      let at = holder;
      for (let up = 0; up < 3 && isWrapper(at) && at.parentElement; up++) at = at.parentElement;
      return at;
    }),
  );
  for (const parent of holders) {
    const children = Array.from(parent.children);
    const heading = children.slice(-MOST_LAST).filter(isHeading).at(-1);
    const isEnd = !heading || END_HEADING.test(heading.textContent!.trim()) || !proseBeside(heading, "previousElementSibling", prose);
    let last: Element | null = null;
    let words = heading?.textContent ?? "";
    for (let next = heading?.nextElementSibling; next && !isEnd; next = next.nextElementSibling) {
      // The writer, the tags or a form after the article aren't its last section.
      if (OWN_PART.test(namesOf(next)) || next.matches(HIDDEN)) continue;
      words += ` ${next.textContent ?? ""}`;
      // Site builders put the text under a heading in a box.
      let text = next;
      while (/^(?:div|section)$/.test(text.localName) && text.lastElementChild) text = text.lastElementChild;
      if (/^(?:p|ul|ol|dl|blockquote|table)$/.test(text.localName) && text.textContent!.trim()) last = text;
    }
    // Defuddle leaves the end of a short article alone: with our words in it, it would be a long one, and lose a last section we don't keep.
    const isLastKept = !last || words.length > LONGEST_LAST || !INVITES.test(words);
    // A box with a title of its own is one too ("Opening hours"), or the last but one (tags come after it).
    const isBoxLast = children.slice(-3).some((end) => {
      const title = end.textContent!.length <= LONGEST_LAST ? end.querySelector("h2, h3, h4, h5, h6") : null;
      return title !== null && !END_HEADING.test(title.textContent!.trim()) && !INVITES.test(end.textContent!);
    });
    const isShort = (!isLastKept || isBoxLast) && countWords(parent.textContent!) <= SHORT_ARTICLE;
    for (const title of children.filter(isHeading).slice(-MOST_LAST)) {
      // "Read more" with only links under it, after the article.
      const list = title.nextElementSibling;
      if (list && /^(?:ul|ol)$/.test(list.localName) && MORE_HEADING.test(title.textContent!.trim()) && itemsOf(list).every(isLink) && !proseBeside(title, "nextElementSibling", prose)) {
        list.remove();
        title.remove();
        continue;
      }
      let before = title.previousElementSibling;
      while (before && isWrapper(before)) before = before.firstElementChild;
      if (before && !isShort && /^(?:p|ul|ol|dl|blockquote|table)$/.test(before.localName) && proseBeside(title, "previousElementSibling", prose)) lengthen(before, before.textContent!);
    }
    if (last && !(isShort && isBoxLast) && words.length <= LONGEST_LAST) lengthen(last, words, true);
  }
}

/** A box around one thing. */
const isWrapper = (element: Element) => /^(?:div|section)$/.test(element.localName) && element.children.length === 1 && !Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());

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
/** Of more words than this Defuddle cuts off the end. */
const SHORT_ARTICLE = 300;
/** As Defuddle does: each sign of a language without spaces is one. */
const countWords = (text: string) => text.trim().split(/\s+/).length + (text.match(SIGNS)?.length ?? 0);
const INVITES = /advertis|\bsign in to\b|privacy (?:policy|statement|notice)|^\s*(?:trending|most (?:read|popular))\b|recommended (?:for you|reading|stories|articles|videos)|\d+ ?% off\b|\bfollow (?:@|me\b|\w+(?: \w+)? on (?:x|twitter|facebook|instagram|threads|mastodon|bluesky|linkedin|tiktok|youtube)\b)|subscri|newsletter|sign[- ]?up|log ?in|follow us|donat|support (?:us|our)|sponsor|share this|cookie|copyright|©|all rights|related|read more|more from|about the author|abonne|inschrijv|schrijf je in|nieuwsbrief|volg ons|anmeld|suscr|inscri|iscri|seguici|folge uns|suivez|síguenos|up next|inbox|word lid|mitglied|membre\b|buy (?:me|us) a|(?:download|get|try) (?:our|the) (?:free )?app|\bjoin (?:us|our|the (?:discussion|conversation))\b|leave (?:a|your) comment|become a member|(?:free|start your) trial|(?:request|book) a demo/i;
/** And what does so in a box between or after the paragraphs, but is an everyday word under the article's own last heading. */
const INVITES_IN_BOX = /download|comment|contact|\bjoin\b|\bmember(?:ship)?\b|coffee|\bapp\b|\bdemo\b|\btrial\b|premium/i;
/** What stands over a list of the site's other articles, and never over the article's own sources. */
const MORE_HEADING = /^(?:read (?:next|also|more)|(?:related|recent|popular|latest|more|other|similar) (?:posts|articles|stories|news)|lees ook|lees meer|gerelateerde (?:artikel(?:s|en)|berichten)|lire aussi|à lire aussi|lesen sie auch|mehr zum thema|leggi anche|lee también)\s*:?$/i;
/** What stands over the page's own parts after the article. */
const END_HEADING =
  /^(?:related|popular|trending|recommended)$|^(?:\d+ )?(?:comments?|responses?|replies|reacties|(?:leser)?kommentare|commentaires|comentarios|commenti)\b|^leave a |^(?:related|recent|popular|latest|more|other|similar) (?:posts?|articles?|stories|news|reading|content|from|on|like|links)\b|^(?:read|see) (?:next|also|more)\b|^(?:lees ook|lees meer|gerelateerd|lire aussi|à lire|mehr zum|lesen sie|leggi anche|lee también)|^about the author|^share\b|^(?:newsletter|subscribe|follow us|tags|advertisement)\b/i;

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
    if (!prose.counts.has(part) && PAGES_OWN_ID.test(part.id) && !proseBeside(part, "nextElementSibling", prose) && (!part.querySelector("p") || PAGES_OWN_ID.exec(part.id)![0].length === part.id.length)) continue;
    if (name.length >= 3 && (title.startsWith(name) || title.endsWith(name))) part.removeAttribute("id");
  }
  keepBetween(page.body, false, false, prose.counts, prose.paragraphs.size, page);
  // "Related work" isn't "Related posts".
  for (const heading of Array.from(page.querySelectorAll("h2, h3, h4"))) {
    const text = heading.firstChild;
    if (text?.nodeType !== Node.TEXT_NODE || !/^\s*(?:related|more|see|read|about|further)\s/i.test((text as Text).data) || END_HEADING.test(heading.textContent!.trim()) || !proseBeside(heading, "nextElementSibling", prose) || !proseBeside(heading, "previousElementSibling", prose)) continue;
    (text as Text).data = (text as Text).data.replace(/\S/, `$&${SPLIT}`);
  }
}

function countProse(paragraphs: Set<Element>): Map<Element, number> {
  const counts = new Map<Element, number>();
  for (const paragraph of paragraphs) for (let at: Element | null = paragraph; at; at = at.parentElement) counts.set(at, (counts.get(at) ?? 0) + 1);
  return counts;
}

/**
 * Marks what is in `parent` and between paragraphs of the article as the article's, at every level: a site builder
 * puts each text in three or more elements. `before` and `after`: whether the article goes on outside `parent`.
 */
function keepBetween(parent: Element, before: boolean, after: boolean, counts: Map<Element, number>, all: number, page: Document) {
  const children = Array.from(parent.children);
  // Comments and "related" have paragraphs too, but not most of them (a WordPress article can have "tag-news" in its class).
  const isText = children.map((child) => counts.has(child) && (counts.get(child)! * 2 >= all || !(OWN_PART.test(namesOf(child)) || isAfterwards(child))));
  const first = isText.indexOf(true);
  if (first < 0) return;
  const last = isText.lastIndexOf(true);
  const kinds = new Set(children.filter((child, i) => isText[i] && child.localName !== "p").map(kindOf));
  // From the end: which kinds of text still come. Only then what follows the last paragraph in one is the article's too.
  const coming = new Set<string>();
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i]!;
    if (isText[i]) {
      if (before || after || first !== last) keepNames(child);
      const goesOn = after || coming.has("p") || coming.has(kindOf(child));
      coming.add(child.localName === "p" ? "p" : kindOf(child));
      keepBetween(child, before || i > first, goesOn, counts, all, page);
    } else if ((i > first || before) && (i < last || after || (i > last && kinds.has(kindOf(child)))) && !isPagesOwn(child)) {
      const part = child.localName === "aside" ? page.createElement("div") : child;
      if (part !== child) {
        part.append(...Array.from(child.childNodes));
        child.replaceWith(part);
      } else keepNames(part);
      for (const inner of Array.from(part.querySelectorAll("div, section, article, [class], [id]"))) {
        const names = namesOf(inner);
        if ((BLOCK.test(inner.localName) || RISKY.test(names)) && !LIKELY_OWN_PART.test(names)) keepNames(inner);
      }
      part.classList.add("font");
    }
  }
}
const BLOCK = /^(?:div|section|article)$/;
/** An element that opens with "Related articles" or "3 comments". */
const isAfterwards = (part: Element) => BLOCK.test(part.localName) && END_HEADING.test(part.querySelector("h1, h2, h3, h4, h5, h6")?.textContent?.trim() ?? "") && !part.querySelector(":scope > p");
/** An element's tag and classes, without a number of its own ("elementor-element-1a2b3c4"). */
const kindOf = (element: Element) => `${element.localName} ${Array.from(element.classList).filter((name) => !/\d/.test(name)).join(" ")}`;

/** Something between the article's paragraphs that says it is the page's own: by its name, its words, or as it has only links. */
function isPagesOwn(child: Element): boolean {
  if (/^(?:nav|header|footer|form|button|script|style|noscript|template|a|span|br|img|iframe)$/.test(child.localName) || OWN_PART.test(namesOf(child)) || LIKELY_OWN_PART.test(namesOf(child)) || child.matches(HIDDEN) || isLink(child) || isAfterwards(child)) return true;
  if (child.localName === "aside" && (!NOTE.test(namesOf(child)) || child.querySelector("form, input") || Array.from(child.querySelectorAll("button")).some((button) => !child.querySelector("pre") && !/cop[yi]|kopi/i.test(`${button.textContent} ${button.getAttribute("aria-label") ?? ""}`)))) return true;
  const text = child.textContent!.trim();
  // A product, a player or a choice to make; not a picture to enlarge, or code to copy.
  if (/^(?:div|section)$/.test(child.localName) && text.length <= LONGEST_LAST && child.querySelector("button") && (child.querySelector("a[href]") || /[€$£]\s?\d|\d\s?[€$£]/.test(text)) && !child.querySelector("pre, figure, table, iframe, video, details, h2, h3")) return true;
  return text.length <= LONGEST_LAST && (INVITES.test(text) || INVITES_IN_BOX.test(text) || (child.querySelector(PROFILES) !== null && !/[.!?…]["”»)]*$/.test(text))) && !/^(?:p|h[1-6]|ul|ol)$/.test(child.localName) && child.querySelectorAll("li").length < 2;
}
/** Someone's page on a social network: a short text with one is about the author. */
const PROFILES = ["linkedin.com/in/", "twitter.com/", "/x.com/", "facebook.com/", "instagram.com/", "threads.net/"].map((site) => `a[href*="${site}"]`).join(", ");
const HIDDEN = '[hidden], [aria-hidden="true" i], [style*="display:none" i], [style*="display: none" i]';

/** Defuddle leaves alone what has "font" in its name, but not when it has a word it always removes. */
function keepNames(element: Element) {
  const names = namesOf(element);
  if (OWN_PART.test(names)) return;
  if (RISKY.test(names) && !element.classList.contains("topic-post")) for (const name of NAMES) element.removeAttribute(name);
  if (BLOCK.test(element.localName)) element.classList.add("font");
}

/**
 * Names, links and dates in a sentence, or in a cell of a table: Defuddle removes a link to an author or to the section
 * the page is in, a sponsored one, a date near the start or the end, and what is called "date", "author" or "btn".
 */
function keepInSentences(page: Document, pageUrl: string, links: string[], prose: Prose) {
  const own = new Map<Element, boolean>();
  const isSentence = (line: Element) => {
    let known = own.get(line);
    if (known === undefined) {
      const words = Array.from(line.childNodes, (node) => (node.nodeType === Node.TEXT_NODE ? (node as Text).data : " ")).join("").replace(/\s+/g, " ").trim();
      known = words.length >= SHORTEST_SENTENCE && !BYLINE.test(line.textContent!.trimStart()) && !OWN_PART.test(namesOf(line)) && !line.closest(PAGE_PARTS);
      own.set(line, known);
    }
    return known;
  };
  const base = addressOf(page.querySelector("base[href]")?.getAttribute("href") ?? "", pageUrl) ?? pageUrl;
  let path = "/";
  try {
    path = new URL(pageUrl).pathname;
  } catch {
    // No address: no links to a section above it either.
  }
  for (const part of Array.from(page.querySelectorAll("a, span, time, label, strong, b, em, i"))) {
    const line = part.parentElement!.closest("p, li, dd, td, blockquote, div");
    if (!line || part.matches(HIDDEN) || !isSentence(line) || !(/^(?:li|dd|td)$/.test(line.localName) || prose.paragraphs.has(line) || proseBeside(line, "previousElementSibling", prose) || /[.!?…。！？]["”’»)]*\s*$/.test(line.textContent!)) || part.closest("pre, code") || UNSEEN.test(namesOf(part)) || part.querySelector("img, math, svg, iframe, video")) continue;
    let kept = part;
    if (part.localName === "time" || part.localName === "label") {
      kept = page.createElement("span");
      kept.append(...Array.from(part.childNodes));
      part.replaceWith(kept);
    }
    for (const name of [...NAMES, "rel", "title", "aria-label"]) kept.removeAttribute(name);
    if (kept.childNodes.length === 1 && kept.firstChild!.nodeType === Node.TEXT_NODE) {
      const text = kept.firstChild as Text;
      if (DATED.test(text.data)) text.data = text.data.replace(MONTH, `$1${SPLIT}`).replace(YEAR_FIRST, `$1${SPLIT}`);
    }
    const href = part.localName === "a" ? part.getAttribute("href") : null;
    if (href && (RISKY_LINK.test(href) || isAbove(href, path))) {
      const address = addressOf(href, base);
      if (address === null) {
        kept.removeAttribute("href");
        continue;
      }
      kept.setAttribute("href", `${KEPT_LINK}${links.length}`);
      links.push(address);
    }
  }
  // Of its own: a table around a post (GitHub) can have one with columns in it.
  const columns = new Map<HTMLTableElement, boolean>();
  const hasColumns = (table: HTMLTableElement) => {
    if (!columns.has(table)) columns.set(table, Array.from(table.rows).some((row) => row.cells.length > 1));
    return columns.get(table)!;
  };
  // A column of dates or names. Defuddle knows Hacker News by the names of its rows.
  if (page.querySelector("tr.athing")) return;
  for (const cell of Array.from(page.querySelectorAll("td[class], td[id], th[class], th[id], tr[class], tr[id]"))) {
    if (!cell.matches(HIDDEN) && !/hidden|gutter|line-?num|blob|code|\bno-?print/i.test(namesOf(cell)) && hasColumns(cell.closest("table")!)) for (const name of NAMES) cell.removeAttribute(name);
  }
}
/** The whole address, or null when it isn't one. */
function addressOf(href: string, base: string): string | null {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}
const SHORTEST_SENTENCE = 10;
const BYLINE = /^(?:by|door|von|par|por|di|published|posted|written|updated|last updated|gepubliceerd|geschreven|veröffentlicht|publié|publicado|pubblicato)\s/i;
/** Names in a sentence that say something isn't to be read there, or that mean something later on. */
const UNSEEN = /hidden|invisible|\bhide\b|sr-only|screen-?reader|katex|math|ltx|foot|note|\bref|cite|citation|mw-|edit|share|social|icon|anchor|print|tooltip|copy|emoji/i;
const RISKY_LINK = /\/author(?:[/?]|$)|source=promotion|copyright\.com|google\.com\/preferences/i;
/** Stands in for a link's address while Defuddle works. */
const KEPT_LINK = "https://kept.invalid/";
const KEPT_LINKS = /https:\/\/kept\.invalid\/(\d+)/g;

/** Whether a link goes to a section that the page itself is in: a breadcrumb, for Defuddle. */
function isAbove(href: string, path: string): boolean {
  if (!/^(?:https?:|\/|\.)/i.test(href)) return false;
  const to = href.replace(/^https?:\/\/[^/?#]*/i, "").replace(/[?#].*$/, "").replace(/\/(?:index\.\w+)?$/, "");
  return href.startsWith(".") || (to !== "" && path.startsWith(`${to}/`));
}

const NAMES = ["class", "id", "data-component", "data-test", "data-testid", "data-test-id", "data-qa", "data-cy"];
const namesOf = (element: Element) => {
  const names = NAMES.map((name) => element.getAttribute(name) ?? "").join(" ").replace(/([a-z])([A-Z])/g, "$1-$2");
  // WordPress names an article after its tags ("tag-news"), Drupal says how it shows a field.
  return (WORDPRESS_POST.test(names) ? names.replace(/(?:^|\s)(?:tag|category)-\S+/g, " ") : names).replace(/\bfield-+label-+(?:hidden|above|inline)\b|\bnode-+promoted\b/g, " ");
};
const WORDPRESS_POST = /(?:^|\s)(?:hentry|type-\w+|status-publish|post-\d+)(?:\s|$)/;
/** Ids that a widget after the article has as often as a chapter ("discussion" in a paper). */
const PAGES_OWN_ID = /^(?:related|popular|most-(?:read|popular)|recommended|trending|discussion|reactions|you-might[\w-]*|(?:further|keep)-reading|sponsored|feedback|donate|register|footer|table-of-contents|disclaimer|(?:similar|recent)-(?:posts|articles|stories|recipes|comments|news|products)|similar|recent|privacy|contact(?:-us)?|filed|profile|next-(?:post|article|story|up)|social)/i;
const plainName = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Names of what isn't the article, also between its paragraphs. */
const OWN_PART =
  /(?:^|[\s_-])(?:shar(?:e|ing)|sharedaddy|jp-relatedposts|social|newsletter|subscri\w*|sign-?up|promo\w*|advert\w*|ads?|sponsor\w*|comments?|commentlinks?|reacties|kommentare|commentaires|comentarios|commenti|respond|related|recommend\w*|recirc\w*|trending|author|byline|meta|metadata|cookies?|paywall|toc|table-of-contents|nav\w*|menu|breadcrumbs?|sidebar|hidden|sr-only|visually-hidden|screen-reader\w*|modal|popup|pull-?quote|pull|cta|log-?in|register|donat\w*|ratings?|tags?|likes?|reactions?|poll|teasers?|outbrain|taboola|print-only|lees-?ook|read-?(?:also|next)|prev\w*|pagination|more-(?:stories|articles|posts|news|from|on|like\w*)|most-\w+|next-(?:article|story|post)|article-card|error-message|loader|spinner|loading-(?:spinner|indicator|message|text)|no-?print|adslot|ad-?box)(?:$|[\s_-])/i;
/** And these, unless they have a paragraph of the article in them. */
const LIKELY_OWN_PART = /(?:^|[\s_-])(?:popular|read-?more\w*|feedback|stories)(?:$|[\s_-])/i;
/** Names Defuddle removes that are often the article's own. */
const RISKY = /takeaway|carousel|slider|tabs|card|read-?more|more[-_]|next[-_]|error|discussion|licen[sc]e|loading|collection|profile|popular|favorite|feedback|button-?wrapper|relevant|topic|disclaimer|permission|hero|interlude|intro|terms|alert|dropdown/i;
/** An `<aside>` that belongs to the text: Defuddle removes them all. */
const NOTE = /note|tip|info|callout|warning|caution|danger|important|admonition|takeaway|key|box|fact/i;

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
const ABOUT_ARTICLE = /^\s*(?:19|20)\d{2}\s*$|(?<!\p{L})(?:[Jj]an|[Ff]eb|[Mm]ar|[Aa]pr|[Mm]ay|[Jj]un|[Jj]ul|[Aa]ug|[Ss]ep|[Oo]ct|[Nn]ov|[Dd]ec)[a-z]{0,6}\.? \d{1,2}(?:st|nd|rd|th)?,? (?:19|20)\d{2}\b|\b\d{1,2}\.? \p{L}{3,10}\.? (?:19|20)\d{2}\b|\b(?:(?:19|20)\d{2}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:19|20)\d{2})\b|\b\d{1,2}:\d{2}\b|\d\s*[Mm]in[a-z]{0,8}\.? (?:read|lees|lecture|Lesezeit|de lectura|di lettura)|^\s*(?:[Bb]y|[Dd]oor|[Vv]on|[Pp]ar|[Pp]or|[Dd]i)\s+\p{Lu}/u;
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
