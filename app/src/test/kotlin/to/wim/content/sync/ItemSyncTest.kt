package to.wim.content.sync

import to.wim.content.data.Article
import to.wim.content.data.Feed
import to.wim.content.data.Folder
import to.wim.content.data.Highlight
import to.wim.content.data.Item
import to.wim.content.data.Library
import to.wim.content.data.ReadingState
import to.wim.content.data.addToReadingList
import to.wim.content.data.changeItem
import to.wim.content.data.followTopics
import to.wim.content.data.item
import to.wim.content.data.joinDuplicateItems
import to.wim.content.data.renameTopic
import to.wim.content.data.Saved
import to.wim.content.data.setLiked
import to.wim.content.data.setReadingState
import to.wim.content.data.setTags
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ItemSyncTest {
    private val now = 1_800_000_000_000L
    private val day = 24 * 60 * 60 * 1000L
    private val feed = "https://news.example/feed"

    /** The account's items in memory, like the Worker: one version per save, conflicts for old bases, pages. */
    private class FakeItems(
        val pageSize: Int = 1000,
    ) : ItemsTarget {
        var version = 0L
        val rows = LinkedHashMap<String, ItemRow>()
        val sent = mutableListOf<String>()

        override suspend fun readItems(since: Long): ItemsPage {
            val changed = rows.values.filter { it.version > since }.sortedBy { it.version }
            if (changed.size <= pageSize) return ItemsPage(version, changed, false)
            val cut = changed[pageSize - 1].version
            val page = changed.filter { it.version <= cut }
            return ItemsPage(cut, page, true)
        }

        /** Keys this account refuses for their size, as the Worker does. */
        val refuse = mutableSetOf<String>()

        /** Saves arrive, but the connection is lost before the answer. */
        var lost = false

        override suspend fun writeItems(rows: List<ItemChange>, together: Boolean, quiet: Boolean): ItemsWritten {
            sent += Json.write(rows.map { mapOf("key" to it.key, "baseVersion" to it.baseVersion, "data" to it.data) })
            val next = version + 1
            val saved = LinkedHashMap<String, Long>()
            val conflicts = mutableListOf<ItemRow>()
            val refused = mutableSetOf<String>()
            for (change in rows) {
                val current = this.rows[change.key]
                if (change.key in refuse) {
                    refused += change.key
                } else if ((current?.version ?: 0L) != change.baseVersion) {
                    conflicts += current!!
                } else {
                    this.rows[change.key] = ItemRow(change.key, next, change.data)
                    saved[change.key] = next
                }
            }
            if (saved.isNotEmpty()) version = next
            if (lost) throw SyncException(SyncProblem.Offline)
            return ItemsWritten(version, saved, conflicts, refused)
        }
    }

    /** One device: its library and what it last synced. */
    private inner class Device(
        var library: Library,
    ) {
        var state = ItemSyncState()
        var topicChanges = emptyList<Pair<Map<String, String>, Map<String, String>>>()

        fun sync(account: FakeItems) =
            runBlocking {
                state = ItemSync.run(account, state, now, became = SyncRows.becameOf(topicChanges)) { change -> change(library).also { library = it } }
            }
    }

    private fun article(
        id: String,
        read: Boolean = false,
        date: Long = now - day,
    ) = Article(feed, id, "Title $id", "https://news.example/$id", null, "<p>SECRET ARTICLE TEXT $id</p>", date, date, read)

    private fun libraryWith(vararg articles: Article) = Library(feeds = listOf(Feed(feed, "News")), articles = articles.toList())

    @Test
    fun `a row that is too large stays on this device and the rest syncs`() {
        val account = FakeItems()
        val long = "https://news.example/" + "x".repeat(3000)
        val phone = Device(libraryWith(article("2")))
        phone.library = phone.library.addToReadingList("https://news.example/2", null, now).first
        phone.library = phone.library.addToReadingList(long, null, now).first
        phone.sync(account)
        assertTrue(account.rows.keys.any { "news.example/2" in it })
        assertFalse(account.rows.keys.any { "xxxx" in it })
        assertFalse(account.sent.any { "xxxx" in it })
        assertEquals(2, phone.library.items.size)
        // And again: nothing left to send, and no error.
        val calls = account.sent.size
        phone.sync(account)
        assertEquals(calls, account.sent.size)
    }

    @Test
    fun `a row the account refuses is not sent again and the sync still ends`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("2")))
        phone.library = phone.library.addToReadingList("https://news.example/2", null, now).first
        phone.library = phone.library.addToReadingList("https://news.example/3", null, now).first
        account.refuse += "item:news.example/3"
        phone.sync(account)
        assertEquals(1, account.sent.count { "item:news.example/3" in it })
        assertTrue("item:news.example/2" in account.rows.keys)
        assertFalse("item:news.example/3" in account.rows.keys)
    }

    @Test
    fun `a row is measured the way the account does`() {
        assertFalse(ItemSync.tooLarge(ItemChange("k".repeat(ItemSync.MAX_KEY_LENGTH), 0, null)))
        assertTrue(ItemSync.tooLarge(ItemChange("k".repeat(ItemSync.MAX_KEY_LENGTH + 1), 0, null)))
        assertTrue(ItemSync.tooLarge(ItemChange("a", 0, mapOf("note" to "x".repeat(ItemSync.MAX_ROW_BYTES)))))
        assertFalse(ItemSync.tooLarge(ItemChange("a", 0, mapOf("note" to "x"))))
    }

    @Test
    fun `items and read marks reach another device`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("1", read = true), article("2")))
        phone.library = phone.library.addToReadingList("https://news.example/2", null, now).first
        phone.sync(account)

        val laptop = Device(libraryWith(article("1"), article("2")))
        laptop.sync(account)
        assertTrue(laptop.library.article("$feed 1")!!.read)
        assertFalse(laptop.library.article("$feed 2")!!.read)
        val item = laptop.library.item("news.example/2")!!
        assertEquals(ReadingState.ToRead, item.readingList?.state)
        assertEquals("Title 2", item.title)
        assertEquals("2", item.articleId)
    }

    @Test
    fun `no article text is sent to the account`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("1", read = true), article("2")))
        phone.library = Saved.file(phone.library.addToReadingList("https://news.example/2", null, now).first, "news.example/2", "Research")
        assertTrue(phone.library.item("news.example/2")!!.description.contains("SECRET"))
        phone.sync(account)
        assertTrue(account.sent.isNotEmpty())
        for (payload in account.sent) {
            assertFalse(payload, payload.contains("SECRET"))
            assertFalse(payload, payload.contains("<p>"))
        }
    }

    @Test
    fun `changes to different parts of an item on two devices both stay`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("2")).addToReadingList("https://news.example/2", null, now).first)
        phone.sync(account)
        val laptop = Device(libraryWith(article("2")))
        laptop.sync(account)

        val key = "news.example/2"
        phone.library = phone.library.setLiked(key, true).setTags(key, listOf("work", "old"))
        laptop.library = Saved.file(laptop.library.setTags(key, listOf("news")), key, "Tools")
        phone.sync(account)
        // The laptop's save is refused (the phone saved first), merged and saved again.
        laptop.sync(account)
        phone.sync(account)

        for (device in listOf(phone, laptop)) {
            val item = device.library.item(key)!!
            assertTrue(item.liked)
            assertEquals(setOf("work", "old", "news"), item.tags.toSet())
            assertEquals("Tools", item.folder)
        }
        assertEquals(phone.library.items.map(SyncRows::itemData), laptop.library.items.map(SyncRows::itemData))
    }

    @Test
    fun `a removed tag on one side and an added one on the other both count`() {
        assertEquals(listOf("b", "c"), SyncRows.mergeTags(listOf("a", "b"), listOf("b"), listOf("a", "B", "c")))
        val h1 = Highlight("1", "q", createdAt = 1)
        val h2 = Highlight("2", "r", createdAt = 2)
        val h3 = Highlight("3", "s", createdAt = 3)
        // Local removed 1 and noted on 2; remote added 3.
        assertEquals(
            listOf(h2.copy(note = "n"), h3),
            SyncRows.mergeHighlights(listOf(h1, h2), listOf(h2.copy(note = "n")), listOf(h1, h2, h3)),
        )
        // Both changed 2: this device wins; remote edited 1 that local removed: the edit stays.
        assertEquals(
            listOf(h1.copy(note = "kept"), h2.copy(note = "local")),
            SyncRows.mergeHighlights(listOf(h1, h2), listOf(h2.copy(note = "local")), listOf(h1.copy(note = "kept"), h2.copy(note = "remote"))),
        )
    }

    @Test
    fun `when both changed the same thing the last device to sync wins, but an edit beats a removal`() {
        val account = FakeItems()
        val key = "news.example/2"
        val phone = Device(libraryWith(article("2")).addToReadingList("https://news.example/2", null, now).first)
        phone.sync(account)
        val laptop = Device(libraryWith(article("2")))
        laptop.sync(account)

        phone.library = phone.library.setReadingState(key, ReadingState.Archived)
        laptop.library = laptop.library.setReadingState(key, null)
        phone.sync(account)
        laptop.sync(account)
        phone.sync(account)
        // The phone archived it (an edit); the laptop took it off the list (a removal): the edit stays.
        assertEquals(ReadingState.Archived, laptop.library.item(key)?.readingList?.state)
        assertEquals(ReadingState.Archived, phone.library.item(key)?.readingList?.state)

        phone.library = phone.library.changeItem(key) { it.copy(note = "phone") }
        laptop.library = laptop.library.changeItem(key) { it.copy(note = "laptop") }
        phone.sync(account)
        laptop.sync(account)
        phone.sync(account)
        assertEquals("laptop", phone.library.item(key)?.note)
    }

    @Test
    fun `removing an item reaches the other device`() {
        val account = FakeItems()
        val key = "news.example/2"
        val phone = Device(libraryWith(article("2")).addToReadingList("https://news.example/2", null, now).first)
        phone.sync(account)
        val laptop = Device(libraryWith(article("2")))
        laptop.sync(account)
        phone.library = phone.library.setReadingState(key, null)
        assertNull(phone.library.item(key))
        phone.sync(account)
        laptop.sync(account)
        assertNull(laptop.library.item(key))
        assertEquals(null, account.rows["item:$key"]?.data)
    }

    @Test
    fun `an item made again after another device deleted it is saved`() {
        val account = FakeItems()
        val key = "news.example/2"
        val phone = Device(libraryWith(article("2")).addToReadingList("https://news.example/2", null, now).first)
        phone.sync(account)
        phone.library = phone.library.setReadingState(key, null)
        phone.sync(account)
        // A device that never saw it saves the same link.
        val laptop = Device(libraryWith(article("2")).addToReadingList("https://news.example/2", null, now).first)
        laptop.sync(account)
        assertEquals(ReadingState.ToRead, laptop.library.item(key)?.readingList?.state)
        assertEquals("toread", (account.rows["item:$key"]?.data?.get("readingList") as Map<*, *>)["state"])
        phone.sync(account)
        assertEquals(ReadingState.ToRead, phone.library.item(key)?.readingList?.state)
    }

    @Test
    fun `unread again on one device follows to the other`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("1", read = true)))
        phone.sync(account)
        val laptop = Device(libraryWith(article("1")))
        laptop.sync(account)
        assertTrue(laptop.library.article("$feed 1")!!.read)
        laptop.library = laptop.library.setRead("$feed 1", false)
        laptop.sync(account)
        phone.sync(account)
        assertFalse(phone.library.article("$feed 1")!!.read)
    }

    @Test
    fun `articles a device doesn't have yet arrive read, and their marks stay`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("1", read = true), article("2", read = true)))
        phone.sync(account)
        val laptop = Device(libraryWith(article("1")))
        laptop.sync(account)
        assertEquals(setOf("$feed 2"), laptop.library.readElsewhere.keys)
        // Nothing to save: the laptop's rows match the account's.
        val before = account.sent.size
        laptop.sync(account)
        assertEquals(before, account.sent.size)
        // Article 2 arrives with the next refresh, already read.
        val arrived =
            laptop.library.merge(
                feed,
                to.wim.content.feed.ParsedFeed(
                    "News",
                    null,
                    listOf(to.wim.content.feed.ParsedItem("2", "Title 2", "https://news.example/2", null, "", now - day)),
                ),
                now,
            )
        assertTrue(arrived.article("$feed 2")!!.read)
        assertTrue(arrived.readElsewhere.isEmpty())
    }

    @Test
    fun `the read mark of a months-old article from a feed that posts rarely arrives (#245)`() {
        val account = FakeItems()
        val tenMonths = now - 300 * day
        val phone = Device(libraryWith(article("1", read = true, date = tenMonths)))
        val laptop = Device(libraryWith(article("1", date = tenMonths)))
        phone.sync(account)
        laptop.sync(account)
        assertTrue(laptop.library.article("$feed 1")!!.read)
    }

    @Test
    fun `an item from an older app under a key with tracking parameters moves once, everywhere (#253)`() {
        val account = FakeItems()
        val old = "a.example/1?utm_source=flipboard"
        val item = Item(key = old, url = "https://a.example/1?utm_source=flipboard", title = "One", createdAt = 1, liked = true)
        // A phone with the older app, which keeps the old key.
        val phone = Device(Library(items = listOf(item)))
        phone.sync(account)
        // This version tidies every change as the repository does (joinDuplicateItems).
        var laptop = Library()
        var laptopState = ItemSyncState()
        fun laptopSync() =
            runBlocking { laptopState = ItemSync.run(account, laptopState, now) { change -> change(laptop).joinDuplicateItems().also { laptop = it } } }
        laptopSync()
        laptopSync()
        assertEquals(listOf("a.example/1"), laptop.items.map { it.key })
        assertNull(account.rows["item:$old"]?.data)
        assertNotNull(account.rows["item:a.example/1"]?.data)
        phone.sync(account)
        assertEquals(listOf("a.example/1"), phone.library.items.map { it.key })
        // Settled: syncing again sends nothing.
        val sends = account.sent.size
        laptopSync()
        phone.sync(account)
        assertEquals(sends, account.sent.size)
    }

    private fun Device.syncAt(
        account: FakeItems,
        time: Long,
    ) = runBlocking { state = ItemSync.run(account, state, time) { change -> change(library).also { library = it } } }

    @Test
    fun `old read marks are forgotten on the device and stay in the account, so nothing turns unread`() {
        val account = FakeItems()
        val old = now - SyncRows.KEEP_READ_MS + day
        val phone = Device(libraryWith(article("1", read = true, date = old)))
        val laptop = Device(libraryWith(article("1", date = old)))
        phone.sync(account)
        laptop.sync(account)
        assertTrue(laptop.library.article("$feed 1")!!.read)

        val sends = account.sent.size
        phone.syncAt(account, now + 2 * day)
        assertEquals(sends, account.sent.size)
        assertNotNull(account.rows["read:$feed 1"]?.data)
        assertNull(phone.state.rows["read:$feed 1"])
        assertTrue(phone.library.article("$feed 1")!!.read)
        laptop.syncAt(account, now + 2 * day)
        assertTrue(laptop.library.article("$feed 1")!!.read)
    }

    @Test
    fun `a device whose clock is a year ahead makes nothing unread on the others`() {
        val account = FakeItems()
        val date = now - 400 * day
        val tablet = Device(libraryWith(article("1", read = true, date = date)))
        val phone = Device(libraryWith(article("1", read = true, date = date)))
        tablet.sync(account)
        phone.sync(account)
        tablet.syncAt(account, now + 365 * day)
        phone.syncAt(account, now + day)
        assertTrue(phone.library.article("$feed 1")!!.read)
        // Its clock put right, the tablet finds the mark in the account again.
        tablet.syncAt(account, now + 2 * day)
        phone.syncAt(account, now + 2 * day)
        assertTrue(tablet.library.article("$feed 1")!!.read)
        assertTrue(phone.library.article("$feed 1")!!.read)
    }

    @Test
    fun `an undated article stays read on the device that downloaded it later`() {
        val account = FakeItems()
        val first = Device(libraryWith(article("1", read = true, date = now)))
        first.sync(account)
        val later = Device(libraryWith(article("1", date = now + 100 * day)))
        later.syncAt(account, now + 100 * day)
        assertTrue(later.library.article("$feed 1")!!.read)
        first.syncAt(account, now + SyncRows.KEEP_READ_MS + day)
        later.syncAt(account, now + SyncRows.KEEP_READ_MS + day)
        assertTrue(later.library.article("$feed 1")!!.read)
    }

    @Test
    fun `a read mark whose article left this device stays in the account`() {
        val account = FakeItems()
        val later = now + 100 * day
        val phone = Device(libraryWith(article("1", date = now).copy(publishedAt = null)))
        val pc = Device(libraryWith(article("1", read = true, date = later).copy(publishedAt = null)))
        pc.syncAt(account, later)
        phone.syncAt(account, later)
        phone.library = phone.library.copy(articles = emptyList())
        phone.syncAt(account, later)
        phone.syncAt(account, now + SyncRows.KEEP_READ_MS + day)
        pc.syncAt(account, now + SyncRows.KEEP_READ_MS + day)
        assertTrue(pc.library.article("$feed 1")!!.read)
    }

    @Test
    fun `unread again on an old article still follows to the other device`() {
        val account = FakeItems()
        val date = now - 400 * day
        val tablet = Device(libraryWith(article("1", read = true, date = date)))
        val phone = Device(libraryWith(article("1", read = true, date = date)))
        tablet.sync(account)
        phone.sync(account)
        tablet.library = tablet.library.setRead("$feed 1", false)
        tablet.sync(account)
        phone.sync(account)
        assertFalse(phone.library.article("$feed 1")!!.read)
    }

    @Test
    fun `syncing again changes nothing, and big libraries go in pages`() {
        val account = FakeItems(pageSize = 3)
        val articles = (1..7).map { article("$it", read = true) }.toTypedArray()
        val phone = Device(libraryWith(*articles))
        phone.sync(account)
        assertEquals(7, account.rows.size)
        val sends = account.sent.size
        phone.sync(account)
        assertEquals(sends, account.sent.size)

        val laptop = Device(libraryWith(*articles.map { it.copy(read = false) }.toTypedArray()))
        laptop.sync(account)
        assertTrue(laptop.library.articles.all { it.read })
    }

    @Test
    fun `rows of a kind this version doesn't know are left alone`() {
        val account = FakeItems()
        account.rows["future:x"] = ItemRow("future:x", 1, mapOf("a" to 1L))
        account.rows["item:bad"] = ItemRow("item:bad", 1, mapOf("url" to "javascript:alert(1)"))
        account.version = 1
        val phone = Device(libraryWith())
        phone.sync(account)
        assertTrue(phone.library.items.isEmpty())
        assertTrue(account.sent.isEmpty())
    }

    @Test
    fun `the account's answers are read`() {
        val page = AccountClient.itemsPageFrom("""{"version":4,"rows":[{"key":"item:a","version":3,"data":{"url":"https://a"}},{"key":"read:f 1","version":4,"data":null},{"bad":1}],"more":true}""")
        assertEquals(4L, page.version)
        assertTrue(page.more)
        assertEquals(listOf(ItemRow("item:a", 3, mapOf("url" to "https://a")), ItemRow("read:f 1", 4, null)), page.rows)
        val written = AccountClient.itemsWrittenFrom("""{"version":5,"saved":[{"key":"item:a","version":5}],"conflicts":[{"key":"item:b","version":2,"data":null}],"refused":["item:c",1]}""")
        assertEquals(ItemsWritten(5, mapOf("item:a" to 5L), listOf(ItemRow("item:b", 2, null)), setOf("item:c")), written)
        // An answer from before rows could be refused.
        assertEquals(emptySet<String>(), AccountClient.itemsWrittenFrom("""{"version":5,"saved":[],"conflicts":[]}""").refused)
    }

    @Test
    fun `devices that date a read article differently don't rewrite each other's mark`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("1", read = true, date = now - day)))
        val web = Device(libraryWith(article("1", read = true, date = now - 2 * day)))
        phone.sync(account)
        web.sync(account)
        val calls = account.sent.size
        repeat(3) {
            phone.sync(account)
            web.sync(account)
        }
        assertEquals(calls, account.sent.size)
        assertTrue(phone.library.article("$feed 1")!!.read && web.library.article("$feed 1")!!.read)
    }

    @Test
    fun `a big library goes in saves the account takes (4 MB)`() {
        val account = FakeItems()
        val note = "x".repeat(60_000)
        var library = libraryWith()
        for (i in 0 until 120) library = library.addToReadingList("https://news.example/$i", null, now).first.changeItem("news.example/$i") { it.copy(note = note) }
        Device(library).sync(account)
        assertEquals(120, account.rows.size)
        assertTrue(account.sent.maxOf { it.length } < 4 * 1024 * 1024)
    }

    @Test
    fun `a sync that stops halfway hands over what it reached, so the next doesn't undo another device`() {
        val account = FakeItems()
        val phone = Device(libraryWith(article("2")).addToReadingList("https://news.example/2", null, now).first)
        phone.sync(account)
        val web = Device(libraryWith().addToReadingList("https://news.example/3", null, now).first)
        val cut =
            object : ItemsTarget by account {
                override suspend fun writeItems(rows: List<ItemChange>, together: Boolean, quiet: Boolean): ItemsWritten = throw SyncException(SyncProblem.Offline)
            }
        runCatching {
            runBlocking { ItemSync.run(cut, web.state, now, keep = { web.state = it }) { change -> change(web.library).also { web.library = it } } }
        }
        assertNotNull(web.state.rows["item:news.example/2"])
        // Removed on the phone meanwhile: it stays removed.
        phone.library = phone.library.copy(items = emptyList())
        phone.sync(account)
        web.sync(account)
        assertEquals(listOf("news.example/3"), web.library.items.map { it.key })
    }

    @Test
    fun `what couldn't be stored here isn't in the base, so it isn't removed for everyone next time`() {
        val account = FakeItems()
        Device(libraryWith().addToReadingList("https://news.example/3", null, now).first).sync(account)
        val phone = Device(libraryWith())
        runCatching {
            runBlocking {
                ItemSync.run(account, phone.state, now, keep = { phone.state = it }) { change ->
                    change(phone.library)
                    throw IllegalStateException("storage full")
                }
            }
        }
        assertTrue(phone.state.rows.isEmpty())
        phone.sync(account)
        assertEquals(listOf("news.example/3"), phone.library.items.map { it.key })
        assertNotNull(account.rows["item:news.example/3"]?.data)
    }

    @Test
    fun `the base is kept before saving, as an app that is closed says nothing`() {
        val account = FakeItems()
        Device(libraryWith().addToReadingList("https://news.example/3", null, now).first).sync(account)
        val phone = Device(libraryWith().addToReadingList("https://news.example/4", null, now).first)
        var keptBefore: ItemSyncState? = null
        var kept: ItemSyncState? = null
        val watching =
            object : ItemsTarget by account {
                override suspend fun writeItems(rows: List<ItemChange>, together: Boolean, quiet: Boolean): ItemsWritten {
                    keptBefore = kept
                    return account.writeItems(rows, together, quiet)
                }
            }
        runBlocking { ItemSync.run(watching, phone.state, now, keep = { kept = it }) { change -> change(phone.library).also { phone.library = it } } }
        assertNotNull(keptBefore?.rows?.get("item:news.example/3"))
        assertNull(keptBefore?.rows?.get("item:news.example/4"))
    }

    private val shared = "news.example/2"

    private fun savedHere() = libraryWith().addToReadingList("https://news.example/2", null, now).first

    private fun Library.worked() = setLiked(shared, true).setTags(shared, listOf("Work")).changeItem(shared) { it.copy(note = "Mine", progress = 0.6f) }

    private fun assertWorked(device: Device) {
        val item = device.library.item(shared)!!
        assertEquals("Mine", item.note)
        assertTrue(item.liked)
        assertEquals(listOf("Work"), item.tags)
        assertEquals(0.6f, item.progress, 0.001f)
    }

    @Test
    fun `an article saved on two devices, the second one empties nothing`() {
        val account = FakeItems()
        val phone = Device(savedHere().worked())
        val tablet = Device(savedHere())
        phone.sync(account)
        tablet.sync(account)
        phone.sync(account)
        assertWorked(phone)
        assertWorked(tablet)
    }

    @Test
    fun `signing out and in again puts nothing back to how it was here`() {
        val account = FakeItems()
        val phone = Device(savedHere())
        val tablet = Device(libraryWith())
        phone.sync(account)
        tablet.sync(account)
        // Signed out: the library stays here, what was synced is forgotten. Meanwhile work on the tablet.
        phone.state = ItemSyncState()
        tablet.library = tablet.library.worked().setReadingState(shared, ReadingState.Archived)
        tablet.sync(account)
        phone.sync(account)
        tablet.sync(account)
        for (device in listOf(phone, tablet)) {
            assertWorked(device)
            assertEquals(ReadingState.Archived, device.library.item(shared)!!.readingList!!.state)
        }
    }

    @Test
    fun `two different notes without a common past both stay, once`() {
        val account = FakeItems()
        val phone = Device(savedHere().changeItem(shared) { it.copy(note = "One") })
        val tablet = Device(savedHere().changeItem(shared) { it.copy(note = "Two") })
        phone.sync(account)
        tablet.sync(account)
        phone.sync(account)
        assertEquals("One\n\nTwo", phone.library.item(shared)!!.note)
        tablet.state = ItemSyncState()
        tablet.sync(account)
        assertEquals("One\n\nTwo", tablet.library.item(shared)!!.note)
    }

    @Test
    fun `an article whose row can't be read is left alone and the rest syncs`() =
        runBlocking {
            val account = FakeItems()
            val strange = ItemRow("item:a.example/1", 1, mapOf("from" to "a newer version"))
            account.version = 1
            account.rows[strange.key] = strange
            var lib = Library().addToReadingList("https://a.example/1", "One", now).first.addToReadingList("https://a.example/2", "Two", now).first
            ItemSync.run(account, ItemSyncState(), now) { change -> change(lib).also { lib = it } }
            assertEquals(strange, account.rows[strange.key])
            assertTrue("item:a.example/2" in account.rows)
            assertEquals(2, lib.items.size)
        }

    /** A device that stores what was synced as the database does: only rows with data, as JSON. */
    private inner class StoredDevice(
        var library: Library = Library(),
    ) {
        var state = ItemSyncState()

        @Suppress("UNCHECKED_CAST")
        private fun stored(state: ItemSyncState) =
            state.copy(rows = state.rows.filterValues { it.data != null }.mapValues { (_, row) -> row.copy(data = Json.parse(Json.write(row.data)) as Map<String, Any?>) })

        fun sync(account: FakeItems) {
            runCatching {
                runBlocking { ItemSync.run(account, state, now, keep = { state = stored(it) }) { change -> change(library).also { library = it } } }
            }.onFailure { if (it !is SyncException) throw it }
        }

        fun change(change: (Item) -> Item) {
            library = library.changeItem(library.items.single().key, change)
        }
    }

    private fun saved(): Library = Library().addToReadingList("https://a.example/1", "One", 1).first

    @Test
    fun `undo of a removal that arrived while its answer got lost keeps the article`() {
        val account = FakeItems()
        val a = StoredDevice(saved())
        a.sync(account)
        val before = a.library
        a.library = Library()
        account.lost = true
        a.sync(account)
        account.lost = false
        a.library = before
        a.sync(account)
        assertEquals(before.items, a.library.items)
        val b = StoredDevice()
        b.sync(account)
        assertEquals(1, b.library.items.size)
    }

    @Test
    fun `a change undone after its save arrived without an answer stays undone, next to another device's change`() {
        val account = FakeItems()
        val a = StoredDevice(saved())
        a.sync(account)
        val b = StoredDevice()
        b.sync(account)
        a.change { it.copy(liked = true, note = "typed", tags = listOf("x", "y")) }
        account.lost = true
        a.sync(account)
        account.lost = false
        b.sync(account)
        b.change { it.copy(title = "Theirs", tags = it.tags + "z") }
        b.sync(account)
        a.change { it.copy(liked = false, note = "", tags = listOf("y")) }
        a.sync(account)
        b.sync(account)
        for (d in listOf(a, b)) {
            val item = d.library.items.single()
            assertEquals(false, item.liked)
            assertEquals("", item.note)
            assertEquals("Theirs", item.title)
            assertEquals(setOf("y", "z"), item.tags.toSet())
        }
        assertTrue(a.state.rows.keys.none { it.startsWith(ItemSync.SENDING) })
    }

    @Test
    fun `what was being saved and never arrived is still this device's change`() {
        val account = FakeItems()
        val a = StoredDevice(saved())
        a.sync(account)
        a.change { it.copy(liked = true) }
        // Closed right before the save: what it was sending is stored, the account has nothing of it.
        a.state = a.state.copy(rows = HashMap(a.state.rows).also { rows -> ItemSync.markSending(rows, ItemSync.changes(a.library, rows, now - SyncRows.KEEP_READ_MS)) })
        a.sync(account)
        assertEquals(true, a.library.items.single().liked)
        assertEquals(true, account.rows.getValue(SyncRows.ITEM + "a.example/1").data?.get("liked"))
        assertTrue(a.state.rows.keys.none { it.startsWith(ItemSync.SENDING) })
    }

    @Test
    fun `an account deleted and made again gets this device's library`() {
        val account = FakeItems()
        val a = StoredDevice(saved())
        a.sync(account)
        a.change { it.copy(liked = true) }
        a.sync(account)
        val again = FakeItems()
        a.sync(again)
        assertEquals(1, a.library.items.size)
        assertEquals(true, again.rows.getValue(SyncRows.ITEM + "a.example/1").data?.get("liked"))
    }

    /** A laptop and a phone with one article tagged Work; the phone sleeps while the laptop renames the tag and removes the article. */
    private fun renamedAndRemoved(meanwhile: (Item) -> Item): Pair<Device, Device> {
        val account = FakeItems()
        val tag = SyncFolder("f1", "Work", "folder")
        val saved = Library(folders = listOf(Folder("f1", "Work", "folder"))).addToReadingList("https://a.example/1", "One", now).first
        val laptop = Device(saved.copy(items = saved.items.map { it.copy(tags = listOf("Work")) }))
        val phone = Device(laptop.library.copy(items = emptyList()))
        laptop.sync(account)
        phone.sync(account)
        assertEquals(1, phone.library.items.size)
        phone.library = phone.library.copy(items = phone.library.items.map(meanwhile))
        laptop.library = laptop.library.renameTopic("f1", "Job", null)
        laptop.sync(account)
        laptop.library = laptop.library.copy(items = emptyList())
        laptop.sync(account)
        // As SyncManager does on the phone: the document first, then the items.
        val merged = SyncMerge.merge(SyncDocument(folders = listOf(tag)), SyncMerge.localDocument(phone.library), SyncDocument(folders = listOf(tag.copy(title = "Job"))))
        phone.library = SyncMerge.apply(phone.library.followTopics(mapOf("f1" to "Work"), mapOf("f1" to "Job")), merged)
        phone.topicChanges = listOf(mapOf("f1" to "Work") to mapOf("f1" to "Job"))
        phone.sync(account)
        laptop.sync(account)
        return laptop to phone
    }

    @Test
    fun `an article removed after its tag was renamed elsewhere stays removed`() =
        runBlocking<Unit> {
            val (laptop, phone) = renamedAndRemoved { it }
            assertEquals(emptyList<Item>(), laptop.library.items + phone.library.items)
        }

    @Test
    fun `an article moved to another tag meanwhile stays`() =
        runBlocking {
            val (laptop, phone) = renamedAndRemoved { it.copy(tags = listOf("Home")) }
            assertEquals(listOf(listOf("Home"), listOf("Home")), (laptop.library.items + phone.library.items).map { it.tags })
        }

    @Test
    fun `a note written meanwhile keeps an article whose tag was renamed`() =
        runBlocking {
            val (laptop, phone) = renamedAndRemoved { it.copy(note = "Keep") }
            assertEquals(listOf("Keep", "Keep"), (laptop.library.items + phone.library.items).map { it.note })
            assertEquals(listOf("Job"), laptop.library.items.single().tags)
        }
}
