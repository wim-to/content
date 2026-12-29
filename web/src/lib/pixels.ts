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

/** Whether an address only counts who opened something. */
export const isTracker = (url: string): boolean => TRACKERS.some((t) => url.toLowerCase().includes(t));

/** A size attribute in pixels ("40", "40px"), or null when absent or relative ("100%"). */
export function pixels(value: string | null): number | null {
  const match = value?.trim().match(/^(\d+(?:\.\d+)?)(px)?$/i);
  return match ? Math.round(Number(match[1])) : null;
}

/** Pictures at most this wide (in CSS pixels) are icons or emoji: they stay small, in the line. */
export const SMALL_IMAGE = 48;

/** Whether a picture or video says it is at most 2 pixels wide or high: a tracking pixel. */
export const isPixel = (element: Element) => ["width", "height"].some((name) => (pixels(element.getAttribute(name)) ?? 3) <= 2);

/** Whether a picture is an emoji in the text (WordPress writes them all as pictures), with its character or short name as alt text. As Android's ArticleBlocks.isEmoji. */
export const isEmoji = (img: Element) => {
  const alt = (img.getAttribute("alt") ?? "").trim();
  return alt !== "" && alt.length <= LONGEST_EMOJI && (/\/emoji\//i.test(img.getAttribute("src") ?? "") || /(?:^|\s)(?:emoji|wp-smiley)(?:\s|$)/i.test(img.getAttribute("class") ?? ""));
};

/** WordPress and wikis write formulas as pictures, with the formula as alt text: "latex", "wp-katex-image", "mwe-math-fallback-image-inline", not "img-text" or "math-lesson". As on Android. */
const FORMULA = /^(?:latex|tex|math|mathjax|mathml|(?:wp-)?katex(?:-[a-z-]+)?|wp-latex|mwe-math-[a-z-]+)$/;
export const isFormula = (img: Element) => (img.getAttribute("class") ?? "").toLowerCase().split(/\s+/).some((name) => FORMULA.test(name)) && !!img.getAttribute("alt")?.trim();

/** ":slightly_smiling_face:" fits; a sentence about a picture doesn't. */
const LONGEST_EMOJI = 24;

/**
 * True when two addresses show the same picture, also in another size (sites serve "photo-1024x768.jpg"
 * in the feed and "photo.jpg?w=2000" on the page). Only good for leaving out the picture above the
 * title: some sites call every picture the same. As Android's ArticleBlocks.isSameImage.
 */
export function isSameImage(a: string, b: string): boolean {
  if (a === b) return true;
  const name = pictureName(a);
  return name !== null && name === pictureName(b);
}

/** What many sites call every picture: "image.png", the Guardian's "5000.jpg", YouTube's "hqdefault.jpg". */
const SAYS_NOTHING = /^(?:\d{0,5}|(?:image|img|image-asset|picture|pic|file|cover|header|hero|banner|thumb|thumbnail|preview|original|full|large|medium|small|master|main|index|default|unnamed|untitled|download|screenshot|(?:hq|mq|sd|maxres)default)[-_]?\d{0,3})$/;

/** A picture's file name without the size in it; null when that says nothing ("image.php?id=5"); one without a type has to be long (Unsplash). */
function pictureName(url: string): string | null {
  // Next.js and Substack have another picture's address in their own.
  const own = /\/_next\/image\/?\?(?:[^#]*&)?url=([^&#]+)/.exec(url)?.[1]?.split(/%3F/i, 1)[0] ?? url;
  const path = own.split(/[?#]/, 1)[0]!.replace(/%2F/gi, "/").toLowerCase().replace(/\/\/i\d\.ytimg\.com\//, "//i.ytimg.com/"); // YouTube's feeds have the same picture on i1 to i4.
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/(?:-\d+x\d+|@\dx)(?=\.[a-z]+$)/, "");
  const file = /^(.*)\.(?:jpe?g|png|webp|gif|avif)$/.exec(name);
  // Then only the same picture in the same place.
  if (file && SAYS_NOTHING.test(file[1]!)) return path.slice(0, path.lastIndexOf("/") + 1) + name;
  return file || (name.length >= 16 && /\d/.test(name)) ? name : null;
}
