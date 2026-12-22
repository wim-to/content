package to.wim.content.services

import to.wim.content.data.Feed
import to.wim.content.data.Library
import to.wim.content.data.ServiceImport
import to.wim.content.data.addToReadingList
import to.wim.content.data.changeItem
import to.wim.content.sync.ItemChange
import to.wim.content.sync.ItemRow
import to.wim.content.sync.ItemSync
import to.wim.content.sync.ItemSyncState
import to.wim.content.sync.ItemsPage
import to.wim.content.sync.ItemsStore
import to.wim.content.sync.ItemsWritten
import to.wim.content.sync.Json
import to.wim.content.sync.SyncException
import to.wim.content.sync.SyncProblem
import to.wim.content.sync.SyncRows
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same cases as the web app's web/test/sharedNotes.test.ts. */
class SharedNotesTest {
    private fun entry(id: String) = RemoteEntry(id, "https://a.example/$id", id, addedAt = 1, archived = false, liked = false, tags = emptyList())

    private data class Save(
        val keys: List<String>,
        val quiet: Boolean,
    )

    /** An account's items as the server keeps them, with its turn. */
    private class Account {
        var version = 0L
        val rows = LinkedHashMap<String, ItemRow>()
        val saves = mutableListOf<Save>()
        var turn: String? = null

        /** A row the server finds too large. */
        var refuses = ""

        /** Saves arrive, but the connection is lost before the answer. */
        var lost = false

        /** Runs before a save is looked at. */
        var before: () -> Unit = {}

        fun put(
            key: String,
            data: Map<String, Any?>?,
        ) {
            version++
            rows[key] = ItemRow(key, version, data)
        }

        fun target(device: String) =
            object : NotesTarget {
                override suspend fun readItems(since: Long) = ItemsPage(version, rows.values.filter { it.version > since }, false)

                override suspend fun writeItems(
                    rows: List<ItemChange>,
                    together: Boolean,
                    quiet: Boolean,
                ): ItemsWritten {
                    before()
                    val all = this@Account.rows
                    val conflicts = rows.filter { (all[it.key]?.version ?: 0L) != it.baseVersion }.map { all[it.key] ?: ItemRow(it.key, 0, null) }
                    if (conflicts.isNotEmpty()) return ItemsWritten(version, emptyMap(), conflicts, emptySet())
                    version++
                    val (refused, taken) = rows.partition { it.key == refuses }
                    for (c in taken) all[c.key] = ItemRow(c.key, version, c.data)
                    saves += Save(taken.map { it.key }, quiet)
                    if (lost) throw SyncException(SyncProblem.Offline)
                    return ItemsWritten(version, taken.associate { it.key to version }, emptyList(), refused.map { it.key }.toSet())
                }

                override suspend fun turn(release: Boolean): Turn {
                    val granted = turn == null || turn == device
                    if (granted) turn = if (release) null else device
                    return Turn(granted, if (granted) 0 else 50_000, version)
                }
            }
    }

    private class Device(
        account: Account,
        name: String,
        own: ServiceState = ServiceState(),
    ) {
        var library = Library()
        var state = ItemSyncState()
        var now = 1_000_000L

        /** The library and the version stored in one step, each time. */
        val stored = mutableListOf<Pair<Library, Long>>()
        private val store =
            object : ItemsStore {
                override suspend fun edit(change: (Library) -> Pair<Library, ItemSyncState?>): Library {
                    val (next, synced) = change(library)
                    library = next
                    if (synced != null) {
                        state = synced
                        stored += next to synced.version
                    }
                    return next
                }
            }
        val notes =
            SharedNotes(
                account.target(name),
                "1",
                own,
                object : SharedItems {
                    override suspend fun current() = library

                    override fun tidy(library: Library) = library

                    override suspend fun <T> use(run: suspend (state: ItemSyncState, store: ItemsStore) -> T): T = run(state, store)
                },
                clock = { now },
            )

        /** The account's own sync of the items, outside [notes]. */
        suspend fun read(account: Account) {
            ItemSync.readChanges(account.target("own"), state, now, store)
        }
    }

    private fun add(
        library: Library,
        n: Int,
    ) = library.addToReadingList("https://a.example/$n", n.toString(), n.toLong()).first

    private val key = "a.example/1"
    private val item = SyncRows.ITEM + key
    private val record = SharedNotes.NOTES + key

