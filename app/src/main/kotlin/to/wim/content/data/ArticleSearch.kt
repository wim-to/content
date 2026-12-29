package to.wim.content.data

import to.wim.content.feed.Html
import java.text.Normalizer

/**
 * Searches the stored articles of every feed: their title, feed name, author and text. Every word
 * of the query must appear, ignoring case and accents ("cafe" finds "Café"). Articles with all the
 * words in their title come first, then the rest, newest first within each.
 *
 * Built once per library (it turns every article's HTML into searchable text), then searched as
 * often as the query changes. It keeps [keptChars] of text at most: with thousands of long articles a
 * second copy of them all doesn't fit in the app's memory.
 */
class ArticleSearch(
    library: Library,
    keptChars: Int = KEPT_CHARS,
) {
    private class Entry(
        val article: Article,
        val title: String,
        /** What is searched, or null past the kept amount: then made again for every search. */
        val text: String?,
    )

    private val feedsByUrl = library.feeds.associateBy { it.url }

    private val entries: List<Entry> =
        buildList {
            var room = keptChars
            for (article in library.articles) {
                if (article.feedUrl !in feedsByUrl) continue
                val text = if (room > 0) textOf(article) else null
                room -= text?.length ?: 0
                add(Entry(article, normalize(article.title), text))
            }
        }

    private fun textOf(article: Article): String =
        normalize("${article.title} ${feedsByUrl[article.feedUrl]?.title.orEmpty()} ${article.author.orEmpty()} ${Html.toPlainText(article.html)}")

    /**
     * The articles that match [query], best first; none for an empty query. All of them by default: the
     * filters still choose from them ([SearchResults] keeps the first [MAX_RESULTS] of what is left).
     * [keepGoing] is called for every article and may throw to stop a search nobody waits for any more.
     */
    fun search(
        query: String,
        limit: Int = Int.MAX_VALUE,
        keepGoing: () -> Unit = {},
    ): List<Article> {
        val words = words(query)
        if (words.isEmpty()) return emptyList()
        return entries
            .filter { entry ->
                keepGoing()
                val text = entry.text ?: textOf(entry.article)
                words.all { it in text }
            }
            .sortedWith(compareByDescending<Entry> { entry -> words.all { it in entry.title } }.thenByDescending { it.article.sortTime })
            .take(limit)
            .map { it.article }
    }

    companion object {
        const val MAX_RESULTS = 200

        /** Some 10 to 20 MB; the articles themselves are in memory as well. */
        private const val KEPT_CHARS = 10_000_000

        private val marks = Regex("""\p{Mn}+""")

        /**
         * Lower case without accents, so "Café" and "cafe" match, and with the signs a keyboard has: "don't" finds "Don’t",
         * "covid-19" a hyphen that doesn't break, "soeur" "sœur". Signs that show nothing (a soft hyphen) are left out.
         */
        fun normalize(text: String): String {
            val plain = Normalizer.normalize(text, Normalizer.Form.NFD).replace(marks, "").lowercase()
            if (plain.none { it in PRINTED }) return plain
            return buildString(plain.length) {
                for (sign in plain) {
                    when (sign) {
                        '‘', '’', '‛', 'ʼ' -> append('\'')
                        '“', '”', '„' -> append('"')
                        '\u2010', '\u2011' -> append('-')
                        'œ' -> append("oe")
                        'æ' -> append("ae")
                        else -> if (sign !in PRINTED) append(sign)
                    }
                }
            }
        }

        private const val PRINTED = "‘’‛ʼ“”„\u2010\u2011œæ\u00ad\u200b\u2060\ufeff"

        /** The query's words, normalized. */
        fun words(query: String): List<String> = normalize(query).split(Regex("""\s+""")).filter { it.isNotEmpty() }
    }
}
