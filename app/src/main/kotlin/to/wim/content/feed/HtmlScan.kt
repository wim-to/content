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

    private val closingTags = HashMap<String, Regex>()

    private fun closing(name: String): Regex = synchronized(closingTags) { closingTags.getOrPut(name) { Regex("""</$name\s*>""", RegexOption.IGNORE_CASE) } }

    /** Closing tags in order: each question is about a place further on than the one before. */
    private class Closings(
        private val rest: Iterator<Hit>,
    ) {
        private var current: IntRange? = if (rest.hasNext()) rest.next().range else null

        fun after(from: Int): IntRange? {
            while (current != null && current!!.first < from) current = if (rest.hasNext()) rest.next().range else null
            return current
        }
    }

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
        // Per kind its closing tags, looked for only forwards.
        val closings = HashMap<String, Closings>()
        var from = 0
        for (m in opening.hits(scanned)) {
            // Inside the element before.
            if (m.range.first < from) continue
            from = m.range.last + 1
            val name = m.groupValues[1].lowercase()
            val close = if (name == "img") null else closings.getOrPut(name) { Closings(closing(name).hits(scanned).iterator()) }.after(from)
            if (close != null) {
                found += Element(name, m.range.first, close.last + 1, m.value, scanned.substring(from, close.first))
                from = close.last + 1
            } else {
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

    private val span = Regex("""<(/?)span\b[^>]*>""", RegexOption.IGNORE_CASE)

    /**
     * [html] without the drawn copy KaTeX puts beside a formula (`<span class="katex-html" aria-hidden>`
     * next to `<span class="katex-mathml">`): a website hides one of the two, here it would come twice.
     */
    fun withoutDrawnFormulas(html: String): String {
        if ("katex-html" !in html) return html
        val out = StringBuilder(html.length)
        var copied = 0
        // Where the formula, or the drawn copy, being read starts; its depth in spans.
        var formula = -1
        var drawn = -1
        var depth = 0
        // Where the last formula ended, when it had text.
        var ended = -1
        for (m in span.hits(upToLastTag(html))) {
            val closing = m.groupValues[1].isNotEmpty()
            val end = m.range.last + 1
            if (formula >= 0 || drawn >= 0) {
                depth += if (closing) -1 else 1
                if (depth > 0) continue
                if (drawn >= 0) {
                    out.append(html, copied, drawn)
                    copied = end
                } else {
                    // Some feeds emptied it: then the drawn one is all there is.
                    ended = if (hasText(html, formula, m.range.first)) end else -1
                }
                formula = -1
                drawn = -1
            } else if (!closing && "katex-mathml" in m.value) {
                formula = end
                depth = 1
            } else {
                // Only the one right after it.
                if (!closing && ended >= 0 && "katex-html" in m.value && html.indexOf('<', ended) == m.range.first) {
                    drawn = m.range.first
                    depth = 1
                }
                ended = -1
            }
        }
        return out.append(html, copied, html.length).toString()
    }

    /** Whether there is more than tags and white space in [html] from [from] to [to]. */
    private fun hasText(
        html: String,
        from: Int,
        to: Int,
    ): Boolean {
        var inTag = false
        for (i in from until to) {
            when (val c = html[i]) {
                '<' -> inTag = true
                '>' -> inTag = false
                else -> if (!inTag && !c.isWhitespace()) return true
            }
        }
        return false
    }

    /** [html] up to its last ">": in that part a pattern for a tag always finds an end. */
    fun upToLastTag(html: String): String = html.substring(0, html.lastIndexOf('>') + 1)

    /** Replaces the tags [pattern] finds; what comes after the last ">" can't be one. */
    fun replaceTags(
        html: String,
        pattern: Regex,
        with: (Hit) -> String,
    ): String {
        val end = html.lastIndexOf('>') + 1
        if (end == 0) return html
        return pattern.replaceHits(html.substring(0, end), with) + html.substring(end)
    }

    private val raw = setOf("script", "style", "textarea", "title", "xmp")

    /**
     * [html] with every "<" and ">" in an attribute written as an entity (`alt="a > b"`), so that the
     * patterns for tags, which end at the first ">", read the whole tag as a browser does. A "<" that starts
     * no tag (`a < b` in code) becomes one too.
     */
    fun withPlainAttributes(html: String): String {
        var out: StringBuilder? = null
        var copied = 0
        val closings = HashMap<String, Closings>()

        fun replace(
            from: Int,
            to: Int,
            with: String,
        ) {
            val target = out ?: StringBuilder(html.length + 64).also { out = it }
            target.append(html, copied, from).append(with)
            copied = to
        }
        var at = html.indexOf('<')
        while (at >= 0) {
            var i = at + 1
            if (html.startsWith("!--", i)) {
                i = html.indexOf("-->", i + 3)
                if (i < 0) break
            } else if (i < html.length && html[i].isAsciiLetter()) {
                while (i < html.length && !html[i].endsName()) i++
                val name = html.substring(at + 1, i).lowercase()
                while (i < html.length && html[i] != '>') {
                    if (html[i++] != '=') continue
                    while (i < html.length && html[i].isHtmlSpace()) i++
                    if (i >= html.length) break
                    if (html[i] != '"' && html[i] != '\'') {
                        while (i < html.length && !html[i].isHtmlSpace() && html[i] != '>') i++
                        continue
                    }
                    val end = html.indexOf(html[i], i + 1)
                    // A quote that never ends: as if it were none.
                    if (end < 0) {
                        i++
                        continue
                    }
                    val value = html.substring(i, end)
                    if ('<' in value || '>' in value) {
                        replace(i, end, value.replace("<", "&lt;").replace(">", "&gt;"))
                    }
                    i = end + 1
                }
                if (name in raw) {
                    i = closings.getOrPut(name) { Closings(closing(name).hits(html).iterator()) }.after(i)?.first ?: break
                }
            } else if (i < html.length && html[i] !in "/!?") {
                replace(at, i, "&lt;")
            }
            at = html.indexOf('<', i)
        }
        return out?.append(html, copied, html.length)?.toString() ?: html
    }

    private fun Char.isAsciiLetter() = this in 'a'..'z' || this in 'A'..'Z'

    private fun Char.isHtmlSpace() = this == ' ' || this == '\n' || this == '\t' || this == '\r' || this == '\u000C'

    private fun Char.endsName() = isHtmlSpace() || this == '/' || this == '>'

    private val commentOrScript = Regex("""<!--|<(script|style)(?=[\s/>])""", RegexOption.IGNORE_CASE)

    /** A page without its comments, scripts and styles: a "<!--" in a script starts no comment. */
    fun withoutCommentsAndScripts(html: String): String {
        val out = StringBuilder(html.length)
        var copied = 0
        for (hit in commentOrScript.hits(html)) {
            val start = hit.range.first
            if (start < copied) continue
            val name = hit.groupValues[1]
            val end = if (name.isEmpty()) html.indexOf("-->", start + 2) else html.indexOf("</$name", start, ignoreCase = true)
            out.append(html, copied, start)
            // One that never ends takes the rest with it, as in a browser.
            if (end < 0) return out.toString()
            copied = end + 3
        }
        return out.append(html, copied, html.length).toString()
    }

    /** [html] without its comments; one that never ends stays. "<!-->" is a whole one. */
    fun withoutComments(html: String): String {
        var at = html.indexOf("<!--")
        if (at < 0) return html
        val out = StringBuilder(html.length)
        var copied = 0
        while (at >= 0) {
            val end = html.indexOf("-->", at + 2)
            if (end < 0) break
            out.append(html, copied, at)
            copied = end + 3
            at = html.indexOf("<!--", copied)
        }
        return out.append(html, copied, html.length).toString()
    }
}
