package to.wim.content.ui

import androidx.compose.runtime.saveable.Saver

/** Android refuses a saved screen state near 1 MB (the app would stop when it goes to the background); keys can be long addresses. */
internal const val SAVED_READ_KEYS = 300

/** The newest [SAVED_READ_KEYS] of the articles read this visit: what the screen's saved state remembers. */
internal fun readKeysToSave(keys: Set<String>): ArrayList<String> = ArrayList(keys.toList().takeLast(SAVED_READ_KEYS))

internal val ReadThisVisitSaver = Saver<Set<String>, ArrayList<String>>(save = { readKeysToSave(it) }, restore = { it.toSet() })
