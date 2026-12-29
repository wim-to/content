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
