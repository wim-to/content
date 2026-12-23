package to.wim.content.ui

import androidx.compose.runtime.saveable.Saver

/** Android refuses a saved screen state near 1 MB (the app would stop when it goes to the background); keys can be long addresses. */
internal const val SAVED_READ_CHARACTERS = 150_000

/** The newest of the articles read this visit, [SAVED_READ_CHARACTERS] together: what the screen's saved state remembers. */
internal fun readKeysToSave(keys: Set<String>): ArrayList<String> {
    var room = SAVED_READ_CHARACTERS
    return ArrayList(keys.toList().takeLastWhile { key -> (room - key.length).also { room = it } >= 0 })
}

internal val ReadThisVisitSaver = Saver<Set<String>, ArrayList<String>>(save = { readKeysToSave(it) }, restore = { it.toSet() })
