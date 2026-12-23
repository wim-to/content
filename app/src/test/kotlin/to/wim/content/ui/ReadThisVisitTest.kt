package to.wim.content.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ReadThisVisitTest {
    @Test
    fun `a long visit saves only the newest keys, so the saved state stays small`() {
        val keys = (1..50_000).map { "https://feed.example/a-long-address/$it" }.toSet()
        val saved = readKeysToSave(keys)
        assertTrue(saved.sumOf { it.length } in SAVED_READ_CHARACTERS - 100..SAVED_READ_CHARACTERS)
        assertEquals("https://feed.example/a-long-address/50000", saved.last())
        // A morning's reading is remembered whole.
        assertEquals(2_000, readKeysToSave(keys.take(2_000).toSet()).size)
        assertEquals(listOf("a", "b"), readKeysToSave(setOf("a", "b")))
    }
}
