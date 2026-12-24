package to.wim.content.ui.home

/**
 * The number on Unread and To read in the view switch. The web app's `lib/tabCount.ts` is the same.
 * Plain Kotlin, tested on the JVM.
 */
object TabCount {
    private const val MOST = 999

    /** The name of the view, with how many are in it after it: none for 0, "999+" above 999. */
    fun label(
        name: String,
        count: Int,
    ): String =
        when {
            count <= 0 -> name
            count > MOST -> "$name $MOST+"
            else -> "$name $count"
        }
}
