package to.wim.content.ui.home

import to.wim.content.data.Article

/**
 * The top of Feeds' list: in Unread a line with how many are unread, as To read says how many it
 * holds. Plain Kotlin, tested on the JVM.
 */
object ListTop {
    /**
     * How many of the [articles] shown are unread, for the line above Unread; null in All, which has
     * no such line. Articles read this visit stay in the list but don't count.
     */
    fun unreadCount(
        unreadOnly: Boolean,
        articles: List<Article>,
    ): Int? = if (unreadOnly) articles.count { !it.read } else null

    /**
     * For each row of the list, how many articles come before it: the count line (when [countLine]),
     * then for each day its header and its articles ([perDay], how many each day has).
     */
    fun articlesBefore(
        countLine: Boolean,
        perDay: List<Int>,
    ): List<Int> =
        buildList {
            if (countLine) add(0)
            var count = 0
            perDay.forEach { articles ->
                add(count)
                repeat(articles) { add(count++) }
            }
        }
}
