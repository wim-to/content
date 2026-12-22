package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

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
}
