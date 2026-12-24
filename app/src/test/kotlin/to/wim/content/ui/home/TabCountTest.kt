package to.wim.content.ui.home

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TabCountTest {
    @Test
    fun theBadgeHasTheNumber() {
        assertEquals("12", TabCount.badge(12))
        assertEquals("999", TabCount.badge(999))
    }

    @Test
    fun nothingLeftShowsNoBadge() {
        assertNull(TabCount.badge(0))
    }

    @Test
    fun aBigNumberStaysShort() {
        assertEquals("999+", TabCount.badge(1000))
    }
}
