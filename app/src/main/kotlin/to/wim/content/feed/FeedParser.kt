package to.wim.content.feed

import org.w3c.dom.Element
import org.w3c.dom.Node
import org.xml.sax.ErrorHandler
import org.xml.sax.InputSource
import org.xml.sax.SAXParseException
import java.io.ByteArrayInputStream
import java.io.StringReader
import java.nio.ByteBuffer
import java.nio.charset.Charset
import javax.xml.parsers.DocumentBuilder
import javax.xml.parsers.DocumentBuilderFactory
import javax.xml.parsers.ParserConfigurationException

/** A downloaded feed, ready to merge into the library. */
data class ParsedFeed(
    val title: String,
    val siteUrl: String?,
    val items: List<ParsedItem>,
    /** The page after this one (Atom's rel="next"), when the feed says it has one. */
    val nextUrl: String? = null,
)

data class ParsedItem(
    val id: String,
    val title: String,
    val link: String?,
    val author: String?,
    val html: String,
    val publishedAt: Long?,
    /** The article's picture, shown as list thumbnail and reader hero image. */
    val imageUrl: String? = null,
    /** The author's website (Atom's author uri): a newsletter's sender, whose icon the apps show. */
    val authorUrl: String? = null,
)

/** The document is not an RSS or Atom feed (for example a web page). */
class NotAFeedException(message: String) : Exception(message)

/**
 * Reads RSS 2.0 (and 0.9x), RSS 1.0 (RDF) and Atom feeds. Uses the platform's XML parser, which
 * exists on Android and on the JVM, so it is unit tested without a device.
 */
object FeedParser {
    private const val ATOM_NS = "http://www.w3.org/2005/Atom"
    private const val RSS1_NS = "http://purl.org/rss/1.0/"
    private const val CONTENT_NS = "http://purl.org/rss/1.0/modules/content/"
    private const val DC_NS = "http://purl.org/dc/elements/1.1/"
    private const val XHTML_NS = "http://www.w3.org/1999/xhtml"
    private const val MEDIA_NS = "http://search.yahoo.com/mrss/"
    private const val ITUNES_NS = "http://www.itunes.com/dtds/podcast-1.0.dtd"

    /** Namespaces of plain RSS elements: none, or RSS 1.0's. */
    private val rssNamespaces = setOf(null, "", RSS1_NS)

    /** And what the feed itself is in. */
    private fun rssNamespacesOf(root: Element): Set<String?> = if (root.prefix.isNullOrEmpty()) rssNamespaces + root.namespaceURI else rssNamespaces

    private val atomNamespaces = setOf(ATOM_NS, "http://purl.org/atom/ns#", null, "")

    /**
     * Parses [bytes] downloaded from [baseUrl] (used to resolve relative links). [served]: the
     * charset the server names, which counts before the one in the file, as in the web app.
     *
     * @throws NotAFeedException when the bytes are not a feed.
     */
    fun parse(
        bytes: ByteArray,
        baseUrl: String,
        served: String? = null,
    ): ParsedFeed {
        val root = parseXml(withoutFalseUtf16(bytes), served) ?: throw NotAFeedException("Not XML")
        return try {
            when (root.localName ?: root.nodeName) {
                "rss", "RDF" -> parseRss(root.child("channel", rssNamespacesOf(root)) ?: root, root, baseUrl)
                "feed" -> parseAtom(root, baseUrl)
                else -> throw NotAFeedException("Unknown root element ${root.nodeName}")
            }
        } catch (_: StackOverflowError) {
            // Thousands of elements inside each other: no feed, and it may not stop the other feeds.
            throw NotAFeedException("Nested too deeply")
        }
    }

    private fun parseXml(
        bytes: ByteArray,
        served: String?,
    ): Element? {
        val trimmed = withNumericEntities(trimLeadingWhitespace(bytes))
        val source = InputSource(ByteArrayInputStream(trimmed))
        (servedCharset(bytes, served) ?: declaredLarger(bytes))?.let { source.encoding = it }
        // Hand-made feeds sometimes only parse as text, without the encoding they declare.
        parseXml(source)?.let { return it }
        val text = withoutDeclaration(trimmed, source.encoding)
        val root = parseText(text)
        // A web page, which is no feed however it is repaired.
        if (root != null || XmlRepair.onlyFeed(text) == null) return root
        val repaired = XmlRepair.repaired(text)
        return parseText(repaired) ?: XmlRepair.onlyFeed(repaired)?.let(::parseText)
    }

