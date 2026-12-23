import { describe, expect, it } from "vitest";
import { extractArticle } from "../src/lib/articleExtractor";
import { removeHidden } from "../src/lib/emailCleanup";
import { parseFeed } from "../src/lib/feedParser";
import { toPlainText } from "../src/lib/html";
import { sanitizeArticle } from "../src/lib/sanitize";
import { tagsIn } from "../src/lib/shallow";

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
});
