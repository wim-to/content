package to.wim.content.data

/**
 * About how many minutes each article in Saved takes to read: from the longest text known, the
 * feed's own (when it isn't a summary) or a text kept for the item. Keeps what it counted, so
 * marking one article read doesn't read hundreds of texts again.
 */
class ReadingTimes {
    private class Counted(
        val html: String,
        val words: Int,
    )

    private var counted: Map<String, Counted> = emptyMap()

    @Synchronized
    fun minutes(
        library: Library,
        textWords: Map<String, Int>,
    ): Map<String, Int> {
        val now = HashMap<String, Counted>()
        val minutes =
            library.items.filter { it.readingList != null }.associate { item ->
                val html = ReadingLists.feedArticle(item, library)?.html
                val before = counted[item.key]
                val fromFeed =
                    when {
                        html == null -> null
                        before?.html == html -> before
                        else -> Counted(html, if (needsFullText(html, item.url)) 0 else ReadingLists.words(html))
                    }
                if (fromFeed != null) now[item.key] = fromFeed
                item.key to ReadingLists.minutes(maxOf(fromFeed?.words ?: 0, textWords[item.key] ?: 0))
            }
        counted = now
        return minutes
    }
}
