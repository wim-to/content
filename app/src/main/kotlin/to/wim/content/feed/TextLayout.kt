package to.wim.content.feed

/**
 * Splits a run of article HTML into the reader's text blocks: paragraphs, headings, lists,
 * quotes and code. The reader spaces and styles each block itself, so paragraphs stay apart and
 * lists and quotes keep their shape whatever the page's markup (a <div> per paragraph, text
 * separated by two <br>s, …). Plain Kotlin, unit tested.
 */
object TextLayout {
    private val token = Regex("""<(/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>|[^<]+|<""")
    private val cutOffTag = Regex("""<[/!a-zA-Z]""")

    /** Elements that start and end a paragraph. */
    private val paragraphTags =
        setOf(
            "p", "div", "section", "article", "main", "header", "footer", "aside", "center", "address",
            "dl", "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption",
            "figure", "figcaption", "details", "summary", "hr",
        )

    private class OpenList(
        val ordered: Boolean,
        /** The number of the item it is at. */
        var number: Int,
        val step: Int,
    )

    private class Builder {
        val blocks = mutableListOf<ArticleBlock>()
        val buffer = StringBuilder()
        val lists = ArrayDeque<OpenList>()
        var quoteDepth = 0
        var inPre = false
        var heading = 0
        var marker: String? = null
        val listItems = mutableListOf<ArticleBlock.ListItem>()
        val quoteParagraphs = mutableListOf<String>()

        fun flush() {
            val raw = buffer.toString()
            buffer.setLength(0)
            if (inPre) {
                val text = Html.decodeEntities(raw.replace(Regex("""<[^>]*>"""), "")).trim('\n', '\r')
                if (text.isNotBlank()) {
                    endGroups()
                    blocks += ArticleBlock.Code(text.trimEnd())
                }
                return
            }
            val html = raw.trim().removeEdgeBreaks()
            if (Html.toPlainText(html).isEmpty()) return
            when {
                heading > 0 -> {
                    endGroups()
                    blocks += ArticleBlock.Heading(heading, html)
                }
                lists.isNotEmpty() -> {
                    endQuote()
                    val depth = lists.size
                    val itemMarker = marker ?: if (lists.last().ordered) "${lists.last().number}." else bullet(depth)
                    // Later paragraphs of the same item get no marker of their own.
                    marker = ""
                    listItems += ArticleBlock.ListItem(html, itemMarker, depth)
                }
                quoteDepth > 0 -> {
                    endList()
                    quoteParagraphs += html
                }
                else -> {
                    endGroups()
                    blocks += ArticleBlock.Text(html)
                }
            }
        }

        fun endList() {
            if (listItems.isNotEmpty()) blocks += ArticleBlock.ListBlock(listItems.toList())
            listItems.clear()
        }

        fun endQuote() {
            if (quoteParagraphs.isNotEmpty()) blocks += ArticleBlock.Quote(quoteParagraphs.toList())
            quoteParagraphs.clear()
        }

        fun endGroups() {
            endList()
            endQuote()
        }
    }

    /** The place of the reader's own block number [index] in the text, for [blocks]. */
    fun placeOf(index: Int): String = "<$PLACE $index>"

    /** A site's own text can't say where the reader's blocks go. */
    fun withoutPlaces(html: String): String = html.replace("<$PLACE", "<span", ignoreCase = true)

    private const val PLACE = "readerblock"
    private val number = Regex("""\d+""")
    private val numberIn = Regex("""\s(start|value)\s*=\s*["']?\s*(-?\d{1,6})""", RegexOption.IGNORE_CASE)
    private val reversed = Regex("""\sreversed\b""", RegexOption.IGNORE_CASE)

    /** [html], where what comes after the last ">" is only text, and maybe a tag that was cut off: that shows nowhere, as in a browser. */
    fun whole(html: String): String {
        val end = html.lastIndexOf('>') + 1
        val rest = html.substring(end).let { it.substring(0, cutOffTag.find(it)?.range?.first ?: it.length) }
        return html.substring(0, end) + rest.replace("<", "&lt;")
    }

    /** How many items the list has whose opening tag is right before token [from]: one that counts down starts there. */
    private fun itemsFrom(
        tokens: List<Hit>,
        from: Int,
    ): Int {
        var depth = 0
        var items = 0
        for (i in from until minOf(tokens.size, from + MOST_LOOKED_AT)) {
            val closing = tokens[i].groupValues[1] == "/"
            when (tokens[i].groupValues[2].lowercase()) {
                "ol", "ul" -> if (!closing) depth++ else if (depth-- == 0) return items
                "li" -> if (!closing && depth == 0) items++
            }
        }
        return items
    }

