/**
 * HTML with its nesting kept within bounds, for anything that parses a page or article someone else
 * wrote. A browser's own parser takes quadratic time on tags that are opened and never closed: 200 KB
 * of `<b>` froze the web app for half a minute, at every start. No real page comes near the limits.
 *
 * One pass, reading tags as the HTML standard's tokenizer does: a tag this took for something else
 * (part of an attribute, a comment) would not be counted.
 */

/** Open elements at once; further opening tags are left out, their content stays. */
const DEEPEST = 250;

/** Open text styles at once: a browser opens every one again in each next paragraph. */
const MOST_STYLES = 20;

/**
 * How many tags may count as closed by the end of the one around them (`<div><span>x</div>`), as a
 * browser does. Where it wouldn't have, that adds this much extra depth, twice, at most.
 */
const MOST_CLOSED_AROUND = 1_000;

/** Reading aids in a `<ruby>`, which closes them: usually without an end tag, and an article can have thousands. */
const RUBY = new Set(["rt", "rp", "rb", "rtc"]);

/** With fewer tags than this nothing can take long, and the HTML stays exactly as it is. */
const FEW_TAGS = 500;

const STYLES = new Set(["b", "big", "code", "em", "font", "i", "nobr", "s", "small", "strike", "strong", "tt", "u"]);

/** Never hold anything. */
const EMPTY = new Set(["area", "base", "basefont", "bgsound", "br", "col", "embed", "frame", "hr", "image", "img", "input", "keygen", "link", "meta", "param", "source", "track", "wbr"]);

/** The next one closes the one before, so they needn't be closed; a page has only one of the last three. */
const CLOSED_BY_NEXT = new Set(["p", "li", "dt", "dd", "html", "head", "body"]);

/** The same, but in a drawing (`<svg>`) they do nest: many are fine, tens of thousands aren't. */
const NESTS_IN_DRAWING = new Set(["a", "td", "th", "tr", "thead", "tbody", "tfoot", "colgroup", "option"]);
const MOST_UNCLOSED = 1_000;

/** What is inside these is text to a browser, but not in a drawing: a "<" in it is written so that it is text in both. */
const RAW = new Map([
  ["script", "\\u003c"],
  ["style", "\\3c "],
  ...["textarea", "title", "iframe", "xmp", "noembed", "noframes"].map((name): [string, string] => [name, "&lt;"]),
]);

export function shallow(html: string, deepest = DEEPEST): string {
  if (!moreThan(FEW_TAGS, html)) return html;
  const out: string[] = [];
  /** Per name the ones still open, the last opened last. */
  const open = new Map<string, Opened[]>();
  /** All of them but the text styles, which stay open after what is around them ends. */
  const stack: Opened[] = [];
  let closedAround = 0;
  let depth = 0;
  /** Open drawings and formulas. */
  let drawings = 0;
  let styles = 0;
  /** Whether there was a drawing so far: from then on it isn't certain what the browser is in. */
  let drawing = false;
  const close = (tag: Opened) => {
    tag.closed = true;
    if (!tag.kept) return;
    if (STYLES.has(tag.name)) styles--;
    if (tag.name === "svg" || tag.name === "math") drawings--;
    if (!NESTS_IN_DRAWING.has(tag.name)) depth--;
  };
  let at = 0;
  while (at < html.length) {
    const start = html.indexOf("<", at);
    if (start < 0) break;
    if (start > at) out.push(html.slice(at, start));
    const closing = html[start + 1] === "/";
    if (!isLetter(html.charCodeAt(start + (closing ? 2 : 1)))) {
      const next = html[start + 1];
      if (next !== "!" && next !== "?" && !closing) {
        out.push("<");
        at = start + 1;
        continue;
      }
      at = afterComment(html, start);
      if (/^<!doctype/i.test(html.slice(start, start + 9))) out.push(html.slice(start, at));
      continue;
    }
    const tag = readTag(html, start + (closing ? 2 : 1));
    // A tag that never ends isn't shown, nor is anything after it.
    if (!tag) return out.join("");
    const { name, end, selfClosing } = tag;
    at = end;
    const whole = html.slice(start, end);
    if (closing) {
      const known = open.get(name);
      while (known?.at(-1)?.closed) known.pop();
      const ended = known?.pop();
      if (ended) close(ended);
      while (name === "ruby" && ended?.kept && RUBY.has(stack.at(-1)?.name ?? "")) {
        const aid = stack.pop()!;
        // Written out, so that it is certain.
        if (aid.kept && !aid.closed) out.push(`</${aid.name}>`);
        if (!aid.closed) close(aid);
      }
      if (ended?.kept) {
        while (!STYLES.has(name) && stack.length > 0 && closedAround < MOST_CLOSED_AROUND) {
          const inside = stack.pop()!;
          if (inside === ended) break;
          if (inside.closed) continue;
          close(inside);
          if (inside.kept) closedAround++;
        }
      }
      // The end of a tag that was left out would close another one.
      if (ended?.kept !== false) out.push(whole);
      continue;
    }
    if (EMPTY.has(name)) {
      // In a drawing only the "/" says it is empty.
      out.push(selfClosing ? whole : `${whole.slice(0, -1)} />`);
      continue;
    }
    if (selfClosing && drawings > 0) {
      // Written out, or it stays open where the browser had left the drawing already.
      out.push(`${whole.slice(0, -2)}></${name}>`);
      continue;
    }
    if (name === "svg" || name === "math") drawing = true;
    const less = RAW.get(name);
    if (less !== undefined) {
      const rest = new RegExp(`</${name}(?=[\\s/>])`, "gi");
      rest.lastIndex = end;
      const stop = rest.exec(html)?.index ?? html.length;
      out.push(whole, html.slice(end, stop).replaceAll("<", less), `</${name}>`);
      const close = stop < html.length ? readTag(html, stop + 2) : null;
      at = close ? close.end : html.length;
      continue;
    }
    if (CLOSED_BY_NEXT.has(name)) {
      out.push(whole);
      continue;
    }
    let known = open.get(name);
    if (!known) open.set(name, (known = []));
    const apart = NESTS_IN_DRAWING.has(name);
    const kept = apart ? !drawing || known.length < MOST_UNCLOSED : depth < deepest && (!STYLES.has(name) || styles < MOST_STYLES);
    const opened: Opened = { name, kept, closed: false };
    known.push(opened);
    if (!STYLES.has(name)) stack.push(opened);
    if (!kept) continue;
    if (name === "svg" || name === "math") drawings++;
    if (!apart) depth++;
    if (STYLES.has(name)) styles++;
    out.push(whole);
  }
  if (at < html.length) out.push(html.slice(at));
  return out.join("");
}

