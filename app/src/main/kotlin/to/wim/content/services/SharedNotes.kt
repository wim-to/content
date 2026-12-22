package to.wim.content.services

import to.wim.content.data.Item
import to.wim.content.data.Library
import to.wim.content.data.LibraryChanges
import to.wim.content.data.ServiceImport
import to.wim.content.sync.ItemChange
import to.wim.content.sync.ItemRow
import to.wim.content.sync.ItemSync
import to.wim.content.sync.ItemSyncState
import to.wim.content.sync.ItemsStore
import to.wim.content.sync.ItemsTarget
import to.wim.content.sync.SyncException
import to.wim.content.sync.SyncMerge
import to.wim.content.sync.SyncProblem
import to.wim.content.sync.SyncRows
import kotlin.coroutines.cancellation.CancellationException

/** The answer to asking for the turn: whether this device has it, else how long to wait; and the account's items version. */
data class Turn(
    val granted: Boolean,
    val wait: Long,
    val items: Long,
)

/** The account's items, and whose turn it is to sync with the service. */
interface NotesTarget : ItemsTarget {
    suspend fun turn(release: Boolean = false): Turn
}

/** This device's library with what it last synced of the account's items. */
interface SharedItems {
    suspend fun current(): Library

    /** The library's own rules after a change (folders to tags, duplicates), applied before it is saved. */
    fun tidy(library: Library): Library

    /** Runs with what was last synced of the account's items, while no other sync of them runs. */
    suspend fun <T> use(run: suspend (state: ItemSyncState, store: ItemsStore) -> T): T
}

/**
 * What was last seen at Instapaper, kept in the Content account and shared by every device
 * (docs/sync.md): a row "ip:<item key>" per article there and one row "ip:" with the cursor. One
 * device at a time syncs with Instapaper (the turn). What it takes in from there goes to the account
 * first, an article and its record in the same save, and only then into its library: so no device
 * ever finds one without the other, and it doesn't matter which device goes on after one that
 * stopped halfway. The same rules as the web app's web/src/lib/sharedNotes.ts.
 */
