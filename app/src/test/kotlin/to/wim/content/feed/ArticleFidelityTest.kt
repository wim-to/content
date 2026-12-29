package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/** What a site wrote stays as it wrote it (audit 7). The web app's articleFidelity.test.ts has the same cases. */
class ArticleFidelityTest {
    private val base = "https://site.example/a"
    private val youtube = "https://www.youtube.com/embed/abc123XYZ_-"

    private fun split(html: String) = ArticleBlocks.split(html, base)

    /** A short form: a list's items with their markers, quotes as >, pictures as [address]. */
    private fun shape(html: String) =
        split(html).flatMap { block ->
            when (block) {
                is ArticleBlock.Text -> listOf(block.html)
                is ArticleBlock.Heading -> listOf("#" + block.html)
                is ArticleBlock.Quote -> block.paragraphs.map { "> $it" }
                is ArticleBlock.ListBlock -> block.items.map { "${it.marker} ${it.html}" }
                is ArticleBlock.Code -> listOf("`" + block.text)
                is ArticleBlock.Image -> listOf("[${block.url.substringAfterLast('/')}]")
                is ArticleBlock.Embed -> listOf("(${block.kind})")
            }
        }

    @Test
    fun `an attribute with a bracket in it is part of its tag`() {
        assertEquals("<img alt=\"a &gt; b\" src=x>1 > 0", HtmlScan.withPlainAttributes("<img alt=\"a > b\" src=x>1 > 0"))
        assertEquals("a &lt; b = \">\"", HtmlScan.withPlainAttributes("a < b = \">\""))
        // Not in comments, scripts, or text that only looks like one.
        for (same in listOf("<!-- <a b='>'> -->", "<script>a = '<b>' > '<c d=\">\">'</script>", "<p title=\"never ends > x", "<p", "<")) {
            assertEquals(same, HtmlScan.withPlainAttributes(same))
        }
        assertEquals(listOf("t", "[1.jpg]"), shape("<p>t</p><img alt=\"a > b\" src=\"https://i.example/1.jpg\">"))
        assertEquals(listOf("One <span data-x=\"&lt;b&gt;\">two</span>"), shape("<p title='x > y'>One <span data-x=\"<b>\">two</span></p>"))
        assertEquals("One", Html.toPlainText("<p title='x > y'>One</p>"))
        assertEquals("https://i.example/1.jpg", ArticleBlocks.firstImage("<img alt='>' src='https://i.example/1.jpg'>", base))
        assertEquals("https://i.example/2.jpg", ArticleBlocks.firstImage("<!-- <img src='https://i.example/old.jpg'> --><img src='https://i.example/2.jpg'>", base))
    }

    @Test
    fun `a list and a quote go on after a picture`() {
        assertEquals(
            listOf("1. One", "[1.jpg]", "2. Two", "3. Three"),
            shape("<ol><li>One<img src='https://i.example/1.jpg'></li><li>Two</li><li>Three</li></ol>"),
        )
        assertEquals(
            listOf("> One", "[1.jpg]", "> Two", "Three"),
            shape("<blockquote><p>One</p><img src='https://i.example/1.jpg'><p>Two</p></blockquote><p>Three</p>"),
        )
    }

    @Test
    fun `a list counts as the site says`() {
        assertEquals(listOf("5. a", "6. b"), shape("<ol start=\"5\"><li>a</li><li>b</li></ol>"))
        assertEquals(listOf("1. a", "4. b", "5. c"), shape("<ol><li>a</li><li value='4'>b</li><li>c</li></ol>"))
        assertEquals(listOf("3. a", "2. b", "1. c"), shape("<ol reversed><li>a</li><li>b<ul></ul></li><li>c</li></ol>"))
        assertEquals(listOf("9. a", "8. b"), shape("<ol reversed start=9><li>a</li><li>b</li></ol>"))
        assertEquals(listOf("• a"), shape("<ul start=5><li>a</li></ul>"))
    }

