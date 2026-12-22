package to.wim.content.services

import to.wim.content.data.Library

/** What was last seen or sent at a service ([ServiceState]), while a sync changes it. */
class ServiceNotes(
    var cursor: String?,
    val rows: MutableMap<String, RemoteEntry>,
    val links: MutableMap<String, Map<String, HighlightLink>>,
    var origins: Map<String, String> = emptyMap(),
) {
    constructor(state: ServiceState) : this(state.cursor, LinkedHashMap(state.rows), LinkedHashMap(state.highlights), state.origins)

    fun copy() = ServiceNotes(cursor, LinkedHashMap(rows), LinkedHashMap(links), origins)

    fun state() = ServiceState(cursor, HashMap(rows), origins, HashMap(links))
}

/** Keeps the notes of a sync together with the library they belong to: [OwnNotes] or [SharedNotes]. */
interface Keeper {
    val notes: ServiceNotes

    /** The library as it is right now. */
    suspend fun current(): Library

    /**
     * Changes the library and the notes in one step; gives the library with the change. [change] can
     * run more than once (another device changed something), each time on both as they are then.
     */
    suspend fun take(change: (Library, ServiceNotes) -> Library): Library

    /** Changes the notes, to be stored before long. */
    fun note(change: (ServiceNotes) -> Unit)

    /** Stores what [note] changed. */
    suspend fun flush()

    /** Before each call to the service: stores now and then, and stops when another device took over. */
    suspend fun tick()

    companion object {
        /** How often a long sync stores how far it got. */
        const val STEP_MS = 30_000L
    }
}

/** The notes of a device without a Content account: its own, stored by [store] with the library ([update]). */
class OwnNotes(
    state: ServiceState,
    private val update: suspend ((Library) -> Library) -> Library,
    private val clock: () -> Long = System::currentTimeMillis,
    private val store: suspend (ServiceState) -> Unit = {},
) : Keeper {
    override var notes = ServiceNotes(state)
        private set
    private var dirty = false
    private var stored = clock()

    override suspend fun current() = update { it }

    override suspend fun take(change: (Library, ServiceNotes) -> Library): Library {
        var next = notes
        val library = update { library -> notes.copy().let { copy -> change(library, copy).also { next = copy } } }
        notes = next
        dirty = true
        flush()
        return library
    }

    override fun note(change: (ServiceNotes) -> Unit) {
        change(notes)
        dirty = true
    }

    override suspend fun flush() {
        if (!dirty) return
        store(notes.state())
        dirty = false
        stored = clock()
    }

    override suspend fun tick() {
        if (clock() - stored >= Keeper.STEP_MS) flush()
    }
}
