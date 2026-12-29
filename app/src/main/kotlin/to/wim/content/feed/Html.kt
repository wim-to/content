package to.wim.content.feed

/** Small, dependency-free helpers for the HTML found in feeds. */
object Html {
    private val removedBlocks =
        HtmlScan.openingOf("head", "title", "script", "style", "iframe", "object", "embed", "noscript", "svg", "annotation-xml", "annotation", "video", "audio", "picture", "select", "textarea")
    /** Elements without text for the reader, for [snippet]. */
    private val hiddenBlocks = HtmlScan.openingOf("head", "title", "script", "style")
    private val form = HtmlScan.openingOf("form")
    private val button = HtmlScan.openingOf("button")
    private val unendedBlock = Regex("""<(?:script|style)\b|<!--""", RegexOption.IGNORE_CASE)
    private val removedTags =
        Regex(
            """</?(img|source|input|font|link|meta|base|track|wbr|form|button|iframe|script|style|embed|object)\b[^>]*>""",
            RegexOption.IGNORE_CASE,
        )
    private val presentationAttributes =
        Regex(
            """\s(style|color|bgcolor|face|size|width|height|align|class|id)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)""",
            RegexOption.IGNORE_CASE,
        )
    private val openingTag = Regex("""<[a-zA-Z][^>]*>""")
    /** A "<" before a space or a number is a character of the text ("a < b"). */
    private val tags = Regex("""<[a-zA-Z/!?][^>]*>""")
    private val blockBreaks = Regex("""<(br|hr|/?(?:p|div|li|[uod]l|d[td]|h[1-6]|blockquote|tr|table|section|article|figure|figcaption|pre)|/t[dh])\b[^>]*>""", RegexOption.IGNORE_CASE)
    private val spaces = Regex("""\s+""")
    private val entity = Regex("""&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z][a-zA-Z0-9]{1,31});""")