    @Test
    fun `links have their whole address, or none`() {
        assertEquals(
            listOf("<a href=\"https://site.example/b?c=1&amp;d=2\">b</a> <a>call</a> <a href=\"mailto:a@b.example\">mail</a>"),
            shape("<p><a href=\"/b?c=1&amp;d=2\">b</a> <a href=\"tel:+3212\">call</a> <a href='mailto:a@b.example'>mail</a></p>"),
        )
    }

    @Test
    fun `an icon in a sentence is no picture of its own, a formula is its text`() {
        assertEquals(listOf("See this"), shape("<p>See <img width=16 height=16 src='https://i.example/i.png'>this</p>"))
        assertEquals(listOf("Since a^2 holds"), shape("<p>Since <img class='latex' width='30' alt='a^2' src='https://i.example/i.png'> holds</p>"))
        assertEquals(listOf("[i.png]"), shape("<img width=49 src='https://i.example/i.png'>"))
    }

    @Test
    fun `a repeated line stays, a caption written twice goes`() {
        assertEquals(listOf("Song", "La la", "La la"), shape("<p>Song</p><p>La la</p><p>La la</p>"))
        assertEquals(listOf("[1.jpg]", "A cat", "Text"), shape("<img src='https://i.example/1.jpg'><p>A cat</p><p>A cat</p><p>Text</p>"))
    }

    @Test
    fun `an iframe loaded once you scroll to it is a player`() {
        for (src in listOf("src='$youtube'", "src='about:blank' data-src='$youtube'", "src data-lazy-src='$youtube'")) {
            assertEquals(listOf("(YouTube)"), shape("<iframe $src></iframe>").map { it.replace("Youtube", "YouTube", ignoreCase = true) })
        }
    }

    @Test
    fun `the first of two attributes with one name counts`() {
        assertEquals(listOf("[1.jpg]"), shape("<img src='https://i.example/1.jpg' src='https://i.example/2.jpg'>"))
    }

    @Test
    fun `nothing of a script or comment shows`() {
        assertEquals(listOf("a", "b"), shape("<p>a</p><script>if (a < b) x = '<img src=https://i.example/1.jpg>'</script><!-- <img src='https://i.example/2.jpg'> --><p>b</p>"))
    }

    @Test
    fun `a site's text can't take the place of a picture`() {
        assertEquals(listOf("[1.jpg]", "x"), split("<img src='https://i.example/1.jpg'><ReaderBlock 0><p>x</p>").map { if (it is ArticleBlock.Image) "[1.jpg]" else Html.toPlainText((it as ArticleBlock.Text).html) }.filter { it.isNotEmpty() })
    }

    @Test
    fun `words of two blocks stay apart, and later entities are read`() {
        assertEquals("A B C D E", Html.toPlainText("<dl><dt>A</dt><dd>B</dd></dl><section>C</section>D<hr>E"))
        assertEquals("a:b #1 ✓", Html.toPlainText("a&colon;b &num;1 &check;"))
    }

    private fun item(inner: String) =
        FeedParser.parse("<rss version=\"2.0\"><channel><title>F</title><item><title>T</title><guid>1</guid>$inner</item></channel></rss>".toByteArray(), base).items.single()

    @Test
    fun `an author is a name, not the address before it`() {
        assertEquals("Ann Lee", item("<author>ann@site.example (Ann Lee)</author>").author)
        assertEquals("ann@site.example", item("<author>ann@site.example</author>").author)
        assertEquals("Ann (editor)", item("<author>Ann (editor)</author>").author)
        assertEquals("ann@site.example ( )", item("<author>ann@site.example ( )</author>").author)
    }

    @Test
    fun `one line break in an XHTML text is one`() {
        val atom = "<feed xmlns=\"http://www.w3.org/2005/Atom\"><title>F</title><entry><id>1</id><title>T</title><content type=\"xhtml\"><div xmlns=\"http://www.w3.org/1999/xhtml\">a<br/>b<hr/></div></content></entry></feed>"
        val html = FeedParser.parse(atom.toByteArray(), base).items.single().html
        assertFalse(html, html.contains("</br>") || html.contains("</hr>"))
        assertEquals(listOf("a<br>b"), shape(html))
    }

