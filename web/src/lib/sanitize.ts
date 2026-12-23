import DOMPurify from "dompurify";
import { EMBED_SERVICES, embedFor, postQuotesToFrames, statedHeight, videoEmbed, type Embed } from "./embeds";
import { cleanEmail, isPixelStyle } from "./emailCleanup";
import { t, type Key } from "./i18n";
import { candidateSize, parseSrcset, type SrcsetCandidate } from "./srcset";

/**
 * Article HTML made safe to show: no scripts, styles, forms or frames; video players and other
 * embeds become a card (clicking one with a player loads it in its place, see `playEmbed`; the
 * others open in a new tab); links open
 * in a new tab without telling the site where they came from; pictures load lazily and only over
 * https. With `showImages` off (Settings), pictures and embed previews are left out. A newsletter
 * (`newsletter`, 2026-11-15) first loses the email's own chrome (`cleanEmail`).
 */
// Both patterns stop at the next "<" or the next "<iframe", so a feed that repeats an unclosed
// tag thousands of times can't make them start over from every one (which froze the page).
const IFRAME_WITH_FALLBACK = /(<iframe\b[^<>]*>)(?:(?!<iframe\b)[\s\S])*?<\/iframe\s*>/gi;
const IMG_TAG = /<img\b[^<>]*>/gi;

export function sanitizeArticle(html: string, baseUrl: string, showImages = true, newsletter = false): string {
  // Styles are removed below, so a picture that is 0 or 1 pixel by its style (a tracking pixel) goes first.
  html = withoutStylePixels(newsletter ? cleanEmail(html) : html);
  // An iframe's fallback content never shows, and with markup in it DOMPurify drops the whole
  // iframe (and so its card).
  // Posts written for a service's script (Bluesky, Mastodon, Threads, Reddit) become their iframes.
  // The height a site gives an iframe in its style is kept as data-stated-height (styles are removed).
  const clean = DOMPurify.sanitize(postQuotesToFrames(html).replace(IFRAME_WITH_FALLBACK, (_, tag: string) => `${withStatedHeight(tag)}</iframe>`), {
    // An SVG's pictures (image, feImage) would load past the rules for pictures below.
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "object", "embed", "image", "feimage", "map", "area"],
    // width and height stay for now: they say how big a picture is meant to be (see below).
    // background: a table's picture, which would load past those rules too.
    FORBID_ATTR: ["style", "class", "id", "background", "usemap"],
    ADD_TAGS: ["iframe"],
    RETURN_DOM_FRAGMENT: true,
    // DOMPurify 3.5 types the fragment as possibly null (no DOM to build it in): an empty one then.
  }) ?? document.createDocumentFragment();
  for (const frame of Array.from(clean.querySelectorAll("iframe"))) {
    const height = Number(frame.getAttribute("data-stated-height")) || statedHeight(frame.getAttribute("height"), null);
    replaceWithCard(frame, embedFor(frame.getAttribute("src"), baseUrl, height));
  }
  for (const video of Array.from(clean.querySelectorAll("video"))) {
    const src = video.getAttribute("src") ?? video.querySelector("source[src]")?.getAttribute("src");
    replaceWithCard(video, videoEmbed(src, video.getAttribute("poster"), baseUrl));
  }
  withoutHiddenAddresses(clean);
  for (const a of Array.from(clean.querySelectorAll("a[href]"))) {
    a.setAttribute("href", absolute(a.getAttribute("href")!, baseUrl) ?? "#");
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
    if (element.tagName !== "IMG") {
      element.removeAttribute("width");
      element.removeAttribute("height");
    }
  }
  separateParagraphs(clean);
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
      const loads = /\\|\b(url|src|image|image-set)\s*\(/i.test(value) && !/^\s*url\(\s*["']?#[^()\\]*\)\s*\w*\s*$/i.test(value);
      if (loads || (link && (element.localName === "a" || !value.trim().startsWith("#")))) element.removeAttribute(name);
    }
  }
}

