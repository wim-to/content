package to.wim.content.ui.home

import org.junit.Assert.assertEquals
import org.junit.Test

class TabCountTest {
    @Test
    fun theNumberFollowsTheName() {
        assertEquals("Unread 12", TabCount.label("Unread", 12))
        assertEquals("Unread 999", TabCount.label("Unread", 999))
    }

    @Test
    fun nothingLeftShowsNoNumber() {
        assertEquals("To read", TabCount.label("To read", 0))
    }

    @Test
    fun aBigNumberStaysShort() {
        assertEquals("Unread 999+", TabCount.label("Unread", 1000))
    }
}
