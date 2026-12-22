package to.wim.content.sync

import to.wim.content.data.Library

/** A row as the account has it: its key, the items version that last changed it, and its data (null: deleted). */
data class ItemRow(
    val key: String,
    val version: Long,
    val data: Map<String, Any?>?,
)

/** One page of the rows changed since a version; ask again from [version] while [more]. */
data class ItemsPage(
    val version: Long,
    val rows: List<ItemRow>,
    val more: Boolean,
)

/** A row this device saves: what it was based on (0 for new) and its new data (null to delete). */
data class ItemChange(
    val key: String,
    val baseVersion: Long,
    val data: Map<String, Any?>?,
)

data class ItemsWritten(
    val version: Long,
    /** The rows saved, with their new version. */
    val saved: Map<String, Long>,
    /** Rows another device changed first: what is there now. */
    val conflicts: List<ItemRow>,
    /** Keys of rows the account found too large to keep: not saved, and not sent again in this sync. */
    val refused: Set<String> = emptySet(),
)

/** The account's items (worker/src/account.ts). [AccountClient] is the real one; tests use a fake. */
interface ItemsTarget {
    suspend fun readItems(since: Long): ItemsPage

    /**
     * Saves [rows]. [together]: all of them or, when one is in the way, none. [quiet]: only what was
     * seen at Instapaper, which the other devices needn't be told of.
     */
    suspend fun writeItems(
        rows: List<ItemChange>,
        together: Boolean = false,
        quiet: Boolean = false,
    ): ItemsWritten
}

/**
 * This device's library together with what it last synced of the account's items. Both are stored
 * in one step: apart, an app that is closed or storage that fails in between would look like a
 * change made here next time.
 */
interface ItemsStore {
    /** Changes the library in one step (nothing else changes it meanwhile), and what was synced unless that is null; returns the library. */
    suspend fun edit(change: (Library) -> Pair<Library, ItemSyncState?>): Library

    suspend fun keep(state: ItemSyncState) {
        edit { it to state }
    }
}

/**
 * What this device knows of the account's items: the version it synced to and every row as it last
 * synced it (the base for merging). Deleted rows aren't kept.
 */
data class ItemSyncState(
    val version: Long = 0,
    val rows: Map<String, ItemRow> = emptyMap(),
)

/**
 * One per-item sync (#106, docs/sync.md), the same as the web app's syncItems: reads the rows
 * changed since the last sync and merges them into the library ([SyncRows.merge], three ways, with
 * the row as last synced), then saves the rows this device changed. A row another device changed
 * first comes back as a conflict; it is merged the same way and saved again. Plain Kotlin, unit
 * tested.
 */
object ItemSync {
    /** Saves after other devices' changes are tried again this often, then given up until next time. */
    const val MAX_ATTEMPTS = 4

    /** At most this many rows per save (the account's limit). */
    const val BATCH = 500

    /** The account refuses a save over 4 MB (worker/src/account.ts); well under it. */
    const val BATCH_BYTES = 3 * 1024 * 1024

    /** The account keeps no row with a longer key or more data than this (worker/src/account.ts). */
    const val MAX_KEY_LENGTH = 2048
    const val MAX_ROW_BYTES = 64 * 1024

    /** Whether the account would refuse this row for its size. Such a row stays on this device only. */
    fun tooLarge(change: ItemChange): Boolean =
        change.key.length > MAX_KEY_LENGTH || (change.data != null && Json.write(change.data).length > MAX_ROW_BYTES)

    /**
     * Returns the new state, which is stored after each step: what was merged in is in the library
     * then, so it must be in the base too. Else a sync that is cut off (offline, the app closed) makes
     * the next one take it for this device's own change, and undo what another device did meanwhile.
     */
    suspend fun run(
        target: ItemsTarget,
        state: ItemSyncState,
        now: Long,
        store: ItemsStore,
    ): ItemSyncState {
        val keepSince = now - SyncRows.KEEP_READ_MS
        // The other devices' changes first.
        val read = readChanges(target, state, now, store)
        val base = HashMap(read.rows)

        // Then this device's changes. Rows too large for the account (a very long link, very many
        // highlights) are left out, so the others still sync; they are looked at again next time.
        val refused = HashSet<String>()
        var attempt = 0
        while (true) {
            var changes: List<ItemChange> = emptyList()
            store.edit { library ->
                changes = changes(library, base, keepSince).filter { it.key !in refused && (!tooLarge(it) || !refused.add(it.key)) }
                library to null
            }
            if (changes.isEmpty()) break
            if (attempt++ >= MAX_ATTEMPTS) throw SyncException(SyncProblem.ServerError)
            for (batch in batches(changes)) {
                val written = target.writeItems(batch)
                refused.addAll(written.refused)
                for (change in batch) {
                    val saved = written.saved[change.key] ?: continue
                    if (change.data == null) base.remove(change.key) else base[change.key] = ItemRow(change.key, saved, change.data)
                }
                // One this version can't read can't be merged: left alone too, else it would hold up every sync.
                written.conflicts.filterNot(::readable).mapTo(refused) { it.key }
                store.edit { library ->
                    takeIn(library, base, written.conflicts, keepSince, keepDeleted = true) to ItemSyncState(read.version, HashMap(base))
                }
            }
        }
        return ItemSyncState(read.version, base).also { if (it != state) store.keep(it) }
    }