    private fun parseText(text: String): Element? = parseXml(InputSource(StringReader(text)))

    /** A declaration that can be read as it is and still says UTF-16: it was saved as something else than it says, mostly UTF-8. */
    internal fun withoutFalseUtf16(bytes: ByteArray): ByteArray {
        val head = String(bytes, 0, minOf(bytes.size, 200), Charsets.ISO_8859_1)
        val said = FALSE_UTF16.find(head)?.groups?.get(1)?.range ?: return bytes
        return bytes.copyOfRange(0, said.first) + "utf-8".toByteArray() + bytes.copyOfRange(said.last + 1, bytes.size)
    }

    private val FALSE_UTF16 = Regex("""^[^<]*<\?xml[^>]*encoding\s*=\s*["'](utf-16(?:le|be)?)["']""", RegexOption.IGNORE_CASE)

    /** The charset the server names, when Java has it; the mark a UTF-8 or UTF-16 text begins with says more. */
    private fun servedCharset(
        bytes: ByteArray,
        served: String?,
    ): String? {
        val charset = served?.takeIf { !hasMark(bytes) && runCatching { Charset.isSupported(it) }.getOrDefault(false) } ?: return null
        // Called UTF-8 while it isn't: a file that names another charset knows better.
        if (charset.equals("utf-8", ignoreCase = true) && declaredCharset(bytes) != Charsets.UTF_8 && !isUtf8(bytes)) return null
        if (charset.lowercase() !in WESTERN) return BrowserCharsets.of(charset)?.name() ?: charset
        // What many servers say of everything. A file that says it is UTF-8, and is, knows better.
        if (declaredCharset(bytes) == Charsets.UTF_8 && isUtf8(bytes)) return null
        // Browsers read these as windows-1252, which has the curly quotes.
        return "windows-1252"
    }

    /** "windows-1252" for a file that calls itself ISO-8859-1, and the like: browsers read it so, or its curly quotes are lost. */
    private fun declaredLarger(bytes: ByteArray): String? {
        val declared = declaredCharset(bytes)
        return BrowserCharsets.of(declared).takeIf { it != declared && !hasMark(bytes) }?.name()
    }

    /** Whether the text begins with the mark of UTF-8 or UTF-16. */
    private fun hasMark(bytes: ByteArray): Boolean {
        val mark = bytes.take(3).joinToString("") { "%02x".format(it) }
        return mark == "efbbbf" || mark.startsWith("fffe") || mark.startsWith("feff")
    }

    private val WESTERN = setOf("iso-8859-1", "iso8859-1", "latin1", "us-ascii", "ascii", "windows-1252", "cp1252")