/** Pictures at most this wide (in CSS pixels) are icons or emoji: they stay small, in the line. */
export const SMALL_IMAGE = 48;

/** Parts of addresses that belong to tracking pixels and share buttons, not pictures (as on Android). */
const TRACKERS = [
  "feeds.feedburner.com/~r/",
  "/~ff/",
  "stats.wordpress.com",
  "pixel.wp.com",
  "/pixel.",
  "doubleclick.net",
  // Mail platforms' open tracking (2026-11-15): addresses that only count that an email was opened.
  "list-manage.com/track",
  "/track/open",
  "mandrillapp.com/track",
  "sendgrid.net/wf/open",
  "eotrx.substackcdn.com",
  "beehiiv.com/ss/o/",
  "open.convertkit-mail",
  "pstmrk.it/open",
  "customeriomail.com/e/o/",
  "hubspotemail.net/e2t/o/",
  "/o.gif",
];

/** Pictures whose inline style makes them 0 or 1 pixel wide or high are tracking pixels (as on Android). */
function withoutStylePixels(html: string): string {
  return html.replace(IMG_TAG, (tag) => {
    const style = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    return style && isPixelStyle(style[1] ?? style[2] ?? "") ? "" : tag;
  });
}

/**
 * A picture fit to show, or removed: the largest version a lazy-loading page offers (like the
 * Android app), https only, no tracking pixels. Its width stays as a limit, so an icon or emoji
 * isn't blown up to the width of the page; the height follows the width.
 */
function fixImage(img: Element, baseUrl: string) {
  const width = pixels(img.getAttribute("width"));
  const height = pixels(img.getAttribute("height"));
  const candidate =
    largestFromSrcset(img.getAttribute("srcset") ?? img.getAttribute("data-srcset")) ??
    img.getAttribute("data-src") ??
    img.getAttribute("data-lazy-src") ??
    img.getAttribute("src") ??
    "";
  const url = absolute(candidate, baseUrl);
  if (!url || !url.startsWith("https:") || (width !== null && width <= 2) || (height !== null && height <= 2) || TRACKERS.some((t) => url.toLowerCase().includes(t))) {
    img.remove();
    return;
  }
  img.setAttribute("src", url);
  for (const name of ["srcset", "data-srcset", "data-src", "data-lazy-src", "sizes", "height"]) img.removeAttribute(name);
  if (width !== null) img.setAttribute("width", String(width));
  else img.removeAttribute("width");
  if ((width !== null && width <= SMALL_IMAGE) || (width === null && height !== null && height <= SMALL_IMAGE) || /\/emoji\//i.test(url)) {
    img.setAttribute("class", "small");
    if (width === null) img.setAttribute("width", String(Math.min(height ?? 20, SMALL_IMAGE)));
  }
  img.setAttribute("loading", "lazy");
  img.setAttribute("referrerpolicy", "no-referrer");
}

/** An address a picture or a sound may load from: https, and not one that only counts who opened it. Else null. */
function loadable(address: string | null, baseUrl: string): string | null {
  const url = address ? absolute(address, baseUrl) : null;
  return url && url.startsWith("https:") && !TRACKERS.some((t) => url.toLowerCase().includes(t)) ? url : null;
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

/** A size attribute in pixels ("40", "40px"), or null when absent or relative ("100%"). */
function pixels(value: string | null): number | null {
  const match = value?.trim().match(/^(\d+(?:\.\d+)?)(px)?$/i);
  return match ? Math.round(Number(match[1])) : null;
}

/** The address of the widest picture in a srcset ("a.jpg 400w, b.jpg 800w"), or null. */
function largestFromSrcset(srcset: string | null): string | null {
  let best: SrcsetCandidate | null = null;
  for (const c of parseSrcset(srcset)) if (!best || candidateSize(c) > candidateSize(best)) best = c;
  return best?.url ?? null;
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
