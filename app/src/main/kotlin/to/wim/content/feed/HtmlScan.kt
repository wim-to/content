package to.wim.content.feed

/**
 * Finds elements in HTML that anyone can have written. A pattern such as `<video.*?</video>` starts
 * over from every opening tag when the closing one is missing: a few thousand of those froze the app
 * for minutes. Here every kind of closing tag is looked for past the end only once.
 */
internal object HtmlScan {
    /** An element from its opening tag to its closing one; [inner] is null when it has none. */
    class Element(
        val name: String,
        val start: Int,
        val end: Int,
        /** The opening tag. */
        val tag: String,
        val inner: String?,
    )

    private val closings = HashMap<String, Regex>()

    private fun closing(name: String): Regex = synchronized(closings) { closings.getOrPut(name) { Regex("""</$name\s*>""", RegexOption.IGNORE_CASE) } }

    /** An opening tag of one of [names], for [elements]. */
    fun openingOf(vararg names: String): Regex = Regex("""<(${names.joinToString("|")})\b[^>]*>""", RegexOption.IGNORE_CASE)

    /**
     * The elements [opening] finds, in order, one inside another only as part of it. Without a
     * closing tag an element is left out, unless it is one of [alone]: then it is just its tag.
     */
    fun elements(
        html: String,
        opening: Regex,
        alone: Set<String> = emptySet(),
    ): List<Element> {
        val scanned = upToLastTag(html)
        val found = ArrayList<Element>()
        val unclosed = HashSet<String>()
        var from = 0
        while (from < scanned.length) {
            val m = opening.find(scanned, from) ?: break
            from = m.range.last + 1
            val name = m.groupValues[1].lowercase()
            val close = if (name in unclosed || name == "img") null else closing(name).find(scanned, from)
            if (close != null) {
                found += Element(name, m.range.first, close.range.last + 1, m.value, scanned.substring(from, close.range.first))
                from = close.range.last + 1
            } else {
                if (name != "img") unclosed += name
                if (name in alone) found += Element(name, m.range.first, from, m.value, null)
            }
        }
        return found
    }

    /** [html] with every element of [opening] that has an end replaced by [with]. */
    fun replaceElements(
        html: String,
        opening: Regex,
        with: String,
    ): String {
        val found = elements(html, opening)
        if (found.isEmpty()) return html
        val out = StringBuilder(html.length)
        var copied = 0
        for (element in found) {
            out.append(html, copied, element.start).append(with)
            copied = element.end
        }
        return out.append(html, copied, html.length).toString()
    }

    /** [html] up to its last ">": in that part a pattern for a tag always finds an end. */
    fun upToLastTag(html: String): String = html.substring(0, html.lastIndexOf('>') + 1)

    /** Replaces the tags [pattern] finds; what comes after the last ">" can't be one. */
    fun replaceTags(
        html: String,
        pattern: Regex,
        with: (MatchResult) -> String,
    ): String {
        val end = html.lastIndexOf('>') + 1
        if (end == 0) return html
        return pattern.replace(html.substring(0, end), with) + html.substring(end)
    }

    /** [html] without its comments; one that never ends stays. */
    fun withoutComments(html: String): String {
        var at = html.indexOf("<!--")
        if (at < 0) return html
        val out = StringBuilder(html.length)
        var copied = 0
        while (at >= 0) {
            val end = html.indexOf("-->", at + 4)
            if (end < 0) break
            out.append(html, copied, at)
            copied = end + 3
            at = html.indexOf("<!--", copied)
        }
        return out.append(html, copied, html.length).toString()
    }
}
