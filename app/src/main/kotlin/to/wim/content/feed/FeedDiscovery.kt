package to.wim.content.feed

import java.net.IDN
import java.net.URI

/** Turns what the user typed into a feed address, and finds feeds linked from web pages. */
object FeedDiscovery {
    // Both read every character about once: a home page with an unclosed "<link", or a long word in one,
    // thousands of times would keep the phone busy for minutes, and every feed waiting for it.
    private val linkTag = Regex("""<link\b[^<>]*>""", RegexOption.IGNORE_CASE)
    private val attribute = Regex("""(?<![-a-zA-Z0-9_:.])([a-zA-Z_:][-a-zA-Z0-9_:.]*+)\s*+=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))""")
    private val feedTypes = setOf("application/rss+xml", "application/atom+xml", "application/rdf+xml", "application/xml", "text/xml")

    /** Paths that often hold a site's feed, tried when a page links to none. */
    val commonPaths = listOf("/feed", "/rss", "/feed.xml", "/rss.xml", "/atom.xml", "/index.xml")

    /**
     * A web address from user input: "example.com" becomes "https://example.com", feed:// and
     * http:// become https:// (Android blocks unencrypted connections). Null when it can't be
     * a web address.
     */
    fun normalizeUrl(input: String): String? {
        var text = input.trim()
        if (text.isEmpty() || text.any { it.isWhitespace() }) return null
        text =
            when {
                text.startsWith("feed:", ignoreCase = true) -> text.substring(5).removePrefix("//").let(::withScheme)
                else -> withScheme(text)
            }
        val parts = address.matchEntire(text) ?: return null
        val (user, name, port, rest) = parts.destructured
        // A domain in another script goes as browsers send it (bücher.example is xn--bcher-kva.example).
        if (name.any { it in MAPPED_AWAY }) return null
        val host = runCatching { IDN.toASCII(name, IDN.ALLOW_UNASSIGNED) }.getOrNull()?.takeIf { hostName.matches(it) } ?: return null
        if (!host.contains('.') && host != "localhost") return null
        // The port for http://, which every address loses here.
        val uri = "https://$user$host${port.takeUnless { it == ":80" }.orEmpty()}${escape(rest)}"
        return uri.takeIf { runCatching { URI(it) }.isSuccess }
    }

    /**
     * The address of a feed as browsers write it ("https://example.com/", never "https://Example.com"), so
     * the phone and the web keep the same one. [url] unchanged when it isn't a web address.
     */
    fun feedAddress(url: String): String = WebAddress.resolve(url, url) ?: url

    /**
     * What is the same for two addresses of the same feed, however they are written: apps before 6.20
     * kept some as they were typed. The same as the web app's `feedKey` (testdata/feed-addresses.txt).
     */
    fun feedKey(url: String): String =
        feedAddress(normalizeUrl(url) ?: url)
            .replace(encoded) { it.value.uppercase() }
            .replace(sometimesEncoded) { "%%%02X".format(java.util.Locale.ROOT, it.value[0].code) }

    private val encoded = Regex("%[0-9a-fA-F]{2}")

    /** What one app or browser writes as it is and another encodes. */
    private val sometimesEncoded = Regex("[\"'<>\\[\\\\\\]^`{|}]")

    private val address = Regex("""https://([^/?#@\\\s]*@)?([^/?#@:\\\s]+)(:\d{1,5})?([/?#].*)?""")

    /**
     * Java's older rules turn these into another name ("ß" into "ss"), which can be someone else's
     * site; a browser keeps them. Such a name can be added in its xn-- form.
     */
    internal const val MAPPED_AWAY = "\u00DF\u1E9E\u03C2\u200C\u200D"

    /** Underscores aren't allowed in host names, but some sites have them, and browsers open those. */
    private val hostName = Regex("""[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.?""")

    /** Characters an address can't hold, as browsers send them: "é" and "|" become %C3%A9 and %7C; what is encoded stays, and so do [ and ] after the "?". */
    internal fun escape(text: String): String =
        buildString {
            var i = 0
            var fragment = false
            var query = false
            while (i < text.length) {
                val code = text.codePointAt(i)
                val size = Character.charCount(code)
                val c = text[i]
                val encoded = c == '%' && i + 2 < text.length && text[i + 1].isHexDigit() && text[i + 2].isHexDigit()
                if (encoded || (size == 1 && (c.isAsciiLetterOrDigit() || c in ALLOWED || (query && c in "[]") || (c == '#' && !fragment)))) {
                    if (c == '#') fragment = true
                    if (c == '?') query = true
                    append(c)
                } else {
                    for (byte in text.substring(i, i + size).toByteArray()) append("%%%02X".format(java.util.Locale.ROOT, byte.toInt() and 0xFF))
                }
                i += size
            }
        }

