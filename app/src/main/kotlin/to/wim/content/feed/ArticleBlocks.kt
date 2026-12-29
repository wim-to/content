package to.wim.content.feed

/** One piece of an article as the reader shows it. */
sealed interface ArticleBlock {
    /** A paragraph with simple formatting (links, bold, italics, line breaks), as cleaned HTML. */
    data class Text(val html: String) : ArticleBlock

    /** A heading inside the article, h1 to h6. */
    data class Heading(
        val level: Int,
        val html: String,
    ) : ArticleBlock

    /** A quote, one or more paragraphs. */
    data class Quote(val paragraphs: List<String>) : ArticleBlock

    /** Preformatted text (code), with its line breaks. */
    data class Code(val text: String) : ArticleBlock

    /** A list; nested lists are items with a larger [ListItem.depth]. */
    data class ListBlock(val items: List<ListItem>) : ArticleBlock

    /** One paragraph of a list item; [marker] is "•", "1." and so on, or empty for its later paragraphs. */
    data class ListItem(
        val html: String,
        val marker: String,
        val depth: Int,
    )

    data class Image(
        val url: String,
        val caption: String?,
        /** What the site says is on it (`alt`), read out by TalkBack. */
        val alt: String? = null,
    ) : ArticleBlock

    /**
     * Embedded content (a video player, a post) shown as a card. Tapping it loads [player] in its
     * place, at [size], when there is one ([Embeds]); else it opens [url], the page on the service.
     */
    data class Embed(
        val kind: EmbedKind,
        val url: String,
        val thumbnailUrl: String?,
        val player: String? = null,
        val size: EmbedSize = EmbedSize.VIDEO,
        /**
         * The player loads only once the card is tapped. For one that runs what anyone wrote just by an
         * article being opened: a service anyone can have on a host of their own (Mastodon), or one that
         * starts its author's scripts at once (CodePen).
         */
        val waits: Boolean = false,
    ) : ArticleBlock
}

/**
 * Splits article HTML into text, images and embeds, and finds article pictures. Plain Kotlin,
 * unit tested.
 */
object ArticleBlocks {
    private val special = HtmlScan.openingOf("figure", "iframe", "video", "img")
    private val specialInFigures = HtmlScan.openingOf("iframe", "video", "img")
    private const val DEEPEST_FIGURE = 3
    private const val LONGEST_ALT = 1_000
    private val alone = setOf("iframe", "img")
    private val players = Regex("""<(?:iframe|video)\b""", RegexOption.IGNORE_CASE)
    private val withoutText = HtmlScan.openingOf("script", "style", "template")
    private val linkTag = Regex("""<a\b[^>]*>""", RegexOption.IGNORE_CASE)
    private val noscript = HtmlScan.openingOf("noscript")
    private val img = Regex("""<img\b[^>]*>""", RegexOption.IGNORE_CASE)
    private val video = HtmlScan.openingOf("video")
    private val source = Regex("""<source\b[^>]*>""", RegexOption.IGNORE_CASE)
    private val figcaption = HtmlScan.openingOf("figcaption")
    private val attribute = Regex("""(?<![-a-zA-Z0-9_:.])([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))""")

    /** The reader's blocks for [html] downloaded from [baseUrl], in order. */
    fun split(
        html: String,
        baseUrl: String,
    ): List<ArticleBlock> = split(html, baseUrl, 0)

