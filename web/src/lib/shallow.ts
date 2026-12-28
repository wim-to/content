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

/** Open tags within a line at once (`<span>`, `<time>`): with text from right to left and blocks in them, the time to lay them out explodes. */
const MOST_INLINE = 25;
/** Of these as many again, so that a pile of `<span>` around an article doesn't cost them. */
const MEANS = new Set(["del", "ins", "mark", "picture", "q", "ruby", "sub", "sup"]);

/**
 * How many tags may count as closed by the end of the one around them (`<div><span>x</div>`), as a
 * browser does. Where it wouldn't have, that adds this much extra depth, twice, at most.
 */
const MOST_CLOSED_AROUND = 1_000;

/** Versions (`<source>`) in one `<picture>`: Chromium goes through all of them again for each that is added, and for each picture after them. */
const MOST_SOURCES = 30;
/** Pictures in one `<picture>`, which holds one: more only when it is never closed. */
const MOST_PICTURED = 300;

/** Reading aids in a `<ruby>`, which closes them: usually without an end tag, and an article can have thousands. */
const RUBY = new Set(["rt", "rp", "rb", "rtc"]);

/** Players in one text: a browser makes a whole player of each, also of one that never shows. */
const PLAYERS = new Set(["video", "audio"]);
const MOST_PLAYERS = 100;

/** An article has none of these; a browser and the article finder take long over thousands of them. What is in them stays. */
const CONTROLS = new Set(["form", "button"]);
const MOST_CONTROLS = 300;

/** Left out, what is in them stays: Chromium goes through an option again for everything that is added in it, and a few hundred nested marquees crash it. */
const NEVER = new Set(["option", "optgroup", "marquee"]);

/** Of the head of a page or hidden; a browser takes long over tens of thousands of them. The rest is left out. */
const HIDDEN = new Set(["link", "style", "template"]);
const MOST_HIDDEN = 1_000;

/**
 * What a `<fieldset>` becomes when a page has very much in them, for the article finder, which leaves them
 * out: a `<div>` with this attribute.
 */
export const FIELDSET = "data-content-fieldset";
const MUCH_IN_FIELDSETS = 3_000;

/** With fewer tags than this nothing can take long, and the HTML stays exactly as it is. */
const FEW_TAGS = 500;

/** Open summaries at once: Chromium looks for the line to show again for everything that is added in them, half a minute for a few hundred. */
const MOST_SUMMARIES = 3;
const FEW_SUMMARIES = 20;

const STYLES = new Set(["b", "big", "code", "em", "font", "i", "nobr", "s", "small", "strike", "strong", "tt", "u"]);

/** Never hold anything. */
const EMPTY = new Set(["area", "base", "basefont", "bgsound", "br", "col", "embed", "frame", "hr", "image", "img", "input", "keygen", "link", "meta", "param", "source", "track", "wbr"]);

/**
 * Which open element a next one closes, when only elements without a layout of their own are open in it:
 * `<li>` within a list in a list item closes nothing.
 */
const CLOSED_BY_NEXT = new Map([
  ["li", new Set(["li"])],
  ["dt", new Set(["dt", "dd"])],
  ["dd", new Set(["dt", "dd"])],
]);
const PARAGRAPH = new Set(["p"]);
const ENDS_PARAGRAPH = new Set(
  "address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup li main menu nav ol p pre search section summary ul".split(" "),
);

/** What the HTML standard calls special, and what separates one scope from another: nothing outside is closed from in it. */
const SPECIAL = new Set([
  ...ENDS_PARAGRAPH,
  ..."annotation-xml applet body button caption col colgroup desc foreignobject form frameset head html listing marquee math mi mn mo ms mtext noscript object optgroup option plaintext select svg table tbody td template tfoot th thead title tr".split(" "),
]);
const THROUGH_ITEM = new Set(["p", "div", "address"]);

