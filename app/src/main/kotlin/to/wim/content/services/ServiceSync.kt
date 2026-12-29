package to.wim.content.services

import to.wim.content.data.InstapaperLinks
import to.wim.content.data.Item
import to.wim.content.data.ItemKeys
import to.wim.content.data.Library
import to.wim.content.data.Newsletters
import to.wim.content.data.ReadingListEntry
import to.wim.content.data.ReadingState
import to.wim.content.data.Saved
import to.wim.content.data.changeItem
import to.wim.content.data.cleanTags
import to.wim.content.data.item
import to.wim.content.data.newItem
import to.wim.content.data.putItem
import to.wim.content.data.itemForLink
import to.wim.content.sync.Json
import to.wim.content.sync.SyncException
import to.wim.content.sync.SyncProblem
import to.wim.content.sync.SyncRows
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs

/**
 * What this device last saw at a service: the service's cursor, each article as the service had it
 * by item key (what was last seen or sent: the base for merging, with its id there and whether it is
 * in step with Reader), and where each folder came from there ([ReadingListService.origins]).
 */
data class ServiceState(
    val cursor: String? = null,
    val rows: Map<String, RemoteEntry> = emptyMap(),
    val origins: Map<String, String> = emptyMap(),
    /** What became of each saved article's highlights there (#164), by item key and highlight id. */
    val highlights: Map<String, Map<String, HighlightLink>> = emptyMap(),
)

/** How a service sync ended: the state to keep, and why it stopped early (null when it got through). */
data class ServiceSyncResult(
    val state: ServiceState,
    val problem: ServiceProblem?,
    /** How many articles an import brought in. */
    val imported: Int = 0,
    /** [problem] was only about some articles: the others got through. */
    val partly: Boolean = false,
)

/**
 * What a service refused in one sync. An article it always refuses must not keep the ones after it from
 * going: those go on, and it is tried again next time. Like Refusals in web/src/lib/serviceSync.ts.
 */
class Refusals {
    /** The first one, or null. */
    var problem: ServiceProblem? = null
        private set
    private var serverErrors = 0

    /** A call got through: the service works. */
    fun worked() {
        serverErrors = 0
    }

    /** Whether the sync goes on after [problem]: it was about one article. */
    fun passes(problem: ServiceProblem): Boolean {
        val one = problem == ServiceProblem.Invalid || (problem == ServiceProblem.Refused && ++serverErrors < MAX_SERVER_ERRORS)
        if (one && this.problem == null) this.problem = problem
        return one
    }

    /** What [call] gives, or null when the service refused it for this article. */
    suspend fun <T : Any> around(call: suspend () -> T): T? =
        try {
            call().also { worked() }
        } catch (e: ServiceException) {
            if (!passes(e.problem)) throw e
            null
        }

    private companion object {
        /** So many server errors in a row mean the service has a problem, not the article. */
        const val MAX_SERVER_ERRORS = 3
    }
}

/**
 * Keeps Saved and a connected service in step (#109, #145): everything in Saved, both ways. Reader is
 * the library; a service is somewhere it is also kept. Per field: what changed here is sent, what
 * changed there comes in, and when the same field changed on both sides between two rounds the later
 * change wins. A value is never sent just because the two sides differ, and never sent back right
 * after it came in, because each row is what was last seen or sent there. One removed from Reader is
 * removed there. Connecting starts with [import], once. A failed call keeps Reader's data as it is and is tried again on the next
 * sync. Plain Kotlin, tested with a fake service.
 *
 * What was last seen or sent (the notes) is kept by a [Keeper]: with a Content account, in the
 * account itself, one record per article that every device reads and writes in turn ([SharedNotes]);
 * without one, on this device ([OwnNotes]). Before anything is sent, what is about to be sent is
 * written down ([RemoteEntry.want]), so whoever goes on after a sync that was cut off knows which of
 * what it finds there came from Content.
 */
object ServiceSync {
    /** How recently an item must have been saved for its text to go with it (#247). */
    const val CONTENT_DAYS = 7L

    private const val DAY_MS = 24 * 60 * 60 * 1000L

