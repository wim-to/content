package to.wim.content.feed

import to.wim.content.data.needsFullText
import to.wim.content.sync.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The plain parts around the article extractor. Finding the article itself is the web app's code,
 * which the WebView runs; its tests (web/test/articleExtractor.test.ts, with the sample pages in
 * testdata/articles) cover both apps.
 */
class ArticleExtractorTest {
    @Test
    fun `the script hands the page over as JavaScript strings`() {
        val html = "<p>\"Quotes\", a backslash \\ and a\nnew line</p></script>"
        val script = ArticleExtractor.script(html, "https://example.com/a?b=\"c\"")
        assertTrue(script.startsWith("extractArticle("))
        assertTrue(script.endsWith(")"))
        val args = Json.parse("[" + script.removePrefix("extractArticle(").removeSuffix(")") + "]")
        assertEquals(listOf(html, "https://example.com/a?b=\"c\""), args)
    }

    @Test
    fun `reads the article from the WebView's result`() {
        assertEquals("<p>Café & \"more\"</p>", ArticleExtractor.result("\"<p>Café & \\\"more\\\"</p>\""))
        assertEquals("<p>é</p>", ArticleExtractor.result("\"<p>\\u00e9</p>\""))
        // No article, an error in the page (null), or something unexpected.
        assertNull(ArticleExtractor.result("null"))
        assertNull(ArticleExtractor.result(null))
        assertNull(ArticleExtractor.result("\"  \""))
        assertNull(ArticleExtractor.result("42"))
        assertNull(ArticleExtractor.result("not json"))
    }

    @Test
    fun `decodes pages in the charset they declare`() {
        val bytes = "<meta charset=\"iso-8859-1\"><p>Café</p>".toByteArray(Charsets.ISO_8859_1)
        assertTrue(ArticleExtractor.decode(bytes).contains("Café"))
        assertTrue(ArticleExtractor.decode("<p>Café</p>".toByteArray()).contains("Café"))
    }

    @Test
    fun `only short feed texts count as summaries`() {
        assertTrue(needsFullText("<p>A short summary.</p>"))
        assertFalse(needsFullText("<p>${"word ".repeat(400)}</p>"))
        // A video with its player has nothing more on its page.
        assertFalse(needsFullText("""<iframe src="https://www.youtube.com/embed/1"></iframe><p>Short.</p>""", "https://www.youtube.com/watch?v=1"))
        assertTrue(needsFullText("", "https://www.youtube.com/watch?v=1"))
    }

    @Test
    fun `a long teaser that links to its own article counts as a summary`() {
        val link = "https://example.com/2026/10/story/"
        val teaser = "<p>${"word ".repeat(400)}</p><p><a href=\"$link\">Read full article</a></p><p><a href=\"$link#comments\">Comments</a></p>"
        assertTrue(needsFullText(teaser, link))
        assertTrue(needsFullText(teaser.replace("https://example.com", "http://www.example.com"), link))
        // Links elsewhere don't make a long text a summary.
        val text = "<p>${"word ".repeat(400)}</p>"
        assertFalse(needsFullText("$text<p><a href=\"https://example.com/other\">More</a></p>", link))
        assertTrue(needsFullText("$text<p><a title='a > b' href=$link>More</a></p>", link))
        // WordPress puts these under whole articles too.
        assertFalse(needsFullText("$text<p>The post <a href=\"$link/\">T</a> appeared first on <a href=\"https://example.com\">A</a>.</p>", link))
        assertFalse(needsFullText("$text<p><a href=\"$link/#comments\">3 comments</a></p>", link))
        assertFalse(needsFullText("$text<p>So they say.<a href=\"$link#fn1\">1</a></p>", link))
        assertTrue(needsFullText("$text<p><a href=\"$link#xtor=RSS-1\">Read on</a></p>", link))
        assertTrue(needsFullText("$text<p><a href=\"$link#rss\">Read on</a></p>", "$link#rss"))
        assertTrue(needsFullText("$text<p><a href=\"$link#continue-reading\">Read on</a></p>", link))
        assertTrue(needsFullText("$text<p><a href=\"$link#more-12\">Read on</a></p>", link))
        assertTrue(needsFullText("$text<p><a href=\"$link?utm_source=rss&amp;utm_medium=feed\">Read on</a></p>", link))
        assertTrue(needsFullText("$text<p><a href=\"$link\">Read on</a></p>", "$link?utm_source=rss"))
        assertFalse(needsFullText("$text<p><a href=\"$link?page=2\">Read on</a></p>", link))
        assertTrue(needsFullText("$text<p><a href=\"$link\">Read more</a></p><p><a href=\"https://example.com/\">A</a></p>", link))
    }

    @Test
    fun `the charset the server names decides, unless the page starts with a UTF-8 mark`() {
        assertEquals("windows-1252", ArticleExtractor.charsetOf("text/html; charset=windows-1252"))
        assertEquals("utf-8", ArticleExtractor.charsetOf("text/html;Charset=\"utf-8\""))
        assertEquals(null, ArticleExtractor.charsetOf("text/html"))
        val latin = "<p>Café</p>".toByteArray(Charsets.ISO_8859_1)
        assertEquals("<p>Café</p>", ArticleExtractor.decode(latin, "iso-8859-1"))
        // Curly quotes and a dash in an old Western page.
        val old = "<p>\u201CCafé\u201D \u2013</p>"
        for (name in listOf("iso-8859-1", "windows-1252")) {
            assertEquals(old, ArticleExtractor.decode(old.toByteArray(charset("windows-1252")), name))
        }
        val declares = "<meta charset=windows-1252>$old"
        // One broken byte, or an old page saved again, doesn't make a UTF-8 page something else.
        val broken = "<meta charset=iso-8859-1>Caf\u00E9 \u2013 \u00E9\u00E9n".toByteArray() + 0xC3.toByte()
        assertTrue(ArticleExtractor.decode(broken, "utf-8").contains("Caf\u00E9 \u2013 \u00E9\u00E9n"))
        assertTrue(ArticleExtractor.decode("<meta charset=utf-16>Caf\u00E9".toByteArray()).endsWith("Caf\u00E9"))
        assertEquals(declares, ArticleExtractor.decode(declares.toByteArray(charset("windows-1252")), "utf-8"))
        assertEquals("<p>Café</p>", ArticleExtractor.decode("\uFEFF<p>Café</p>".toByteArray(), "iso-8859-1"))
        // One nobody knows: as if none was named.
        assertEquals("<p>Café</p>", ArticleExtractor.decode("<p>Café</p>".toByteArray(), "x-nonsense"))
    }
}
