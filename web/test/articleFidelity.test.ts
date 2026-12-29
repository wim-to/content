import { describe, expect, it } from "vitest";
import { extractArticle } from "../src/lib/articleExtractor";
import { removeHidden } from "../src/lib/emailCleanup";
import { parseFeed } from "../src/lib/feedParser";
import { toPlainText } from "../src/lib/html";
import { sanitizeArticle } from "../src/lib/sanitize";
import { shallow, tagsIn } from "../src/lib/shallow";
import { onlyFeed, repairedXml } from "../src/lib/xmlRepair";

/** What a site wrote stays as it wrote it (audit 7). Android's ArticleFidelityTest has the same cases. */
const BASE = "https://site.example/a";
const shown = (html: string) => sanitizeArticle(html, BASE);
const page = (html: string) => new DOMParser().parseFromString(shown(html), "text/html").body;

describe("tags", () => {
  it("are read whole, with a > in an attribute, and not in comments", () => {
    const html = '<!-- <img src=a> --><img alt="a > b" src="x"><image><IMG src=y><img src="z';
    expect(Array.from(tagsIn(html, "img"), ({ start, end }) => html.slice(start, end))).toEqual(['<img alt="a > b" src="x">', "<IMG src=y>"]);
  });

  it("a picture whose description has a > shows, and a tracking pixel with one doesn't", () => {
    expect(page('<p>t</p><img alt="a > b" src="https://i.example/1.jpg">').querySelector("img")?.getAttribute("alt")).toBe("a > b");
    expect(page('<p>t</p><img alt="a > b" style="width:1px;height:1px" src="https://i.example/1.gif">').querySelector("img")).toBeNull();
  });

  it("an iframe's fallback goes with it, also with a > in its title", () => {
    const body = page('<iframe title="a > b" src="https://www.youtube.com/embed/abc123XYZ_-"><p>No frames?</p></iframe><p>After</p>');
    expect(body.textContent).not.toContain("No frames?");
    expect(body.textContent).toContain("After");
    expect(body.innerHTML).toContain("abc123XYZ_-");
  });

  it("an iframe loaded once you scroll to it is a player too", () => {
    for (const src of ['src="about:blank" data-src="https://www.youtube.com/embed/abc123XYZ_-"', 'data-lazy-src="https://www.youtube.com/embed/abc123XYZ_-"'])
      expect(shown(`<p>t</p><iframe ${src}></iframe>`)).toContain("abc123XYZ_-");
  });
});

describe("pictures in a sentence", () => {
  it("an emoji picture becomes the emoji, and no class of the site stays", () => {
    const body = page('<p class="flex hidden">Nice <img class="wp-smiley emoji" alt="🙂" src="https://s.w.org/1.svg"> day</p>');
    expect(body.textContent).toBe("Nice 🙂 day");
    expect(body.querySelector("[class]")).toBeNull();
  });

  it("a small drawing keeps its size, a large one is as wide as the text", () => {
    const small = page('<p>a <svg width="16" height="16" viewBox="0 0 16 16"><rect width="4" height="4"></rect></svg></p>').querySelector("svg")!;
    expect([small.getAttribute("class"), small.getAttribute("width"), small.querySelector("rect")?.getAttribute("width")]).toEqual(["small", "16", "4"]);
    const byBox = page('<p>a <svg viewBox="0 0 24 24"><path d="M0 0"></path></svg></p>').querySelector("svg")!;
    expect(byBox.getAttribute("width")).toBe("24");
    const large = page('<svg width="800" height="400" viewBox="0 0 800 400"><rect width="4" height="4"></rect></svg>').querySelector("svg")!;
    expect([large.getAttribute("class"), large.getAttribute("width")]).toEqual([null, null]);
  });
});

describe("text", () => {
  it("keeps a lone <, and words of two blocks apart", () => {
    expect(toPlainText("Is x<y?")).toBe("Is x<y?");
    expect(toPlainText("<b>I</b> <3 you")).toBe("I <3 you");
    expect(toPlainText('Read <b>on</b> <a href="https://x')).toBe("Read on");
    expect(toPlainText("<dl><dt>A</dt><dd>B</dd></dl><section>C</section>D<hr>E")).toBe("A B C D E");
  });
});