    private fun isUtf8(bytes: ByteArray): Boolean = runCatching { Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)) }.isSuccess

    private fun withoutDeclaration(
        bytes: ByteArray,
        served: String?,
    ): String {
        val charset = served?.let { runCatching { Charset.forName(it) }.getOrNull() } ?: declaredCharset(bytes)
        return replaceHtmlEntities(String(bytes, charset)).replaceFirst(Regex("""^<\?xml[^>]*\?>"""), "")
    }

    /**
     * [bytes] with the named entities of HTML (&eacute; &mdash; …) as numbers. XML doesn't know them,
     * and Android's parser drops what it doesn't know without a word: "Expos&eacute;" became "Expos".
     * So it happens before parsing. Entities are plain ASCII, so the text keeps its own encoding.
     */
    internal fun withNumericEntities(bytes: ByteArray): ByteArray {
        val text = String(bytes, Charsets.ISO_8859_1)
        val fixed = replaceHtmlEntities(text)
        return if (fixed == text) bytes else fixed.toByteArray(Charsets.ISO_8859_1)
    }

    private val declaredEntity = Regex("""<!ENTITY\s+([^\s%"'>]+)\s""")

    /**
     * Replaces HTML-only named entities with numeric references, which XML always accepts. Text in
     * CDATA and comments stays, and so do entities the document declares itself.
     */
    internal fun replaceHtmlEntities(text: String): String {
        if ('&' !in text) return text
        val own = xmlEntities + if ("<!ENTITY" in text) declaredEntity.findAll(text).map { it.groupValues[1] } else emptySequence()
        val out = StringBuilder(text.length)
        var copied = 0
        var from = 0
        // By hand: escaped HTML has an entity at every tag, and a pattern would start again at each (Hits.kt).
        while (from < text.length) {
            val c = text[from]
            val closing = if (c != '<') null else if (text.startsWith("<!--", from)) "-->" else if (text.startsWith("<![CDATA[", from)) "]]>" else null
            if (closing != null) {
                val end = text.indexOf(closing, from + 4)
                if (end < 0) break
                from = end + 3
                continue
            }
            if (c == '&') {
                val name = entityName(text, from + 1)
                if (name != null) {
                    val after = from + name.length + 2
                    if (name !in own) {
                        out.append(text, copied, from).append(Html.namedEntities[name]?.let { "&#$it;" } ?: "&amp;$name;")
                        copied = after
                    }
                    from = after
                    continue
                }
            }
            from++
        }
        return out.append(text, copied, text.length).toString()
    }

    /** The entity's name that starts at [from] and ends in ";", or null when none does. */
    private fun entityName(
        text: String,
        from: Int,
    ): String? {
        var end = from
        while (end < text.length && end - from <= 32 && (text[end] in 'a'..'z' || text[end] in 'A'..'Z' || (end > from && text[end] in '0'..'9'))) end++
        return if (end - from in 2..32 && end < text.length && text[end] == ';') text.substring(from, end) else null
    }

    private val xmlEntities = setOf("amp", "lt", "gt", "quot", "apos")

    private fun declaredCharset(bytes: ByteArray): Charset {
        val head = String(bytes, 0, minOf(bytes.size, 200), Charsets.ISO_8859_1)
        val name = Regex("""encoding\s*=\s*["']([A-Za-z0-9._-]+)["']""").find(head)?.groupValues?.get(1)
        return runCatching { Charset.forName(name ?: "UTF-8") }.getOrDefault(Charsets.UTF_8)
    }

    private fun trimLeadingWhitespace(bytes: ByteArray): ByteArray {
        var start = 0
        // UTF-8 byte order mark.
        if (bytes.size >= 3 && bytes[0] == 0xEF.toByte() && bytes[1] == 0xBB.toByte() && bytes[2] == 0xBF.toByte()) start = 3
        while (start < bytes.size && bytes[start].toInt().toChar() in " \t\r\n") start++
        return if (start == 0) bytes else bytes.copyOfRange(start, bytes.size)
    }

    private fun parseRss(
        channel: Element,
        root: Element,
        baseUrl: String,
    ): ParsedFeed {
        // Old feeds name a namespace of their own for all of it (http://backend.userland.com/rss2).
        val rssNamespaces = rssNamespacesOf(root)
        val siteUrl = channel.childText("link", rssNamespaces)?.let { webLink(baseUrl, it) }
        val linkBase = siteUrl ?: baseUrl
        // RSS 2.0 puts items inside the channel, RSS 1.0 next to it.
        val itemElements = channel.children("item", rssNamespaces).ifEmpty { root.children("item", rssNamespaces) }
        val items =
            itemElements.map { item ->
                val guidElement = item.child("guid", rssNamespaces)
                val guid = guidElement?.textContent?.let(XmlRepair::xmlText)?.trim()?.takeIf { it.isNotEmpty() }
                val guidIsLink = guidElement?.getAttribute("isPermaLink")?.equals("false", ignoreCase = true) != true
                val link =
                    item.childText("link", rssNamespaces)?.let { webLink(linkBase, it) }
                        ?: guid?.takeIf { guidIsLink && it.startsWith("http") }
                val description = item.childText("description", rssNamespaces).orEmpty()
                val content = item.childText("encoded", setOf(CONTENT_NS)).orEmpty()
                val html = if (content.length > description.length) content else description
                val title = item.childText("title", rssNamespaces)?.let(Html::toPlainText).orEmpty()
                val date = FeedDates.parse(item.childText("pubDate", rssNamespaces) ?: item.childText("date", setOf(DC_NS)))
                ParsedItem(
                    id = guid ?: link ?: fallbackId(title, date, html),
                    title = title.ifEmpty { Html.snippet(html, 80) },
                    link = link,
                    author =
                        (item.childText("creator", setOf(DC_NS)) ?: item.childText("author", rssNamespaces))
                            ?.let(Html::toPlainText)
                            ?.let(::authorName)
                            ?.ifEmpty { null },
                    html = if (html.isEmpty()) otherText(item) else asHtml(html),
                    publishedAt = date,
                    imageUrl = itemImage(item, html, link ?: linkBase),
                )
            }
        return ParsedFeed(
            title = channel.childText("title", rssNamespaces)?.let(Html::toPlainText).orEmpty(),
            siteUrl = siteUrl,
            items = items,
        )
    }

    /** What an item without a text of its own says elsewhere: a video's description (YouTube), or a podcast's. */
    private fun otherText(item: Element): String {
        val media = setOf<String?>(MEDIA_NS)
        val text = item.child("group", media)?.childText("description", media) ?: item.childText("description", media) ?: item.childText("summary", setOf(ITUNES_NS)) ?: return ""
        // The player above its description.
        val video = item.childText("videoId", setOf(YOUTUBE_NS))?.takeIf { youTubeId.matches(it) }
        val player = video?.let { """<iframe src="https://www.youtube.com/embed/$it"></iframe>""" }.orEmpty()
        return player + if (anyTag.containsMatchIn(text)) text else paragraphs(text)
    }

    private const val YOUTUBE_NS = "http://www.youtube.com/xml/schemas/2015"
    private val youTubeId = Regex("""[\w-]{5,20}""")

    /** A text written without HTML, with blank lines between its paragraphs. */
    private fun asHtml(text: String): String =
        if (blankLines.containsMatchIn(text.trim()) && !anyTag.containsMatchIn(text) && !anyEntity.containsMatchIn(text)) paragraphs(text) else text

    private fun paragraphs(text: String): String =
        text.split(blankLines).filter { it.isNotBlank() }.joinToString("") { "<p>" + Html.escape(it.trim()).replace("\r", "").replace("\n", "<br>") + "</p>" }

    /** A real tag: an address between < and > isn't one. */
    private val anyTag = Regex("""<!--|</?(?:p|br|a|div|span|ul|ol|li|dl|dt|dd|b|i|u|s|strong|em|small|big|sub|sup|del|ins|strike|mark|cite|q|abbr|time|kbd|var|tt|img|picture|h[1-6]|hr|pre|code|table|tr|td|blockquote|figure|figcaption|details|summary|iframe|embed|object|video|audio|font|center|section|article|main|aside|header|footer|style|script)(?:\s[^<>]*)?/?>""", RegexOption.IGNORE_CASE)
    private val anyEntity = Regex("""&(?:#\w+|\w+);""")
    private val blankLines = Regex("""\n\s*\n""")

    private fun parseAtom(
        feed: Element,
        baseUrl: String,
    ): ParsedFeed {
        val feedBase = xmlBase(feed, baseUrl)
        val feedAuthor = feed.child("author", atomNamespaces)?.childText("name", atomNamespaces)
        val items =
            feed.children("entry", atomNamespaces).map { entry ->
                val entryBase = xmlBase(entry, feedBase)
                val link = alternateLink(entry)?.let { webLink(entryBase, it) }
                val content = entry.child("content", atomNamespaces)?.let(::atomText).orEmpty()
                val summary = entry.child("summary", atomNamespaces)?.let(::atomText).orEmpty()
                val html = content.ifEmpty { summary }
                val title = entry.child("title", atomNamespaces)?.let(::atomText)?.let(Html::toPlainText).orEmpty()
                val date =
                    FeedDates.parse(
                        entry.childText("published", atomNamespaces)
                            ?: entry.childText("updated", atomNamespaces)
                            ?: entry.childText("issued", atomNamespaces),
                    )
                ParsedItem(
                    id = entry.childText("id", atomNamespaces) ?: link ?: fallbackId(title, date, html),
                    title = title.ifEmpty { Html.snippet(html, 80) },
                    link = link,
                    author = entry.child("author", atomNamespaces)?.childText("name", atomNamespaces) ?: feedAuthor,
                    html = if (html.isEmpty()) otherText(entry) else asHtml(html),
                    publishedAt = date,
                    imageUrl = itemImage(entry, html, link ?: entryBase),
                    authorUrl = entry.child("author", atomNamespaces)?.childText("uri", atomNamespaces),
                )
            }
        return ParsedFeed(
            title = feed.child("title", atomNamespaces)?.let(::atomText)?.let(Html::toPlainText).orEmpty(),
            siteUrl = alternateLink(feed)?.let { webLink(feedBase, it) },
            items = items,
            nextUrl =
                feed
                    .children("link", atomNamespaces)
                    .firstOrNull { it.getAttribute("rel") == "next" }
                    ?.getAttribute("href")
                    ?.takeIf { it.isNotBlank() }
                    ?.let { webLink(feedBase, it) },
        )
    }

    /**
     * The item's picture: Media RSS (media:content, media:thumbnail, also inside media:group), an
     * image enclosure, an iTunes image, or else the first picture in its text.
     */
    private fun itemImage(
        item: Element,
        html: String,
        base: String,
    ): String? {
        val media = item.children("group", setOf(MEDIA_NS)).flatMap { it.childElements() } + item.childElements()
        val (small, candidates) =
            media.filter { it.namespaceURI == MEDIA_NS && (it.localName == "content" || it.localName == "thumbnail") }
                .filter { el ->
                    el.localName == "thumbnail" ||
                        el.getAttribute("medium") == "image" ||
                        el.getAttribute("type").startsWith("image/") ||
                        IMAGE_FILE.containsMatchIn(el.getAttribute("url"))
                }
                .sortedByDescending { it.getAttribute("width").toIntOrNull() ?: 0 }
                // Blogger's 72 pixels, GitHub's portrait of who released it: only when there is nothing else. 0 says nothing.
                .partition { (it.getAttribute("width").toIntOrNull() ?: 0) in 1 until SMALLEST_PICTURE }
                // One of a pixel or two only counts who opened it.
                .let { (small, large) -> small.filter { it.getAttribute("width").toInt() > 2 } to large }
                .let { (small, large) -> small.map { it.getAttribute("url") } to large.map { it.getAttribute("url") } }
        val others =
                item.childElements()
                    .filter { (it.localName == "enclosure" || (it.localName == "link" && it.getAttribute("rel") == "enclosure")) }
                    .filter { it.getAttribute("type").startsWith("image/") || IMAGE_FILE.containsMatchIn(it.getAttribute("url") + it.getAttribute("href")) }
                    .map { it.getAttribute("url").ifEmpty { it.getAttribute("href") } } +
                item.children("image", setOf(ITUNES_NS)).map { it.getAttribute("href") }
        return (candidates + others).firstNotNullOfOrNull { ArticleBlocks.loadable(it, base) }
            ?: ArticleBlocks.firstImage(html, base)
            ?: small.firstNotNullOfOrNull { ArticleBlocks.loadable(it, base) }
    }

    /** A picture that says it is less wide than this is an article's own only when it has no other. */
    private const val SMALLEST_PICTURE = 100

    private val IMAGE_FILE = Regex("""\.(jpe?g|png|webp|gif|avif)(\?|$)""", RegexOption.IGNORE_CASE)

    private fun Element.childElements(): List<Element> {
        val nodes = childNodes
        return (0 until nodes.length).mapNotNull { nodes.item(it) as? Element }
    }

    /** The text of an Atom text construct (type text, html or xhtml), as HTML. */
    private fun atomText(element: Element): String = XmlRepair.xmlText(rawAtomText(element))

    private fun rawAtomText(element: Element): String =
        when (element.getAttribute("type").lowercase()) {
            "xhtml" -> {
                val div = element.child("div", setOf(XHTML_NS, null, ""))
                (div ?: element).childNodes.let { nodes ->
                    buildString { for (i in 0 until nodes.length) serialize(nodes.item(i), this) }
                }.trim()
            }

            "html", "text/html" -> element.textContent.trim()

            else -> Html.escape(element.textContent.trim()).replace("\n", "<br>")
        }

    private fun alternateLink(element: Element): String? {
        val links = element.children("link", atomNamespaces)
        val alternate =
            links.firstOrNull { it.getAttribute("rel").let { rel -> rel.isEmpty() || rel == "alternate" } && it.hasAttribute("href") }
        return alternate?.getAttribute("href")?.trim()?.takeIf { it.isNotEmpty() }
    }

    private fun xmlBase(
        element: Element,
        parentBase: String,
    ): String {
        val base = element.getAttributeNS("http://www.w3.org/XML/1998/namespace", "base")
        return if (base.isNullOrBlank()) parentBase else WebAddress.resolve(parentBase, base) ?: parentBase
    }

    /** The web address of a link in the feed, written as in the web app; null for anything else (mailto:). */
    private fun webLink(
        base: String,
        href: String,
    ): String? = WebAddress.resolve(base, href) ?: href.trim().takeIf { it.startsWith("http://", ignoreCase = true) || it.startsWith("https://", ignoreCase = true) }

    private fun fallbackId(
        title: String,
        date: Long?,
        html: String,
    ): String = "hash:" + (title + "|" + date + "|" + html.take(500)).hashCode().toUInt().toString(16)

    /** Writes an XHTML DOM node back out as HTML. */
    private fun serialize(
        node: Node,
        out: StringBuilder,
    ) {
        when (node.nodeType) {
            Node.TEXT_NODE, Node.CDATA_SECTION_NODE -> out.append(Html.escape(node.nodeValue))

            Node.ELEMENT_NODE -> {
                val name = node.localName ?: node.nodeName
                out.append('<').append(name)
                val attributes = node.attributes
                for (i in 0 until attributes.length) {
                    val attribute = attributes.item(i)
                    val attributeName = attribute.localName ?: attribute.nodeName
                    if (attribute.nodeName.startsWith("xmlns")) continue
                    out.append(' ').append(attributeName).append("=\"").append(Html.escape(attribute.nodeValue)).append('"')
                }
                out.append('>')
                if (name in EMPTY) return
                val children = node.childNodes
                for (i in 0 until children.length) serialize(children.item(i), out)
                out.append("</").append(name).append('>')
            }
        }
    }

    /** Never hold anything: "</br>" is read as one more line break. */
    private val EMPTY = setOf("area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr")

    /** RSS's own way to write an author: "ann@site.example (Ann)". The name is what readers want. */
    private fun authorName(author: String): String {
        val open = author.indexOf('(')
        if (open < 0 || !author.endsWith(')')) return author
        // Not with one pattern: a few thousand brackets kept that busy for minutes, and every other feed waiting.
        val address = author.substring(0, open).trimEnd()
        if (address.indexOf('@') !in 1 until address.length - 1 || address.any { it.isWhitespace() }) return author
        var depth = 0
        for (i in open until author.length) {
            when (author[i]) {
                '(' -> depth++
                // Closed before the end: more than a name in brackets.
                ')' -> if (--depth == 0 && i < author.length - 1) return author
            }
        }
        val name = author.substring(open + 1, author.length - 1)
        return if (name.any { !it.isWhitespace() && it != '(' && it != ')' }) name else author
    }

    private fun Element.children(
        localName: String,
        namespaces: Set<String?>,
    ): List<Element> {
        val result = mutableListOf<Element>()
        val nodes = childNodes
        for (i in 0 until nodes.length) {
            val node = nodes.item(i)
            if (node is Element && (node.localName ?: node.nodeName) == localName && node.namespaceURI in namespaces) {
                result += node
            }
        }
        return result
    }

    private fun Element.child(
        localName: String,
        namespaces: Set<String?>,
    ): Element? = children(localName, namespaces).firstOrNull()

    private fun Element.childText(
        localName: String,
        namespaces: Set<String?>,
    ): String? =
        child(localName, namespaces)
            // Android's parser lets control characters through, which the web app's doesn't.
            ?.textContent
            ?.let(XmlRepair::xmlText)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
}

