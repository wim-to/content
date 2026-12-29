package to.wim.content.feed

import org.jsoup.Jsoup
import to.wim.content.data.Library

/** What a web page says about itself: its title, description and picture (Open Graph, else the page's own). */
data class PageInfo(
    val title: String?,
    val description: String?,
    val imageUrl: String?,
) {
    companion object {
        /**
         * Reads [html] of the page at [url]. Only https pictures are kept (the app blocks plain
         * http), and nothing longer than the library keeps ([Library.MAX_NAME_LENGTH]). Plain Kotlin with jsoup, unit tested.
         */
        fun parse(
            html: String,
            url: String,
        ): PageInfo {
            val doc = Jsoup.parse(html, url)
            fun meta(vararg names: String): String? =
                names.firstNotNullOfOrNull { name ->
                    doc.selectFirst("meta[property=$name], meta[name=$name]")?.attr("content")?.trim()?.takeIf { it.isNotEmpty() }
                }
            val image = meta("og:image", "twitter:image")?.let(Library::shortLink)?.let { WebAddress.resolve(url, it) }?.let(Library::shortLink)?.takeIf { it.startsWith("https://") && ArticleBlocks.loadable(it, url) != null }
            return PageInfo(
                title = (meta("og:title", "twitter:title") ?: doc.title().trim().takeIf { it.isNotEmpty() })?.take(Library.MAX_NAME_LENGTH),
                description = meta("og:description", "description", "twitter:description")?.take(MAX_DESCRIPTION),
                imageUrl = image,
            )
        }

        private const val MAX_DESCRIPTION = 400
    }
}
