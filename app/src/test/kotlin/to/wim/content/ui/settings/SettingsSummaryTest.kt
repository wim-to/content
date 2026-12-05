package to.wim.content.ui.settings

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import to.wim.content.instapaper.InstapaperSession
import to.wim.content.instapaper.InstapaperState
import to.wim.content.services.ServiceStatus

class SettingsSummaryTest {
    private fun state(instapaper: InstapaperState) = InstapaperSettingsState(instapaper, ServiceStatus.Idle)

    @Test
    fun `saved shows connected only when signed in to Instapaper`() {
        val session = InstapaperSession(token = "t", userId = 1L, username = "wim")
        assertTrue(SettingsSummary.instapaperConnected(state(InstapaperState.SignedIn(session))))
        assertFalse(SettingsSummary.instapaperConnected(state(InstapaperState.SignedOut)))
        assertFalse(SettingsSummary.instapaperConnected(state(InstapaperState.Loading)))
        assertFalse(SettingsSummary.instapaperConnected(null))
    }
}