    suspend fun run(
        service: ReadingListService,
        keeper: Keeper,
        /** False for the quick sync after a change here (see [ReadingListService.changes]). */
        full: Boolean = true,
        /** When each item last changed here, by key, for "the later change wins". */
        editedAt: Map<String, Long> = emptyMap(),
        /** Items other connected services keep in step, by key: a deletion in this one leaves them in Saved. */
        elsewhere: Set<String> = emptySet(),
        /**
         * The text Content shows for a saved item (#247), sent with it when it is new there, or null
         * (then the service fetches the page itself). Only asked for items saved in the last
         * [CONTENT_DAYS] days, so connecting a service doesn't load every article at once.
         */
        textOf: suspend (Item) -> String? = { null },
        now: Long = System.currentTimeMillis(),
        /** Mark incoming newsletters as unread (the setting, Newsletters): off, they come in read. */
        markNewslettersUnread: Boolean = false,
    ): ServiceSyncResult {
        val progress = ServiceFeature.Progress in service.features
        if (service.origins.isEmpty()) service.origins = keeper.notes.origins
        val refusals = Refusals()
        var problem =
            guarded {
                val changes = service.changes(keeper.notes.cursor, full)
                val library =
                    keeper.take { library, notes ->
                        val before = HashMap(notes.rows)
                        // A first look without rows here (another device imported): what isn't in Reader yet stays there.
                        val adopt = notes.cursor != null
                        val taken = takeIn(library, notes.rows, changes, progress, adopt, editedAt, elsewhere, markNewslettersUnread)
                        notes.cursor = changes.cursor
                        val links = HighlightCopy.linksInStep(notes.links, before, notes.rows)
                        notes.links.keys.retainAll(links.keys)
                        if (service.origins.isNotEmpty()) notes.origins = service.origins
                        joinSeen(taken, notes.rows, progress)
                    }
                send(service, library, keeper, now, textOf, refusals)
            }
        // What got through is kept, also when the rest didn't.
        val stored =
            guarded {
                if (service.origins.isNotEmpty() && service.origins != keeper.notes.origins) keeper.note { it.origins = service.origins }
                keeper.flush()
                null
            }
        problem = problem ?: stored
        if (problem == null && refusals.problem != null) return ServiceSyncResult(keeper.notes.state(), refusals.problem, partly = true)
        return ServiceSyncResult(keeper.notes.state(), problem)
    }

    /** Why a sync stopped early: at the service, or at the Content account that keeps the notes. */
    fun problemOf(e: SyncException): ServiceProblem = if (e.problem == SyncProblem.Offline) ServiceProblem.Offline else ServiceProblem.Account

    private inline fun guarded(run: () -> ServiceProblem?): ServiceProblem? =
        try {
            run()
        } catch (e: ServiceException) {
            e.problem
        } catch (e: SyncException) {
            problemOf(e)
        }

    /**
     * Saved articles the service has but that were never in step (not imported): the two join, so
     * its tags, like and progress there aren't overwritten with this article's empty ones.
     */
    private fun joinSeen(
        library: Library,
        rows: MutableMap<String, RemoteEntry>,
        progress: Boolean,
    ): Library {
        var result = library
        for (item in library.items) {
            val have = rows[item.key]
            if (item.readingList == null || have == null || have.linked) continue
            result = put(result, item.key, item, merge(null, entryOf(item, have.remoteId, have.note != null), have, progress), have)
            rows[item.key] = have.copy(linked = true)
        }
        return result
    }

