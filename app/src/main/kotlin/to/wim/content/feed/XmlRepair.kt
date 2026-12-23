package to.wim.content.feed

/**
 * Feeds that aren't quite XML, which a parser refuses whole over one character. Tried only after the
 * file as it is (as the web app's xmlRepair.ts).
 */
internal object XmlRepair {
    /** Without the characters XML has no place for: one makes the whole file unreadable, or shows as a box in a title. */
    fun xmlText(text: String): String {
        if (text.indices.all { allowedAt(text, it) }) return text
        return buildString(text.length) { for (i in text.indices) if (allowedAt(text, i)) append(text[i]) }
    }

    private fun allowedAt(
        text: String,
        i: Int,
    ): Boolean {
        val c = text[i]
        return when {
            c < ' ' -> c == '\t' || c == '\n' || c == '\r'
            c.isHighSurrogate() -> i + 1 < text.length && text[i + 1].isLowSurrogate()
            c.isLowSurrogate() -> i > 0 && text[i - 1].isHighSurrogate()
            else -> c < '\uFFFE'
        }
    }

    private val halves = Regex("""&#([xX][0-9a-fA-F]{4}|\d{5});&#([xX][0-9a-fA-F]{4}|\d{5});""")
    private val reference = Regex("""&#([xX][0-9a-fA-F]+|\d+);""")
    private val looseAnd = Regex("""&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#[xX][0-9a-fA-F]{1,6});)""")

    /** Without forbidden characters, also those written as a number; an emoji written as its two halves whole; a "&" on its own as text. */
    fun repaired(text: String): String {
        val whole =
            halves.replaceHits(xmlText(text)) { m ->
                val high = codeOf(m.groupValues[1])
                val low = codeOf(m.groupValues[2])
                if (high in 0xD800..0xDBFF && low in 0xDC00..0xDFFF) "&#${(high - 0xD800) * 0x400 + (low - 0xDC00) + 0x10000};" else m.value
            }
        val numbers = reference.replaceHits(whole) { m -> if (allowed(codeOf(m.groupValues[1]))) m.value else "" }
        return outsideCdata(numbers) { part -> looseAnd.replaceHits(part) { "&amp;" } }
    }

    private fun codeOf(number: String): Int = (if (number[0] in "xX") number.drop(1).toIntOrNull(16) else number.toIntOrNull()) ?: -1

    private fun allowed(code: Int): Boolean =
        code == 9 || code == 10 || code == 13 || code in 0x20..0xD7FF || code in 0xE000..0xFFFD || code in 0x10000..0x10FFFF

    /** [text] with [change] made to everything but CDATA and comments, which stay as they are. */
    private fun outsideCdata(
        text: String,
        change: (String) -> String,
    ): String {
        val out = StringBuilder(text.length)
        var from = 0
        while (from < text.length) {
            // Not both searched for at each: a file with one kind only would be read to its end every time.
            var start = text.indexOf("<!", from)
            while (start >= 0 && !text.startsWith("<!--", start) && !text.startsWith("<![CDATA[", start)) start = text.indexOf("<!", start + 2)
            if (start < 0) break
            out.append(change(text.substring(from, start)))
            val closing = text.indexOf(if (text.startsWith("<!--", start)) "-->" else "]]>", start + 4)
            val end = if (closing < 0) text.length else closing + 3
            out.append(text, start, end)
            from = end
        }
        return out.append(change(text.substring(from))).toString()
    }

    /** How far into a file the feed may start: past a warning of the site's own software. */
    private const val LATEST_START = 5_000
    private const val MOST_PREFIXES = 100
    private val root = Regex("""<(rss|feed|(?:[a-z][\w-]*:)?RDF)(?=[\s>])""", RegexOption.IGNORE_CASE)
    private val prefix = Regex("""[<\s]([a-zA-Z][\w-]{0,30}):[a-zA-Z]""")

    /** Prefixes feeds use without saying what they are. */
    private val namespaces =
        mapOf(
            "atom" to "http://www.w3.org/2005/Atom",
            "content" to "http://purl.org/rss/1.0/modules/content/",
            "dc" to "http://purl.org/dc/elements/1.1/",
            "itunes" to "http://www.itunes.com/dtds/podcast-1.0.dtd",
            "media" to "http://search.yahoo.com/mrss/",
            "rdf" to "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
        )

    /** The feed in [text] without what is around it, every prefix it uses declared. Null when there is none. */
    fun onlyFeed(text: String): String? {
        val start = root.find(text.take(LATEST_START)) ?: return null
        val last = text.lastIndexOf("</" + start.groupValues[1])
        val end = if (last < 0) -1 else text.indexOf('>', last)
        val feed = text.substring(start.range.first, if (end < 0) text.length else end + 1)
        val opening = feed.substringBefore('>', "")
        val used = prefix.hits(feed).map { it.groupValues[1] }.toSet().take(MOST_PREFIXES)
        val missing = used.filter { !it.startsWith("xml", ignoreCase = true) && !Regex("xmlns:$it\\s*=").containsMatchIn(opening) }
        val declared = missing.joinToString("") { " xmlns:$it=\"${namespaces[it.lowercase()] ?: "urn:$it"}\"" }
        val name = start.value.length
        return feed.substring(0, name) + declared + feed.substring(name)
    }
}
