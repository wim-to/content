package to.wim.content.feed

import java.nio.charset.Charset

/**
 * Charsets as browsers read them (https://encoding.spec.whatwg.org/#names-and-labels): some names stand
 * for the larger set that Windows has under it, with letters and quotes that Java doesn't know in them.
 */
object BrowserCharsets {
    private val larger =
        mapOf(
            "windows-1252" to listOf("iso-8859-1", "us-ascii"),
            "windows-1254" to listOf("iso-8859-9"),
            "windows-874" to listOf("tis-620", "iso-8859-11"),
            "gb18030" to listOf("gb2312", "gbk"),
            "windows-31j" to listOf("shift_jis"),
            "ms949" to listOf("euc-kr"),
        ).flatMap { (windows, names) -> names.mapNotNull { name -> find(name)?.let { it to (find(windows) ?: it) } } }.toMap()

    private fun find(name: String): Charset? = runCatching { Charset.forName(name) }.getOrNull()

    /** The charset a page or feed called [name] is in, or null when there is none by that name. */
    fun of(name: String): Charset? = find(name)?.let(::of)

    fun of(charset: Charset): Charset = larger[charset] ?: charset
}
