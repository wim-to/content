package to.wim.content.sync

import to.wim.content.data.Library

/** [ItemSync.run] on a library changed by [update]; [keep] gets what was synced, after the library it belongs to. */
suspend fun ItemSync.run(
    target: ItemsTarget,
    state: ItemSyncState,
    now: Long,
    keep: suspend (ItemSyncState) -> Unit = {},
    became: Map<String, Set<String>> = emptyMap(),
    update: suspend ((Library) -> Library) -> Library,
): ItemSyncState =
    run(
        target,
        state,
        now,
        object : ItemsStore {
            override suspend fun edit(change: (Library) -> Pair<Library, ItemSyncState?>): Library {
                var synced: ItemSyncState? = null
                val library = update { library -> change(library).also { synced = it.second }.first }
                synced?.let { keep(it) }
                return library
            }
        },
        became,
    )
