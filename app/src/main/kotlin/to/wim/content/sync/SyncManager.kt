package to.wim.content.sync

import to.wim.content.data.NewsletterAddress
import to.wim.content.data.NewsletterAddresses
import to.wim.content.data.NewsletterUnsubscribe
import to.wim.content.R
import android.content.Context
import android.database.SQLException
import android.util.Log
import androidx.datastore.core.DataStore
import androidx.datastore.core.DataStoreFactory
import androidx.datastore.core.Serializer
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.dataStoreFile
import to.wim.content.data.Item
import to.wim.content.services.ServiceException
import to.wim.content.services.ServiceProblem
import to.wim.content.services.ServiceState
import to.wim.content.services.SharedItems
import to.wim.content.services.SharedNotes
import to.wim.content.instapaper.InstapaperAccount
import to.wim.content.instapaper.InstapaperState
import to.wim.content.data.ChangedBy
import to.wim.content.data.Library
import to.wim.content.data.LibraryRepository
import to.wim.content.data.ReadingLists
import to.wim.content.data.Received
import to.wim.content.data.SharedArticle
import to.wim.content.feed.FetchError
import to.wim.content.feed.FetchException
import to.wim.content.feed.Fetched
import to.wim.content.data.followTopics
import to.wim.content.data.SharedBy
import to.wim.content.data.Sharing
import to.wim.content.data.TakenIn
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import to.wim.content.data.SettingsStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.OkHttpClient
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** What a change must be synced for: the document's part, the items and the read articles. */
private data class SyncedState(
    val document: SyncDocument,
    val items: List<Item>,
    val read: Set<String>,
)

/** What sync is doing, for Settings. */
sealed interface SyncStatus {
    data object Idle : SyncStatus

    data object Syncing : SyncStatus

    data class Failed(val problem: SyncProblem) : SyncStatus
}

/**
 * Syncs feeds, folders, read articles and settings with the user's Reader account (signing in with
 * Instapaper, docs/account.md) while the app is in use: when it comes on screen, whenever another
 * device saved (the live connection), every minute while that connection is down, a moment after a
 * change, on refresh, and on request. Never in the background.
 */