class SharedNotes(
    private val target: NotesTarget,
    /** Whose Instapaper it is ([userOf]). */
    private val user: String,
    /** What this device knew by itself, for an account without notes yet (from before they were shared). */
    private val own: ServiceState,
    private val items: SharedItems,
    private val clock: () -> Long = System::currentTimeMillis,
) : Keeper {
    override var notes = ServiceNotes(own)
        private set
    private var dirty = false
    private var lost = false

    /** A save got no answer: whether it arrived shows when the account is read again ([open]). */
    private var unsure = false
    private var asked = 0L

    /** The newest record this device read or saved; another one since is another device's. */
    private var seen: Long? = null

    /** Items the account doesn't take (too large, or changed by a newer version): on this device only. */
    private val left = HashSet<String>()

    /** What was last synced, while it changes. */
    private class Synced(
        state: ItemSyncState,
    ) {
        var version = state.version
        val rows = HashMap(state.rows)

        fun state() = ItemSyncState(version, HashMap(rows))
    }

    /** Takes the turn and reads the notes as they are now. How long to wait when another device has it, else null. */
    suspend fun open(): Long? {
        asked = clock()
        val turn = target.turn()
        if (!turn.granted) return turn.wait.coerceIn(1_000, MAX_WAIT_MS)
        items.use { state, store ->
            val now = if (turn.items == state.version && state.rows.keys.none { it.startsWith(ItemSync.SENDING) }) state else ItemSync.readChanges(target, state, clock(), store)
            notes = notesIn(now.rows, user) ?: ServiceNotes(own)
            // A link too long for the account has no record there: only this device knows it is at Instapaper.
            for ((key, row) in own.rows) if (NOTES.length + key.length > ItemSync.MAX_KEY_LENGTH) notes.rows.getOrPut(key) { row }
            seen = newestRecord(now.rows)
        }
        return null
    }

    /** The notes as this device last synced them, without taking the turn. */
    suspend fun known(): ServiceState = items.use { state, _ -> notesIn(state.rows, user)?.state() ?: own }

    override suspend fun current() = items.current()

    override suspend fun take(change: (Library, ServiceNotes) -> Library): Library =
        items.use { state, store ->
            checkMine(state)
            val synced = Synced(state)
            repeat(MAX_ATTEMPTS) { attemptTake(change, synced, store)?.let { return@use it } }
            throw ServiceException(ServiceProblem.Refused)
        }

    /** The library with the change, or null when another device's change came first: that one is in now. */
    private suspend fun attemptTake(
        change: (Library, ServiceNotes) -> Library,
        synced: Synced,
        store: ItemsStore,
    ): Library? {
        var before = current()
        val next = notes.copy()
        val after = items.tidy(change(before, next))

        // The library as the account has it after each save: what is only here meanwhile goes on top of that.
        suspend fun land(library: Library) {
            val was = before
            before = library
            store.edit { lib -> (if (library === was) lib else rebase(was, lib, library)) to synced.state() }
        }
        val all = changes(after, next, synced.rows)
        val byKey = after.items.associateBy { it.key }
        for (batch in grouped(all)) {
            val conflicts = save(batch, synced, before, store)
            if (conflicts != null) {
                val rows = conflicts.filter { it.key.startsWith(SyncRows.ITEM) }
                rows.filterNot(ItemSync::readable).mapTo(left) { it.key.removePrefix(SyncRows.ITEM) }
                store.edit { lib -> ItemSync.takeIn(lib, synced.rows, rows, clock() - SyncRows.KEEP_READ_MS, keepDeleted = true) to synced.state() }
                return null
            }
            if (batch.size < all.size) {
                val saved = batch.filter { it.key.startsWith(SyncRows.ITEM) }.map { it.key.removePrefix(SyncRows.ITEM) }.toSet()
                land(before.copy(items = before.items.filter { it.key !in saved } + saved.mapNotNull(byKey::get)))
            }
        }
        land(after)
        notes = next
        return after
    }

    override fun note(change: (ServiceNotes) -> Unit) {
        change(notes)
        dirty = true
    }

    override suspend fun flush() {
        if (!dirty || lost || unsure) return
        items.use { state, store ->
            checkMine(state)
            val synced = Synced(state)
            for (attempt in 0 until MAX_ATTEMPTS) {
                var again = false
                setApart(notes)
                for (batch in ItemSync.batches(recordChanges(notes, synced.rows, user, clock()))) if (save(batch, synced) != null) again = true
                store.keep(synced.state())
                if (!again) break
            }
        }
        dirty = false
    }

    override suspend fun tick() {
        if (lost) throw ServiceException(ServiceProblem.Stopped)
        val since = clock() - asked
        if (since < Keeper.STEP_MS) return
        // Paused for longer than the turn lasts (Android froze the app): another device may have gone on, also
        // when it is done by now, so what this one still wanted to do may be out of date.
        if (since >= TURN_MS) stop()
        asked = clock()
        if (!target.turn().granted) stop()
        flush()
    }

    /** Gives the turn back; what it still had to store goes first. */
    suspend fun close() {
        quietly { flush() }
        if (!lost) quietly { target.turn(release = true) }
    }

    private suspend fun quietly(run: suspend () -> Unit) {
        try {
            run()
        } catch (e: CancellationException) {
            throw e
        } catch (_: SyncException) {
            // The turn ends by itself after a while, and the next sync settles what wasn't written down.
        } catch (_: ServiceException) {
            // The same.
        }
    }

    /**
     * This device was frozen, another one had the turn, and the account's own sync already read what that
     * one wrote: no save would conflict any more, and the old notes would go over the newer ones.
     */
    private fun checkMine(state: ItemSyncState) {
        if (seen != null && newestRecord(state.rows) != seen) stop()
    }

    /** Another device goes on: what this one still knows is older than what that one writes. */
    private fun stop(): Nothing {
        lost = true
        throw ServiceException(ServiceProblem.Stopped)
    }

    /** The items of [after] the account doesn't have like that yet, each followed by its record; then the cursor. */
    private fun changes(
        after: Library,
        next: ServiceNotes,
        rows: Map<String, ItemRow>,
    ): List<ItemChange> {
        val changed = LinkedHashMap<String, ItemChange>()
        val have = after.items.mapTo(HashSet()) { it.key }
        for (item in after.items) {
            val key = SyncRows.ITEM + item.key
            val known = rows[key]
            val change = ItemChange(key, known?.version ?: 0, SyncRows.itemData(item))
            if (ItemSync.tooLarge(change)) left += item.key
            if (item.key !in left && !SyncRows.same(key, change.data, known?.data)) changed[item.key] = change
        }
        for (row in rows.values) {
            if (!row.key.startsWith(SyncRows.ITEM) || row.data == null) continue
            val key = row.key.removePrefix(SyncRows.ITEM)
            if (key !in have && key !in left) changed[key] = ItemChange(row.key, row.version, null)
        }
        setApart(next)
        val records = recordChanges(next, rows, user, clock())
        val out = ArrayList<ItemChange>()
        for (record in records) {
            if (record.key == NOTES) out += changed.values else changed.remove(record.key.removePrefix(NOTES))?.let { out += it }
            out += record
        }
        return if (records.isEmpty()) changed.values.toList() else out
    }

    /** The other devices don't have an item that is only here: for them it isn't in step, so none of them removes it there. */
    private fun setApart(notes: ServiceNotes) {
        for (key in left) notes.rows[key]?.takeIf { it.inStep }?.let { notes.rows[key] = it.copy(linked = false) }
    }

    /**
     * Saves the rows all together; null when they were, else the rows in the way. [here] is this device's
     * library, which gets what is new in them only once they are saved.
     */
    private suspend fun save(
        batch: List<ItemChange>,
        synced: Synced,
        here: Library? = null,
        store: ItemsStore? = null,
    ): List<ItemRow>? {
        val quiet = batch.all { it.key.startsWith(NOTES) }
        if (here != null && store != null && !quiet) {
            val items = here.items.associateBy { SyncRows.ITEM + it.key }
            ItemSync.markSending(synced.rows, batch) { change -> items[change.key]?.let(SyncRows::itemData) }
            store.keep(synced.state())
        }
        unsure = true
        val written = target.writeItems(batch, together = true, quiet = quiet)
        unsure = false
        ItemSync.clearSending(synced.rows, batch.map { it.key })
        if (written.conflicts.isNotEmpty()) {
            for (row in written.conflicts) {
                if (!row.key.startsWith(NOTES)) continue
                // Removed before this device looked: saving it again must name that version. One it knew was
                // removed since: Instapaper was disconnected elsewhere, and nothing of that connection comes back.
                if (row.data == null && synced.rows[row.key]?.data == null) synced.rows[row.key] = row else stop()
            }
            seen = newestRecord(synced.rows)
            return written.conflicts
        }
        for (change in batch) {
            val version = written.saved[change.key] ?: continue
            if (change.data == null) synced.rows.remove(change.key) else synced.rows[change.key] = ItemRow(change.key, version, change.data)
        }
        seen = newestRecord(synced.rows)
        // Nothing came in between: no need to read this device's own rows back.
        if (written.version == synced.version + 1) synced.version = written.version
        // The server found an item too large after all: its record, saved already, is put right by the next flush.
        for (key in written.refused) {
            if (!key.startsWith(SyncRows.ITEM)) continue
            left += key.removePrefix(SyncRows.ITEM)
            dirty = true
        }
        return null
    }

    companion object {
        /** Before an item's key: what was last seen of it at Instapaper. Without a key: the cursor. */
        const val NOTES = "ip:"

        private const val HOUR_MS = 60 * 60 * 1000L
        private const val MAX_ATTEMPTS = 6

        /** Asked again after at most this long while another device has the turn: it may be done long before. */
        const val MAX_WAIT_MS = 20_000L

        /** How long a turn lasts at the account (TURN_MS in worker/src/account.ts). */
        private const val TURN_MS = 90_000L

        /** The version of the newest of Instapaper's records in [rows]; 0 without any. */
        private fun newestRecord(rows: Map<String, ItemRow>): Long = rows.values.maxOfOrNull { if (it.key.startsWith(NOTES)) it.version else 0L } ?: 0L

        /** Whose Instapaper a sign-in is, the same in both apps. Never the whole token: this is stored where backups see it. */
        fun userOf(
            userId: Long?,
            token: String,
        ): String = userId?.toString() ?: "token ${token.takeLast(6)}"

        private fun core(e: RemoteEntry): Map<String, Any?> =
            linkedMapOf("title" to e.title, "archived" to e.archived, "liked" to e.liked, "tags" to e.tags, "progress" to Math.round(e.progress * 1000).toLong())

        /** An article's record. */
        fun recordOf(
            e: RemoteEntry,
            links: Map<String, HighlightLink>?,
        ): Map<String, Any?> =
            buildMap {
                put("id", e.remoteId)
                put("url", e.url)
                put("addedAt", e.addedAt)
                putAll(core(e))
                if (!e.linked) put("linked", false)
                if (e.want != null) put("want", e.want.entry?.let(::core))
                if (!links.isNullOrEmpty()) {
                    put("highlights", links.mapValues { (_, l) -> linkedMapOf("remoteId" to l.remoteId, "note" to l.note, "refusedAt" to l.refusedAt) })
                }
            }

        private fun RemoteEntry.withCore(data: Map<*, *>) =
            copy(
                title = data["title"] as? String ?: "",
                archived = data["archived"] == true,
                liked = data["liked"] == true,
                tags = (data["tags"] as? List<*>).orEmpty().filterIsInstance<String>(),
                progress = (((data["progress"] as? Number)?.toDouble() ?: 0.0) / 1000).toFloat(),
            )

        /** The article and highlight links in a record. */
        fun entryIn(data: Map<String, Any?>): Pair<RemoteEntry, Map<String, HighlightLink>> {
            val entry =
                RemoteEntry(
                    remoteId = data["id"] as? String ?: "",
                    url = data["url"] as? String ?: "",
                    title = "",
                    addedAt = (data["addedAt"] as? Number)?.toLong() ?: 0L,
                    archived = false,
                    liked = false,
                    tags = emptyList(),
                    linked = data["linked"] != false,
                ).withCore(data)
            val want = data["want"]
            val links =
                (data["highlights"] as? Map<*, *>).orEmpty().entries.mapNotNull { (id, value) ->
                    val link = value as? Map<*, *> ?: return@mapNotNull null
                    (id as? String ?: return@mapNotNull null) to
                        HighlightLink(link["remoteId"] as? String, link["note"] as? String ?: "", (link["refusedAt"] as? Number)?.toLong())
                }.toMap()
            return when {
                want is Map<*, *> -> entry.copy(want = Want(entry.withCore(want)))
                "want" in data && want == null -> entry.copy(want = Want(null))
                else -> entry
            } to links
        }

        /** The notes in the account's rows, or null when there are none for this Instapaper user. */
        fun notesIn(
            rows: Map<String, ItemRow>,
            user: String,
        ): ServiceNotes? {
            val meta = rows[NOTES]?.data ?: return null
            if (meta["user"] != user) return null
            val notes = ServiceNotes(meta["cursor"] as? String, LinkedHashMap(), LinkedHashMap())
            for (row in rows.values) {
                if (!row.key.startsWith(NOTES) || row.key == NOTES || row.data == null) continue
                val key = row.key.removePrefix(NOTES)
                val (entry, links) = entryIn(row.data)
                notes.rows[key] = entry
                if (links.isNotEmpty()) notes.links[key] = links
            }
            return notes
        }

        /** The rows that bring the account's records to [notes]; the cursor goes last, and by itself only once an hour. */
        fun recordChanges(
            notes: ServiceNotes,
            rows: Map<String, ItemRow>,
            user: String,
            now: Long,
        ): List<ItemChange> {
            val out = ArrayList<ItemChange>()

            fun add(
                key: String,
                data: Map<String, Any?>?,
            ) {
                val known = rows[key]
                if (!sameRecord(known?.data, data)) out += ItemChange(key, known?.version ?: 0, data)
            }
            for ((key, entry) in notes.rows) {
                // Without its highlights' links they are matched by their passage again.
                val fits = sequenceOf(notes.links[key], null).map { ItemChange(NOTES + key, 0, recordOf(entry, it)) }.firstOrNull { !ItemSync.tooLarge(it) }
                if (fits != null) add(fits.key, fits.data)
            }
            for ((key, row) in rows) {
                if (key.startsWith(NOTES) && key != NOTES && row.data != null && key.removePrefix(NOTES) !in notes.rows) add(key, null)
            }
            val meta = rows[NOTES]?.data
            if (out.isNotEmpty() || meta == null || meta["user"] != user || now - ((meta["at"] as? Number)?.toLong() ?: 0L) > HOUR_MS) {
                add(NOTES, linkedMapOf("user" to user, "cursor" to notes.cursor, "at" to now))
            }
            return out
        }

        /** The same record, however its numbers were written. */
        private fun sameRecord(
            a: Map<String, Any?>?,
            b: Map<String, Any?>?,
        ): Boolean =
            when {
                a == null || b == null -> a == null && b == null
                "user" in b -> a["user"] == b["user"] && a["cursor"] == b["cursor"] && (a["at"] as? Number)?.toLong() == (b["at"] as? Number)?.toLong()
                else -> normal(a) == normal(b)
            }

        private fun normal(data: Map<String, Any?>) = entryIn(data).let { (entry, links) -> recordOf(entry, null) to links }

        /** The changes in saves the account accepts, an item and its record never in two of them. */
        private fun grouped(changes: List<ItemChange>): List<List<ItemChange>> =
            ItemSync.batches(changes) { item, record -> item.key.startsWith(SyncRows.ITEM) && record.key == NOTES + item.key.removePrefix(SyncRows.ITEM) }

        /**
         * [taken], what a sync made of [base], with what changed here since ([base] to [local]) on top:
         * a library that sync simply replaced would undo what the user did meanwhile.
         */
        fun rebase(
            base: Library,
            local: Library,
            taken: Library,
        ): Library {
            if (local === base) return taken
            val mine = LibraryChanges.between(base, local)
            if (mine.isEmpty) return taken
            val lists =
                if (mine.feeds == null && mine.folders == null) {
                    taken
                } else {
                    SyncMerge.apply(taken, SyncMerge.merge(SyncMerge.localDocument(base), SyncMerge.localDocument(local), SyncMerge.localDocument(taken)))
                }
            val was = base.items.associateBy { it.key }
            val items = taken.items.associateByTo(LinkedHashMap()) { it.key }
            mine.deletedItems.forEach(items::remove)
            for (item in mine.items) items[item.key] = both(was[item.key], item, items[item.key])
            return lists.copy(
                items = if (mine.items.isEmpty() && mine.deletedItems.isEmpty()) taken.items else items.values.toList(),
                // A sync with a service changes no articles or read marks: those are as they are here.
                articles = local.articles,
                readElsewhere = local.readElsewhere,
            )
        }

        /**
         * Whether [own], what this device knew by itself, is of an earlier connection than the account's: without the
         * record of an import, the service was disconnected on another device, and maybe connected again, while this
         * one slept. Taken for the new connection's, every article that left Saved in between would be removed there.
         */
        fun outOfDate(
            own: ServiceState,
            imported: ServiceImport?,
        ): Boolean = imported == null && own != ServiceState()

        /** An item changed here, with what the sync changed on it, also when both just made it. */
        private fun both(
            was: Item?,
            mine: Item,
            theirs: Item?,
        ): Item = if (theirs != null && was != theirs) SyncRows.mergeItems(was, mine, theirs) else mine
    }
}
