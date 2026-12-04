package to.wim.content.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import to.wim.content.ui.settings.SettingsPage

/** Settings' pages on the back stack: each is saved and comes back after rotation or a restart. */
class SettingsPageScreenTest {
    @Test
    fun `every page comes back as itself`() {
        SettingsPage.entries.forEach { page ->
            val screen = Screen.SettingsPage(page)
            assertEquals(screen, Screen.decode(Screen.encode(screen)))
        }
    }

    @Test
    fun `every page is saved under its own name`() {
        val saved = SettingsPage.entries.map { Screen.encode(Screen.SettingsPage(it)) }
        assertEquals(saved.size, saved.toSet().size)
        assertEquals("settings:Appearance", Screen.encode(Screen.SettingsPage(SettingsPage.Appearance)))
    }

    @Test
    fun `a page this version does not know opens Settings`() {
        assertEquals(Screen.Settings, Screen.decode("settings:Gone"))
        assertEquals(Screen.Settings, Screen.decode("settings"))
    }
}
