package to.wim.content.data

import org.junit.Assert.assertEquals
import org.junit.Test

class ReadingTimesTest {
    @Test
    fun `counts the longest text known, and again when the text changes`() {
        val link = "https://a.example/1"
        val long = "<p>" + "word ".repeat(2_000) + "</p>"
        val article = Article("https://a.example/feed", "1", "T", link, null, long, 1, 1)
        val item = Item(ItemKeys.of(link)!!, link, "T", createdAt = 0, readingList = ReadingListEntry(ReadingState.ToRead, 1))
        val library = Library(feeds = listOf(Feed(article.feedUrl, "A")), articles = listOf(article), items = listOf(item))
        val times = ReadingTimes()
        val minutes = ReadingLists.minutes(2_000)
        assertEquals(mapOf(item.key to minutes), times.minutes(library, emptyMap()))
        assertEquals(mapOf(item.key to minutes), times.minutes(library, mapOf(item.key to 10)))
        assertEquals(mapOf(item.key to ReadingLists.minutes(9_000)), times.minutes(library, mapOf(item.key to 9_000)))
        val longer = library.copy(articles = listOf(article.copy(html = long + long)))
        assertEquals(mapOf(item.key to ReadingLists.minutes(4_000)), times.minutes(longer, emptyMap()))
    }
}