    /** [depth]: how many figures [html] is in. Each one is read twice, so past [DEEPEST_FIGURE] a figure is read as plain content. */
    private fun split(
        html: String,
        baseUrl: String,
        depth: Int,
    ): List<ArticleBlock> {
        // Posts written for a service's script (Bluesky, Mastodon, Threads, Reddit) become their iframes.
        val html = withoutSpares(HtmlScan.replaceElements(Embeds.postQuotesToFrames(Html.withoutFormButtons(HtmlScan.withoutComments(HtmlScan.withPlainAttributes(TextLayout.withoutPlaces(html))))), withoutText, ""), baseUrl)
        // The article's text with the places of what is not text, and that itself.
        val flow = StringBuilder()
        val own = ArrayList<ArticleBlock>()
        // Text between pictures that turn out to be nothing (tracking pixels) is read as one run.
        val text = StringBuilder()
        fun addText(segment: String) {
            text.append(segment)
        }
        fun add(block: ArticleBlock) {
            flow.append(readable(text.toString(), baseUrl)).append(TextLayout.placeOf(own.size))
            text.setLength(0)
            own += block
        }
        var last = 0
        for (element in HtmlScan.elements(html, if (depth < DEEPEST_FIGURE) special else specialInFigures, alone)) {
            addText(html.substring(last, element.start))
            last = element.end
            when (element.name) {
                "figure" -> figureBlocks(element.inner.orEmpty(), baseUrl, depth + 1).forEach(::add)
                "iframe" -> frameEmbed(element.tag, baseUrl)?.let(::add)
                "video" -> videoBlock(element, baseUrl)?.let(::add)
                else -> {
                    val attrs = attributes(element.tag)
                    when {
                        isEmoji(attrs) -> addText(Html.escape(attrs["alt"].orEmpty()))
                        // An icon in a sentence, or a formula: as a picture of its own it would be as wide as the page.
                        (isFormula(attrs) && isSmall(attrs)) || (isUnsizedFormula(attrs) && depth == 0 && !displayed.containsMatchIn(attrs["alt"].orEmpty())) ->
                            addText(Html.escape(attrs["alt"].orEmpty()))
                        isSmall(attrs) -> Unit
                        else -> imageFor(element.tag, baseUrl)?.let { add(ArticleBlock.Image(it, null, attrs["alt"]?.trim()?.take(LONGEST_ALT)?.ifEmpty { null })) }
                    }
                }
            }
        }
        addText(html.substring(last))
        flow.append(readable(text.toString(), baseUrl))
        val blocks = TextLayout.blocks(flow.toString(), own)
        // Pages that write a caption twice (once for a hidden picture viewer) show it once. Only under a
        // picture (the article's own, above the text, too): a song or poem repeats its lines.
        return blocks.filterIndexed { i, block ->
            i == 0 || block !is ArticleBlock.Text || !sameText(block, blocks[i - 1]) || (i > 1 && blocks[i - 2] !is ArticleBlock.Image && blocks[i - 2] !is ArticleBlock.Embed)
        }
    }

    /** A piece of an article's text for [TextLayout], its links with their whole address. */
    private fun readable(
        html: String,
        baseUrl: String,
    ): String =
        HtmlScan.replaceTags(TextLayout.whole(Html.clean(html)), linkTag) { hit ->
            val address = attributes(hit.value)["href"]?.trim()
            val link = address?.let { if (it.startsWith("mailto:", ignoreCase = true)) it else WebAddress.resolve(baseUrl, it) }
            // tel:, sms: and the like: its words stay, without a link (as in the web app).
            if (link == null) "<a>" else "<a href=\"${Html.escape(link)}\">"
        }

    /** The article's picture: the first real image in [html]. */
    fun firstImage(
        html: String,
        baseUrl: String,
    ): String? =
        img.hits(HtmlScan.upToLastTag(HtmlScan.withPlainAttributes(HtmlScan.withoutComments(html)))).firstNotNullOfOrNull {
            val attrs = attributes(it.value)
            // An icon or the writer's portrait isn't the article's picture.
            if (isEmoji(attrs) || isSmall(attrs) || isUnsizedFormula(attrs)) null else imageFor(it.value, baseUrl)
        }

    /**
     * True when two addresses show the same picture, also in another size (sites serve
     * "photo-1024x768.jpg" in the feed and "photo.jpg?w=2000" on the page). Only good for leaving out
     * the picture above the title: some sites call every picture the same. As the web app's isSameImage.
     */
    fun isSameImage(
        a: String?,
        b: String?,
    ): Boolean {
        if (a == null || b == null) return false
        return a == b || pictureName(a)?.let { it == pictureName(b) } == true
    }

