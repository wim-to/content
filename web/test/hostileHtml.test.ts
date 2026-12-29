import { describe, expect, it } from "vitest";
import { resolver } from "../src/lib/anchors";
import { cleanEmail } from "../src/lib/emailCleanup";
import { parseFeed } from "../src/lib/feedParser";
import { escapeHtml, toPlainText } from "../src/lib/html";
import { keyOfLink } from "../src/lib/items";
import { MAX_NAME_LENGTH } from "../src/lib/library";
import { parsePageInfo } from "../src/lib/pageInfo";
import { sanitizeArticle } from "../src/lib/sanitize";

const BASE = "https://site.example/a";

/** A feed, email or page made to freeze the app: the same unfinished bit, thousands of times. */
const SNIPPETS = ["<script>", "<style>", "<script", "<p ", "<br", "</div ", "<a href='", "<!--", "<![CDATA[", "&", "&amp", "&#", "<img src=", "\u200c\u00a0", "style=\"", "url(", " ", "\n", "<x", "<a".padEnd(20_000, "b")];
const SIZE = 200_000;

it("a tel: or sms: link keeps its words, without a link to the app itself", () => {
  const html = sanitizeArticle('<p><a href="tel:+3212345">Call</a> <a href="https://x.test/b">b</a></p>', "https://x.test/a");
  expect(html).toContain("<a>Call</a>");
  expect(html).toContain('href="https://x.test/b"');
});

it("a formula without its size stays in its sentence, and an embed's words for old browsers stay out of a preview", () => {
  const tex = '<img src="https://s0.test/latex.php?latex=n" alt="{n}" class="latex" />';
  expect(sanitizeArticle(`<p>Let ${tex} be a prime</p>`, BASE)).toBe("<p>Let {n} be a prime</p>");
  expect(sanitizeArticle('<p><img src="https://x.test/eq.png" alt="\\displaystyle x^2" class="latex"></p>', BASE)).toContain("<img");
  expect(sanitizeArticle('<p><img src="https://x.test/latex-tips.png" alt="Tips" class="wp-image-1"></p>', BASE)).toContain("<img");
  expect(sanitizeArticle('<p><img src="https://x.test/n.jpg" alt="Lesson" class="math-lesson"></p>', BASE)).toContain("<img");
  expect(sanitizeArticle('<figure><img src="https://x.test/n.jpg" alt="x" class="latex"></figure>', BASE)).toContain("<img");
  expect(toPlainText("How to use the <video> tag in <iframe> pages")).toBe("How to use the tag in pages");
  expect(toPlainText('Start. <iframe src="https://x.test/"><a href="https://x.test/">https://x.test/</a></iframe> End.')).toBe("Start. End.");
});

describe("texts made to freeze the app", () => {
  const feed = (html: string) => `<rss><channel><title>F</title><item><guid>1</guid><title>${escapeHtml(html)}</title><description>${escapeHtml(html)}</description></item></channel></rss>`;
  const readers: Record<string, (html: string) => unknown> = {
    toPlainText,
    cleanEmail,
    parseFeed: (html) => parseFeed(feed(html), BASE),
    parsePageInfo: (html) => parsePageInfo(html, BASE),
  };
  for (const [name, read] of Object.entries(readers)) {
    it(`${name} takes time in step with the length`, () => {
      const slow: string[] = [];
      for (const snippet of SNIPPETS) {
        const html = snippet.repeat(Math.ceil(SIZE / snippet.length));
        const start = performance.now();
        read(html);
        const took = performance.now() - start;
        if (took > 3000) slow.push(`${JSON.stringify(snippet)}: ${Math.round(took)} ms`);
      }
      expect(slow).toEqual([]);
    }, 60_000);
  }

  it("still leaves scripts and styles out of a title", () => {
    expect(toPlainText("One<script>alert(1)</script>two <style>p{}</style><p>three</p><br/>four")).toBe("One two three four");
    expect(toPlainText("<table><tr><th>Land</th><td>12</td></tr></table>")).toBe("Land 12");
    expect(toPlainText("a < b and 1<2")).toBe("a < b and 1<2");
  });
});

describe("texts made to freeze the app, inside one page", () => {
  const quick = (run: () => unknown) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(3000);
  };

  it("reads long text before a view in browser link once", () => {
    quick(() => cleanEmail("<p>Can't see this email" + " ".repeat(200_000) + 'x <a href="https://a.example/v">View in browser</a></p>'));
  });

  it("reads a drawing's color with a long gap in it once", () => {
    quick(() => sanitizeArticle(`<svg><path fill="url(#a)${" ".repeat(200_000)}!" d="M0 0"/></svg>`, BASE));
  });

  it("finds many highlights that each stand in many places", () => {
    const text = "the cat sat ".repeat(20_000);
    const find = resolver(text);
    quick(() => {
      for (let i = 0; i < 100; i++) find({ id: `${i}`, quote: "the cat", prefix: "sat ", suffix: " sat", occurrence: i, note: "", createdAt: 1 });
    });
  });
});

