package to.wim.content.feed

import java.net.IDN

/**
 * Addresses written the way browsers write them (the web app's `new URL(href, base)`): the same
 * article then has the same address, so the same id and the same place in Saved, on the phone and on
 * the web. java.net.URI refuses spaces and leaves accents as they are. Checked against the web app
 * with testdata/addresses.txt.
 */
object WebAddress {
    private val scheme = Regex("""^([a-zA-Z][a-zA-Z0-9+.-]*):""")
    private val webScheme = Regex("""^https?$""", RegexOption.IGNORE_CASE)

    private class Parts(
        val scheme: String,
        val authority: String,
        val path: String,
        val query: String?,
    )

    /** The http(s) address [href] stands for on the page [base], or null when it isn't one. */
    fun resolve(
        base: String,
        href: String,
    ): String? {
        val link = href.trim { it <= ' ' }.filterNot { it == '\t' || it == '\n' || it == '\r' }
        val own = scheme.find(link)?.groupValues?.get(1)
        if (own != null && !webScheme.matches(own)) return null
        val from = parts(base)
        if (own != null) {
            val rest = link.substring(own.length + 1)
            // "https:page" without slashes is a page of the base when that has the same scheme.
            if (rest.startsWith("/") || rest.startsWith("\\") || !own.equals(from?.scheme, ignoreCase = true)) return absolute(own.lowercase(), rest)
            return from?.let { relative(it, rest) }
        }
        return from?.let { relative(it, link) }
    }

    private fun parts(url: String): Parts? {
        val address = absoluteOf(url) ?: return null
        val name = address.substringBefore("://")
        val rest = address.substring(name.length + 3).substringBefore('#')
        val authority = rest.takeWhile { it != '/' && it != '?' }
        val after = rest.substring(authority.length)
        return Parts(name, authority, after.substringBefore('?'), if ('?' in after) after.substringAfter('?') else null)
    }

    private fun absoluteOf(url: String): String? {
        val link = url.trim { it <= ' ' }
        val own = scheme.find(link)?.groupValues?.get(1)?.takeIf(webScheme::matches) ?: return null
        return absolute(own.lowercase(), link.substring(own.length + 1))
    }

    private fun absolute(
        scheme: String,
        rest: String,
    ): String? {
        val start = rest.trimStart('/', '\\')
        val end = start.indexOfAny(charArrayOf('/', '\\', '?', '#')).let { if (it < 0) start.length else it }
        val authority = authority(scheme, start.substring(0, end)) ?: return null
        return "$scheme://$authority" + tail("", start.substring(end))
    }

    private fun relative(
        base: Parts,
        link: String,
    ): String? {
        val slashed = link.substringBefore('?').substringBefore('#').replace('\\', '/')
        if (slashed.startsWith("//")) return absolute(base.scheme, link)
        val site = "${base.scheme}://${base.authority}"
        return when {
            slashed.startsWith("/") -> site + tail("", link)
            slashed.isNotEmpty() -> site + tail(base.path.substringBeforeLast('/') + "/", link)
            link.startsWith("?") -> site + base.path + tail(null, link)
            else -> site + base.path + base.query?.let { "?$it" }.orEmpty() + tail(null, link)
        }
    }

    /** The host in small letters and ASCII, without the scheme's own port. */
    private fun authority(
        scheme: String,
        raw: String,
    ): String? {
        val user = raw.substringBeforeLast('@', "").let { if (it.isEmpty()) "" else "$it@" }
        val address = raw.substringAfterLast('@')
        val port = Regex(""":(\d*)$""").find(address)?.takeIf { !address.endsWith("]") }
        val host = address.substring(0, port?.range?.first ?: address.length)
        val ascii =
            when {
                host.all { it.code < 128 } -> host.lowercase()
                host.any { it in FeedDiscovery.MAPPED_AWAY } -> null
                else -> runCatching { IDN.toASCII(host.lowercase(), IDN.ALLOW_UNASSIGNED).lowercase() }.getOrNull()
            }
        if (ascii.isNullOrEmpty() || ascii.any { it in " <>^|%" }) return null
        val number = port?.groupValues?.get(1)?.toIntOrNull()
        val shown = if (number == null || number == (if (scheme == "https") 443 else 80)) "" else ":$number"
        return user + ascii + shown
    }

    /** Path (after [folder]; null: there is none), query and #part of [link], as an address writes them. */
    private fun tail(
        folder: String?,
        link: String,
    ): String {
        val beforePart = link.substringBefore('#')
        val path = beforePart.substringBefore('?')
        return buildString {
            if (folder != null) append(withoutDots(folder + encode(path.replace('\\', '/'), PATH)))
            if ('?' in beforePart) append('?').append(encode(beforePart.substringAfter('?'), QUERY))
            if ('#' in link) append('#').append(encode(link.substringAfter('#'), PART))
        }
    }

    private fun withoutDots(path: String): String {
        val segments = path.removePrefix("/").split('/')
        val out = ArrayList<String>()
        segments.forEachIndexed { i, segment ->
            val last = i == segments.lastIndex
            when (segment.lowercase().replace("%2e", ".")) {
                "." -> if (last) out += ""
                ".." -> {
                    out.removeLastOrNull()
                    if (last) out += ""
                }
                else -> out += segment
            }
        }
        return "/" + out.joinToString("/")
    }

    private fun encode(
        text: String,
        unsafe: String,
    ): String =
        buildString(text.length) {
            for (byte in text.toByteArray(Charsets.UTF_8)) {
                val c = byte.toInt() and 0xFF
                if (c in 0x21..0x7E && c.toChar() !in unsafe) append(c.toChar()) else append('%').append("0123456789ABCDEF"[c shr 4]).append("0123456789ABCDEF"[c and 15])
            }
        }

    // What an address can't hold as it is, per part (https://url.spec.whatwg.org/#percent-encoded-bytes).
    private const val PATH = "\"<>`{}^"
    private const val QUERY = "\"<>'"
    private const val PART = "\"<>`"
}
