package to.wim.content.services

import android.database.SQLException
import android.util.Log
import to.wim.content.data.ChangedBy
import to.wim.content.data.Item
import to.wim.content.data.LibraryRepository
import to.wim.content.data.ServiceImport
import to.wim.content.instapaper.InstapaperAccount
import to.wim.content.instapaper.InstapaperClient
import to.wim.content.instapaper.InstapaperReadingList
import to.wim.content.instapaper.InstapaperSession
import to.wim.content.instapaper.InstapaperState
import to.wim.content.sync.SharedInstapaper
import to.wim.content.sync.SyncException
import to.wim.content.sync.SyncProblem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import java.io.IOException

/** How a connected service is doing, for Settings › Connected services. */
sealed interface ServiceStatus {
    /** Not connected. */
    data object None : ServiceStatus

    data object Idle : ServiceStatus

    data object Syncing : ServiceStatus

    /** Just connected: waits for the user to say whether to import what the service has (#251). */
    data object ImportChoice : ServiceStatus

    /** The last sync stopped early; what didn't get through goes next time. */
    data class Failed(
        val problem: ServiceProblem,
    ) : ServiceStatus
}

/**
 * Connects Saved to its services while the app is in use (#109, #145): Instapaper, when connected.
 * Connecting asks once whether to import what the service has ([chooseImport], #251); from then on
 * everything in Saved syncs both ways, highlights included (#164). Syncs when started, a moment
 * after Saved changes, on refresh and on request; never in the background. Disconnecting forgets
 * what was synced and keeps Saved.
 */
