package to.wim.content.ui.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import to.wim.content.data.Article

class ListTopTest {
    private fun article(
        id: String,
        read: Boolean,
    ) = Article("https://a.example.com/feed", id, "Title", null, null, "", null, 0, read)

    @Test
    fun countsWhatIsStillUnreadInUnread() {
        val shown = listOf(article("1", read = false), article("2", read = true), article("3", read = false))
        assertEquals(2, ListTop.unreadCount(unreadOnly = true, shown))
        // Everything read this visit: the line stays while the list does.
        assertEquals(0, ListTop.unreadCount(unreadOnly = true, listOf(article("1", read = true))))
    }

    @Test
    fun allHasNoCount() {
        assertNull(ListTop.unreadCount(unreadOnly = false, listOf(article("1", read = false))))
    }

    @Test
    fun rowsKnowHowManyArticlesComeBeforeThem() {
        // A header and two articles, a header and one article.
        assertEquals(listOf(0, 0, 1, 2, 2), ListTop.articlesBefore(countLine = false, perDay = listOf(2, 1)))
        // The count line on top moves every row down one, with no article before it.
        assertEquals(listOf(0, 0, 0, 1, 2, 2), ListTop.articlesBefore(countLine = true, perDay = listOf(2, 1)))
    }
}