    /** Sends what in [library] differs from what was last seen or sent. Gives the problem it stopped at, if any. */
    private suspend fun send(
        service: ReadingListService,
        library: Library,
        keeper: Keeper,
        now: Long,
        textOf: suspend (Item) -> String?,
        refusals: Refusals,
    ): ServiceProblem? {
        val progress = ServiceFeature.Progress in service.features
        val notes = ServiceFeature.Notes in service.features
        val content = ServiceFeature.Content in service.features
        val rows = keeper.notes.rows

        fun entry(
            item: Item,
            remoteId: String = "",
        ) = entryOf(item, remoteId, notes)
        // An article that only exists in Instapaper (a forwarded email, by Instapaper's page) is never
        // saved there again as a link.
        val adds = library.items.filter { it.readingList != null && rows[it.key] == null && InstapaperLinks.bookmarkId(it.url) == null }
        val updates = library.items.filter { it.readingList != null && rows[it.key].inStep && !sameCore(rows[it.key], entry(it), progress) }
        var gone = rows.filter { (key, row) -> row.linked && library.item(key)?.readingList == null }.keys.toList()
        // A safety net: a library that lost most of its articles at once is more likely damaged than
        // the user's wish, so nothing is removed at the service then.
        val tooMany = gone.size > MAX_SAFE_REMOVALS && gone.size * 2 > rows.values.count { it.linked }
        if (tooMany) gone = emptyList()
        if (adds.isNotEmpty() || updates.isNotEmpty() || gone.isNotEmpty()) {
            keeper.note { n ->
                for (i in adds) n.rows[i.key] = entry(i).copy(linked = false)
                for (i in updates) n.rows[i.key] = n.rows.getValue(i.key).let { it.copy(want = Want(entry(i, it.remoteId))) }
                for (key in gone) n.rows[key] = n.rows.getValue(key).copy(want = Want(null))
            }
            keeper.flush()
        }

        // Taken out of Saved, or put back, in the meantime: the next sync sees to it.
        suspend fun saved(key: String) = keeper.current().item(key)?.readingList != null
        for (item in adds + updates) {
            val row = keeper.notes.rows[item.key] ?: continue
            if (!saved(item.key)) {
                keeper.note { if (row.adding) it.rows.remove(item.key) else it.rows[item.key] = row.copy(want = null) }
                continue
            }
            if (!row.adding) {
                keeper.tick()
                val sent = refusals.around { service.update(row, entry(item, row.remoteId)) } ?: continue
                keeper.note { it.rows[item.key] = sent.copy(linked = true, want = null) }
                continue
            }
            val recent = now - item.readingList!!.addedAt <= CONTENT_DAYS * DAY_MS
            // The turn is kept while the page loads, and one that never answers doesn't use it up.
            keeper.tick()
            val text = if (content && recent) loaded { textOf(item) } else null
            keeper.tick()
            val added = refusals.around { service.add(item.url, item.title, item.tags, item.archived, Saved.folderOf(item), if (notes) item.note else "", text) } ?: continue
            var target = entry(item, added.remoteId)
            // Saved without a title (its address stands in): the service's title is better.
            val titled = item.title == item.url && added.title.isNotBlank() && added.title != item.url
            if (titled) target = target.copy(title = added.title)
            // It has this article already, from another link here (a short link and where it goes): the two join, as at a first meeting.
            val other = keeper.notes.rows.entries.firstOrNull { (key, it) -> key != item.key && it.remoteId == added.remoteId }?.value
            val joint = other?.let { merge(null, target, it.copy(want = null), progress).copy(title = it.title) }
            if (joint != null) target = joint
            val sent = if (sameCore(added, target, progress)) added else refusals.around { service.update(added, target) } ?: continue
            keeper.note { it.rows[item.key] = sent.copy(linked = true, want = null) }
            if (joint != null) {
                keeper.take { lib, _ ->
                    val here = lib.item(item.key)?.takeIf { it.readingList != null }
                    if (here == null) lib else put(lib, here.key, here, merge(entry(item, added.remoteId), entry(here, added.remoteId), joint, progress), joint)
                }
            } else if (titled) {
                keeper.take { lib, _ ->
                    lib.changeItem(item.key) { i ->
                        if (i.title != i.url) i else i.copy(title = added.title, description = i.description.ifBlank { added.description }, imageUrl = i.imageUrl ?: added.imageUrl)
                    }
                }
            }
        }
        for (key in gone) {
            val row = keeper.notes.rows[key] ?: continue
            if (saved(key)) {
                keeper.note { it.rows[key] = row.copy(want = null) }
                continue
            }
            keeper.tick()
            // Two links that the service keeps as one article (a short link and where it goes): the other one is still in Saved.
            val shared = keeper.notes.rows.filter { (other, it) -> other != key && it.linked && it.remoteId == row.remoteId }.keys.any { saved(it) }
            if (!shared) refusals.around { service.remove(row.remoteId) } ?: continue
            keeper.note { it.rows.remove(key) }
        }
        return if (tooMany) ServiceProblem.Refused else null
    }