    private fun change(
        library: Library,
        more: (to.wim.content.data.Item) -> to.wim.content.data.Item,
    ) = library.changeItem(key, more)

    @Suppress("UNCHECKED_CAST")
    private fun roundTrip(data: Map<String, Any?>) = Json.parse(Json.write(data)) as Map<String, Any?>

    @Test
    fun `a record comes back as it went`() {
        val e = entry("5").copy(archived = true, tags = listOf("x"), progress = 0.25f, linked = false, want = Want(entry("5").copy(liked = true)))
        val links = mapOf("h" to HighlightLink("r", "n"))
        val (back, backLinks) = SharedNotes.entryIn(roundTrip(SharedNotes.recordOf(e, links)))
        assertEquals(links, backLinks)
        assertEquals(e.copy(want = null), back.copy(want = null))
        assertEquals(true, back.want?.entry?.liked)
        assertEquals(false, back.want?.entry?.archived)
        val gone = SharedNotes.entryIn(roundTrip(SharedNotes.recordOf(entry("5").copy(want = Want(null)), null))).first
        assertNotNull(gone.want)
        assertNull(gone.want?.entry)
        assertNull(SharedNotes.entryIn(SharedNotes.recordOf(entry("5"), null)).first.want)
    }

    @Test
    fun `a record isn't sent again when nothing changed, also not with its fields in another order`() {
        val notes = ServiceNotes(ServiceState("c", mapOf(key to entry("1"))))
        val rows = LinkedHashMap<String, ItemRow>()
        for (c in SharedNotes.recordChanges(notes, rows, "1", 0)) rows[c.key] = ItemRow(c.key, 1, roundTrip(c.data!!).entries.reversed().associate { it.key to it.value })
        assertEquals(listOf(record, SharedNotes.NOTES), rows.keys.toList())
        notes.cursor = "later"
        assertTrue(SharedNotes.recordChanges(notes, rows, "1", 60_000).isEmpty())
        assertEquals(listOf(SharedNotes.NOTES), SharedNotes.recordChanges(notes, rows, "1", 2 * 60 * 60_000L).map { it.key })
    }

    @Test
    fun `a record drops its highlights when they don't fit`() {
        val links = mapOf("h" to HighlightLink("r", "x".repeat(400_000)))
        val first = SharedNotes.recordChanges(ServiceNotes(ServiceState(null, mapOf(key to entry("1")), highlights = mapOf(key to links))), emptyMap(), "1", 0).first()
        assertEquals("1", first.data?.get("id"))
        assertFalse("highlights" in first.data!!)
    }

    @Test
    fun `the notes of another Instapaper user count for nothing`() {
        val rows =
            mapOf(
                SharedNotes.NOTES to ItemRow(SharedNotes.NOTES, 1, mapOf("user" to "2", "cursor" to "c", "at" to 0L)),
                record to ItemRow(record, 1, SharedNotes.recordOf(entry("1"), null)),
            )
        assertNull(SharedNotes.notesIn(rows, "1"))
        assertEquals("1", SharedNotes.notesIn(rows, "2")?.rows?.get(key)?.remoteId)
        assertEquals(listOf(record to true, SharedNotes.NOTES to false), SharedNotes.recordChanges(ServiceNotes(ServiceState()), rows, "1", 0).map { it.key to (it.data == null) })
    }

    @Test
    fun `a sign-in without a user id isn't written down whole`() {
        assertEquals("7", SharedNotes.userOf(7, "secret-token-abcdef"))
        assertEquals("token abcdef", SharedNotes.userOf(null, "secret-token-abcdef"))
    }

    @Test
    fun `one device at a time has the turn`() =
        runBlocking {
            val account = Account()
            val (a, b) = Device(account, "a") to Device(account, "b")
            assertNull(a.notes.open())
            assertEquals(20_000L, b.notes.open())
            a.notes.close()
            assertNull(b.notes.open())
        }

    @Test
    fun `an article and its record are saved together, before this device shows it`() =
        runBlocking {
            val account = Account()
            val (a, b) = Device(account, "a") to Device(account, "b")
            a.notes.open()
            account.before = { assertTrue(a.library.items.isEmpty()) }
            a.notes.take { library, notes ->
                notes.rows[key] = entry("1")
                notes.cursor = "c1"
                add(library, 1)
            }
            assertEquals(listOf(Save(listOf(item, record, SharedNotes.NOTES), quiet = false)), account.saves)
            assertEquals(1, a.library.items.size)
            // Stored at once with what was synced.
            assertEquals(a.library to account.version, a.stored.last())
            a.notes.close()
            b.notes.open()
            assertEquals("c1", b.notes.notes.cursor)
            assertEquals("1", b.notes.notes.rows[key]?.remoteId)
            assertEquals(1, b.library.items.size)
        }