    /** A picture's file name without the size in it; null when that says nothing ("image.php?id=5"); one without a type has to be long (Unsplash). */
    private fun pictureName(url: String): String? {
        // Next.js and Substack have another picture's address in their own.
        val own = nextPicture.find(url)?.let { it.groupValues[1].replace("%3f", "%3F").substringBefore("%3F") } ?: url
        val path = own.substringBefore('?').substringBefore('#').replace("%2F", "/", ignoreCase = true).lowercase().replace(youTubeHost, "//i.ytimg.com/")
        val name = path.substringAfterLast('/').replace(pictureSize, "")
        val file = pictureFile.find(name)
        return when {
            // Then only the same picture in the same place.
            file != null && saysNothing.matches(name.substring(0, file.range.first)) -> path.substringBeforeLast('/', "") + "/" + name
            file != null || (name.length >= 16 && name.any { it in '0'..'9' }) -> name
            else -> null
        }
    }

    /** YouTube's feeds have the same picture on i1 to i4. */
    private val youTubeHost = Regex("""//i\d\.ytimg\.com/""")
    private val nextPicture = Regex("""/_next/image/?\?(?:[^#]*&)?url=([^&#]+)""")

    /** What many sites call every picture: "image.png", the Guardian's "5000.jpg", YouTube's "hqdefault.jpg". */
    private val saysNothing =
        Regex("""\d{0,5}|(?:image|img|image-asset|picture|pic|file|cover|header|hero|banner|thumb|thumbnail|preview|original|full|large|medium|small|master|main|index|default|unnamed|untitled|download|screenshot|(?:hq|mq|sd|maxres)default)[-_]?\d{0,3}""")

    private val pictureSize = Regex("""(?:-\d+x\d+|@\dx)(?=\.[a-z]+$)""")
    private val pictureFile = Regex("""\.(?:jpe?g|png|webp|gif|avif)$""")

    /** A picture address fit to load: absolute, https, not a data: URI. */
    fun imageUrl(
        raw: String?,
        baseUrl: String,
    ): String? {
        val value = raw?.trim()?.takeIf { it.isNotEmpty() && !it.startsWith("data:", ignoreCase = true) } ?: return null
        // Android blocks unencrypted connections; most image hosts also serve https.
        return WebAddress.resolve(baseUrl, value)?.let { if (it.startsWith("http://")) "https://" + it.substring(7) else it }
    }

    /** [imageUrl], for a picture or a video: not one that only counts who opened it. */
    fun loadable(
        raw: String?,
        baseUrl: String,
    ): String? = imageUrl(raw, baseUrl)?.takeIf { url -> url.lowercase().let { lower -> TRACKERS.none { it in lower } } }

    /** Whether a picture or video is 0 to 2 pixels wide or high, also by its style: a tracking pixel (mail platforms' open tracking). */
    private fun isPixel(attrs: Map<String, String>): Boolean =
        listOf("width", "height").any { (attrs[it]?.trim()?.removeSuffix("px")?.toFloatOrNull() ?: 3f) <= 2f } || EmailCleanup.isPixelStyle(attrs["style"])

    /** Pictures at most this wide (or high) are icons. As the web app's SMALL_IMAGE. */
    private const val SMALL_IMAGE = 48f

    private fun isSmall(attrs: Map<String, String>): Boolean {
        fun size(name: String) = attrs[name]?.trim()?.removeSuffix("px")?.toFloatOrNull()
        // "100%": as wide as the text, whatever its height.
        if (attrs["width"].orEmpty().trim().endsWith('%')) return false
        return (size("width") ?: size("height") ?: return false) <= SMALL_IMAGE
    }

    /** WordPress and wikis write formulas as small pictures, with the formula as alt text. */
    private fun isFormula(attrs: Map<String, String>): Boolean = formula.containsMatchIn(attrs["class"].orEmpty())

