package to.wim.content.data

/**
 * The reader's place in one open article (0 to 1), from opening it until leaving it. Scroll positions
 * only count once the place has been [found] on the page as it now is; until then the last known one does.
 *
 * @param start the stored progress the article opens with.
 * @param cameBack the screen was opened before and still knows where it was scrolled to.
 */
class ReadingPlace(
    private val start: Float,
    private val cameBack: Boolean = false,
) {
    private var last: Float? = null
    private var opened = false
    private var resized = false

    var found = false
        private set

    /** The progress to store now; null while the place isn't known yet, so the stored one stays. */
    fun progress(
        scroll: Int,
        max: Int,
    ): Float? {
        if (found) ReadingPosition.of(scroll, max)?.let { last = it }
        return last
    }

    /** The page gets another height: [progress] was asked just before. [byResize]: the same text at another width. */
    fun pageChanges(byResize: Boolean) {
        found = false
        if (byResize) resized = true
    }

    /** Where to scroll to on a settled page of height [max], or null to stay. */
    fun scrollTo(max: Int): Int? {
        val place = last
        return when {
            max <= 0 -> null
            // Turned or folded: exactly there, also at the very start or end.
            resized && place != null -> Math.round(max * place)
            // Another version of the text (the full article): the reader stays where they are.
            opened -> null
            // Back on a finished article: its end, not wherever the still short page cut the scrolling off.
            cameBack && start > ReadingPosition.FINISHED -> Math.round(max * start)
            else -> ReadingPosition.scrollFor(start, max)
        }
    }

    fun found() {
        found = true
        opened = true
        resized = false
    }
}
