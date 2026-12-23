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
}
