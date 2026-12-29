package to.wim.content.data

import to.wim.content.feed.FeedDiscovery
import to.wim.content.feed.Opml
import to.wim.content.feed.ParsedFeed
import to.wim.content.feed.ParsedItem
import to.wim.content.feed.WebAddress

/** A subscribed feed. [url] is the feed's own address and identifies it. */
data class Feed(
    val url: String,
    val title: String,
    val siteUrl: String? = null,
    /** The [Folder] it is in, or null. */
    val folderId: String? = null,
    /** The website's icon (favicon), once found. */
    val iconUrl: String? = null,
    /** True when the user gave the feed its own name, which refreshes then keep. */
    val renamed: Boolean = false,
    /** Its tags (#187), which its articles inherit. A feed folder becomes its first tag: see [feedFoldersToTags]. */
    val tags: List<String> = emptyList(),
)

/** A group of feeds with its own title and icon; it gets a tab in the bottom bar. */
data class Folder(
    val id: String,
    val title: String,
    /** A Material Symbols name from [IconCatalog], such as "sports-soccer". */
    val icon: String = IconCatalog.DEFAULT,
)

/**
 * One article of a [Feed]. [id] is unique within its feed (the feed's guid, or else the link);
 * [key] is unique across all feeds.
 */
data class Article(
    val feedUrl: String,
    val id: String,
    val title: String,
    val link: String?,
    val author: String?,
    val html: String,
    val publishedAt: Long?,
    val fetchedAt: Long,
    val read: Boolean = false,
    /** The article's picture, if the feed has one. */
    val imageUrl: String? = null,
    /** The author's website, if the feed names it: a newsletter's sender (NewsletterAddresses.sender). */
    val authorUrl: String? = null,
) {
    val key: String get() = keyOf(feedUrl, id)

    /** Its link's key ([ItemKeys.of]), made once: every change to the library asks it of every article. */
    internal val linkKey: String? by lazy(LazyThreadSafetyMode.PUBLICATION) { ItemKeys.of(link) }

    /** When the article appeared: its publication date, or when it was first fetched. */
    val sortTime: Long get() = publishedAt ?: fetchedAt

    companion object {
        fun keyOf(
            feedUrl: String,
            id: String,
        ): String = "$feedUrl $id"
    }
}

/** Feeds' two tabs: the articles still unread, and those already read. */
enum class FeedTab {
    Unread,
    All,
    ;

    /** Whether [article] belongs in this tab: Unread has the unread ones, All every one. */
    fun has(article: Article): Boolean = this == All || !article.read

    companion object {
        /** The tab stored as Settings.unreadOnly (true: Unread). */
        fun of(unreadOnly: Boolean): FeedTab = if (unreadOnly) Unread else All
    }
}

/** Which articles the article list shows: every feed, one folder, or one feed. */
sealed interface FeedSelection {
    data object All : FeedSelection

    data class InFolder(val folderId: String) : FeedSelection

    data class Single(val feedUrl: String) : FeedSelection

    /** The feeds with one tag (#187): the Feed tab's chips. */
    data class Tagged(val tag: String) : FeedSelection

    /**
     * One sender in newsletter feed [feedUrl] (NewsletterSenders): [key], with the senders merged
     * into it, [members] (every [NewsletterSenders.keyOf] it shows).
     */
    data class Sender(
        val feedUrl: String,
        val key: String,
        val members: Set<String> = setOf(key),
    ) : FeedSelection {
        companion object {
            fun of(sender: NewsletterSender) = Sender(sender.feedUrl, sender.key, sender.memberKeys)
        }
    }
}

/**
 * The chip a selection shows as chosen: its tag, or a folder's name, which is its feeds' tag (#201).
 * So a folder picked in ☰ lights up its chip, as picking the chip does.
 */
fun FeedSelection.chipTag(folders: List<Folder>): String? =
    when (this) {
        is FeedSelection.Tagged -> tag
        is FeedSelection.InFolder -> folders.firstOrNull { it.id == folderId }?.title
        else -> null
    }