    /**
     * What was known of an article there, now that the service shows it as [remote]: of what was
     * being sent, the part that got there counts as sent.
     */
    private fun settle(
        row: RemoteEntry,
        remote: RemoteEntry,
        progress: Boolean,
    ): RemoteEntry {
        val known = row.copy(want = null)
        val want = (if (row.adding) row else row.want?.entry) ?: return known
        // Just added it has only what its address brought.
        val base = if (row.adding) remote.copy(archived = false, liked = false, tags = emptyList(), progress = 0f, linked = true, want = null) else known

        fun List<String>.has(tag: String) = any { it.equals(tag, ignoreCase = true) }
        return base.copy(
            // Saved without a title (its address stood in): the service's comes in.
            title = if (remote.title == want.title || (row.adding && want.title == want.url)) want.title else base.title,
            archived = if (remote.archived == want.archived) want.archived else base.archived,
            liked = if (remote.liked == want.liked) want.liked else base.liked,
            folder = if (remote.folder.equals(want.folder, ignoreCase = true)) want.folder else base.folder,
            note = if (remote.note == want.note) want.note else base.note,
            progress = if (!progress || abs(remote.progress - want.progress) < PROGRESS_STEP) want.progress else base.progress,
            tags = base.tags.filter { want.tags.has(it) || remote.tags.has(it) } + want.tags.filter { !base.tags.has(it) && remote.tags.has(it) },
        )
    }

    /**
     * Brings in what the service has, once, when it is connected (#145): everything when [everything],
     * else nothing. Each article arrives where it belongs, as it is (archived in the Archive, liked,
     * its tags and note); one Reader has already keeps its own values and gains the service's tags.
     * What isn't imported is remembered as seen, so it stays there until it changes. Afterwards
     * [run] keeps everything in step.
     */
    suspend fun import(
        service: ReadingListService,
        keeper: Keeper,
        everything: Boolean,
    ): ServiceSyncResult {
        val progress = ServiceFeature.Progress in service.features
        if (service.origins.isEmpty()) service.origins = keeper.notes.origins
        var count = 0
        val problem =
            guarded {
                val changes = service.changes(null, full = true)
                keeper.take { library, notes ->
                    val rows = notes.rows
                    count = 0
                    notes.cursor = changes.cursor
                    if (service.origins.isNotEmpty()) notes.origins = service.origins
                    var result = library
                    val loose = looseIndex(library, rows)
                    for (remote in changes.entries) {
                        val key = keyFor(result, rows, loose, remote.url) ?: continue
                        if (!everything) {
                            if (!rows[key].inStep) rows[key] = remote.copy(linked = false)
                            continue
                        }
                        val item = result.item(key)
                        val local = item?.takeIf { it.readingList != null }?.let { entryOf(it, remote.remoteId, remote.note != null) }
                        result = put(result, key, item, if (local != null) merge(null, local, remote, progress) else remote, remote)
                        rows[key] = remote.copy(linked = true)
                        count++
                    }
                    result
                }
                null
            }
        return ServiceSyncResult(keeper.notes.state(), problem, if (problem == null) count else 0)
    }

    /**
     * The state with its keys as the items have them since #253 ([ItemKeys.clean]). A row already
     * under that key keeps it; a second row for the same article (the service has it twice) stays
     * under its old key, which no item has any more, so the next [run] removes that copy there like
     * any article taken out of Saved.
     */
    fun rekey(state: ServiceState): ServiceState {
        if (state.rows.keys.all { ItemKeys.clean(it) == it } && state.highlights.keys.all { ItemKeys.clean(it) == it }) return state
        fun <T> moved(map: Map<String, T>): Map<String, T> {
            val out = LinkedHashMap<String, T>()
            for ((key, value) in map) if (ItemKeys.clean(key) == key) out[key] = value
            for ((key, value) in map) {
                val clean = ItemKeys.clean(key)
                if (clean != key) out[if (clean in out) key else clean] = value
            }
            return out
        }
        return state.copy(rows = moved(state.rows), highlights = moved(state.highlights))
    }

    /**
     * Sends a service that takes texts ([ServiceFeature.Content]) the new text of an article it has
     * (#468): the whole article, loaded with a site's sign-in after a preview went there. The state
     * with what the service has now, or null when there was nothing to send it to or it failed (the
     * next fuller text tries again).
     */
    suspend fun resendText(
        service: ReadingListService,
        state: ServiceState,
        key: String,
        content: String,
    ): ServiceState? {
        if (ServiceFeature.Content !in service.features) return null
        val have = state.rows[key]?.takeIf { it.linked } ?: return null
        val now =
            try {
                service.replaceContent(have, content)
            } catch (_: ServiceException) {
                return null
            }
        // Only the text went there. What else the answer shows was changed there: the next sync takes that in.
        if (now.remoteId == have.remoteId) return state.copy(rows = state.rows + (key to have.copy(linked = true)))
        return state.copy(rows = state.rows + (key to madeAgain(have, now.remoteId)), highlights = state.highlights - key)
    }

