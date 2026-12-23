package to.wim.content.data

import android.content.Context
import android.database.SQLException
import android.database.sqlite.SQLiteException
import android.util.Log
import to.wim.content.data.db.ItemTextRow
import to.wim.content.data.db.LibraryDao
import to.wim.content.data.db.LibraryDatabase
import to.wim.content.data.db.MetaRow
import to.wim.content.data.db.ServiceRowRow
import to.wim.content.data.db.SyncRowRow
import to.wim.content.data.db.SyncedRows
import to.wim.content.feed.FeedFinder
import to.wim.content.feed.FeedParser
import to.wim.content.feed.FetchError
import to.wim.content.feed.FetchException
import to.wim.content.feed.Fetched
import to.wim.content.feed.FindResult
import to.wim.content.feed.NotAFeedException
import to.wim.content.feed.Opml
import to.wim.content.feed.ParsedFeed
import to.wim.content.feed.PageInfo
import to.wim.content.feed.SiteIcon
import to.wim.content.services.ServiceRows
import to.wim.content.services.HighlightCopy
import to.wim.content.services.ServiceState
import to.wim.content.services.ServiceSync
import to.wim.content.sync.ItemRow
import to.wim.content.sync.ItemSyncState
import to.wim.content.sync.ItemsStore
import to.wim.content.sync.Json
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.util.Collections
import java.util.UUID

/** Why a feed could not be refreshed. */
enum class FeedProblem { Offline, NotFound, ServerError, TooLarge, NotAFeed }

/** Result of adding a feed by address. */
sealed interface AddFeedResult {
    data class Added(val feed: Feed) : AddFeedResult

    data object AlreadyAdded : AddFeedResult

    data object InvalidAddress : AddFeedResult

    data object NoFeed : AddFeedResult

    data class Failed(val problem: FeedProblem) : AddFeedResult
}

/** Who changes the library: the user, a connected service (Instapaper) or the Content account. */
enum class ChangedBy { User, Service, Account }

/**
 * The user's library (feeds and articles, the reading list and Bookmarks): kept in a database on
 * the device (Room, data/db), held in memory as one [Library] value, refreshed from the network on
 * request. Every change goes through [update], one at a time, and writes only what changed.
 */
