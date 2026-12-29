package to.wim.content.feed

import org.w3c.dom.Element
import to.wim.content.data.Library
import org.xml.sax.InputSource
import java.io.ByteArrayInputStream

/** OPML, the file format feed readers use to move subscriptions between apps. */
object Opml {
    data class Entry(
        val url: String,
        val title: String,
        /** The title of the folder the feed is in, or null. */
        val folder: String? = null,
    )

    /** Every feed in the file, folders included. Empty when the file isn't OPML. */
    fun parse(bytes: ByteArray): List<Entry> {
        // A character XML has no place for in one name makes the whole file unreadable: then without them.
        // So does an empty first line, or a "&" on its own in a name or an address.
        val readable = FeedParser.withoutFalseUtf16(bytes)
        val root = root(readable) ?: root(repaired(readable)) ?: return emptyList()
        if (!root.nodeName.equals("opml", ignoreCase = true)) return emptyList()
        val elements = root.getElementsByTagNameNS("*", "*")
        return (0 until elements.length)
            .map { elements.item(it) as Element }
            .filter { it.isOutline() }
            .mapNotNull { outline ->
                val url = FeedDiscovery.normalizeUrl(outline.named("xmlUrl"))?.let(FeedDiscovery::feedAddress) ?.takeIf { it.length <= Library.MAX_LINK_LENGTH } ?: return@mapNotNull null
                val title = outline.title()
                // The nearest enclosing outline without a feed address is the feed's folder.
                var parent = outline.parentNode as? Element
                while (parent != null && parent.isOutline() && parent.named("xmlUrl").isNotBlank()) {
                    parent = parent.parentNode as? Element
                }
                val folder = parent?.takeIf { it.isOutline() }?.title()?.ifBlank { null }
                Entry(url, title, folder)
            }.distinctBy { it.url }
    }

    private fun root(bytes: ByteArray): Element? = parseXml(InputSource(ByteArrayInputStream(FeedParser.withNumericEntities(bytes))))

    private fun repaired(bytes: ByteArray): ByteArray =
        XmlRepair
            .repaired(String(bytes, Charsets.ISO_8859_1).trimStart { it.code <= 32 })
            .toByteArray(Charsets.ISO_8859_1)

    /** Names may be in other capitals (OUTLINE, xmlurl), as in the web app. */
    private fun Element.isOutline(): Boolean = (localName ?: nodeName).equals("outline", ignoreCase = true)

    private fun Element.named(name: String): String =
        getAttribute(name).ifEmpty { (0 until attributes.length).map { attributes.item(it) }.firstOrNull { it.nodeName.equals(name, ignoreCase = true) }?.nodeValue.orEmpty() }

    fun write(
        title: String,
        entries: List<Entry>,
    ): String =
        XmlRepair.xmlText(buildString {
            append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
            append("<opml version=\"2.0\">\n")
            append("  <head>\n    <title>").append(Html.escape(title)).append("</title>\n  </head>\n")
            append("  <body>\n")
            for (entry in entries.filter { it.folder == null }) appendFeed(entry, "    ")
            for ((folder, inFolder) in entries.filter { it.folder != null }.groupBy { it.folder!! }) {
                val text = Html.escape(folder)
                append("    <outline text=\"").append(text).append("\" title=\"").append(text).append("\">\n")
                for (entry in inFolder) appendFeed(entry, "      ")
                append("    </outline>\n")
            }
            append("  </body>\n</opml>\n")
        })

    private fun StringBuilder.appendFeed(
        entry: Entry,
        indent: String,
    ) {
        val text = Html.escape(entry.title.ifBlank { entry.url })
        append(indent).append("<outline type=\"rss\" text=\"").append(text)
        append("\" title=\"").append(text)
        append("\" xmlUrl=\"").append(Html.escape(entry.url)).append("\"/>\n")
    }

    private fun Element.title(): String = named("title").ifBlank { named("text") }.trim().take(Library.MAX_NAME_LENGTH)
}
