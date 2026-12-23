package to.wim.content.feed

import to.wim.content.sync.Json
import java.nio.charset.Charset

/**
 * Finds the article in a web page and returns it as simple HTML, the way "reader view" in browsers
 * does. The work is done by the web app's extractor (`web/src/lib/articleExtractor.ts`, with
 * Defuddle), bundled into the app's assets as [ASSET] and run in a hidden WebView by
 * [WebArticleExtractor], so both apps show the same article. This object holds the plain parts
 * around it, so they run in unit tests.
 */
object ArticleExtractor {
    /** The bundled extractor in the app's assets, built by `npm run build:android` in `web/`. */
    const val ASSET = "article-extractor.js"

    /** The JavaScript that asks the extractor for the article of [html], downloaded from [pageUrl]. */
    fun script(
        html: String,
        pageUrl: String,
    ): String = "extractArticle(${Json.write(html)}, ${Json.write(pageUrl)})"

    /** The article in what the WebView gives back for [script] (its result as JSON), or null when there is none. */
    fun result(json: String?): String? =
        runCatching { Json.parse(json ?: "null") as? String }.getOrNull()?.takeIf { it.isNotBlank() }

    /** The charset in a Content-Type header, or null. */
    fun charsetOf(contentType: String?): String? =
        contentType?.let { Regex("""charset\s*=\s*["']?([A-Za-z0-9._:-]+)""", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1) }

    /**
     * The text of a downloaded page, as browsers read it: a UTF-8 mark at its start decides, then the
     * charset the server names, then the one its <meta> declares; UTF-8 otherwise.
     */
    fun decode(
        bytes: ByteArray,
        served: String? = null,
    ): String {
        if (bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()) {
            return String(bytes, 3, bytes.size - 3, Charsets.UTF_8)
        }
        val head = String(bytes, 0, minOf(bytes.size, 4096), Charsets.ISO_8859_1)
        val declared = Regex("""<meta[^>]+charset\s*=\s*["']?([A-Za-z0-9._-]+)""", RegexOption.IGNORE_CASE).find(head)?.groupValues?.get(1)
        // Readable here and still saying UTF-16: it was saved as something else than it says.
        val named = listOfNotNull(served, declared?.takeUnless { it.startsWith("utf-16", ignoreCase = true) }).mapNotNull { runCatching { asBrowsersRead(charset(it)) }.getOrNull() }
        // Called UTF-8 while it isn't: a page that names another charset knows better.
        val charset = named.firstOrNull() ?: Charsets.UTF_8
        val other = named.firstOrNull { it != Charsets.UTF_8 }
        return String(bytes, if (charset == Charsets.UTF_8 && other != null && !mostlyUtf8(bytes)) other else charset)
    }

    private val windows1252 = charset("windows-1252")

    /** Browsers read latin1 and ASCII as Windows' own version of them, which has the curly quotes and dashes. */
    private fun asBrowsersRead(charset: Charset): Charset =
        if (charset == Charsets.ISO_8859_1 || charset == Charsets.US_ASCII) windows1252 else charset

    /** Whether the letters beyond ASCII are UTF-8 but for a broken one here and there. */
    private fun mostlyUtf8(bytes: ByteArray): Boolean {
        val text = String(bytes, Charsets.UTF_8)
        val broken = text.count { it == '\uFFFD' }
        return broken == 0 || broken < text.count { it >= '\u0080' } - broken
    }
}