describe("feeds", () => {
  const item = (inner: string) => parseFeed(`<rss version="2.0"><channel><title>F</title><item><title>T</title><guid>1</guid>${inner}</item></channel></rss>`, BASE).items[0];

  it("an author is a name, not the address before it", () => {
    expect(item("<author>ann@site.example (Ann Lee)</author>").author).toBe("Ann Lee");
    expect(item("<author>ann@site.example</author>").author).toBe("ann@site.example");
    expect(item("<author>Ann (editor)</author>").author).toBe("Ann (editor)");
    expect(item("<author>ann@site.example ( )</author>").author).toBe("ann@site.example ( )");
  });

  it("one line break in an XHTML text is one", () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>F</title><entry><id>1</id><title>T</title><content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml">a<br/>b<hr/></div></content></entry></feed>`;
    expect(parseFeed(atom, BASE).items[0].html).not.toMatch(/<\/(br|hr)>/);
  });
});

/** Within a second, also on a slow computer: these took minutes. */
const quick = (work: () => void) => {
  const start = performance.now();
  work();
  expect(performance.now() - start).toBeLessThan(1000);
};

describe("what could keep the app busy", () => {
  const item = (author: string) => parseFeed(`<rss version="2.0"><channel><title>F</title><item><title>T</title><guid>1</guid><author>${author}</author></item></channel></rss>`, BASE).items[0].author;

  it("an author of thousands of brackets", () => {
    for (const author of ["a@" + "(".repeat(20_000) + ")", "a@".repeat(20_000) + "(".repeat(20_000) + ")", "a@b".repeat(20_000)]) quick(() => expect(item(author)).toBe(author));
    expect(item("a@b.c (Ann) (Bob)")).toBe("a@b.c (Ann) (Bob)");
    expect(item("a@b.c (Ann (editor))")).toBe("Ann (editor)");
  });

  it("a letter size of thousands of zeros", () => {
    quick(() => removeHidden(`<div style="font-size:0"><i style="font-size:${"0".repeat(45_000)}"></i>x</div>`));
  });

  it("tags without an end, in a title or not", () => {
    for (const piece of ["<title>", "<title><img ", '<title><a x="', "<iframe>", "<title><!--", "<img ", "<!--", "</a <title>"]) quick(() => Array.from(tagsIn(piece.repeat(40_000), "img", "iframe")));
  });
});

describe("tags as a browser reads them", () => {
  const found = (html: string) => Array.from(tagsIn(html, "img", "iframe"), ({ start, end }) => html.slice(start, end));

  it("the start of a comment in an attribute or a title hides nothing", () => {
    expect(found('<p title="<!--"><img src="a">')).toEqual(['<img src="a">']);
    expect(found('<title><!--</title><img src="a">')).toEqual(['<img src="a">']);
    expect(found('<iframe src="a"><!-- none <img> </iframe><iframe src="b"></iframe>')).toEqual(['<iframe src="a">', '<iframe src="b">']);
    expect(found('<!-- <img src="a"> --><p title="<img>"><img src="b">')).toEqual(['<img src="b">']);
  });

  it("a drawing or picture as wide as the text isn't an icon", () => {
    expect(page('<svg width="100%" viewBox="0 0 40 20"><path d="M0 0h1"/></svg>').querySelector("svg")!.classList).not.toContain("small");
    expect(page('<svg width="1em" height="1em" viewBox="0 0 24 24"><path d="M0 0h1"/></svg>').querySelector("svg")!.classList).toContain("small");
    expect(page('<img src="https://a.example/a.png" width="100%" height="40">').querySelector("img")!.classList).not.toContain("small");
  });

  it("a tag cut off at the end shows nowhere", () => {
    for (const end of ["<br/", "<br /", "<strong class", '<a href="x', "<b"]) expect(toPlainText("a " + end)).toBe("a");
    expect(toPlainText("is x <y or not")).toBe("is x <y or not");
  });
});

