package to.wim.content.data

import org.junit.Assert.assertEquals
import org.junit.Test

class FailedFeedsTest {
    @Test
    fun `without a connection it is one problem, not one per feed`() {
        val offline = mapOf("a" to FeedProblem.Offline, "b" to FeedProblem.Offline)
        assertEquals(true, FailedFeeds.offline(offline, 2))
        assertEquals(false, FailedFeeds.offline(offline, 3))
        assertEquals(false, FailedFeeds.offline(offline + ("b" to FeedProblem.NotFound), 2))
        assertEquals(false, FailedFeeds.offline(emptyMap(), 0))
    }

    @Test
    fun `names at most three feeds`() {
        assertEquals("A, B, C", FailedFeeds.names(listOf("A", "B", "C")))
        assertEquals("A, B, C, …", FailedFeeds.names(listOf("A", "B", "C", "D", "E")))
    }
}