class ServiceManager(
    private val scope: CoroutineScope,
    private val library: LibraryRepository,
    private val instapaper: InstapaperAccount,
    private val http: OkHttpClient,
    /** What was imported from each service, or null before its import (a setting, #145). */
    private val importOf: suspend (String) -> ServiceImport? = { null },
    /** Records an import, or forgets it (null) when the service is disconnected. */
    private val recordImport: suspend (String, ServiceImport?) -> Unit = { _, _ -> },
    /** The text Content shows for a saved item, sent with it to a service that takes it (#247). */
    private val textOf: suspend (Item) -> String? = { null },
    private val clock: () -> Long = System::currentTimeMillis,
    /** Mark incoming newsletters as unread (the setting, Newsletters). */
    private val markNewslettersUnread: () -> Boolean = { false },
    /**
     * Brings the Content account in step first; gives why that didn't work (null when it did, or without one). What
     * Instapaper is told must be known to the other devices first, or they take it for a change made there.
     */
    private val accountReady: suspend () -> SyncProblem? = { null },
    /** What was last seen at Instapaper as the Content account keeps it, for this user and sign-in; null without an account. */
    private val sharedNotes: suspend (user: String, token: String, own: ServiceState) -> SharedNotes? = { _, _, _ -> null },
) {
    private val _statuses = MutableStateFlow<Map<String, ServiceStatus>>(emptyMap())

    /** Each connected service's status, by id. */
    val statuses: StateFlow<Map<String, ServiceStatus>> = _statuses.asStateFlow()

    private val _notCopied = MutableStateFlow<Map<String, Set<String>>>(emptyMap())

    /** The highlights a service refused for its plan's limit (#164), by item key: "Not in Instapaper". */
    val notCopied: StateFlow<Map<String, Set<String>>> = _notCopied.asStateFlow()

    private val lock = Mutex()

    /** The connected services, by id, in a fixed order (Instapaper first). */
    @Volatile
    private var services: Map<String, ReadingListService> = emptyMap()

    /** A sync waits for the account to be reached again ([accountSynced]). */
    @Volatile
    private var waiting = false

    /** The answer to "Import from Instapaper?" until the sync that does it, by service. */
    private val choices = java.util.concurrent.ConcurrentHashMap<String, Boolean>()

    /** Another device has the turn: a sync after it. */
    private var later: Job? = null

    private var started = false

    @OptIn(FlowPreview::class)
    fun start() {
        if (started) return
        started = true
        scope.launch {
            var last: InstapaperSession? = null
            instapaper.state
                // A sign-in that can't be read now is no sign-out: nothing is forgotten for it.
                .filter { it != InstapaperState.Loading && it != InstapaperState.Unreadable }
                .map { (it as? InstapaperState.SignedIn)?.session }
                .distinctUntilChanged { a, b -> a?.token == b?.token }
                .collect { session ->
                    val service = session?.let { InstapaperReadingList(InstapaperClient(http, it.token), token = it.token) }
                    if (service != null && SharedInstapaper.sameUser(last, session)) {
                        // Another token for the same Instapaper user (from another device, through the
                        // Content account): what was synced still holds.
                        services = services + (InstapaperReadingList.ID to service)
                    } else {
                        connect(InstapaperReadingList.ID, service, session?.userId?.toString())
                    }
                    last = session
                    if (services.isNotEmpty()) sync()
                }
        }
        scope.launch {
            // A change to Saved: its items' core, progress and note. What another device changed waits
            // longer: that device tells Instapaper itself, and has the turn until it did.
            library.library
                .filterNotNull()
                .map { lib -> lib.items.filter { it.readingList != null }.associate { it.key to core(it) } }
                .distinctUntilChanged()
                .drop(1)
                .debounce { if (library.lastChangeBy == ChangedBy.Account) OTHERS_DELAY_MS else CHANGE_DELAY_MS }
                .collect { sync(full = false) }
        }
    }

    private suspend fun connect(
        id: String,
        service: ReadingListService?,
        /** Whose reading list it is there; null when that isn't known. */
        user: String?,
    ) {
        lock.withLock {
            // Disconnected (or another account): what was synced, and the import, belong to the old
            // connection. Also when that was another app session, or the phone this one was restored from.
            val known = library.serviceUser(id)
            val another = service != null && known != null && user != null && known != user
            if (services[id] != null || another) {
                library.saveServiceState(id, library.serviceState(id), null)
                if (service == null || another) recordImport(id, null)
            }
            // Disconnected, and the app was killed before that was forgotten. The import's record stays: it may
            // be the account's, from a device that is connected.
            if (service == null && services[id] == null) library.serviceState(id).let { if (it != ServiceState()) library.saveServiceState(id, it, null) }
            if (service != null && user != null) library.setServiceUser(id, user)
            services = (services - id).let { if (service != null) it + (id to service) else it }.toSortedMap(compareBy { ORDER.indexOf(it) }).toMap()
        }
        _statuses.update { if (service == null) it - id else it + (id to ServiceStatus.Idle) }
        lock.withLock { refreshNotCopied() }
    }

    /**
     * Another Content account takes this device (sync/AccountSwitch.kt): every service is disconnected
     * here only, once a sync that is running has finished, and what was synced with it is forgotten.
     * The library can then be emptied without anything being removed at the service, and the
     * connection isn't carried into the new account. The old account's other devices stay connected.
     */
    suspend fun leave() {
        lock.withLock {
            services = emptyMap()
            for (id in ORDER) {
                library.saveServiceState(id, library.serviceState(id), null)
                recordImport(id, null)
            }
            library.forgetEditedAt()
            _statuses.value = emptyMap()
            _notCopied.value = emptyMap()
            choices.clear()
        }
        instapaper.leave()
    }

    private suspend fun refreshNotCopied() {
        val notCopied = HashMap<String, MutableSet<String>>()
        for (id in services.keys) {
            val state = library.serviceState(id)
            for ((key, links) in state.highlights) {
                val refused = HighlightCopy.notCopied(links)
                if (refused.isNotEmpty()) notCopied.getOrPut(key) { HashSet() } += refused
            }
        }
        _notCopied.value = notCopied
    }

    /** The connected services' ids, Instapaper first. */
    val connected: List<String> get() = services.keys.toList()

    /**
     * Syncs every connected service ([syncAll]). Storage that fails (it is full) must not end what
     * called it: the next sync tries again.
     */
    suspend fun sync(full: Boolean = true) {
        try {
            if (services.isEmpty()) return
            // Before [lock]: another account taking this device waits for it while it holds the account's.
            // Set first: the account's sync may end while this asks.
            waiting = true
            val problem = accountReady()
            if (problem != null) {
                val why = if (problem == SyncProblem.Offline) ServiceProblem.Offline else ServiceProblem.Account
                _statuses.update { all -> all.mapValues { (_, status) -> if (status == ServiceStatus.ImportChoice) status else ServiceStatus.Failed(why) } }
                return
            }
            waiting = false
            syncAll(full)
        } catch (e: SQLException) {
            stopped(e)
        } catch (e: IOException) {
            stopped(e)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Anything unforeseen ends this sync only: thrown on, it would end the watching for changes with it.
            stopped(e, ServiceStatus.Failed(ServiceProblem.Refused))
        }
    }

    /** The Content account was synced: what waited for that goes on. */
    fun accountSynced() {
        if (!waiting) return
        waiting = false
        scope.launch { sync() }
    }

    private fun stopped(
        e: Exception,
        status: ServiceStatus = ServiceStatus.Idle,
    ) {
        Log.w("RssReader", "Service sync stopped", e)
        _statuses.update { all -> all.mapValues { (_, was) -> if (was == ServiceStatus.Syncing) status else was } }
    }

    /**
     * Syncs every connected service; [full] is false for the quick sync after a change. A service
     * just connected waits until [chooseImport] says whether to bring in what it has.
     */
    private suspend fun syncAll(full: Boolean) {
        for ((id, service) in services) {
            lock.withLock {
                // Disconnected while this waited: nothing of that connection is synced any more.
                if (services[id] !== service) return@withLock
                syncOne(id, service, full)
            }
        }
        lock.withLock { refreshNotCopied() }
    }

    private suspend fun syncOne(
        id: String,
        service: ReadingListService,
        full: Boolean,
    ) {
        var own = library.serviceState(id)
        var shared = shared(service, own)
        if (shared != null && SharedNotes.outOfDate(own, importOf(id))) {
            library.saveServiceState(id, own, ServiceState())
            own = ServiceState()
            shared = shared(service, own)
        }
        val elsewhere = HashSet<String>()
        for (other in services.keys) {
            if (other != id) library.serviceState(other).rows.filterValues { it.linked }.keys.forEach { elsewhere += it }
        }
        var kept = own
        val keep: suspend (ServiceState) -> Unit = { next ->
            library.saveServiceState(id, kept, next)
            kept = next
        }
        val keeper: Keeper = shared ?: OwnNotes(own, { change -> library.edit(ChangedBy.Service, change) }, clock, keep)
        _statuses.update { it + (id to ServiceStatus.Syncing) }
        var asks = false
        var problem: ServiceProblem? = null
        try {
            val wait = shared?.open()
            if (wait != null) {
                // Another device does it now, and saves what it takes in: this one goes on after it.
                _statuses.update { it + (id to ServiceStatus.Idle) }
                syncAfter(wait)
                return
            }
            if (importOf(id) == null) {
                // Just connected: the user says first whether to import what the service has (#251). Not
                // when another device of the account did.
                if (keeper.notes.rows.isEmpty() && keeper.notes.cursor == null) {
                    val everything = choices.remove(id)
                    if (everything == null) {
                        asks = true
                    } else {
                        val imported = ServiceSync.import(service, keeper, everything)
                        problem = imported.problem
                        if (problem == null) recordImport(id, ServiceImport(clock(), imported.imported, everything))
                    }
                } else {
                    recordImport(id, ServiceImport(clock(), 0, true))
                }
            }
            if (!asks && problem == null) problem = round(service, keeper, full, elsewhere)
        } catch (e: ServiceException) {
            problem = e.problem
        } catch (e: SyncException) {
            problem = ServiceSync.problemOf(e)
        } finally {
            withContext(NonCancellable) { shared?.close() }
        }
        // Another device went on, or may have: the rest goes after it.
        if (shared != null && problem == ServiceProblem.Stopped && services[id] === service) syncAfter(SharedNotes.MAX_WAIT_MS)
        // This device's own copy, for when it is signed out of the account.
        if (problem != ServiceProblem.Stopped && !asks) keep(keeper.notes.state())
        val status =
            when (problem) {
                null -> if (asks) ServiceStatus.ImportChoice else ServiceStatus.Idle
                ServiceProblem.Stopped -> ServiceStatus.Idle
                else -> ServiceStatus.Failed(problem)
            }
        _statuses.update { if (id in services) it + (id to status) else it - id }
        if (problem == ServiceProblem.SignedOut) (service as? InstapaperReadingList)?.let { instapaper.refused(it.token) }
    }

    /** The sync, and then the highlights of each article in step with the service (#164). */
    private suspend fun round(
        service: ReadingListService,
        keeper: Keeper,
        full: Boolean,
        elsewhere: Set<String>,
    ): ServiceProblem? {
        val result =
            ServiceSync.run(
                service, keeper,
                full = full, editedAt = library.editedAt, elsewhere = elsewhere, textOf = textOf, now = clock(), markNewslettersUnread = markNewslettersUnread(),
            )
        if ((result.problem != null && !result.partly) || service !is HighlightService) return result.problem
        val look = lookAt.toSet()
        lookAt.removeAll(look)
        return HighlightCopy.copy(service, service.id, keeper, clock(), look) ?: result.problem
    }

    private suspend fun shared(
        service: ReadingListService,
        own: ServiceState,
    ): SharedNotes? {
        val token = (service as? InstapaperReadingList)?.token ?: return null
        val session = instapaper.session()?.takeIf { it.token == token } ?: return null
        return sharedNotes(SharedNotes.userOf(session.userId, token), token, own)
    }

    private fun syncAfter(wait: Long) {
        later?.cancel()
        later =
            scope.launch {
                delay(wait)
                // The sync itself isn't this job's: another wait would end it halfway.
                scope.launch { sync() }
            }
    }

    /**
     * Sends the services that have saved item [key] its new text, [content] (#468): the whole
     * article, which replaced a preview in the account. One that doesn't have it yet gets that text
     * when it is added.
     */
    suspend fun resendText(
        key: String,
        content: String,
    ) {
        for ((id, service) in services) {
            lock.withLock {
                if (services[id] !== service) return@withLock
                try {
                    resendText(id, service, key, content)
                } catch (e: ServiceException) {
                    Log.w("RssReader", "Text not sent", e)
                } catch (e: SyncException) {
                    Log.w("RssReader", "Text not sent", e)
                }
            }
        }
    }

    private suspend fun resendText(
        id: String,
        service: ReadingListService,
        key: String,
        content: String,
    ) {
        val own = library.serviceState(id)
        // With an account only what is in it counts: this device's own copy may be older ([syncOne]).
        val shared = shared(service, ServiceState())
        val state = shared?.known() ?: own
        val next = ServiceSync.resendText(service, state, key, content) ?: return
        val sent = next.rows.getValue(key).remoteId
        if (sent == state.rows[key]?.remoteId) return
        if (shared == null) return library.saveServiceState(id, state, next)
        // Another device has the turn: its next look at the service finds the new id by the address.
        try {
            if (shared.open() != null) return
            shared.note { notes ->
                notes.rows[key]?.takeIf { it.remoteId != sent }?.let {
                    // Another bookmark now, without what the old one had: see ServiceSync.resendText.
                    notes.rows[key] = ServiceSync.madeAgain(it, sent)
                    notes.links.remove(key)
                }
            }
        } finally {
            shared.close()
        }
    }

    /**
     * The answer to the question asked when [id] was connected (#251): bring in everything it has
     * now ([everything]), or nothing. Either way, from then on everything in Saved syncs both ways.
     */
    suspend fun chooseImport(
        id: String,
        everything: Boolean,
    ) {
        if (id !in services) return
        choices[id] = everything
        sync()
    }

    /** Saved items whose highlights are looked up at the service on the next sync (opened in the reader). */
    private val lookAt: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    /**
     * An article opened in the reader (#164): its highlights at the service are looked up now, so
     * ones made in the service's own apps come in, even when nothing here changed.
     */
    fun lookAtHighlights(key: String) {
        if (services.isEmpty()) return
        lookAt += key
        scope.launch { sync(full = false) }
    }

    private data class Core(
        val key: String,
        val state: Any?,
        val folder: String?,
        val liked: Boolean,
        val tags: List<String>,
        val title: String,
        val note: String,
        val progress: Int,
        /** Each highlight's id and note: a new, changed or deleted one is copied (#164). */
        val highlights: List<Pair<String, String>>,
    )

    private fun core(item: Item) =
        Core(item.key, item.readingList?.state, item.folder, item.liked, item.tags, item.title, item.note, (item.progress * 100).toInt(), item.highlights.map { it.id to it.note })

    private companion object {
        /** A row of changes (archiving several, tagging) goes as one sync. */
        const val CHANGE_DELAY_MS = 2_000L

        /** What came from the account waits this long, as in the web app. */
        const val OTHERS_DELAY_MS = 5_000L

        val ORDER = listOf(InstapaperReadingList.ID)
    }
}