/** In these the end tag of anything that was opened outside does nothing: it stays open. */
const BORDERS = new Set(["applet", "caption", "object", "select", "table", "td", "template", "th"]);
/** End tags that a border never stops. */
const REACHES = new Set(["template", "svg", "math", "html", "body"]);
const CELLS = new Set(["td", "th", "caption"]);
/** The end tags of a table, which a cell or caption doesn't stop. */
const TABLE_PARTS = new Set(["table", "tbody", "tfoot", "thead", "tr", "td", "th", "caption", "colgroup"]);
const DRAWING_BORDERS = new Set(["annotation-xml", "desc", "foreignobject", "mi", "mn", "mo", "ms", "mtext"]);

/** Their end tag closes nothing in them. */
const ENDS_ALONE = new Set([...STYLES, "a", "html", "head", "body", "form"]);

/** In these a list item without an end tag ends for certain; the others may not have been opened where they stood. */
const HOLDS_ITEMS = new Set("article aside blockquote dd details div dl dt figure footer header li main menu nav ol section ul".split(" "));

/** The same, but in a drawing (`<svg>`) they do nest: many are fine, tens of thousands aren't. */
const NESTS_IN_DRAWING = new Set(["a", "td", "th", "tr", "thead", "tbody", "tfoot", "colgroup"]);
const MOST_UNCLOSED = 1_000;

/** What is inside these is text to a browser, but not in a drawing: a "<" in it is written so that it is text in both. */
const RAW = new Map([
  ["script", "\\u003c"],
  ["style", "\\3c "],
  ...["textarea", "title", "iframe", "xmp", "noembed", "noframes"].map((name): [string, string] => [name, "&lt;"]),
]);