describe("what an article can't do from inside a drawing or an image map", () => {
  const clean = (html: string) => sanitizeArticle(html, BASE, false);

  it("has no links that open in place of the app", () => {
    const svg = clean('<p>x</p><svg><a xlink:href="https://evil.example/"><text>Tap</text></a><use xlink:href="https://evil.example/a.svg#x"/></svg>');
    expect(svg).not.toContain("evil.example");
    expect(clean('<img src="https://x.example/a.png" usemap="#m"><map name="m"><area shape="default" href="https://evil.example/"></map>')).not.toMatch(/evil\.example|usemap|<area/i);
  });

  it("loads nothing through paint", () => {
    for (const value of ["url(https://evil.example/x)", "URL( 'https://evil.example/x')", "u\\72l(https://evil.example/x)", "url(#a) url(https://evil.example/x)", "image-set('https://evil.example/x' 1x)"])
      for (const name of ["fill", "stroke", "mask", "filter", "clip-path", "marker-end"]) expect(clean(`<svg><rect width="9" ${name}="${value}"/></svg>`), `${name}=${value}`).not.toContain("evil.example");
  });

  it("keeps a drawing's own colors and references", () => {
    expect(clean('<svg><defs><linearGradient id="g"></linearGradient></defs><rect fill="url(#g)" stroke="red" transform="rotate(3)"/></svg>')).toMatch(/fill="url\(#g\)".*stroke="red".*transform="rotate\(3\)"/);
  });
});

it("a post's quote with its name repeated in one tag is read in time", () => {
  const start = performance.now();
  sanitizeArticle(`<blockquote class="${"bluesky-embed ".repeat(20_000)}">`, BASE);
  sanitizeArticle(`<blockquote ${'class="bluesky-embed '.repeat(10_000)}`, BASE);
  expect(performance.now() - start).toBeLessThan(3000);
});

it("Arabic and Hebrew blocks start at the right, with their lists and quotes; the rest stays as it is", () => {
  const html = sanitizeArticle('<p>مرحبا بالعالم</p><ul><li>١. שלום</li></ul><p>Hello <b>שלום</b></p><blockquote><p dir="ltr">שלום</p></blockquote>', BASE);
  expect(html).toBe('<p dir="rtl">مرحبا بالعالم</p><ul dir="rtl"><li dir="rtl">١. שלום</li></ul><p dir="ltr">Hello <b>שלום</b></p><blockquote dir="rtl"><p dir="ltr">שלום</p></blockquote>');
  expect(sanitizeArticle("<p>Hello</p>", BASE)).toBe("<p>Hello</p>");
});

it("a title or address of megabytes is cut or left out: the phone couldn't read its row back", () => {
  const long = "x".repeat(3_000_000);
  const info = parsePageInfo(`<meta property="og:title" content="${long}"><meta property="og:image" content="https://a.example/${long}">`, BASE);
  expect(info.title!.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  expect(info.imageUrl).toBeNull();
  expect(keyOfLink(`https://a.example/${long}`)).toBeNull();
});

it("a placeholder doesn't hide the picture's real address", () => {
  const real = "https://c.example/real.jpg";
  for (const tag of [
    `<img src="data:image/gif;base64,R0" data-src="${real}" srcset="data:image/gif;base64,R0" data-srcset="${real} 800w">`,
    `<img src="${real}" srcset="data:image/gif;base64,R0">`,
    `<img src="${real}" data-src="">`,
  ]) {
    expect(sanitizeArticle(tag, BASE)).toContain(`src="${real}"`);
    expect(parseFeed(`<rss><channel><title>F</title><item><guid>1</guid><title>T</title><description>${escapeHtml(tag)}</description></item></channel></rss>`, BASE).items[0]!.imageUrl).toBe(real);
  }
});

it("cells over a thousand rows and columns don't pile up", () => {
  const spans = (html: string) => Array.from(html.matchAll(/(?:col|row)?span="(\d+)"/g), (m) => Number(m[1])).reduce((a, b) => a + b, 0);
  expect(spans(sanitizeArticle(`<table>${'<tr><td rowspan="1000" colspan="1000">a</td><td>b</td></tr>'.repeat(200)}</table>`, BASE))).toBeLessThan(51_000);
  expect(spans(sanitizeArticle(`<table>${'<colgroup><col span="1000"></colgroup>'.repeat(200)}<tr><td>a</td></tr></table>`, BASE))).toBeLessThan(51_000);
  // To the end of the table, over a thousand columns.
  expect(sanitizeArticle(`<table>${'<tr><td rowspan="0" colspan="1000">a</td></tr>'.repeat(9)}${"<tr><td>x</td></tr>".repeat(10_000)}</table>`, BASE)).not.toContain("span=");
  const real = `<table><tbody>${'<tr><td rowspan="2" colspan="3">a</td></tr><tr><td>b</td></tr>'.repeat(500)}</tbody></table>`;
  expect(sanitizeArticle(real, BASE)).toBe(real);
});
