package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HtmlTest {
    @Test
    fun `clean removes scripts, embeds, images and inline styling`() {
        val cleaned =
            Html.clean(
                """
                <p style="color:#000" class="x">Hello <font color="red">world</font></p>
                <script>alert(1)</script><iframe src="https://ads"></iframe>
                <img src="https://tracker/pixel.gif" width="1"><!-- note -->
                <a href="https://example.com">link</a>
                """.trimIndent(),
            )
        assertEquals("<p>Hello world</p>\n\n\n<a href=\"https://example.com\">link</a>", cleaned)
    }

    @Test
    fun `plain text decodes entities and collapses whitespace`() {
        assertEquals("Fish & chips — “tasty”", Html.toPlainText("<b>Fish</b> &amp;  chips\n&mdash; &#8220;tasty&#x201D;"))
        assertEquals("One Two", Html.toPlainText("<p>One</p><p>Two</p>"))
        assertEquals("Kept", Html.toPlainText("<style>p{}</style>Kept"))
    }

    @Test
    fun `unknown entities are left as they are`() {
        assertEquals("&bogus; &#0;", Html.decodeEntities("&bogus; &#0;"))
    }

    @Test
    fun `a smaller-than sign in the text stays`() {
        assertEquals("a < b and 1<2 > 0", Html.toPlainText("a < b <b>and</b> 1<2 > 0"))
        assertEquals("a < b and c > d", Html.snippet("a &lt; b <i>and</i> c &gt; d", maxLength = 50))
    }

    @Test
    fun `snippet cuts long text at a word`() {
        val snippet = Html.snippet("word ".repeat(100), maxLength = 22)
        assertTrue(snippet.endsWith("…"))
        assertTrue(snippet.length <= 23)
        assertFalse(snippet.contains("wor…"))
        assertEquals("Short", Html.snippet("<p>Short</p>"))
    }

    @Test
    fun `escape makes text safe in HTML and XML attributes`() {
        assertEquals("a &amp; &lt;b&gt; &quot;c&quot; &#39;d&#39;", Html.escape("a & <b> \"c\" 'd'"))
    }

    @Test
    fun `an email's styles and title are not its text`() {
        val style = "<style>" + ".a { color: red; }".repeat(1000)
        val mail = "<html><head><title>Weekly</title>$style</style></head><body>$style</style><p>Hello there</p></body></html>"
        assertEquals("Hello there", Html.snippet(mail))
        assertEquals("Hello there", Html.toPlainText(mail))
        assertEquals("<html><body><p>Hello there</p></body></html>", Html.clean(mail))
        // One that never ends shows nowhere.
        assertEquals("Hi", Html.snippet("<p>Hi</p>$style"))
    }

    @Test
    fun `a formula that KaTeX drew twice comes once`() {
        val formula = """<span class="katex"><span class="katex-mathml"><math><mi>x</mi></math></span><span class="katex-html" aria-hidden="true"><span class="base"><span>x</span></span></span></span>"""
        assertEquals("a x b x c", Html.toPlainText("a $formula b $formula c"))
        // The first copy was emptied by the feed, or another formula has only one: nothing goes.
        assertEquals("a x b", Html.toPlainText("""a <span class="katex-mathml"></span><span class="katex-html">x</span> b"""))
        assertEquals("a x b y", Html.toPlainText("""a <span class="katex-mathml">x</span> <i>b</i> <span class="katex-html">y</span>"""))
        // Nothing that isn't beside its other copy, or never ends, is dropped.
        assertEquals("a y", Html.toPlainText("""a <span class="katex-html">y</span>"""))
        assertEquals("x y z", Html.toPlainText("""<span class="katex-mathml">x</span> <span class="katex-html">y <span>z"""))
    }
    @Test
    fun `a snippet reads on after a loose less-than sign`() {
        assertEquals("I <3 feeds and more", Html.snippet("<p>I <3 feeds and more", maxLength = 50))
        assertEquals("a < b and more", Html.snippet("a < b and more", maxLength = 50))
        assertEquals("Text", Html.snippet("Text <a href=", maxLength = 50))
    }
}