interface Opened {
  name: string;
  /** False: left out. */
  kept: boolean;
  closed: boolean;
}

function moreThan(count: number, html: string): boolean {
  let at = -1;
  for (let n = 0; n <= count; n++) if ((at = html.indexOf("<", at + 1)) < 0) return false;
  return true;
}

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;

/** Where the comment, doctype or other `<!…>`, `<?…>` or `</…>` at [start] ends. */
function afterComment(html: string, start: number): number {
  if (!html.startsWith("<!--", start)) {
    const end = html.indexOf(">", start);
    return end < 0 ? html.length : end + 1;
  }
  // "<!-->" and "<!--->" are whole comments.
  const end = /--!?>/g;
  end.lastIndex = start + 2;
  return end.exec(html) ? end.lastIndex : html.length;
}

const [QUOTE, APOSTROPHE, SLASH, EQUALS, GREATER] = [34, 39, 47, 61, 62];

/** The tag whose name starts at [from]; null when it never ends. */
function readTag(html: string, from: number): { name: string; end: number; selfClosing: boolean } | null {
  let i = from;
  const ends = (c: number) => isSpace(c) || c === SLASH || c === GREATER;
  while (i < html.length && !ends(html.charCodeAt(i))) i++;
  const name = html.slice(from, i).toLowerCase();
  while (i < html.length) {
    const c = html.charCodeAt(i);
    if (c === GREATER) return { name, end: i + 1, selfClosing: html.charCodeAt(i - 1) === SLASH };
    if (isSpace(c) || c === SLASH) {
      i++;
      continue;
    }
    // An attribute's name; a "=" can only be its first character.
    i++;
    while (i < html.length && !ends(html.charCodeAt(i)) && html.charCodeAt(i) !== EQUALS) i++;
    let next = i;
    while (isSpace(html.charCodeAt(next))) next++;
    if (html.charCodeAt(next) !== EQUALS) continue;
    i = next + 1;
    while (isSpace(html.charCodeAt(i))) i++;
    const quote = html.charCodeAt(i);
    if (quote === QUOTE || quote === APOSTROPHE) {
      const end = html.indexOf(html[i]!, i + 1);
      if (end < 0) return null;
      i = end + 1;
    } else {
      while (i < html.length && !isSpace(html.charCodeAt(i)) && html.charCodeAt(i) !== GREATER) i++;
      if (html.charCodeAt(i) === GREATER) return { name, end: i + 1, selfClosing: false };
    }
  }
  return null;
}