describe("newsletters", () => {
  it("columns inside letters of size 0 stay, a hidden line goes", () => {
    const columns = '<div style="font-size:0"><div style="display:inline-block;font-size:16px">Column</div></div>';
    expect(removeHidden(columns)).toBe(columns);
    expect(removeHidden('<div style="font-size:0"><span>Hidden</span></div>x')).toBe("x");
    expect(removeHidden('<p>a<img src="https://t.example/o" style="display: none">b<img src="https://t.example/p"></p>')).toBe('<p>ab<img src="https://t.example/p"></p>');
    expect(removeHidden('<div style="font-size:0"><span style="font-size:0px">Hidden</span></div>x')).toBe("x");
    expect(removeHidden('<div style="font-size:0;max-height:0"><span style="font-size:14px">Hidden</span></div>x')).toBe("x");
  });
});

describe("the text of a page", () => {
  const sentence = "This is a sentence of the article that is long enough to be read as one. ";
  const article = (middle: string) => `<html><head><title>T</title></head><body><article><h1>T</h1><p>${sentence.repeat(4)}</p>${middle}<p>${sentence.repeat(4)}</p></article></body></html>`;

  it("keeps a short list, without a trace of how", () => {
    const html = extractArticle(article(`<p>${sentence}You need these three things:</p><ul><li>Flour</li><li>Two eggs</li><li>Milk</li></ul>`), BASE)!;
    expect(toPlainText(html)).toContain("Flour Two eggs Milk");
    expect(html).not.toContain("\uE000");
    expect(html).toContain("Milk</li>");
  });

  it("keeps a player that loads later", () => {
    expect(extractArticle(article('<iframe src="about:blank" data-src="https://www.youtube.com/embed/abc123XYZ_-"></iframe>'), BASE)).toContain("youtube.com/embed/abc123XYZ_-");
  });

  const text = (middle: string) => toPlainText(extractArticle(article(middle), BASE)!);

  it("keeps every short list of a recipe or a review", () => {
    expect(text("<h2>Ingredients</h2><p>For the dough:</p><ul><li>Flour</li><li>Water</li></ul><p>For the sauce:</p><ul><li>Tomato</li><li>Basil</li></ul>")).toMatch(/Flour Water[^]*Tomato Basil/);
    expect(text("<p><strong>Pros</strong></p><ul><li>Fast</li><li>Cheap</li></ul><p><strong>Cons</strong></p><ul><li>Loud</li><li>Heavy</li></ul>")).toMatch(/Fast Cheap[^]*Loud Heavy/);
  });

  it("leaves out a list of links to elsewhere", () => {
    expect(text('<div class="related"><h3>Related</h3><ul><li><a href="/1">One story</a></li><li><a href="/2">Two story</a></li></ul></div>')).not.toContain("Two story");
  });

  it("shows a formula as it was written", () => {
    const math = '<math><semantics><mrow><msup><mi>x</mi><mn>2</mn></msup></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math>';
    expect(shown(extractArticle(article(`<p>${sentence}Since <span class="katex"><span class="katex-mathml">${math}</span><span class="katex-html" aria-hidden="true">x2</span></span> holds.</p>`), BASE)!)).toContain("<code>x^2</code>");
    expect(toPlainText(`a ${math} b`)).not.toContain("x^2");
  });

  it("shows a formula that KaTeX drew twice once", () => {
    const katex = '<span class="katex"><span class="katex-mathml"><math><mi>x</mi></math></span><span class="katex-html" aria-hidden="true"><span>x</span></span></span>';
    expect(sanitizeArticle(`<p>a ${katex} b</p>`, BASE).match(/x/g)).toHaveLength(1);
    expect(toPlainText(`a ${katex} b`)).toBe("a x b");
    // The feed emptied the first copy, or another formula has only one.
    expect(toPlainText('a <span class="katex-mathml"></span><span class="katex-html">x</span> b')).toBe("a x b");
    expect(toPlainText('a <span class="katex-mathml">x</span> <i>b</i> <span class="katex-html">y</span>')).toBe("a x b y");
  });

  it("isn't kept busy by forms made for it", () => {
    quick(() => extractArticle(article(`<p>${sentence}</p>${"<form><input>".repeat(20_000)}`), BASE));
    quick(() => extractArticle(article(`<p>${sentence}</p>${"<form><input></form>".repeat(10_000)}`), BASE));
    quick(() => extractArticle(article(`<p>${sentence}</p><form>${"<button></button>".repeat(10_000)}</form>`), BASE));
  });

  it("isn't kept busy by lists or formulas made for it", () => {
    quick(() => extractArticle(article(`<p>${sentence}</p><ul><li>${"1min".repeat(25_000)} x</li></ul>`), BASE));
    quick(() => toPlainText(`<math>${"<annotation>x</annotation>".repeat(10_000)}</math>`));
  });

  it("doesn't double the lines of code that has them already", () => {
    for (const code of ["<li>a = 1</li>\n<li>b = 2</li>\n", "<li>a = 1\n</li><li>b = 2\n</li>"]) {
      const html = extractArticle(article(`<p>${sentence}</p><pre><ol>${code}</ol></pre>`), BASE)!;
      expect(html).not.toMatch(/a = 1\s*\n\s*\n/);
      expect(html).toContain("b = 2");
    }
  });

  it("keeps the lines of code with an element for each", () => {
    for (const code of ["<div>a = 1</div><div></div><div>b = 2</div>", "<table><tr><td>a = 1</td></tr><tr><td></td></tr><tr><td>b = 2</td></tr></table>", "<ol><li>a = 1</li><li></li><li>b = 2</li></ol>", "<div>a = 1<br></div><div><br></div><div>b = 2<br></div>"]) {
      expect(extractArticle(article(`<p>${sentence}</p><pre>${code}</pre>`), BASE)).toContain("a = 1\n\nb = 2");
    }
  });

  it("keeps the cells of a table of one column apart", () => {
    const html = extractArticle(article(`<p>${sentence}</p><table><tr><td>First <b>line</b></td></tr><tr><td></td></tr><tr><td>Second</td></tr></table>`), BASE)!;
    expect(toPlainText(html)).toContain("First line Second");
    expect(html).toMatch(/line<\/(?:b|strong)><\/p>\s*<p>Second/);
  });

  it("keeps the lines of code written as a list", () => {
    expect(extractArticle(article(`<p>${sentence}</p><pre><ol><li>a = 1</li><li>b = 2</li></ol></pre>`), BASE)).toMatch(/a = 1\s*\n[^]*b = 2/);
  });
});

