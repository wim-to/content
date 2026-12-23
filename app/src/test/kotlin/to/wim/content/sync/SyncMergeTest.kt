package to.wim.content.sync

import to.wim.content.data.Article
import to.wim.content.data.Feed
import to.wim.content.data.Folder
import to.wim.content.data.Library
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncMergeTest {
    private fun feed(
        url: String,
        title: String = url,
        folderId: String? = null,
    ) = SyncFeed(url, title, renamed = false, folderId = folderId, siteUrl = null, iconUrl = null)

    private val base =
        SyncDocument(
            folders = listOf(SyncFolder("f1", "News", "folder"), SyncFolder("f2", "Tech", "folder")),
            feeds = listOf(feed("a", folderId = "f1"), feed("b"), feed("c")),
        )

    @Test
    fun `changes on either side are kept`() {
        val local = base.copy(feeds = base.feeds.map { if (it.url == "a") it.copy(title = "A!", renamed = true) else it })
        val remote = base.copy(feeds = base.feeds + feed("d"))
        val merged = SyncMerge.merge(base, local, remote)
        assertEquals(listOf("a", "b", "c", "d"), merged.feeds.map { it.url })
        assertEquals("A!", merged.feeds.first().title)
    }

    @Test
    fun `removals on either side are kept`() {
        val local = base.copy(feeds = base.feeds.filterNot { it.url == "b" })
        val remote = base.copy(folders = base.folders.filterNot { it.id == "f1" })
        val merged = SyncMerge.merge(base, local, remote)
        assertEquals(listOf("a", "c"), merged.feeds.map { it.url })
        assertEquals(listOf("f2"), merged.folders.map { it.id })
        // Its folder is gone, so the feed is in no folder.
        assertEquals(null, merged.feeds.first().folderId)
    }

    @Test
    fun `when both changed the same thing this device wins, but an edit beats a removal`() {
        val local = base.copy(feeds = base.feeds.map { if (it.url == "a") it.copy(title = "Local", renamed = true) else it }.filterNot { it.url == "c" })
        val remote = base.copy(feeds = base.feeds.map { if (it.url == "a" || it.url == "c") it.copy(title = "Remote", renamed = true) else it })
        val merged = SyncMerge.merge(base, local, remote)
        assertEquals("Local", merged.feeds.first { it.url == "a" }.title)
        assertEquals("Remote", merged.feeds.first { it.url == "c" }.title)
    }

    @Test
    fun `a feed removed elsewhere stays removed when only its own title, website or icon changed here`() {
        val local = base.copy(feeds = base.feeds.map { it.copy(title = "New", siteUrl = "https://new.example", iconUrl = "https://new.example/i.png") })
        val remote = base.copy(feeds = base.feeds.filterNot { it.url == "a" })
        assertFalse(SyncMerge.merge(base, local, remote).feeds.any { it.url == "a" })
        assertFalse(SyncMerge.merge(base, remote, local).feeds.any { it.url == "a" })
    }

    @Test
    fun `a feed and a tag changed on both sides are merged per field`() {
        val there = feed("a").copy(title = "My name", renamed = true, tags = listOf("news", "tech"))
        // Found here meanwhile, by itself: its icon, its site and the name it gives itself.
        val here = feed("a").copy(title = "Automatic", iconUrl = "https://a.example/i.png", siteUrl = "https://a.example", tags = listOf("news", "daily"))
        val old = SyncDocument(folders = listOf(SyncFolder("f", "F", "folder")), feeds = listOf(feed("a").copy(tags = listOf("news"))))
        val local = SyncDocument(folders = listOf(SyncFolder("f", "F", "star")), feeds = listOf(here))
        val remote = SyncDocument(folders = listOf(SyncFolder("f", "Renamed", "folder")), feeds = listOf(there))
        val merged = SyncMerge.merge(old, local, remote)
        assertEquals(listOf(here.copy(title = "My name", renamed = true, tags = listOf("news", "daily", "tech"))), merged.feeds)
        assertEquals(listOf(SyncFolder("f", "Renamed", "star")), merged.folders)
        // A tag taken off on one side is off.
        assertEquals(listOf("tech", "daily"), SyncMerge.merge(old, old.copy(feeds = listOf(there.copy(tags = listOf("tech")))), local).feeds.first().tags)
    }

    @Test
    fun `the side that reordered decides the order`() {
        val local = base.copy(feeds = base.feeds.reversed())
        val remote = base.copy(feeds = base.feeds + feed("d"))
        assertEquals(listOf("c", "b", "a", "d"), SyncMerge.merge(base, local, remote).feeds.map { it.url })
        assertEquals(listOf("a", "b", "c", "d"), SyncMerge.merge(base, base, remote).feeds.map { it.url })
    }

    @Test
    fun `a first sync without base combines both sides`() {
        val local = SyncDocument(feeds = listOf(feed("a"), feed("x")))
        val remote = SyncDocument(feeds = listOf(feed("a", title = "Remote"), feed("y")))
        val merged = SyncMerge.merge(null, local, remote)
        assertEquals(listOf("a", "y", "x"), merged.feeds.map { it.url })
        // In both: as the account has it, not as this device had it when it last signed out.
        assertEquals("Remote", merged.feeds.first().title)
    }

    @Test
    fun `the read articles of a feed removed on another device keep their mark`() {
        fun article(
            id: String,
            read: Boolean,
        ) = Article("a", id, id, null, null, "", 5, 5, read)
        val before = Library(feeds = listOf(Feed("a", "a")), articles = listOf(article("1", true), article("2", false)))
        val applied = SyncMerge.apply(before, SyncDocument())
        assertEquals(emptyList<Article>(), applied.articles)
        assertEquals(mapOf(before.articles.first().key to 5L), applied.readElsewhere)
    }

    private val library =
        Library(
            feeds = listOf(Feed("a", "a", folderId = "f1"), Feed("b", "b"), Feed("c", "c")),
            folders = listOf(Folder("f1", "News"), Folder("f2", "Tech")),
            articles =
                listOf(
                    Article("a", "1", "t", null, null, "", publishedAt = 10, fetchedAt = 10, read = true),
                    Article("b", "1", "t", null, null, "", publishedAt = 20, fetchedAt = 20, read = false),
                    Article("c", "1", "t", null, null, "", publishedAt = 30, fetchedAt = 30, read = false),
                ),
        )

    @Test
    fun `a version 2 file's read marks are kept for the articles this device doesn't have`() {
        val old = SyncDocument.decode("""{"format":"rss-reader-sync","version":2,"feeds":[{"url":"a"}],"read":{"a 1":10,"z 9":5}}""")!!
        assertEquals(mapOf("a 1" to 10L, "z 9" to 5L), old.legacyRead)
        val merged = SyncMerge.merge(null, SyncMerge.localDocument(library), old)
        val applied = SyncMerge.apply(library, merged)
        assertEquals(mapOf("z 9" to 5L), applied.readElsewhere)
        // Never written back.
        assertFalse(SyncDocument.encode(merged).contains("z 9"))
    }

    @Test
    fun `apply makes the library match the merged document`() {
        val merged =
            SyncDocument(
                folders = listOf(SyncFolder("f2", "Tech", "code")),
                feeds = listOf(feed("c", title = "C", folderId = "f2"), feed("a"), feed("new")),
            )
        val applied = SyncMerge.apply(library, merged)
        assertEquals(listOf("c", "a", "new"), applied.feeds.map { it.url })
        assertEquals("C", applied.feeds.first().title)
        assertEquals("f2", applied.feeds.first().folderId)
        assertEquals(listOf("code"), applied.folders.map { it.icon })
        // b was removed with its articles; read state isn't the document's (per-item sync).
        assertEquals(setOf("a 1", "c 1"), applied.articles.map { it.key }.toSet())
        assertTrue(applied.article("a 1")!!.read)
        assertFalse(applied.article("c 1")!!.read)
        assertTrue(SyncMerge.hasNewFeeds(library, merged))
        assertFalse(SyncMerge.hasNewFeeds(applied, merged))
    }

    @Test
    fun `syncing the same state twice changes nothing`() {
        val doc = SyncMerge.localDocument(library)
        val merged = SyncMerge.merge(doc, doc, doc)
        assertEquals(doc, merged)
        assertEquals(library, SyncMerge.apply(library, merged))
    }

    @Test
    fun `settings merge per setting, this device winning a setting both changed`() {
        val b = base.copy(settings = mapOf("theme" to "system", "fullArticles" to "true", "showImages" to "true", "instapaper.token" to "t"))
        val local = b.copy(settings = b.settings + ("theme" to "dark"))
        val remote = b.copy(settings = b.settings + mapOf("theme" to "light", "fullArticles" to "false") - "instapaper.token")
        val merged = SyncMerge.merge(b, local, remote).settings
        assertEquals("dark", merged["theme"])
        assertEquals("false", merged["fullArticles"])
        assertEquals("true", merged["showImages"])
        assertFalse("signed out elsewhere", "instapaper.token" in merged)
    }

    @Test
    fun `a device without synced settings takes the file's instead of its defaults`() {
        val local = base.copy(settings = mapOf("theme" to "system", "listView" to "medium"))
        val remote = base.copy(settings = mapOf("theme" to "dark", "instapaper.token" to "t"))
        assertEquals(
            mapOf("theme" to "dark", "listView" to "medium", "instapaper.token" to "t"),
            SyncMerge.merge(base, local, remote).settings,
        )
        assertEquals(mapOf("theme" to "dark", "listView" to "medium", "instapaper.token" to "t"), SyncMerge.merge(null, local, remote).settings)
    }

    @Test
    fun `connecting Instapaper again elsewhere wins over signing out of the refused sign-in here`() {
        fun doc(token: String) = SyncDocument(settings = mapOf(SyncSettings.INSTAPAPER_TOKEN to token))

        fun merged(remote: String) = SyncMerge.merge(doc("old"), doc(""), doc(remote)).settings[SyncSettings.INSTAPAPER_TOKEN]
        assertEquals("new", merged("new"))
        assertEquals("", merged("old"))
    }

    @Test
    fun `a feed added to a topic that became another one with its name goes along`() {
        val local = base.copy(feeds = base.feeds + feed("new", folderId = "f1"))
        val remote = base.copy(folders = listOf(SyncFolder("a0", " news", "folder"), base.folders[1]), feeds = base.feeds.map { if (it.folderId == "f1") it.copy(folderId = "a0") else it })
        val merged = SyncMerge.merge(base, local, remote)
        assertEquals("a0", merged.feeds.first { it.url == "new" }.folderId)
        assertEquals("a0", merged.feeds.first { it.url == "a" }.folderId)
        // Removed there, not renamed: no topic.
        val gone = SyncMerge.merge(base, local, base.copy(folders = listOf(base.folders[1])))
        assertEquals(null, gone.feeds.first { it.url == "new" }.folderId)
    }
}
