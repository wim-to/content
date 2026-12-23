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

/** Whether a picture or video says it is at most 2 pixels wide or high: a tracking pixel. */
export const isPixel = (element: Element) => ["width", "height"].some((name) => (pixels(element.getAttribute(name)) ?? 3) <= 2);

/** Whether a picture is an emoji in the text (WordPress writes them all as pictures), with its character or short name as alt text. As Android's ArticleBlocks.isEmoji. */
export const isEmoji = (img: Element) => {
  const alt = (img.getAttribute("alt") ?? "").trim();
  return alt !== "" && alt.length <= LONGEST_EMOJI && (/\/emoji\//i.test(img.getAttribute("src") ?? "") || /(?:^|\s)(?:emoji|wp-smiley)(?:\s|$)/i.test(img.getAttribute("class") ?? ""));
};

/** ":slightly_smiling_face:" fits; a sentence about a picture doesn't. */
const LONGEST_EMOJI = 24;