    /** Takes in what the other devices changed since [state]; gives what is synced then. */
    suspend fun readChanges(
        target: ItemsTarget,
        state: ItemSyncState,
        now: Long,
        store: ItemsStore,
    ): ItemSyncState {
        val base = HashMap(state.rows)
        var version = state.version
        while (true) {
            val page = target.readItems(version)
            version = page.version
            if (page.rows.isNotEmpty()) {
                store.edit { library -> takeIn(library, base, page.rows, now - SyncRows.KEEP_READ_MS) to ItemSyncState(version, HashMap(base)) }
            }
            if (!page.more) return ItemSyncState(version, base)
        }
    }

    /** Whether this version understands the row's data. */
    fun readable(row: ItemRow): Boolean =
        row.data == null || !row.key.startsWith(SyncRows.ITEM) || SyncRows.itemOf(row.key.removePrefix(SyncRows.ITEM), row.data, null) != null

    /**
     * [changes] in saves the account accepts: at most [BATCH] rows and about [BATCH_BYTES] each. Two in
     * a row that are [joined] always go in the same save.
     */
    fun batches(
        changes: List<ItemChange>,
        joined: (first: ItemChange, second: ItemChange) -> Boolean = { _, _ -> false },
    ): List<List<ItemChange>> {
        val units = ArrayList<MutableList<ItemChange>>()
        for (change in changes) {
            val unit = units.lastOrNull()
            if (unit != null && joined(unit.last(), change)) unit += change else units += mutableListOf(change)
        }
        val out = ArrayList<MutableList<ItemChange>>()
        var size = 0
        for (unit in units) {
            val bytes = unit.sumOf { it.key.length * 3 + Json.write(it.data).encodeToByteArray().size }
            val last = out.lastOrNull()
            if (last == null || last.size + unit.size > BATCH || size + bytes > BATCH_BYTES) {
                out += unit
                size = bytes
            } else {
                last += unit
                size += bytes
            }
        }
        return out
    }

    /**
     * The library after merging [rows] from the account into it; [base] then holds them as synced.
     * Rows this device already has at that version (its own saves coming back) are skipped. A
     * deleted row is kept in [base] only with [keepDeleted] (a conflict): saving that key again
     * must name the deletion's version.
     */
    fun takeIn(
        library: Library,
        base: MutableMap<String, ItemRow>,
        rows: List<ItemRow>,
        keepSince: Long,
        keepDeleted: Boolean = false,
    ): Library {
        var result = library
        val articles = library.articles.associateBy { it.key }
        // Read marks are applied together at the end: one at a time would be slow with thousands.
        val reads = HashMap<String, Long?>()
        for (row in rows) {
            val known = base[row.key]
            if (known != null && known.version >= row.version) continue
            // Data this version can't read is left alone: neither applied nor taken as the base.
            if (!readable(row)) continue
            // Taking a row in only changes that row's article, so the articles as they were still answer for the others.
            val local = SyncRows.localRow(result, row.key, keepSince, known?.data, articles)
            val merged = SyncRows.merge(row.key, known?.data, local, row.data)
            if (!SyncRows.same(row.key, merged, local)) {
                if (row.key.startsWith(SyncRows.READ)) reads[row.key.removePrefix(SyncRows.READ)] = SyncRows.readTimeOf(merged) else result = SyncRows.apply(result, row.key, merged, keepSince)
            }
            if (row.data == null && !keepDeleted) base.remove(row.key) else base[row.key] = row
        }
        return SyncRows.applyReads(result, reads, keepSince)
    }

    /** The rows whose data on this device differs from what was last synced, to save. */
    fun changes(
        library: Library,
        base: Map<String, ItemRow>,
        keepSince: Long,
    ): List<ItemChange> {
        val local = SyncRows.localRows(library, keepSince)
        val out = ArrayList<ItemChange>()
        for ((key, data) in local) {
            val known = base[key]
            if (!SyncRows.same(key, data, known?.data)) out.add(ItemChange(key, known?.version ?: 0, data))
        }
        // Rows this device had that are gone here now (unknown kinds stay as they are).
        val articles by lazy { library.articles.associateBy { it.key } }
        for ((key, known) in base) {
            if (key in local || !(key.startsWith(SyncRows.ITEM) || key.startsWith(SyncRows.READ))) continue
            if (known.data == null) continue
            if (key.startsWith(SyncRows.READ) && SyncRows.localRow(library, key, keepSince, known.data, articles) != null) continue
            out.add(ItemChange(key, known.version, null))
        }
        return out
    }
}