    /** "latex", "quicklatex-auto-format", "wp-katex-image", "mathjax", not "img-text". */
    private val formula = Regex("(?:^|[^a-z])(?:quick)?(?:la|ka)?tex(?:[^a-z]|$)|math", RegexOption.IGNORE_CASE)

    /** Without its size only what surely is one: it would be as wide as the page. As the web app's isFormula. */
    private fun isUnsizedFormula(attrs: Map<String, String>): Boolean =
        attrs["width"] == null && attrs["height"] == null && !attrs["alt"].isNullOrBlank() &&
            attrs["class"].orEmpty().lowercase().split(' ', '\n', '\t').any(formulaClass::matches)

    /** A formula on a line of its own reads better as its picture. */
    private val displayed = Regex("""^\s*\\displaystyle\b""")

    private val formulaClass = Regex("latex|tex|math|mathjax|mathml|(?:wp-)?katex(?:-[a-z-]+)?|wp-latex|mwe-math-[a-z-]+")

    /** ":slightly_smiling_face:" fits; a sentence about a picture doesn't. */
    private const val LONGEST_EMOJI = 24

    /**
     * Whether a picture is an emoji in the text (WordPress writes them all as pictures), with its character or
     * short name as alt text: shown as that. As the web app's isEmoji.
     */
    private fun isEmoji(attrs: Map<String, String>): Boolean {
        val alt = Html.decodeEntities(attrs["alt"].orEmpty()).trim()
        if (alt.isEmpty() || alt.length > LONGEST_EMOJI) return false
        return attrs["src"].orEmpty().contains("/emoji/", ignoreCase = true) || attrs["class"].orEmpty().lowercase().split(' ').any { it == "emoji" || it == "wp-smiley" }
    }

    /** A picture or player with its caption; anything else a site puts in a figure (a table, code, a quote, several pictures) as in the article itself. */
    private fun figureBlocks(
        figureHtml: String,
        baseUrl: String,
        depth: Int,
    ): List<ArticleBlock> {
        val caption = HtmlScan.elements(figureHtml, figcaption).singleOrNull()?.inner
        val captionText = caption?.let(Html::toPlainText)?.ifEmpty { null }
        val inside = if (caption == null) figureHtml else HtmlScan.replaceElements(figureHtml, figcaption, "")
        // For browsers without scripts: the picture the figure already has, once more.
        val withoutThem = split(HtmlScan.replaceElements(inside, noscript, ""), baseUrl, depth)
        val own = if (withoutThem.any { it !is ArticleBlock.Text }) withoutThem else split(inside, baseUrl, depth)
        // Some sites write the picture inside its caption.
        val parts = own + split(caption.orEmpty(), baseUrl, depth).filterIsInstance<ArticleBlock.Image>()
        // The picture on a player is what it looks like before it plays.
        val shown = if (parts.any { it is ArticleBlock.Embed }) parts.filterNot { it is ArticleBlock.Image } else withoutRepeats(parts)
        val image = shown.filterIsInstance<ArticleBlock.Image>().singleOrNull()
        return when {
            captionText == null -> shown
            image != null -> shown.map { if (it === image) image.copy(caption = captionText) else it }
            else -> shown + TextLayout.blocks(readable("<p>$caption</p>", baseUrl))
        }
    }