    @Test
    fun `a change another device saved meanwhile is taken in first, and nothing is lost`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.library = add(a.library, 1)
            a.notes.open()
            a.notes.take { library, notes -> library.also { notes.rows[key] = entry("1") } }
            val other = change(a.library) { it.copy(note = "theirs") }.items[0]
            var once = true
            account.before = {
                if (once) account.put(item, SyncRows.itemData(other))
                once = false
            }
            a.notes.take { library, _ -> change(library) { it.copy(liked = true) } }
            assertEquals("theirs" to true, a.library.items[0].let { it.note to it.liked })
            assertEquals("theirs", account.rows[item]?.data?.get("note"))
            assertEquals(true, account.rows[item]?.data?.get("liked"))
        }

    @Test
    fun `a change made here while it saves stays, and isn't in what was synced`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.library = add(a.library, 1)
            a.notes.open()
            account.before = { a.library = change(a.library) { it.copy(note = "typed") } }
            a.notes.take { library, notes ->
                notes.rows[key] = entry("1")
                change(library) { it.copy(liked = true) }
            }
            assertEquals("typed" to true, a.library.items[0].let { it.note to it.liked })
            val synced = a.state.rows[item]?.data.orEmpty()
            assertEquals(true, synced["liked"])
            assertTrue((synced["note"] as? String).isNullOrEmpty())
        }

    @Test
    fun `it costs no save when nothing changed, and a quiet one when only a record did`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.notes.open()
            a.notes.take { library, notes -> add(library, 1).also { notes.rows[key] = entry("1") } }
            val saves = account.saves.size
            a.notes.take { library, _ -> library }
            assertEquals(saves, account.saves.size)
            a.notes.note { it.rows[key] = entry("1").copy(liked = true) }
            a.notes.flush()
            assertEquals(Save(listOf(record), quiet = true), account.saves.last())
        }

    @Test
    fun `it stops when another device got the turn`() {
        val account = Account()
        val a = Device(account, "a")
        runBlocking { a.notes.open() }
        account.turn = "b"
        a.now += 40_000
        val e = assertThrows(ServiceException::class.java) { runBlocking { a.notes.tick() } }
        assertEquals(ServiceProblem.Stopped, e.problem)
        a.notes.note { it.rows[key] = entry("1") }
        runBlocking { a.notes.close() }
        assertTrue(account.saves.isEmpty())
        assertEquals("b", account.turn)
    }

    @Test
    fun `it starts from what this device knew, once, and after that the account's counts`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a", ServiceState("mine", mapOf(key to entry("1"))))
            a.notes.open()
            assertEquals("mine", a.notes.notes.cursor)
            a.notes.take { library, _ -> add(library, 1) }
            a.notes.close()
            val b = Device(account, "b", ServiceState("old", mapOf("a.example/9" to entry("9"))))
            b.notes.open()
            assertEquals(setOf(key), b.notes.notes.rows.keys.toSet())
        }

    @Test
    fun `an article too large for the account stays here, and no other device removes it there`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.notes.open()
            a.notes.take { library, notes ->
                notes.rows[key] = entry("1")
                change(add(library, 1)) { it.copy(note = "x".repeat(600_000)) }
            }
            assertEquals(1, a.library.items.size)
            assertFalse(item in account.rows)
            assertEquals(false, account.rows[record]?.data?.get("linked"))
        }

    @Test
    fun `a large take is split into saves, an article never without its record`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.notes.open()
            a.notes.take { library, notes ->
                for (n in 1..700) notes.rows["a.example/$n"] = entry(n.toString())
                (1..700).fold(library, ::add)
            }
            assertTrue(account.saves.size > 1)
            for ((keys) in account.saves) {
                assertTrue(keys.size <= 500)
                for (k in keys.filter { it.startsWith(SyncRows.ITEM) }) assertTrue(SharedNotes.NOTES + k.removePrefix(SyncRows.ITEM) in keys)
            }
            assertEquals(SharedNotes.NOTES, account.saves.last().keys.last())
            assertEquals(700, a.library.items.size)
        }

    @Test
    fun `every save is within what the server takes, wherever an article falls in it`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.notes.open()
            // Two are in the account already: only their records go, so an article falls on the last place of
            // the first save and a record on that of the second.
            a.notes.take { library, _ -> add(add(library, 1), 400) }
            account.saves.clear()
            a.notes.take { library, notes ->
                for (n in 1..900) notes.rows["a.example/$n"] = entry(n.toString())
                (1..900).filter { it != 1 && it != 400 }.fold(library, ::add)
            }
            assertTrue(account.saves.size > 2)
            for ((keys) in account.saves) {
                assertTrue(keys.size <= 500)
                for (k in keys.filter { it.startsWith(SyncRows.ITEM) }) assertTrue(SharedNotes.NOTES + k.removePrefix(SyncRows.ITEM) in keys)
            }
        }

    @Test
    fun `an article too large for the account that is added at Instapaper isn't in step for the other devices`() =
        runBlocking {
            val account = Account()
            val a = Device(account, "a")
            a.library = change(add(a.library, 1)) { it.copy(note = "x".repeat(600_000)) }
            a.notes.open()
            a.notes.take { library, _ -> library }
            // Added there, and written down.
            a.notes.note { it.rows[key] = entry("1") }
            a.notes.close()
            assertFalse(item in account.rows)
            assertEquals("1", account.rows[record]?.data?.get("id"))
            assertEquals(false, account.rows[record]?.data?.get("linked"))
        }

    @Test
    fun `an article the server finds too large isn't in step for the other devices either`() =
        runBlocking {
            val account = Account()
            account.refuses = item
            val a = Device(account, "a")
            a.notes.open()
            a.notes.take { library, notes -> add(library, 1).also { notes.rows[key] = entry("1") } }
            a.notes.close()
            assertEquals(1, a.library.items.size)
            assertEquals(false, account.rows[record]?.data?.get("linked"))
        }

    @Test
    fun `it stops after a pause longer than its turn, as another device may have gone on`() {
        val account = Account()
        val a = Device(account, "a")
        runBlocking { a.notes.open() }
        a.now += 10 * 60_000
        val e = assertThrows(ServiceException::class.java) { runBlocking { a.notes.tick() } }
        assertEquals(ServiceProblem.Stopped, e.problem)
        a.notes.note { it.rows[key] = entry("1") }
        runBlocking { a.notes.close() }
        assertTrue(account.saves.isEmpty())
    }

    @Test
    fun `it knows from this device what is at Instapaper of an article whose link is too long for the account`() =
        runBlocking {
            val account = Account()
            val long = "a.example/" + "x".repeat(3000)
            val a = Device(account, "a")
            a.notes.open()
            a.notes.take { library, notes -> library.also { notes.rows[long] = entry("7") } }
            a.notes.close()
            val again = Device(account, "a", ServiceState("c", mapOf(long to entry("7"), key to entry("1"))))
            again.notes.open()
            assertEquals(setOf(long), again.notes.notes.rows.keys.toSet())
        }

    @Test
    fun `what changed here while a sync ran goes on top of what it made`() {
        val base = add(add(Library(), 1), 2)
        val taken = change(add(base, 3)) { it.copy(liked = true) }
        assertSame(taken, SharedNotes.rebase(base, base, taken))
        // Meanwhile: a note on the first, the second removed, and a feed added.
        val feed = Feed("https://news.example/feed", "News")
        val here = change(base) { it.copy(note = "typed") }.let { lib -> lib.copy(items = lib.items.filter { it.key != "a.example/2" }, feeds = listOf(feed)) }
        val result = SharedNotes.rebase(base, here, taken)
        assertEquals(setOf(key, "a.example/3"), result.items.map { it.key }.toSet())
        assertEquals("typed" to true, result.items.first { it.key == key }.let { it.note to it.liked })
        assertEquals(listOf(feed.url), result.feeds.map { it.url })
    }

    @Test
    fun `an article saved here while a sync brings it in keeps its tags and like`() {
        val taken = change(add(Library(), 1)) { it.copy(liked = true, tags = listOf("keep")) }
        val here = change(add(Library(), 1)) { it.copy(note = "typed") }
        val item = SharedNotes.rebase(Library(), here, taken).items.single()
        assertEquals(Triple("typed", true, listOf("keep")), Triple(item.note, item.liked, item.tags))
    }

    @Test
    fun `what this device knew is out of date once the account has no import any more`() {
        val own = ServiceState(cursor = "1", rows = mapOf(key to entry("1")))
        // Disconnected on another device, and maybe connected again.
        assertTrue(SharedNotes.outOfDate(own, null))
        // From before the notes were shared: the account has the import's record.
        assertFalse(SharedNotes.outOfDate(own, ServiceImport(1, 1, true)))
        // Just connected: nothing known yet.
        assertFalse(SharedNotes.outOfDate(ServiceState(), null))
    }

    @Test
    fun `it goes on, and gives the turn back, after a save that arrived while its answer got lost`() {
        val account = Account()
        val a = Device(account, "a")
        runBlocking { a.notes.open() }
        account.lost = true
        assertThrows(SyncException::class.java) {
            runBlocking {
                a.notes.take { library, notes ->
                    notes.rows[key] = entry("1")
                    notes.cursor = "1"
                    add(library, 1)
                }
            }
        }
        runBlocking { a.notes.close() }
        account.lost = false
        assertNull(account.turn)
        val again = Device(account, "a")
        again.state = a.state
        runBlocking { again.notes.open() }
        assertEquals(listOf(key), again.library.items.map { it.key })
        assertEquals("1", again.notes.notes.rows[key]?.remoteId)
        assertTrue(again.state.rows.keys.none { it.startsWith(ItemSync.SENDING) })
    }

    @Test
    fun `a change made at Instapaper isn't undone when the save that brought it got no answer`() {
        val account = Account()
        val a = Device(account, "a")
        a.library = add(a.library, 1)
        runBlocking {
            a.notes.open()
            a.notes.take { library, notes -> library.also { notes.rows[key] = entry("1") } }
        }
        account.lost = true
        runCatching { runBlocking { a.notes.take { library, _ -> change(library) { it.copy(liked = true) } } } }
        account.lost = false
        // Liked at Instapaper, not here yet; here a note is written meanwhile.
        a.library = change(a.library) { it.copy(note = "typed") }
        val again = Device(account, "a")
        again.library = a.library
        again.state = a.state
        runBlocking { again.notes.open() }
        assertEquals("typed" to true, again.library.items[0].let { it.note to it.liked })
    }

    @Test
    fun `nothing of an old connection comes back when Instapaper was disconnected elsewhere`() {
        val account = Account()
        val b = Device(account, "b")
        runBlocking {
            b.notes.open()
            b.notes.take { library, notes ->
                for (n in 1..3) notes.rows["a.example/$n"] = entry("$n")
                notes.cursor = "500"
                (1..3).fold(library) { all, n -> all.addToReadingList("https://a.example/$n", "$n", 1).first }
            }
        }
        for (key in account.rows.keys.filter { it.startsWith(SharedNotes.NOTES) }) account.put(key, null)
        b.notes.note { it.rows["a.example/1"] = entry("1").copy(liked = true) }
        assertThrows(ServiceException::class.java) { runBlocking { b.notes.flush() } }
        runBlocking { b.notes.close() }
        assertTrue(account.rows.values.none { it.key.startsWith(SharedNotes.NOTES) && it.data != null })
    }

    @Test
    fun `a device frozen for longer than its turn writes nothing over the next one's, also once it read the account again`() {
        val account = Account()
        val a = Device(account, "a")
        val b = Device(account, "b")
        val second = "a.example/2"
        runBlocking {
            a.notes.open()
            a.notes.take { library, notes -> library.also { notes.rows[key] = entry("1").also { notes.cursor = "100" } } }
            a.notes.note { it.rows[key] = entry("1").copy(tags = listOf("old")) }
            account.turn = null
            b.notes.open()
            b.notes.take { library, notes -> library.also { notes.rows[second] = entry("2").also { notes.cursor = "900" } } }
            b.notes.close()
            // The account's own sync runs first, so no save would conflict any more.
            a.read(account)
        }
        val e = assertThrows(ServiceException::class.java) { runBlocking { a.notes.flush() } }
        assertEquals(ServiceProblem.Stopped, e.problem)
        assertThrows(ServiceException::class.java) { runBlocking { a.notes.take { library, _ -> library } } }
        assertNotNull(account.rows[SharedNotes.NOTES + second]?.data)
        assertEquals("900", account.rows[SharedNotes.NOTES]?.data?.get("cursor"))
    }
}