    private fun Char.isHexDigit() = this in '0'..'9' || this in 'a'..'f' || this in 'A'..'F'

    private fun Char.isAsciiLetterOrDigit() = this in '0'..'9' || this in 'a'..'z' || this in 'A'..'Z'

    private const val ALLOWED = "-._~:/?@!\$&'()*+,;="

    private val SUBSTACK_NAME = Regex("^[a-z0-9-]+$")

    /**
     * The publication behind any Substack link, where its feed is found: a note, post or profile on
     * substack.com (`substack.com/@name/...`), an `open.substack.com/pub/name/...` link, or a post on
     * `name.substack.com` all give `https://name.substack.com/`. Null for any other address (a
     * publication on its own domain is found as it is).
     */
    fun substackPublication(url: String): String? {
        val uri = runCatching { URI(url) }.getOrNull() ?: return null
        val host = uri.host?.lowercase() ?: return null
        val segments = uri.path.orEmpty().split('/').filter { it.isNotEmpty() }
        val name =
            when {
                host == "substack.com" || host == "www.substack.com" -> segments.firstOrNull()?.takeIf { it.startsWith("@") }?.drop(1)
                host == "open.substack.com" -> segments.takeIf { it.firstOrNull() == "pub" }?.getOrNull(1)
                host.endsWith(".substack.com") -> host.removeSuffix(".substack.com").takeIf { !it.contains('.') }
                else -> null
            }?.lowercase()
        return name?.takeIf { SUBSTACK_NAME.matches(it) }?.let { "https://$it.substack.com/" }
    }

    /** Another scheme than http; not an address inside the address ("example.com/?u=https://…"). */
    private val otherScheme = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://")

    private fun withScheme(text: String): String =
        when {
            text.startsWith("https://", ignoreCase = true) -> "https://" + text.substring(8)
            text.startsWith("http://", ignoreCase = true) -> "https://" + text.substring(7)
            otherScheme.containsMatchIn(text) -> text
            else -> "https://$text"
        }

    /** Feed addresses a web page announces with `<link rel="alternate" type="application/rss+xml">`. */
    fun findFeedLinks(
        html: String,
        pageUrl: String,
    ): List<String> =
        linkTags(html)
            .mapNotNull { attributes ->
                val rel = attributes.rel()
                val type = attributes["type"].orEmpty().lowercase().substringBefore(';').trim()
                val href = attributes["href"].orEmpty()
                if ("alternate" in rel && type in feedTypes && href.isNotEmpty()) resolve(pageUrl, href) else null
            }.mapNotNull(::normalizeUrl)
            .distinct()

    /** The attributes of every `<link>` tag in a page (names in lower case, values decoded). */
    internal fun linkTags(html: String): List<Map<String, String>> =
        linkTag
            // Without comments, and a ">" in an attribute is part of it (`title="a > b"`), as in the web app.
            .hits(HtmlScan.withPlainAttributes(HtmlScan.withoutCommentsAndScripts(html)))
            .map { tag ->
                attribute.hits(tag.value).associate { m ->
                    val value = m.groupValues.subList(3, 6).firstOrNull { it.isNotEmpty() }.orEmpty()
                    m.groupValues[1].lowercase() to Html.decodeEntities(value.trim())
                }
            }.toList()

    internal fun Map<String, String>.rel(): List<String> = this["rel"].orEmpty().lowercase().split(Regex("""\s+"""))

    /** [commonPaths] on the page's site. */
    fun commonFeedUrls(pageUrl: String): List<String> {
        val uri = runCatching { URI(pageUrl) }.getOrNull() ?: return emptyList()
        val root = "${uri.scheme}://${uri.rawAuthority}"
        return commonPaths.map { root + it }
    }

    internal fun resolve(
        base: String,
        href: String,
    ): String? =
        runCatching {
            val target = escape(href.trim())
            // "?page=2" keeps the page's own path; URI.resolve drops its last part.
            if (target.startsWith("?")) base.substringBefore('#').substringBefore('?') + target else URI(base).resolve(URI(target)).toString()
        }.getOrNull()
}
