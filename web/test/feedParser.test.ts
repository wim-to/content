import { describe, expect, it } from "vitest";
import { parseFeedDate } from "../src/lib/dates";
import { fallbackId, NotAFeedError, parseFeed, replaceHtmlEntities } from "../src/lib/feedParser";
import { javaHashCode, snippet, toPlainText } from "../src/lib/html";

describe("parseFeed", () => {
  it("reads RSS 2.0 with guids, links, content and pictures", () => {
    const feed = parseFeed(
      `<?xml version="1.0"?>
      <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:dc="http://purl.org/dc/elements/1.1/">
        <channel>
          <title>Example &amp; Co</title>
          <link>https://example.com/</link>
          <item>
            <title>First &lt;b&gt;post&lt;/b&gt;</title>
            <link>/posts/1</link>
            <guid isPermaLink="false">id-1</guid>
            <description>Short</description>
            <content:encoded><![CDATA[<p>Longer text</p>]]></content:encoded>
            <pubDate>Tue, 03 Jun 2008 11:05:30 GMT</pubDate>
            <dc:creator>Ann</dc:creator>
            <media:thumbnail url="http://example.com/a.jpg"/>
          </item>
          <item>
            <title>Second</title>
            <link>https://example.com/posts/2</link>
          </item>
        </channel>
      </rss>`,
      "https://example.com/feed.xml",
    );
    expect(feed.title).toBe("Example & Co");
    expect(feed.siteUrl).toBe("https://example.com/");
    const [first, second] = feed.items;
    expect(first.id).toBe("id-1");
    expect(first.title).toBe("First post");
    expect(first.link).toBe("https://example.com/posts/1");
    expect(first.html).toBe("<p>Longer text</p>");
    expect(first.author).toBe("Ann");
    expect(first.publishedAt).toBe(Date.UTC(2008, 5, 3, 11, 5, 30));
    expect(first.imageUrl).toBe("https://example.com/a.jpg");
    // Without a guid the link is the id, like on Android.
    expect(second.id).toBe("https://example.com/posts/2");
  });

  it("a video or podcast without a text shows its description", () => {
    const video = `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>T</title><entry><id>yt:video:abcdefg_-12</id><yt:videoId>abcdefg_-12</yt:videoId><title>V</title><link rel="alternate" href="https://www.youtube.com/watch?v=1"/><media:group><media:title>V</media:title><media:description>One &lt;3 line.
Second line.

New part.</media:description></media:group></entry></feed>`;
    expect(parseFeed(video, "https://s.example/feed").items[0].html).toBe('<iframe src="https://www.youtube.com/embed/abcdefg_-12"></iframe><p>One &lt;3 line.<br>Second line.</p><p>New part.</p>');
    // One without a description is still the player.
    const bare = video.replace(/<media:description>[^]*<\/media:description>/, "");
    expect(parseFeed(bare, "https://s.example/feed").items[0].html).toBe('<iframe src="https://www.youtube.com/embed/abcdefg_-12"></iframe>');
    const podcast = `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>T</title><item><guid>1</guid><title>E</title><itunes:summary>What we talk about.</itunes:summary></item></channel></rss>`;
    expect(parseFeed(podcast, "https://s.example/feed").items[0].html).toBe("<p>What we talk about.</p>");
  });

  it("gives a text without tags its paragraphs, and leaves out a picture that only counts", () => {
    const rss = (item: string) => parseFeed(`<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>T</title><item><guid>1</guid><title>E</title>${item}</item></channel></rss>`, "https://s.example/feed").items[0];
    expect(rss("<description>One, by &lt;jo@pod.example&gt;.\n\nTwo.</description>").html).toBe("<p>One, by &lt;jo@pod.example&gt;.</p><p>Two.</p>");
    expect(rss("<description>One.\n\n&lt;b&gt;Two&lt;/b&gt;.</description>").html).toBe("One.\n\n<b>Two</b>.");
    expect(rss('<media:content medium="image" url="https://pixel.wp.com/g.gif?x=1"/><media:thumbnail url="https://s.example/p.gif" width="1" height="1"/>').imageUrl).toBeNull();
  });

  it("reads Atom with xml:base and xhtml content", () => {
    const feed = parseFeed(
      `<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://blog.example/">
        <title type="text">Blog</title>
        <link rel="alternate" href="/"/>
        <author><name>Bob</name></author>
        <entry>
          <id>tag:blog.example,2024:1</id>
          <title>Hello</title>
          <link href="posts/hello"/>
          <updated>2024-01-02T03:04:05+01:00</updated>
          <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Hi <b>there</b></p></div></content>
        </entry>
      </feed>`,
      "https://blog.example/atom.xml",
    );
    expect(feed.title).toBe("Blog");
    expect(feed.siteUrl).toBe("https://blog.example/");
    const entry = feed.items[0];
    expect(entry.id).toBe("tag:blog.example,2024:1");
    expect(entry.link).toBe("https://blog.example/posts/hello");
    expect(entry.author).toBe("Bob");
    expect(entry.html).toBe("<p>Hi <b>there</b></p>");
    expect(entry.publishedAt).toBe(Date.UTC(2024, 0, 2, 2, 4, 5));
    expect(entry.authorUrl).toBeNull();
  });

  it("reads an Atom entry's author website", () => {
    const feed = parseFeed(
      `<feed xmlns="http://www.w3.org/2005/Atom">
        <title>Newsletters</title>
        <entry>
          <id>urn:x:1</id>
          <title>Issue 1</title>
          <author><name>The Weekly</name><uri>https://weekly.example</uri></author>
          <content type="html">&lt;p&gt;Hi&lt;/p&gt;</content>
        </entry>
      </feed>`,
      "https://w.example/newsletters/k7q2m9abcdef/t",
    );
    expect(feed.items[0].author).toBe("The Weekly");
    expect(feed.items[0].authorUrl).toBe("https://weekly.example");
  });

  it("reads RSS 1.0 and feeds with HTML entities", () => {
    const feed = parseFeed(
      `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">
        <channel><title>Old&nbsp;style</title><link>https://old.example/</link></channel>
        <item><title>A &mdash; B</title><link>https://old.example/1</link></item>
      </rdf:RDF>`,
      "https://old.example/rss",
    );
    expect(feed.title).toBe("Old style");
    expect(feed.items[0].title).toBe("A — B");
  });

  it("gives items without guid or link the same id as the Android app", () => {
    const feed = parseFeed(`<rss><channel><title>T</title><item><title>Only text</title><description>Body</description></item></channel></rss>`, "https://x.example/");
    expect(feed.items[0].id).toBe(fallbackId("Only text", null, "Body"));
    expect(fallbackId("Only text", null, "Body")).toBe("hash:" + javaHashCode("Only text|null|Body").toString(16));
  });

  it("keeps only http and https links, so a feed can't make a link run script", () => {
    const rss = parseFeed(
      `<rss version="2.0"><channel><title>T</title><link>javascript:alert(1)</link>
        <item><title>A</title><link>javascript:alert(document.domain)</link><guid>https://example.com/a</guid></item>
        <item><title>B</title><link>data:text/html,hi</link></item>
      </channel></rss>`,
      "https://example.com/feed.xml",
    );
    expect(rss.siteUrl).toBeNull();
    expect(rss.items[0].link).toBe("https://example.com/a");
    expect(rss.items[1].link).toBeNull();
    const atom = parseFeed(
      `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><link rel="alternate" href="javascript:void(0)"/>
        <entry><title>A</title><id>a</id><link rel="alternate" href="JavaScript:alert(1)"/></entry>
        <entry><title>B</title><id>b</id><link rel="alternate" href="/b"/></entry>
      </feed>`,
      "https://example.com/feed.xml",
    );
    expect(atom.siteUrl).toBeNull();
    expect(atom.items[0].link).toBeNull();
    expect(atom.items[1].link).toBe("https://example.com/b");
  });

  it("refuses web pages", () => {
    expect(() => parseFeed("<html><body>Hi</body></html>", "https://x.example/")).toThrow(NotAFeedError);
    expect(() => parseFeed("not xml at all", "https://x.example/")).toThrow(NotAFeedError);
  });
});

