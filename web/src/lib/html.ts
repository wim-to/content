import { shallow } from "./shallow";

/** A "<" in text without a tag's end after it ("Is x<y?"), unless it starts a tag that was cut off (`<a href="…`): that shows nowhere. */
const LONE_LESS = /<(?!\/|!|[a-z][a-z0-9]*(?:\s+[\w-]+\s*=|\s*(?:\/\s*)?$|\s+(?:class|href|id|rel|src|style|target|title)\s*$))/gi;

/** The second copy of a formula that KaTeX puts beside the first (`HtmlScan.withoutDrawnFormulas` on Android). */
export const drawnFormulas = (within: ParentNode): Element[] =>
  // Some feeds emptied the first one: then the second is all there is.
  Array.from(within.querySelectorAll(".katex-mathml + .katex-html")).filter((drawn) => drawn.previousElementSibling!.textContent!.trim() !== "");

/** What these hold is only for browsers that can't show them ("Your browser doesn't support …", an address). */
const PLAYERS = ["iframe", "video", "audio", "object"];
/** Whether every `tag` of `html` is closed: everything after one that isn't (a title about the `<video>` tag) would count as in it. */
const isClosed = (html: string, tag: string) => {
  const opened = html.match(new RegExp(`<${tag}\\b`, "gi"))?.length ?? 0;
  return opened > 0 && opened === (html.match(new RegExp(`</${tag}\\b`, "gi"))?.length ?? 0);
};

/** Plain text of an HTML fragment, with whitespace collapsed (like Html.toPlainText on Android). */
export function toPlainText(html: string): string {
  if (!/[<&]/.test(html)) return html.replace(/\s+/g, " ").trim();
  // Only up to the last ">": past it there is no whole tag, and every "<p" would be searched to the end for one.
  const end = html.lastIndexOf(">") + 1;
  const spaced = html.slice(0, end).replace(/<(br|hr|\/?(?:p|div|li|[uod]l|d[td]|h[1-6]|blockquote|tr|table|section|article|figure|figcaption|pre)|\/t[dh])\b[^>]*>/gi, " ") + html.slice(end).replace(LONE_LESS, "&lt;");
  const doc = new DOMParser().parseFromString(`<body>${shallow(spaced)}`, "text/html");
  // Emptied here, not with a pattern: thousands of unclosed ones would each be searched to the end (a frozen page).
  // Not taken out either: with thousands in one formula that takes seconds.
  for (const hidden of [...drawnFormulas(doc.body), ...Array.from(doc.body.querySelectorAll(["script, style, title, annotation, annotation-xml", ...PLAYERS.filter((tag) => isClosed(spaced, tag))].join(", ")))]) hidden.textContent = " ";
  return (doc.body.textContent ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

/** The first [length] characters of an HTML fragment's text, cut at a word. */
export function snippet(html: string, length: number): string {
  const text = toPlainText(html);
  if (text.length <= length) return text;
  const cut = text.slice(0, length);
  const space = cut.lastIndexOf(" ");
  // Not halfway an emoji.
  return (space > length / 2 ? cut.slice(0, space) : cut.replace(/[\ud800-\udbff]$/, "")) + "…";
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Java's String.hashCode, for article ids that must match the Android app's. */
export function javaHashCode(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  return h >>> 0;
}