    /** HTML 4's named entities (and XML's own five) and the later ones people use, as Unicode code points. */
    val namedEntities: Map<String, Int> =
        mapOf(
            "quot" to 34, "amp" to 38, "apos" to 39, "lt" to 60, "gt" to 62, "nbsp" to 160, "iexcl" to 161,
            "cent" to 162, "pound" to 163, "curren" to 164, "yen" to 165, "brvbar" to 166, "sect" to 167,
            "uml" to 168, "copy" to 169, "ordf" to 170, "laquo" to 171, "not" to 172, "shy" to 173, "reg" to 174,
            "macr" to 175, "deg" to 176, "plusmn" to 177, "sup2" to 178, "sup3" to 179, "acute" to 180,
            "micro" to 181, "para" to 182, "middot" to 183, "cedil" to 184, "sup1" to 185, "ordm" to 186,
            "raquo" to 187, "frac14" to 188, "frac12" to 189, "frac34" to 190, "iquest" to 191, "Agrave" to 192,
            "Aacute" to 193, "Acirc" to 194, "Atilde" to 195, "Auml" to 196, "Aring" to 197, "AElig" to 198,
            "Ccedil" to 199, "Egrave" to 200, "Eacute" to 201, "Ecirc" to 202, "Euml" to 203, "Igrave" to 204,
            "Iacute" to 205, "Icirc" to 206, "Iuml" to 207, "ETH" to 208, "Ntilde" to 209, "Ograve" to 210,
            "Oacute" to 211, "Ocirc" to 212, "Otilde" to 213, "Ouml" to 214, "times" to 215, "Oslash" to 216,
            "Ugrave" to 217, "Uacute" to 218, "Ucirc" to 219, "Uuml" to 220, "Yacute" to 221, "THORN" to 222,
            "szlig" to 223, "agrave" to 224, "aacute" to 225, "acirc" to 226, "atilde" to 227, "auml" to 228,
            "aring" to 229, "aelig" to 230, "ccedil" to 231, "egrave" to 232, "eacute" to 233, "ecirc" to 234,
            "euml" to 235, "igrave" to 236, "iacute" to 237, "icirc" to 238, "iuml" to 239, "eth" to 240,
            "ntilde" to 241, "ograve" to 242, "oacute" to 243, "ocirc" to 244, "otilde" to 245, "ouml" to 246,
            "divide" to 247, "oslash" to 248, "ugrave" to 249, "uacute" to 250, "ucirc" to 251, "uuml" to 252,
            "yacute" to 253, "thorn" to 254, "yuml" to 255, "OElig" to 338, "oelig" to 339, "Scaron" to 352,
            "scaron" to 353, "Yuml" to 376, "fnof" to 402, "circ" to 710, "tilde" to 732, "Alpha" to 913,
            "Beta" to 914, "Gamma" to 915, "Delta" to 916, "Epsilon" to 917, "Zeta" to 918, "Eta" to 919,
            "Theta" to 920, "Iota" to 921, "Kappa" to 922, "Lambda" to 923, "Mu" to 924, "Nu" to 925, "Xi" to 926,
            "Omicron" to 927, "Pi" to 928, "Rho" to 929, "Sigma" to 931, "Tau" to 932, "Upsilon" to 933, "Phi" to 934,
            "Chi" to 935, "Psi" to 936, "Omega" to 937, "alpha" to 945, "beta" to 946, "gamma" to 947, "delta" to 948,
            "epsilon" to 949, "zeta" to 950, "eta" to 951, "theta" to 952, "iota" to 953, "kappa" to 954,
            "lambda" to 955, "mu" to 956, "nu" to 957, "xi" to 958, "omicron" to 959, "pi" to 960, "rho" to 961,
            "sigmaf" to 962, "sigma" to 963, "tau" to 964, "upsilon" to 965, "phi" to 966, "chi" to 967, "psi" to 968,
            "omega" to 969, "thetasym" to 977, "upsih" to 978, "piv" to 982, "ensp" to 8194, "emsp" to 8195,
            "thinsp" to 8201, "zwnj" to 8204, "zwj" to 8205, "lrm" to 8206, "rlm" to 8207, "ndash" to 8211,
            "mdash" to 8212, "lsquo" to 8216, "rsquo" to 8217, "sbquo" to 8218, "ldquo" to 8220, "rdquo" to 8221,
            "bdquo" to 8222, "dagger" to 8224, "Dagger" to 8225, "bull" to 8226, "hellip" to 8230, "permil" to 8240,
            "prime" to 8242, "Prime" to 8243, "lsaquo" to 8249, "rsaquo" to 8250, "oline" to 8254, "frasl" to 8260,
            "euro" to 8364, "image" to 8465, "weierp" to 8472, "real" to 8476, "trade" to 8482, "alefsym" to 8501,
            "larr" to 8592, "uarr" to 8593, "rarr" to 8594, "darr" to 8595, "harr" to 8596, "crarr" to 8629,
            "lArr" to 8656, "uArr" to 8657, "rArr" to 8658, "dArr" to 8659, "hArr" to 8660, "forall" to 8704,
            "part" to 8706, "exist" to 8707, "empty" to 8709, "nabla" to 8711, "isin" to 8712, "notin" to 8713,
            "ni" to 8715, "prod" to 8719, "sum" to 8721, "minus" to 8722, "lowast" to 8727, "radic" to 8730,
            "prop" to 8733, "infin" to 8734, "ang" to 8736, "and" to 8743, "or" to 8744, "cap" to 8745, "cup" to 8746,
            "int" to 8747, "there4" to 8756, "sim" to 8764, "cong" to 8773, "asymp" to 8776, "ne" to 8800,
            "equiv" to 8801, "le" to 8804, "ge" to 8805, "sub" to 8834, "sup" to 8835, "nsub" to 8836, "sube" to 8838,
            "supe" to 8839, "oplus" to 8853, "otimes" to 8855, "perp" to 8869, "sdot" to 8901, "lceil" to 8968,
            "rceil" to 8969, "lfloor" to 8970, "rfloor" to 8971, "lang" to 9001, "rang" to 9002, "loz" to 9674,
            "num" to 35, "excl" to 33, "quest" to 63, "comma" to 44, "period" to 46, "colon" to 58, "semi" to 59, "lpar" to 40, "rpar" to 41,
            "lsqb" to 91, "rsqb" to 93, "lbrack" to 91, "rbrack" to 93, "lcub" to 123, "rcub" to 125, "sol" to 47, "bsol" to 92, "ast" to 42,
            "plus" to 43, "equals" to 61, "percnt" to 37, "dollar" to 36, "commat" to 64, "lowbar" to 95, "grave" to 96, "vert" to 124,
            "hyphen" to 8208, "horbar" to 8213, "NewLine" to 10, "Tab" to 9, "check" to 10003, "cross" to 10007, "star" to 9734, "starf" to 9733,
            "spades" to 9824, "clubs" to 9827, "hearts" to 9829, "diams" to 9830,
        )

    /**
     * Article HTML ready for display: scripts, embeds, images and forms removed, and colours,
     * fonts and sizes stripped so the reader's own style (and dark or sepia pages) apply.
     */
    fun clean(html: String): String {
        val kept = HtmlScan.replaceElements(HtmlScan.withoutDrawnFormulas(withoutFormButtons(HtmlScan.withoutComments(HtmlScan.withPlainAttributes(html)))), removedBlocks, "")
        // Only inside tags: an article about code can have " width=100" in its text.
        return HtmlScan
            .replaceTags(HtmlScan.replaceTags(HtmlScan.replaceTags(kept, removedTags) { "" }, quote) { if (it.value.startsWith("</")) "”" else "“" }, openingTag) { tag -> withoutPresentation(tag.value) }
            .trim()
    }