describe("damaged feeds", () => {
  const titled = (title: string, text = "x") => `<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><item><title>${title}</title><guid>1</guid><description>${text}</description></item></channel></rss>`;
  const first = (xml: string) => parseFeed(xml, BASE).items[0];

  it("with characters XML has no place for are read without them", () => {
    expect(first(titled("Bad\u0008 ctl")).title).toBe("Bad ctl");
    expect(first(titled("Bad&#8; ctl", "x&#x1F;y")).title).toBe("Bad ctl");
    expect(first(titled("A &#55357;&#56832;")).title).toBe("A \u{1F600}");
    expect(first(titled("Q&A & more")).title).toBe("Q&A & more");
    expect(first(titled("<![CDATA[a & b]]>\u0001")).title).toBe("a & b");
  });

  it("with something around them, or prefixes they don't explain, are read", () => {
    expect(first("<br />\n<b>Warning</b>: something in line 3<br />\n" + titled("T") + "\n<!-- cached --><script>x</script>").title).toBe("T");
    expect(first(titled("T").replace("<guid>", "<dc:creator>Ann</dc:creator><guid>")).author).toBe("Ann");
  });

  it("of a megabyte are given up at once", () => {
    for (const piece of ["&", "&#8;", "<!--", "<![CDATA[", "&#55357;", "a:b ", "\u0001"])
      quick(() => {
        const text = "<rss><channel><title>" + piece.repeat(1_000_000 / piece.length);
        repairedXml(text);
        onlyFeed(text);
      });
  });
});

describe("forms and players", () => {
  it("what a form says stays, the form goes", () => {
    const body = page('<form action="/x"><p>Read this</p><button>Send</button></form>');
    expect(body.querySelector("p")!.textContent).toBe("Read this");
    expect(body.querySelector("form, button")).toBeNull();
  });

  it("no more players than a page can carry, all the text", () => {
    const html = shallow('<video src="https://a.example/1.mp4"></video><p>x</p>'.repeat(3000));
    expect(html.match(/<video/g)!.length).toBe(100);
    expect(html.match(/<p>x/g)!.length).toBe(3000);
  });
});
