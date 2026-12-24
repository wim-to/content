package to.wim.content.ui.home

/**
 * The number on Unread and To read in the view switch. The web app's `lib/tabCount.ts` is the same.
 * Plain Kotlin, tested on the JVM.
 */
object TabCount {
    private const val MOST = 999

    /** The text of the badge: none for 0, "999+" above 999 (Material: four characters at most). */
    fun badge(count: Int): String? =
        when {
            count <= 0 -> null
            count > MOST -> "$MOST+"
            else -> "$count"
        }
}
