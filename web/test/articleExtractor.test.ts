import { describe, expect, it } from "vitest";
import { extractArticle, introsAsParagraphs } from "../src/lib/articleExtractor";
import { toPlainText } from "../src/lib/html";

/** The sample pages in testdata/articles. The Android app runs this same extractor, so they hold for both apps. */
interface Sample {
  about: string;
  url: string;
  html: string;
  text: string[];
  htmlContains: string[];
  absent: string[];
  noArticle: boolean;
}

const files = import.meta.glob<Sample>("../../testdata/articles/*.json", { eager: true, import: "default" });
const samples = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, sample]) => [path.split("/").pop()!, sample] as const);

describe("sample pages (testdata/articles)", () => {
  it("has the sample pages", () => expect(samples.length).toBeGreaterThan(5));

  for (const [file, sample] of samples) {
    it(`${file}: ${sample.about}`, () => {
      const article = extractArticle(sample.html, sample.url);
      if (sample.noArticle) {
        expect(article).toBeNull();
        return;
      }
      expect(article).not.toBeNull();
      const text = toPlainText(article!);
      for (const t of sample.text) expect(text, article!).toContain(t);
      for (const h of sample.htmlContains) expect(article, article!).toContain(h);
      for (const a of sample.absent) expect(article, article!).not.toContain(a);
    });
  }

  it("gives no article for empty or broken pages", () => {
    expect(extractArticle("", "https://example.com/")).toBeNull();
    expect(extractArticle("not < html > at all", "https://example.com/")).toBeNull();
  });
});

describe("extractArticle", () => {
  const paragraph = "This is a sentence of the real article, with enough words, commas and length to count as a paragraph of text.";
  const page = (body: string) => `<!DOCTYPE html><html><head><title>Page</title></head><body>${body}</body></html>`;

  it("finds the article without an article tag by its paragraphs", () => {
    const article = extractArticle(
      page(`<div class="menu"><a href="/a">Link one</a><a href="/b">Link two</a></div>
        <div class="content-wrapper"><div class="post-body">${`<p>${paragraph}</p>`.repeat(7)}</div></div>`),
      "https://example.com/",
    )!;
    expect(article.match(/<p>/g)).toHaveLength(7);
    expect(article).not.toContain("Link one");
  });

  it("keeps sections split over sibling containers", () => {
    const article = extractArticle(
      page(`<main><section><p>First part. ${paragraph}</p><p>${paragraph}</p></section>
        <section><p>Second part. ${paragraph}</p><p>${paragraph}</p></section></main>`),
      "https://example.com/",
    )!;
    expect(article).toContain("First part");
    expect(article).toContain("Second part");
  });

  it("gives no article for a page with only a menu and a line", () => {
    expect(extractArticle(page('<nav><a href="/">Home</a></nav><p>Too short.</p>'), "https://example.com/")).toBeNull();
  });

  it("keeps only the tags the reader shows, with absolute addresses", () => {
    const article = extractArticle(
      page(`<article><p>${paragraph} <span class="x" style="color:red">Styled</span> <a href="../up" onclick="x()">up</a></p>
        <p>${paragraph}</p><img src="pic.jpg" srcset="pic-2x.jpg 2x" onerror="x()"><p>${paragraph}</p></article>`),
      "https://example.com/a/b",
    )!;
    expect(article).toContain('<a href="https://example.com/up">up</a>');
    expect(article).toContain('src="https://example.com/a/pic.jpg"');
    expect(article).toContain('srcset="https://example.com/a/pic-2x.jpg 2x"');
    // Commas inside an address (Substack's image server) are no separators.
    const substack = "https://substackcdn.com/image/fetch/w_1456,c_limit,f_auto/https%3A%2F%2Fs3.example%2Fpic.png";
    const withCommas = extractArticle(
      page(`<article><p>${paragraph}</p><p>${paragraph}</p><img src="${substack}" srcset="${substack} 1456w, ${substack.replace("1456", "424")} 424w"><p>${paragraph}</p></article>`),
      "https://example.com/a/b",
    );
    expect(withCommas).toContain(`srcset="${substack} 1456w, ${substack.replace("1456", "424")} 424w"`);
    for (const word of ["span", "style", "onclick", "onerror", "class"]) expect(article).not.toContain(word);
  });
});

describe("introsAsParagraphs (#364)", () => {
  const intro = "Moeten we de schil van groenten en fruit leren eten? Net datgene wat we vaak weggooien, bevat extra veel vezels.";

  it("makes an intro heading at the top, after its pictures, a bold paragraph", () => {
    expect(introsAsParagraphs(`<h2>${intro}</h2><p>Text.</p>`)).toBe(`<p><strong>${intro}</strong></p><p>Text.</p>`);
    expect(introsAsParagraphs(`<figure><img src="a.jpg"><figcaption>A picture.</figcaption></figure><h2>Short, but a sentence.</h2><p>Text.</p>`))
      .toContain("<p><strong>Short, but a sentence.</strong></p>");
    // A quote after the full stop still ends the sentence.
    expect(introsAsParagraphs(`<h2>“We doen wat ons aangeleerd is.”</h2><p>Text.</p>`)).toContain("<p><strong>“We doen");
  });

  it("makes a long sentence heading anywhere a bold paragraph", () => {
    expect(introsAsParagraphs(`<p>Text.</p><h3>${intro}</h3>`)).toBe(`<p>Text.</p><p><strong>${intro}</strong></p>`);
  });

  it("keeps real headings", () => {
    const html = `<h2>Zonde van de schil</h2><p>Text.</p><h2>Even lekker, sneller verzadigd</h2><p>Text.</p><h2>Waarom niet?</h2>`;
    expect(introsAsParagraphs(html)).toBe(html);
  });
});

