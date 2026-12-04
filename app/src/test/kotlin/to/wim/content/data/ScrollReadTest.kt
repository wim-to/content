package to.wim.content.data

import org.junit.Assert.assertEquals
import org.junit.Test

class ScrollReadTest {
    private fun article(
        id: String,
        read: Boolean = false,
    ) = Article("https://a.example.com/feed", id, "Title", null, null, "", null, 0, read)

    private val articles = listOf(article("1"), article("2", read = true), article("3"), article("4"))
    private val all = articles.map { it.key }.toSet()

    @Test
    fun `articles above the first visible one count as read, unread ones only`() {
        val keys = ScrollRead.scrolledPast(articles, firstVisibleArticle = 3, seen = all)
        assertEquals(listOf(Article.keyOf("https://a.example.com/feed", "1"), Article.keyOf("https://a.example.com/feed", "3")), keys.toList())
    }

    @Test
    fun `nothing at the top of the list or above it`() {
        assertEquals(emptySet<String>(), ScrollRead.scrolledPast(articles, firstVisibleArticle = 0, seen = all))
        // The Unread/All filter row is still visible.
        assertEquals(emptySet<String>(), ScrollRead.scrolledPast(articles, firstVisibleArticle = -1, seen = all))
    }

    @Test
    fun `past the end means every unread article`() {
        assertEquals(3, ScrollRead.scrolledPast(articles, firstVisibleArticle = 99, seen = all).size)
    }

    @Test
    fun `articles that were never on screen are not marked`() {
        // New articles arrived above the list (a refresh): the first visible one moved down, but 1 was never seen.
        val seen = setOf(articles[2].key, articles[3].key)
        assertEquals(setOf(articles[2].key), ScrollRead.scrolledPast(articles, firstVisibleArticle = 3, seen = seen))
    }

    @Test
    fun `new articles above the ones on screen bring the list back to the top`() {
        val before = listOf("a", "b", "c", "d")
        // Scrolled down to c: "new" came in above it, out of sight.
        assertEquals(true, ScrollRead.arrivedAbove(before, listOf("new", "a", "b", "c", "d"), visible = listOf("day:today", "c", "d")))
        // In between, under the same day.
        assertEquals(true, ScrollRead.arrivedAbove(before, listOf("a", "new", "b", "c", "d"), visible = listOf("c", "d")))
    }

    @Test
    fun `new articles below the screen, removed ones or a first list stay put`() {
        val before = listOf("a", "b", "c", "d")
        assertEquals(false, ScrollRead.arrivedAbove(before, listOf("a", "b", "c", "d", "new"), visible = listOf("b", "c")))
        assertEquals(false, ScrollRead.arrivedAbove(before, listOf("a", "c", "d"), visible = listOf("c", "d")))
        // At the top already: the first article on screen is the first one.
        assertEquals(false, ScrollRead.arrivedAbove(before, listOf("a", "new", "b"), visible = listOf("a", "new", "b")))
        assertEquals(false, ScrollRead.arrivedAbove(emptyList(), listOf("new", "a"), visible = listOf("a")))
        assertEquals(false, ScrollRead.arrivedAbove(before, listOf("new", "a"), visible = listOf("day:today")))
    }

    @Test
    fun `a batch gives the articles scrolled past once, in order, then nothing`() {
        val batch = ScrollReadBatch()
        assertEquals(emptySet<String>(), batch.take())
        batch.add(setOf("1", "2"))
        batch.add(setOf("2", "3"))
        assertEquals(listOf("1", "2", "3"), batch.take().toList())
        assertEquals(emptySet<String>(), batch.take())
        batch.add(setOf("4"))
        assertEquals(setOf("4"), batch.take())
    }
}
