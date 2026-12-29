package to.wim.content.services

import to.wim.content.data.Article
import to.wim.content.data.Item
import to.wim.content.data.Library
import to.wim.content.data.Newsletters
import to.wim.content.data.ReadingListEntry
import to.wim.content.data.ReadingState
import to.wim.content.data.Saved
import to.wim.content.data.SavedTab
import to.wim.content.data.addToReadingList
import to.wim.content.data.changeItem
import to.wim.content.data.item
import to.wim.content.data.joinDuplicateItems
import to.wim.content.data.setLiked
import to.wim.content.data.setReadingState
import to.wim.content.data.setTags
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class ServiceSyncTest {
    /** A reading-list service in memory: what it has, a cursor per change, and a call that can fail. */
    private class FakeService(
        override val id: String = "fake",
        override val features: Set<ServiceFeature> = setOf(ServiceFeature.Progress),
        /** Lists everything each time (as Raindrop), so what is missing was deleted there. */
        val complete: Boolean = false,
    ) : ReadingListService {
        val entries = LinkedHashMap<String, RemoteEntry>()
        private val changedAt = HashMap<String, Int>()
        private val deletedAt = HashMap<String, Int>()
        var clock = 1
        var nextId = 100
        var failAfter = Int.MAX_VALUE
        val calls = mutableListOf<String>()

        /** The article text each add brought, by address (#247). */
        val contents = HashMap<String, String?>()

        private fun call(name: String) {
            if (failAfter-- <= 0) throw ServiceException(ServiceProblem.RateLimited)
            calls += name
        }

        /** Short links it follows to an article it has, by its id. */
        val follows = HashMap<String, String>()

        /** What it answers for one address or id, always. */
        val refuses = HashMap<String, ServiceProblem>()

        private fun refuse(what: String) {
            refuses[what]?.let { throw ServiceException(it) }
        }

        /** Another app changes the account. */
        fun put(entry: RemoteEntry) {
            entries[entry.remoteId] = entry
            changedAt[entry.remoteId] = ++clock
        }

        fun delete(remoteId: String) {
            entries.remove(remoteId)
            deletedAt[remoteId] = ++clock
        }

        override suspend fun changes(
            cursor: String?,
            full: Boolean,
        ): RemoteChanges {
            call("changes")
            if (complete) return RemoteChanges(entries.values.toList(), emptyList(), clock.toString(), complete = true)
            val since = cursor?.toInt() ?: 0
            return RemoteChanges(
                entries.values.filter { (changedAt[it.remoteId] ?: 0) > since },
                deletedAt.filterValues { it > since }.keys.toList(),
                clock.toString(),
            )
        }

        override suspend fun add(
            url: String,
            title: String,
            tags: List<String>,
            archived: Boolean,
            folder: String?,
            note: String,
            content: String?,
        ): RemoteEntry {
            call("add $url")
            refuse(url)
            contents[url] = content
            follows[url]?.let { id -> return entries.getValue(id).copy(title = title) }
            val existing = entries.values.firstOrNull { it.url == url }
            val entry =
                (existing ?: RemoteEntry("${nextId++}", url, title, addedAt = 5, archived = false, liked = false, tags = emptyList()))
                    .copy(title = title, tags = tags, archived = archived, folder = folder, note = note.takeIf { ServiceFeature.Notes in features })
            put(entry)
            return entry
        }

        override suspend fun replaceContent(
            have: RemoteEntry,
            content: String,
        ): RemoteEntry {
            call("replace ${have.url}")
            contents[have.url] = content
            return entries.getValue(have.remoteId)
        }

        override suspend fun update(
            have: RemoteEntry,
            want: RemoteEntry,
        ): RemoteEntry {
            call("update ${have.remoteId}")
            refuse(have.remoteId)
            val entry = want.copy(remoteId = have.remoteId)
            put(entry)
            return entry
        }

        override suspend fun remove(remoteId: String) {
            call("remove $remoteId")
            delete(remoteId)
        }

        override suspend fun folders(): List<String> = entries.values.mapNotNull { it.folder }.distinct()

        override var origins: Map<String, String> = emptyMap()
    }

    private var library = Library()
    private var state = ServiceState()
    private val service = FakeService()

    /** Connecting imports everything once (the user's choice, #251); then each sync keeps everything in step. */
    private fun sync(
        editedAt: Map<String, Long> = emptyMap(),
        markNewslettersUnread: Boolean = false,
    ): ServiceProblem? =
        runBlocking {
            if (state.cursor == null && state.rows.isEmpty()) {
                val imported = ServiceSync.import(service, state, everything = true) { change -> change(library).also { library = it } }
                state = imported.state
                if (imported.problem != null) return@runBlocking imported.problem
            }
            val result = ServiceSync.run(service, state, editedAt = editedAt, markNewslettersUnread = markNewslettersUnread) { change -> change(library).also { library = it } }
            state = result.state
            result.problem
        }

    /** Syncs another service with its own state, as ServiceManager would for each connected one. */
    private fun sync(
        other: FakeService,
        otherState: ServiceState,
        elsewhere: Set<String> = emptySet(),
    ): ServiceState =
        runBlocking {
            var start = otherState
            if (start.cursor == null && start.rows.isEmpty()) start = ServiceSync.import(other, start, everything = true) { change -> change(library).also { library = it } }.state
            ServiceSync.run(other, start, elsewhere = elsewhere) { change -> change(library).also { library = it } }.state
        }

    private fun remote(
        id: String,
        url: String,
        archived: Boolean = false,
        liked: Boolean = false,
        tags: List<String> = emptyList(),
        folder: String? = null,
    ) = RemoteEntry(id, url, "Title $id", "Desc", null, addedAt = 1_000, archived = archived, liked = liked, tags = tags, folder = folder)

    @Test
    fun `folders come in, filing here and archiving go out, and the folder is one place`() {
        service.put(remote("1", "https://a.example/1", folder = "Work"))
        assertNull(sync())
        assertEquals("Work", library.item("a.example/1")?.folder)
        assertTrue(Saved.isIn(library.item("a.example/1")!!, SavedTab.Folder("work")))
        // Filed elsewhere here: sent once.
        library = Saved.file(library, "a.example/1", "Later")
        assertNull(sync())
        assertEquals("Later", service.entries["1"]!!.folder)
        // Archiving takes it out of its folder, here and there.
        library = library.setReadingState("a.example/1", ReadingState.Archived)
        assertNull(library.item("a.example/1")!!.folder)
        assertNull(sync())
        assertTrue(service.entries["1"]!!.archived)
        assertNull(service.entries["1"]!!.folder)
        // Filed at the service while unchanged here: it comes back to read, in that folder.
        service.put(service.entries["1"]!!.copy(archived = false, folder = "Work"))
        assertNull(sync())
        assertEquals("Work", Saved.folderOf(library.item("a.example/1")!!))
    }

    @Test
    fun `connecting imports the whole account, with tags`() {
        service.put(remote("1", "https://a.example/1", tags = listOf("Work")))
        service.put(remote("2", "https://a.example/2", archived = true, liked = true))
        assertNull(sync())
        assertEquals(2, library.items.size)
        assertEquals(ReadingState.ToRead, library.item("a.example/1")?.readingList?.state)
        assertEquals(listOf("Work"), library.item("a.example/1")?.tags)
        val two = library.item("a.example/2")!!
        assertTrue(two.archived)
        assertTrue(two.liked)
        assertEquals(1_000L, two.readingList?.addedAt)
        assertEquals("Desc", two.description)
        // Nothing to send back.
        assertEquals(listOf("changes", "changes"), service.calls)
    }

    @Test
    fun `with the setting on, an email that arrives after connecting waits unread, one from the import doesn't`() {
        service.put(remote("1", "https://www.instapaper.com/read/1"))
        assertNull(sync(markNewslettersUnread = true))
        // Imported when connecting: read.
        assertFalse(library.item("instapaper.com/read/1")!!.unread)
        // Arrived since: a newsletter, unread; an article with an address, or one archived there, isn't.
        service.put(remote("2", "https://www.instapaper.com/read/2"))
        service.put(remote("3", "https://a.example/3"))
        service.put(remote("4", "https://www.instapaper.com/read/4", archived = true))
        assertNull(sync(markNewslettersUnread = true))
        assertTrue(library.item("instapaper.com/read/2")!!.unread)
        assertFalse(library.item("a.example/3")!!.unread)
        assertFalse(library.item("instapaper.com/read/4")!!.unread)
        // A change there later doesn't make it unread again once read.
        library = Newsletters.markRead(library, "instapaper.com/read/2")
        service.put(service.entries["2"]!!.copy(liked = true))
        assertNull(sync(markNewslettersUnread = true))
        assertFalse(library.item("instapaper.com/read/2")!!.unread)
        // Archived there: read.
        service.put(remote("5", "https://www.instapaper.com/read/5"))
        assertNull(sync(markNewslettersUnread = true))
        assertTrue(library.item("instapaper.com/read/5")!!.unread)
        service.put(service.entries["5"]!!.copy(archived = true))
        assertNull(sync(markNewslettersUnread = true))
        assertFalse(library.item("instapaper.com/read/5")!!.unread)
    }

    @Test
    fun `with the setting off, an email that arrives comes in read`() {
        service.put(remote("1", "https://a.example/1"))
        assertNull(sync())
        service.put(remote("2", "https://www.instapaper.com/read/2"))
        assertNull(sync())
        assertFalse(library.item("instapaper.com/read/2")!!.unread)
    }

    @Test
    fun `an email that only Instapaper has is never saved there again as a link`() {
        // In Saved by Instapaper's page (it came from there), with no row: deleted there, or rows forgotten.
        var lib = Library().addToReadingList("https://www.instapaper.com/read/77", "A newsletter", 1).first
        val fake = FakeService()
        runBlocking { ServiceSync.run(fake, ServiceState()) { change -> change(lib).also { lib = it } } }
        assertTrue(fake.calls.none { it.startsWith("add") })
        assertTrue(fake.entries.isEmpty())
    }

    @Test
    fun `a new article goes with Content's text to a service that takes it, only when saved recently`() {
        val day = 24 * 60 * 60 * 1000L
        val now = 30 * day
        val texts = FakeService(features = setOf(ServiceFeature.Content))
        var lib = Library().addToReadingList("https://b.example/new", "New", now - day).first
        lib = lib.addToReadingList("https://b.example/old", "Old", now - 8 * day).first
        val asked = mutableListOf<String>()
        runBlocking {
            ServiceSync.run(texts, ServiceState(), textOf = { item -> asked += item.key; "<p>${item.title}</p>" }, now = now) { change -> change(lib).also { lib = it } }
        }
        assertEquals("<p>New</p>", texts.contents["https://b.example/new"])
        // Saved more than a week ago (connecting brings the backlog): the service fetches the page itself.
        assertNull(texts.contents["https://b.example/old"])
        assertEquals(listOf("b.example/new"), asked)
        // A service without the feature never asks for the text.
        val plain = FakeService()
        runBlocking {
            ServiceSync.run(plain, ServiceState(), textOf = { error("not asked") }, now = now) { change -> change(lib).also { lib = it } }
        }
        assertNull(plain.contents["https://b.example/new"])
        assertTrue("https://b.example/new" in plain.contents)
    }

    @Test
    fun `a fuller text goes again to a service that takes texts and has the article (#468)`() {
        val texts = FakeService(features = setOf(ServiceFeature.Content))
        var lib = Library().addToReadingList("https://b.example/paywalled", "Paywalled", 10).first
        val state = runBlocking { ServiceSync.run(texts, ServiceState(), textOf = { "<p>Preview</p>" }, now = 20) { change -> change(lib).also { lib = it } } }.state
        val next = runBlocking { ServiceSync.resendText(texts, state, "b.example/paywalled", "<p>Whole article</p>") }
        assertEquals("<p>Whole article</p>", texts.contents["https://b.example/paywalled"])
        assertEquals(state.rows["b.example/paywalled"]!!.remoteId, next!!.rows["b.example/paywalled"]!!.remoteId)
        // Not there yet: it gets the text when it is added. A service without texts gets nothing.
        assertNull(runBlocking { ServiceSync.resendText(texts, state, "b.example/other", "<p>Text</p>") })
        val plain = FakeService()
        assertNull(runBlocking { ServiceSync.resendText(plain, state, "b.example/paywalled", "<p>Text</p>") })
        assertTrue(plain.calls.isEmpty())
        // A failed call changes nothing; a later fuller text tries again.
        texts.failAfter = 0
        assertNull(runBlocking { ServiceSync.resendText(texts, state, "b.example/paywalled", "<p>Text</p>") })
    }

    @Test
    fun `no text (offline, or the page can't be read) still adds the article`() {
        val texts = FakeService(features = setOf(ServiceFeature.Content))
        var lib = Library().addToReadingList("https://b.example/x", "X", 10).first
        val result = runBlocking { ServiceSync.run(texts, ServiceState(), textOf = { error("offline") }, now = 20) { change -> change(lib).also { lib = it } } }
        assertNull(result.problem)
        assertTrue("https://b.example/x" in texts.contents)
        assertNull(texts.contents["https://b.example/x"])
    }

    @Test
    fun `adding, archiving, liking and tagging here reach the service, and only once`() {
        library = library.addToReadingList("https://b.example/x", "X", 10).first
        sync()
        val id = state.rows["b.example/x"]!!.remoteId
        assertEquals("https://b.example/x", service.entries[id]?.url)

        library = library.setReadingState("b.example/x", ReadingState.Archived).setLiked("b.example/x", true).setTags("b.example/x", listOf("news"))
        sync()
        val entry = service.entries[id]!!
        assertTrue(entry.archived)
        assertTrue(entry.liked)
        assertEquals(listOf("news"), entry.tags)

        service.calls.clear()
        sync()
        assertEquals(listOf("changes"), service.calls)
    }

    @Test
    fun `taking an item out of Saved removes it at the service`() {
        library = Saved.file(library.addToReadingList("https://b.example/x", "X", 10).first, "b.example/x", "Tools")
        sync()
        val id = state.rows["b.example/x"]!!.remoteId
        assertEquals("Tools", service.entries[id]!!.folder)
        library = Saved.remove(library, "b.example/x")
        sync()
        assertNull(service.entries[id])
        assertFalse(state.rows.containsKey("b.example/x"))
    }

    @Test
    fun `a reading place that was only rounded isn't a change here`() {
        val base = remote("1", "https://a.example/1").copy(progress = 0.333f)
        val merged = ServiceSync.merge(base, base.copy(progress = 1 / 3f, liked = true), base.copy(progress = 0.8f), progress = true)
        assertEquals(0.8f, merged.progress)
        assertTrue(merged.liked)
        assertEquals(0.5f, ServiceSync.merge(base, base.copy(progress = 0.5f), base, progress = true).progress)
    }

    @Test
    fun `a second link to an article already there leaves its tags, like and place as they are, and gets them`() {
        sync()
        val story = "a.example/story"
        library = library.addToReadingList("https://a.example/story", "Story", 1_000).first.setLiked(story, true).setTags(story, listOf("work"))
        library = library.changeItem(story) { it.copy(progress = 0.6f) }
        sync()
        val id = state.rows.getValue(story).remoteId
        service.follows["https://t.example/abc"] = id
        library = library.addToReadingList("https://t.example/abc", "From a friend", 2_000).first.setTags("t.example/abc", listOf("friend"))
        repeat(3) { sync() }
        val there = service.entries.values.single()
        assertEquals("Story", there.title)
        assertTrue(there.liked)
        assertEquals(0.6f, there.progress)
        assertEquals(setOf("friend", "work"), there.tags.toSet())
        for (key in listOf(story, "t.example/abc")) {
            val item = library.item(key)!!
            assertTrue(item.liked)
            assertEquals(0.6f, item.progress)
            assertEquals("Story", item.title)
            assertTrue("work" in item.tags)
        }
    }

    @Test
    fun `two saved links that are one bookmark there, removing one leaves the other's`() {
        sync()
        library = library.addToReadingList("https://t.example/abc", "Story", 1_000).first
        library = library.addToReadingList("https://a.example/story", "Story", 2_000).first
        sync()
        // The service follows the short link: both are the bookmark of the article.
        val id = state.rows.getValue("a.example/story").remoteId
        state = state.copy(rows = state.rows + ("t.example/abc" to state.rows.getValue("t.example/abc").copy(remoteId = id)))
        library = Saved.remove(library, "t.example/abc")
        sync()
        sync()
        assertTrue(id in service.entries)
        assertEquals(listOf("a.example/story"), library.items.map { it.key })
        library = Saved.remove(library, "a.example/story")
        sync()
        assertFalse(id in service.entries)
    }

    @Test
    fun `a change at the service and one here to other fields both stay`() {
        service.put(remote("1", "https://a.example/1", tags = listOf("a")))
        sync()
        // Here: liked, tag b added. There: archived, tag a removed, tag c added.
        library = library.setLiked("a.example/1", true).setTags("a.example/1", listOf("a", "b"))
        service.put(service.entries["1"]!!.copy(archived = true, tags = listOf("c")))
        sync()
        val item = library.item("a.example/1")!!
        assertTrue(item.liked)
        assertTrue(item.archived)
        assertEquals(setOf("b", "c"), item.tags.toSet())
        val entry = service.entries["1"]!!
        assertTrue(entry.liked)
        assertTrue(entry.archived)
        assertEquals(setOf("b", "c"), entry.tags.toSet())
    }

    @Test
    fun `when both changed the same field the later change wins`() {
        service.put(remote("1", "https://a.example/1"))
        sync()
        // Liked here at 100; there unliked... and changed at 50 (earlier): Reader's stays.
        library = library.setLiked("a.example/1", true)
        service.put(service.entries["1"]!!.copy(liked = false, title = "New", tags = listOf("x"), changedAt = 50))
        assertNull(sync(editedAt = mapOf("a.example/1" to 100L)))
        assertTrue(library.item("a.example/1")!!.liked)
        assertEquals("New", library.item("a.example/1")!!.title)
        // Filed here at 200, filed elsewhere there at 300 (later): the service's wins.
        library = Saved.file(library, "a.example/1", "Here")
        service.put(service.entries["1"]!!.copy(folder = "There", changedAt = 300))
        assertNull(sync(editedAt = mapOf("a.example/1" to 200L)))
        assertEquals("There", Saved.folderOf(library.item("a.example/1")!!))
        assertEquals("There", service.entries["1"]!!.folder)
        // Without a time from the service, Reader's change stays.
        library = Saved.file(library, "a.example/1", "Mine")
        service.put(service.entries["1"]!!.copy(folder = "Theirs", changedAt = 0))
        assertNull(sync(editedAt = mapOf("a.example/1" to 400L)))
        assertEquals("Mine", Saved.folderOf(library.item("a.example/1")!!))
        assertEquals("Mine", service.entries["1"]!!.folder)
    }

    @Test
    fun `what came in is not sent back, and nothing is sent just because the sides differ`() {
        service.put(remote("1", "https://a.example/1", tags = listOf("a")))
        sync()
        service.put(service.entries["1"]!!.copy(liked = true))
        service.calls.clear()
        sync()
        assertTrue(library.item("a.example/1")!!.liked)
        assertEquals(listOf("changes"), service.calls)
    }

    @Test
    fun `deleted at the service leaves the reading list, unless it was changed here`() {
        service.put(remote("1", "https://a.example/1"))
        service.put(remote("2", "https://a.example/2"))
        sync()
        library = library.setLiked("a.example/2", true)
        service.delete("1")
        service.delete("2")
        sync()
        assertNull(library.item("a.example/1"))
        // Changed here: it stays, and is saved again.
        assertTrue(library.item("a.example/2")!!.liked)
        assertTrue(service.entries.values.any { it.url == "https://a.example/2" && it.liked })
    }

    @Test
    fun `taken off here and changed at the service, the edit stays`() {
        service.put(remote("1", "https://a.example/1"))
        sync()
        library = library.setReadingState("a.example/1", null)
        service.put(service.entries["1"]!!.copy(liked = true))
        sync()
        assertTrue(library.item("a.example/1")!!.liked)
        assertTrue(library.item("a.example/1")!!.onReadingList)
        assertTrue(service.entries.containsKey("1"))
    }

    @Test
    fun `a saved link the service already has joins it, and a feed article becomes the same item`() {
        service.put(remote("1", "https://www.a.example/1/"))
        library = library.addToReadingList("http://a.example/1", null, 10).first
        sync()
        assertEquals(1, library.items.size)
        assertEquals("1", state.rows["a.example/1"]?.remoteId)
        assertEquals(1, service.entries.size)
    }

    @Test
    fun `a failure keeps Reader's data and what got through, and the rest goes next time`() {
        library = library.addToReadingList("https://b.example/1", "1", 10).first.addToReadingList("https://b.example/2", "2", 11).first
        // The import and the sync each ask for the changes, then one article gets through.
        service.failAfter = 3
        assertEquals(ServiceProblem.RateLimited, sync())
        assertEquals(2, library.items.size)
        // The other one was asked for, and whether it got there isn't known.
        assertEquals(1, state.rows.values.count { it.remoteId.isNotEmpty() })
        service.failAfter = Int.MAX_VALUE
        assertNull(sync())
        assertEquals(2, state.rows.size)
        assertEquals(2, service.entries.size)
    }

    @Test
    fun `one article the service always refuses doesn't keep the others from going`() {
        service.put(remote("1", "https://a.example/1"))
        service.put(remote("2", "https://a.example/2"))
        sync()
        service.refuses += mapOf("https://b.example/bad" to ServiceProblem.Invalid, "1" to ServiceProblem.Refused)
        library = library.addToReadingList("https://b.example/bad", "Bad", 2_000).first.addToReadingList("https://b.example/good", "Good", 3_000).first
        library = library.changeItem("a.example/1") { it.copy(tags = listOf("x")) }.setReadingState("a.example/2", null)
        assertEquals(ServiceProblem.Invalid, sync())
        assertEquals(setOf("https://a.example/1", "https://b.example/good"), service.entries.values.map { it.url }.toSet())
        // Tried again each time; once it is taken, nothing is left to send.
        service.refuses.clear()
        assertNull(sync())
        assertEquals(setOf("https://a.example/1", "https://b.example/bad", "https://b.example/good"), service.entries.values.map { it.url }.toSet())
        assertEquals(listOf("x"), service.entries.getValue("1").tags)
    }

    @Test
    fun `a service with errors for every article isn't asked on and on`() {
        sync()
        for (i in 1..6) {
            library = library.addToReadingList("https://b.example/$i", "T", i.toLong()).first
            service.refuses["https://b.example/$i"] = ServiceProblem.Refused
        }
        assertEquals(ServiceProblem.Refused, sync())
        assertEquals(3, service.calls.count { it.startsWith("add") })
    }

    @Test
    fun `any number of refused articles are passed while others get through`() {
        sync()
        for (i in 1..9) {
            library = library.addToReadingList("https://b.example/$i", "T", i.toLong()).first
            if (i % 3 != 0) service.refuses["https://b.example/$i"] = ServiceProblem.Refused
        }
        assertEquals(ServiceProblem.Refused, sync())
        assertEquals(3, service.entries.size)
    }

    @Test
    fun `an article here with tags that isn't in Saved keeps them when the service brings it in`() {
        sync()
        library = library.addToReadingList("https://a.example/1", "T", 1).first
        library = library.changeItem("a.example/1") { it.copy(readingList = null, liked = true, tags = listOf("mine")) }
        service.put(remote("1", "https://a.example/1").copy(tags = listOf("theirs")))
        assertNull(sync())
        val item = library.items.single()
        assertEquals(true, item.liked && item.readingList != null)
        assertEquals(setOf("mine", "theirs"), item.tags.toSet())
        assertEquals(setOf("mine", "theirs"), service.entries.getValue("1").tags.toSet())
    }

    @Test
    fun `a reading list that lost most of its articles at once removes nothing at the service`() {
        repeat(30) { service.put(remote("$it", "https://a.example/$it")) }
        sync()
        assertEquals(30, library.items.size)
        library = Library()
        assertEquals(ServiceProblem.Refused, sync())
        assertEquals(30, service.entries.size)
        // A few at a time is fine.
        library = Library()
        state = ServiceState()
        sync()
        repeat(3) { library = library.setReadingState("a.example/$it", null) }
        assertNull(sync())
        assertEquals(27, service.entries.size)
    }

    @Test
    fun `progress goes to services that keep it`() {
        library = library.addToReadingList("https://b.example/1", "1", 10).first
        sync()
        library = library.copy(items = library.items.map { it.copy(progress = 0.5f) })
        sync()
        assertEquals(0.5f, service.entries.values.single().progress, 0.001f)
    }

    @Test
    fun `a service that lists everything deletes what is missing from the list`() {
        val raindrop = FakeService("raindrop", features = setOf(ServiceFeature.Notes), complete = true)
        raindrop.put(remote("1", "https://r.example/1"))
        raindrop.put(remote("2", "https://r.example/2"))
        var rs = sync(raindrop, ServiceState())
        assertEquals(2, library.items.count { it.readingList != null })
        raindrop.entries.remove("2")
        rs = sync(raindrop, rs)
        assertNull(library.item("r.example/2")?.readingList)
        assertEquals(setOf("1"), rs.rows.values.map { it.remoteId }.toSet())
        assertEquals(1, raindrop.entries.size)
    }

    @Test
    fun `notes go to services that keep them, and theirs come in`() {
        val raindrop = FakeService("raindrop", features = setOf(ServiceFeature.Notes))
        raindrop.put(remote("1", "https://r.example/1").copy(note = "From there"))
        var rs = sync(raindrop, ServiceState())
        assertEquals("From there", library.item("r.example/1")?.note)
        library = library.changeItem("r.example/1") { it.copy(note = "Changed here") }
        rs = sync(raindrop, rs)
        assertEquals("Changed here", raindrop.entries["1"]!!.note)
        // A service without notes never gets one.
        library = library.addToReadingList("https://b.example/1", "1", 10).first.changeItem("b.example/1") { it.copy(note = "Mine") }
        sync()
        assertNull(service.entries.values.single { it.url == "https://b.example/1" }.note)
        assertTrue(rs.rows.isNotEmpty())
        assertEquals("Mine", library.item("b.example/1")?.note)
    }

    @Test
    fun `an import lands each article in its place`() =
        runBlocking {
            service.put(remote("2", "https://a.example/2", liked = true, tags = listOf("x")))
            service.put(remote("3", "https://a.example/3", archived = true))
            val result = ServiceSync.import(service, ServiceState(), everything = true) { change -> change(library).also { library = it } }
            assertEquals(2, result.imported)
            val two = library.item("a.example/2")!!
            assertTrue(two.liked)
            assertEquals(listOf("x"), two.tags)
            assertTrue(library.item("a.example/3")!!.archived)
        }

    @Test
    fun `not importing leaves what the service has there until it changes, and Saved still goes there (#251)`() =
        runBlocking {
            service.put(remote("1", "https://a.example/1"))
            service.put(remote("4", "https://a.example/4"))
            library = library.addToReadingList("https://b.example/1", "Mine", 10).first
            val result = ServiceSync.import(service, ServiceState(), everything = false) { change -> change(library).also { library = it } }
            state = result.state
            assertEquals(0, result.imported)
            assertNull(library.item("a.example/1"))
            // The next sync takes nothing in, removes nothing there, and sends what is in Saved.
            assertNull(sync())
            assertNull(library.item("a.example/1"))
            assertEquals(3, service.entries.size)
            assertTrue(service.entries.values.any { it.url == "https://b.example/1" })
            // Changed there since: now it comes in.
            service.put(service.entries["4"]!!.copy(liked = true))
            assertNull(sync())
            assertTrue(library.item("a.example/4")!!.liked)
            // Something new there comes in too.
            service.put(remote("5", "https://a.example/5"))
            assertNull(sync())
            assertTrue(library.item("a.example/5")!!.onReadingList)
        }

    @Test
    fun `after another device's import, what Reader doesn't have yet stays there`() {
        service.put(remote("1", "https://a.example/1"))
        library = library.addToReadingList("https://a.example/2", "2", 10).first
        service.put(remote("2", "https://a.example/2", liked = true))
        // A first look with no rows here, as on a second device: no import runs here.
        val result = runBlocking { ServiceSync.run(service, ServiceState()) { change -> change(library).also { library = it } } }
        assertNull(result.problem)
        assertNull(library.item("a.example/1"))
        // The link Reader has joins the service's.
        assertTrue(result.state.rows["a.example/2"]!!.linked)
        assertFalse(result.state.rows["a.example/1"]!!.linked)
    }

    @Test
    fun `deleted at one service, an article another keeps in step stays in Saved`() {
        service.put(remote("1", "https://a.example/1"))
        sync()
        service.delete("1")
        runBlocking {
            state = ServiceSync.run(service, state, elsewhere = setOf("a.example/1")) { change -> change(library).also { library = it } }.state
        }
        assertTrue(library.item("a.example/1")!!.onReadingList)
    }

    @Test
    fun `the origin of each folder is kept with the state`() {
        service.put(remote("1", "https://a.example/1"))
        service.origins = mapOf("Research / Media" to "42")
        sync()
        assertEquals(mapOf("Research / Media" to "42"), state.origins)
        assertEquals(mapOf("Research / Media" to "42"), ServiceRows.decodeOrigins(ServiceRows.encodeOrigins(state.origins)))
        // A new connection starts from what was stored.
        val again = FakeService()
        runBlocking { ServiceSync.run(again, state) { change -> change(library).also { library = it } } }
        assertEquals("42", again.origins["Research / Media"])
    }

    @Test
    fun `entries are stored and read back`() {
        val entry = RemoteEntry("7", "https://a/1", "T", addedAt = 5, archived = true, liked = true, tags = listOf("x"), progress = 0.25f, note = "A note", extra = "Folder", changedAt = 9, linked = false)
        assertEquals(entry, ServiceRows.decode(ServiceRows.encode(entry)))
        assertNull(ServiceRows.decode("nope"))
        // Rows from before #145 were all in step.
        assertTrue(ServiceRows.decode("""{"id":"1","url":"https://a/1"}""")!!.linked)
    }

    @Test
    fun `an article another device sent, kept there without tracking parameters, joins the saved one`() {
        library = library.addToReadingList("https://a.example/1?utm_source=rss&id=7", "One", 10).first
        service.put(remote("9", "https://a.example/1?id=7"))
        assertNull(sync())
        assertEquals(1, library.items.count { it.readingList != null })
        assertEquals("9", state.rows["a.example/1?id=7"]?.remoteId)
        assertEquals(1, service.entries.size)
    }

    @Test
    fun `after connecting too, a new article there finds the saved one by its link without tracking parameters`() {
        state = ServiceState(cursor = "0")
        library = library.addToReadingList("https://www.b.example/post/?utm_medium=feed", "Post", 10).first
        service.put(remote("3", "https://b.example/post"))
        assertNull(sync())
        assertEquals(1, library.items.count { it.readingList != null })
        assertTrue(state.rows.values.single { it.remoteId == "3" }.linked)
        assertEquals(1, service.entries.size)
    }

    @Test
    fun `the same article twice there, with and without tracking parameters, becomes one here and there (#253)`() {
        val old = "a.example/1?utm_source=flipboard"
        library =
            Library(
                items =
                    listOf(
                        Item(key = old, url = "https://a.example/1?utm_source=flipboard", title = "Title 1", createdAt = 10, readingList = ReadingListEntry(ReadingState.Archived, 10), tags = listOf("tv")),
                        Item(key = "a.example/1", url = "https://a.example/1", title = "Title 2", createdAt = 20, readingList = ReadingListEntry(ReadingState.Archived, 20)),
                    ),
            )
        service.put(remote("1", "https://a.example/1?utm_source=flipboard", archived = true, tags = listOf("tv")))
        service.put(remote("2", "https://a.example/1", archived = true))
        state = ServiceState(service.clock.toString(), mapOf(old to service.entries.getValue("1").copy(linked = true), "a.example/1" to service.entries.getValue("2").copy(linked = true)))

        // What the repository does when it reads the library and this state.
        library = library.joinDuplicateItems()
        state = ServiceSync.rekey(state)
        assertNull(sync())

        assertEquals(listOf("a.example/1"), library.items.map { it.key })
        assertEquals(listOf("tv"), library.items.single().tags)
        assertEquals(listOf("2"), service.entries.keys.toList())
        assertEquals(listOf("tv"), service.entries.getValue("2").tags)
        assertEquals(setOf("a.example/1"), state.rows.keys)
    }

    @Test
    fun `a row from before under a key with tracking parameters moves to the item's new key`() {
        val moved = ServiceSync.rekey(ServiceState("1", mapOf("a.example/1?utm_source=x" to remote("1", "https://a.example/1?utm_source=x"))))
        assertEquals(setOf("a.example/1"), moved.rows.keys)
        val clean = ServiceState("1", mapOf("a.example/1" to remote("1", "https://a.example/1")))
        assertSame(clean, ServiceSync.rekey(clean))
    }

    @Test
    fun `tracking parameters don't make another article, other parameters do`() {
        val loose = to.wim.content.data.ItemKeys::loose
        assertEquals(loose("https://a.example/x?id=2"), loose("http://www.a.example/x/?utm_source=rss&id=2&fbclid=z"))
        assertEquals(loose("https://a.example/x"), loose("https://a.example/x?utm_campaign=y"))
        assertTrue(loose("https://a.example/x?id=2") != loose("https://a.example/x?id=3"))
    }

    @Test
    fun `an article removed there and saved again stays, with its tags and like`() {
        service.put(remote("1", "https://a.example/1", liked = true, tags = listOf("ai")))
        sync()
        service.delete("1")
        service.put(remote("2", "https://a.example/1"))
        assertNull(sync())
        val item = library.item("a.example/1")!!
        assertTrue(item.liked)
        assertEquals(listOf("ai"), item.tags)
        assertEquals("2", state.rows.getValue("a.example/1").remoteId)
        sync()
        assertTrue(service.entries.getValue("2").liked)
        assertEquals(listOf("ai"), service.entries.getValue("2").tags)
    }

    @Test
    fun `an article not imported that is saved here later joins what the service has`() =
        runBlocking {
            service.put(remote("1", "https://a.example/1", liked = true, tags = listOf("ai")).copy(progress = 0.7f))
            state = ServiceSync.import(service, state, everything = false) { change -> change(library).also { library = it } }.state
            library = library.addToReadingList("https://a.example/1", null, 10).first
            state = ServiceSync.run(service, state) { change -> change(library).also { library = it } }.state
            val there = service.entries.getValue("1")
            assertTrue(there.liked)
            assertEquals(listOf("ai"), there.tags)
            assertEquals(0.7f, there.progress, 0.001f)
            assertTrue(library.item("a.example/1")!!.liked)
            assertEquals(listOf("ai"), library.item("a.example/1")!!.tags)
            assertTrue(state.rows.getValue("a.example/1").linked)
        }

    @Test
    fun `a fuller text that makes a new bookmark there forgets what the old one had`() =
        runBlocking {
            val texts = FakeService(features = setOf(ServiceFeature.Progress, ServiceFeature.Content))
            texts.put(remote("1", "https://a.example/1", liked = true))
            val known = sync(texts, ServiceState()).copy(highlights = mapOf("a.example/1" to mapOf("h" to HighlightLink("r1"))))
            assertEquals(known.highlights, ServiceSync.resendText(texts, known, "a.example/1", "<p>Full</p>")!!.highlights)
            val moved =
                object : ReadingListService by texts {
                    override suspend fun replaceContent(
                        have: RemoteEntry,
                        content: String,
                    ) = have.copy(remoteId = "9")
                }
            val next = ServiceSync.resendText(moved, known, "a.example/1", "<p>Full</p>")!!
            assertEquals("9", next.rows.getValue("a.example/1").remoteId)
            assertTrue(next.highlights.isEmpty())
            assertFalse(next.rows.getValue("a.example/1").liked)
        }

    @Test
    fun `sending a fuller text hides no change made there meanwhile`() =
        runBlocking {
            val texts = FakeService(features = setOf(ServiceFeature.Progress, ServiceFeature.Content))
            texts.put(remote("1", "https://a.example/1"))
            var known = sync(texts, ServiceState())
            texts.put(remote("1", "https://a.example/1", liked = true))
            known = ServiceSync.resendText(texts, known, "a.example/1", "<p>Full</p>")!!
            sync(texts, known)
            assertTrue(library.item("a.example/1")!!.liked)
        }

    @Test
    fun `the highlight links of an article that is another bookmark now are forgotten`() {
        service.put(remote("1", "https://a.example/1"))
        service.put(remote("5", "https://a.example/5"))
        sync()
        val link = mapOf("h" to HighlightLink("r1"))
        state = state.copy(highlights = mapOf("a.example/1" to link, "a.example/5" to link))
        service.delete("1")
        service.put(remote("2", "https://a.example/1"))
        sync()
        assertEquals(setOf("a.example/5"), state.highlights.keys)
    }

    @Test
    fun `an archived article removed there and saved again to read is to read`() {
        service.put(remote("1", "https://a.example/1", archived = true, tags = listOf("ai")).copy(progress = 1f))
        sync()
        service.delete("1")
        service.put(remote("2", "https://a.example/1"))
        sync()
        val item = library.item("a.example/1")!!
        assertEquals(ReadingState.ToRead, item.readingList!!.state)
        assertEquals(0f, item.progress, 0.001f)
        assertEquals(listOf("ai"), item.tags)
        assertFalse(service.entries.getValue("2").archived)
    }

    @Test
    fun `a tag taken off here stays off when the service has the article twice`() {
        service.put(remote("1", "https://a.example/1", tags = listOf("x")))
        sync()
        library = library.setTags("a.example/1", emptyList())
        service.put(remote("2", "https://a.example/1", tags = listOf("x")))
        sync()
        assertEquals(emptyList<String>(), library.item("a.example/1")!!.tags)
    }

    @Test
    fun `a sync that is cut off keeps what it did there`() =
        runBlocking {
            val service = FakeService()
            var lib = Library().addToReadingList("https://a.example/1", "One", 1).first.addToReadingList("https://a.example/2", "Two", 1).first
            var kept = ServiceState("0")
            // The first article went; then the app closed, before that was written down.
            val closing =
                object : ReadingListService by service {
                    override suspend fun add(
                        url: String,
                        title: String,
                        tags: List<String>,
                        archived: Boolean,
                        folder: String?,
                        note: String,
                        content: String?,
                    ): RemoteEntry {
                        if (service.entries.isNotEmpty()) error("closed")
                        return service.add(url, title, tags, archived, folder, note, content)
                    }
                }
            assertTrue(runCatching { ServiceSync.run(closing, kept, keep = { kept = it }) { change -> change(lib).also { lib = it } } }.isFailure)
            assertEquals(1, service.entries.size)
            val next = ServiceSync.run(service, kept) { change -> change(lib).also { lib = it } }
            assertNull(next.problem)
            assertEquals(2, service.entries.size)
            assertEquals(2, service.calls.count { it.startsWith("add") })
        }

    @Test
    fun `the same article there a second time under another address changes nothing here`() =
        runBlocking {
            val service = FakeService()
            var lib = Library().addToReadingList("https://a.example/1", "One", 1).first.setTags("a.example/1", listOf("Work")).setLiked("a.example/1", true)
            val state = ServiceSync.run(service, ServiceState("0")) { change -> change(lib).also { lib = it } }.state
            service.put(RemoteEntry("7", "https://a.example/1?utm_source=x", "One", addedAt = 9, archived = false, liked = false, tags = emptyList()))
            ServiceSync.run(service, state) { change -> change(lib).also { lib = it } }
            assertEquals(listOf("Work"), lib.item("a.example/1")?.tags)
            assertEquals(true, lib.item("a.example/1")?.liked)
        }

    @Test
    fun `what is stored during a sync is all it did there`() =
        runBlocking {
            val service = FakeService()
            var lib = Library()
            var cursor: String? = "0"
            val stored = HashMap<String, RemoteEntry>()

            // As ServiceManager and LibraryRepository.saveServiceState: only the differences are written.
            suspend fun sync() {
                var kept = ServiceState(cursor, HashMap(stored))

                fun store(next: ServiceState) {
                    val (changed, gone) = ServiceRows.difference(kept.rows, next.rows)
                    stored += changed
                    stored -= gone.toSet()
                    cursor = next.cursor
                    kept = next
                }
                val result = ServiceSync.run(service, kept, keep = { store(it) }) { change -> change(lib).also { lib = it } }
                assertNull(result.problem)
                store(result.state)
                assertEquals(result.state.rows, stored)
            }
            lib = lib.addToReadingList("https://a.example/1", "One", 1).first.addToReadingList("https://a.example/2", "Two", 1).first
            sync()
            assertEquals(2, stored.size)
            lib = lib.setTags("a.example/1", listOf("Work")).setLiked("a.example/1", true)
            sync()
            lib = lib.setTags("a.example/1", emptyList()).setLiked("a.example/1", false)
            lib = Saved.remove(lib, "a.example/2")
            sync()
            sync()
            assertEquals(listOf("https://a.example/1"), lib.items.filter { it.readingList != null }.map { it.url })
            assertEquals(emptyList<String>(), lib.item("a.example/1")?.tags)
            assertEquals(false, lib.item("a.example/1")?.liked)
            assertEquals(listOf("https://a.example/1"), service.entries.values.map { it.url })
        }

    @Test
    fun `removing one of two copies there keeps the article`() =
        runBlocking {
            val service = FakeService()
            var lib = Library().addToReadingList("https://a.example/1", "One", 1).first.setTags("a.example/1", listOf("Work")).setLiked("a.example/1", true)
            var state = ServiceState("0")

            suspend fun sync() {
                state = ServiceSync.run(service, state) { change -> change(lib).also { lib = it } }.state
            }
            sync()
            service.put(RemoteEntry("7", "https://a.example/1?utm_source=x", "One", addedAt = 9, archived = false, liked = false, tags = emptyList()))
            sync()
            service.delete("100")
            sync()
            assertEquals(1, lib.items.count { it.readingList != null })
            assertEquals(listOf("Work"), lib.item("a.example/1")?.tags)
            // The one that is left is in step now.
            assertEquals(listOf("Work"), service.entries["7"]?.tags)
            assertEquals(listOf("a.example/1"), state.rows.keys.toList())
            service.delete("7")
            sync()
            assertEquals(0, lib.items.count { it.readingList != null })
        }

    @Test
    fun `an article removed here doesn't come back from its second copy there, until that changes`() =
        runBlocking {
            val service = FakeService()
            var lib = Library().addToReadingList("https://a.example/1", "One", 1).first
            var state = ServiceState("0")

            suspend fun sync() {
                state = ServiceSync.run(service, state) { change -> change(lib).also { lib = it } }.state
            }
            sync()
            val copy = RemoteEntry("7", "https://a.example/1?utm_source=x", "One", addedAt = 9, archived = false, liked = false, tags = emptyList())
            service.put(copy)
            sync()
            lib = Saved.remove(lib, "a.example/1")
            sync()
            service.put(copy)
            sync()
            assertEquals(0, lib.items.count { it.readingList != null })
            service.put(copy.copy(liked = true))
            sync()
            assertEquals(listOf("a.example/1"), lib.items.filter { it.readingList != null }.map { it.key })
            assertEquals(true, lib.item("a.example/1")?.liked)
        }

    @Test
    fun `a second copy listed twice in one answer, while its turn comes, stops nothing`() =
        runBlocking {
            val service = FakeService()
            var lib = Library().addToReadingList("https://a.example/1", "One", 1).first
            var state = ServiceState("0")

            suspend fun sync() {
                state = ServiceSync.run(service, state) { change -> change(lib).also { lib = it } }.state
            }
            sync()
            val copy = RemoteEntry("7", "https://a.example/1?utm_source=x", "One", addedAt = 9, archived = false, liked = false, tags = emptyList())
            service.put(copy)
            sync()
            lib = Saved.remove(lib, "a.example/1")
            sync()
            // A list read in pages while it changes can name an article on two pages.
            val changed = copy.copy(liked = true)
            val rows = HashMap(state.rows)
            lib = ServiceSync.takeIn(lib, rows, RemoteChanges(listOf(changed, changed), emptyList(), "1"), progress = false)
            assertEquals(listOf("a.example/1"), lib.items.filter { it.readingList != null }.map { it.key })
        }

    @Test
    fun `an article saved before links were written as browsers write them is found by the service's link`() {
        val lib = Library().addToReadingList("https://x.example/café", "T", 5).first
        val key = ServiceSync.keyFor(lib, emptyMap(), ServiceSync.looseIndex(lib, emptyMap()), "https://x.example/caf%C3%A9")
        assertEquals(lib.items.single().key, key)
    }

    @Test
    fun `thousands of articles are taken in within seconds`() {
        val feed = "https://a.example/feed"
        val articles = List(5_000) { Article(feed, "$it", "Story", "https://a.example/$it", null, "", 1, 1) }
        val entries = List(5_000) { RemoteEntry("$it", "https://site${it % 50}.example/story-$it?utm_source=x", "Story $it", addedAt = 9, archived = false, liked = false, tags = emptyList()) }
        val start = System.nanoTime()
        val taken = ServiceSync.takeIn(Library(articles = articles), HashMap(), RemoteChanges(entries, emptyList(), "1"), progress = true)
        assertEquals(5_000, taken.items.size)
        // Took over a minute here when every article taken in looked through all links again.
        assertTrue((System.nanoTime() - start) / 1_000_000 < 15_000)
    }
}