    /** The places of the opening tags of the tables that name their columns (a `<th>`). */
    private fun tablesWithHeads(tokens: List<Hit>): Set<Int> {
        val open = ArrayDeque<Int>()
        val found = mutableSetOf<Int>()
        tokens.forEachIndexed { i, token ->
            val closing = token.groupValues[1] == "/"
            when (token.groupValues[2].lowercase()) {
                "table" -> if (closing) open.removeLastOrNull() else open.addLast(i)
                "th" -> open.lastOrNull()?.let(found::add)
            }
        }
        return found
    }

    private const val MOST_LOOKED_AT = 2_000

    /**
     * The blocks of [html]. [own] are the reader's other blocks (pictures, players), which stand where
     * [placeOf] says: a list or quote goes on after them.
     */
    fun blocks(
        html: String,
        own: List<ArticleBlock> = emptyList(),
    ): List<ArticleBlock> {
        val b = Builder()
        val tokens = token.hits(whole(html)).toList()
        val withHeads = tablesWithHeads(tokens)
        /** The tables it is in, by the place of their opening tag. */
        val tables = ArrayDeque<Int>()
        var index = 0
        while (index < tokens.size) {
            val m = tokens[index]
            index++
            val name = m.groupValues[2].lowercase()
            if (name.isEmpty()) {
                // Text (or a lone "<").
                b.buffer.append(m.value)
                continue
            }
            val closing = m.groupValues[1] == "/"
            when {
                name == PLACE -> {
                    val block = number.find(m.value)?.value?.toIntOrNull()?.let(own::getOrNull) ?: continue
                    b.flush()
                    b.endGroups()
                    b.blocks += block
                }

                b.inPre && name != "pre" ->
                    when {
                        name == "br" -> b.buffer.append('\n')
                        // Code written as an element for each line.
                        closing && name in CODE_LINES -> if (!endsLine(b.buffer) && !startsLine(tokens, index)) b.buffer.append('\n')
                        else -> b.buffer.append(m.value)
                    }

                name == "br" -> {
                    // Two line breaks in a row separate paragraphs; one stays a line break.
                    var next = index
                    while (next < tokens.size && tokens[next].groupValues[2].isEmpty() && tokens[next].value.isBlank()) next++
                    if (next < tokens.size && tokens[next].groupValues[2].equals("br", ignoreCase = true)) {
                        b.flush()
                        index = next + 1
                    } else {
                        b.buffer.append("<br>")
                    }
                }

                name.length == 2 && name[0] == 'h' && name[1] in '1'..'6' -> {
                    b.flush()
                    b.heading = if (closing) 0 else name[1] - '0'
                }

                name == "ul" || name == "ol" -> {
                    b.flush()
                    if (closing) {
                        b.lists.removeLastOrNull()
                        if (b.lists.isEmpty()) b.endList()
                    } else {
                        val ordered = name == "ol"
                        val down = ordered && reversed.containsMatchIn(m.value)
                        val first = if (ordered) numbered(m.value, "start") else null
                        val step = if (down) -1 else 1
                        b.lists.addLast(OpenList(ordered, number = (first ?: if (down) itemsFrom(tokens, index) else 1) - step, step = step))
                    }
                }

                name == "li" -> {
                    b.flush()
                    if (!closing) {
                        val list = b.lists.lastOrNull()
                        if (list != null) {
                            list.number = numbered(m.value, "value") ?: (list.number + list.step)
                            b.marker = if (list.ordered) "${list.number}." else bullet(b.lists.size)
                        }
                    }
                }

                name == "blockquote" -> {
                    b.flush()
                    if (closing) {
                        b.quoteDepth = (b.quoteDepth - 1).coerceAtLeast(0)
                        if (b.quoteDepth == 0) b.endQuote()
                    } else {
                        b.endList()
                        b.quoteDepth++
                    }
                }

                name == "pre" -> {
                    b.flush()
                    b.inPre = !closing
                }

                name == "tr" && !closing -> {
                    b.flush()
                    var end = index
                    while (end < tokens.size && !tokens[end].groupValues[2].let { it.equals("tr", true) || it.equals("table", true) }) end++
                    tableRow(tokens.subList(index, end), columns = tables.lastOrNull()?.let(withHeads::contains) == true)?.let {
                        b.buffer.append(it)
                        b.flush()
                        index = end
                    }
                }

                name == "table" -> {
                    b.flush()
                    if (closing) tables.removeLastOrNull() else tables.addLast(index - 1)
                }

                name in paragraphTags -> b.flush()

                else -> b.buffer.append(m.value)
            }
        }
        b.flush()
        b.endGroups()
        return b.blocks
    }