    private fun withoutPresentation(tag: String): String = tag.replace(touchingAttributes, "$1 ").replace(presentationAttributes, "")

    /** A value with the next attribute right after it (`style="…"class="…"`): it would become part of the tag's name. */
    private val touchingAttributes = Regex("""(="[^"]*"|='[^']*')(?=[^\s>/])""")

    private val quote = Regex("""</?q\b[^>]*>""", RegexOption.IGNORE_CASE)

    /** [html] without the buttons of its forms (Send). Any other stays, as text: the question of a list of questions is one. */
    fun withoutFormButtons(html: String): String {
        if (!html.contains("<button", ignoreCase = true)) return html
        val out = StringBuilder(html.length)
        var last = 0
        for (element in HtmlScan.elements(html, form)) {
            out.append(html, last, element.start).append(element.tag).append(HtmlScan.replaceElements(element.inner.orEmpty(), button, "")).append("</form>")
            last = element.end
        }
        return if (last == 0) html else out.append(html, last, html.length).toString()
    }

    /** The text of some HTML, on one line: tags removed, entities decoded, whitespace collapsed. */
    fun toPlainText(html: String): String {
        if ('<' !in html) return decodeEntities(html).replace('\u00A0', ' ').replace(spaces, " ").trim()
        val kept = HtmlScan.replaceElements(HtmlScan.withoutDrawnFormulas(withoutFormButtons(HtmlScan.withoutComments(HtmlScan.withPlainAttributes(html)))), removedBlocks, " ")
        val text = HtmlScan.replaceTags(HtmlScan.replaceTags(kept, blockBreaks) { " " }, tags) { "" }
        return decodeEntities(text).replace('\u00A0', ' ').replace(spaces, " ").trim()
    }

    /** A short plain-text preview for the article list. */
    fun snippet(
        html: String,
        maxLength: Int = 240,
    ): String {
        // Long articles: only the start is needed, cut before a tag that would be left half open. What has no
        // text goes first: an email starts with pages of styles, and cut in the middle those would be the preview.
        var start = html
        if (html.length > maxLength * SNIPPET_SOURCE_FACTOR) start = html.take(maxLength * SNIPPET_SOURCE_FACTOR)
        // Only then: rows in a list ask for this while scrolling.
        if (start.length < html.length && textless.containsMatchIn(start)) {
            val shown = HtmlScan.replaceElements(HtmlScan.withoutComments(html.take(SNIPPET_LOOK)), hiddenBlocks, " ")
            start = shown.substring(0, unendedBlock.find(shown)?.range?.first ?: shown.length).take(maxLength * SNIPPET_SOURCE_FACTOR)
        }
        val open = start.lastIndexOf('<')
        // Not the one of "a < b" or "I <3 feeds".
        if (open > start.lastIndexOf('>') && start.getOrNull(open + 1).let { it == null || it in 'a'..'z' || it in 'A'..'Z' || it in "/!?" }) start = start.substring(0, open)
        val text = toPlainText(start)
        if (text.length <= maxLength) return text
        val cut = text.lastIndexOf(' ', maxLength).takeIf { it > maxLength / 2 } ?: maxLength
        return text.take(cut).trimEnd() + "…"
    }

    private val textless = Regex("<(?:head|title|style|script|!--)", RegexOption.IGNORE_CASE)

    private const val SNIPPET_SOURCE_FACTOR = 20

    /** How far into an article its preview is looked for. */
    private const val SNIPPET_LOOK = 200_000

    fun decodeEntities(text: String): String {
        if ('&' !in text) return text
        return entity.replaceHits(text) { m ->
            val name = m.groupValues[1]
            val codePoint =
                when {
                    name.startsWith("#x") || name.startsWith("#X") -> name.drop(2).toIntOrNull(16)
                    name.startsWith("#") -> name.drop(1).toIntOrNull()
                    else -> namedEntities[name]
                }
            if (codePoint == null || !Character.isValidCodePoint(codePoint) || codePoint == 0) {
                m.value
            } else {
                String(Character.toChars(WINDOWS_1252[codePoint] ?: codePoint))
            }
        }
    }

    /** What browsers show for the numbers 128 to 159: old editors wrote windows-1252's (&#150; for a dash). */
    private val WINDOWS_1252: Map<Int, Int> =
        (128..159).associateWith { String(byteArrayOf(it.toByte()), charset("windows-1252"))[0].code }.filterValues { it != 0xFFFD }

    /** Escapes text for use inside HTML or XML, attributes included. */
    fun escape(text: String): String =
        buildString(text.length) {
            for (c in text) {
                when (c) {
                    '&' -> append("&amp;")
                    '<' -> append("&lt;")
                    '>' -> append("&gt;")
                    '"' -> append("&quot;")
                    '\'' -> append("&#39;")
                    else -> append(c)
                }
            }
        }
}