describe("HTML's named entities, as on Android", () => {
  it("leaves CDATA, comments and what the document declares itself", () => {
    expect(replaceHtmlEntities("Caf&eacute; &amp; &foo; <![CDATA[a&nbsp;b]]> <!-- &eacute; --> &nbsp;")).toBe("Caf&#233; &amp; &amp;foo; <![CDATA[a&nbsp;b]]> <!-- &eacute; --> &#160;");
    expect(replaceHtmlEntities('<!DOCTYPE rss [<!ENTITY brand "ACME">]>&brand; &eacute;')).toBe('<!DOCTYPE rss [<!ENTITY brand "ACME">]>&brand; &#233;');
    expect(replaceHtmlEntities("&eacute;<![CDATA[&eacute;")).toBe("&#233;<![CDATA[&eacute;");
  });

  it("a feed with very many CDATA sections or comments is read in time", () => {
    const start = performance.now();
    for (const part of ["<![CDATA[]]>", "<!---->"]) expect(replaceHtmlEntities(`&nbsp;${part.repeat(300_000)}`).startsWith("&#160;<!")).toBe(true);
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  it("an article without an id keeps its own when an entity turns up elsewhere in the feed", () => {
    const feed = (title: string) => `<rss version="2.0"><channel><title>F</title><item><title>${title}</title><description><![CDATA[<p>a&nbsp;b</p>]]></description></item></channel></rss>`;
    expect(parseFeed(feed("Caf&eacute;"), "https://x.test/f").items[0].id).toBe(parseFeed(feed("Café"), "https://x.test/f").items[0].id);
  });
});

describe("javaHashCode", () => {
  it("matches Java's String.hashCode", () => {
    expect(javaHashCode("")).toBe(0);
    expect(javaHashCode("hello")).toBe(99162322);
    // Negative in Java; unsigned here, like Kotlin's toUInt().
    expect(javaHashCode("Hello, world!")).toBe(-1880044555 >>> 0);
  });
});

describe("dates", () => {
  it("reads RFC 822 and ISO 8601 variants", () => {
    expect(parseFeedDate("Tue, 3 Jun 2008 11:05:30 GMT")).toBe(Date.UTC(2008, 5, 3, 11, 5, 30));
    expect(parseFeedDate("03 Jun 08 11:05 +0200")).toBe(Date.UTC(2008, 5, 3, 9, 5));
    expect(parseFeedDate("Wed, 04 June 2008 10:00:00 EST")).toBe(Date.UTC(2008, 5, 4, 15));
    expect(parseFeedDate("2008-06-03T11:05:30.123Z")).toBe(Date.UTC(2008, 5, 3, 11, 5, 30, 123));
    expect(parseFeedDate("2008-06-03")).toBe(Date.UTC(2008, 5, 3));
    expect(parseFeedDate("someday")).toBeNull();
    expect(parseFeedDate("")).toBeNull();
    expect(parseFeedDate("2008-02-30T00:00:00Z")).toBeNull();
    expect(parseFeedDate("0001-01-01T00:00:00Z")).toBeNull();
    // An empty date in a site's database.
    expect(parseFeedDate("Thu, 01 Jan 1970 00:00:00 +0000")).toBeNull();
    expect(parseFeedDate("1970-01-01T00:00:00+01:00")).toBeNull();
    expect(parseFeedDate("1969-07-20T20:17:00Z")).toBe(Date.UTC(1969, 6, 20, 20, 17));
  });

  it("reads a date with an unknown zone, without a time or with the month first", () => {
    const june3 = Date.UTC(2008, 5, 3, 11, 5, 30);
    expect(parseFeedDate("Tue, 03 Jun 2008 11:05:30 XYZ")).toBe(june3);
    expect(parseFeedDate("Tue, 3 Jun 2008")).toBe(Date.UTC(2008, 5, 3));
    expect(parseFeedDate("June 3, 2008 11:05:30")).toBe(june3);
    expect(parseFeedDate("Tuesday, June 3rd, 2008, 11:05:30 PM GMT")).toBe(june3 + 12 * 3_600_000);
    expect(parseFeedDate("Jun 3, 2008 12:00 AM")).toBe(Date.UTC(2008, 5, 3));
    expect(parseFeedDate("June 2008")).toBeNull();
    expect(parseFeedDate("June 3, 2008, 11:05:30 p.m.")).toBe(june3 + 12 * 3_600_000);
    for (const zone of ["+0200 (CEST)", "GMT+0200", "UTC+02:00", "GMT+2"]) expect(parseFeedDate(`Tue, 03 Jun 2008 13:05:30 ${zone}`), zone).toBe(june3);
  });
});

describe("html", () => {
  it("a snippet doesn't end in half an emoji", () => {
    expect(snippet("a" + "\u{1F600}".repeat(100), 80)).toBe("a" + "\u{1F600}".repeat(39) + "…");
  });

  it("makes plain text and snippets", () => {
    expect(toPlainText("<p>One</p><p>Two&nbsp;three</p><script>x()</script>")).toBe("One Two three");
    expect(snippet("<p>" + "word ".repeat(50) + "</p>", 20)).toBe("word word word word…");
  });

  it("never takes a tracking pixel as an article's picture", () => {
    const picture = (img: string) => parseFeed(`<rss><channel><title>F</title><item><guid>1</guid><title>T</title><description><![CDATA[${img}<p>x</p>]]></description></item></channel></rss>`, "https://x.example/").items[0].imageUrl;
    for (const img of ['<img src="https://x.example/a.gif" width="0">', '<img src="https://x.example/a.gif" height="1">', '<img src="https://x.example/a.gif" style="width:1px;height:1px">', '<img src="https://x.list-manage.com/track/open.php?u=1">'])
      expect(picture(img), img).toBeNull();
    expect(picture('<img src="https://x.example/a.gif" height="1"><img src="https://x.example/b.jpg">')).toBe("https://x.example/b.jpg");
  });
});

describe("rare feeds, as on Android", () => {
  it("reads RSS that is in a namespace of its own", () => {
    const feed = parseFeed('<rss version="2.0" xmlns="http://backend.userland.com/rss2"><channel><title>Old</title><link>https://a.example/</link><item><title>One</title><guid>1</guid><description>Text</description></item></channel></rss>', "https://a.example/feed");
    expect([feed.title, feed.siteUrl, feed.items.map((i) => [i.title, i.html])]).toEqual(["Old", "https://a.example/", [["One", "Text"]]]);
  });

  it("takes no small picture for the article's own", () => {
    const picture = (media: string, html = '<img src="https://a.example/big.jpg">') =>
      parseFeed(`<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><title>F</title><item><guid>1</guid><title>T</title>${media}<description><![CDATA[${html}]]></description></item></channel></rss>`, "https://a.example/").items[0]!.imageUrl;
    expect(picture('<media:thumbnail url="https://a.example/s72-c/big.jpg" width="72" height="72"/>')).toBe("https://a.example/big.jpg");
    expect(picture('<media:thumbnail url="https://a.example/lead.jpg" width="240"/>')).toBe("https://a.example/lead.jpg");
    expect(picture('<media:thumbnail url="https://a.example/lead.jpg" width="0"/>')).toBe("https://a.example/lead.jpg");
    // Better than none.
    expect(picture('<media:thumbnail url="https://a.example/small.jpg" width="72"/>', "<p>No picture</p>")).toBe("https://a.example/small.jpg");
    expect(picture('<media:thumbnail url="https://a.example/lead.jpg"/>')).toBe("https://a.example/lead.jpg");
    expect(picture("", '<img src="https://a.example/me.jpg" width="40" height="40"><img src="https://a.example/big.jpg" width="100%" height="20">')).toBe("https://a.example/big.jpg");
  });
});
