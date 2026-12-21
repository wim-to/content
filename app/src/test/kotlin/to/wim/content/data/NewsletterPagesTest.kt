package to.wim.content.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import to.wim.content.feed.FeedParser
import to.wim.content.feed.ParsedFeed
import to.wim.content.feed.ParsedItem

class NewsletterPagesTest {
    private val feedUrl = "https://w.example/newsletters/k7q2m9abcdef/" + "0".repeat(32)
    private val asked = mutableListOf<String>()
    private val first = page("a", "b", next = "$feedUrl?before=2")
    private val pages =
        mapOf(
            "$feedUrl?before=2" to page("c", "d", next = "$feedUrl?before=3"),
            "$feedUrl?before=3" to page("e", next = null),
        )

    private fun page(
        vararg ids: String,
        next: String?,
    ) = ParsedFeed("Newsletters", null, ids.map { ParsedItem(it, it, null, null, "", null) }, next)

    private fun read(
        url: String = feedUrl,
        from: ParsedFeed = first,
        known: Set<String> = emptySet(),
    ) = runBlocking {
        NewsletterPages
            .readOn(url, from, known) {
                asked += it
                pages.getValue(it)
            }.items
            .map { it.id }
    }

    @Test
    fun `reads every page the first time`() {
        assertEquals(listOf("a", "b", "c", "d", "e"), read())
        assertEquals(2, asked.size)
    }

    @Test
    fun `stops at what was read before`() {
        assertEquals(listOf("a", "b"), read(known = setOf("b", "c")))
        assertEquals(emptyList<String>(), asked)
        assertEquals(listOf("a", "b", "c", "d"), read(known = setOf("d", "e")))
    }

    @Test
    fun `fails as a whole when a page doesn't come, so the rest isn't skipped for good`() {
        assertThrows(IllegalStateException::class.java) {
            runBlocking { NewsletterPages.readOn(feedUrl, first, emptySet()) { error("offline") } }
        }
    }

    @Test
    fun `follows no other feed's pages, and no page elsewhere`() {
        assertEquals(listOf("a", "b"), read(url = "https://blog.example/feed"))
        assertEquals(listOf("a"), read(from = page("a", next = "https://evil.example/?before=2")))
        assertEquals(emptyList<String>(), asked)
    }

    @Test
    fun `finds the next page in the feed`() {
        fun next(link: String) =
            FeedParser.parse("""<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>$link</feed>""".toByteArray(), feedUrl).nextUrl
        assertEquals("$feedUrl?before=2", next("""<link rel="next" href="$feedUrl?before=2"/>"""))
        assertNull(next(""))
    }
}
