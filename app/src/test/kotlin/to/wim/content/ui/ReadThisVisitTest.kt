package to.wim.content.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class ReadThisVisitTest {
    @Test
    fun `a long visit saves only the newest keys, so the saved state stays small`() {
        val keys = (1..5000).map { "https://feed.example/a-long-address/$it" }.toSet()
        val saved = readKeysToSave(keys)
        assertEquals(SAVED_READ_KEYS, saved.size)
        assertEquals("https://feed.example/a-long-address/5000", saved.last())
        assertEquals(listOf("a", "b"), readKeysToSave(setOf("a", "b")))
    }
}