    @Test
    fun `the port of an http address goes with it`() {
        assertEquals("https://a.example/feed", FeedDiscovery.normalizeUrl("http://a.example:80/feed"))
        assertEquals("https://a.example:8443/feed", FeedDiscovery.normalizeUrl("https://a.example:8443/feed"))
        assertNull(FeedDiscovery.normalizeUrl("http://a.example:x/feed"))
    }

    @Test
    fun `columns inside letters of size 0 stay, a hidden line goes`() {
        val columns = "<div style=\"font-size:0\"><div style=\"display:inline-block;font-size:16px\">Column</div></div>"
        assertEquals(columns, EmailCleanup.removeHidden(columns))
        assertEquals("x", EmailCleanup.removeHidden("<div style=\"font-size:0\"><span>Hidden</span></div>x"))
        assertEquals("<p>ab<img src='https://t.example/p'></p>", EmailCleanup.removeHidden("<p>a<img src='https://t.example/o' style='display: none'>b<img src='https://t.example/p'></p>"))
        assertEquals("x", EmailCleanup.removeHidden("<div style=\"font-size:0\"><span style=\"font-size:0px\">Hidden</span></div>x"))
        assertEquals("x", EmailCleanup.removeHidden("<div style=\"font-size:0;max-height:0\"><span style=\"font-size:14px\">Hidden</span></div>x"))
    }

    private fun author(text: String) =
        FeedParser.parse("<rss version=\"2.0\"><channel><title>F</title><item><title>T</title><guid>1</guid><author>$text</author></item></channel></rss>".toByteArray(), base).items.single().author

    @Test(timeout = 10_000)
    fun `thousands of brackets in an author or zeros in a letter size keep nothing busy`() {
        val brackets = "(".repeat(20_000) + ")"
        for (text in listOf("a@$brackets", "a@".repeat(20_000) + brackets, "a@b".repeat(20_000))) assertEquals(text, author(text))
        assertEquals("a@b.c (Ann) (Bob)", author("a@b.c (Ann) (Bob)"))
        assertEquals("Ann (editor)", author("a@b.c (Ann (editor))"))
        EmailCleanup.removeHidden("<div style=\"font-size:0\"><i style=\"font-size:${"0".repeat(45_000)}\"></i>x</div>")
    }

    @Test
    fun `a lone bracket in code is text`() {
        assertEquals(listOf("`if (a < b) return 1 > 0;"), shape("<pre>if (a < b) return 1 > 0;</pre>"))
        assertEquals("1 < 2 and 3 > 2", Html.toPlainText("<b>1 < 2</b> and 3 > 2"))
        assertEquals(listOf("a"), shape("<p>a</p><title>x < y</title><style>a<b{}</style>"))
    }

    @Test
    fun `a picture as wide as the text stays, an icon with text in its class goes`() {
        assertEquals(listOf("[a.png]"), shape("<img src=\"https://a.example/a.png\" width=\"100%\" height=\"40\">"))
        assertEquals(listOf(true), shape("<p>a <img class=\"img-text\" width=\"20\" alt=\"Share on X\" src=\"https://a.example/x.png\"></p>").map { "Share" !in it })
        assertEquals(true, shape("<p>a <img class=\"wp-katex\" width=\"20\" alt=\"x^2\" src=\"https://a.example/x.png\"></p>").single().contains("x^2"))
    }