    /**
     * [html] with a picture once where a `<noscript>` right after or before it has it again, for browsers without
     * scripts: that one, as the other may be a tiny blurred version until the page's script puts the real one there.
     */
    private fun withoutSpares(
        html: String,
        baseUrl: String,
    ): String {
        val out = StringBuilder()
        var last = 0
        for (element in HtmlScan.elements(html, noscript)) {
            if (element.start < last) continue
            val inner = HtmlScan.upToLastTag(element.inner.orEmpty())
            if (players.containsMatchIn(inner)) continue
            val spare = img.hits(inner).singleOrNull() ?: continue
            if (Html.toPlainText(element.inner.orEmpty()).isNotBlank()) continue
            val name = nameOfImage(spare.value, baseUrl) ?: continue
            val before = html.substring(maxOf(last, element.start - MOST_BETWEEN), element.start)
            val shown = img.hits(HtmlScan.upToLastTag(before)).lastOrNull()
            if (shown != null && nameOfImage(shown.value, baseUrl) == name && Html.toPlainText(before.substring(shown.range.last + 1)).isBlank()) {
                val from = element.start - before.length
                out.append(html, last, from + shown.range.first).append(if (hasVersions(shown.value, baseUrl)) shown.value else spare.value)
                out.append(html, from + shown.range.last + 1, element.start)
                last = element.end
                continue
            }
            val after = HtmlScan.upToLastTag(html.substring(element.end, minOf(html.length, element.end + MOST_BETWEEN)))
            val next = img.hits(after).firstOrNull() ?: continue
            if (nameOfImage(next.value, baseUrl) != name || Html.toPlainText(after.substring(0, next.range.first)).isNotBlank()) continue
            out.append(html, last, element.start).append(html, element.end, element.end + next.range.first)
            out.append(if (hasVersions(next.value, baseUrl)) next.value else spare.value)
            last = element.end + next.range.last + 1
        }
        return if (last == 0) html else out.append(html, last, html.length).toString()
    }

    private fun nameOfImage(
        tag: String,
        baseUrl: String,
    ): String? = imageFor(tag, baseUrl)?.let { pictureName(it) ?: it }

    /** Whether a picture has versions of its own to choose from. */
    private fun hasVersions(
        tag: String,
        baseUrl: String,
    ): Boolean = attributes(tag).let { own -> listOf("srcset", "data-srcset").any { loadable(largestFromSrcset(own[it]), baseUrl) != null } }

    /** A lazy picture's own tags and spaces before its spare one. */
    private const val MOST_BETWEEN = 4_000

    /** The same picture once: sites write it for phones and for computers. */
    private fun withoutRepeats(blocks: List<ArticleBlock>): List<ArticleBlock> {
        val seen = HashSet<String>()
        return blocks.filter { block -> block !is ArticleBlock.Image || seen.add(pictureName(block.url) ?: block.url) }
    }

    private fun videoBlock(
        element: HtmlScan.Element,
        baseUrl: String,
    ): ArticleBlock? {
        val attrs = attributes(element.tag)
        // Under the pictures' rules: a video can count who opened the page as well as a picture can.
        if (isPixel(attrs)) return null
        val url =
            loadable(attrs["src"], baseUrl)
                ?: source.hits(HtmlScan.upToLastTag(element.inner.orEmpty())).firstNotNullOfOrNull { loadable(attributes(it.value)["src"], baseUrl) }
                ?: return null
        return Embeds.video(url, loadable(attrs["poster"], baseUrl))
    }

    /** The embed for an iframe tag, with the height its site gives it, or null when there's nothing to open. */
    private fun frameEmbed(
        tag: String,
        baseUrl: String,
    ): ArticleBlock.Embed? {
        val attrs = attributes(tag)
        return embedFor(frameAddress(attrs), baseUrl, Embeds.statedHeight(attrs["height"], attrs["style"]))
    }

    /** An iframe's address as written, also where a page only loads it once you scroll to it. As the web app's frameAddress. */
    private fun frameAddress(attrs: Map<String, String>): String? =
        listOf("src", "data-src", "data-lazy-src").firstNotNullOfOrNull { name -> attrs[name]?.trim()?.takeUnless { it.isEmpty() || notAnAddress.containsMatchIn(it) } }

    private val notAnAddress = Regex("^(?:about|data|javascript):", RegexOption.IGNORE_CASE)

    /**
     * The embed card for an iframe or video address, or null when there's nothing to open.
     * [statedHeight] is the height the site gives the iframe, in pixels, when it gives one.
     */
    fun embedFor(
        src: String?,
        baseUrl: String,
        statedHeight: Int? = null,
    ): ArticleBlock.Embed? {
        val url = src?.let { WebAddress.resolve(baseUrl, it) } ?: return null
        // Players only load over https; an http address is upgraded, like pictures.
        return Embeds.of(if (url.startsWith("http://", ignoreCase = true)) "https://" + url.substring(7) else url, statedHeight)
    }

