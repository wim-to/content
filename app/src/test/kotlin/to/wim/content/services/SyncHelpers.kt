package to.wim.content.services

import to.wim.content.data.Item
import to.wim.content.data.Library

/** [ServiceSync.run] for a device without an account: the notes go in as [state] and come out in the result. */
suspend fun ServiceSync.run(
    service: ReadingListService,
    state: ServiceState,
    full: Boolean = true,
    editedAt: Map<String, Long> = emptyMap(),
    elsewhere: Set<String> = emptySet(),
    textOf: suspend (Item) -> String? = { null },
    now: Long = System.currentTimeMillis(),
    markNewslettersUnread: Boolean = false,
    keep: suspend (ServiceState) -> Unit = {},
    update: suspend ((Library) -> Library) -> Library,
): ServiceSyncResult = run(service, OwnNotes(state, update, store = keep), full, editedAt, elsewhere, textOf, now, markNewslettersUnread)

/** [ServiceSync.import] for a device without an account. */
suspend fun ServiceSync.import(
    service: ReadingListService,
    state: ServiceState,
    everything: Boolean,
    update: suspend ((Library) -> Library) -> Library,
): ServiceSyncResult = import(service, OwnNotes(state, update), everything)
