package to.wim.content.ui.settings

import to.wim.content.instapaper.InstapaperState

/** What the main Settings page says under a page's row: its state, or nothing when it has none. */
object SettingsSummary {
    /** Saved says "Connected to Instapaper" only when Instapaper is signed in; otherwise it has no subtext. */
    fun instapaperConnected(state: InstapaperSettingsState?): Boolean = state?.instapaper is InstapaperState.SignedIn
}
