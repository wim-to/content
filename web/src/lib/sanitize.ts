import DOMPurify from "dompurify";
import { EMBED_SERVICES, embedFor, frameAddress, postQuotesToFrames, statedHeight, videoEmbed, type Embed } from "./embeds";
import { drawnFormulas } from "./html";
import { cleanEmail, isPixelStyle, withoutLayoutTables } from "./emailCleanup";
import { t, type Key } from "./i18n";
import { isEmoji, isFormula, isPixel, isSameImage, isTracker, pixels, SMALL_IMAGE } from "./pixels";
import { shallow, tagsIn } from "./shallow";
import { chosenSource, parseSrcset } from "./srcset";

/**
 * Article HTML made safe to show: no scripts, styles, forms or frames; video players and other
 * embeds become a card (clicking one with a player loads it in its place, see `playEmbed`; the
 * others open in a new tab); links open
 * in a new tab without telling the site where they came from; pictures load lazily and only over
 * https. With `showImages` off (Settings), pictures and embed previews are left out. A newsletter
 * (`newsletter`, 2026-11-15) first loses the email's own chrome (`cleanEmail`), and
 * the tables that only lay it out (`withoutLayoutTables`).
 */
export function sanitizeArticle(html: string, baseUrl: string, showImages = true, newsletter = false): string {
  // Styles are removed below, so a picture that is 0 or 1 pixel by its style (a tracking pixel) goes first.
  html = withoutStylePixels(newsletter ? cleanEmail(html) : html);
  // An iframe's fallback content never shows, and with markup in it DOMPurify drops the whole
  // iframe (and so its card).
  // Posts written for a service's script (Bluesky, Mastodon, Threads, Reddit) become their iframes.
  // The height a site gives an iframe in its style is kept as data-stated-height (styles are removed).
  const clean = DOMPurify.sanitize(withoutForms(shallow(withEmptyFrames(postQuotesToFrames(html)))), {
    // An SVG's pictures (image, feImage) would load past the rules for pictures below.
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "object", "embed", "image", "feimage", "map", "area", "dialog"],
    // width and height stay for now: they say how big a picture is meant to be (see below).
    // background: a table's picture, which would load past those rules too.
    FORBID_ATTR: ["style", "id", "background", "usemap", "crossorigin"],
    // A formula's source, which would stand beside the formula as text.
    ADD_FORBID_CONTENTS: ["annotation", "dialog"],
    ADD_TAGS: ["iframe"],
    RETURN_DOM_FRAGMENT: true,
    // DOMPurify 3.5 types the fragment as possibly null (no DOM to build it in): an empty one then.
  }) ?? document.createDocumentFragment();
  for (const img of Array.from(clean.querySelectorAll("img"))) if (isEmoji(img)) img.replaceWith(img.getAttribute("alt")!.trim());
  // Without its size it would stand on a line of its own, as wide as the text.
  for (const img of Array.from(clean.querySelectorAll("img:not([width], [height])"))) if (isFormula(img) && !img.closest("figure") && !DISPLAYED.test(img.getAttribute("alt")!)) img.replaceWith(img.getAttribute("alt")!.trim());
  // KaTeX draws a formula twice, and hides one of the two with its own styles.
  for (const drawn of drawnFormulas(clean)) drawn.remove();
  // Only for that: a site's classes would get this app's own styles.
  for (const element of Array.from(clean.querySelectorAll("[class]"))) element.removeAttribute("class");
  for (const frame of Array.from(clean.querySelectorAll("iframe"))) {
    const height = Number(frame.getAttribute("data-stated-height")) || statedHeight(frame.getAttribute("height"), null);
    replaceWithCard(frame, embedFor(frameAddress(frame), baseUrl, height));
  }
  for (const video of Array.from(clean.querySelectorAll("video"))) {
    // Under the pictures' rules: a video can count who opened the page as well as a picture can.
    const sources = [video, ...Array.from(video.querySelectorAll("source"))].map((el) => loadable(el.getAttribute("src"), baseUrl));
    const src = isPixel(video) ? null : sources.find((url) => url !== null);
    replaceWithCard(video, videoEmbed(src, loadable(video.getAttribute("poster"), baseUrl), baseUrl));
  }
  withoutHiddenAddresses(clean);
  for (const a of Array.from(clean.querySelectorAll("a[href]"))) {
    const address = absolute(a.getAttribute("href")!, baseUrl);
    // tel:, sms: and the like: its words stay, without a link (which would open the app itself).
    if (!address) {
      a.removeAttribute("href");
      continue;
    }
    a.setAttribute("href", address);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  }
  // A <picture>'s other versions follow the pictures' rules too, or the browser would load those instead.
  for (const source of Array.from(clean.querySelectorAll("picture source"))) {
    if (showImages) fixPictureSource(source, baseUrl);
    else source.remove();
  }
  for (const img of Array.from(clean.querySelectorAll("img"))) {
    if (showImages) fixImage(img, baseUrl);
    else img.remove();
  }
  for (const audio of Array.from(clean.querySelectorAll("audio"))) fixAudio(audio, baseUrl);
  // What is left of these belonged to something that is gone.
  for (const stray of Array.from(clean.querySelectorAll("source, track"))) if (!stray.closest("audio, picture")) stray.remove();
  for (const element of Array.from(clean.querySelectorAll("[width], [height]"))) {
    if (element.tagName !== "IMG" && element.namespaceURI !== SVG) {
      element.removeAttribute("width");
      element.removeAttribute("height");
    }
  }
  for (const drawing of Array.from(clean.querySelectorAll("svg"))) if (!drawing.parentElement?.closest("svg")) fixDrawing(drawing);
  if (newsletter) withoutLayoutTables(clean);
  limitSpans(clean);
  separateParagraphs(clean);
  setDirections(clean);
  const holder = document.createElement("div");
  holder.appendChild(clean);
  return holder.innerHTML;
}

