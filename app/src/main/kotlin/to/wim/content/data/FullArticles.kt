package to.wim.content.data

import to.wim.content.feed.ArticleExtractor
import to.wim.content.feed.FetchError
import to.wim.content.feed.FetchException
import to.wim.content.feed.Fetched
import to.wim.content.feed.Html
import to.wim.content.feed.HtmlScan
import to.wim.content.feed.hits
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** Result of loading the full text of an article from its web page. */
sealed interface FullArticle {
    data class Loaded(val html: String) : FullArticle

    /** The page couldn't be downloaded, or no article was found in it. */
    data object Failed : FullArticle
}

/**
 * True when an article's feed text looks like a summary, so the full text is worth loading: it is
 * short, or it links to the article itself ("Read full article", "Continue reading"), which feeds
 * do under a teaser of a few paragraphs.
 */
fun needsFullText(
    feedHtml: String,
    link: String? = null,
): Boolean {
    // A video with its player and description: its page has nothing more to read.
    if (link != null && videoPage.containsMatchIn(link) && "youtube.com/embed/" in feedHtml) return false
    return Html.toPlainText(feedHtml).length < FULL_TEXT_THRESHOLD || link != null && linksTo(feedHtml, link)
}

private val videoPage = Regex("""^https?://(?:(?:www\.|m\.)?youtube\.com/(?:watch|shorts/|live/)|youtu\.be/)""", RegexOption.IGNORE_CASE)

// A link, or where a paragraph starts or ends. Every character is read about once, whatever is in the text.
private val linksAndParagraphs = Regex("""<(/?p|a)\b[^>]*>""", RegexOption.IGNORE_CASE)
private val href = Regex("""(?<![^\s"'/])href\s*+=\s*+(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""", RegexOption.IGNORE_CASE)
// "#more-12" is where the article goes on after its teaser; "#xtor=RSS-1" only counts visits.
// Another place in it is a footnote or its table of contents.
private val toPlaceInText = Regex("#(?!more\\b|continue|read|[^#]*=).", RegexOption.IGNORE_CASE)
private val campaign = Regex("""(?<=[?&])utm_[a-z]+=[^&]*(?:&|$)""")

/**
 * Whether [html] has a link to [link] (ignoring http/https, "www.", a trailing slash and utm_ parameters).
 * Not counted, as whole articles have them too: one to a place in the article (a footnote, the comments), and one in a
 * paragraph that links to the site's home page as well (WordPress: "The post … appeared first on …").
 */
private fun linksTo(
    html: String,
    link: String,
): Boolean {
    fun String.normalized() =
        trim().substringBefore('#').removeSuffix("/").substringAfter("://").removePrefix("www.").lowercase().let { address ->
            if ("utm_" in address) campaign.replace(address, "").trimEnd('?', '&').removeSuffix("/") else address
        }
    val target = link.normalized()
    if (target.isEmpty()) return false
    val home = target.substringBefore('/')
    var inParagraph = false
    var toArticle = false
    var toHome = false
    for (tag in linksAndParagraphs.hits(HtmlScan.upToLastTag(HtmlScan.withPlainAttributes(html)))) {
        if (!tag.groupValues[1].equals("a", ignoreCase = true)) {
            if (toArticle && !(inParagraph && toHome)) return true
            inParagraph = !tag.groupValues[1].startsWith('/')
            toArticle = false
            toHome = false
            continue
        }
        val address = href.hits(tag.value).firstOrNull()?.groupValues?.drop(1)?.firstOrNull { it.isNotEmpty() }?.let(Html::decodeEntities) ?: continue
        val to = address.normalized()
        if (to == target && (!toPlaceInText.containsMatchIn(address) || address.substringAfter('#') == link.substringAfter('#', ""))) toArticle = true
        if (to == home) toHome = true
    }
    return toArticle && !(inParagraph && toHome)
}

/**
 * Whether the reader loads an article's full text: as [choice] in the reader's menu, else as the
 * setting says for a feed's summary. A saved article with no feed text (an added link, or one from
 * a service) has only its description, so it always loads the page (#134). A [saved] article
 * always shows the whole article when its text is short: the feed's short intro is no use there,
 * so the reader offers no switch back to it (#208). With a longer text, which may still not be all of it, [choice] counts.
 */
fun wantsFullText(
    choice: Boolean?,
    setting: Boolean,
    hasFeedText: Boolean,
    isSummary: Boolean,
    saved: Boolean = false,
): Boolean = if (saved) isSummary || choice == true else choice ?: (isSummary && (setting || !hasFeedText))

/** Feed texts shorter than this (in characters of text) count as summaries. */
const val FULL_TEXT_THRESHOLD = 1500

