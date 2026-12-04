package to.wim.content.data

/** "Mark as read on scroll": which articles count as read once the list has scrolled. */
object ScrollRead {
    /**
     * The unread articles above the first one still on screen, given as an index into
     * [articles], that were on screen before ([seen], #157). Articles only count once they have
     * scrolled off the top, so the one at the top of the screen is not marked yet, and new ones
     * that arrive above it (a refresh, another device) are never marked unseen.
     */
    fun scrolledPast(
        articles: List<Article>,
        firstVisibleArticle: Int,
        seen: Set<String>,
    ): Set<String> =
        articles
            .take(firstVisibleArticle.coerceAtLeast(0))
            .filter { !it.read && it.key in seen }
            .mapTo(LinkedHashSet()) { it.key }

    /**
     * Whether articles arrived above the ones on screen (#394): a refresh on coming back to the
     * app, or another device. The list keeps its place, so they would be out of sight above it,
     * and Mark all as read would mark them without them ever being seen; the list goes back to
     * the top instead. [before] and [after] are the list's article keys, [visible] the keys on
     * screen from the top (day headers and the like are skipped). Nothing before a first list.
     */
    fun arrivedAbove(
        before: List<String>,
        after: List<String>,
        visible: List<String>,
    ): Boolean {
        if (before.isEmpty()) return false
        val known = before.toHashSet()
        val anchor = visible.firstOrNull { it in known } ?: return false
        val at = after.indexOf(anchor)
        return at > 0 && after.subList(0, at).any { it !in known }
    }
}

/**
 * The articles scrolled past while the list moves, stored read together once it stops. Every
 * article stored read changes the library, and working the lists and counts out again several
 * times a second while scrolling made the feed list stutter.
 */
class ScrollReadBatch {
    private val pending = LinkedHashSet<String>()

    /** Articles that went past the top; one already waiting counts once. */
    fun add(keys: Set<String>) {
        pending += keys
    }

    /** Everything waiting, in the order it went past, and nothing after that. */
    fun take(): Set<String> {
        if (pending.isEmpty()) return emptySet()
        val keys = LinkedHashSet(pending)
        pending.clear()
        return keys
    }
}

/**
 * What the feed list last showed and what was on screen, kept while the list is off screen (an
 * article open, Saved, the Inbox), so new articles that arrived meanwhile above the ones you were
 * at still send it back to the top (#394). One list at a time: another feed or tag starts afresh.
 */
class ShownList {
    private var list: Any? = null
    private var keys: List<String>? = null
    private var visible: List<String> = emptyList()

    /**
     * [list] now shows [keys], with [onScreen] on screen (empty while it isn't laid out yet, as
     * when it comes back): whether new articles arrived above what was on screen.
     */
    fun arrived(
        list: Any,
        keys: List<String>,
        onScreen: List<String>,
    ): Boolean {
        if (list != this.list) {
            this.list = list
            this.keys = keys
            visible = onScreen
            return false
        }
        val before = this.keys
        this.keys = keys
        return before != null && ScrollRead.arrivedAbove(before, keys, onScreen.ifEmpty { visible })
    }

    /** [list] leaves the screen with [onScreen] on it. */
    fun left(
        list: Any,
        onScreen: List<String>,
    ) {
        if (list == this.list) visible = onScreen
    }
}
