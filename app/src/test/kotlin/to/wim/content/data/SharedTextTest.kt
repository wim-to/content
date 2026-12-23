package to.wim.content.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedTextTest {
    private val account = mutableMapOf<String, String>()
    private var extracted = 0
    private var offline = false

    private fun open(
        key: String,
        saved: Boolean = true,
        page: String? = "<p>This device's text</p>",
    ): String? =
        runBlocking {
            SharedText.resolve(
                saved,
                stored = {
                    if (offline) error("offline")
                    account[key]
                },
                extract = {
                    extracted++
                    page
                },
                store = { html ->
                    if (offline) error("offline")
                    account.getOrPut(key) { html }
                },
            )
        }

    @Test
    fun `a saved article that can't be loaded shows the text kept on this device`() =
        runBlocking {
            suspend fun offline(
                saved: Boolean,
                kept: String?,
            ) = SharedText.resolve(saved, stored = { error("offline") }, extract = { null }, store = { error("offline") }, kept = { kept })
            assertEquals("<p>Kept</p>", offline(true, "<p>Kept</p>"))
            assertNull(offline(true, null))
            assertNull(offline(false, "<p>Kept</p>"))
        }

    @Test
    fun `the first device's text is stored, and every device shows that one`() {
        assertEquals("<p>Phone</p>", open("a", page = "<p>Phone</p>"))
        assertEquals("<p>Phone</p>", account["a"])
        // The web opens it: no extraction, the stored text.
        extracted = 0
        assertEquals("<p>Phone</p>", open("a", page = "<p>Web</p>"))
        assertEquals(0, extracted)
    }

    @Test
    fun `two devices at once, the one stored first wins for both`() {
        // The other device stored its text between this one's look and its own store.
        val result =
            runBlocking {
                SharedText.resolve(true, stored = { null }, extract = { "<p>Mine</p>" }, store = { account.getOrPut("b") { "<p>Theirs</p>" } })
            }
        assertEquals("<p>Theirs</p>", result)
    }

    @Test
    fun `offline or signed out, the device's own text shows`() {
        offline = true
        assertEquals("<p>This device's text</p>", open("c"))
        assertNull(account["c"])
    }

    @Test
    fun `an article that isn't saved isn't stored, and a page without an article gives nothing`() {
        assertEquals("<p>This device's text</p>", open("d", saved = false))
        assertNull(account["d"])
        assertNull(open("e", page = null))
        assertNull(account["e"])
    }

    private val whole = "<p>" + "The whole article, loaded with the sign-in. ".repeat(20) + "</p>"

    private fun upgrade(
        key: String,
        own: String,
    ): Boolean =
        runBlocking {
            SharedText.upgrade(
                own,
                stored = {
                    if (offline) error("offline")
                    account[key]
                },
                replace = { html ->
                    account[key] = html
                    true
                },
            )
        }

    @Test
    fun `the whole article loaded with a sign-in replaces a preview, never the other way round`() {
        account["a"] = "<p>The first lines, then a paywall.</p>"
        assertTrue(upgrade("a", whole))
        assertEquals(whole, account["a"])
        // A preview again (the sign-in ran out) or the same article extracted again: nothing changes.
        assertFalse(upgrade("a", "<p>The first lines, then a paywall.</p>"))
        assertFalse(upgrade("a", whole.replace("article", "story")))
        assertEquals(whole, account["a"])
        // Nothing stored yet: stored now.
        assertTrue(upgrade("b", "<p>Short</p>"))
        // Offline: nothing is replaced.
        offline = true
        account["c"] = "<p>Preview</p>"
        assertFalse(upgrade("c", whole))
        assertEquals("<p>Preview</p>", account["c"])
    }

    @Test
    fun `fuller means clearly more text, not more markup`() {
        assertTrue(SharedText.isFuller("<p>x</p>", null))
        assertTrue(SharedText.isFuller(whole, "<p>Preview</p>"))
        assertFalse(SharedText.isFuller("<div class=\"${"x".repeat(5000)}\">Short</div>", "<p>Preview text</p>"))
        assertFalse(SharedText.isFuller("<p>${"word ".repeat(110)}</p>", "<p>${"word ".repeat(100)}</p>"))
    }
}