/**
 * Loads the complete text of articles whose feed only has a summary: downloads the article's
 * web page and keeps only the article ([extract], see [ArticleExtractor]). Results are kept in the
 * app's cache folder, which Android may clear and which is not backed up; they are downloaded
 * again when needed. A text loaded with a site's sign-in (#180) is kept apart from one loaded
 * without: for a site signed in to, only the first counts, so a preview kept before signing in (or
 * downloaded before the sign-ins were read) is never shown as the article.
 */
class FullArticles(
    private val cacheDir: File,
    private val fetch: suspend (String) -> Fetched,
    /** The article of a page's HTML (downloaded from the given address), or null when there is none. */
    private val extract: suspend (html: String, pageUrl: String) -> String?,
    /** Whether this device is signed in to the site of an address (feed/SiteSignIns.kt). */
    private val signedIn: suspend (String) -> Boolean = { false },
    /**
     * Renews the sign-in to the site of an address whose article didn't load with it; true when
     * there is a new one to try again with (feed/SignInRenewals.kt, 2026-12-05).
     */
    private val renew: suspend (String) -> Boolean = { false },
) {
    suspend fun load(link: String): FullArticle {
        val signedInToSite = signedIn(link)
        readCached(File(cacheDir, name(link, signedInToSite)))?.let { return FullArticle.Loaded(it) }
        var withSignIn = false
        var offline = false

        suspend fun attempt(): String? =
            try {
                val page = fetch(link)
                withSignIn = page.signedIn
                extract(withContext(Dispatchers.Default) { page.text() }, page.url)
            } catch (e: FetchException) {
                offline = e.error == FetchError.Offline
                null
            }
        // A site's sign-in runs out while its sign-in service still knows you: renewed, the article
        // loads. Some sites then show their preview instead of nothing (#467): renewed too, and the
        // fuller of the two kept. Whether there is a sign-in to renew comes from the sign-ins
        // themselves too: a site whose sign-in ran out often answers 401/403, or sends you to its
        // sign-in page on another address, and then the page itself wasn't loaded with it.
        val first = attempt()
        val renewable = withSignIn || signedInToSite
        val html =
            when {
                first == null -> if (renewable && !offline && renew(link)) attempt() else null
                renewable && needsFullText(first) && renew(link) -> attempt()?.takeIf { SharedText.isFuller(it, first) } ?: first
                else -> first
            } ?: return FullArticle.Failed
        // With a sign-in that didn't work for this page, a preview is not kept: it would be shown
        // instead of the article from now on, also once the sign-in works again. It is downloaded
        // again the next time. A page loaded with the sign-in is kept, however short.
        if (signedInToSite && !withSignIn && needsFullText(html)) return FullArticle.Loaded(html)
        val file = File(cacheDir, name(link, withSignIn))
        withContext(Dispatchers.IO) {
            try {
                cacheDir.mkdirs()
                // Written beside it and then put in its place, so a write that is cut off never leaves half an article.
                val part = File.createTempFile(PREFIX, ".tmp", cacheDir)
                try {
                    part.writeText(html)
                    part.renameTo(file)
                } finally {
                    part.delete()
                }
                trim()
            } catch (_: IOException) {
                // Only a cache: the article shows anyway.
            }
        }
        return FullArticle.Loaded(html)
    }

    /** Forgets the stored text of [link], so the next [load] downloads it again (after signing in, #180). */
    suspend fun forget(link: String) {
        withContext(Dispatchers.IO) { listOf(false, true).forEach { File(cacheDir, name(link, it)).delete() } }
    }

    /** Forgets every stored text: another account takes this device (sync/AccountSwitch.kt). */
    suspend fun forgetAll() {
        withContext(Dispatchers.IO) { cacheDir.listFiles()?.forEach { it.delete() } }
    }

    private suspend fun readCached(file: File): String? =
        withContext(Dispatchers.IO) {
            try {
                if (file.exists()) file.readText().also { file.setLastModified(System.currentTimeMillis()) } else null
            } catch (_: IOException) {
                null
            }
        }

    /** Keeps the most recently used [MAX_FILES] articles, and none from an older extractor. */
    private fun trim() {
        val (current, old) = cacheDir.listFiles()?.partition { it.name.startsWith(PREFIX) } ?: return
        old.forEach { it.delete() }
        current.sortedByDescending { it.lastModified() }.drop(MAX_FILES).forEach { it.delete() }
    }

    private fun name(
        link: String,
        withSignIn: Boolean,
    ): String =
        PREFIX +
            MessageDigest
                .getInstance("SHA-256")
                .digest(link.toByteArray())
                .joinToString("") { "%02x".format(it) } + (if (withSignIn) SIGNED_IN else "") + ".html"

    private companion object {
        const val MAX_FILES = 300
        const val SIGNED_IN = "-signed-in"

        /**
         * Starts the names of cached articles. Raise the number when [ArticleExtractor] finds
         * articles differently, so articles kept from before are extracted again.
         */
        const val PREFIX = "v7-"
    }
}