    /**
     * What is known of [have] once sending its text made a new one there, [remoteId], as it was removed
     * there meanwhile. That one has no tags, like, progress or highlights: with those of the old one they would
     * look taken off there, and go here too. Now they are sent again.
     */
    fun madeAgain(
        have: RemoteEntry,
        remoteId: String,
    ) = have.copy(remoteId = remoteId, linked = true, liked = false, tags = emptyList(), progress = 0f)

    /** A saved item as a service entry (the core only; its note when the service keeps notes). */
    fun entryOf(
        item: Item,
        remoteId: String,
        notes: Boolean = false,
    ): RemoteEntry =
        RemoteEntry(
            remoteId = remoteId,
            url = item.url,
            title = item.title,
            description = item.description,
            imageUrl = item.imageUrl,
            addedAt = item.readingList?.addedAt ?: item.createdAt,
            archived = item.archived,
            liked = item.liked,
            tags = item.tags,
            folder = Saved.folderOf(item),
            note = item.note.takeIf { notes },
            progress = item.progress,
        )

    /** The same core: archived, liked, title, tags (case ignored) and, when synced, progress. */
    fun sameCore(
        a: RemoteEntry?,
        b: RemoteEntry?,
        progress: Boolean,
    ): Boolean {
        if (a == null || b == null) return a == null && b == null
        return a.archived == b.archived &&
            a.liked == b.liked &&
            a.title == b.title &&
            a.folder.equals(b.folder, ignoreCase = true) &&
            (a.note == null || b.note == null || a.note == b.note) &&
            sameTags(a.tags, b.tags) &&
            (!progress || abs(a.progress - b.progress) < PROGRESS_STEP)
    }

    private fun sameTags(
        a: List<String>,
        b: List<String>,
    ): Boolean = a.mapTo(HashSet()) { it.lowercase() } == b.mapTo(HashSet()) { it.lowercase() }

    /** How long the text of an article to send is waited for; without it the article goes there by itself. */
    const val TEXT_MS = 20_000L