/**
 * Addresses in SVG and MathML that the rules for links and pictures don't see: `xlink:href` (a link that
 * would open in place of the app) and paint such as `fill="url(https://…)"` (a picture that loads, also
 * with pictures off). What points inside the drawing itself stays.
 */
function withoutHiddenAddresses(root: DocumentFragment) {
  for (const element of Array.from(root.querySelectorAll("*"))) {
    if (element.namespaceURI === "http://www.w3.org/1999/xhtml") continue;
    for (const { name, value } of Array.from(element.attributes)) {
      const link = name === "xlink:href" || (name === "href" && element.localName !== "a");
      const loads = /\\|\b(url|src|image|image-set)\s*\(/i.test(value) && !/^\s*url\(\s*["']?#[^()\\]*\)\s*(?:\w+\s*)?$/i.test(value);
      if (loads || (link && (element.localName === "a" || !value.trim().startsWith("#")))) element.removeAttribute(name);
    }
  }
}

/** Places in a table that cells may take besides their own, in one article: more than any real one has, and a browser lays it out at once. */
const MOST_SPANNED = 50_000;

/** A page of a few kilobytes with cells over a thousand rows and columns each keeps a browser busy for minutes, or closes the tab. */
function limitSpans(root: DocumentFragment) {
  const spanning = Array.from(root.querySelectorAll("[colspan], [rowspan], col[span], colgroup[span]"));
  if (spanning.length === 0) return;
  const rows = Math.max(root.querySelectorAll("tr").length, 1);
  let left = MOST_SPANNED;
  for (const element of spanning) {
    // As a browser reads it: the number it starts with, at most 1000 columns; 0 rows is the rest of the table.
    const number = (name: string) => Number.parseInt(element.getAttribute(name) ?? "", 10);
    const columns = (name: string) => Math.min(Math.max(number(name) || 1, 1), 1000);
    const down = number("rowspan");
    const more = columns("colspan") * columns("span") * (down === 0 ? rows : Math.min(down > 0 ? down : 1, rows)) - 1;
    if (more <= left) left -= more;
    else for (const name of ["colspan", "rowspan", "span"]) element.removeAttribute(name);
  }
}

/** A formula on a line of its own reads better as its picture. */
const DISPLAYED = /^\s*\\displaystyle\b/;

const SVG = "http://www.w3.org/2000/svg";

/**
 * Pictures and videos whose inline style makes them 0 or 1 pixel wide or high are tracking pixels (as on
 * Android). A video has more than its tag, so that one keeps its size for `isPixel`.
 */
function withoutStylePixels(html: string): string {
  return replaceTags(html, ["img", "video"], (tag) => {
    const style = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (!style || !isPixelStyle(style[1] ?? style[2] ?? "")) return tag;
    return /^<img/i.test(tag) ? "" : tag.replace(/^<video/i, '<video width="1"');
  });
}

/** [html] with what is in its forms, but not the forms: DOMPurify takes that out as well, but with a few thousand of them that takes minutes. */
const withoutForms = (html: string) => replaceTags(html, ["form"], () => "");

/** [html] with every opening tag of [names] replaced by what [change] makes of it. */
function replaceTags(html: string, names: string[], change: (tag: string) => string): string {
  const out: string[] = [];
  let at = 0;
  for (const { start, end } of tagsIn(html, ...names)) {
    out.push(html.slice(at, start), change(html.slice(start, end)));
    at = end;
  }
  return out.join("") + html.slice(at);
}

/** Iframes without what is in them, for browsers that can't show one, and with the height their style gives them. One without an end stays. */
function withEmptyFrames(html: string): string {
  const out: string[] = [];
  let at = 0;
  const closing = /<\/iframe\s*>/gi;
  let close: RegExpExecArray | null = null;
  const tags = Array.from(tagsIn(html, "iframe"));
  for (const [i, { start, end }] of tags.entries()) {
    if (!close || close.index < end) {
      closing.lastIndex = end;
      close = closing.exec(html);
      if (!close) break;
    }
    if (close.index > (tags[i + 1]?.start ?? html.length)) continue;
    out.push(html.slice(at, start), withStatedHeight(html.slice(start, end)), "</iframe>");
    at = close.index + close[0].length;
  }
  return out.join("") + html.slice(at);
}

/** A part of the text's width, not a size of its own. */
const isShare = (width: string | null) => !!width?.trim().endsWith("%");

/** A small drawing (an icon) keeps its size and stays in the line of text; a larger one is as wide as the text. */
function fixDrawing(drawing: Element) {
  const stated = ["width", "height"].map((name) => drawing.getAttribute(name));
  const size = stated.map(pixels);
  // As wide as the text ("100%"): the measure of the drawing's own coordinates says nothing about that.
  if (isShare(stated[0]!)) size[0] = null;
  const [width, height] = size.some((s) => s !== null) ? size : isShare(stated[0]!) ? [null, null] : (drawing.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).slice(2).map(pixels);
  drawing.removeAttribute("width");
  drawing.removeAttribute("height");
  const largest = Math.max(width ?? 0, height ?? 0);
  if (largest <= 0 || largest > SMALL_IMAGE) return;
  drawing.setAttribute("class", "small");
  if (width) drawing.setAttribute("width", String(width));
  if (height) drawing.setAttribute("height", String(height));
}

/**
 * A picture fit to show, or removed: the largest version a lazy-loading page offers (like the
 * Android app), https only, no tracking pixels. Its width stays as a limit, so an icon or emoji
 * isn't blown up to the width of the page; the height follows the width.
 */
function fixImage(img: Element, baseUrl: string) {
  const width = pixels(img.getAttribute("width"));
  const height = isShare(img.getAttribute("width")) ? null : pixels(img.getAttribute("height"));
  const url = chosenSource(img, (address) => loadable(address, baseUrl));
  if (!url || isPixel(img)) {
    img.remove();
    return;
  }
  img.setAttribute("src", url);
  for (const name of ["srcset", "data-srcset", "data-src", "data-lazy-src", "sizes"]) img.removeAttribute(name);
  if (width !== null) img.setAttribute("width", String(width));
  else img.removeAttribute("width");
  // With both the page keeps room for it before it is there (its height on the page follows from its width).
  if (width !== null && width > SMALL_IMAGE && height !== null) img.setAttribute("height", String(height));
  else img.removeAttribute("height");
  if ((width !== null && width <= SMALL_IMAGE) || (width === null && height !== null && height <= SMALL_IMAGE) || /\/emoji\//i.test(url)) {
    img.setAttribute("class", "small");
    if (width === null) img.setAttribute("width", String(Math.min(height ?? 20, SMALL_IMAGE)));
  }
  img.setAttribute("loading", "lazy");
  img.setAttribute("referrerpolicy", "no-referrer");
}

/** An address a picture, a video or a sound may load from: https, and not one that only counts who opened it. Else null. */
function loadable(address: string | null, baseUrl: string): string | null {
  const url = address ? absolute(address, baseUrl) : null;
  return url && url.startsWith("https:") && !isTracker(url) ? url : null;
}

/** Another version of a picture (`<picture><source srcset>`): kept when every address in it may load. */
function fixPictureSource(source: Element, baseUrl: string) {
  const candidates = parseSrcset(source.getAttribute("srcset"));
  const urls = candidates.map((c) => loadable(c.url, baseUrl));
  if (candidates.length === 0 || urls.some((url) => url === null)) {
    source.remove();
    return;
  }
  source.setAttribute("srcset", candidates.map((c, i) => (c.descriptor ? `${urls[i]} ${c.descriptor}` : urls[i])).join(", "));
  for (const name of ["src", "data-srcset", "data-src"]) source.removeAttribute(name);
}

/**
 * A sound player (a podcast episode in its post) under the pictures' rules: https only, no
 * tracking addresses, and nothing loads before Play. Without a sound left to play it goes.
 */
function fixAudio(audio: Element, baseUrl: string) {
  const own = audio.getAttribute("src");
  if (own !== null) {
    const url = loadable(own, baseUrl);
    if (url) audio.setAttribute("src", url);
    else audio.removeAttribute("src");
  }
  for (const source of Array.from(audio.querySelectorAll("source"))) {
    const url = loadable(source.getAttribute("src"), baseUrl);
    if (url) source.setAttribute("src", url);
    else source.remove();
    source.removeAttribute("srcset");
  }
  for (const track of Array.from(audio.querySelectorAll("track"))) track.remove();
  if (!audio.hasAttribute("src") && !audio.querySelector("source")) {
    audio.remove();
    return;
  }
  audio.setAttribute("controls", "");
  audio.setAttribute("preload", "none");
  audio.removeAttribute("autoplay");
}

/**
 * Pages that separate paragraphs with two line breaks instead of <p> get a paragraph gap there
 * (the Android app does the same), so the text doesn't run together.
 */
function separateParagraphs(root: DocumentFragment) {
  for (const br of Array.from(root.querySelectorAll("br"))) {
    if (!br.isConnected && !root.contains(br)) continue;
    const run: Element[] = [br];
    let next = br.nextSibling;
    while (next && (next.nodeName === "BR" || (next.nodeType === Node.TEXT_NODE && !next.textContent?.trim()))) {
      if (next.nodeName === "BR") run.push(next as Element);
      next = next.nextSibling;
    }
    if (run.length < 2) continue;
    const gap = br.ownerDocument.createElement("span");
    gap.className = "gap";
    br.replaceWith(gap);
    for (const extra of run.slice(1)) extra.remove();
  }
}

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LETTER = /\p{L}/u;
const DIRECTED = "p, h1, h2, h3, h4, h5, h6, ul, ol, li, dl, dt, dd, blockquote, div, section, article, figcaption, table, td, th";

/**
 * Text in Arabic, Hebrew and the like starts at the right: every block with letters goes the way of its
 * first one, with its list marks and quote bar. Not dir="auto": that skips what has a direction itself,
 * so a list would go the other way than its items. A site's own direction stays.
 */
function setDirections(root: DocumentFragment) {
  if (!RIGHT_TO_LEFT.test(root.textContent ?? "")) return;
  for (const block of Array.from(root.querySelectorAll(DIRECTED))) {
    if (block.hasAttribute("dir")) continue;
    const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const letter = LETTER.exec(node.nodeValue ?? "")?.[0];
      if (!letter) continue;
      block.setAttribute("dir", RIGHT_TO_LEFT.test(letter) ? "rtl" : "ltr");
      break;
    }
  }
}

/**
 * Puts an embed card (preview picture and label) where the player was, or removes it. A card with
 * a player carries it in `data-player` (with its size and service), for `playEmbed`.
 */
function replaceWithCard(element: Element, embed: Embed | null) {
  if (!embed) {
    element.remove();
    return;
  }
  const doc = element.ownerDocument;
  const card = doc.createElement("a");
  card.className = "embed";
  card.setAttribute("href", embed.url);
  const service = EMBED_SERVICES[embed.kind];
  if (embed.player) {
    card.setAttribute("data-player", embed.player);
    card.setAttribute("data-kind", embed.kind);
    if (service) card.setAttribute("data-service", service);
    if (embed.waits) card.setAttribute("data-waits", "true");
    const size = embed.size;
    if (size?.height) card.setAttribute("data-height", String(size.height));
    if (size?.fitsContent) card.setAttribute("data-fits", "true");
    else if (size) card.setAttribute("data-aspect", String(size.aspect));
  }
  if (embed.thumbnailUrl) {
    const img = doc.createElement("img");
    img.setAttribute("src", embed.thumbnailUrl);
    img.setAttribute("alt", "");
    card.appendChild(img);
  }
  const label = doc.createElement("span");
  label.className = embed.player ? "embed-label embed-play" : "embed-label";
  const key: Key = embed.kind === "video" ? "embedVideo" : "embedOther";
  label.textContent = service ?? t(key);
  if (embed.player) {
    const hint = doc.createElement("span");
    hint.className = "embed-hint";
    hint.textContent = t("embedClickToPlay");
    label.appendChild(hint);
  }
  card.appendChild(label);
  element.replaceWith(card);
}

/** An iframe's opening tag with the height its style gives it as data-stated-height, when it gives one. */
function withStatedHeight(tag: string): string {
  const style = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
  const height = style ? statedHeight(null, style[2] ?? style[3]) : null;
  return height ? tag.replace(/^<iframe\b/i, `<iframe data-stated-height="${height}"`) : tag;
}

function absolute(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    if (url.protocol === "http:") url.protocol = "https:";
    return ["https:", "mailto:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Whether cleaned article [html] already shows the picture at [url], in any size. */
export function showsPicture(html: string, url: string): boolean {
  // As the browser wrote it: an address is in double quotes, with `&amp;` for every "&".
  for (const [, src] of html.matchAll(/ src="([^"]*)"/g)) if (isSameImage(src!.replaceAll("&amp;", "&"), url)) return true;
  return false;
}
