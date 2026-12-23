package to.wim.content.feed

/** Which way a text is written: Arabic, Hebrew and the like start at the right. Plain Kotlin, unit tested. */
object Directions {
    /** Nothing but tags up to here: no letter worth looking for. */
    private const val FAR_ENOUGH = 4_000

    /** Whether [html] (its tags and entities don't count) starts at the right, by its first letter, as on the web. Null without a letter. */
    fun isRightToLeft(html: String): Boolean? {
        val text = html.take(FAR_ENOUGH)
        var i = 0
        while (i < text.length) {
            val c = text[i]
            if (c == '<') {
                val end = text.indexOf('>', i)
                if (end > 0) {
                    i = end + 1
                    continue
                }
            }
            if (c == '&') {
                val end = text.indexOf(';', i)
                if (end in i + 2..i + 10) {
                    i = end + 1
                    continue
                }
            }
            val code = text.codePointAt(i)
            if (Character.isLetter(code)) {
                return when (Character.getDirectionality(code)) {
                    Character.DIRECTIONALITY_RIGHT_TO_LEFT, Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC -> true
                    else -> false
                }
            }
            i += Character.charCount(code)
        }
        return null
    }
}