    /** What [load] gives, or null when it fails or takes too long. */
    private suspend fun loaded(load: suspend () -> String?): String? =
        withTimeoutOrNull(TEXT_MS) {
            try {
                load()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
        }

    /** Removing more than this many articles at once, and more than half, is held back (see [run]). */
    const val MAX_SAFE_REMOVALS = 20

    /**
     * Saved items not yet in step with this service, by [ItemKeys.loose] link: where an article
     * the service has but this device hasn't linked can belong. Another device may have sent it,
     * and the service may keep its link without tracking parameters; matching only the exact link
     * then made a second item (a duplicate here, not at the service).
     */
    fun looseIndex(
        library: Library,
        rows: Map<String, RemoteEntry>,
    ): Map<String, String> {
        val index = HashMap<String, String>()
        for (item in library.items) {
            if (item.readingList == null || rows[item.key]?.linked == true) continue
            val loose = ItemKeys.loose(item.url) ?: continue
            index.putIfAbsent(loose, item.key)
        }
        // Being added there when that was cut off, and taken out of Saved since.
        for ((key, row) in rows) if (row.adding) ItemKeys.loose(row.url)?.let { index.putIfAbsent(it, key) }
        // Made here, once: per article taken in, finding these again took minutes with thousands of them.
        for ((written, item) in library.itemsRespelled) index[WRITTEN + written] = item.key
        return index
    }

    /** The item a service's link belongs to: the same link, else a saved item from [loose] not yet linked, else a new one. */
    fun keyFor(
        library: Library,
        rows: Map<String, RemoteEntry>,
        loose: Map<String, String>,
        url: String,
    ): String? {
        val exact = ItemKeys.of(url) ?: return null
        if (library.item(exact) != null || rows.containsKey(exact)) return exact
        val match =
            ItemKeys.loose(url)?.let { loose[it] }
                ?: loose[WRITTEN + exact]
                ?: ItemKeys.respelled(url)?.takeIf { library.item(it) != null }
                ?: return exact
        return match.takeIf { rows[it]?.linked != true } ?: exact
    }

    /** Before the key a link has as browsers write it, in [looseIndex]: an item whose link was stored with its accents as typed. */
    private const val WRITTEN = "written:"

    /** Before the service's id: the key of a second copy there of an article in step under another address (see [takeIn]). */
    private const val TWIN = "twin:"

    /** Progress changes smaller than this aren't worth a call. */
    private const val PROGRESS_STEP = 0.01f
    private const val ROUNDED = 0.001f

    /**
     * The library after taking in what changed at the service; [rows] then holds the service's
     * articles as seen now. Only what changed there comes in; a new article there is taken in when
     * [adopt].
     */
    fun takeIn(
        library: Library,
        rows: MutableMap<String, RemoteEntry>,
        changes: RemoteChanges,
        progress: Boolean,
        adopt: Boolean = true,
        editedAt: Map<String, Long> = emptyMap(),
        elsewhere: Set<String> = emptySet(),
        /** Mark incoming newsletters as unread (the setting, Newsletters). */
        markNewslettersUnread: Boolean = false,
    ): Library {
        var result = library
        val byRemoteId = rows.entries.filter { !it.value.adding }.associate { (key, entry) -> entry.remoteId to key }
        val loose = looseIndex(library, rows)
        // A complete list says what was deleted there: what it had before and hasn't now.
        val listed = changes.entries.mapTo(HashSet()) { it.remoteId }
        val deleted = if (changes.complete) changes.deleted + rows.values.filter { !it.adding && it.remoteId !in listed }.map { it.remoteId } else changes.deleted
        for (remote in changes.entries) {
            var key = byRemoteId[remote.remoteId] ?: keyFor(result, rows, loose, remote.url) ?: continue
            if (key.startsWith(TWIN)) {
                // A second copy there: it waits, until it changes while the first is gone.
                val main = ItemKeys.of(remote.url) ?: continue
                // Listed twice in one answer (pages of a list that changed meanwhile): the first one settled it.
                val twin = rows[key] ?: continue
                val item = result.item(main)?.takeIf { it.readingList != null }
                if (rows[main].inStep || sameCore(twin, remote, progress)) {
                    // What changed on it there counts for the article all the same.
                    if (item != null && rows[main].inStep) result = put(result, main, item, merge(twin, entryOf(item, remote.remoteId, remote.note != null), remote, progress), remote)
                    rows[key] = remote.copy(linked = false)
                    continue
                }
                rows.remove(key)
                rows[main] = twin
                key = main
            }
            val base = rows[key]?.let { settle(it, remote, progress) }
            val item = result.item(key)
            val saved = item?.takeIf { it.readingList != null }
            val linked = base?.linked == true
            // Saved there a second time under another address (tracking parameters): the one in step
            // counts, else this one's empty tags and like would pass for changes. It is remembered, to take over when the first goes.
            if (base != null && linked && base.remoteId != remote.remoteId && base.url != remote.url && base.remoteId !in deleted) {
                rows[TWIN + remote.remoteId] = remote.copy(linked = false)
                continue
            }
            val changedThere = base == null || !sameCore(base, remote, progress)
            var link = linked
            when {
                // In step: per field, what changed there comes in. Removed there and saved again it is a new
                // bookmark, to read from the start: its tags, like and note weren't taken off, so ours stay.
                saved != null && linked -> {
                    val local = entryOf(saved, remote.remoteId, remote.note != null)
                    val remoteLater = remote.changedAt > 0 && remote.changedAt > (editedAt[key] ?: 0L)
                    val savedAgain = base.remoteId != remote.remoteId && base.remoteId in deleted
                    val seen = if (savedAgain) base.copy(archived = local.archived, progress = local.progress, liked = false, tags = emptyList(), note = base.note?.let { "" }) else base
                    result = put(result, key, saved, merge(seen, local, remote, progress, remoteLater), remote)
                }
                // The same link in both, not in step yet: it joins.
                saved != null -> {
                    result = put(result, key, saved, merge(null, entryOf(saved, remote.remoteId, remote.note != null), remote, progress), remote)
                    link = true
                }
                // Taken out of Saved here and not sent yet: it stays out, unless it changed there since.
                linked -> if (changedThere) result = put(result, key, item, remote, remote) else Unit
                // Seen there before but not in step (not imported): only a change there brings it in.
                base != null -> {
                    if (changedThere) {
                        result = put(result, key, item, joined(item, remote), remote)
                        link = true
                    }
                }
                // New there.
                else -> {
                    if (adopt) {
                        result = put(result, key, item, joined(item, remote), remote)
                        // An email that just arrived there (a newsletter) waits unread, with the setting on (Newsletters).
                        if (markNewslettersUnread && item == null && Newsletters.isNewsletter(remote.url) && !remote.archived) result = result.changeItem(key) { it.copy(unread = true) }
                        link = true
                    }
                }
            }
            rows[key] = remote.copy(linked = link)
        }
        for (gone in deleted.distinct()) {
            val key = byRemoteId[gone] ?: continue
            // Saved again there since, under a new id: that one is in step now, not deleted.
            if (rows[key]?.remoteId != gone) continue
            val base = rows.remove(key) ?: continue
            if (!base.linked) continue
            val item = result.item(key) ?: continue
            if (item.readingList == null) continue
            // Removed there by a sync of ours that was cut off, and saved again here since: it is sent again.
            if (base.want != null && base.want.entry == null) continue
            // Only one of two copies was removed there: the other takes its place, and it stays in Saved.
            val twin = rows.entries.firstOrNull { (k, row) -> k.startsWith(TWIN) && row.remoteId !in deleted && ItemKeys.of(row.url) == key }
            if (twin != null) {
                val other = twin.value
                rows.remove(twin.key)
                rows[key] = other.copy(linked = true)
                result = put(result, key, item, merge(null, entryOf(item, other.remoteId, other.note != null), other, progress), other)
                continue
            }
            // Changed here since: the edit stays (and is saved again); otherwise it leaves Saved.
            if (!sameCore(base, entryOf(item, base.remoteId, base.note != null), progress)) continue
            // Another service keeps it in step: it stays in Saved, and nothing is deleted there.
            if (key in elsewhere) continue
            result = result.putItem(if (item.bookmark != null) item.copy(readingList = null, folder = null) else item.copy(readingList = null, folder = null, liked = false, tags = emptyList()))
        }
        // What was being sent and doesn't show there never arrived: it is looked at afresh.
        rows.values.removeAll { it.adding }
        for (row in rows.entries) if (row.value.want != null) row.setValue(row.value.copy(want = null))
        return result
    }

    /**
     * Three-way merge of the core: a field changed on one side takes that side's value; changed on
     * both, the later change wins ([remoteLater]: the service's; otherwise Reader's). Tags as a set.
     */
    fun merge(
        base: RemoteEntry?,
        local: RemoteEntry,
        remote: RemoteEntry,
        progress: Boolean,
        remoteLater: Boolean = false,
    ): RemoteEntry {
        fun <T> pick(
            b: T?,
            l: T,
            r: T,
        ): T =
            when {
                l == b -> r
                r == b || b == null -> l
                remoteLater -> r
                else -> l
            }
        val folder =
            when {
                local.folder.equals(base?.folder, ignoreCase = true) -> remote.folder
                remote.folder.equals(base?.folder, ignoreCase = true) || base == null -> local.folder
                remoteLater -> remote.folder
                else -> local.folder
            }
        return local.copy(
            title = pick(base?.title, local.title, remote.title),
            archived = pick(base?.archived, local.archived, remote.archived),
            // Never in step before: a like or progress on either side stays.
            liked = if (base == null) local.liked || remote.liked else pick(base.liked, local.liked, remote.liked),
            tags = SyncRows.mergeTags(base?.tags.orEmpty(), local.tags, remote.tags),
            folder = folder,
            note = if (local.note == null || remote.note == null) local.note else pick(base?.note, local.note, remote.note),
            progress =
                when {
                    !progress -> local.progress
                    base == null -> maxOf(local.progress, remote.progress)
                    // What is known of the last sync can be rounded (SharedNotes).
                    else -> pick(base.progress, if (kotlin.math.abs(local.progress - base.progress) < ROUNDED) base.progress else local.progress, remote.progress)
                },
        ).let { if (it.archived) it.copy(folder = null) else it }
    }

    /** What comes in for [item], here but not in Saved: its own tags and like stay, next to the service's. */
    private fun joined(
        item: Item?,
        remote: RemoteEntry,
    ): RemoteEntry = if (item == null) remote else remote.copy(liked = item.liked || remote.liked, tags = SyncRows.mergeTags(emptyList(), item.tags, remote.tags))

    private fun put(
        library: Library,
        key: String,
        item: Item?,
        entry: RemoteEntry,
        remote: RemoteEntry,
    ): Library {
        val base = item ?: library.newItem(remote.url, remote.title, remote.addedAt, remote.description, remote.imageUrl)?.copy(key = key) ?: return library
        val updated =
            base.copy(
                title = entry.title.ifBlank { base.title },
                description = base.description.ifBlank { remote.description },
                imageUrl = base.imageUrl ?: remote.imageUrl,
                readingList = ReadingListEntry(if (entry.archived) ReadingState.Archived else ReadingState.ToRead, base.readingList?.addedAt ?: remote.addedAt),
                liked = entry.liked,
                tags = cleanTags(entry.tags),
                folder = entry.folder.takeIf { !entry.archived },
                note = entry.note ?: base.note,
                progress = entry.progress.coerceIn(0f, 1f),
            )
        return if (updated == item) library else library.putItem(updated)
    }
}

/** Written down as being added there; whether it got there isn't known yet. */
val RemoteEntry.adding: Boolean get() = remoteId.isEmpty()

/** In step with an article in Reader. */
val RemoteEntry?.inStep: Boolean get() = this?.linked == true

/** A service entry as stored text and back (the service_rows table). Plain Kotlin, unit tested. */
object ServiceRows {
    /** What to store after [previous] for [next]: the rows that are new or changed, and the keys that went. */
    fun difference(
        previous: Map<String, RemoteEntry>,
        next: Map<String, RemoteEntry>,
    ): Pair<Map<String, RemoteEntry>, List<String>> = next.filter { (key, entry) -> previous[key] != entry } to previous.keys.filter { it !in next }

