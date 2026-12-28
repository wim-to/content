import { needsFullText } from "../src/lib/fullArticle";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractArticle } from "../src/lib/articleExtractor";
import { parseFeed } from "../src/lib/feedParser";
import { toPlainText } from "../src/lib/html";
import { sanitizeArticle } from "../src/lib/sanitize";
import { shallow } from "../src/lib/shallow";

function depth(html: string): number {
  let deepest = 0;
  const open: [Node, number][] = [[new DOMParser().parseFromString(html, "text/html"), 0]];
  while (open.length) {
    const [node, level] = open.pop()!;
    deepest = Math.max(deepest, level);
    for (const child of Array.from(node.childNodes)) open.push([child, level + 1]);
  }
  return deepest;
}

/** More tags than are left alone, none of which nests. */
const MANY = "<hr>".repeat(600);

describe("shallow", () => {
  it("leaves an ordinary article exactly as it is", () => {
    const html = "<p>One <b>two</b> <img src=a.png><br>three < four";
    expect(shallow(html)).toBe(html);
  });

  it("keeps the text of tags nested too deep", () => {
    for (const tag of ["div", "b", "span", "blockquote", "table"]) {
      const html = `${`<${tag}>x`.repeat(3000)}end`;
      expect(depth(shallow(html)), tag).toBeLessThan(600);
      expect(shallow(html).replace(/<[^>]*>/g, ""), tag).toBe(`${"x".repeat(3000)}end`);
    }
  });

  it("doesn't count what closes itself", () => {
    const html = "<p>x".repeat(1000) + `<ul>${"<li>x".repeat(1000)}</ul><table>${"<tr><td>x".repeat(1000)}</table>`;
    expect(shallow(html)).toBe(html);
  });

  it("doesn't count what the end of the tag around it closes", () => {
    const html = `${MANY}<p>${"<ruby>漢<rt>かん</ruby>".repeat(4000)}</p>${"<div><span>x</div>".repeat(900)}<h2>Next</h2><blockquote>q</blockquote>`;
    const read = (text: string) => new DOMParser().parseFromString(text, "text/html").body.innerHTML;
    expect(read(shallow(html))).toBe(read(html));
  });

  it("stays within bounds when an end tag doesn't close what seems to be in it", () => {
    for (const part of ["<li><dt>", "<svg><html>", "<trac\u212A>", "<<!---->div>", "<caption><li></caption><caption><dt></caption>", "<span><li></span><span><dt></span>", "<svg><section><li></section></svg><svg><section><dt></section></svg>", "<form><li></form><form><dt></form>", "<section><td><div></section><span></div>", "<span><div></span>", "<div><button><span></div>"]) {
      expect(depth(shallow(part.repeat(20_000))), part).toBeLessThan(2_600);
    }
  }, 60_000);

  it("counts a text style on whose end tag comes in a table that started in it", () => {
    for (const [name, part] of [
      ["font", (n: number) => `<div><font color="#${n}"><table><tr><td>text</font></td></tr></table></div>`],
      ["b", (n: number) => `<b id="${n}"><table>w</b></table>`],
      ["i", (n: number) => `<i id="${n}"><object>w</i></object>`],
    ] as const) {
      const html = shallow(Array.from({ length: 1000 }, (_, n) => part(n)).join(""));
      expect(new DOMParser().parseFromString(html, "text/html").querySelectorAll(name).length, name).toBeLessThan(25_000);
      expect(html.split(`<${name} `).length - 1, name).toBe(20);
    }
    for (const part of [
      (n: number) => `<p><b id="${n}"><table></p></b></table><p>x`,
      (n: number) => `<b id="${n}"><select></b></select><p>x`,
      (n: number) => `<table><b id="${n}"><tr><td></b></td></tr></table><p>x`,
      (n: number) => `<annotation-xml><b color="${n}"><applet></annotation-xml></b></applet><p>x`,
    ]) {
      const html = shallow(Array.from({ length: 1000 }, (_, n) => part(n)).join(""));
      expect(html.split(/<b (?:id|color)/).length - 1, part(0)).toBeLessThan(60);
    }
    // One that ends after the table, or in the cell it started in, is over.
    const fine = "<p><b>a<table><tr><td><b>x</b></td></tr></table></b></p>".repeat(300);
    expect(shallow(fine)).toBe(fine);
  });

  it("stays within bounds for any few tags over and over", () => {
    const names = "p li dt ul dl div span b a svg g math mi foreignObject section td tr table caption form button object h1 select option html body ruby rt template pre title nobr".split(" ");
    let seed = 7;
    const random = (below: number) => (seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9, ((seed ^ (seed >>> 13)) >>> 0) % below);
    for (let round = 0; round < 250; round++) {
      const some = Array.from({ length: 1 + random(4) }, () => names[random(names.length)]);
      const part = Array.from({ length: 2 + random(7) }, () => ["<", "<", "</"][random(3)] + some[random(some.length)] + ">").join("");
      expect(depth(shallow(part.repeat(3_000))), part).toBeLessThan(2_600);
    }
  }, 120_000);

  it("doesn't count paragraphs, list items and cells without an end tag", () => {
    const read = (text: string) => new DOMParser().parseFromString(text, "text/html").body.innerHTML;
    const parts = ["<p><span>x</p>", "<p><i>x</i><div>y</div>", "<div><p>x</div>", "<ul><li>x<ul><li>y</ul></ul>", "<dl><dt>x<dd><p>y</dl>", "<li><a href=x>y</a>", "<table><tr><td><p>x</table>"];
    for (const part of parts) {
      const html = `${part.repeat(900)}<h2>Next</h2><blockquote>q</blockquote>`;
      expect(read(shallow(html)), part).toBe(read(html));
    }
  }, 60_000);

  it("a < before something that is left out doesn't become a tag", () => {
    const html = `${MANY}<<!-- x -->img src="https://t.example/p.gif">`;
    expect(new DOMParser().parseFromString(shallow(html), "text/html").querySelector("img")).toBeNull();
  });

  it("leaves options out and keeps their text", () => {
    expect(shallow(`${MANY}<select><option value=1>One</option><optgroup label=x><option>Two</select>`)).toBe(`${MANY.replaceAll("<hr>", "<hr />")}<select>OneTwo</select>`);
  });

  it("takes out what a browser works out again for everything in it", () => {
    const written = MANY.replaceAll("<hr>", "<hr />");
    expect(shallow(`${MANY}<div class=a DIR = "auto" title="dir=auto">x</div><p dir=rtl>y<p dir='LTR'>z<p dir="&#97;uto">q`)).toBe(
      `${written}<div class=a dix = "auto" title="dir=auto">x</div><p dir=rtl>y<p dir='LTR'>z<p dix="&#97;uto">q`,
    );
    expect(shallow(`${MANY}<base target=_top><base href="/a"><base href="/b"><bdi class=n>x</bdi><bdi dir=rtl>y</bdi><fieldset class=f>x</fieldset>`)).toBe(
      `${written}<base href="/a" /><bdi class=n dir="ltr">x</bdi><bdi dir=rtl dir="ltr">y</bdi><fieldset class=f>x</fieldset>`,
    );
    const much = "<i></i>".repeat(1_600);
    expect(shallow(`<fieldset class=f><legend>l</legend>${much}</fieldset>`)).toBe(`<div data-content-fieldset class=f><legend>l</legend>${much}</div>`);
    expect(shallow(`<fieldset>x</fieldset>${much}`)).toBe(`<fieldset>x</fieldset>${much}`);
  });

  it("stays quick after a thousand tags closed by the one around them", () => {
    const start = performance.now();
    for (const html of [`${"<main><q>x</main>".repeat(1010)}${"<li></li>".repeat(20_000)}`, `${"<nav><q>x</nav>".repeat(1010)}${"<dir></dir>".repeat(17_000)}`]) shallow(html);
    // Was 7 seconds.
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("counts on after tags without an end that the one around them closes", () => {
    expect(depth(shallow("<div><div>x</div>".repeat(20_000)))).toBeLessThan(2_600);
    const lists = `${"<main><q>x</main>".repeat(1_100)}${"<ul><li>one<li>two</ul>".repeat(300)}`;
    const items = (html: string) => new DOMParser().parseFromString(html, "text/html").querySelectorAll("ul > li").length;
    expect(items(shallow(lists))).toBe(600);
  }, 60_000);

  it("leaves out what crashes a browser or keeps it busy, not the text", () => {
    expect(shallow("<div><marquee>x</div>".repeat(400))).toBe("<div>x</div>".repeat(400));
    const styles = shallow(`${"<link rel=x>".repeat(2_000)}${"<style>a{}</style>".repeat(2_000)}<p>after`);
    expect(styles.match(/<link/g)).toHaveLength(1_000);
    expect(styles).not.toContain("a{}");
    expect(styles.endsWith("<p>after")).toBe(true);
    expect(depth(shallow("<template>".repeat(5_000)))).toBeLessThan(600);
  });

  it("closes the right tag again after one that was left out", () => {
    const html = `${MANY}${"<i><u>".repeat(10)}<b>left out</b>${"</u></i>".repeat(10)}<b>bold</b> not`;
    expect(shallow(html).endsWith("left out" + "</u></i>".repeat(10) + "<b>bold</b> not")).toBe(true);
  });

  // Each of these is read differently by something that isn't as exact as a browser.
  const hidden: [string, string][] = [
    ["a comment that is over at once", "<!-->"],
    ["another one", "<!--->"],
    ["a comment closed with --!>", "<!-- --!>"],
    ["an attribute that starts with =", '<i ="">'],
    ["a quote inside an unquoted value", '<i a=b">'],
    ["a quote in a name", '<i a">'],
    ["a title in a drawing", "<svg><title>"],
    ["a style in a drawing", "<svg><style>"],
    ["a drawing that a paragraph ended", "<svg><p><div/>"],
    ["CDATA", "<![CDATA[>"],
    ["a closing tag that isn't one", "</ >"],
  ];
  for (const [name, start] of hidden) {
    it(`counts the tags after ${name}`, () => {
      for (const tag of ["<g>", "<div/>", "<td>", "<input>"]) expect(depth(shallow(start + tag.repeat(4000))), tag).toBeLessThan(1500);
    });
  }

  it("keeps what a script and a style say", () => {
    const html = `${MANY}<script type="application/ld+json">{"a":"<b>x</b>"}</script><p>after`;
    const script = new DOMParser().parseFromString(shallow(html), "text/html").querySelector("script")!;
    expect(JSON.parse(script.textContent!)).toEqual({ a: "<b>x</b>" });
    expect(shallow(html).endsWith("</script><p>after")).toBe(true);
  });

  it("changes nothing in the sample pages, also when they are long", () => {
    const folder = "../testdata/articles";
    for (const file of readdirSync(folder).filter((f) => f.endsWith(".json"))) {
      const page = JSON.parse(readFileSync(`${folder}/${file}`, "utf8")) as { html: string; url?: string };
      if (typeof page.html !== "string") continue;
      const long = page.html.replace(/<\/body>|$/i, (end) => `${MANY}${end}`);
      const text = (html: string) => new DOMParser().parseFromString(html, "text/html").body.innerHTML.replace(/<!--[\s\S]*?-->/g, "");
      expect(text(shallow(long)), file).toBe(text(long));
    }
  });
});

it("many drawings, or drawings nested too deep, take no longer", () => {
  const start = performance.now();
  shallow("<div>".repeat(250) + "<svg>".repeat(400_000));
  shallow("<svg></svg>".repeat(200_000));
  shallow("<b>".repeat(100_000) + "<div></div>".repeat(200_000));
  expect(performance.now() - start).toBeLessThan(5_000);
}, 60_000);

it("tags within a line are never open by the hundred: right to left, that takes a browser very long to lay out", () => {
  const depthOf = (html: string) => {
    const doc = new DOMParser().parseFromString(shallow(html), "text/html");
    return Math.max(...Array.from(doc.querySelectorAll("time, span"), (e) => { let n = 0; for (let p: Element | null = e; p; p = p.parentElement) n++; return n; }));
  };
  expect(depthOf("<time>א<hr>&nbsp;".repeat(1_000))).toBeLessThan(50);
  expect(depthOf("<span>א<p>x</p>".repeat(1_000))).toBeLessThan(50);
  // One left open in a link or a style ends with it, as in a browser; and a pile of them costs no <sup>.
  const count = (html: string, name: string) => shallow(html).split(`<${name}>`).length - 1;
  expect(count("<p>" + "<a href=x><span>x</a><sup>1</sup><b><span>y</b>".repeat(300) + "</p>", "sup")).toBe(300);
  expect(count("<span>".repeat(30) + "<p>x<sup>1</sup></p>".repeat(300) + "</span>".repeat(30), "sup")).toBe(300);
  // Closed ones all stay, also after such a run.
  const closed = "<p><span><time>x</time></span></p>".repeat(2_000);
  expect(shallow(closed)).toBe(closed);
  const after = shallow(`<div>${"<span>".repeat(600)}</div>${closed}`);
  expect(after.split("<time>").length).toBe(2_001);
});

it("a page with thousands of lines or of links to itself is read in time", () => {
  const start = performance.now();
  extractArticle(`<article><p>${"word ".repeat(400)}</p>${"<hr>\n".repeat(20_000)}<p>${"word ".repeat(400)}</p></article>`, "https://e.com/");
  needsFullText(`<p>${"word ".repeat(400)}${'<a href="https://e.com/post">x</a>'.repeat(20_000)}<a href="https://e.com/">e</a></p>`, "https://e.com/post");
  expect(performance.now() - start).toBeLessThan(10_000);
}, 60_000);

it("a page with tags that are never closed is searched for its article in time", () => {
  const start = performance.now();
  for (const tag of ["<div>", "<math>"]) extractArticle(tag.repeat(200_000 / tag.length), "https://e.com/");
  expect(performance.now() - start).toBeLessThan(15_000);
}, 60_000);

it("only a few summaries are open at once, in a short text too", () => {
  const html = "<details><summary><input>".repeat(100);
  expect(shallow(html).match(/<summary>/g)).toHaveLength(3);
  expect(shallow(html).match(/<input/g)).toHaveLength(100);
  const closed = "<details><summary>More</summary><p>text</p></details>".repeat(100);
  expect(shallow(closed)).toBe(closed);
});

it("one <picture> holds only so many versions and pictures, ordinary ones stay as they are", () => {
  const pair = '<source srcset="b.png 1x" /><img src="a.png" />';
  for (const html of [`<picture>${pair.repeat(2_000)}</picture>end`, `<picture>${pair}`.repeat(2_000) + "end"]) {
    const read = shallow(html);
    expect(read.match(/<source/g)).toHaveLength(30);
    expect(read.match(/<img/g)).toHaveLength(300);
    expect(read.endsWith("end")).toBe(true);
  }
  const ordinary = `<picture>${pair}</picture><img src="c.png" />`.repeat(1_000);
  expect(shallow(ordinary)).toBe(ordinary);
});

describe("a feed item or page with tags that are never closed", () => {
  for (const tag of ["<b> ", "<div>", "<b><p>", "<math>", "<nobr><div>"]) {
    it(`${tag.trim()} is read in time`, () => {
      const html = `<img src="https://e.com/a.png">${tag.repeat(200_000 / tag.length)}end`;
      const start = performance.now();
      const feed = parseFeed(`<rss version="2.0"><channel><title>t</title><item><guid>1</guid><title>x</title><description><![CDATA[${html}]]></description></item></channel></rss>`, "https://e.com/f");
      expect(feed!.items[0]!.imageUrl).toBe("https://e.com/a.png");
      expect(toPlainText(html).endsWith("end")).toBe(true);
      expect(sanitizeArticle(html, "https://e.com/")).toContain("end");
      expect(performance.now() - start).toBeLessThan(15_000);
    }, 60_000);
  }
});