/** Whether [folder]'s row in ☰ is the one chosen: picked there, or its chip picked (same feeds). */
fun FeedSelection.choosesFolder(folder: Folder): Boolean =
    when (this) {
        is FeedSelection.InFolder -> folderId == folder.id
        is FeedSelection.Tagged -> tag.equals(folder.title, ignoreCase = true)
        else -> false
    }

/**
 * The feeds' tags in the order of the folders they mirror, as Manage and ☰ list them; a tag without
 * a folder (from an older app) comes after them, alphabetically. Case is ignored.
 */
fun feedTagsInOrder(
    feeds: List<Feed>,
    folders: List<Folder>,
): List<String> {
    val position = HashMap<String, Int>()
    folders.forEachIndexed { i, f -> position.putIfAbsent(f.title.trim().lowercase(), i) }
    return feeds
        .flatMap { it.tags }
        .distinctBy { it.lowercase() }
        .sortedWith(compareBy<String> { position[it.lowercase()] ?: Int.MAX_VALUE }.thenBy { it.lowercase() })
}

/**
 * Everything the app knows about the user's reading: the subscriptions and their articles, with
 * read state, and the [items] on the reading list or in Bookmarks (LibraryItems.kt). Immutable;
 * every change returns a new value.
 */
data class Library(
    val feeds: List<Feed> = emptyList(),
    val articles: List<Article> = emptyList(),
    val folders: List<Folder> = emptyList(),
    val items: List<Item> = emptyList(),
    /**
     * Articles read on another device that this one doesn't have (yet): article key → the article's
     * date. They arrive read, and their marks stay in sync until they do (see sync/SyncRows.kt).
     */
    val readElsewhere: Map<String, Long> = emptyMap(),
) {
    /** Made once per library, on first use: with thousands of articles, searching a list for each of them takes seconds. */
    private val feedsByUrl by lazy { feeds.asReversed().associateBy { it.url } }
    private val articlesByKey by lazy { articles.asReversed().associateBy { it.key } }
    internal val articlesByLink by lazy { linksOf(articles) }

    /** Saved links from before links were written as browsers write them ("é" as %C3%A9), by the key they would have now. */
    internal val itemsRespelled by lazy {
        buildMap<String, Item> {
            items.forEach { item -> ItemKeys.respelled(item.url, item.key)?.let { putIfAbsent(it, item) } }
        }
    }

    fun feed(url: String): Feed? = feedsByUrl[url]

    /** The names of the feeds at `urls` (a refresh's failures), in the library's order, for the message that names them. */
    fun feedTitles(urls: Collection<String>): List<String> = feeds.filter { it.url in urls }.map { it.title }

    /**
     * A feed's tag mirrors its folder (#186): feeds are grouped in folders, as in OPML, and the Feed
     * tab's chips filter on that tag. A feed in a folder has the folder's name as its only tag, a
     * feed outside folders none, so moving a feed or renaming a folder moves its chip too. The same
     * library when everything already matches. Applied when the library is read and after every
     * change, so a feed synced in from an older app gets it too.
     */
    fun feedFoldersToTags(): Library {
        val titles = folders.associate { it.id to it.title.trim() }
        fun mirror(f: Feed): List<String> = listOfNotNull(titles[f.folderId]?.takeIf { it.isNotEmpty() })
        if (feeds.all { it.tags == mirror(it) }) return this
        return copy(feeds = feeds.map { f -> mirror(f).let { t -> if (f.tags == t) f else f.copy(tags = t) } })
    }

    fun folder(id: String): Folder? = folders.firstOrNull { it.id == id }

    /** Adds a folder at the end (ignored when the id is taken or the title is blank). */
    fun addFolder(folder: Folder): Library =
        if (folder(folder.id) != null || folder.title.isBlank()) this else copy(folders = folders + folder.copy(title = folder.title.trim()))

    fun updateFolder(
        id: String,
        title: String,
        icon: String,
    ): Library =
        if (title.isBlank()) this else copy(folders = folders.map { if (it.id == id) it.copy(title = title.trim(), icon = icon) else it })

    /** Removes a folder; its feeds stay, without a folder, except its newsletter feed, which goes with it ([NewsletterAddresses]). */
    fun removeFolder(id: String): Library {
        val gone = feeds.filter { it.folderId == id && NewsletterAddresses.isNewsletterFeed(it.url) }.fold(this) { lib, feed -> lib.removeFeed(feed.url) }
        return gone.copy(
            folders = gone.folders.filterNot { it.id == id },
            feeds = gone.feeds.map { if (it.folderId == id) it.copy(folderId = null) else it },
        )
    }

    /**
     * Gives a feed the user's own name. A blank name goes back to the feed's own title, which
     * the next refresh brings back.
     */
    fun renameFeed(
        url: String,
        title: String,
    ): Library =
        copy(
            feeds =
                feeds.map {
                    when {
                        it.url != url -> it
                        title.isBlank() -> it.copy(renamed = false)
                        else -> it.copy(title = title.trim(), renamed = true)
                    }
                },
        )

    /** Remembers the icon found for a feed's website. */
    fun setFeedIcon(
        url: String,
        iconUrl: String,
    ): Library = copy(feeds = feeds.map { if (it.url == url) it.copy(iconUrl = iconUrl) else it })

    /** Puts a feed in a folder, or takes it out with null. Unknown folders count as none. */
    fun moveFeed(
        url: String,
        folderId: String?,
    ): Library {
        val target = folderId?.takeIf { folder(it) != null }
        return copy(feeds = feeds.map { if (it.url == url) it.copy(folderId = target) else it })
    }

    /**
     * Adds the feeds of an OPML file with their folders: folders are matched by title (new ones
     * get an id from [newId]); feeds already followed are left as they are. Returns the new
     * library and how many feeds were added.
     */
    fun import(
        entries: List<Opml.Entry>,
        newId: () -> String,
    ): Pair<Library, Int> {
        var library = this
        var added = 0
        val known = feeds.mapTo(HashSet()) { FeedDiscovery.feedKey(it.url) }
        for (entry in entries) {
            if (!known.add(FeedDiscovery.feedKey(entry.url))) continue
            val folderId =
                entry.folder?.let { title ->
                    library.folders.firstOrNull { it.title.equals(title, ignoreCase = true) }?.id
                        ?: newId().also { library = library.addFolder(Folder(it, title)) }
                }
            // Its name in the file may be one the user gave: it stays, as after renaming the feed here.
            val named = entry.title.isNotBlank() && entry.title != entry.url
            library = library.addFeed(Feed(url = entry.url, title = entry.title.ifBlank { entry.url }, folderId = folderId, renamed = named))
            added++
        }
        return library to added
    }

    /**
     * The feeds as OPML entries, with their folder titles, in the order of the folders. Without the Newsletters feeds: whoever has
     * such an address can read the newsletters, and the file is made to be handed on.
     */
    fun toOpmlEntries(): List<Opml.Entry> = feeds.sortedBy { feed -> folders.indexOfFirst { it.id == feed.folderId }.let { if (it < 0) folders.size else it } }.filterNot { NewsletterAddresses.isNewsletterFeed(it.url) }.map { Opml.Entry(it.url, it.title, it.folderId?.let { id -> folder(id)?.title }) }

    /** The feeds of a folder, or the feeds in no folder for null. */
    fun feedsIn(folderId: String?): List<Feed> = feeds.filter { it.folderId == folderId }

    fun article(key: String): Article? = articlesByKey[key]

    /** Whether the feed at [url] is followed, however its address is written ([FeedDiscovery.feedKey]). */
    fun follows(url: String): Boolean = FeedDiscovery.feedKey(url).let { key -> feeds.any { FeedDiscovery.feedKey(it.url) == key } }

    /** Adds [feed] at the end, unless a feed with the same address is already there. */
    fun addFeed(feed: Feed): Library = if (feed(feed.url) != null) this else copy(feeds = feeds + feed)

    /**
     * Removes a feed together with its articles; items saved from it stay. The read ones keep their
     * mark in [readElsewhere], so other devices don't see them turn unread and adding the feed
     * again brings them back read (#157).
     */
    fun removeFeed(url: String): Library {
        val (gone, stay) = articles.partition { it.feedUrl == url }
        val marks = gone.filter { it.read }.associate { it.key to it.sortTime }
        return copy(
            feeds = feeds.filterNot { it.url == url },
            articles = stay,
            readElsewhere = if (marks.isEmpty()) readElsewhere else readElsewhere + marks,
        )
    }

    /**
     * Which articles of feed [feedUrl] stay past [MAX_ARTICLES_PER_FEED] (2026-11-15): in a
     * newsletter feed, the unread ones and the ones the user kept (Saved, liked, tagged, a note or a
     * highlight). A newsletter has no copy elsewhere once its email has left the feed loader (KEEP,
     * KEEP_DAYS), so dropping it would lose it. Other feeds keep their newest [MAX_ARTICLES_PER_FEED]
     * only: their articles are web pages, and a busy feed would otherwise grow without end.
     */
    fun keptBeyondCap(feedUrl: String): (Article) -> Boolean {
        if (!NewsletterAddresses.isNewsletterFeed(feedUrl)) return { false }
        val keptIds = items.filter { it.feedUrl == feedUrl && it.articleId != null && it.kept }.mapTo(HashSet()) { it.articleId }
        val keptLinks = items.filter { it.kept }.mapTo(HashSet()) { it.key }
        itemsRespelled.forEach { (key, item) -> if (item.kept) keptLinks += key }
        return { !it.read || it.id in keptIds || ItemKeys.of(it.link) in keptLinks }
    }

    /**
     * Applies a freshly downloaded copy of a feed: new articles are added as unread, known ones
     * get the new title and text but keep their read state. Articles that left the feed are
     * kept, up to [MAX_ARTICLES_PER_FEED] per feed (the newest ones; in a newsletter feed also the
     * unread and saved ones, [keptBeyondCap]). New articles in
     * [readElsewhere] (read on another device) arrive as read, and read ones that no longer fit
     * keep their mark there (#157): leaving this device doesn't make them unread elsewhere. Marks
     * older than [READ_MARKS_KEPT_MS] go, and articles that old the feed lists are read (#317).
     */
    fun merge(
        feedUrl: String,
        parsed: ParsedFeed,
        now: Long,
    ): Library = mergeAll(mapOf(feedUrl to parsed), now)

    /** The read marks of [readElsewhere] during a refresh: there can be a hundred thousand, so they are copied and looked through once, not for every feed. */
    private class Marks(
        private val before: Map<String, Long>,
    ) {
        private var changed: HashMap<String, Long>? = null
        private val idsByFeed by lazy { before.keys.groupBy({ it.substringBefore(' ') }, { it.substringAfter(' ') }) }

        operator fun contains(key: String): Boolean = key in (changed ?: before)

        /** The articles of a feed with a mark when the refresh began. */
        fun idsOf(feedUrl: String): List<String> = idsByFeed[feedUrl].orEmpty()

        fun change(
            arrived: Collection<String>,
            left: Map<String, Long>,
        ) {
            if (arrived.isEmpty() && left.isEmpty()) return
            val marks = changed ?: HashMap(before).also { changed = it }
            arrived.forEach { marks.remove(it) }
            marks.putAll(left)
        }

        /** What is left without the ones from before [oldest]: the same map when nothing changed. */
        fun since(oldest: Long): Map<String, Long> {
            val marks = changed ?: before
            return if (marks.values.any { it < oldest }) marks.filterValues { it >= oldest } else marks
        }
    }

    private fun merge(
        feedUrl: String,
        parsed: ParsedFeed,
        now: Long,
        marks: Marks,
    ): Library {
        val feed = feed(feedUrl) ?: return this
        val existing = articles.filter { it.feedUrl == feedUrl }.associateBy { it.id }
        // Links are written as browsers write them now ("é" as %C3%A9). An article whose id is
        // its link, stored before, is the same one: it stays read and doesn't come twice.
        val respelled by lazy {
            buildMap { existing.values.forEach { a -> if (a.id == a.link) WebAddress.resolve(a.id, a.id)?.takeIf { it != a.id }?.let { putIfAbsent(it, a) } } }
        }
        // Read on another device under the old spelling.
        val readRespelled by lazy { marks.idsOf(feedUrl).mapNotNullTo(HashSet()) { WebAddress.resolve(it, it) } }
        val replaced = HashSet<String>()
        val seen = HashSet<String>()
        // A feed that lists more than fits: without dates only its own order says what is new. What stands past
        // the oldest article known here was left out before: not new, or it came back at every refresh.
        val known =
            if (existing.size < MAX_ARTICLES_PER_FEED || parsed.items.size <= MAX_ARTICLES_PER_FEED) {
                emptyList()
            } else {
                parsed.items.mapIndexedNotNull { place, item ->
                    (existing[item.id] ?: if (item.id == item.link) respelled[item.id] else null)?.let { place to it.fetchedAt }
                }
            }
        val upwards = addsAtTheEnd(known.map { it.second })

        fun leftOut(place: Int) = known.isNotEmpty() && if (upwards) place < known.first().first else place > known.last().first
        val incoming =
            parsed.items.mapIndexedNotNull { place, full ->
                val item = bounded(full)
                if (item == null || !seen.add(item.id)) return@mapIndexedNotNull null
                if (item.publishedAt == null && leftOut(place)) return@mapIndexedNotNull null
                val old = existing[item.id] ?: item.takeIf { it.id == it.link }?.let { respelled[it.id] }?.also { replaced += it.id }
                // A date in the future (a wrong clock or time zone) would stick to the top.
                // Such an article keeps the moment it was first seen, or it would be the newest again at every refresh.
                val published = (item.publishedAt ?: old?.publishedAt)?.let { if (it <= now) it else minOf(old?.publishedAt ?: now, now) }
                // Its mark can be under the new spelling already (read on the web) while it is unread here under the old one.
                val readBefore =
                    existing[item.id]?.read
                        ?: (old?.read == true || Article.keyOf(feedUrl, item.id) in marks || (item.id == item.link && item.id in readRespelled))
                Article(
                    feedUrl = feedUrl,
                    id = item.id,
                    title = item.title,
                    link = item.link,
                    author = item.author,
                    html = item.html.take(MAX_HTML_LENGTH),
                    publishedAt = published,
                    fetchedAt = old?.fetchedAt ?: now,
                    read = readBefore || tooOld(published, now),
                    imageUrl = item.imageUrl ?: old?.imageUrl,
                    authorUrl = item.authorUrl,
                )
            }
        val kept = existing.values.filter { it.id !in seen && it.id !in replaced }
        val keeps = keptBeyondCap(feedUrl)
        val feedArticles =
            // Of articles that came in together, the ones that go first are the feed's oldest.
            ((if (upwards) incoming.asReversed() else incoming) + kept)
                .sortedByDescending { it.sortTime }
                .filterIndexed { i, article -> i < MAX_ARTICLES_PER_FEED || keeps(article) }
        val updatedFeed =
            feed.copy(
                title = if (feed.renamed) feed.title else parsed.title.take(MAX_NAME_LENGTH).ifBlank { feed.title },
                siteUrl = shortLink(parsed.siteUrl) ?: feed.siteUrl,
            )
        // Arrived: the article itself carries its read state now.
        val arrived = feedArticles.mapNotNullTo(HashSet()) { it.key.takeIf { key -> key in marks } }
        val stays = feedArticles.mapTo(HashSet()) { it.key }
        val left = existing.values.filter { it.read && it.key !in stays }.associate { it.key to it.sortTime }
        marks.change(arrived, left)
        return copy(
            feeds = feeds.map { if (it.url == feedUrl) updatedFeed else it },
            articles = articles.filterNot { it.feedUrl == feedUrl } + feedArticles,
        )
    }

    /**
     * Whether a feed article is read because it is too old (#317): read marks of articles older than
     * [READ_MARKS_KEPT_MS] aren't kept or synced, so such an article read before would otherwise come
     * back unread on every new device, after a reinstall or once its mark went. It also clears the
     * ones that already came back.
     */
    private fun tooOld(
        publishedAt: Long?,
        now: Long,
    ): Boolean = publishedAt != null && publishedAt < now - READ_MARKS_KEPT_MS

    /**
     * Merges the downloads of a whole refresh at once, so the list changes in one step and new
     * articles take their place by date instead of appearing feed by feed.
     */
    fun mergeAll(
        downloads: Map<String, ParsedFeed>,
        now: Long,
    ): Library {
        val known = downloads.filterKeys { feed(it) != null }
        if (known.isEmpty()) return this
        val marks = Marks(readElsewhere)
        val merged = known.entries.fold(this) { library, (url, parsed) -> library.merge(url, parsed, now, marks) }
        return merged.copy(readElsewhere = marks.since(now - READ_MARKS_KEPT_MS))
    }

    fun setRead(
        key: String,
        read: Boolean,
    ): Library =
        if (article(key)?.read == read) {
            this
        } else {
            copy(articles = articles.map { if (it.key == key) it.copy(read = read) else it })
        }

    /** Marks every article of the selection as read. */
    fun markAllRead(selection: FeedSelection): Library =
        copy(articles = articles.map { if (selection.includes(it) && !it.read) it.copy(read = true) else it })

    /** The unread articles of the selection, to undo [markAllRead]. */
    fun unreadKeys(selection: FeedSelection): Set<String> =
        articles.filter { selection.includes(it) && !it.read }.mapTo(HashSet()) { it.key }

    /** Sets the read state of many articles at once. */
    fun setRead(
        keys: Set<String>,
        read: Boolean,
    ): Library = copy(articles = articles.map { if (it.key in keys && it.read != read) it.copy(read = read) else it })

    /**
     * The articles to list, newest first. With [unreadOnly], read articles are left out, except
     * the ones in [keep] (articles read while the list was open, so they don't jump away).
     */
    fun articlesFor(
        selection: FeedSelection,
        unreadOnly: Boolean,
        keep: Set<String> = emptySet(),
    ): List<Article> =
        articles
            .filter { selection.includes(it) && (!unreadOnly || !it.read || it.key in keep) }
            .sortedByDescending { it.sortTime }

    /**
     * The articles of one of Feeds' tabs, newest first: the unread ones, or all of them.
     * Articles in [keep] (read or marked unread during this visit) stay where they were, so rows
     * don't jump away under your finger.
     */
    fun articlesFor(
        selection: FeedSelection,
        tab: FeedTab,
        keep: Set<String> = emptySet(),
    ): List<Article> =
        articles
            .filter { selection.includes(it) && (tab.has(it) || it.key in keep) }
            .sortedByDescending { it.sortTime }

    /** [selection] if its feed or folder still exists, else All (it was removed meanwhile). */
    fun shown(selection: FeedSelection): FeedSelection =
        when (selection) {
            FeedSelection.All -> selection
            is FeedSelection.InFolder -> if (folder(selection.folderId) != null) selection else FeedSelection.All
            is FeedSelection.Single -> if (feed(selection.feedUrl) != null) selection else FeedSelection.All
            is FeedSelection.Sender -> if (feed(selection.feedUrl) != null) selection else FeedSelection.All
            is FeedSelection.Tagged -> if (feedTags().any { it.equals(selection.tag, ignoreCase = true) }) selection else FeedSelection.All
        }

    /** Every feed tag (#187), in the folders' order: the Feed tab's chips. See [feedTagsInOrder]. */
    fun feedTags(): List<String> = feedTagsInOrder(feeds, folders)

    /** Unread counts for All, every folder and every feed, for the drawer. */
    fun unreadCounts(): Map<FeedSelection, Int> =
        buildMap {
            // One pass over the articles, then the feeds' counts added up.
            val perFeed = articles.filterNot { it.read }.groupingBy { it.feedUrl }.eachCount()
            fun sum(of: (Feed) -> Boolean) = feeds.sumOf { if (of(it)) perFeed[it.url] ?: 0 else 0 }
            put(FeedSelection.All, sum { true })
            folders.forEach { folder -> put(FeedSelection.InFolder(folder.id), sum { it.folderId == folder.id }) }
            feeds.forEach { put(FeedSelection.Single(it.url), perFeed[it.url] ?: 0) }
            feedTags().forEach { tag -> put(FeedSelection.Tagged(tag), sum { feed -> feed.tags.any { it.equals(tag, ignoreCase = true) } }) }
        }

    fun unreadCount(selection: FeedSelection): Int = articles.count { selection.includes(it) && !it.read }

    /**
     * Switching from All to Unread (2026-11-02): a chosen tag, folder or feed with nothing unread
     * lets go (All), since its chip isn't there in Unread; one with unread articles stays chosen.
     */
    fun selectionForUnread(selection: FeedSelection): FeedSelection =
        if (selection != FeedSelection.All && unreadCount(selection) == 0) FeedSelection.All else selection

    private fun FeedSelection.includes(article: Article): Boolean =
        when (this) {
            FeedSelection.All -> feed(article.feedUrl) != null
            is FeedSelection.InFolder -> feed(article.feedUrl)?.folderId == folderId
            is FeedSelection.Single -> article.feedUrl == feedUrl
            is FeedSelection.Sender -> article.feedUrl == feedUrl && NewsletterSenders.keyOf(article) in members
            is FeedSelection.Tagged -> feed(article.feedUrl)?.tags.orEmpty().any { it.equals(tag, ignoreCase = true) }
        }

    companion object {
        /** The articles by their link's key, the first one with it. The last list's are kept: a change to only the items has the same articles. */
        private fun linksOf(articles: List<Article>): Map<String, Article> =
            lastLinks?.takeIf { it.first === articles }?.second
                ?: buildMap<String, Article> { articles.forEach { article -> article.linkKey?.let { putIfAbsent(it, article) } } }
                    .also { lastLinks = articles to it }

        @Volatile
        private var lastLinks: Pair<List<Article>, Map<String, Article>>? = null

        /** Bounds storage: feeds rarely list more than 50 articles at a time. */
        const val MAX_ARTICLES_PER_FEED = 200

        /**
         * Read marks of articles older than this are dropped; sync uses the same. Two years, not 120
         * days: a feed that posts rarely still lists articles from months back (#245).
         */
        const val READ_MARKS_KEPT_MS = 730L * 24 * 60 * 60 * 1000

        /** Bounds storage for feeds that put entire books in one article. */
        const val MAX_HTML_LENGTH = 200_000

        /** Longer than any real title or author name. */
        const val MAX_NAME_LENGTH = 2_000

        /** Longer than any real address. */
        const val MAX_LINK_LENGTH = 8_000

        /** [url], or null when it is absurdly long. */
        fun shortLink(url: String?): String? = url?.takeIf { it.length <= MAX_LINK_LENGTH }

        /**
         * Whether a feed adds at its end (a serial's chapters) instead of at its start. [arrived] says, in
         * the feed's order, when each known article came in: then what came in later stands lower.
         */
        internal fun addsAtTheEnd(arrived: List<Long>): Boolean = arrived.zipWithNext { above, below -> below.compareTo(above) }.sum() > 0

        /**
         * An article of a broken feed within bounds, or null when even its id is absurdly long: a row
         * over 2 MB can't be read back from the database, and the library wouldn't open again.
         */
        private fun bounded(item: ParsedItem): ParsedItem? {
            if (item.id.length > MAX_LINK_LENGTH) return null
            return item.copy(
                title = item.title.take(MAX_NAME_LENGTH),
                link = shortLink(item.link),
                author = item.author?.take(MAX_NAME_LENGTH),
                imageUrl = shortLink(item.imageUrl),
                authorUrl = shortLink(item.authorUrl),
            )
        }
    }
}