class SyncManager(
    private val context: Context,
    private val scope: CoroutineScope,
    private val library: LibraryRepository,
    private val settings: SettingsStore,
    private val account: ContentAccount,
    /** The Instapaper sign-in, shared by the account's devices (SharedInstapaper). */
    private val instapaper: InstapaperAccount,
    private val http: OkHttpClient,
    /** Loads a page: a newsletter email this phone doesn't have (keepNewsletterTexts). */
    private val fetch: suspend (String) -> Fetched,
    private val clock: () -> Long = System::currentTimeMillis,
    /**
     * Another account than the one this device had is signed in ([AccountSwitch.Step.Replace]): what
     * else belongs to the old one goes (the connected services, notifications), before the library does.
     */
    private val onReplace: suspend () -> Unit = {},
    /** A sync with the account worked: what waited for that can go on (ServiceManager.accountSynced). */
    private val onSynced: () -> Unit = {},
) {
    /**
     * Where the document as this device last saved or read it was kept before it went into the
     * library's database ([LibraryRepository.syncBase]); read once, then emptied.
     */
    private val oldBaseStore: DataStore<String> =
        DataStoreFactory.create(
            serializer = TextSerializer,
            corruptionHandler = ReplaceFileCorruptionHandler { "" },
            scope = scope,
            produceFile = { context.applicationContext.dataStoreFile("sync-base.json") },
        )

    private val takenIn = TakenIn()

    private val _status = MutableStateFlow<SyncStatus>(SyncStatus.Idle)
    val status: StateFlow<SyncStatus> = _status.asStateFlow()

    private val lock = Mutex()

    /**
     * What was synced of the account's items, and the library with them, changes under this one: a
     * sync with the account and one with Instapaper ([sharedNotes]) both do. Taken after [lock] and
     * the ServiceManager's, never before.
     */
    private val itemsLock = Mutex()

    /** The device key of the account the synced items belong to ([settle]); null while they don't belong to one. */
    @Volatile
    private var itemsKey: String? = null

    private var started = false

    /** The account's versions (document and items) this device last saved or read, to skip live messages about them. */
    @Volatile
    private var syncedVersion: Long? = null

    @Volatile
    private var syncedItemsVersion: Long? = null

    /** The tags (by id) whose newsletter addresses were last put in step, and when that last failed. */
    @Volatile
    private var newsletterTags: List<String>? = null

    @Volatile
    private var newsletterFailed: Pair<List<String>, Long>? = null

    @Volatile
    private var live: LiveUpdates? = null

    /** The device key [settle] last saw, once it ran ([settled]). */
    @Volatile
    private var settled = false

    @Volatile
    private var settledKey: String? = null

    /** Starts syncing for this app session (once; later calls do nothing). */
    @OptIn(FlowPreview::class)
    fun start() {
        if (started) return
        started = true
        // The first sync comes from whileVisible, which runs as soon as the app is on screen.
        scope.launch {
            syncedVersion = library.syncBase()?.let(::baseFrom)?.version
            syncedItemsVersion = library.itemSyncState().version
        }
        scope.launch {
            // Signing in or out: [settle] puts the device in step with the account, and a sign-in syncs.
            var first = true
            account.state
                .filter { it != AccountState.Loading }
                .map { accountKeyOf(it) }
                .distinctUntilChanged()
                .collect { key ->
                    try {
                        lock.withLock { settle(account.session()) }
                    } catch (e: SQLException) {
                        // Storage failed: the next sync settles first.
                        Log.w("RssReader", "Not settled", e)
                    } catch (e: IOException) {
                        Log.w("RssReader", "Not settled", e)
                    }
                    if (!first && key != null) sync()
                    first = false
                }
        }
        scope.launch {
            // A change to the library (feeds, folders, items, read marks), a synced setting or the Instapaper sign-in.
            combine(
                library.library.filterNotNull().map { SyncedState(SyncDocument.of(it), it.items, it.articles.filter { a -> a.read }.mapTo(HashSet()) { a -> a.key }) },
                settings.settings.filterNotNull(),
                instapaper.state.filter { it != InstapaperState.Loading },
            ) { state, s, i ->
                val token = (i as? InstapaperState.SignedIn)?.session?.let(SharedInstapaper::encode).orEmpty()
                state.copy(document = state.document.copy(settings = SyncSettings.of(s, instapaperToken = token)))
            }
                .distinctUntilChanged()
                .drop(1)
                .debounce(SyncTiming.CHANGE_DELAY_MS)
                .collect { sync() }
        }
    }

    /** Syncs now, if signed in to an account. */
    suspend fun sync() {
        lock.withLock { syncLocked() }
        if (worked()) onSynced()
    }

    /** The library as the last sync that worked left it, and when: another sync right after it would find nothing. */
    @Volatile
    private var synced: Pair<Library?, Long>? = null

    private suspend fun worked(): Boolean = _status.value == SyncStatus.Idle && accountKey() != null

    /**
     * Makes the account have everything of this device, with a sync when needed: only then a
     * connected service may be told. Null when it has (or there is no account), else why not.
     */
    suspend fun inStep(): SyncProblem? {
        if (accountKey() == null) return null
        return lock.withLock {
            val last = synced
            val fresh = last != null && last.first === library.library.value && clock() - last.second in 0..IN_STEP_MS && _status.value == SyncStatus.Idle
            if (!fresh || instapaper.toForget()) syncLocked()
            (_status.value as? SyncStatus.Failed)?.problem
        }
    }

    /**
     * What was last seen at Instapaper as the account keeps it, for the sign-in [token] of [user];
     * null without an account: then this device keeps it by itself.
     */
    suspend fun sharedNotes(
        user: String,
        token: String,
        own: ServiceState,
    ): SharedNotes? {
        val key = accountKey() ?: return null
        val items =
            object : SharedItems {
                override suspend fun current() = library.current()

                override fun tidy(library: Library) = LibraryRepository.tidied(library)

                override suspend fun <T> use(run: suspend (state: ItemSyncState, store: ItemsStore) -> T): T =
                    itemsLock.withLock {
                        if (itemsKey != key || accountKey() != key) throw SyncException(SyncProblem.SignedOut)
                        if (instapaper.session()?.token != token) throw ServiceException(ServiceProblem.Stopped)
                        val state = library.itemSyncState()
                        run(state, watched(library.itemsStore(state, ChangedBy.Service, tagsToo = true)))
                    }
            }
        return SharedNotes(AccountClient(http, key), user, own, items, clock)
    }

    /** [store], with the account's version it reached known, so the live message about it is skipped. */
    private fun watched(store: ItemsStore) =
        object : ItemsStore {
            override suspend fun edit(change: (Library) -> Pair<Library, ItemSyncState?>): Library {
                var version: Long? = null
                return store.edit { lib -> change(lib).also { version = it.second?.version } }.also { version?.let { syncedItemsVersion = it } }
            }
        }

    /** Syncs unless the last sync was only seconds ago (see [SyncTiming.isDue]). */
    suspend fun syncIfDue() {
        lock.withLock {
            if (!SyncTiming.isDue(settings.settings.filterNotNull().first().lastSyncedAt, clock())) return
            syncLocked()
        }
        if (worked()) onSynced()
    }

    /**
     * Syncs while the app is on screen: now (unless it just did), whenever another device saves,
     * and every minute while the live connection is down. Call it from a coroutine that is
     * cancelled when the app leaves the screen; that also closes the live connection. A sync that
     * has started runs on in the app's scope, so leaving never cuts one off halfway.
     */
    suspend fun whileVisible() =
        coroutineScope {
            scope.launch { sendSignOuts() }
            launch {
                account.state.map { accountKeyOf(it) }.distinctUntilChanged().collect { key ->
                    live?.stop()
                    live =
                        key?.let {
                            LiveUpdates(http, it, scope) { versions ->
                                if (versions.inbox || versions.document != syncedVersion || (versions.items != null && versions.items != syncedItemsVersion)) scope.launch { sync() }
                            }.also(LiveUpdates::start)
                        }
                }
            }
            try {
                while (true) {
                    // The live connection only tells of other devices: a sync that failed is tried again also while it is up.
                    val failed = (_status.value as? SyncStatus.Failed)?.let { it.problem != SyncProblem.SignedOut } == true
                    if (live?.connected != true || failed) scope.launch { syncIfDue() }.join()
                    delay(SyncTiming.VISIBLE_INTERVAL_MS)
                }
            } finally {
                live?.stop()
                live = null
            }
        }

    /** The text stored in the account for saved item [key] (docs/account.md); throws when it can't be asked. */
    suspend fun storedText(key: String): String? = accountKey()?.let { AccountClient(http, it).text(key) }

    /** Stores [html] as saved item [key]'s text unless one is there; gives back the one that is stored. */
    suspend fun storeText(
        key: String,
        html: String,
    ): String? = keyInStep()?.let { AccountClient(http, it).storeText(key, html) }

    /** The saved newsletters (account and item) whose text went to the account while the app runs: once each. */
    private val keptTexts = java.util.concurrent.ConcurrentHashMap.newKeySet<Pair<String, String>>()

    /**
     * Stores the text of saved [newsletters] in the account, like any saved article's (data/SharedText.kt):
     * the email itself is gone after 90 days, or with its tag. A shorter text stored before is replaced. False
     * when one couldn't be stored. Without an account nothing is stored, and no email is deleted either.
     */
    suspend fun keepNewsletterTexts(newsletters: List<NewsletterAddresses.Kept>): Boolean {
        val account = accountKey() ?: return true
        return newsletters.filter { account to it.key !in keptTexts }.chunked(TEXTS_AT_ONCE).all { some ->
            coroutineScope {
                some.map { one -> async { attempt { keepText(one) }.also { if (it) keptTexts += account to one.key } } }.awaitAll()
            }.all { it }
        }
    }

    private suspend fun attempt(run: suspend () -> Boolean): Boolean =
        try {
            run()
        } catch (e: SyncException) {
            false
        } catch (e: FetchException) {
            false
        } catch (e: IOException) {
            false
        }

    private suspend fun keepText(newsletter: NewsletterAddresses.Kept): Boolean {
        val html = NewsletterAddresses.wholeText(newsletter) { fetch(newsletter.url).text() }
        return html.isNullOrEmpty() || keyInStep()?.let { AccountClient(http, it).storeEmail(newsletter.key, html) } != null
    }

    /**
     * Keeps the text of saved [newsletters] whose email goes from this phone (their tag was removed on
     * another device): in the account, or else here with the item, where the reader finds it.
     */
    private suspend fun keepBeforeGone(newsletters: List<NewsletterAddresses.Kept>) {
        if (accountKey() == null) return
        for (one in newsletters) {
            if (keepNewsletterTexts(listOf(one))) continue
            // The library has a long email only in part; an earlier reading may have left all of it.
            val html = one.html.orEmpty()
            if (html.length > library.text(one.key, ReadingLists.EXTRACTED).orEmpty().length) library.putText(one.key, ReadingLists.EXTRACTED, html)
        }
    }

    /**
     * Removes tag [id]; its newsletters are deleted with its address, so the text of the saved ones is in
     * the account first. False, and nothing changed, when that didn't work.
     */
    suspend fun removeTag(id: String): Boolean {
        val before = library.current()
        if (!keepNewsletterTexts(NewsletterAddresses.savedIn(before, id))) return false
        val codes = before.feeds.filter { it.folderId == id }.mapNotNull { NewsletterAddresses.codeOfFeed(it.url) }
        library.removeFolder(id)
        codes.forEach { deleteNewsletter(it) }
        return true
    }

    /**
     * The account's key once this device is in step with it ([settle]), else null: right after another
     * account signed in, the library here, and a service sync still running, are the old one's.
     */
    private suspend fun keyInStep(): String? = accountKey()?.takeIf { settled && it == settledKey }

    /** Replaces saved item [key]'s text with a fuller one loaded with a site's sign-in (#467, #468); true when the account took it. */
    suspend fun replaceText(
        key: String,
        html: String,
    ): Boolean = keyInStep()?.let { AccountClient(http, it).replaceText(key, html) } ?: false

    /** Signs out of the account on the server (this device only), then here. Instapaper stays connected (#166). */
    suspend fun signOut() {
        accountKey()?.let { account.signOutOnServerLater(it) }
        account.forget()
        sendSignOuts()
    }

    /**
     * Tells the server about the sign-outs it doesn't know of: until then it goes on sending this
     * phone the old account's notifications. One that can't be sent (offline) goes when the app is
     * on screen again.
     */
    private suspend fun sendSignOuts() {
        for (key in account.signOutsToSend()) {
            val known =
                try {
                    AccountClient(http, key).signOut()
                    true
                } catch (e: SyncException) {
                    e.problem == SyncProblem.SignedOut
                }
            if (known) account.signedOutOnServer(key)
        }
    }

    /** Whether an account is signed in on this device. */
    suspend fun signedIn(): Boolean = accountKey() != null

    /** The saved newsletters whose text [takeTextsBack] kept here: a second try goes on where the first one stopped. */
    private val takenBack = mutableSetOf<Pair<String, String>>()

    /**
     * The emails go with the account, and so does the text of the saved newsletters: it is kept here first, from
     * the email, or from the account once that is gone. Fails when that didn't work: then they stay there.
     */
    private suspend fun takeTextsBack(account: String) {
        val now = library.current()
        val here = NewsletterAddresses.savedOf(now, now.feeds.map { it.url }).associateBy { it.key }
        for (item in now.items) {
            if (item.readingList == null || !NewsletterAddresses.isNewsletterEmail(item.url) || account to item.key in takenBack) continue
            val own = here[item.key]?.html
            // The email whole, else what the account has, else the part that is here.
            var failed: IOException? = null
            val email =
                try {
                    NewsletterAddresses.wholeText(NewsletterAddresses.Kept(item.key, item.url, own?.takeIf { it.length < Library.MAX_HTML_LENGTH })) { fetch(item.url).text() }
                } catch (e: FetchException) {
                    failed = IOException(e)
                    null
                } catch (e: IOException) {
                    failed = e
                    null
                }
            val stored = email ?: whenAllowed { AccountClient(http, account).text(item.key) }
            // It is there, and couldn't be loaded just now; what is here is only a part of it.
            if (stored == null) failed?.let { throw it }
            val text = stored ?: own
            if (text != null && text.length > library.text(item.key, ReadingLists.EXTRACTED).orEmpty().length) library.putText(item.key, ReadingLists.EXTRACTED, text)
            takenBack += account to item.key
        }
    }

    /** Runs [ask] again after a while when the feed loader says that these are too many questions in a minute. As the web's. */
    private suspend fun <T> whenAllowed(ask: suspend () -> T): T {
        repeat(ALLOWED_TRIES - 1) {
            try {
                return ask()
            } catch (e: SyncException) {
                if (!e.tooSoon) throw e
            }
            delay(ALLOWED_WAIT_MS)
        }
        return ask()
    }

    /** Deletes everything the account keeps, then signs out here. False when the server couldn't be reached. */
    suspend fun deleteAccountData(): Boolean {
        val key = accountKey() ?: return false
        try {
            takeTextsBack(key)
            AccountClient(http, key).deleteAll()
        } catch (e: SyncException) {
            return false
        } catch (e: FetchException) {
            return false
        } catch (e: IOException) {
            return false
        } catch (e: SQLException) {
            // Its texts can't be kept here: then they stay there.
            return false
        }
        account.forget()
        return true
    }

    /** Signs out every other device of the account. False when the server couldn't be reached. */
    suspend fun signOutOtherDevices(): Boolean {
        val key = accountKey() ?: return false
        return try {
            AccountClient(http, key).signOutOthers()
            true
        } catch (e: SyncException) {
            false
        }
    }

    private suspend fun accountKey(): String? = account.session()?.key

    private fun accountKeyOf(state: AccountState): String? = (state as? AccountState.SignedIn)?.session?.key

    /**
     * Puts this device in step with the account signed in, before anything is synced with it and
     * with [lock] held, so a sync that is running finishes with its own account first. Signing in
     * starts with a fresh base (the account's document is combined with this library); signing
     * out, here or because the key no longer works, forgets it. Signing in to another account than
     * the one this device had ([AccountSwitch]) starts from an empty library instead: what is here
     * belongs to the old account, which keeps it, and the new one's library comes down. The account
     * is remembered last, so a step that was cut off is done again the next time.
     */
    private suspend fun settle(session: AccountSession?) {
        val key = session?.key
        val changed = settled && key != settledKey
        if (session == null) {
            if (changed || (!settled && hasBase())) forgetLocked()
        } else {
            val now = AccountRef(AccountSwitch.idOf(session.key), session.email)
            when (AccountSwitch.step(account.lastAccount(), now, changed, library.owner())) {
                AccountSwitch.Step.Keep -> Unit
                AccountSwitch.Step.Combine -> forgetLocked()
                AccountSwitch.Step.Replace -> {
                    onReplace()
                    // First: an empty library next to what was synced of the old account would empty that
                    // account, should this stop halfway and the user go back to it.
                    forgetLocked()
                    library.edit(ChangedBy.Account) { Library() }
                    settings.forgetPersonal()
                    // The old account forgets this device (and where its notifications went), as on signing out.
                    settledKey?.takeIf { AccountSwitch.switches(it, key) }?.let { old ->
                        account.signOutOnServerLater(old)
                        scope.launch { sendSignOuts() }
                    }
                }
            }
            account.rememberLast(now)
            library.setOwner(now.id)
        }
        itemsKey = key
        settled = true
        settledKey = key
    }

    /** The key the account last refused (signed out on another device), until a sync with it works. */
    private var refusedKey: String? = null

    private suspend fun syncLocked() {
        var used: String? = null
        _status.value =
            try {
                val session = account.session()
                settle(session)
                val key = session?.key ?: return
                used = key
                // Signed out on another device: it stays that while it is tried again, with the form to sign in.
                if (refusedKey != key) _status.value = SyncStatus.Syncing
                syncWith(AccountClient(http, key))
                synced = library.library.value to clock()
                settings.setLastSyncedAt(clock())
                refusedKey = null
                SyncStatus.Idle
            } catch (e: SyncException) {
                if (e.problem == SyncProblem.SignedOut) refusedKey = used
                SyncStatus.Failed(if (e.problem != SyncProblem.Storage && used != null && used == refusedKey) SyncProblem.SignedOut else e.problem)
            } catch (e: IOException) {
                Log.w("RssReader", "Sync couldn't store", e)
                SyncStatus.Failed(SyncProblem.Storage)
            } catch (e: SQLException) {
                Log.w("RssReader", "Sync couldn't store", e)
                SyncStatus.Failed(SyncProblem.Storage)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Anything unforeseen ends this sync only: thrown on, it would end the watching for changes with it.
                Log.e("RssReader", "Sync stopped", e)
                SyncStatus.Failed(SyncProblem.ServerError)
            }
    }

    /** Forgets the base and the last sync, so the next account starts by combining this library with its document. */
    private suspend fun forgetLocked() {
        synced = null
        // Before the library's base, which it only counts on top of.
        settings.forgetSynced()
        itemsLock.withLock {
            itemsKey = null
            library.forgetSynced()
        }
        oldBaseStore.updateData { "" }
        syncedVersion = null
        syncedItemsVersion = null
        newsletterTags = null
        newsletterFailed = null
        _status.value = SyncStatus.Idle
    }

    private suspend fun hasBase() = library.syncBase() != null || oldBaseStore.data.first().isNotEmpty()

    /**
     * The account's document as last synced. The Instapaper sign-in in it is kept with the sign-in
     * itself ([InstapaperAccount.shared]): the library is backed up, a sign-in never is. When that
     * can't be found, the version is one the account never had, so the document is read again.
     */
    private suspend fun base(): SyncBase? {
        val old = baseFrom(oldBaseStore.data.first())
        if (library.syncBase() == null && old != null) {
            SyncDocument.decode(old.text)?.let { document ->
                instapaper.follow(SharedInstapaper.Action.None, document.settings[SyncSettings.INSTAPAPER_TOKEN])
                library.updateWithBase(storedBase(old)) { it to Unit }
            }
        }
        if (old != null) oldBaseStore.updateData { "" }
        val stored = library.syncBase()?.let(::baseFrom)?.let { withSettings(it, settings.syncedBase()) } ?: return null
        return withToken(stored, instapaper.shared())?.withoutNew(SyncSettings.known)
    }

    /** [base] as text to store with the library, without the Instapaper sign-in. */
    private fun storedBase(base: SyncBase): String = baseText(withoutToken(base).copy(names = SyncSettings.known))

    private suspend fun syncWith(target: AccountClient) {
        var newFeeds = false
        val topicChanges = mutableListOf<Pair<Map<String, String>, Map<String, String>>>()
        val next =
            SyncRound.run(target, base(), keep = { base -> library.updateWithBase(storedBase(base)) { it to Unit } }) { base, remote, reached ->
                val state = instapaper.loaded()
                val session = (state as? InstapaperState.SignedIn)?.session
                val baseToken = base?.settings?.get(SyncSettings.INSTAPAPER_TOKEN)
                // A sign-in that can't be read now isn't a sign-out: the account's stays as it is.
                val token = if (state == InstapaperState.Unreadable) baseToken else SharedInstapaper.local(session, baseToken)
                var action: SharedInstapaper.Action = SharedInstapaper.Action.None
                val mergedSettings =
                    settings.applySynced(reached?.let(::settingsNote)) { current ->
                        val local = SyncSettings.of(current, base?.settings.orEmpty(), token)
                        val merged = if (remote == null) local else SyncMerge.settings(base?.settings.orEmpty(), local, remote.settings)
                        // Connected or disconnected on another device: the same here (docs/instapaper.md).
                        action = SharedInstapaper.action(session, SyncSettings.instapaperToken(merged))
                        merged to (action is SharedInstapaper.Action.SignIn)
                    }
                if (state == InstapaperState.Unreadable && action == SharedInstapaper.Action.None) action = SharedInstapaper.Action.SignOut
                try {
                    instapaper.follow(action, remote?.settings?.get(SyncSettings.INSTAPAPER_TOKEN))
                } catch (e: IOException) {
                    // Its file can't be written now; the rest still syncs, and without the base this is looked at again.
                    if (state != InstapaperState.Unreadable) throw e
                }
                if (remote != null) {
                    val now = library.current()
                    keepBeforeGone(NewsletterAddresses.savedInGone(now, SyncMerge.merge(base, SyncMerge.localDocument(now), remote).feeds.mapTo(HashSet()) { it.url }))
                }
                // Merged with the library as it is right now, so changes made while the document loaded count.
                val merged =
                    library.updateWithBase(reached?.let(::storedBase)) { current ->
                        val local = SyncMerge.localDocument(current)
                        val merged = (if (remote == null) local else SyncMerge.merge(base, local, remote)).copy(settings = mergedSettings)
                        newFeeds = newFeeds || SyncMerge.hasNewFeeds(current, merged)
                        val followed = if (base == null) current else current.followTopics(base.folders.names(), merged.folders.names())
                        SyncMerge.apply(followed, merged) to merged
                    }
                if (base != null) topicChanges += base.folders.names() to merged.folders.names()
                merged
            }
        val nextToken = SyncDocument.decode(next.text)?.settings?.get(SyncSettings.INSTAPAPER_TOKEN)
        if (instapaper.loaded() != InstapaperState.Unreadable) instapaper.follow(SharedInstapaper.Action.None, nextToken)
        library.updateWithBase(storedBase(next)) { it to Unit }
        syncedVersion = next.version
        itemsLock.withLock { syncItems(target, topicChanges) }
        if (newFeeds) scope.launch { library.refreshAll() }
        keepNewsletters(target)
        scope.launch { keepNewsletterTexts(NewsletterAddresses.savedLately(library.current(), clock())) }
    }

    /** The reading list, Bookmarks and read marks, one row per item (#106), and what others shared. */
    private suspend fun syncItems(
        target: AccountClient,
        topicChanges: List<Pair<Map<String, String>, Map<String, String>>>,
    ) {
        val before = library.itemSyncState()
        val store = watched(library.itemsStore(before, ChangedBy.Account, tagsToo = false))
        var items = ItemSync.run(target, before, clock(), store, SyncRows.becameOf(topicChanges))
        syncedItemsVersion = items.version
        if (instapaper.toForget()) {
            items = forgetNotes(target, items)
            store.keep(items)
            instapaper.forgotten()
        }
        // Both are in now: tags only on articles get their place in the list.
        // The articles follow the tags removed or renamed elsewhere, also those that got one here since
        // (a tag made again here meanwhile is in the list, and stays).
        library.edit(ChangedBy.Account) { lib -> topicChanges.fold(lib) { l, (before, after) -> l.followTopics(before, after + l.folders.associate { it.id to it.title }) } }
        // What other Content users shared (#167): into the app's inbox (#246), then out of the account's.
        val inbox = runCatching { target.inbox() }.getOrDefault(emptyList())
        if (inbox.isNotEmpty()) {
            val fresh = takenIn.fresh(accountKey().orEmpty(), inbox)
            if (fresh.isNotEmpty()) {
                var received: Received? = null
                library.edit { lib ->
                    val (next, got) = Sharing.takeIn(lib, fresh, clock())
                    received = got
                    next
                }
                received?.takeIf { it.count > 0 }?.let { _received.tryEmit(it) }
                takenIn.took(fresh)
            }
            // Saved in the account first: taken out of the inbox before that, they would be on this device only.
            syncedItemsVersion = ItemSync.run(target, items, clock(), store).version
            if (runCatching { target.inboxDone(inbox.map { it.id }) }.isSuccess) takenIn.done(inbox)
        }
    }

    /** Removes from the account what it knew of an Instapaper that was disconnected; what another device writes meanwhile stays. */
    private suspend fun forgetNotes(
        target: AccountClient,
        state: ItemSyncState,
    ): ItemSyncState {
        val rows = HashMap(state.rows)
        val gone = rows.values.filter { it.key.startsWith(SharedNotes.NOTES) && it.data != null }.map { ItemChange(it.key, it.version, null) }
        for (batch in ItemSync.batches(gone)) target.writeItems(batch, quiet = true).saved.keys.forEach(rows::remove)
        return ItemSyncState(state.version, rows)
    }

    private fun List<SyncFolder>.names(): Map<String, String> = associate { it.id to it.title }

    /**
     * Every tag, and No tag, has a newsletter address (NewsletterAddresses): after a sync whose tags
     * differ from the last time, asks the feed loader for the missing ones, removes those whose tag
     * has long been gone, and puts the library's Newsletters feeds in step. A failure (offline, or no
     * addresses on the server) is tried again after a while.
     */
    private suspend fun keepNewsletters(
        target: AccountClient,
        /** False: now, whatever happened before, as the Newsletter feeds page is open. */
        afterSync: Boolean = true,
    ): List<NewsletterAddress>? {
        val current = library.library.filterNotNull().first()
        val folders = current.folders
        val tags = folders.map { it.id }
        if (afterSync) {
            if (tags == newsletterTags) return null
            newsletterFailed?.let { (failedTags, at) -> if (failedTags == tags && clock() - at < NEWSLETTER_RETRY_MS) return null }
        }
        return try {
            var list = target.newsletters()
            // Only right after a sync: before it this device may not have the other devices' tags yet,
            // and an address that goes takes its newsletters along.
            // The text of what was saved of them on a device that didn't know the tag was gone goes to the account first.
            val (orphans, stuck) =
                (if (afterSync) NewsletterAddresses.orphans(current, list, clock()) else emptyList())
                    .partition { keepNewsletterTexts(NewsletterAddresses.savedOf(current, listOf(it.feedUrl))) }
            orphans.forEach { target.deleteNewsletter(it.code) }
            val missing = NewsletterAddresses.missing(folders, list)
            val all =
                try {
                    missing.forEach { target.createNewsletter(it) }
                    stuck.isEmpty()
                } catch (e: SyncException) {
                    // More tags than an account can have addresses, or too many at once: the others still work.
                    false
                }
            if (orphans.isNotEmpty() || missing.isNotEmpty()) list = target.newsletters()
            val title = context.getString(R.string.newsletters_title)
            var added = false
            val now = library.current()
            keepBeforeGone(NewsletterAddresses.savedInGone(now, NewsletterAddresses.reconcile(now, list, title).feeds.mapTo(HashSet()) { it.url }))
            library.edit { lib -> NewsletterAddresses.reconcile(lib, list, title).also { next -> added = next.feeds.any { lib.feed(it.url) == null } } }
            if (afterSync && all) newsletterTags = tags
            newsletterFailed = if (all) null else tags to clock()
            if (added) scope.launch { library.refreshAll() }
            list
        } catch (e: SyncException) {
            newsletterFailed = tags to clock()
            null
        } catch (e: SQLException) {
            newsletterFailed = tags to clock()
            null
        } catch (e: IOException) {
            // Storage on this device failed.
            newsletterFailed = tags to clock()
            null
        }
    }

    private val _received = MutableSharedFlow<Received>(extraBufferCapacity = 4)

    /** What arrived from other Content users (#167), to say so once. */
    val received: SharedFlow<Received> = _received.asSharedFlow()

    /** The name on [email]'s Gravatar profile (#234): "" when it has none, null when it couldn't be asked. Asked once per address while the app runs. */
    suspend fun profileName(email: String): String? {
        val clean = email.trim().lowercase()
        names[clean]?.let { return it }
        val name = accountKey()?.let { key -> runCatching { AccountClient(http, key).profileName(clean) }.getOrNull() }
        if (name != null) names[clean] = name
        return name
    }

    private val names = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** Gives the feed loader this phone's push token (#235), or with null takes it back. False when signed out or it failed. */
    suspend fun setPush(token: String?): Boolean = accountKey()?.let { key -> runCatching { AccountClient(http, key).setPush(token) }.isSuccess } ?: false

    /**
     * This account's newsletter addresses, every tag's made first (and their feeds in step); null when signed out or
     * offline. Under [lock], like a sync: else one account's addresses could land in the library of the next.
     */
    suspend fun newsletters(): List<NewsletterAddress>? =
        lock.withLock {
            try {
                val session = account.session()
                settle(session)
                session?.let { keepNewsletters(AccountClient(http, it.key), afterSync = false) }
            } catch (e: IOException) {
                Log.w("RssReader", "Not settled", e)
                null
            } catch (e: SQLException) {
                Log.w("RssReader", "Not settled", e)
                null
            }
        }

    /** Removes newsletter address [code] (its tag was removed); nothing happens when signed out or offline. */
    /** Asks the feed loader to unsubscribe from newsletter email [emailId] of feed [feedUrl]; null when it couldn't be asked (offline, or a bad answer). */
    suspend fun unsubscribeNewsletter(
        feedUrl: String,
        emailId: String,
    ): NewsletterUnsubscribe.Answer? = runCatching { NewsletterUnsubscriber(http).unsubscribe(feedUrl, emailId) }.getOrNull()

    /** Get a new address for newsletter address [code] (its old one takes mail for 14 more days); null when signed out or it failed. */
    suspend fun renewNewsletter(code: String): NewsletterAddress? = accountKey()?.let { key -> runCatching { AccountClient(http, key).renewNewsletter(code) }.getOrNull() }

    suspend fun deleteNewsletter(code: String) {
        accountKey()?.let { key -> runCatching { AccountClient(http, key).deleteNewsletter(code) } }
    }

    /** Whether [email] has a Content account, or null when it couldn't be asked. */
    suspend fun hasAccount(email: String): Boolean? = accountKey()?.let { key -> runCatching { AccountClient(http, key).hasAccount(email) }.getOrNull() }

    /** Shares with a Content user (#167): [ShareResult] says how it went. */
    suspend fun share(
        to: String,
        items: List<SharedArticle>,
    ): ShareResult {
        val session = account.session() ?: return ShareResult.SignedOut
        // Every account signs in with an email link, so it has an address; one without can't say who shares.
        val email = session.email ?: return ShareResult.SignedOut
        return try {
            if (AccountClient(http, session.key).share(to, SharedBy(email), items)) {
                // Offered first next time, on every device (#235). It was sent, also when that can't be stored.
                try {
                    settings.rememberRecipient(to)
                } catch (_: IOException) {
                }
                ShareResult.Sent
            } else {
                ShareResult.NoAccount
            }
        } catch (e: SyncException) {
            if (e.problem == SyncProblem.Offline) ShareResult.Offline else ShareResult.Failed
        }
    }

    internal companion object {
        /** How many texts of saved newsletters go to the account at the same time. */
        const val TEXTS_AT_ONCE = 4

        const val ALLOWED_TRIES = 6
        const val ALLOWED_WAIT_MS = 15_000L

        /** How long after a failure the newsletter addresses are tried again (unless the tags change). */
        const val NEWSLETTER_RETRY_MS = 10 * 60 * 1000L

        /** [inStep] trusts a sync this recent when nothing changed here since. */
        const val IN_STEP_MS = 10_000L

        /**
         * The stored base, a line each (a document is one line): the version, the document, and since 6.19.2
         * the settings the app knew and what it was saving. Anything else (an older file) is no base.
         */
        fun baseText(base: SyncBase): String = listOf(base.version, base.text, base.names?.joinToString(",").orEmpty(), base.sending.orEmpty()).joinToString("\n")

        fun baseFrom(text: String): SyncBase? {
            val lines = text.split('\n')
            val version = lines[0].toLongOrNull()?.takeIf { lines.size > 1 } ?: return null
            return SyncBase(version, lines[1], lines.getOrNull(3)?.ifEmpty { null }, lines.getOrNull(2)?.ifEmpty { null }?.split(',')?.toSet())
        }

        /**
         * [base] to store with the library, without the Instapaper sign-in: that is kept with the sign-in
         * itself. One that is only being sent isn't there yet, so it is left out.
         */
        fun withoutToken(base: SyncBase): SyncBase {
            val name = SyncSettings.INSTAPAPER_TOKEN
            val token = SyncDocument.decode(base.text)?.settings?.get(name)

            fun apart(text: String): String {
                val document = SyncDocument.decode(text) ?: return text
                val own = document.settings[name]
                if (own.isNullOrEmpty()) return text
                return SyncDocument.encode(document.copy(settings = if (own == token) document.settings + (name to SharedInstapaper.KEPT_APART) else document.settings - name))
            }
            return base.copy(text = apart(base.text), sending = base.sending?.let(::apart))
        }

        /**
         * The settings of [base], to store with this device's settings in the step that merges them with it:
         * the library and its base are stored after that, and a sync can stop in between.
         */
        fun settingsNote(base: SyncBase): String? {
            val document = SyncDocument.decode(base.text) ?: return null
            return baseText(SyncBase(base.version, SyncDocument.encode(SyncDocument(emptyList(), emptyList(), document.settings - SyncSettings.INSTAPAPER_TOKEN))))
        }

        /** The [stored] base with the settings from [note], when this device's were merged with a newer version than that. */
        fun withSettings(
            stored: SyncBase,
            note: String?,
        ): SyncBase {
            if (note == SettingsStore.LOST) {
                // The settings here are the defaults again (their file was damaged), not choices: the account's
                // document is read afresh, and its settings win.
                fun without(text: String) = SyncDocument.decode(text)?.let { SyncDocument.encode(it.copy(settings = it.settings.filterKeys { name -> name == SyncSettings.INSTAPAPER_TOKEN })) }
                return stored.copy(version = SyncBase.NO_VERSION, text = without(stored.text) ?: stored.text, sending = stored.sending?.let(::without))
            }
            val newer = note?.let(::baseFrom)?.takeIf { it.version > stored.version } ?: return stored
            val document = SyncDocument.decode(stored.text) ?: return stored
            val settings = SyncDocument.decode(newer.text)?.settings ?: return stored
            val token = document.settings.filterKeys { it == SyncSettings.INSTAPAPER_TOKEN }
            return stored.copy(text = SyncDocument.encode(document.copy(settings = settings - SyncSettings.INSTAPAPER_TOKEN + token)))
        }

        /** A [stored] base with the Instapaper sign-in back in it; null when there is nothing in it. */
        fun withToken(
            stored: SyncBase,
            shared: String?,
        ): SyncBase? {
            val name = SyncSettings.INSTAPAPER_TOKEN
            val document = SyncDocument.decode(stored.text) ?: return stored.takeIf { it.sending != null }
            if (document.settings[name] != SharedInstapaper.KEPT_APART) return stored
            if (shared.isNullOrEmpty()) return stored.copy(version = SyncBase.NO_VERSION)

            fun whole(text: String): String =
                SyncDocument.decode(text)?.takeIf { it.settings[name] == SharedInstapaper.KEPT_APART }?.let { SyncDocument.encode(it.copy(settings = it.settings + (name to shared))) } ?: text
            return stored.copy(text = whole(stored.text), sending = stored.sending?.let(::whole))
        }
    }
}

private object TextSerializer : Serializer<String> {
    override val defaultValue = ""

    override suspend fun readFrom(input: InputStream): String = input.readBytes().decodeToString()

    override suspend fun writeTo(
        t: String,
        output: OutputStream,
    ) {
        output.write(t.encodeToByteArray())
    }
}

/** How sharing with a Content user went (#167). */
enum class ShareResult { Sent, NoAccount, SignedOut, Offline, Failed }
