package to.wim.content.data

import to.wim.content.feed.ParsedFeed

/**
 * A newsletter address's feed comes a page at a time (docs/newsletters.md): the feed loader keeps
 * more emails than fit in one download. The same as the web app's newsletterPages.ts.
 */
object NewsletterPages {
    /** The feed loader keeps at most 100 emails per address; a page holds at least one, usually 50. */
    private const val MAX_PAGES = 100

    /**
     * Reads [first] on, page after page, until one ends with an email that is in [known] (everything
     * older was read before) or there are no more. Any other feed stays as it is. When a page can't
     * be read the whole feed fails: half of it would make the rest look read before.
     */
    suspend fun readOn(
        feedUrl: String,
        first: ParsedFeed,
        known: Set<String>,
        load: suspend (String) -> ParsedFeed,
    ): ParsedFeed {
        if (!NewsletterAddresses.isNewsletterFeed(feedUrl)) return first
        val items = first.items.toMutableList()
        var page = first
        repeat(MAX_PAGES) {
            val next = page.nextUrl?.takeIf { it.startsWith(feedUrl.trim().trimEnd('/') + "?before=") }
            if (next == null || page.items.isEmpty() || page.items.last().id in known) return first.copy(items = items)
            page = load(next)
            items += page.items
        }
        return first.copy(items = items)
    }
}
