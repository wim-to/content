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

/** A picture's file name without the size in it; null when that says nothing ("image.php?id=5"); one without a type has to be long (Unsplash). */
function pictureName(url: string): string | null {
  // Substack has another picture's address in its own.
  const path = url.split(/[?#]/, 1)[0]!.replace(/%2F/gi, "/");
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase().replace(/(?:-\d+x\d+|@\dx)(?=\.[a-z]+$)/, "");
  return /\.(?:jpe?g|png|webp|gif|avif)$/.test(name) || (name.length >= 16 && /\d/.test(name)) ? name : null;
}
