package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import to.wim.content.data.needsFullText

/** A feed can hold anything: what repeats an unclosed tag thousands of times may not freeze the app. */
class HostileHtmlTest {
    private fun quick(
        name: String,
        run: () -> Unit,
    ) {
        val start = System.nanoTime()
        run()
        val ms = (System.nanoTime() - start) / 1_000_000
        assertTrue("$name took $ms ms", ms < 3_000)
    }

    @Test
    fun `unclosed tags don't freeze the reader`() {
        val pieces =
            listOf(
                "<", "<a", "<!--", "<iframe>", "<video>", "<figure>", "<script>", "<img ", "<figure><figcaption>", "<svg><form>", "<br", "</p", "<a href=x>",
                "<blockquote class=\"mastodon-embed\">", "<blockquote class=\"", "<style>", "<head>", " ", "x", "<p>  ", "<div style=\"display:none\">", "&", "<br> ", "<img src=",
            )
        for (piece in pieces) {
            val html = "<p>Start</p>" + piece.repeat(200_000 / piece.length)
            quick("split $piece") { ArticleBlocks.split(html, "https://example.com/") }
            quick("plain text $piece") { Html.toPlainText(html) }
            quick("first image $piece") { ArticleBlocks.firstImage(html, "https://example.com/") }
            quick("email $piece") { EmailCleanup.clean(html) }
        }
        quick("one long word in a tag") { ArticleBlocks.split("<img " + "a".repeat(200_000) + ">", "https://example.com/") }
        quick("a figure of unclosed videos") { ArticleBlocks.split("<figure>" + "<video>".repeat(25_000) + "</figure>", "https://example.com/") }
    }

    @Test
    fun `a home page made to keep the phone busy is searched for its feed and icon in time`() {
        for (piece in listOf("<link", "<link ", "<link a", "<link a=\"", "a", "a ", "<")) {
            quick("page $piece") { FeedDiscovery.findFeedLinks("<link rel=icon " + piece.repeat(400_000 / piece.length) + ">", "https://example.com/") }
        }
    }

    @Test
    fun `long names of tags don't freeze an email`() {
        quick("tag names") { EmailCleanup.clean(("<a" + "b".repeat(20_000)).repeat(20)) }
        quick("one tag name") { EmailCleanup.clean("<" + "b".repeat(200_000)) }
    }

    @Test
    fun `long text before a view in browser link is read once`() {
        val html = "<p>" + "Can't see this email ".repeat(5_000) + " ".repeat(200_000) + "x <a href=\"https://a.example/v\">View in browser</a></p>"
        quick("lead-in") { EmailCleanup.clean(html) }
    }

    @Test
    fun `code in the text keeps its words`() {
        val html = "<p style=\"color:red\" class='x'>Set width=100 and class=\"big\" or size=3 there.</p>"
        assertEquals("<p>Set width=100 and class=\"big\" or size=3 there.</p>", Html.clean(html))
    }

    @Test
    fun `a sign that starts no tag stays readable`() {
        assertEquals(listOf(ArticleBlock.Text("a <b>b</b> &lt; c")), ArticleBlocks.split("a <b>b</b> < c", "https://example.com/"))
        assertEquals("1 < 2", Html.toPlainText("1 < 2"))
    }

    @Test
    fun `an unclosed element doesn't take the rest of the article with it`() {
        val blocks = ArticleBlocks.split("<p>One</p><figure><img src=\"/a.jpg\"><p>Two</p><video src=\"/v.mp4\"><p>Three</p>", "https://example.com/")
        assertEquals(
            listOf(ArticleBlock.Text("One"), ArticleBlock.Image("https://example.com/a.jpg", null), ArticleBlock.Text("Two"), ArticleBlock.Text("Three")),
            blocks,
        )
    }

    @Test
    fun `hidden elements inside each other or without an end don't freeze an email`() {
        val unclosed = "<div style=\"display:none\">x".repeat(20_000)
        quick("unclosed") { assertEquals(unclosed, EmailCleanup.removeHidden(unclosed)) }
        quick("nested") { EmailCleanup.removeHidden("<div style=\"opacity:0\">".repeat(20_000) + "x".repeat(600) + "</div>".repeat(20_000)) }
    }

    @Test
    fun `a tag cut off at the end shows nowhere`() {
        val blocks = TextLayout.blocks("<p>One</p><p>Two <td style=\"font-family:Ar")
        assertEquals(listOf("One", "Two"), blocks.map { Html.toPlainText((it as ArticleBlock.Text).html) })
        assertEquals("a < b", Html.toPlainText((TextLayout.blocks("<p>x</p>a < b").last() as ArticleBlock.Text).html))
    }

    @Test
    fun `tags without an end don't freeze the look for a link to the article`() {
        for (piece in listOf("<a ", "<a href", "<a href=x", "<a href=\"x", "<a>", "<p>", "<p ", "href=", "<a  href   ")) {
            for (end in listOf("", ">", "</p>")) {
                quick("link $piece$end") { needsFullText("word ".repeat(400) + piece.repeat(200_000 / piece.length) + end, "https://a.example/post") }
            }
        }
        quick("space in a tag") { needsFullText("word ".repeat(400) + "<a href" + " ".repeat(200_000) + ">", "https://a.example/post") }
    }

    @Test
    fun `lazy pictures with a spare copy don't freeze the reader`() {
        for (piece in listOf("<noscript><img src=/a.jpg></noscript>", "<noscript>", "<img src=/a.jpg><noscript>", "<noscript><img ")) {
            quick("noscript $piece") { ArticleBlocks.split(piece.repeat(200_000 / piece.length), "https://example.com/") }
        }
    }

    @Test
    fun `made-up formulas and lines of code don't freeze the reader`() {
        for (piece in listOf("<span class=\"katex-mathml\">", "<span class=\"katex-html\">", "<span class=\"katex-mathml\"></span><span class=\"katex-html\">", "<span class=\"katex-html\"></span>", "<span ")) {
            quick("formula $piece") { Html.toPlainText("<span class=\"katex-mathml katex-html\">" + piece.repeat(200_000 / piece.length)) }
        }
        quick("lines of code") { ArticleBlocks.split("<pre>" + "<b>".repeat(20_000) + "<div></div>".repeat(20_000) + "</pre>", "https://example.com/") }
    }
}
