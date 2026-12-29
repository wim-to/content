package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedParserTest {
    private fun parse(
        xml: String,
        base: String = "https://example.com/feed.xml",
    ) = FeedParser.parse(xml.toByteArray(), base)

    @Test
    fun `a file that says UTF-16 and isn't is read`() {
        val feed = """<?xml version="1.0" encoding="utf-16"?><rss version="2.0"><channel><title>Café</title><item><title>Eén</title><link>https://a.example/1</link></item></channel></rss>"""
        assertEquals("Café", FeedParser.parse(feed.toByteArray(), "https://a.example/feed").title)
        assertEquals("Café", FeedParser.parse(feed.toByteArray(Charsets.UTF_16), "https://a.example/feed").title)
        val opml = """<?xml version="1.0" encoding="utf-16"?><opml version="2.0"><body><outline text="Café" xmlUrl="https://a.example/feed"/></body></opml>"""
        assertEquals(listOf("Café"), Opml.parse(opml.toByteArray()).map { it.title })
        assertEquals(listOf("Café"), Opml.parse(opml.toByteArray(Charsets.UTF_16)).map { it.title })
    }

    @Test
    fun `a video or podcast without a text shows its description`() {
        val video = parse("""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>T</title><entry><id>yt:video:abcdefg_-12</id><yt:videoId>abcdefg_-12</yt:videoId><title>V</title><link rel="alternate" href="https://www.youtube.com/watch?v=1"/><media:group><media:title>V</media:title><media:description>One &lt;3 line.
Second line.

New part.</media:description></media:group></entry></feed>""")
        assertEquals("""<iframe src="https://www.youtube.com/embed/abcdefg_-12"></iframe><p>One &lt;3 line.<br>Second line.</p><p>New part.</p>""", video.items.single().html)
        val bare = parse("""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/" xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>T</title><entry><id>1</id><yt:videoId>abcdefg_-12</yt:videoId><title>V</title><media:group><media:title>V</media:title></media:group></entry></feed>""")
        assertEquals("""<iframe src="https://www.youtube.com/embed/abcdefg_-12"></iframe>""", bare.items.single().html)
        val podcast = parse("""<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>T</title><item><guid>1</guid><title>E</title><itunes:summary>What we talk about.</itunes:summary></item></channel></rss>""")
        assertEquals("<p>What we talk about.</p>", podcast.items.single().html)
    }

    @Test
    fun `gives a text without tags its paragraphs, and leaves out a picture that only counts`() {
        fun item(xml: String) = parse("""<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>T</title><item><guid>1</guid><title>E</title>$xml</item></channel></rss>""").items.single()
        assertEquals("<p>One, by &lt;jo@pod.example&gt;.</p><p>Two.</p>", item("<description>One, by &lt;jo@pod.example&gt;.\n\nTwo.</description>").html)
        assertEquals("One.\n\n<b>Two</b>.", item("<description>One.\n\n&lt;b&gt;Two&lt;/b&gt;.</description>").html)
        assertEquals(null, item("""<media:content medium="image" url="https://pixel.wp.com/g.gif?x=1"/><media:thumbnail url="https://s.example/p.gif" width="1" height="1"/>""").imageUrl)
    }

    @Test
    fun `reads an RSS 2 feed`() {
        val feed =
            parse(
                """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
                  <channel>
                    <title>Example &amp; Co</title>
                    <link>https://example.com/</link>
                    <item>
                      <title>First post</title>
                      <link>https://example.com/first</link>
                      <guid isPermaLink="false">post-1</guid>
                      <pubDate>Tue, 03 Jun 2008 11:05:30 GMT</pubDate>
                      <dc:creator>Ann</dc:creator>
                      <description>Short</description>
                      <content:encoded><![CDATA[<p>The <b>full</b> text</p>]]></content:encoded>
                    </item>
                  </channel>
                </rss>
                """.trimIndent(),
            )
        assertEquals("Example & Co", feed.title)
        assertEquals("https://example.com/", feed.siteUrl)
        val item = feed.items.single()
        assertEquals("post-1", item.id)
        assertEquals("First post", item.title)
        assertEquals("https://example.com/first", item.link)
        assertEquals("Ann", item.author)
        assertEquals("<p>The <b>full</b> text</p>", item.html)
        assertEquals(1_212_491_130_000L, item.publishedAt)
    }

    @Test
    fun `uses a permalink guid as the link and the link as the id`() {
        val feed =
            parse(
                """
                <rss version="2.0"><channel><title>T</title>
                  <item><title>A</title><guid>https://example.com/a</guid></item>
                  <item><title>B</title><link>/b</link></item>
                </channel></rss>
                """.trimIndent(),
            )
        assertEquals("https://example.com/a", feed.items[0].link)
        assertEquals("https://example.com/b", feed.items[1].link)
        assertEquals("https://example.com/b", feed.items[1].id)
    }

    @Test
    fun `ignores elements from other namespaces with the same name`() {
        val feed =
            parse(
                """
                <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>T</title>
                  <item><media:title>Wrong</media:title><title>Right</title><link>https://example.com/x</link></item>
                </channel></rss>
                """.trimIndent(),
            )
        assertEquals("Right", feed.items.single().title)
    }

    @Test
    fun `reads an RSS 1 (RDF) feed`() {
        val feed =
            parse(
                """
                <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"
                    xmlns:dc="http://purl.org/dc/elements/1.1/">
                  <channel><title>RDF feed</title><link>https://example.org/</link></channel>
                  <item><title>One</title><link>https://example.org/1</link><dc:date>2024-05-01T10:00:00+02:00</dc:date></item>
                </rdf:RDF>
                """.trimIndent(),
            )
        assertEquals("RDF feed", feed.title)
        assertEquals("One", feed.items.single().title)
        assertEquals(1_714_550_400_000L, feed.items.single().publishedAt)
    }

    @Test
    fun `reads an Atom feed with relative links and xhtml content`() {
        val feed =
            parse(
                """
                <feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://blog.example.com/">
                  <title type="html">My &lt;i&gt;blog&lt;/i&gt;</title>
                  <link rel="self" href="/atom.xml"/>
                  <link href="/"/>
                  <author><name>Bo</name></author>
                  <entry>
                    <id>tag:example,2024:1</id>
                    <title>Hello</title>
                    <link rel="alternate" href="posts/hello"/>
                    <updated>2024-01-02T03:04:05Z</updated>
                    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Hi <a href="x">there</a></p></div></content>
                  </entry>
                </feed>
                """.trimIndent(),
            )
        assertEquals("My blog", feed.title)
        assertEquals("https://blog.example.com/", feed.siteUrl)
        val entry = feed.items.single()
        assertEquals("tag:example,2024:1", entry.id)
        assertEquals("https://blog.example.com/posts/hello", entry.link)
        assertEquals("Bo", entry.author)
        assertEquals("<p>Hi <a href=\"x\">there</a></p>", entry.html)
        assertEquals(1_704_164_645_000L, entry.publishedAt)
        assertNull(entry.authorUrl)
    }

    @Test
    fun `reads an Atom entry's author website`() {
        val feed =
            parse(
                """
                <feed xmlns="http://www.w3.org/2005/Atom">
                  <title>Newsletters</title>
                  <entry>
                    <id>urn:x:1</id>
                    <title>Issue 1</title>
                    <author><name>The Weekly</name><uri>https://weekly.example</uri></author>
                    <content type="html">&lt;p&gt;Hi&lt;/p&gt;</content>
                  </entry>
                </feed>
                """.trimIndent(),
            )
        val entry = feed.items.single()
        assertEquals("The Weekly", entry.author)
        assertEquals("https://weekly.example", entry.authorUrl)
    }

    @Test
    fun `escapes plain text Atom content`() {
        val feed =
            parse(
                """
                <feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>
                  <entry><id>1</id><title>A</title><summary>1 &lt; 2
                and more</summary></entry>
                </feed>
                """.trimIndent(),
            )
        assertEquals("1 &lt; 2<br>and more", feed.items.single().html)
    }

    @Test
    fun `accepts HTML entities and leading whitespace that strict XML rejects`() {
        val feed = parse("\n  <rss version=\"2.0\"><channel><title>Caf&eacute;&nbsp;news &mdash; daily</title></channel></rss>")
        assertEquals("Café news — daily", feed.title)
    }

    @Test
    fun `gives HTML entities to the parser as numbers, since Android drops the ones it doesn't know`() {
        val fixed = { xml: String -> String(FeedParser.withNumericEntities(xml.toByteArray()), Charsets.UTF_8) }
        assertEquals("<t>Expos&#233; &amp; &#8212; é &amp;bogus; &#60;</t>", fixed("<t>Expos&eacute; &amp; &mdash; é &bogus; &#60;</t>"))
        // In CDATA it is the article's own HTML, and a name the file explains itself keeps its meaning.
        assertEquals("<t><![CDATA[&eacute;]]>&#233;<!-- &eacute; --></t>", fixed("<t><![CDATA[&eacute;]]>&eacute;<!-- &eacute; --></t>"))
        val declared = "<!DOCTYPE rss [<!ENTITY eacute \"E\">]><rss>&eacute;</rss>"
        assertEquals(declared, fixed(declared))
        val latin = "<t>caf\u00e9 &eacute;</t>".toByteArray(Charsets.ISO_8859_1)
        assertEquals("<t>caf\u00e9 &#233;</t>", String(FeedParser.withNumericEntities(latin), Charsets.ISO_8859_1))
    }

    @Test
    fun `reads a feed in the charset the server names`() {
        val bytes = "<rss><channel><title>Caf\u00e9</title></channel></rss>".toByteArray(Charsets.ISO_8859_1)
        assertEquals("Caf\u00e9", FeedParser.parse(bytes, "https://example.com/", "ISO-8859-1").title)
        val marked = "\uFEFF<rss><channel><title>Caf\u00e9</title></channel></rss>".toByteArray()
        assertEquals("Caf\u00e9", FeedParser.parse(marked, "https://example.com/", "ISO-8859-1").title)
        val own = "<rss><channel><title>Caf\u00e9</title></channel></rss>".toByteArray()
        assertEquals("Caf\u00e9", FeedParser.parse(own, "https://example.com/", "no-such-charset").title)
    }

    @Test(expected = NotAFeedException::class)
    fun `a feed nested thousands of levels deep is no feed, not a crash`() {
        val depth = 200_000
        parse("<feed xmlns=\"http://www.w3.org/2005/Atom\"><title>T</title><entry><content type=\"xhtml\">" + "<b>".repeat(depth) + "</b>".repeat(depth) + "</content></entry></feed>")
    }

    @Test
    fun `links other than web pages are no link`() {
        val item = parse("<rss><channel><title>T</title><item><title>A</title><link>mailto:me@example.com</link></item></channel></rss>").items.single()
        assertNull(item.link)
    }

    @Test
    fun `gives items without guid or link a stable id`() {
        val xml = "<rss><channel><title>T</title><item><title>Only a title</title></item></channel></rss>"
        assertEquals(parse(xml).items.single().id, parse(xml).items.single().id)
        assertTrue(parse(xml).items.single().id.startsWith("hash:"))
    }

    @Test
    fun `uses the start of the text when an item has no title`() {
        val feed = parse("<rss><channel><title>T</title><item><description>Just a note</description></item></channel></rss>")
        assertEquals("Just a note", feed.items.single().title)
    }

    @Test(expected = NotAFeedException::class)
    fun `rejects a web page`() {
        parse("<!DOCTYPE html><html><head><title>Page</title></head><body><p>Hi<br></p></body></html>")
    }

    @Test(expected = NotAFeedException::class)
    fun `rejects other XML`() {
        parse("<sitemap><url>https://example.com</url></sitemap>")
    }

    @Test
    fun `does not read local files named in the document`() {
        val xml =
            """
            <?xml version="1.0"?>
            <!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/hostname">]>
            <rss><channel><title>A&xxe;B</title></channel></rss>
            """.trimIndent()
        val title =
            try {
                parse(xml).title
            } catch (_: NotAFeedException) {
                null
            }
        assertTrue("title was $title", title == null || title == "AB")
    }

    @Test
    fun `finds item pictures in Media RSS, enclosures and the text`() {
        val feed =
            parse(
                """
                <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>T</title>
                  <item><title>Media</title><link>https://e.com/1</link>
                    <media:content url="https://e.com/small.jpg" medium="image" width="300"/>
                    <media:content url="https://e.com/big.jpg" medium="image" width="1200"/>
                    <media:content url="https://e.com/clip.mp4" medium="video"/>
                  </item>
                  <item><title>Group</title><link>https://e.com/2</link>
                    <media:group><media:thumbnail url="http://e.com/thumb.jpg"/></media:group>
                  </item>
                  <item><title>Enclosure</title><link>https://e.com/3</link>
                    <enclosure url="https://e.com/podcast.mp3" type="audio/mpeg"/>
                    <enclosure url="https://e.com/cover.png" type="image/png"/>
                  </item>
                  <item><title>Text</title><link>https://e.com/posts/4</link>
                    <description><![CDATA[<p>Hi <img src="pic.webp"></p>]]></description>
                  </item>
                  <item><title>None</title><link>https://e.com/5</link><description>Just text</description></item>
                </channel></rss>
                """.trimIndent(),
            )
        assertEquals(
            listOf("https://e.com/big.jpg", "https://e.com/thumb.jpg", "https://e.com/cover.png", "https://e.com/posts/pic.webp", null),
            feed.items.map { it.imageUrl },
        )
    }

    @Test
    fun `finds Atom enclosure pictures`() {
        val feed =
            parse(
                """
                <feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>
                  <entry><id>1</id><title>A</title><link href="https://e.com/a"/>
                    <link rel="enclosure" type="image/jpeg" href="/img/a.jpg"/></entry>
                </feed>
                """.trimIndent(),
            )
        assertEquals("https://e.com/img/a.jpg", feed.items.single().imageUrl)
    }

    @Test
    fun `keeps a missing date empty`() {
        val feed = parse("<rss><channel><title>T</title><item><title>A</title><link>https://e.com/a</link></item></channel></rss>")
        assertNull(feed.items.single().publishedAt)
    }

    @Test
    fun `a server that calls a latin1 file UTF-8 isn't believed`() {
        val bytes = "<?xml version=\"1.0\" encoding=\"ISO-8859-1\"?><rss><channel><title>Caf\u00e9</title></channel></rss>".toByteArray(Charsets.ISO_8859_1)
        assertEquals("Caf\u00e9", FeedParser.parse(bytes, "https://example.com/", "UTF-8").title)
    }

    @Test
    fun `a server that calls everything latin1 is only believed when the file isn't UTF-8`() {
        fun feed(encoding: String) = """<?xml version="1.0" encoding="$encoding"?><rss version="2.0"><channel><title>Café</title><item><title>It’s</title><link>https://x.example/1</link></item></channel></rss>"""
        val utf8 = FeedParser.parse(feed("UTF-8").toByteArray(), "https://x.example/", "ISO-8859-1")
        assertEquals("Café" to "It’s", utf8.title to utf8.items.single().title)
        val windows = FeedParser.parse(feed("windows-1252").toByteArray(java.nio.charset.Charset.forName("windows-1252")), "https://x.example/", "ISO-8859-1")
        assertEquals("Café" to "It’s", windows.title to windows.items.single().title)
    }

    @Test
    fun `named entities become numbers, except XML's own, in CDATA and in comments`() {
        assertEquals("&#233;&lt;&amp;nope; & b &x; <![CDATA[&eacute;]]><!--&eacute;-->&#8212;", FeedParser.replaceHtmlEntities("&eacute;&lt;&nope; & b &x; <![CDATA[&eacute;]]><!--&eacute;-->&mdash;"))
        assertEquals("&#189; <!-- &eacute;", FeedParser.replaceHtmlEntities("&frac12; <!-- &eacute;"))
    }

    @Test
    fun `curly quotes survive in a file that calls itself ISO-8859-1`() {
        val feed = "<?xml version=\"1.0\" encoding=\"ISO-8859-1\"?><rss><channel><title>F</title><item><title>\u201Ccaf\u00E9\u201D \u2013 it\u2019s</title></item></channel></rss>"
        assertEquals("\u201Ccaf\u00E9\u201D \u2013 it\u2019s", FeedParser.parse(feed.toByteArray(charset("windows-1252")), "https://a.example/").items.single().title)
    }

    @Test
    fun `entities of old editors show as in a browser`() {
        assertEquals("Land 12", Html.toPlainText("<table><tr><th>Land</th><td>12</td></tr></table>"))
        assertEquals("it\u2019s \u2013 \u20AC5 \u0160 \u2265 \u221E \u2665", Html.toPlainText("it&#146;s &#x96; &#128;5 &Scaron; &ge; &infin; &hearts;"))
    }

    private fun titled(
        title: String,
        text: String = "x",
    ) = """<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><item><title>$title</title><guid>1</guid><description>$text</description></item></channel></rss>"""

    @Test
    fun `a feed with characters XML has no place for is read without them`() {
        assertEquals("Bad ctl", parse(titled("Bad\u0008 ctl")).items[0].title)
        assertEquals("Bad ctl", parse(titled("Bad&#8; ctl", "x&#x1F;y")).items[0].title)
        assertEquals("A \uD83D\uDE00", parse(titled("A &#55357;&#56832;")).items[0].title)
        assertEquals("Q&A & more", parse(titled("Q&A & more")).items[0].title)
        assertEquals("a & b", parse(titled("<![CDATA[a & b]]>\u0001")).items[0].title)
    }

    @Test
    fun `a feed with something around it, or prefixes it doesn't explain, is read`() {
        assertEquals("T", parse("<br />\n<b>Warning</b>: something in line 3<br />\n" + titled("T") + "\n<!-- cached --><script>x</script>").items[0].title)
        val undeclared = titled("T").replace("<guid>", "<dc:creator>Ann</dc:creator><guid>")
        assertEquals("Ann", parse(undeclared).items[0].author)
    }

    @Test(timeout = 20_000)
    fun `a damaged file of a megabyte keeps nothing busy`() {
        for (piece in listOf("&", "&#8;", "<!--", "<![CDATA[", "&#55357;", "a:b ", "<a", "\u0001")) {
            assertNull(runCatching { parse("<rss><channel><title>" + piece.repeat(1_000_000 / piece.length)) }.getOrNull()?.items?.firstOrNull())
        }
    }
    @Test
    fun `reads RSS that is in a namespace of its own`() {
        val feed = parse("""<rss version="2.0" xmlns="http://backend.userland.com/rss2"><channel><title>Old</title><link>https://a.example/</link><item><title>One</title><guid>1</guid><description>Text</description></item></channel></rss>""")
        assertEquals("Old", feed.title)
        assertEquals("https://a.example/", feed.siteUrl)
        assertEquals("One" to "Text", feed.items.single().let { it.title to it.html })
    }

    @Test
    fun `charsets are read as browsers read them`() {
        // Each has a letter that only Windows' larger version of the charset knows.
        val texts = mapOf("gb2312" to ("gb18030" to "\u9555\u57FA"), "shift_jis" to ("windows-31j" to "\u2460\u9AD9"), "euc-kr" to ("ms949" to "\uB620"), "iso-8859-9" to ("windows-1254" to "\u201C\u0131\u201D"))
        for ((name, larger) in texts) {
            val (charset, text) = larger
            val xml = """<?xml version="1.0" encoding="$name"?><rss><channel><title>$text</title></channel></rss>"""
            assertEquals(name, text, FeedParser.parse(xml.toByteArray(charset(charset)), "https://a.example/").title)
            assertEquals("$name served", text, FeedParser.parse(xml.toByteArray(charset(charset)), "https://a.example/", name).title)
            assertEquals("$name page", text, ArticleExtractor.decode(text.toByteArray(charset(charset)), name))
        }
    }

    @Test
    fun `a small picture isn't the article's own`() {
        fun picture(
            media: String,
            html: String = """&lt;img src="https://a.example/big.jpg"&gt;""",
        ) =
            parse("""<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><title>F</title><item><guid>1</guid><title>T</title>$media<description>$html</description></item></channel></rss>""").items.single().imageUrl
        assertEquals("https://a.example/big.jpg", picture("""<media:thumbnail url="https://a.example/s72-c/big.jpg" width="72" height="72"/>"""))
        assertEquals("https://a.example/lead.jpg", picture("""<media:thumbnail url="https://a.example/lead.jpg" width="240"/>"""))
        assertEquals("https://a.example/lead.jpg", picture("""<media:thumbnail url="https://a.example/lead.jpg"/>"""))
        assertEquals("https://a.example/lead.jpg", picture("""<media:thumbnail url="https://a.example/lead.jpg" width="0"/>"""))
        // Better than none.
        assertEquals("https://a.example/small.jpg", picture("""<media:thumbnail url="https://a.example/small.jpg" width="72"/>""", "No picture"))
    }
}
