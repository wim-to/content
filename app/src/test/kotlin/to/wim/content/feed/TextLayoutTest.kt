package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TextLayoutTest {
    private fun text(vararg html: String) = html.map { ArticleBlock.Text(it) }

    @Test
    fun `every paragraph is its own block`() {
        assertEquals(text("One <b>bold</b>", "Two <a href=\"https://a.example/\">link</a>"), TextLayout.blocks("<p>One <b>bold</b></p>\n<p>Two <a href=\"https://a.example/\">link</a></p>"))
    }

    @Test
    fun `divs and two line breaks separate paragraphs, one line break stays`() {
        assertEquals(
            text("First", "Second<br>same paragraph", "Third", "Fourth"),
            TextLayout.blocks("<div>First</div><div>Second<br>same paragraph<br><br>Third</div>Fourth"),
        )
        assertEquals(text("A", "B"), TextLayout.blocks("A<br/>\n<br />B<br>"))
    }

    @Test
    fun `links and text styles around paragraphs hold in each of them`() {
        val a = "<a href=\"https://a.example/\">"
        assertEquals(text("${a}Read more</a>", "After"), TextLayout.blocks("$a<div>Read more</div></a><p>After</p>"))
        assertEquals(text("<i>One</i>", "<i>Two <b>bold</b></i>", "Three"), TextLayout.blocks("<i><p>One</p>\n<p>Two <b>bold</b></p></i>Three"))
        assertEquals(text("<b>Question</b>", "<b>More</b> answer"), TextLayout.blocks("<b class=\"x\">Question<br><br>More</b> answer").map { ArticleBlock.Text((it as ArticleBlock.Text).html.replace(" class=\"x\"", "")) })
        assertEquals(
            listOf(ArticleBlock.Heading(3, "${a}Title</a>"), ArticleBlock.Text("${a}Summary</a>")),
            TextLayout.blocks("$a<h3>Title</h3><p>Summary</p></a>"),
        )
        // A picture in the link, then its caption.
        val picture = ArticleBlock.Code("a picture")
        assertEquals(listOf(picture, ArticleBlock.Text("${a}Caption</a>")), TextLayout.blocks("$a${TextLayout.placeOf(0)}<br>Caption</a>", listOf(picture)))
        // Opened right before a paragraph, or closed right after one: nothing empty is left.
        assertEquals(text("See", "${a}this</a>", "and that"), TextLayout.blocks("See $a<div>this</div></a> and that"))
        // A link that was never closed ends where the next one starts, a cell's style with the cell.
        assertEquals(text("${a}x</a>${a}y</a>"), TextLayout.blocks("${a}x${a}y</a>"))
        assertEquals(text("<b>One</b>", "Two"), TextLayout.blocks("<table><tr><td><p><b>One</p></td></tr><tr><td><p>Two</p></td></tr></table>"))
        // One that was left open before a table isn't in its cells, but goes on after it.
        assertEquals(text("<b>Title</b>", "Cell", "<b>after</b>"), TextLayout.blocks("<p><b>Title</p><table><tr><td><p>Cell</p></td></tr></table><p>after"))
        assertEquals(text("<b>Title</b>", "a · c"), TextLayout.blocks("<p><b>Title<p></p><table><tr><td>a</b></td><td>c</td></tr></table>"))
        assertEquals(text("<b>a · c</b>"), TextLayout.blocks("<b><table><tr><td>a</b></td><td>c</td></tr></table>"))
        assertEquals(text("<b>Name</b> · 5"), TextLayout.blocks("<table><tr><td><b>Name</td><td>5</td></tr></table>"))
        assertEquals(text("<del>a</del>", "<del>b</del>", "c"), TextLayout.blocks("<del><p>a</p><p>b</p></del><p>c</p>"))
        assertEquals(text("<del>a</del>", "b"), TextLayout.blocks("<p><del>a</p><p>b</p>"))
        assertEquals(text("<b>Name · 5</b>"), TextLayout.blocks("<b><table><tr><td>Name</td><td>5</td></tr></table></b>"))
        // Code has no styles, but one around it goes on after it.
        assertEquals(listOf(ArticleBlock.Code("code"), ArticleBlock.Text("<b>after</b>")), TextLayout.blocks("<b><pre><i>code</i></pre>after</b>"))
    }

    @Test
    fun `links that are never closed around thousands of paragraphs take no time`() {
        val start = System.nanoTime()
        TextLayout.blocks("<a href=\"https://a.example/${"x".repeat(5_000)}\">" + "<p>x".repeat(50_000))
        TextLayout.blocks("<b><i><u><a href=\"https://a.example/\"><p>x".repeat(10_000))
        TextLayout.blocks("<div>".repeat(50_000) + "</p>".repeat(50_000))
        assertTrue((System.nanoTime() - start) / 1_000_000 < 5_000)
    }

    @Test
    fun `headings keep their level`() {
        assertEquals(
            listOf(ArticleBlock.Heading(2, "Part <i>two</i>"), ArticleBlock.Text("Body")),
            TextLayout.blocks("<h2>Part <i>two</i></h2><p>Body</p>"),
        )
    }

    @Test
    fun `lists keep bullets, numbers and nesting`() {
        val blocks = TextLayout.blocks("<p>Intro</p><ul><li>Apples</li><li>Pears<ol><li>Conference</li><li><p>Doyenné</p><p>More</p></li></ol></li></ul><p>After</p>")
        assertEquals(
            listOf(
                ArticleBlock.Text("Intro"),
                ArticleBlock.ListBlock(
                    listOf(
                        ArticleBlock.ListItem("Apples", "•", 1),
                        ArticleBlock.ListItem("Pears", "•", 1),
                        ArticleBlock.ListItem("Conference", "1.", 2),
                        ArticleBlock.ListItem("Doyenné", "2.", 2),
                        ArticleBlock.ListItem("More", "", 2),
                    ),
                ),
                ArticleBlock.Text("After"),
            ),
            blocks,
        )
    }

    @Test
    fun `quotes keep their paragraphs together`() {
        assertEquals(
            listOf(ArticleBlock.Text("He said:"), ArticleBlock.Quote(listOf("One", "Two")), ArticleBlock.Text("Then")),
            TextLayout.blocks("<p>He said:</p><blockquote><p>One</p><p>Two</p></blockquote><p>Then</p>"),
        )
    }

    @Test
    fun `code keeps its line breaks and characters`() {
        assertEquals(
            listOf(ArticleBlock.Code("val a = 1 < 2\n  println(a)")),
            TextLayout.blocks("<pre><code>val a = 1 &lt; 2\n  println(a)\n</code></pre>"),
        )
    }

    @Test
    fun `empty markup gives nothing`() {
        assertEquals(emptyList<ArticleBlock>(), TextLayout.blocks("<p> </p><div><br></div>"))
    }

    @Test
    fun `lines of code in blocks of their own stay lines`() {
        assertEquals(listOf(ArticleBlock.Code("a = 1\nb = 2")), TextLayout.blocks("<pre><div>a = 1</div><div>b = 2</div></pre>"))
        for (html in listOf(
            "<div><span>a = 1\n</span></div><div><span>b = 2\n</span></div>",
            "<table><tbody>\n<tr><td>a = 1</td></tr>\n<tr><td>b = 2</td></tr></tbody></table>",
            "<ol><li>a = 1</li>\n<li>b = 2</li>\n</ol>",
        )) {
            assertEquals(html, "a = 1\nb = 2", (TextLayout.blocks("<pre>$html</pre>").single() as ArticleBlock.Code).text.trim())
        }
    }

    @Test
    fun `an empty cell of a table with headings keeps its place`() {
        val table = "<table><tr><th>Phone</th><th>Price</th><th>Size</th></tr><tr><td>One</td><td></td><td>6 inch</td></tr></table>"
        val shown = TextLayout.blocks(table).toString()
        assertTrue(shown, Regex("One[^–]*–[^–]*6 inch").containsMatchIn(shown))
        assertFalse(TextLayout.blocks(table.replace("th>", "td>")).toString().contains("–"))
    }

    @Test
    fun `code in a line gets the tag that Android shows in its own letters`() {
        assertEquals("Run <tt>ls <b>-l</b></tt> or <tt>a</tt>, not <codec>", TextLayout.withCodeStyle("Run <code class=\"x\">ls <b>-l</b></code> or <CODE>a</CODE>, not <codec>"))
        assertEquals("No code", TextLayout.withCodeStyle("No code"))
    }
}