    /** The address of an <img> tag, or null for tracking pixels and unusable sources. */
    private fun imageFor(
        tag: String,
        baseUrl: String,
    ): String? {
        val attrs = attributes(tag)
        if (isPixel(attrs)) return null
        // The first that can load: a page that loads its pictures late writes a placeholder in the others.
        return sequenceOf({ largestFromSrcset(attrs["srcset"]) }, { largestFromSrcset(attrs["data-srcset"]) }, { attrs["data-src"] }, { attrs["data-lazy-src"] }, { attrs["src"] })
            .firstNotNullOfOrNull { source -> source()?.takeUnless { it.isBlank() }?.let { loadable(it, baseUrl) } }
    }

    private fun largestFromSrcset(srcset: String?): String? =
        srcsetCandidates(srcset)
            .maxByOrNull { (_, descriptor) -> descriptor.dropLast(1).toFloatOrNull() ?: 1f }
            ?.first

    /**
     * A srcset's candidates (address, descriptor such as "800w", "2x" or ""), read the way browsers
     * do: an address runs until a space, so the commas inside it stay (Substack's image addresses
     * hold them, as in `…/w_424,c_limit,f_auto/…`); a comma after an address or its descriptor ends
     * the candidate. The same as the web app's `parseSrcset`.
     */
    fun srcsetCandidates(srcset: String?): List<Pair<String, String>> {
        if (srcset.isNullOrEmpty()) return emptyList()
        val out = ArrayList<Pair<String, String>>()
        var i = 0
        val n = srcset.length
        while (i < n) {
            while (i < n && (srcset[i].isWhitespace() || srcset[i] == ',')) i++
            if (i >= n) break
            var end = i
            while (end < n && !srcset[end].isWhitespace()) end++
            var url = srcset.substring(i, end)
            i = end
            var descriptor = ""
            if (url.endsWith(',')) {
                url = url.trimEnd(',')
            } else {
                // The descriptors, up to the comma that ends the candidate (none inside parentheses).
                var depth = 0
                val start = i
                while (i < n && (srcset[i] != ',' || depth > 0)) {
                    if (srcset[i] == '(') depth++ else if (srcset[i] == ')') depth = maxOf(0, depth - 1)
                    i++
                }
                descriptor = srcset.substring(start, i).trim()
            }
            if (url.isNotEmpty()) out += url to descriptor
        }
        return out
    }

    private fun attributes(tag: String): Map<String, String> {
        // The first of two with the same name counts, as in a browser.
        return attribute.findAll(tag.substringBefore('>')).toList().asReversed().associate { m ->
            m.groupValues[1].lowercase() to Html.decodeEntities(m.groups[3]?.value ?: m.groups[4]?.value ?: m.groups[5]?.value.orEmpty())
        }
    }

    /** Parts of addresses that belong to tracking pixels and share buttons, not pictures. */
    private val TRACKERS =
        listOf(
            "feeds.feedburner.com/~r/",
            "/~ff/",
            "stats.wordpress.com",
            "pixel.wp.com",
            "/pixel.",
            "doubleclick.net",
            // Mail platforms' open tracking (2026-11-15): addresses that only count that an email was opened.
            "list-manage.com/track",
            "/track/open",
            "mandrillapp.com/track",
            "sendgrid.net/wf/open",
            "eotrx.substackcdn.com",
            "beehiiv.com/ss/o/",
            "open.convertkit-mail",
            "pstmrk.it/open",
            "customeriomail.com/e/o/",
            "hubspotemail.net/e2t/o/",
            "/o.gif",
        )

    private fun sameText(
        block: ArticleBlock.Text,
        previous: ArticleBlock,
    ): Boolean = previous is ArticleBlock.Text && Html.toPlainText(previous.html) == Html.toPlainText(block.html)
}