describe("what stays of a page", () => {
  const paragraph = "This is a sentence of the real article, with enough words, commas and length to count as a paragraph of text.";
  const article = (middle: string) =>
    extractArticle(`<!DOCTYPE html><html><head><title>Page</title></head><body><article><h1>Page</h1>${`<p>${paragraph}</p>`.repeat(4)}${middle}<p>${paragraph}</p></article></body></html>`, "https://example.com/a")!;

  it("tables with data, and where a numbered list starts", () => {
    const html = article('<table><thead><tr><th colspan="2">City</th><th>People</th></tr></thead><tbody><tr><td>Ghent</td><td>East</td><td>270,000</td></tr></tbody></table><ol start="4"><li>Four</li></ol>');
    expect(html).toContain('<th colspan="2">City</th>');
    expect(html).toMatch(/<td>Ghent<\/td>\s*<td>East<\/td>\s*<td>270,000<\/td>/);
    expect(html).toContain('<ol start="4">');
  });

  it("not a table that only lays out the page", () => {
    expect(article("<table><tr><td>One cell only</td></tr></table>")).not.toContain("<td");
    expect(article(`<table><tr><td>Menu</td><td>${`<p>${paragraph}</p>`.repeat(6)}</td></tr></table>`)).not.toContain("<td");
  });

  it("a real picture that is only about emoji", () => {
    expect(article('<p>Look:</p><p><img src="https://a.example/emoji/hero.jpg" alt="The first emoji set, shown in Tokyo" width="1200"></p>')).toContain("hero.jpg");
  });

  it("the character of an emoji", () => {
    expect(article('<p>Well done <img src="https://s.w.org/images/core/emoji/15/72x72/1f389.png" alt="🎉" class="wp-smiley"> all</p>')).toContain("Well done 🎉 all");
  });

  it("players the reader knows, by their own address", () => {
    const frames = article(["https://mastodon.social/@a/1/embed", "https://embed.reddit.com/r/a/comments/b/", "https://www.youtube.com/embed/abcdefghijk", "https://ads.netflix.com/x", "https://ads.example/?u=youtube.com"].map((src) => `<p>${paragraph}</p><iframe src="${src}"></iframe>`).join(""));
    expect(Array.from(frames.matchAll(/<iframe src="([^"]*)"/g), (m) => new URL(m[1]).hostname)).toEqual(["mastodon.social", "embed.reddit.com", "www.youtube.com"]);
  });

  it("in a moment, however many pictures there are", () => {
    const start = performance.now();
    article(`<div>${'<img src="/a.jpg" width="800" height="600">'.repeat(20_000)}</div><audio src="/a.mp3"></audio>`);
    expect(performance.now() - start).toBeLessThan(8000);
  });

  it("in a moment, also with a large picture written into the page itself", () => {
    const start = performance.now();
    const html = article(`<picture><source srcset="data:image/webp;base64,${"A".repeat(200_000)}"><img src="/a.jpg" width="800" height="600"></picture><p>${paragraph}</p><img src="/b.jpg" width="800" height="600" srcset="${"a (,".repeat(25_000)}">`);
    expect(performance.now() - start).toBeLessThan(8000);
    expect(html).toContain("a.jpg");
  });
});

describe("what the finder would lose or take very long over (2026-12-29)", () => {
  const text = "<p>The gardener waters the late tomatoes before the sun is up, and nobody in the village thinks that this is strange, as it has always been done this way.</p>".repeat(4);
  const page = (inner: string) => extractArticle(`<html><head><title>T</title></head><body><article><h1>Garden</h1>${text}${inner}${text}</article></body></html>`, "https://s.example/post")!;

  it("a list or table with a date in every row, and thousands of digits in a row, stay quick and whole", () => {
    const rows = Array.from({ length: 5000 }, (_, i) => i);
    const lists = {
      times: `<ul>${rows.map((i) => `<li><time datetime="2020-03-01">March ${1 + (i % 28)}, 2020</time> <a href="/p/${i}">Notes on the tomatoes</a></li>`).join("")}</ul>`,
      cells: `<table><tbody><tr><th>No</th><th>Date</th></tr>${rows.map((i) => `<tr><td>${i}</td><td><span>${1 + (i % 28)} March 2001</span></td></tr>`).join("")}</tbody></table>`,
      iso: `<ul>${rows.map((i) => `<li><span>2020-03-1${i % 9}</span> Notes on tomato ${i}</li>`).join("")}</ul>`,
      digits: `<p>3.${"1415926535".repeat(12_000)}</p>`,
    };
    const slow: string[] = [];
    for (const [name, inner] of Object.entries(lists)) {
      const start = performance.now();
      const article = page(inner);
      const took = performance.now() - start;
      if (took > 15_000) slow.push(`${name}: ${Math.round(took)} ms`);
      expect(article).not.toMatch(/[\uE000\uE001]/);
      const last = { times: "March 16, 2020", cells: "16 March 2001", iso: "2020-03-14", digits: "1415926535".repeat(12_000) }[name]!;
      expect(article.split(last).length, name).toBeGreaterThan(1);
    }
    expect(slow).toEqual([]);
  }, 90_000);

  it("a picture and its copy for browsers without scripts come once", () => {
    const full = "https://s.example/up/one-1024x683.jpg";
    const spare = `<noscript><img src="${full}" srcset="${full} 1024w, https://s.example/up/one-1536x1024.jpg 1536w" alt=""></noscript>`;
    const lazy = `<img src="data:image/svg+xml;base64,PHN2Zz4=" data-src="${full}" alt="">`;
    for (const inner of [`<p>${lazy}${spare}</p>`, `<p>${spare}${lazy}</p>`, `<div>${spare} ${lazy}</div>`]) expect(page(inner).match(/<img/g), inner).toHaveLength(1);
    // One with versions beside it, or that is the real one already, stays as it is.
    const versions = `<picture><source srcset="https://s.example/up/one-1600x900.jpg 1600w"><img src="https://s.example/up/one.jpg" alt="Red ones"></picture><noscript><img src="https://s.example/up/one.jpg"></noscript>`;
    expect(page(`<p>${versions}</p>`)).toContain("one-1600x900.jpg");
    expect(page(`<p><img src="${full}" alt="Red ones" width="800"><noscript><img src="${full}"></noscript></p>`)).toContain('alt="Red ones"');
    // Another picture stays.
    expect(page(`<p><img src="https://s.example/up/two.jpg" alt="">${lazy}${spare}</p>`).match(/<img/g)).toHaveLength(2);
  });

  it("keeps the words of a checkbox, around it or beside it", () => {
    const list = (item: string) => page(`<h2>Ingredients</h2><ul><li>${item.replaceAll("#", "200 g flour")}</li><li>${item.replaceAll("#", "3 eggs")}</li></ul>`);
    for (const item of ['<input type="checkbox" id="a"><label for="a">#</label>', '<label><input type="checkbox">#</label>', '<label for="a">#</label><input type="checkbox" id="a">']) {
      expect(list(item), item).toContain("200 g flour");
      expect(list(item), item).toContain("3 eggs");
    }
  });

  it("takes no menu for a list to tick off", () => {
    expect(page('<input type="checkbox" id="m"><label for="m"><span>Open the menu</span></label>')).not.toContain("Open the menu");
    const list = page('<h2>Ingredients</h2><ul><li><input type="checkbox" id="a"><span></span><label for="a">200 g flour</label></li><li><input type="checkbox" id="b"><span></span><label for="b">3 eggs</label></li></ul>');
    expect(list).toContain("200 g flour");
  });

  it("keeps the question on a button, and the words of a heading apart", () => {
    expect(page("<h3><button aria-expanded=false>How much water?</button></h3><div><p>Two cans for every plant, in the morning.</p></div>")).toContain("<h3>How much water?</h3>");
    expect(page('<div class="faq"><button aria-expanded="false">How much water?</button><div><p>Two cans for every plant, in the morning.</p></div></div>')).toContain("How much water?");
    const parts = [1, 2].map((n) => `<div class="faq-item"><button aria-expanded="false">Part ${n}</button><div><p>Two cans for every plant, in the morning.</p></div></div>`).join("");
    const all = page(`<div class="faq"><button aria-expanded="false">Expand all</button>${parts}</div>`);
    expect(all).toContain("Part 2");
    expect(all).not.toContain("Expand all");
    expect(page("<h2>Two<br>lines</h2><p>And a paragraph below it, about the tomatoes.</p>")).toMatch(/Two\s+(<br>)?lines/);
  });
});

describe("what the finder takes away from the middle of an article (2026-12-29, round 4)", () => {
  const line = (n: number) => `<p>Paragraph ${n} of the story tells at some length how the garden was watered through the whole of that dry summer, and what grew in it.</p>`;
  const lines = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => line(from + i)).join("");
  const read = (html: string) => extractArticle(`<html><body><nav><a href="/">Home</a></nav><article><h1>The garden</h1>${html}</article></body></html>`, "https://s.example/garden")!;
  const text = (html: string) => toPlainText(read(html));

  it("reads on after a line that looks like the end of the article", () => {
    const middles = [
      '<figure><img src="https://s.example/one.jpg" alt=""><figcaption><span>The pond.</span> <span>© 2024 Ann Example</span></figcaption></figure>',
      "<p>© 2024 Ann Example</p>",
      "<p>Originally published in 1962, the novel sold badly for years.</p>",
      "<div><span>This article originally appeared in The Weekly.</span></div>",
      "<p>A version of this story was published in May.</p>",
      "<p>Affiliate links in this article may earn us a commission.</p>",
      "<div>Loading...</div>",
      "<div class=bar><span>Comments</span></div>",
      "<p>Please read our Comment Policy before you write.</p>",
    ];
    for (const middle of middles) {
      for (const at of [2, 5]) expect(text(`${lines(1, at)}${middle}${lines(at + 1, 8)}`), `${middle} after ${at}`).toContain("Paragraph 8 of");
      const part = (from: number, to: number, more = "") => `<section class="part">${lines(from, to)}${more}</section>`;
      expect(text(`${part(1, 3, middle)}${part(4, 8)}`), `${middle} in a section`).toContain("Paragraph 8 of");
    }
  });

  it("still stops at the real end", () => {
    const end = text(`${lines(1, 8)}<p>Originally published in The Weekly.</p><div class="more"><p>Another story about something else that has nothing to do with the garden, told at length in this little text.</p></div>`);
    expect(end).toContain("Paragraph 8 of");
    expect(end).not.toContain("Another story");
    expect(text(`${lines(1, 8)}<p>© 2024 The Weekly</p><p>All rights reserved</p>`)).not.toContain("The Weekly");
  });

  it("keeps a short last part, not an invitation to subscribe", () => {
    const end = read(`${lines(1, 14)}<h2>Verdict</h2><p>Buy it if you have a garden, and water it well.</p>`);
    expect(end).toContain("<h2>Verdict</h2>");
    expect(end).toContain("<p>Buy it if you have a garden, and water it well.</p>");
    expect(text(`${lines(1, 14)}<h2>Stay informed</h2><p>Sign up for our weekly newsletter today.</p>`)).not.toContain("Stay informed");
  });

  it("keeps words and the signs around them as the page has them", () => {
    const html = read(`${lines(1, 3)}<p>It was un<em>believ</em>able: the .NET <b>S</b>DK and <a href="https://s.example/iphone">iPhone</a>s, 5<span class="u">km</span> on, a "<i>quote</i>" and family 👨‍👩‍👧 :-) in one <strong>line</strong> of text.</p><p><span class="drop">O</span>nce more, ${"it was dry. ".repeat(9)}</p>${lines(4, 6)}`);
    expect(html).toContain("un<em>believ</em>able: the .NET <b>S</b>DK".replace(/b>/g, html.includes("<strong>S") ? "strong>" : "b>"));
    expect(html).toContain('iPhone</a>s, 5km on, a &quot;<');
    expect(html).toContain('>&quot; and family 👨‍👩‍👧 :-) in one <strong>line</strong> of text.');
    expect(html).toContain("<p>Once more, it was dry.");
    expect(html).not.toMatch(/[\uE000-\uE00F]/);
  });

  it("keeps posts in an element of their own, bookmarks, quotes and what was struck out", () => {
    const tweet = '<div class="embed-twitter"><blockquote class="twitter-tweet"><p>The garden is dry, says the gardener.</p>&mdash; Ann (@ann) <a href="https://twitter.com/ann/status/123456789">May 1, 2024</a></blockquote><script src="https://platform.twitter.com/widgets.js"></script></div>';
    const instagram = '<div class="social-embed"><blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/Abc123/?utm_source=ig_embed"><a href="https://www.instagram.com/p/Abc123/">View this post on Instagram</a></blockquote></div>';
    const bluesky = '<div class="social-embed"><blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:abc/app.bsky.feed.post/3kabc"><p>Hi</p></blockquote></div>';
    const html = read(`${lines(1, 3)}${tweet}${lines(4, 5)}${instagram}${lines(6, 7)}${bluesky}<p>She said <q>water it</q> for <del>€20</del> €10, and that was all there was to it that summer.</p>${lines(8, 9)}`);
    expect(html).toContain("The garden is dry, says the gardener.");
    expect(html).toContain("https://twitter.com/ann/status/123456789");
    expect(html).toContain('<iframe src="https://www.instagram.com/p/Abc123/embed');
    expect(html).toContain("https://embed.bsky.app/embed/did:plc:abc/app.bsky.feed.post/3kabc");
    expect(html).toContain("“water it” for <s>€20</s> €10");
    const card = '<figure class="kg-card kg-bookmark-card"><a class="kg-bookmark-container" href="https://o.example/x"><div class="kg-bookmark-content"><div class="kg-bookmark-title">A bookmark</div></div></a></figure>';
    expect(text(`${lines(1, 3)}${card}${lines(4, 6)}`)).toContain("A bookmark");
  });

  it("keeps chapters and lines with words that a page's own parts have too", () => {
    const chapter = (id: string, title: string, n: number) => `<section id="${id}"><h2>${title}<a href="#${id}">¶</a></h2>${line(n)}</section>`;
    const docs = text(`${lines(1, 2)}${chapter("error-handling", "Error handling", 3)}${chapter("related-work", "Related work", 4)}${chapter("next-steps", "Next steps", 5)}`);
    for (const words of ["Error handling", "Paragraph 3 of", "Related work", "Paragraph 4 of", "Next steps", "Paragraph 5 of"]) expect(docs).toContain(words);
    const wrapped = (inner: string) => `<div data-component="text-block">${inner}</div>`;
    const news = text(`${[1, 2, 3].map((n) => wrapped(line(n))).join("")}${wrapped("<p>The mayor agreed to share the bill.</p>")}${wrapped("<h2>Social media storm</h2>")}${wrapped(line(4))}`);
    expect(news).toContain("agreed to share the bill");
    expect(news).toContain("Social media storm");
    const blogger = text(`${lines(1, 4).replaceAll("<p>", "<div>").replaceAll("</p>", "</div>")}<div>On what terms?</div>${line(5).replaceAll("p>", "div>")}`);
    expect(blogger).toContain("On what terms?");
    for (const box of ['<div class="key-takeaways">#</div>', '<aside class="note">#</aside>', '<div class="card"><p class="card-text">#</p></div>']) expect(text(`${lines(1, 3)}${box.replace("#", "Water twice a day in a dry spell.")}${lines(4, 5)}`), box).toContain("Water twice a day");
    // The page's own things between the paragraphs stay out.
    for (const own of ['<div class="share-bar">Share this story</div>', '<div class="newsletter-signup"><p>Get the garden in your inbox.</p></div>', '<div class="related-posts"><a href="https://s.example/x">Another garden story</a></div>', '<aside><a href="https://s.example/x">Another garden story</a></aside>'])
      expect(text(`${lines(1, 3)}${own}${lines(4, 5)}`), own).not.toMatch(/Share this|inbox|Another garden/);
  });

  it("keeps the closing paragraph before related posts, and a gallery without captions", () => {
    for (const title of ["Related posts", "Lees ook", "See also"]) {
      const end = text(`${lines(1, 14)}<p>And so the garden made it to September.</p><h3>${title}</h3><ul><li><a href="https://s.example/a">A pond in winter</a></li><li><a href="https://s.example/b">Ten herbs</a></li></ul>`);
      expect(end, title).toContain("made it to September");
      expect(end, title).not.toContain("Ten herbs");
    }
    const gallery = read(`${lines(1, 3)}<ul class="blocks-gallery-grid">${[1, 2, 3].map((n) => `<li><figure><img src="https://s.example/g${n}.jpg" width="800" height="600" alt=""></figure></li>`).join("")}</ul>${lines(4, 6)}`);
    expect(gallery.match(/<img/g)).toHaveLength(3);
  });

  it("leaves words alone that a widget uses too, and what stands apart with styles only", () => {
    const html = read(`${lines(1, 3)}<h2>Comments</h2>${line(4)}<p>Click the <b>Comments</b> tab, then <a href="https://s.example/r">Leave a reply</a> below it.</p><ul><li><strong>Weight</strong>12 kg</li><li><strong>Loading...</strong> is what it says at first, and then nothing at all.</li></ul><p>这是一个<strong>重要</strong>的花园，在干旱的夏天里需要很多水。</p>${lines(5, 7)}`);
    const all = toPlainText(html);
    expect(html).toContain("<h2>Comments</h2>");
    expect(all).toContain("Click the Comments tab, then Leave a reply below it.");
    expect(all).toContain("Weight 12 kg");
    expect(all).toContain("Loading... is what");
    expect(all).toContain("这是一个重要的花园");
  });

  it("a page of thousands of posts, boxes or headings stays quick", () => {
    const pages = {
      posts: `<div>${'<blockquote class="twitter-tweet"></blockquote>'.repeat(8000)}</div>`,
      icons: `<div>${"<i></i>".repeat(32_000)}${'<blockquote class="twitter-tweet"></blockquote>'.repeat(2000)}</div>`,
      boxes: `<ul><li>${'<input type="checkbox"><label>x</label>'.repeat(16_000)}</li></ul>`,
      headings: `${line(1)}<h2>Title</h2><p>Short one.</p>`.repeat(3000),
      parts: `<div class="card">${line(1)}<div class="card">x</div></div>`.repeat(4000),
    };
    const time = (inner: string) => {
      const start = performance.now();
      extractArticle(`<html><body><article>${lines(1, 4)}${inner}${lines(5, 8)}</article></body></html>`, "https://s.example/garden");
      return performance.now() - start;
    };
    for (const [name, inner] of Object.entries(pages)) {
      const took = time(inner);
      // On a slow computer: twice as long for twice the page, not four times.
      if (took > 15_000) expect(took, name).toBeLessThan(3 * time(inner.slice(0, inner.length / 2)));
    }
  }, 90_000);

  it("keeps every chapter of a site builder, which puts each text in several elements", () => {
    const wraps: Record<string, (inner: string) => string> = {
      typo3: (inner) => `<div class="frame frame-default"><div class="frame-container"><div class="frame-inner"><div class="ce-bodytext">${inner}</div></div></div></div>`,
      elementor: (inner) => `<div class="elementor-element elementor-element-1a2b3c4 elementor-widget elementor-widget-text-editor"><div class="elementor-widget-container">${inner}</div></div>`,
      bbc: (inner) => `<div data-component="text-block" class="ssrcss-11r1m41"><div class="ssrcss-7uxr49">${inner}</div></div>`,
    };
    for (const [name, wrap] of Object.entries(wraps)) {
      const page = text(
        [1, 2, 3].map((n) => wrap(line(n))).join("") +
          wrap("<h2>Social impact</h2><p>The town pays a third.</p>") + wrap("<h3>Can I share a ticket?</h3><p>Yes, with one friend.</p>") + wrap("<ul><li>Oak planks</li><li>Steel piles</li></ul>") +
          wrap("<div class=\"css-1ab\"><span>Advertisement</span></div>") + wrap('<div class="share-bar"><a href="https://x.com/intent/tweet">Post</a> <a href="https://www.facebook.com/sharer">Facebook</a></div>') +
          wrap('<div class="popular-posts"><h3>Popular</h3><ul><li><a href="https://s.example/1">A pond</a><p>How we dug it</p></li></ul></div>') +
          [4, 5].map((n) => wrap(line(n))).join("") + wrap("<p>And so it ends.</p>"),
      );
      for (const words of ["Social impact", "pays a third", "share a ticket", "one friend", "Oak planks", "Steel piles", "so it ends"]) expect(page, name).toContain(words);
      expect(page, name).not.toMatch(/Advertisement|Facebook|dug it/);
    }
  });

  it("keeps names, links and dates in a sentence, and leaves out the line about the author", () => {
    const page = read(
      `<p class="byline">By <a href="/author/ann" rel="author">Ann Example</a> <time>3 June 2024 at 14:00</time></p><p>The storm of <time>12 February</time> took the last metres of the pier, and a cafe.</p>${lines(1, 2)}` +
        '<p>As <a href="https://s.example/author/bo/">Bo Example</a> wrote, the <a rel="sponsored" href="https://shop.example/x">wooden ones</a> are the best of <b><a href="/2026/">this year</a></b> so far.</p>' +
        '<ol><li>Press <span class="btn-inline">File</span> and then <b class="menu-item">Save</b> at the top.</li></ol><table><tr><td class="date">12 March</td><td>First pile</td></tr></table>' + lines(3, 5),
    );
    const all = toPlainText(page);
    for (const words of ["The storm of 12 February took", "As Bo Example wrote, the wooden ones are the best of this year so far", "Press File and then Save", "12 March"]) expect(all).toContain(words);
    expect(page).toContain('href="https://s.example/author/bo/"');
    expect(page).toContain('href="https://s.example/2026/"');
    expect(page).not.toContain("kept.invalid");
    expect(all).not.toContain("14:00");
  });

  it("leaves out the page's own parts after the article, whatever they are called", () => {
    for (const own of ['<div id="related"><h3>Related</h3><ul><li><a href="https://s.example/1">A pond</a></li></ul></div>', '<div id="discussion"><h2>3 comments</h2><div class="reply"><p>A pond is what I would dig there instead, as it needs no water at all once the rain has filled it.</p></div></div>', '<h3>Read more</h3><ul><li><a href="https://s.example/1">A pond</a></li></ul>'])
      expect(text(`${lines(1, 6)}${own}`), own).not.toMatch(/pond/);
  });

  it("keeps an article in blocks around an ad, and every post of a discussion", () => {
    const long = (n: number) => lines(1, 10).replaceAll("<p>", `<p>Part ${n}. `);
    const other = (from: number, to: number) => lines(from, to).replace(/of the story[^<]*/g, "says that the harbour master kept a boat ready for anyone who had to cross before the pier was mended.");
    const shapes: Record<string, string> = {
      ars: `<main><article><div class="post-content">${long(1)}</div><div class="ad-wrap"></div><div class="post-content">${other(20, 21)}<p>So it ends.</p></div></article></main>`,
      xenforo: `<div class="block-body"><article class="message js-post"><div><article class="message-body">${long(1)}</article></div></article><article class="message js-post"><div><article class="message-body">${other(20, 21)}<p>So it ends.</p></article></div></article></div>`,
      discourse: `<div role="main"><div class="topic-body"><div class="post">${other(22, 22)}<p>So it starts.</p></div></div><div class="topic-body"><div class="post">${long(2)}<p>So it ends.</p></div></div></div>`,
      // A block without a paragraph has the name Defuddle looks for too.
      review: `<main><article><div class="post-content">${long(1)}</div><div class="post-content">${other(20, 23)}</div><div class="post-content"><h2>The good</h2><ul><li>Light</li><li>Fast</li></ul><p>So it ends.</p></div></article></main>`,
    };
    for (const [name, html] of Object.entries(shapes)) expect(text(html), name).toMatch(name === "discourse" ? /So it starts[^]*So it ends/ : /So it ends/);
  });

  it("takes in no cards, comments or messages of the site when it looks a second time (round 9)", () => {
    const card = (n: number, tag: string, name = "") => `<${tag}${name}><a href="/n/${n}"><span>Other ${n}</span></a><p>POND${n} is what they would dig there, said the neighbours, who have wanted one for as long as they live here.</p></${tag}>`;
    const cards = (tag: string, name = "") => [1, 2, 3, 4].map((n) => card(n, tag, name)).join("");
    const extract = (body: string, title = "") => extractArticle(`<html><body><main>${title}${body}</main></body></html>`, "https://s.example/garden");
    for (const page of [
      `<article class="css-1ab2"><div class="css-9f8">${lines(1, 8)}</div></article><div class="css-77x">${cards("div", ' class="css-5c4"')}</div>`,
      `<article><div>${lines(1, 8)}</div></article><section>${cards("div")}</section>`,
      `<article>${lines(1, 8)}</article><section>${[1, 2, 3, 4].map((n) => card(n, "article").replace(/<a (.*?)<\/a>/, "<h3><a $1</a></h3>")).join("")}</section>`,
    ]) {
      expect(extract(page), page.slice(0, 40)).toContain("Paragraph 8");
      expect(extract(page), page.slice(0, 40)).not.toContain("POND");
    }
    expect(extract(`<h1>Page not found</h1><p>The page that you were looking for isn't here any more, or it has never been here at all.</p><div class="about"><p>This is the website of the town, where you find all that you need to know about living here.</p></div>`)).toBeNull();
    // A list of things that are elsewhere is the article, when each is in the kind of box its text is in.
    const list = [1, 2, 3, 4, 5, 6].map((n) => `<div class="post-content"><h3><a href="https://shop.example/${n}">Lamp ${n}</a></h3><p>LAMP${n} is the one to buy when you read in bed, as it stays dark for whoever sleeps beside you there.</p></div>`).join("");
    const lamps = extract(`<article><div class="post-content">${lines(1, 2)}</div>${list}</article>`);
    for (let n = 1; n <= 6; n++) expect(lamps).toContain(`LAMP${n}`);
  });

  it("shows a text beside a picture once, and nothing of a page that asks about cookies (round 9)", () => {
    const html = extractArticle(`<html><body><article><h1>T</h1>${lines(1, 3)}<figure><img src="https://s.example/a.jpg" alt=""></figure><p class="has-text-align-center">Centered words that stand on their own.</p>${lines(4, 6)}</article></body></html>`, "https://s.example/a")!;
    expect(html.match(/Centered words/g)).toHaveLength(1);
    expect(html).not.toContain("<figcaption");
    expect(extractArticle(`<html><body><main>${lines(1, 6)}</main></body></html>`, "https://consent.s.example/collect?id=1")).toBeNull();
    const asks = `<div id="cookie-banner"><h2>Cookies</h2><p>${"We and our partners store cookies on your device to show you what you like. ".repeat(6)}</p><button>Accept all</button></div>`;
    expect(extractArticle(`<html><body><div id="root"></div>${asks}</body></html>`, "https://s.example/a")).toBeNull();
    expect(extractArticle(`<html><body><article class="cookie-recipe"><h1>Cookies</h1>${lines(1, 6)}<button>Print</button></article></body></html>`, "https://s.example/a")).toContain("Paragraph 6");
  });

  it("keeps an article written in several parts, chapters about cookies, and what a forum or a question hides (round 10)", () => {
    const extract = (body: string, url = "https://s.example/garden", root = "<body>") => extractArticle(`<html>${root}${body}</body></html>`, url) ?? "";
    // Every update or part, in a box with a name or without.
    const parts = [6, 7, 8, 9].map((n) => `<article><p>UPDATE${n} came in from the river, where the water has risen by a hand since this morning, said the mayor.</p></article>`).join("");
    const linked = [6, 7, 8, 9].map((n) => `<article><h3><a href="/garden/update-${n}">At ${n} o'clock</a></h3><p>UPDATE${n} came in from the river, where the water has risen by a hand since this morning, said the mayor.</p></article>`).join("");
    for (const rest of [parts, linked]) for (let n = 6; n <= 9; n++) expect(extract(`<main><article>${lines(1, 5)}</article>${rest}</main>`)).toContain(`UPDATE${n}`);
    // Named after cookies, and no question about them.
    const settings = `<h2 id="setting-cookies"><a href="#setting-cookies">Setting cookies</a></h2>${lines(3, 4)}<div id="gdpr-basics"><p>GDPR: a site asks before it stores cookies, says the <a href="/law">law</a>, and it has to be as easy to say no as yes.</p></div>`;
    expect(extract(`<article>${lines(1, 2)}${settings}${lines(5, 6)}</article>`)).toMatch(/Setting cookies[^]*GDPR:/);
    expect(extract(`<h1>Best cookies</h1><div class="post hentry category-cookies">${lines(1, 5)}<p>Bake the cookies for ten minutes.</p><button>Print</button></div>`)).toContain("Bake the cookies");
    expect(extract(`<div>${lines(1, 5)}<p>Bake the cookies for ten minutes.</p><button>Print</button></div>`, undefined, '<body class="category-cookies">')).toContain("Bake the cookies");
    expect(extract(`<article>${lines(1, 5)}</article>`, "https://login.example/help/passwords")).toContain("Paragraph 5");
    expect(extract(`<article>${lines(1, 5)}</article>`, "https://login.example/start?returnUrl=https%3A%2F%2Fs.example%2Fa")).toBe("");
    // The end of a short article.
    expect(extract(`<article><h1>T</h1>${lines(1, 3)}<h2>One</h2><p>A short one.</p><h2>Two</h2><p>Another short one.</p><h2>What comes next</h2><p>You can try it in the app from Monday.</p></article>`)).toContain("from Monday");
    // A forum's quotes, a question's answer, pictures of an AMP page.
    expect(extract(`<article>${lines(1, 2)}<aside class="quote"><blockquote>Was it last week?</blockquote></aside><p>No, that was years ago.</p>${lines(3, 4)}</article>`)).toContain("Was it last week?");
    expect(extract(`<article>${lines(1, 3)}<h3>How long does it take?</h3><div style="display:none"><p>Two weeks at most.</p></div>${lines(4, 5)}</article>`)).toContain("Two weeks at most");
    expect(extract(`<article>${lines(1, 3)}<amp-img src="https://s.example/oak.jpg" width="800" height="600" alt="An oak"></amp-img>${lines(4, 5)}</article>`)).toContain("oak.jpg");
  });

  it("keeps a list of reviews after an introduction, a chapter on cookies with code, and the last box of a short article (round 11)", () => {
    const extract = (body: string) => extractArticle(`<html><body><main>${body}</main></body></html>`, "https://s.example/garden") ?? "";
    const reviews = [1, 2, 3, 4, 5].map((n) => `<article><h3><a href="/reviews/${n}">Lamp ${n}</a></h3><p>LAMP${n} is the one to buy when you read in bed, as it stays dark for whoever sleeps beside you there.</p></article>`).join("");
    for (let n = 1; n <= 5; n++) expect(extract(`<article>${lines(1, 3)}</article>${reviews}`)).toContain(`LAMP${n}`);
    expect(extract(`<article>${lines(1, 4)}</article><article>${lines(5, 6)}<h3><a href="/topics/oak">Oak</a></h3>${lines(7, 7)}</article>`)).toContain("Paragraph 7");
    expect(extract(`<article>${lines(1, 3)}<section id="setting-cookies"><h2>Setting cookies</h2><p>SETS cookies with one call.</p><pre><code>set("a", 1)</code></pre><button>Copy</button></section>${lines(4, 5)}</article>`)).toContain("SETS cookies");
    expect(extract(`<article><h1>T</h1>${lines(1, 5)}<h2>The house</h2><p>It was a school first.</p>${lines(6, 7)}<div class="wp-block-group"><h3>Opening hours</h3><p>Every day from ten to five.</p></div></article>`)).toContain("from ten to five");
  });

  it("keeps lists that only look dated, a last section in a box, and the paragraph before the author's box (round 12)", () => {
    const extract = (body: string) => extractArticle(`<html><body><main>${body}</main></body></html>`, "https://s.example/garden") ?? "";
    for (const items of [["December 12: carols", "December 19: winter market"], ["March 3 – Ghent, Vooruit", "April 1 – Bruges"], ["Android 6.21.0", "Web 4.8.2"], ["Margarine 50 g", "Flour 500 g"], ["Separate 3 eggs", "Whisk the whites"]]) {
      const page = extract(`<article>${lines(1, 4)}<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul></article>`);
      for (const item of items) expect(page).toContain(item);
    }
    for (const count of [5, 8, 12]) {
      expect(extract(`<article><h1>T</h1>${lines(1, count)}<h2>Conclusion</h2><div class="rich-text"><p>A fine garden that needs one more summer.</p></div></article>`)).toContain("one more summer");
      const page = extract(`<article><h1>T</h1>${lines(1, count)}<div class="wp-block-group"><h3>About the author</h3><p>Jo writes about towns.</p></div></article>`);
      expect(page).toContain(`Paragraph ${count}`);
    }
    // Under "Latest news" they are other articles, however many.
    const cards = [1, 2, 3, 4].map((n) => `<article class="card"><h3><a href="/news/${n}">Story ${n}</a></h3><p>TEASER${n} is an excerpt of another story on this site, cut off after a hundred and some letters so that the…</p></article>`).join("");
    expect(extract(`<article><header><h1>T</h1></header>${lines(1, 3)}</article><section><h2>Latest news</h2>${cards}</section>`)).not.toContain("TEASER");
    // A recipe for cookies asks nothing; a long question about cookies does.
    expect(extract(`<div class="recipe cookie-recipe"><h2>Cookies</h2><button>Print</button>${lines(1, 2)}<ul><li>200 g butter</li><li>300 g flour</li></ul><p>Bake the cookies for ten minutes.</p></div>`)).toContain("200 g butter");
    expect(extract(`<div class="cookie-consent"><h2>Cookies</h2>${[1, 2, 3, 4].map((n) => `<p>CONSENT${n} We and our partners use cookies to keep this site running and to measure how it is used by its visitors.</p>`).join("")}<button>Accept all</button></div>`)).not.toContain("CONSENT");
  });

  it("reads a Hacker News discussion", () => {
    const comment = (n: number) => `<tr class="athing comtr" id="${n}"><td><table><tr><td class="ind" indent="0"></td><td class="votelinks"></td><td class="default"><span class="comhead"><a class="hnuser" href="user?id=u${n}">u${n}</a> <span class="age" title="2024-01-01T00:00:00"><a href="item?id=${n}">1 hour ago</a></span></span><div class="comment"><div class="commtext c00">Comment ${n}: ${lines(n, n).replace(/<\/?p>/g, "")}</div></div></td></tr></table></td></tr>`;
    const html = `<html><head><title>Oak | Hacker News</title></head><body><center><table id="hnmain"><tr><td><table class="fatitem"><tr class="athing submission" id="1"><td class="title"><span class="titleline"><a href="https://s.example/oak">Oak</a></span></td></tr><tr><td class="subtext"><span class="score">5 points</span> <a class="hnuser" href="user?id=a">a</a></td></tr></table><table class="comment-tree">${[2, 3, 4, 5].map(comment).join("")}</table></td></tr></table></center></body></html>`;
    const page = toPlainText(extractArticle(html, "https://news.ycombinator.com/item?id=1") ?? "");
    for (const n of [2, 3, 4, 5]) expect(page).toContain(`Comment ${n}:`);
  });

  it("keeps answers that wait for a click, titles of updates, and words beside a picture", () => {
    const faq = ['hidden=""', 'aria-hidden="true"', 'style="display: none"'].map((hidden, i) => `<div class="faq-item"><h3><button aria-expanded="false">Question ${i}?</button></h3><div class="panel" ${hidden}><p>Answer ${i}.</p></div></div>`).join("");
    const page = text(
      lines(1, 2) + faq + `<section><header><h2>Second storm</h2><time>10:00</time></header>${lines(3, 3)}</section><section><header><h2>Third storm</h2></header>${lines(4, 4)}</section>` +
        '<figure><figcaption>Fig. 1: Load.</figcaption><img src="https://s.example/a.png" alt=""><div><p>Each dot is one pile.</p></div></figure>' + lines(5, 6),
    );
    for (const words of ["Answer 0", "Answer 1", "Answer 2", "Second storm", "Third storm", "Each dot is one pile"]) expect(page).toContain(words);
  });

  it("keeps a word for ads in a sentence, a tip with a button, and where a link goes on a page with a base", () => {
    const page = read(`<base href="https://s.example/"><p>La <strong>publicité</strong> est partout, même sur la jetée.</p>${lines(1, 2)}<aside class="note"><p>Copy this first.</p><button>Copy</button></aside><p>As <a href="../author/bo/">Bo Example</a> wrote, wood is best.</p>${lines(3, 5)}`);
    expect(toPlainText(page)).toMatch(/La publicité est partout[^]*Copy this first/);
    expect(page).toContain('href="https://s.example/author/bo/"');
  });

  it("counts signs of Chinese and Japanese as more than a letter", () => {
    const paragraph = "<p>港の古い橋は来年の春まで閉鎖されると市が火曜日に発表した。住民の三分の一は別の道を使うことになる。</p>";
    expect(extractArticle(`<html><head><title>橋</title></head><body><article>${paragraph.repeat(1)}<p>工事の費用は予想より高く、夏の前に決定が下される予定だ。反対派は計画の見直しを求めている。</p></article></body></html>`, "https://s.example/a")).not.toBeNull();
  });

  it("doesn't take in the site's other articles for one in several blocks", () => {
    const teaser = (n: number) => `<article class="post"><h3><a href="https://s.example/${n}">Pond ${n}</a></h3><p>A pond is what we would dig there, said the neighbours, who have wanted one for as long as they have lived here.</p></article>`;
    const page = extractArticle(`<html><body><main><article class="post">${lines(1, 6)}</article>${[1, 2, 3].map(teaser).join("")}</main></body></html>`, "https://s.example/garden");
    expect(page).toContain("Paragraph 6");
    expect(page).not.toMatch(/pond/i);
  });

  it("keeps the dates of a list, and an article with an address that is none", () => {
    const page = text(`${lines(1, 4)}<h2>Key dates</h2><ul><li><time>May 4, 2024</time>: registration opens for all</li><li><time>June 1, 2024</time>: the first pile is driven</li></ul>`);
    expect(page).toMatch(/May 4, 2024: registration[^]*June 1, 2024: the first/);
    expect(text(`<base href="https://"><p>As <a href="http://exa.example:port/author/x">Bo</a> wrote in the paper, wood is best.</p>${lines(1, 4)}`)).toContain("As Bo wrote");
  });

  it("keeps every post of a forum's topic, with loose text, lists and code", () => {
    const post = (n: number, more = "") =>
      `<div id="p${n}" class="post has-profile bg1"><div class="inner"><dl class="postprofile"><dt>jane</dt><dd>Posts: 12</dd></dl><div class="postbody"><div id="post_content${n}"><h3><a href="#p${n}">Re: Bridge</a></h3><div class="content">Post ${n} says the bridge has moved again this winter, by more than the width of a hand.<br><br>Nobody who lives beside it was surprised, says post ${n}, after all these years.${more}</div></div></div></div></div>`;
    const topic = (count: number) => `<html><head><title>Bridge</title></head><body><div id="wrap"><div id="page-body" role="main"><h2 class="topic-title">Bridge</h2>${Array.from({ length: count }, (_, i) => post(i, i % 2 ? "<ul><li>One pile</li><li>Two piles</li></ul>" : "<pre><code>pile(1);</code></pre>")).join("")}</div></div></body></html>`;
    for (const count of [2, 4, 8]) {
      const page = toPlainText(extractArticle(topic(count), "https://s.example/viewtopic.php?t=1")!);
      for (let n = 0; n < count; n++) expect(page).toContain(`says post ${n}`);
    }
  });

  it("keeps every comment of a GitHub issue", () => {
    const comment = (n: number, end = "") => `<div class="react-issue-comment" data-testid="comment-viewer-outer-box"><div data-testid="comment-header"><a href="/u">user${n}</a></div><div data-testid="markdown-body" class="IssueCommentBody"><div class="markdown-body">${lines(n * 3 + 1, n * 3 + 3)}${end}</div></div></div>`;
    const page = toPlainText(extractArticle(`<html><head><title>Bridge</title></head><body><main><div data-testid="issue-viewer-container"><h1>Bridge</h1><div>${comment(0)}${comment(1)}${comment(2, "<h2>Why it matters</h2><pre><code>pile(1);\nreturn 2;</code></pre>")}</div></div></main></body></html>`, "https://github.com/s/example/issues/1")!);
    for (let n = 1; n <= 9; n++) expect(page).toContain(`Paragraph ${n}`);
    expect(page).toContain("pile(1);");
  });

  it("keeps a short last section, also in boxes of its own and with everyday words", () => {
    const box = (inner: string) => `<div data-component="text-block"><div class="sc-1">${inner}</div></div>`;
    for (const heading of ["What about the comments?", "A download for everyone", "The app"]) {
      const end = `<h2>${heading}</h2>`;
      expect(text(`${lines(1, 8)}${end}<p>Then the mayor left.</p>`)).toMatch(/Then the mayor left/);
      expect(text(`${lines(1, 8)}${end}<p>Then the mayor left.</p><div class="sharedaddy sd-sharing"><h3>Share this:</h3><ul><li><a href="/x">X</a></li></ul></div>`)).toMatch(/Then the mayor left/);
    }
    expect(text(`${Array.from({ length: 8 }, (_, i) => box(lines(i + 1, i + 1))).join("")}${box("<h2>Popular choices</h2>")}${box("<p>Then the mayor left.</p>")}`)).toMatch(/Popular choices[^]*Then the mayor left/);
  });

  it("opens every answer once one of them is under a question, and keeps a table at the end", () => {
    const item = (n: number) => `<h3>${n % 2 ? `How long does part ${n} take?` : `Shipping ${n}`}</h3><div style="display:none"><p>Answer ${n} says that it takes as long as the weather allows, and usually a little longer than that.</p></div>`;
    const page = text(`${lines(1, 2)}${Array.from({ length: 12 }, (_, n) => item(n)).join("")}`);
    for (let n = 0; n < 12; n++) expect(page).toContain(`Answer ${n} says`);
    for (const count of [5, 8, 20]) expect(text(`${lines(1, 2)}<h2>The plan</h2>${lines(3, count)}<h2>The numbers</h2><table><tr><th>Year</th><th>Piles</th></tr><tr><td>2025</td><td>Forty-two</td></tr></table>`)).toContain("Forty-two");
  });

  it("shows the article and not the cards beside it, whatever the site calls it", () => {
    const own = (n: number) => Array.from({ length: n }, (_, i) => `<p>Article paragraph ${i + 1} tells how the harbour council decided on the new quay after a long evening of talks with the skippers.</p>`).join("");
    const cards = (n: number) => Array.from({ length: n }, (_, i) => `<div class="card"><h3><a href="/other-${i}/">Other story ${i}</a></h3><p>Teaser ${i} about something else entirely that happened in the city this week, in one or two lines of text.</p></div>`).join("");
    const wordpress = (a: string, t: string) => `<main><article class="post-1 post type-post hentry category-news tag-harbour"><h1>Harbour gets a new quay</h1><div class="entry-content">${a}</div></article></main><section class="latest"><div class="grid">${t}</div></section>`;
    const drupal = (a: string, t: string) => `<main><div class="node node-promoted"><h1>Harbour gets a new quay</h1><div class="field field-name-body field-label-hidden"><div class="field-items"><div class="field-item even">${a}</div></div></div></div></main><section class="view-latest">${t}</section>`;
    for (const [a, t] of [[4, 5], [6, 7], [8, 9], [6, 12], [12, 20]])
      for (const site of [wordpress, drupal]) {
        const article = extractArticle(`<html><head><title>Harbour gets a new quay</title></head><body><header><nav><a href="/">Home</a></nav></header>${site(own(a), cards(t))}<footer>x</footer></body></html>`, "https://news.example/2026/harbour/") ?? "";
        expect(article.match(/Article paragraph/g), `${a} beside ${t}`).toHaveLength(a);
        expect(article, `${a} beside ${t}`).not.toContain("about something else entirely");
      }
  });

  it("reads a page with a spare picture inside a picture, and one with a box of links halfway", () => {
    const picture = `<picture><source srcset="https://s.example/up/one-1600x900.jpg 1600w"><noscript><img src="https://s.example/up/one.jpg"></noscript><img src="data:image/svg+xml;base64,PHN2Zz4=" data-src="https://s.example/up/one.jpg" alt=""></picture>`;
    expect(text(`${lines(1, 4)}${picture}${lines(5, 9)}`)).toMatch(/[^]{300}/);
    expect(text(`${lines(1, 4)}<div class="navbox"><a href="/a">Quays of the north</a></div>${lines(5, 9)}<p>Then the mayor left.</p>`)).toContain("Then the mayor left");
  });

  it("never shows only the readers' comments", () => {
    const own = Array.from({ length: 6 }, (_, i) => `<p>Article paragraph ${i + 1} tells how the harbour council decided on the new quay after a long evening of talks with the skippers.</p>`).join("");
    for (const [name, outside] of [["reacties", false], ["kommentare", false], ["thread", false], ["thread", true]] as const) {
      const comments = Array.from({ length: 20 }, (_, i) => `<div class="item"><b>Jan</b><p>Reader ${i} thinks this whole business about the water is a waste of money and says so in many words here. And another thing, the ferry was late again and no one of the staff said sorry about it to us.</p></div>`).join("");
      const article = extractArticle(`<html><head><title>Harbour gets a new quay</title></head><body>${outside ? "<div><h1>Harbour gets a new quay</h1></div><article>" : "<article><h1>Harbour gets a new quay</h1>"}<div class="article-body paywall">${own}</div></article><section class="${name}"><h3>What readers say</h3>${comments}</section></body></html>`, "https://news.example/2026/harbour/") ?? "";
      expect(article.match(/Article paragraph/g), name).toHaveLength(6);
    }
  });
});