class LibraryRepository(
    context: Context,
    private val scope: CoroutineScope,
    private val fetch: suspend (String) -> Fetched,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val database = LibraryDatabase.open(context)
    private val dao = database.dao()

    private val state = MutableStateFlow<Library?>(null)

    private val loadFailedState = MutableStateFlow(false)

    /** The library couldn't be read from storage: [library] stays null. */
    val loadFailed: StateFlow<Boolean> = loadFailedState.asStateFlow()

    /** `null` until read from storage. */
    val library: StateFlow<Library?> = state.asStateFlow()

    /** One change at a time, so a change always starts from the library the previous one left. */
    private val writeLock = Mutex()

    init {
        open()
    }

    /** Reads the library from storage; also what Retry does after [loadFailed]. */
    fun open() {
        loadFailedState.value = false
        scope.launch {
            try {
                writeLock.withLock { if (state.value == null) state.value = load() }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // Also too little memory for all of it, which is an Error. Not passed on: the app would close at every start.
                Log.w("LibraryRepository", "Couldn't read the library", e)
                loadFailedState.value = true
                return@launch
            }
            dao.deleteServiceTexts()
            // A rough word count from each kept text's length, for reading times; exact once a text is read again.
            _textWords.value = dao.textLengths().associate { it.itemKey to it.length / HTML_CHARS_PER_WORD }
        }
    }

    private suspend fun load(): Library {
        val tables =
            try {
                dao.read()
            } catch (e: SQLiteException) {
                Log.w("LibraryRepository", "Reading again with long texts cut", e)
                dao.shorten()
                dao.read()
            }
        val read = LibraryRows.library(tables)
        val settled = tidied(read)
        if (settled !== read) dao.write(LibraryChanges.between(read, settled))
        return settled
    }

    /** The library once read from storage. */
    suspend fun current(): Library = state.filterNotNull().first()

    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    /** Feeds whose last refresh failed, by address. Kept in memory only. */
    private val _problems = MutableStateFlow<Map<String, FeedProblem>>(emptyMap())
    val problems: StateFlow<Map<String, FeedProblem>> = _problems.asStateFlow()

    private val refreshLock = Mutex()


    /**
     * Changes the stored library in one step and returns a value computed with it, for sync:
     * nothing else can change the library in between. Only what changed is written.
     */
    suspend fun <T> update(
        /** False halfway a sync: the tags came in, the articles with their new names not yet, and a tag renamed or removed elsewhere would be made again from the old name. */
        tagsToo: Boolean = true,
        by: ChangedBy = ChangedBy.User,
        change: (Library) -> Pair<Library, T>,
    ): T = updateWith(tagsToo, by, along = { null }, change)

    /** What a sync stores in the same step as the library. */
    private class Along(
        val items: SyncedRows? = null,
        val base: String? = null,
    )

    private suspend fun <T> updateWith(
        tagsToo: Boolean,
        by: ChangedBy,
        along: (T) -> Along?,
        change: (Library) -> Pair<Library, T>,
    ): T {
        // Read from storage first: that takes the lock too.
        current()
        // A change that has begun is finished, also when what asked for it ends (its screen closed).
        return withContext(NonCancellable) {
            writeLock.withLock {
                val old = current()
                val (changed, value) = change(old)
                val updated = tidied(changed, tagsToo)
                val changes = if (updated === old) LibraryChanges() else LibraryChanges.between(old, updated)
                val with = along(value)
                if (with != null) dao.writeWith(changes, with.items, with.base) else if (!changes.isEmpty) dao.write(changes)
                if (updated !== old) {
                    if (by == ChangedBy.User) stamp(old, updated)
                    lastChangeBy = by
                    state.value = updated
                }
                value
            }
        }
    }

    /** Changes the library during a sync of the account's document, and stores the base it reached ([syncBase]) with it when there is one. */
    suspend fun <T> updateWithBase(
        base: String?,
        change: (Library) -> Pair<Library, T>,
    ): T = updateWith(tagsToo = false, by = ChangedBy.Account, along = { base?.let { Along(base = it) } }, change)

    /** The library with what was synced of its items ([from] is what is stored now), changed together ([ItemsStore]). */
    fun itemsStore(
        from: ItemSyncState,
        by: ChangedBy,
        tagsToo: Boolean,
    ): ItemsStore =
        object : ItemsStore {
            private var stored = from

            override suspend fun edit(change: (Library) -> Pair<Library, ItemSyncState?>): Library {
                val (library, state) =
                    updateWith(tagsToo, by, along = { (_, next) -> next?.let { Along(items = rowsBetween(stored, it)) } }) { library ->
                        change(library).let { it.first to it }
                    }
                if (state != null) stored = state
                return library
            }
        }

    /** The account's document as last synced (sync/SyncManager.kt); null when there is none. */
    suspend fun syncBase(): String? = dao.meta(LibraryDao.SYNC_BASE)

    /** Who made the last change. */
    @Volatile
    var lastChangeBy = ChangedBy.User
        private set

    private val changedAt = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /**
     * When the user last changed each saved item here, by key, for "the later change wins" with a
     * service (in memory). Not what a sync brought: that is as old as it was there.
     */
    val editedAt: Map<String, Long> get() = HashMap(changedAt)

    fun forgetEditedAt() = changedAt.clear()

    private fun stamp(
        old: Library,
        new: Library,
    ) {
        if (old.items === new.items) return
        val before = old.items.associateBy { it.key }
        val now = clock()
        // What the page itself fills in after a save is no change of the user's.
        for (i in new.items) if (before[i.key]?.copy(description = i.description, imageUrl = i.imageUrl) != i) changedAt[i.key] = now
    }

    /** Changes the stored library in one step and returns it. */
    suspend fun edit(
        by: ChangedBy = ChangedBy.User,
        change: (Library) -> Library,
    ): Library = update(by = by) { library -> change(library).let { it to it } }

    /**
     * Fills in what a saved link lacks (an added or shared link): the page's title, description and
     * picture, read from the page itself. Leaves the item alone when the page can't be read.
     */
    suspend fun describe(itemKey: String) {
        val item = current().item(itemKey) ?: return
        if (!item.needsDescription()) return
        // Instapaper's page for an email needs its sign-in: nothing to read there.
        if (InstapaperLinks.bookmarkId(item.url) != null) return
        val info =
            try {
                val page = fetch(item.url)
                PageInfo.parse(page.text(), page.url)
            } catch (_: FetchException) {
                return
            }
        edit { library -> library.changeItem(itemKey) { it.describedBy(info) } }
    }

    /** About how many words the longest text kept for each item has, by item key, for reading times. */
    private val _textWords = MutableStateFlow<Map<String, Int>>(emptyMap())
    val textWords: StateFlow<Map<String, Int>> = _textWords.asStateFlow()

    /** What this device last synced of the account's items (sync/ItemSync.kt). */
    suspend fun itemSyncState(): ItemSyncState {
        val rows =
            dao.syncRows().mapNotNull { row ->
                @Suppress("UNCHECKED_CAST")
                val data = runCatching { Json.parse(row.data) }.getOrNull() as? Map<String, Any?> ?: return@mapNotNull null
                row.key to ItemRow(row.key, row.version, data)
            }.toMap()
        return ItemSyncState(dao.meta(LibraryDao.ITEMS_VERSION)?.toLongOrNull() ?: 0, rows)
    }

    /** From [previous] to [next]: only the rows that changed. */
    private fun rowsBetween(
        previous: ItemSyncState,
        next: ItemSyncState,
    ): SyncedRows {
        // Deleted rows aren't kept: saving that key again later costs one conflict, which brings the deletion back.
        val put = next.rows.values.filter { it.data != null && previous.rows[it.key] != it }.map { SyncRowRow(it.key, it.version, Json.write(it.data)) }
        val delete = previous.rows.keys.filter { next.rows[it]?.data == null }
        return SyncedRows(put, delete, next.version)
    }

    /** What this device last saw of the reading list at [service] (services/ServiceSync.kt). */
    suspend fun serviceState(service: String): ServiceState {
        val rows = dao.serviceRows(service).mapNotNull { row -> ServiceRows.decode(row.data)?.let { row.itemKey to it } }.toMap()
        val stored = ServiceState(dao.meta("$service-cursor")?.ifEmpty { null }, rows, ServiceRows.decodeOrigins(dao.meta("$service-origins")), HighlightCopy.decode(dao.meta("$service-highlights")))
        // Keys from before #253 follow the items (joinDuplicateItems), stored at once so they move only once.
        val settled = ServiceSync.rekey(stored)
        if (settled !== stored && stored.cursor != null) saveServiceState(service, stored, settled)
        return settled
    }

    /** Stores [next] after a service sync that started from [previous]; null forgets the service (signed out). */
    suspend fun saveServiceState(
        service: String,
        previous: ServiceState,
        next: ServiceState?,
    ) {
        if (next == null) {
            dao.writeServiceRows(service, emptyList(), emptyList(), null)
            return
        }
        val (changed, delete) = ServiceRows.difference(previous.rows, next.rows)
        dao.writeServiceRows(
            service,
            changed.map { (key, entry) -> ServiceRowRow(service, key, ServiceRows.encode(entry)) },
            delete,
            next.cursor ?: "",
            ServiceRows.encodeOrigins(next.origins).takeIf { next.origins != previous.origins },
            HighlightCopy.encode(next.highlights).takeIf { next.highlights != previous.highlights },
        )
    }

    /** The id of the Instapaper user (or another service's) whose reading list [serviceState] is about; null when not known. */
    suspend fun serviceUser(service: String): String? = dao.meta("$service-user")

    suspend fun setServiceUser(
        service: String,
        user: String,
    ) = dao.putMeta(MetaRow("$service-user", user))

    /** The id of the account this library belongs to (sync/AccountSwitch.kt), also on a phone it was restored on; null when none. */
    suspend fun owner(): String? = dao.meta(LibraryDao.OWNER)

    suspend fun setOwner(accountId: String) {
        if (owner() != accountId) dao.putMeta(MetaRow(LibraryDao.OWNER, accountId))
    }

    /** Forgets what was synced with the account (signed out, or another account). */
    suspend fun forgetSynced() = dao.clearSynced()

    /** The text kept with item [itemKey] ([putText]); null when there is none, or it can't be read. */
    suspend fun text(
        itemKey: String,
        source: String,
    ): String? =
        try {
            dao.text(itemKey, source)
        } catch (e: SQLException) {
            Log.w("RssReader", "Text not read", e)
            null
        }

    suspend fun putText(
        itemKey: String,
        source: String,
        html: String,
    ) {
        dao.putText(ItemTextRow(itemKey, source, html, clock()))
        val words = ReadingLists.words(html)
        _textWords.update { if ((it[itemKey] ?: 0) >= words) it else it + (itemKey to words) }
    }

    /**
     * Downloads every feed (a few at a time) and then merges all results at once, so the list
     * changes in one step, in date order. Returns the number of feeds that failed. A refresh that
     * is already running is not started twice: it also takes the feeds that were added meanwhile.
     */
    suspend fun refreshAll(): Int {
        if (!refreshLock.tryLock()) return 0
        try {
            _refreshing.value = true
            val tried = HashSet<String>()
            val problems = HashMap<String, FeedProblem>()
            while (true) {
                val feeds = current().feeds.filter { tried.add(it.url) }
                if (feeds.isEmpty() && tried.isNotEmpty()) break
                val permits = Semaphore(PARALLEL_DOWNLOADS)
                val results =
                    coroutineScope {
                        feeds
                            .map { feed -> async { permits.withPermit { feed.url to download(feed.url) } } }
                            .awaitAll()
                    }
                val downloads = results.mapNotNull { (url, result) -> result.getOrNull()?.let { url to it } }.toMap()
                if (downloads.isNotEmpty()) edit { it.mergeAll(downloads, clock()) }
                findMissingIcons()
                results.forEach { (url, result) -> result.exceptionOrNull()?.let { problems[url] = (it as ProblemException).problem } }
                _problems.value = problems.toMap()
                if (feeds.isEmpty()) break
            }
            return problems.size
        } finally {
            _refreshing.value = false
            refreshLock.unlock()
        }
    }

    /** Feeds whose icon was looked for in this app session, so a site without one isn't asked every time. */
    private val iconsTried: MutableSet<String> = Collections.synchronizedSet(HashSet())

    /**
     * Looks up the website icon of feeds that have none yet (a few at a time): the icon the home
     * page announces, or else the site's /favicon.ico.
     */
    private suspend fun findMissingIcons() {
        val feeds = current().feeds.filter { it.iconUrl == null && iconsTried.add(it.url) }
        if (feeds.isEmpty()) return
        val permits = Semaphore(PARALLEL_DOWNLOADS)
        val found =
            coroutineScope {
                feeds
                    .map { feed -> async { permits.withPermit { feed.url to findIcon(feed) } } }
                    .awaitAll()
            }.mapNotNull { (url, icon) -> icon?.let { url to it } }
        if (found.isEmpty()) return
        edit { library -> found.fold(library) { lib, (url, icon) -> lib.setFeedIcon(url, icon) } }
    }

    private suspend fun findIcon(feed: Feed): String? {
        val home = SiteIcon.homePage(feed.siteUrl, feed.url) ?: return null
        return try {
            val page = fetch(home)
            SiteIcon.fromPage(page.text(), page.url) ?: SiteIcon.fallback(page.url)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    private class ProblemException(
        val problem: FeedProblem,
    ) : Exception()

    private suspend fun download(url: String): Result<ParsedFeed> =
        try {
            val load: suspend (String) -> ParsedFeed = { page -> fetch(page).let { FeedParser.parse(it.bytes, it.url, it.charset) } }
            Result.success(NewsletterPages.readOn(url, load(url), current().articles.filter { it.feedUrl == url }.mapTo(HashSet()) { it.id }, load))
        } catch (e: FetchException) {
            Result.failure(ProblemException(e.error.toProblem()))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Also a feed that trips the reader in a way nobody foresaw: that feed fails, not the refresh of all.
            Result.failure(ProblemException(FeedProblem.NotAFeed))
        }

    /** Finds and adds the feed behind [input], in [folderId] when given (the folder being viewed). */
    suspend fun addFeed(
        input: String,
        folderId: String? = null,
    ): AddFeedResult =
        when (val result = FeedFinder(fetch).find(input)) {
            FindResult.InvalidAddress -> AddFeedResult.InvalidAddress

            FindResult.NoFeed -> AddFeedResult.NoFeed

            is FindResult.Failed -> AddFeedResult.Failed(result.error.toProblem())

            is FindResult.Found -> {
                val feed = Feed(url = result.url, title = result.feed.title.ifBlank { result.url }, siteUrl = Library.shortLink(result.feed.siteUrl))
                var added = false
                edit { library ->
                    if (library.follows(feed.url)) {
                        library
                    } else {
                        added = true
                        library.addFeed(feed.copy(folderId = folderId?.takeIf { library.folder(it) != null })).merge(feed.url, result.feed, clock())
                    }
                }
                // In the background: the dialog shouldn't wait for the website.
                if (added) scope.launch { findMissingIcons() }
                if (added) AddFeedResult.Added(feed) else AddFeedResult.AlreadyAdded
            }
        }

    suspend fun removeFeed(url: String) {
        edit { it.removeFeed(url) }
        _problems.update { it - url }
    }

    suspend fun setRead(
        key: String,
        read: Boolean,
    ) {
        edit { it.setRead(key, read) }
    }

    /** Adds the feeds of an OPML file, with their folders. Returns how many were new. */
    suspend fun importOpml(bytes: ByteArray): Int {
        val entries = Opml.parse(bytes)
        var added = 0
        edit { library ->
            val (updated, count) = library.import(entries) { newFolderId() }
            added = count
            updated
        }
        return added
    }

    suspend fun exportOpml(title: String): String = Opml.write(title, current().toOpmlEntries())

    /** Creates a folder and returns its id. */
    suspend fun addFolder(
        title: String,
        icon: String,
    ): String {
        // A topic's name is never there twice: a taken name gives the topic that has it.
        val id = newFolderId()
        var result = id
        edit { library ->
            library.topicNamed(title)?.let { result = it.id }
            library.addTopic(id, title, icon)
        }
        return result
    }

    suspend fun updateFolder(
        id: String,
        title: String?,
        icon: String?,
    ) {
        // Its saved articles follow; renaming it to another topic's name joins the two.
        edit { it.renameTopic(id, title, icon) }
    }

    suspend fun removeFolder(id: String) {
        // Its feeds and saved articles stay, without the topic.
        edit { it.removeTopic(id) }
    }

    /** Topics in a new order (Manage topics). */
    suspend fun reorderTopics(ids: List<String>) {
        edit { it.reorderTopics(ids) }
    }

    /** One topic's feeds in a new order (a topic page); null for the feeds without a topic. */
    suspend fun reorderFeedsIn(
        topicId: String?,
        urls: List<String>,
    ) {
        edit { it.reorderFeedsIn(topicId, urls) }
    }

    suspend fun moveFeed(
        url: String,
        folderId: String?,
    ) {
        edit { it.moveFeed(url, folderId) }
    }

    /** A feed dragged into another topic in Manage feeds, with that topic's new order. */
    suspend fun moveFeedInto(
        url: String,
        topicId: String?,
        urls: List<String>,
    ) {
        edit { it.moveFeedInto(url, topicId, urls) }
    }

    suspend fun renameFeed(
        url: String,
        title: String,
    ) {
        edit { it.renameFeed(url, title) }
    }

    /** Stores the order (and folders) the user dragged feeds and folders into. */
    suspend fun arrange(rows: List<FeedArrangement.Row>) {
        edit { FeedArrangement.apply(it, rows) }
    }

    /** Marks the selection as read and returns what was unread, for Undo. */
    suspend fun setRead(
        keys: Set<String>,
        read: Boolean,
    ) {
        edit { it.setRead(keys, read) }
    }

    private fun newFolderId(): String = UUID.randomUUID().toString()

    private fun FetchError.toProblem(): FeedProblem =
        when (this) {
            FetchError.Offline -> FeedProblem.Offline
            FetchError.NotFound -> FeedProblem.NotFound
            FetchError.ServerError -> FeedProblem.ServerError
            FetchError.TooLarge -> FeedProblem.TooLarge
        }

    companion object {
        /**
         * What holds for every library: a folder (filed here or synced in) becomes a tag (#187); items of
         * the same article become one (#253); every tag has its topic, and a feed's tag follows its topic (#186).
         */
        fun tidied(
            library: Library,
            tagsToo: Boolean = true,
        ): Library = Saved.foldersToTags(library).joinDuplicateItems().let { if (tagsToo) it.topicsForTags() else it }.feedFoldersToTags()

        private const val PARALLEL_DOWNLOADS = 4

        /** Article HTML has about this many characters per word, tags included. */
        private const val HTML_CHARS_PER_WORD = 7
    }
}