/**
 * The document's root element, or null when it isn't XML. Android's parser also throws DOMException
 * (text after the last tag) and others: whatever it trips over, the file just isn't readable.
 */
internal fun parseXml(source: InputSource): Element? =
    try {
        xmlDocumentBuilder().parse(source).documentElement
    } catch (_: Exception) {
        null
    } catch (_: StackOverflowError) {
        null
    }

/**
 * A namespace-aware XML parser that never reads files or URLs named in the document and keeps
 * quiet about recoverable errors. Not every platform parser supports every safety feature, so
 * each one is optional.
 */
internal fun xmlDocumentBuilder(): DocumentBuilder =
    DocumentBuilderFactory
        .newInstance()
        .apply {
            isNamespaceAware = true
            isExpandEntityReferences = false
            isCoalescing = true
            listOf(
                "http://xml.org/sax/features/external-general-entities",
                "http://xml.org/sax/features/external-parameter-entities",
                "http://apache.org/xml/features/nonvalidating/load-external-dtd",
            ).forEach { feature ->
                try {
                    setFeature(feature, false)
                } catch (_: ParserConfigurationException) {
                    // Not supported here.
                }
            }
        }.newDocumentBuilder()
        .apply { setErrorHandler(QuietErrorHandler) }

/** Fails on fatal errors without printing warnings to the log. */
private object QuietErrorHandler : ErrorHandler {
    override fun warning(exception: SAXParseException) = Unit

    override fun error(exception: SAXParseException) = Unit

    override fun fatalError(exception: SAXParseException): Unit = throw exception
}