    fun encode(e: RemoteEntry): String =
        Json.write(
            linkedMapOf(
                "id" to e.remoteId,
                "url" to e.url,
                "title" to e.title,
                "addedAt" to e.addedAt,
                "archived" to e.archived,
                "liked" to e.liked,
                "tags" to e.tags,
                "progress" to Math.round(e.progress * 1000).toLong(),
                "folder" to e.folder,
                "note" to e.note,
                "extra" to e.extra,
                "changedAt" to e.changedAt,
                "linked" to e.linked,
            ).also { if (e.want != null) it["want"] = e.want.entry?.let(::core) },
        )

    private fun core(e: RemoteEntry) =
        mapOf("title" to e.title, "archived" to e.archived, "liked" to e.liked, "tags" to e.tags, "progress" to Math.round(e.progress * 1000).toLong(), "folder" to e.folder, "note" to e.note)

    /** Where each folder came from at the service ([ServiceState.origins]), as stored. */
    fun encodeOrigins(origins: Map<String, String>): String = Json.write(origins)

    fun decodeOrigins(text: String?): Map<String, String> {
        val m = text?.takeIf { it.isNotEmpty() }?.let { runCatching { Json.parse(it) }.getOrNull() } as? Map<*, *> ?: return emptyMap()
        return m.entries.mapNotNull { (k, v) -> (k as? String)?.let { name -> (v as? String)?.let { name to it } } }.toMap()
    }

