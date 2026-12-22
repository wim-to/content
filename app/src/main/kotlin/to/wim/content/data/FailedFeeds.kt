package to.wim.content.data

/** What the message after a refresh says about the feeds that failed. */
object FailedFeeds {
    /** Every feed failed for want of a connection: that is one problem, not one per feed. */
    fun offline(
        problems: Map<String, FeedProblem>,
        feeds: Int,
    ): Boolean = problems.isNotEmpty() && problems.size >= feeds && problems.values.all { it == FeedProblem.Offline }

    /** Their names, at most three: a message shows two or three lines. */
    fun names(titles: List<String>): String = titles.take(3).joinToString(", ") + if (titles.size > 3) ", …" else ""
}