    /**
     * A table's row as one line, its cells apart by a dot: each on a line of its own, nobody could tell
     * which number belongs to which name. Null for a row that only lays out a page (one cell, or cells
     * with paragraphs of text, lists or headings): that stays as it is. [columns]: the table names its
     * columns; in others an empty cell is only space between two.
     */
    private fun tableRow(
        tokens: List<Hit>,
        columns: Boolean,
    ): String? {
        val cells = mutableListOf<StringBuilder>()
        var close = ""
        for (token in tokens) {
            val name = token.groupValues[2].lowercase()
            val closing = token.groupValues[1] == "/"
            when {
                name == "td" || name == "th" -> {
                    cells.lastOrNull()?.append(close)
                    close = ""
                    if (!closing) {
                        cells += StringBuilder(if (name == "th") "<b>" else "")
                        if (name == "th") close = "</b>"
                    }
                }
                name in CELL_BREAKS -> cells.lastOrNull()?.append(' ')
                name in paragraphTags || name in NOT_IN_A_ROW -> return null
                else -> cells.lastOrNull()?.append(token.value)
            }
        }
        cells.lastOrNull()?.append(close)
        val filled = cells.map { it.toString().trim() to Html.toPlainText(it.toString()) }
        if (filled.count { it.second.isNotEmpty() } < 2 || filled.any { it.second.length > LONGEST_CELL }) return null
        // An empty cell in between is shown as one, or the values after it would seem to belong to the column before theirs.
        val shown = if (columns) filled.dropLastWhile { it.second.isEmpty() } else filled.filter { it.second.isNotEmpty() }
        return shown.joinToString(" · ") { (cell, text) -> text.ifEmpty { null }?.let { cell } ?: "–" }
    }

    /** Whether [text] ends in a line break, the last few tags after it aside. */
    private fun endsLine(text: CharSequence): Boolean {
        var last = text.length - 1
        var tags = 0
        while (last >= 0 && text[last] == '>' && tags++ < MOST_CLOSED_AT_ONCE) last = text.lastIndexOf('<', last) - 1
        return last >= 0 && text[last] == '\n'
    }

    /** Whether the text from [index] on starts with a line break, the closing tags before it aside. */
    private fun startsLine(
        tokens: List<Hit>,
        index: Int,
    ): Boolean {
        var next = index
        while (next < tokens.size && next < index + MOST_CLOSED_AT_ONCE && tokens[next].groupValues[1] == "/") next++
        val text = tokens.getOrNull(next)?.takeIf { it.groupValues[2].isEmpty() } ?: return false
        return text.value.trimStart(' ', '\t', '\r').startsWith('\n')
    }

    private const val MOST_CLOSED_AT_ONCE = 20
    private val CODE_LINES = setOf("div", "li", "p", "tr")

    /** Inside a cell these only start a new line. */
    private val CELL_BREAKS = setOf("p", "div", "br")
    private val NOT_IN_A_ROW = setOf(PLACE, "ul", "ol", "li", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6")
    private const val LONGEST_CELL = 100

    private fun numbered(
        tag: String,
        name: String,
    ): Int? = numberIn.findAll(tag).firstOrNull { it.groupValues[1].equals(name, ignoreCase = true) }?.groupValues?.get(2)?.toInt()

    private fun bullet(depth: Int): String = if (depth % 2 == 1) "•" else "◦"

    private val lineBreak = Regex("""<br\s*/?>""", RegexOption.IGNORE_CASE)

    private fun String.removeEdgeBreaks(): String {
        var text = trim()
        while (true) {
            val first = lineBreak.matchAt(text, 0) ?: break
            text = text.substring(first.range.last + 1).trimStart()
        }
        while (text.endsWith('>')) {
            val last = text.lastIndexOf('<')
            if (last < 0 || !lineBreak.matches(text.substring(last))) break
            text = text.substring(0, last).trimEnd()
        }
        return text
    }
}