    private fun RemoteEntry.withCore(m: Map<*, *>) =
        copy(
            title = m["title"] as? String ?: "",
            archived = m["archived"] == true,
            liked = m["liked"] == true,
            tags = (m["tags"] as? List<*>).orEmpty().filterIsInstance<String>(),
            progress = (((m["progress"] as? Number)?.toDouble() ?: 0.0) / 1000).toFloat(),
            folder = (m["folder"] as? String)?.ifEmpty { null },
            note = m["note"] as? String,
        )

    fun decode(text: String): RemoteEntry? {
        val m = runCatching { Json.parse(text) }.getOrNull() as? Map<*, *> ?: return null
        val entry =
            RemoteEntry(
                remoteId = m["id"] as? String ?: return null,
                url = m["url"] as? String ?: return null,
                title = "",
                addedAt = (m["addedAt"] as? Number)?.toLong() ?: 0L,
                archived = false,
                liked = false,
                tags = emptyList(),
                extra = m["extra"] as? String,
                changedAt = (m["changedAt"] as? Number)?.toLong() ?: 0L,
                linked = m["linked"] != false,
            ).withCore(m)
        val want = m["want"] as? Map<*, *>
        return if ("want" in m) entry.copy(want = Want(want?.let { entry.withCore(it) })) else entry
    }
}