export function shallow(html: string, deepest = DEEPEST): string {
  if (!moreThan(FEW_TAGS, html) && (html.match(/<summary/gi)?.length ?? 0) <= FEW_SUMMARIES) return html;
  const out: string[] = [];
  /** Per name the ones still open, the last opened last. */
  const open = new Map<string, Opened[]>();
  /** All of them but the text styles, which stay open after what is around them ends. */
  const stack: Opened[] = [];
  /** The open ones of [BORDERS], the last opened last. */
  const borders: Opened[] = [];
  let opened = 0;
  let closedAround = 0;
  let depth = 0;
  let players = 0;
  let controls = 0;
  let summaries = 0;
  /** Open pictures, and the versions and pictures since the first of these opened. */
  let pictures = 0;
  let sources = 0;
  let pictured = 0;
  let hidden = 0;
  let based = false;
  const boxes = muchInFieldsets(html);
  /** Open drawings and formulas. */
  let drawings = 0;
  let styles = 0;
  /** Per kind: [MEANS] and the others. */
  const inline = { means: 0, others: 0 };
  /** Whether there was a drawing so far: from then on it isn't certain what the browser is in. */
  let drawing = false;
  const close = (tag: Opened) => {
    tag.closed = true;
    if (!tag.kept) return;
    if (STYLES.has(tag.name)) styles--;
    if (tag.inline) inline[tag.inline]--;
    if (tag.name === "summary") summaries--;
    if (tag.name === "picture") pictures--;
    if (tag.name === "svg" || tag.name === "math") drawings--;
    if (!NESTS_IN_DRAWING.has(tag.name)) depth--;
  };
  const specialIn = (tag: Opened) => {
    for (let i = stack.length - 1; i >= 0 && stack[i] !== tag; i--) if (!stack[i]!.closed && (SPECIAL.has(stack[i]!.name) && (drawing || !DRAWING_BORDERS.has(stack[i]!.name)))) return true;
    return false;
  };
  /** Counts the open one of [names] as closed, when nothing that isn't in [through] is open in it. */
  const endBefore = (names: Set<string>, through?: Set<string>) => {
    let within = 0;
    for (let i = stack.length - 1; i >= 0; i--) {
      const { name, closed } = stack[i]!;
      if (closed) continue;
      if (names.has(name)) {
        if (closedAround + within > MOST_CLOSED_AROUND) return;
        closedAround += within;
        for (const ended of stack.splice(i)) if (!ended.closed) close(ended);
        return;
      }
      if (SPECIAL.has(name) && !through?.has(name)) return;
      // A paragraph in a list item ends with it for certain.
      if (name !== "p") within++;
    }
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
        // Written so that it can't become a tag with what comes after something that is left out.
        out.push("&lt;");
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
    const { end, selfClosing } = tag;
    // A browser looks for the legend of a fieldset again for everything that is added in it.
    const box = boxes && tag.name === "fieldset";
    const name = box ? "div" : tag.name;
    at = end;
    if (NEVER.has(name)) continue;
    if (name === "base") {
      // Only the first one with an address counts, and a browser goes through all of them for every next one.
      if (based || !/[\s/"']href\s*=/i.test(html.slice(start, end))) continue;
      based = true;
    }
    if (!closing && HIDDEN.has(name) && ++hidden > MOST_HIDDEN && name !== "template") {
      if (name === "style") at = afterText(html, name, end);
      continue;
    }
    const written = attributes(html, start, tag);
    // Without a direction a browser works out that of a <bdi> again for everything that is added; its own comes first.
    const whole = box ? (closing ? "</div>" : `<div ${FIELDSET}${written.slice(9)}`) : name === "bdi" && !closing ? `${written.slice(0, -1)} dir="ltr">` : written;
    if (closing) {
      const known = open.get(name);
      while (known?.at(-1)?.closed) known.pop();
      const ended = known?.at(-1);
      if (ended?.kept && !ENDS_ALONE.has(name) && (!SPECIAL.has(name) || (!drawing && DRAWING_BORDERS.has(name))) && specialIn(ended)) {
        // A browser passes over it.
        out.push(whole);
        continue;
      }
      if (ended?.kept && !REACHES.has(name)) {
        while (borders.at(-1)?.closed) borders.pop();
        let i = borders.length - 1;
        if (TABLE_PARTS.has(name)) while (i >= 0 && (borders[i]!.closed || CELLS.has(borders[i]!.name))) i--;
        if ((borders[i]?.order ?? 0) > ended.order) {
          out.push(whole);
          continue;
        }
      }
      known?.pop();
      if (ended) close(ended);
      while (name === "ruby" && ended?.kept && RUBY.has(stack.at(-1)?.name ?? "")) {
        const aid = stack.pop()!;
        // Written out, so that it is certain.
        if (aid.closed) continue;
        out.push(`</${aid.name}>`);
        close(aid);
      }
      if (ended?.kept && !drawing && !ended.around?.closed && (STYLES.has(name) || name === "a")) {
        // With only such tags opened in it, they end with it. Not when what it stood in has ended: then a browser had ended it too.
        let i = stack.length;
        while (i > 0 && stack[i - 1]!.order > ended.order && (stack[i - 1]!.closed || !SPECIAL.has(stack[i - 1]!.name))) i--;
        if (i === 0 || stack[i - 1]!.order < ended.order) for (const inside of stack.splice(i)) if (!inside.closed) close(inside);
      }
      if (ended?.kept) {
        while (!ENDS_ALONE.has(name) && stack.length > 0) {
          const inside = stack.pop()!;
          if (inside === ended) break;
          if (inside.closed) continue;
          const certain = inside.name === "p" || (!drawing && (NESTS_IN_DRAWING.has(inside.name) || (HOLDS_ITEMS.has(name) && CLOSED_BY_NEXT.has(inside.name))));
          if (!certain && closedAround >= MOST_CLOSED_AROUND) {
            stack.push(inside);
            break;
          }
          if (!certain) closedAround++;
          close(inside);
        }
      }
      // Or they pile up, and every next paragraph goes through all of them.
      while (stack.at(-1)?.closed) stack.pop();
      // The end of a tag that was left out would close another one.
      if (ended?.kept !== false) out.push(whole);
      continue;
    }
    if (pictures > 0 && ((name === "source" && ++sources > MOST_SOURCES) || (name === "img" && ++pictured > MOST_PICTURED))) continue;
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
    const before = CLOSED_BY_NEXT.get(name);
    if (before) endBefore(before, THROUGH_ITEM);
    if (ENDS_PARAGRAPH.has(name)) endBefore(PARAGRAPH);
    let known = open.get(name);
    if (!known) open.set(name, (known = []));
    while (known.at(-1)?.closed) known.pop();
    const apart = NESTS_IN_DRAWING.has(name);
    const within = apart || drawings > 0 || SPECIAL.has(name) || STYLES.has(name) || RUBY.has(name) || PLAYERS.has(name) ? null : MEANS.has(name) ? "means" : "others";
    const kept = apart ? !drawing || known.length < MOST_UNCLOSED : depth < deepest && (!STYLES.has(name) || styles < MOST_STYLES) && (!within || inline[within] < MOST_INLINE) && (!PLAYERS.has(name) || players++ < MOST_PLAYERS) && (!CONTROLS.has(name) || controls++ < MOST_CONTROLS) && (!HIDDEN.has(name) || hidden <= MOST_HIDDEN) && (name !== "summary" || summaries < MOST_SUMMARIES);
    const element: Opened = { name, kept, closed: false, order: ++opened, inline: within, around: stack.at(-1) };
    known.push(element);
    if (!kept) continue;
    if (!STYLES.has(name) && name !== "a") stack.push(element);
    if (BORDERS.has(name) || (drawings > 0 && DRAWING_BORDERS.has(name))) borders.push(element);
    if (name === "svg" || name === "math") drawings++;
    if (!apart) depth++;
    if (STYLES.has(name)) styles++;
    if (within) inline[within]++;
    if (name === "summary") summaries++;
    if (name === "picture" && pictures++ === 0) sources = pictured = 0;
    out.push(whole);
  }
  if (at < html.length) out.push(html.slice(at));
  return out.join("");
}

/** Where what comes after the text of the `<style>` that opened up to [from] starts. */
function afterText(html: string, name: string, from: number): number {
  const ending = new RegExp(`</${name}(?=[\\s/>])`, "gi");
  ending.lastIndex = from;
  const stop = ending.exec(html)?.index;
  return (stop === undefined ? null : readTag(html, stop + 2)?.end) ?? html.length;
}

/** Whether there are very many tags from the first fieldset to the last one's end. Hardly any page has. */
function muchInFieldsets(html: string): boolean {
  const first = html.search(/<fieldset[\s/>]/i);
  if (first < 0) return false;
  let opened = 0;
  let last = first;
  for (const { index, 0: tag } of html.matchAll(/<\/?fieldset(?=[\s/>])/gi)) {
    opened += tag[1] === "/" ? -1 : 1;
    last = index;
  }
  return moreThan(MUCH_IN_FIELDSETS, html.slice(first, opened > 0 ? html.length : last));
}

interface Opened {
  name: string;
  /** False: left out. */
  kept: boolean;
  closed: boolean;
  /** What it counts as for [MOST_INLINE]. */
  inline: "means" | "others" | null;
  /** What it was opened in. */
  around: Opened | undefined;
  /** How many were opened up to this one. */
  order: number;
}

function moreThan(count: number, html: string): boolean {
  let at = -1;
  for (let n = 0; n <= count; n++) if ((at = html.indexOf("<", at + 1)) < 0) return false;
  return true;
}

/**
 * Every opening tag of [names] in [html], in order, read as a browser does: a ">" in an attribute is part
 * of it, and what is in a comment or an iframe is none. Those in a `<title>` and the like do come along:
 * in a drawing they are real.
 */
export function* tagsIn(html: string, ...names: string[]): Generator<{ start: number; end: number }> {
  const wanted = new Set(names);
  /** Up to where the text of the last `<title>` and the like runs: what starts in it ends in it. */
  let rawEnd = 0;
  for (let start = html.indexOf("<"), at = 0; start >= 0; start = html.indexOf("<", at)) {
    const raw = start < rawEnd;
    const closing = html[start + 1] === "/";
    if (!isLetter(html.charCodeAt(start + (closing ? 2 : 1)))) {
      at = raw || !(closing || html[start + 1] === "!" || html[start + 1] === "?") ? start + 1 : afterComment(html, start);
      continue;
    }
    const tag = readTag(html, start + (closing ? 2 : 1));
    if (raw && (!tag || tag.end > rawEnd)) {
      at = rawEnd;
      continue;
    }
    // Without an end nothing after it is a tag either.
    if (!tag) return;
    at = tag.end;
    if (closing) continue;
    if (wanted.has(tag.name)) yield { start, end: tag.end };
    if (raw || !RAW.has(tag.name)) continue;
    const ending = new RegExp(`</${tag.name}(?=[\\s/>])`, "gi");
    ending.lastIndex = tag.end;
    rawEnd = ending.exec(html)?.index ?? html.length;
    if (tag.name === "iframe") at = rawEnd;
  }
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

interface Tag {
  name: string;
  end: number;
  selfClosing: boolean;
  /** Where its `dir` attributes start that have no direction in them: `auto`, or something that may be read as it. */
  undirected: number[];
}

/**
 * [html] from [from] to the end of [tag], without a `dir="auto"`: a browser works it out again for
 * everything that is added in it. The reader finds the direction itself (sanitize.ts). It gets another name,
 * so nothing else in the tag changes.
 */
function attributes(html: string, from: number, tag: Tag): string {
  let text = "";
  for (const at of tag.undirected) {
    text += `${html.slice(from, at)}dix`;
    from = at + 3;
  }
  return text + html.slice(from, tag.end);
}

/** The tag whose name starts at [from]; null when it never ends. */
function readTag(html: string, from: number): Tag | null {
  const undirected: number[] = [];
  let i = from;
  const ends = (c: number) => isSpace(c) || c === SLASH || c === GREATER;
  while (i < html.length && !ends(html.charCodeAt(i))) i++;
  // Only these letters, as a browser does: toLowerCase also makes a "k" of the Kelvin sign.
  const name = html.slice(from, i).replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  while (i < html.length) {
    const c = html.charCodeAt(i);
    if (c === GREATER) return { name, end: i + 1, selfClosing: html.charCodeAt(i - 1) === SLASH, undirected };
    if (isSpace(c) || c === SLASH) {
      i++;
      continue;
    }
    // An attribute's name; a "=" can only be its first character.
    const attribute = i;
    i++;
    while (i < html.length && !ends(html.charCodeAt(i)) && html.charCodeAt(i) !== EQUALS) i++;
    let next = i;
    while (isSpace(html.charCodeAt(next))) next++;
    if (html.charCodeAt(next) !== EQUALS) continue;
    const named = i;
    i = next + 1;
    while (isSpace(html.charCodeAt(i))) i++;
    if (named - attribute === 3 && /^dir$/i.test(html.slice(attribute, named)) && !/^["']?(?:rtl|ltr)\b/i.test(html.slice(i, i + 5))) undirected.push(attribute);
    const quote = html.charCodeAt(i);
    if (quote === QUOTE || quote === APOSTROPHE) {
      const end = html.indexOf(html[i]!, i + 1);
      if (end < 0) return null;
      i = end + 1;
    } else {
      while (i < html.length && !isSpace(html.charCodeAt(i)) && html.charCodeAt(i) !== GREATER) i++;
      if (html.charCodeAt(i) === GREATER) return { name, end: i + 1, selfClosing: false, undirected };
    }
  }
  return null;
}
