package to.wim.content.data

import to.wim.content.feed.Opml
import to.wim.content.feed.ParsedFeed
import to.wim.content.feed.ParsedItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class LibraryTest {
    private val a = "https://a.example.com/feed"
    private val b = "https://b.example.com/feed"

    private fun item(
        id: String,
        time: Long? = null,
        title: String = "Title $id",
    ) = ParsedItem(id = id, title = title, link = "https://x/$id", author = null, html = "<p>$id</p>", publishedAt = time)

    private fun parsed(vararg items: ParsedItem) = ParsedFeed(title = "Feed", siteUrl = "https://site", items = items.toList())

    private val twoFeeds =
        Library()
            .addFeed(Feed(a, "A"))
            .addFeed(Feed(b, "B"))
            .merge(a, parsed(item("1", 100), item("2", 300)), now = 1_000)
            .merge(b, parsed(item("1", 200)), now = 1_000)

    @Test
    fun `the feeds a refresh couldn't reach are named in the library's order`() {
        val library = Library().addFeed(Feed(a, "A")).addFeed(Feed(b, "B"))
        assertEquals(listOf("A", "B"), library.feedTitles(setOf(b, a, "https://gone")))
        assertTrue(library.feedTitles(emptySet()).isEmpty())
    }

    @Test
    fun `adding a feed twice keeps one`() {
        assertEquals(1, Library().addFeed(Feed(a, "A")).addFeed(Feed(a, "Again")).feeds.size)
    }

    @Test
    fun `merge adds new articles as unread and takes the feed's title`() {
        val library = Library().addFeed(Feed(a, a)).merge(a, parsed(item("1", 100)), now = 5)
        val article = library.articles.single()
        assertFalse(article.read)
        assertEquals(5, article.fetchedAt)
        assertEquals("Feed", library.feed(a)?.title)
        assertEquals("https://site", library.feed(a)?.siteUrl)
    }

    @Test
    fun `merge keeps read state and first-seen time of known articles`() {
        val read = twoFeeds.setRead(Article.keyOf(a, "1"), true)
        val merged = read.merge(a, parsed(item("1", 100, title = "New title"), item("3", 400)), now = 9_999)
        val one = merged.article(Article.keyOf(a, "1"))!!
        assertTrue(one.read)
        assertEquals("New title", one.title)
        assertEquals(1_000, one.fetchedAt)
        // Article 2 left the feed but is kept.
        assertTrue(merged.article(Article.keyOf(a, "2")) != null)
        assertEquals(3, merged.articles.count { it.feedUrl == a })
    }

    @Test
    fun `merge takes the item's picture and keeps a known one when the feed drops it`() {
        val withPicture = Library().addFeed(Feed(a, "A")).merge(a, parsed(item("1").copy(imageUrl = "https://x/1.jpg")), now = 1)
        assertEquals("https://x/1.jpg", withPicture.articles.single().imageUrl)
        assertEquals("https://x/1.jpg", withPicture.merge(a, parsed(item("1")), now = 2).articles.single().imageUrl)
    }

    @Test
    fun `merge ignores duplicate items and unknown feeds`() {
        val merged = Library().addFeed(Feed(a, "A")).merge(a, parsed(item("1"), item("1")), now = 1)
        assertEquals(1, merged.articles.size)
        assertSame(merged, merged.merge("https://unknown", parsed(item("x")), now = 1))
    }

    @Test
    fun `a newsletter feed keeps its unread and saved newsletters past the cap, not read ones or other feeds'`() {
        val newsletters = "https://w.example/newsletters/aaaaaaaaaaaa/0123456789abcdef0123456789abcdef"
        fun page(id: String) = "https://w.example/newsletters/aaaaaaaaaaaa/e/${id.padEnd(16, '0')}/${"b".repeat(32)}"
        val many = (1..Library.MAX_ARTICLES_PER_FEED).map { item("n$it", 100L + it) }.toTypedArray()
        for ((url, newsletter) in listOf(newsletters to true, a to false)) {
            val old =
                listOf("unread" to "1a", "saved" to "5a", "read" to "3e").mapIndexed { i, (id, page) ->
                    ParsedItem(id = id, title = id, link = page(page), author = null, html = "<p>$id</p>", publishedAt = i + 1L)
                }
            var library = Library().addFeed(Feed(url, "Newsletters")).merge(url, ParsedFeed("N", null, old), now = 1_000)
            library = library.setRead(setOf(Article.keyOf(url, "saved"), Article.keyOf(url, "read")), true)
            library = library.addToReadingList(page("5a"), "Saved one", now = 1_000).first
            // The feed loader no longer lists them, and many newer ones came.
            library = library.merge(url, parsed(*many), now = 2_000)
            assertEquals(newsletter, library.article(Article.keyOf(url, "unread")) != null)
            assertEquals(newsletter, library.article(Article.keyOf(url, "saved")) != null)
            assertNull(library.article(Article.keyOf(url, "read")))
            assertEquals(Library.MAX_ARTICLES_PER_FEED, library.articles.count { it.id.startsWith("n") })
            // Once read and taken out of Saved, the next refresh lets it go.
            library = library.setRead(setOf(Article.keyOf(url, "unread")), true).setReadingState(ItemKeys.of(page("5a"))!!, null)
            library = library.merge(url, parsed(*many), now = 3_000)
            assertEquals(Library.MAX_ARTICLES_PER_FEED, library.articles.size)
        }
    }

    @Test
    fun `merge keeps only the newest articles of a feed`() {
        val many = (1..Library.MAX_ARTICLES_PER_FEED + 10).map { item("$it", it.toLong()) }
        val merged = Library().addFeed(Feed(a, "A")).merge(a, parsed(*many.toTypedArray()), now = 1_000)
        assertEquals(Library.MAX_ARTICLES_PER_FEED, merged.articles.size)
        assertNull(merged.article(Article.keyOf(a, "1")))
    }

    @Test
    fun `articles are listed newest first, by feed and unread filter`() {
        assertEquals(listOf("2", "1", "1"), twoFeeds.articlesFor(FeedSelection.All, unreadOnly = false).map { it.id })
        assertEquals(listOf(a, b, a), twoFeeds.articlesFor(FeedSelection.All, unreadOnly = false).map { it.feedUrl })
        assertEquals(listOf("2", "1"), twoFeeds.articlesFor(FeedSelection.Single(a), unreadOnly = false).map { it.id })

        val read = twoFeeds.setRead(Article.keyOf(a, "2"), true)
        assertEquals(2, read.articlesFor(FeedSelection.All, unreadOnly = true).size)
        // Unless kept on screen because it was just read.
        assertEquals(3, read.articlesFor(FeedSelection.All, unreadOnly = true, keep = setOf(Article.keyOf(a, "2"))).size)
    }

    @Test
    fun `Feeds' tabs, Unread lists the unread articles, All every one, and kept ones stay put`() {
        val read = twoFeeds.setRead(Article.keyOf(a, "2"), true)
        assertEquals(listOf(Article.keyOf(b, "1"), Article.keyOf(a, "1")), read.articlesFor(FeedSelection.All, FeedTab.Unread).map { it.key })
        assertEquals(3, read.articlesFor(FeedSelection.All, FeedTab.All).size)
        assertEquals(read.articlesFor(FeedSelection.Single(b), FeedTab.Unread), read.articlesFor(FeedSelection.Single(b), FeedTab.All))
        // Read from the Unread tab: it stays there until the list changes.
        assertEquals(3, read.articlesFor(FeedSelection.All, FeedTab.Unread, keep = setOf(Article.keyOf(a, "2"))).size)
        assertEquals(FeedTab.Unread, FeedTab.of(unreadOnly = true))
        assertEquals(FeedTab.All, FeedTab.of(unreadOnly = false))
    }

    @Test
    fun `a full feed without dates, what was left out stays away and new articles come, whatever its order`() {
        val cap = Library.MAX_ARTICLES_PER_FEED
        for (newestFirst in listOf(true, false)) {
            fun order(n: Int) = parsed(*(1..n).map { item("n$it") }.let { if (newestFirst) it.reversed() else it }.toTypedArray())
            var library = Library().addFeed(Feed(a, "A"))
            for (n in listOf(cap - 1, cap, cap + 1, cap + 2)) library = library.merge(a, order(n), now = n.toLong())
            val before = library.articles.mapTo(HashSet()) { it.id }
            assertTrue("n${cap + 2}" in before)
            assertEquals(cap, before.size)
            assertEquals(before, library.merge(a, order(cap + 2), now = 9_000).articles.mapTo(HashSet()) { it.id })
        }
    }

    @Test
    fun `a feed without dates that lists only its latest keeps bringing new articles once it is full`() {
        for (newestFirst in listOf(true, false)) {
            var library = Library().addFeed(Feed(a, "A"))
            for (turn in 0 until 20) {
                // A pinned one on top, and 20 others that are all new since the last refresh.
                val latest = (0 until 20).map { item("n${turn * 20 + it}") }
                library = library.merge(a, parsed(item("pinned"), *(if (newestFirst) latest.reversed() else latest).toTypedArray()), now = 100L + turn)
                val ids = library.articles.mapTo(HashSet()) { it.id }
                assertTrue(latest.all { it.id in ids })
            }
        }
    }

    @Test
    fun `undated articles sort by when they were first seen`() {
        val library = Library().addFeed(Feed(a, "A")).merge(a, parsed(item("old", 500), item("undated")), now = 900)
        assertEquals("undated", library.articlesFor(FeedSelection.All, unreadOnly = false).first().id)
    }

    @Test
    fun `unread counts and mark all read follow the selection`() {
        assertEquals(3, twoFeeds.unreadCount(FeedSelection.All))
        val aRead = twoFeeds.markAllRead(FeedSelection.Single(a))
        assertEquals(0, aRead.unreadCount(FeedSelection.Single(a)))
        assertEquals(1, aRead.unreadCount(FeedSelection.Single(b)))
        assertEquals(0, aRead.markAllRead(FeedSelection.All).unreadCount(FeedSelection.All))
    }

    @Test
    fun `switching to Unread lets go of a chosen feed or tag with nothing unread`() {
        val aRead = twoFeeds.markAllRead(FeedSelection.Single(a))
        assertEquals(FeedSelection.All, aRead.selectionForUnread(FeedSelection.Single(a)))
        assertEquals(FeedSelection.Single(b), aRead.selectionForUnread(FeedSelection.Single(b)))
        assertEquals(FeedSelection.All, aRead.selectionForUnread(FeedSelection.Tagged("nothing")))
        assertEquals(FeedSelection.All, aRead.selectionForUnread(FeedSelection.All))
    }

    @Test
    fun `set read changes one article and can undo`() {
        val key = Article.keyOf(b, "1")
        val read = twoFeeds.setRead(key, true)
        assertTrue(read.article(key)!!.read)
        assertFalse(read.setRead(key, false).article(key)!!.read)
        assertSame(read, read.setRead(key, true))
    }

    @Test
    fun `removing a feed removes its articles`() {
        val removed = twoFeeds.removeFeed(a)
        assertEquals(listOf(b), removed.feeds.map { it.url })
        assertTrue(removed.articles.all { it.feedUrl == b })
    }

    @Test
    fun `very long articles are shortened for storage`() {
        val huge = ParsedItem("1", "T", null, null, "x".repeat(Library.MAX_HTML_LENGTH + 5), null)
        val merged = Library().addFeed(Feed(a, "A")).merge(a, ParsedFeed("T", null, listOf(huge)), now = 0)
        assertEquals(Library.MAX_HTML_LENGTH, merged.articles.single().html.length)
    }

    @Test
    fun `absurdly long titles and addresses of a broken feed don't get into storage`() {
        val long = "https://a.example/" + "x".repeat(3_000_000)
        val items = listOf(ParsedItem("1", long, long, long, "", 1, long, long), ParsedItem(long, "T", null, null, "", 2))
        val article = Library().addFeed(Feed(a, "A")).merge(a, ParsedFeed("T", null, items), now = 10).articles.single()
        assertEquals("1", article.id)
        assertEquals(listOf(null, null, null), listOf(article.link, article.imageUrl, article.authorUrl))
        assertTrue(article.title.length + article.author!!.length < 10_000)
    }

    private val tech = Folder("tech", "Tech", "devices")
    private val withFolder = twoFeeds.addFolder(tech).moveFeed(a, "tech")

    @Test
    fun `folders can be added, edited and removed, keeping their feeds`() {
        assertEquals(listOf(tech), withFolder.folders)
        assertEquals("tech", withFolder.feed(a)!!.folderId)
        assertSame(withFolder, withFolder.addFolder(Folder("tech", "Again")))
        assertSame(withFolder, withFolder.addFolder(Folder("blank", "  ")))
        val renamed = withFolder.updateFolder("tech", " Gadgets ", "code")
        assertEquals(Folder("tech", "Gadgets", "code"), renamed.folder("tech"))
        val removed = withFolder.removeFolder("tech")
        assertTrue(removed.folders.isEmpty())
        assertEquals(2, removed.feeds.size)
        assertNull(removed.feed(a)!!.folderId)
    }

    @Test
    fun `a feed can't be moved into a folder that doesn't exist`() {
        assertNull(twoFeeds.moveFeed(a, "nope").feed(a)!!.folderId)
        assertNull(withFolder.moveFeed(a, null).feed(a)!!.folderId)
        assertEquals(listOf(b), withFolder.feedsIn(null).map { it.url })
    }

    @Test
    fun `a folder selection covers its feeds only`() {
        val inTech = FeedSelection.InFolder("tech")
        assertEquals(2, withFolder.unreadCount(inTech))
        assertEquals(listOf("2", "1"), withFolder.articlesFor(inTech, unreadOnly = false).map { it.id })
        val marked = withFolder.markAllRead(inTech)
        assertEquals(0, marked.unreadCount(inTech))
        assertEquals(1, marked.unreadCount(FeedSelection.All))
        val counts = withFolder.unreadCounts()
        assertEquals(3, counts[FeedSelection.All])
        assertEquals(2, counts[inTech])
        assertEquals(1, counts[FeedSelection.Single(b)])
    }

    @Test
    fun `mark all read can be undone with the keys it reports`() {
        val inTech = FeedSelection.InFolder("tech")
        val keys = withFolder.unreadKeys(inTech)
        assertEquals(setOf(Article.keyOf(a, "1"), Article.keyOf(a, "2")), keys)
        assertEquals(withFolder, withFolder.markAllRead(inTech).setRead(keys, false))
    }

    @Test
    fun `a removed feed or folder falls back to all articles`() {
        assertEquals(FeedSelection.InFolder("tech"), withFolder.shown(FeedSelection.InFolder("tech")))
        assertEquals(FeedSelection.All, withFolder.removeFolder("tech").shown(FeedSelection.InFolder("tech")))
        assertEquals(FeedSelection.Single(b), withFolder.shown(FeedSelection.Single(b)))
        assertEquals(FeedSelection.All, withFolder.removeFeed(b).shown(FeedSelection.Single(b)))
    }

    @Test
    fun `import adds feeds into folders matched by title`() {
        var ids = 0
        val entries =
            listOf(
                Opml.Entry(a, "A again", folder = "News"),
                Opml.Entry("https://c.example.com/feed", "C", folder = "tech"),
                Opml.Entry("https://d.example.com/feed", "", folder = "News"),
                Opml.Entry("https://e.example.com/feed", "E"),
            )
        val (imported, added) = withFolder.import(entries) { "new${ids++}" }
        assertEquals(3, added)
        // Known feeds stay as they are; "tech" matches the Tech folder; News is created once.
        assertEquals("tech", imported.feed(a)!!.folderId)
        assertEquals("tech", imported.feed("https://c.example.com/feed")!!.folderId)
        assertEquals(listOf("Tech", "News"), imported.folders.map { it.title })
        assertEquals("new0", imported.feed("https://d.example.com/feed")!!.folderId)
        assertEquals("https://d.example.com/feed", imported.feed("https://d.example.com/feed")!!.title)
        assertNull(imported.feed("https://e.example.com/feed")!!.folderId)
        // A name in the file stays when the feed loads, as one given here.
        assertEquals(true, imported.feed("https://c.example.com/feed")!!.renamed)
        assertEquals(false, imported.feed("https://d.example.com/feed")!!.renamed)
    }

    @Test
    fun `export keeps the order of the folders`() {
        val library = Library(feeds = listOf(Feed(a, "A", folderId = "2"), Feed(b, "B", folderId = "1")), folders = listOf(Folder("1", "One"), Folder("2", "Two")))
        assertEquals(listOf("One", "Two"), library.toOpmlEntries().map { it.folder })
    }

    @Test
    fun `export names each feed's folder`() {
        assertEquals(
            listOf(Opml.Entry(a, "Feed", "Tech"), Opml.Entry(b, "Feed", null)),
            withFolder.toOpmlEntries(),
        )
    }

    @Test
    fun `a whole refresh is merged at once, newest first across feeds`() {
        val library = Library().addFeed(Feed(a, "A")).addFeed(Feed(b, "B"))
        val merged =
            library.mergeAll(
                mapOf(a to parsed(item("1", 100), item("3", 300)), b to parsed(item("2", 200))),
                now = 1_000,
            )
        assertEquals(listOf("3", "2", "1"), merged.articlesFor(FeedSelection.All, unreadOnly = false).map { it.id })
        assertSame(library, library.mergeAll(emptyMap(), now = 1_000))
    }

    @Test
    fun `dates in the future count as now`() {
        val merged = Library().addFeed(Feed(a, "A")).merge(a, parsed(item("1", 5_000)), now = 1_000)
        assertEquals(1_000L, merged.articles.single().publishedAt)
    }

    @Test
    fun `a found icon is kept with its feed`() {
        val withIcon = twoFeeds.setFeedIcon(a, "https://a.example.com/icon.png")
        assertEquals("https://a.example.com/icon.png", withIcon.feed(a)!!.iconUrl)
        assertNull(withIcon.feed(b)!!.iconUrl)
    }

    @Test
    fun `a renamed feed keeps its name through refreshes until the name is cleared`() {
        val renamed = twoFeeds.renameFeed(a, "  My A  ")
        assertEquals("My A", renamed.feed(a)!!.title)
        val refreshed = renamed.merge(a, parsed(item("9", 500)), now = 1_000)
        assertEquals("My A", refreshed.feed(a)!!.title)
        val cleared = refreshed.renameFeed(a, " ").merge(a, parsed(item("9", 500)), now = 1_000)
        assertEquals("Feed", cleared.feed(a)!!.title)
    }

    @Test
    fun `new articles read on another device arrive as read`() {
        val key = Article.keyOf(a, "2")
        val library = Library(readElsewhere = mapOf(key to 200L, "other x" to 1L)).addFeed(Feed(a, "A")).merge(a, parsed(item("1", 100), item("2", 200)), now = 5)
        assertFalse(library.article(Article.keyOf(a, "1"))!!.read)
        assertTrue(library.article(key)!!.read)
        // Arrived: the article carries its read state now.
        assertEquals(mapOf("other x" to 1L), library.readElsewhere)
    }

    @Test
    fun `articles older than the read marks are kept are read`() {
        val day = 24L * 60 * 60 * 1000
        val now = 1_000 * day
        val library =
            Library().addFeed(Feed(a, "A")).merge(a, parsed(item("ancient", now - Library.READ_MARKS_KEPT_MS - day), item("recent", now - 30 * day)), now = now)
        assertTrue(library.article(Article.keyOf(a, "ancient"))!!.read)
        assertFalse(library.article(Article.keyOf(a, "recent"))!!.read)
        // One that already came back unread is read at the next refresh.
        val unread = library.setRead(Article.keyOf(a, "ancient"), false).merge(a, parsed(item("ancient", now - Library.READ_MARKS_KEPT_MS - day)), now = now + day)
        assertTrue(unread.article(Article.keyOf(a, "ancient"))!!.read)
    }

    @Test
    fun `known read leaves articles already here alone`() {
        val library = twoFeeds.copy(readElsewhere = mapOf(Article.keyOf(a, "1") to 100L)).mergeAll(mapOf(a to parsed(item("1", 100))), now = 2_000)
        assertFalse(library.article(Article.keyOf(a, "1"))!!.read)
    }

    @Test
    fun `read articles that no longer fit keep their mark, unread ones don't`() {
        val first = Library().addFeed(Feed(a, "A")).merge(a, parsed(item("old", 1), item("gone", 2)), now = 1_000).setRead(Article.keyOf(a, "old"), true)
        val many = (1..Library.MAX_ARTICLES_PER_FEED).map { item("n$it", 100L + it) }
        val merged = first.merge(a, parsed(*many.toTypedArray()), now = 2_000)
        assertNull(merged.article(Article.keyOf(a, "old")))
        // Leaving this device isn't reading it again elsewhere (#157): sync still sees it read.
        assertEquals(mapOf(Article.keyOf(a, "old") to 1L), merged.readElsewhere)
    }

    @Test
    fun `read marks older than the sync keeps go on the next refresh`() {
        val day = 24L * 60 * 60 * 1000
        val library = Library(readElsewhere = mapOf("x 1" to 10 * day, "x 2" to 800 * day)).addFeed(Feed(a, "A"))
        assertEquals(mapOf("x 2" to 800 * day), library.merge(a, parsed(item("1", 1)), now = 800 * day).readElsewhere)
    }

    @Test
    fun `a removed feed's read articles keep their mark and come back read`() {
        val read = twoFeeds.setRead(Article.keyOf(a, "2"), true)
        val removed = read.removeFeed(a)
        assertEquals(mapOf(Article.keyOf(a, "2") to 300L), removed.readElsewhere)
        val again = removed.addFeed(Feed(a, "A")).merge(a, parsed(item("1", 100), item("2", 300)), now = 2_000)
        assertTrue(again.article(Article.keyOf(a, "2"))!!.read)
        assertFalse(again.article(Article.keyOf(a, "1"))!!.read)
    }

    @Test
    fun `a feed's tag always mirrors its folder (#186)`() {
        val library =
            Library(
                feeds = listOf(Feed("https://a/feed", "A", folderId = "f1"), Feed("https://b/feed", "B", folderId = "f1", tags = listOf("Old")), Feed("https://c/feed", "C", tags = listOf("Gone"))),
                folders = listOf(Folder("f1", "News"), Folder("f2", "Tech")),
            )
        val mirrored = library.feedFoldersToTags()
        assertEquals(listOf(listOf("News"), listOf("News"), emptyList()), mirrored.feeds.map { it.tags })
        assertSame(mirrored, mirrored.feedFoldersToTags())
        // Moved to another folder, or the folder renamed: the tag follows.
        val moved = mirrored.moveFeed("https://a/feed", "f2").feedFoldersToTags()
        assertEquals(listOf("Tech"), moved.feed("https://a/feed")!!.tags)
        val renamed = moved.copy(folders = moved.folders.map { if (it.id == "f1") it.copy(title = "World") else it }).feedFoldersToTags()
        assertEquals(listOf("World"), renamed.feed("https://b/feed")!!.tags)
    }

    @Test
    fun `a folder and its chip are one choice`() {
        val folders = listOf(Folder("f1", "Tech"), Folder("f2", "News"))
        assertEquals("Tech", FeedSelection.InFolder("f1").chipTag(folders))
        assertEquals("news", FeedSelection.Tagged("news").chipTag(folders))
        assertNull(FeedSelection.InFolder("gone").chipTag(folders))
        assertNull(FeedSelection.All.chipTag(folders))
        assertTrue(FeedSelection.InFolder("f1").choosesFolder(folders[0]))
        assertTrue(FeedSelection.Tagged("TECH").choosesFolder(folders[0]))
        assertFalse(FeedSelection.Tagged("Tech").choosesFolder(folders[1]))
        assertFalse(FeedSelection.Single("https://a/feed").choosesFolder(folders[0]))
    }

    @Test
    fun `the feed chips follow the folders' order, not the alphabet`() {
        val library =
            Library(
                feeds =
                    listOf(
                        Feed("https://a/feed", "A", tags = listOf("news")),
                        Feed("https://b/feed", "B", tags = listOf("Tech")),
                        Feed("https://c/feed", "C", tags = listOf("Zoo")),
                        Feed("https://d/feed", "D", tags = listOf("Old")),
                        Feed("https://e/feed", "E", tags = listOf("Art")),
                    ),
                folders = listOf(Folder("f1", "Tech"), Folder("f2", "News"), Folder("f3", "Art")),
            )
        // Folders first, as Manage and ☰ order them; tags without a folder after them, alphabetically.
        assertEquals(listOf("Tech", "news", "Art", "Old", "Zoo"), library.feedTags())
    }

    @Test
    fun `newsletter addresses stay out of the OPML export, as whoever has one can read them`() {
        val secret = "https://loader.example/newsletters/abcdefghjkmn/" + "0".repeat(32)
        val library = Library(feeds = listOf(Feed("https://a.example/feed", "A"), Feed(secret, "Newsletters")))
        assertEquals(listOf("https://a.example/feed"), library.toOpmlEntries().map { it.url })
    }

    @Test
    fun `an article dated in the future keeps the moment it was first seen`() {
        val first = Library().addFeed(Feed(a, "A")).merge(a, parsed(item("1", 90_000)), now = 1_000)
        assertEquals(1_000L, first.articles.single().publishedAt)
        assertEquals(1_000L, first.merge(a, parsed(item("1", 90_000)), now = 5_000).articles.single().publishedAt)
        assertEquals(90_000L, first.merge(a, parsed(item("1", 90_000)), now = 95_000).articles.single().publishedAt)
    }

    @Test
    fun `unread counts add up per feed, folder and tag, without articles of feeds that are gone`() {
        val library =
            twoFeeds
                .copy(folders = listOf(Folder("f", "News")), feeds = twoFeeds.feeds.map { if (it.url == a) it.copy(folderId = "f") else it })
                .feedFoldersToTags()
                .setRead(Article.keyOf(a, "1"), true)
        val stray = library.copy(articles = library.articles + library.articles.first().copy(feedUrl = "https://gone", read = false))
        val counts = stray.unreadCounts()
        for ((selection, count) in counts) assertEquals("$selection", stray.unreadCount(selection), count)
        assertEquals(2, counts[FeedSelection.All])
        assertEquals(1, counts[FeedSelection.InFolder("f")])
        assertEquals(1, counts[FeedSelection.Tagged("News")])
    }

    @Test
    fun `an article stored under its link as the feed wrote it is the same one now links are written as browsers do`() {
        fun link(id: String) = item(id, 100).copy(link = id)
        val old = Library().addFeed(Feed(a, "A")).merge(a, parsed(link("https://x.example/café"), link("https://x.example/a b")), now = 5)
        val read = old.setRead(Article.keyOf(a, "https://x.example/café"), true).addToReadingList("https://x.example/café", null, 6).first
        val merged = read.merge(a, parsed(link("https://x.example/caf%C3%A9"), link("https://x.example/a%20b")), now = 9)
        assertEquals(listOf("https://x.example/caf%C3%A9" to true, "https://x.example/a%20b" to false), merged.articles.map { it.id to it.read })
        assertEquals(setOf(Article.keyOf(a, "https://x.example/caf%C3%A9")), merged.savedArticleKeys())
        assertEquals(1, merged.addToReadingList("https://x.example/caf%C3%A9", null, 10).first.items.size)
        assertEquals("https://x.example/caf%C3%A9", ReadingLists.feedArticle(merged.items.single(), merged)?.id)
    }

    @Test
    fun `an article read elsewhere stays read when its link gets the new spelling`() {
        fun link(id: String) = item(id, 100).copy(link = id)
        val (old, new) = "https://x.example/café" to "https://x.example/caf%C3%A9"
        val feed = Library().addFeed(Feed(a, "A"))
        // Unread here under the old one, read on the web under the new one.
        val both = feed.merge(a, parsed(link(old)), now = 5).copy(readElsewhere = mapOf(Article.keyOf(a, new) to 5L))
        assertTrue(both.merge(a, parsed(link(new)), now = 9).articles.single().read)
        // A new phone, while an older one read it under the old spelling.
        val fresh = feed.copy(readElsewhere = mapOf(Article.keyOf(a, old) to 5L))
        assertTrue(fresh.merge(a, parsed(link(new)), now = 9).articles.single().read)
        // Marked unread here on purpose: it stays so.
        val unread = feed.merge(a, parsed(link(new)), now = 5).copy(readElsewhere = mapOf(Article.keyOf(a, old) to 5L))
        assertFalse(unread.merge(a, parsed(link(new)), now = 9).articles.single().read)
    }

    @Test
    fun `a link shared with an accent finds the article saved from its feed`() {
        val saved = Library().addToReadingList("https://x.example/caf%C3%A9", "T", 5).first
        assertEquals(1, saved.addToReadingList("https://x.example/café", "T", 6).first.items.size)
    }

    @Test
    fun `old articles without a date don't come back from a feed with more than it keeps`() {
        val items = (1..300).map { item("i$it") }
        var library = Library().addFeed(Feed("u", "Feed")).merge("u", ParsedFeed("Feed", null, items), now = 10)
        val first = library.articles.map { it.id }.toSet()
        library = library.merge("u", ParsedFeed("Feed", null, items), now = 20)
        assertEquals(first, library.articles.map { it.id }.toSet())
        library = library.merge("u", ParsedFeed("Feed", null, listOf(items[0].copy(id = "new")) + items), now = 30)
        assertEquals(listOf("new"), library.articles.filter { it.fetchedAt == 30L }.map { it.id })
        // None of them known: the site gave them all other ids.
        library = library.merge("u", ParsedFeed("Feed", null, items.map { it.copy(id = "x${it.id}") }), now = 40)
        assertTrue(library.articles.count { it.fetchedAt == 40L } > 100)
    }

    @Test
    fun `a feed is followed once, however its address is written`() {
        val library = Library().addFeed(Feed(url = "https://Example.com", title = "Old"))
        assertTrue(library.follows("https://example.com/"))
        assertFalse(library.follows("https://example.com/feed"))
        val (same, added) = library.import(listOf(Opml.Entry("https://example.com/", "Again", null))) { "id" }
        assertEquals(0, added)
        assertEquals(listOf("https://Example.com"), same.feeds.map { it.url })
    }
}