    @Test
    fun `text in a form shows, a formula shows once`() {
        assertEquals(listOf("Read this"), shape("<form><p>Read this</p><button>Send</button></form>"))
        assertEquals("Read this", Html.toPlainText("<form><p>Read this</p><button>Send</button></form>"))
        assertEquals(listOf("#How much water?", "Two cans."), shape("<h3><button aria-expanded=\"false\">How much water?</button></h3><p>Two cans.</p>"))
        assertEquals(listOf("How much water?", "Two cans."), shape("<div><button>How much water?</button></div><p>Two cans.</p>"))
        assertEquals("a x b", Html.toPlainText("a <math><semantics><mi>x</mi><annotation encoding=\"application/x-tex\">x_1</annotation></semantics></math> b").replace(Regex("\\s+"), " "))
    }

    @Test
    fun `a row with a style or link opened before its first cell is read`() {
        val rows = { start: String -> "<table><tr>$start<td>Ann</td><td>12</td></tr><tr><td>Bob</td><td>7</td></tr></table>" }
        for (start in listOf("<a href=\"https://a.example/\">", "<b>", "<strong><i>", "</b>")) {
            val text = shape(rows(start)).joinToString(" ") { Html.toPlainText(it) }
            assertEquals(start, true, listOf("Ann", "12", "Bob", "7").all { it in text })
        }
    }

    @Test
    fun `a formula of WordPress, which doesn't say its size, stays in its sentence`() {
        val tex = "<img src=\"https://s0.example/latex.php?latex=n\" alt=\"{n}\" class=\"latex\" />"
        assertEquals(listOf("Let {n} be a prime"), shape("<p>Let $tex be a prime</p>"))
        assertEquals("https://a.example/one.jpg", ArticleBlocks.firstImage("<p>$tex</p><img src=\"https://a.example/one.jpg\">", "https://a.example/"))
        assertEquals(listOf("[eq.jpg]"), shape("<p><img src=\"https://a.example/eq.jpg\" alt=\"\\displaystyle x^2\" class=\"latex\"></p>"))
        assertEquals(listOf("[n.jpg]"), shape("<img src=\"https://a.example/n.jpg\" class=\"math-lesson\" alt=\"x\">"))
        assertEquals(listOf("Let n be"), shape("<p>Let <img src=\"https://a.example/n.png\" width=\"10\" height=\"10\" class=\"quicklatex-auto-format\" alt=\"n\"> be</p>"))
        assertEquals(listOf("[big.png]"), shape("<img src=\"https://a.example/big.png\" width=\"600\" class=\"latex\" alt=\"x\">"))
    }

    @Test
    fun `attributes without a space between them don't become part of the tag`() {
        assertEquals("<a href=\"https://a.example/\">x</a>", Html.clean("<a class=\"btn\"href=\"https://a.example/\">x</a>"))
        assertEquals("<p>x</p>", Html.clean("<p class=\"a\"style=\"color:red\">x</p>"))
        assertEquals("<p>She said “no”.</p>", Html.clean("<p>She said <q>no</q>.</p>"))
        assertEquals(listOf("One", "Two"), shape("<p style=\"a\"class=\"b\">One</p><p style=\"a\"class=\"b\">Two</p>"))
    }

    @Test
    fun `a picture and its copy for browsers without scripts come once, whichever is first`() {
        val lazy = "<img src=\"data:image/svg+xml;base64,PHN2Zz4=\" data-src=\"https://a.example/up/one-300x200.jpg\">"
        val spare = "<noscript><img src=\"https://a.example/up/one-1024x683.jpg\"></noscript>"
        val other = "<img src=\"https://a.example/up/two.jpg\">"
        assertEquals(listOf("[one-1024x683.jpg]"), shape("<p>$lazy$spare</p>"))
        assertEquals(listOf("[one-1024x683.jpg]"), shape("<p>$spare $lazy</p>"))
        assertEquals(listOf("[two.jpg]", "[one-1024x683.jpg]"), shape("<p>$other$spare$lazy</p>"))
        assertEquals(listOf("[one-1024x683.jpg]", "[two.jpg]"), shape("<p>$spare$other</p>"))
        // Text between them: not one beside the other.
        assertEquals(3, shape("<p>$spare</p><p>a</p>$lazy").size)
    }
}
