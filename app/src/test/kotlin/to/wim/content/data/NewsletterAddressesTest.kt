package to.wim.content.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import to.wim.content.feed.FetchError
import to.wim.content.feed.FetchException

class NewsletterAddressesTest {
    private fun feedOf(code: String) = "https://w.example/newsletters/$code/0123456789abcdef0123456789abcdef"

    private fun address(
        code: String,
        tagId: String?,
        createdAt: Long = 0,
    ) = NewsletterAddress(code, NewsletterAddresses.tagHash(tagId), "content+$code@in.wim.to", feedOf(code), createdAt)

    private val tech = Folder("1", "Tech")
    private val news = Folder("topic:news", "News")

    @Test
    fun `after Get a new address, the new address takes the old one's place and the old one shows until it stops`() {
        val feed = feedOf("aaaaaaaaaaaa")
        val answer = mapOf("code" to "aaaaaaaaaaaa", "tagHash" to null, "address" to "content+cccccccccccc@in.wim.to", "feedUrl" to feed, "createdAt" to 5.0, "oldUntil" to 1000.0)
        val renewed = NewsletterAddresses.of(answer)!!
        assertEquals(1000L, renewed.oldUntil)
        assertNull(NewsletterAddresses.of(answer - "oldUntil")!!.oldUntil)
        val first = address("aaaaaaaaaaaa", "1")
        val other = address("bbbbbbbbbbbb", null)
        val list = NewsletterAddresses.withRenewed(listOf(first, other), renewed)
        assertEquals(listOf(renewed, other), list)
        // Same code and feed: the library's Newsletters feed stays as it is.
        assertEquals(first.feedUrl, list[0].feedUrl)
        assertEquals(1000L, NewsletterAddresses.oldAddressUntil(renewed, 999))
        assertNull(NewsletterAddresses.oldAddressUntil(renewed, 1000))
        assertNull(NewsletterAddresses.oldAddressUntil(first, 0))
    }

    @Test
    fun `a newsletter email's page is recognised, by its own link and by the old one`() {
        val id = "0123456789abcdef"
        assertTrue(NewsletterAddresses.isNewsletterEmail("https://w.example/newsletters/k7q2m9abcdef/e/$id/${"b".repeat(32)}"))
        assertTrue(NewsletterAddresses.isNewsletterEmail(feedOf("k7q2m9abcdef") + "/" + id))
        assertFalse(NewsletterAddresses.isNewsletterEmail(feedOf("k7q2m9abcdef")))
        assertFalse(NewsletterAddresses.isNewsletterEmail("https://example.com/article"))
        assertFalse(NewsletterAddresses.isNewsletterEmail(null))
    }

    @Test
    fun `a newsletter address's feed is recognised, and read from the feed loader's answer`() {
        val feed = feedOf("k7q2m9abcdef")
        assertEquals("k7q2m9abcdef", NewsletterAddresses.codeOfFeed(feed))
        assertTrue(NewsletterAddresses.isNewsletterFeed(feed))
        assertNull(NewsletterAddresses.codeOfFeed("https://example.com/feed.xml"))
        assertNull(NewsletterAddresses.codeOfFeed("https://w.example/newsletters/k7q2m9abcdef/x"))
        val hash = "a".repeat(64)
        val answer =
            mapOf(
                "addresses" to
                    listOf(
                        mapOf("code" to "k7q2m9abcdef", "tagHash" to hash, "address" to "news+k7q2m9abcdef@in.wim.to", "feedUrl" to feed, "createdAt" to 5.0),
                        mapOf("code" to "x"),
                    ),
            )
        assertEquals(listOf(NewsletterAddress("k7q2m9abcdef", hash, "news+k7q2m9abcdef@in.wim.to", feed, 5)), NewsletterAddresses.listOf(answer))
        // No tag; and a feed address that doesn't belong to the code is refused.
        assertNull(NewsletterAddresses.of(mapOf("code" to "k7q2m9abcdef", "tagHash" to null, "address" to "a", "feedUrl" to feed))!!.tagHash)
        assertNull(NewsletterAddresses.of(mapOf("code" to "aaaaaaaaaaaa", "address" to "a", "feedUrl" to feed)))
    }

    @Test
    fun `the feed loader knows a tag only by a hash of its id`() {
        val hash = NewsletterAddresses.tagHash("topic:news")!!
        assertTrue(hash.matches(Regex("[0-9a-f]{64}")))
        assertFalse(hash.contains("news"))
        assertEquals(hash, NewsletterAddresses.tagHash("topic:news"))
        // The same as the web app's (newsletterAddresses.test.ts).
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", NewsletterAddresses.tagHash("abc"))
        assertNull(NewsletterAddresses.tagHash(null))
    }

    @Test
    fun `every tag and No tag get an address, asked for once`() {
        val made = listOf(address("aaaaaaaaaaaa", "1"))
        assertEquals(listOf(null, "topic:news"), NewsletterAddresses.missing(listOf(tech, news), made))
        assertEquals(emptyList<String?>(), NewsletterAddresses.missing(listOf(tech), made + address("bbbbbbbbbbbb", null)))
        assertEquals("aaaaaaaaaaaa", NewsletterAddresses.forTag(made, "1")?.code)
        assertNull(NewsletterAddresses.forTag(made, null))
    }

    @Test
    fun `an address whose tag is gone is removed after a day, never the one without a tag`() {
        val day = NewsletterAddresses.ORPHAN_GRACE_MS
        val list = listOf(address("aaaaaaaaaaaa", "gone", createdAt = 0), address("bbbbbbbbbbbb", "new", createdAt = 2 * day), address("cccccccccccc", null), address("dddddddddddd", "1"))
        assertEquals(listOf("aaaaaaaaaaaa"), NewsletterAddresses.orphans(Library(folders = listOf(tech)), list, now = 2 * day + 1).map { it.code })
    }

    @Test
    fun `the address of a tag that became part of another stays, with its feed there`() {
        // Two devices called a tag Tech: topicsForTags made them one, the feeds of both under it.
        val (a, b) = address("aaaaaaaaaaaa", "1") to address("bbbbbbbbbbbb", "2")
        val feeds = listOf(Feed(a.feedUrl, "Newsletters", folderId = "1", renamed = true), Feed(b.feedUrl, "Newsletters", folderId = "2", renamed = true))
        val both = Library(feeds = feeds, folders = listOf(tech, tech.copy(id = "2"))).topicsForTags()
        assertEquals(listOf(tech), both.folders)
        val day = NewsletterAddresses.ORPHAN_GRACE_MS
        assertTrue(NewsletterAddresses.orphans(both, listOf(a, b), 2 * day).isEmpty())
        assertEquals(listOf(a.feedUrl to "1", b.feedUrl to "1"), NewsletterAddresses.reconcile(both, listOf(a, b), "Newsletters").feeds.map { it.url to it.folderId })
        // Removing the tag removes both.
        val without = both.removeTopic("1")
        assertTrue(without.feeds.isEmpty())
        assertEquals(listOf(a.code, b.code), NewsletterAddresses.orphans(without, listOf(a, b), 2 * day).map { it.code })
    }

    @Test
    fun `the library gets one Newsletters feed per tag, under that tag`() {
        val a = address("aaaaaaaaaaaa", "1")
        val b = address("bbbbbbbbbbbb", null)
        val other = Feed("https://example.com/feed.xml", "Blog", folderId = "1")
        val library = Library(feeds = listOf(other), folders = listOf(tech))
        val result = NewsletterAddresses.reconcile(library, listOf(a, b), "Newsletters")
        assertEquals(listOf(other.url, a.feedUrl, b.feedUrl), result.feeds.map { it.url })
        val tagged = result.feed(a.feedUrl)!!
        assertEquals("1", tagged.folderId)
        assertEquals("Newsletters", tagged.title)
        // Its own name: a refresh keeps it.
        assertTrue(tagged.renamed)
        assertEquals(listOf("Tech"), tagged.tags)
        assertNull(result.feed(b.feedUrl)!!.folderId)
        // Nothing to do: the same library.
        assertSame(result, NewsletterAddresses.reconcile(result, listOf(a, b), "Nieuwsbrieven"))
    }

    @Test
    fun `newsletter feeds of no address, or of a tag that is gone, go, and a moved one goes back`() {
        val a = address("aaaaaaaaaaaa", "1")
        val gone = address("bbbbbbbbbbbb", "gone")
        val library =
            Library(
                feeds =
                    listOf(
                        Feed(a.feedUrl, "Newsletters", folderId = "topic:news", renamed = true),
                        Feed(gone.feedUrl, "Newsletters", renamed = true),
                        Feed(feedOf("cccccccccccc"), "Made by name", folderId = "1"),
                    ),
                folders = listOf(tech, news),
            )
        val result = NewsletterAddresses.reconcile(library, listOf(a, gone), "Newsletters")
        assertEquals("1", result.feed(a.feedUrl)!!.folderId)
        assertNull(result.feed(gone.feedUrl))
        assertNull(result.feed(feedOf("cccccccccccc")))
        // News has no address yet: its feed comes once it has one.
        assertEquals(1, result.feeds.size)
    }

    @Test
    fun `removing a tag removes its newsletter feed, its other feeds stay without a tag`() {
        val newsletter = Feed(feedOf("aaaaaaaaaaaa"), "Newsletters", folderId = "1", renamed = true)
        val blog = Feed("https://example.com/feed.xml", "Blog", folderId = "1")
        val removed = Library(feeds = listOf(newsletter, blog), folders = listOf(tech)).removeFolder("1")
        assertEquals(listOf(blog.copy(folderId = null)), removed.feeds)
    }

    @Test
    fun `the saved newsletters of a tag, whose emails go with it`() {
        val letters = Feed(feedOf("aaaaaaaaaaaa"), "Newsletters", folderId = "1", renamed = true)
        val others = Feed(feedOf("bbbbbbbbbbbb"), "Newsletters", folderId = "topic:news", renamed = true)
        val blog = Feed("https://example.com/feed.xml", "Blog", folderId = "1")
        fun article(feed: Feed, id: String) = Article(author = null, feedUrl = feed.url, id = id, title = id, link = "https://example.com/$id", html = "<p>$id</p>", publishedAt = 1, fetchedAt = 1)
        val articles = listOf(article(letters, "saved"), article(letters, "unsaved"), article(others, "elsewhere"), article(blog, "post"))
        var library = Library(feeds = listOf(letters, others, blog), folders = listOf(tech, news), articles = articles)
        for (one in articles) if (one.id != "unsaved") library = Saved.save(library, one.link!!, one.title, 1).first
        // Saved on another device: its email isn't in the feed here yet.
        val email = "https://in.example/newsletters/aaaaaaaaaaaa/e/${"1".repeat(16)}/${"2".repeat(32)}"
        library = Saved.save(library, email, "There", 1).first
        library = Saved.save(library, email.replace("aaaaaaaaaaaa", "bbbbbbbbbbbb"), "Of another tag", 1).first
        val saved = NewsletterAddresses.savedIn(library, "1")
        assertEquals(setOf("https://example.com/saved" to "<p>saved</p>", email to null), saved.map { it.url to it.html }.toSet())
        assertEquals(saved.map { it.key }.toSet(), library.items.filter { i -> saved.any { it.url == i.url } }.map { it.key }.toSet())
    }

    @Test
    fun `a tag removed on another device takes the emails here of what was saved along`() {
        val feed = "https://in.example/newsletters/aaaaaaaaaaaa/${"0".repeat(32)}"
        var library = Library(folders = listOf(tech), feeds = listOf(Feed(url = feed, title = "Newsletters", folderId = "1")))
        library = library.copy(articles = listOf(Article(author = null, feedUrl = feed, id = "1", title = "x", link = "https://example.com/saved", html = "<p>saved</p>", publishedAt = 1, fetchedAt = 1)))
        library = Saved.save(library, "https://example.com/saved", "x", 1).first
        assertEquals(listOf("<p>saved</p>"), NewsletterAddresses.savedInGone(library, emptySet()).map { it.html })
        assertEquals(emptyList<String?>(), NewsletterAddresses.savedInGone(library, setOf(feed)).map { it.html })
        val day = 24 * 60 * 60 * 1000L
        assertEquals(listOf("<p>saved</p>"), NewsletterAddresses.savedLately(library, day).map { it.html })
        assertEquals(emptyList<String?>(), NewsletterAddresses.savedLately(library, 5 * day).map { it.html })
    }

    @Test
    fun `a long email that is here in part is loaded whole, while it is still there`() =
        runBlocking {
            fun kept(html: String?) = NewsletterAddresses.Kept("k", "https://example.com/", html)
            val part = "x".repeat(Library.MAX_HTML_LENGTH)
            assertEquals("short", NewsletterAddresses.wholeText(kept("short")) { error("not loaded") })
            assertEquals("whole", NewsletterAddresses.wholeText(kept(part)) { "<body>whole</body>" })
            assertEquals(part, NewsletterAddresses.wholeText(kept(part)) { throw FetchException(FetchError.NotFound) })
            assertNull(NewsletterAddresses.wholeText(kept(null)) { throw FetchException(FetchError.NotFound) })
            // Emptied to fit in a backup: not a text, so the account is still asked.
            assertNull(NewsletterAddresses.wholeText(kept("")) { throw FetchException(FetchError.NotFound) })
        }

    @Test
    fun `a newsletter's page gives the whole email`() {
        assertEquals("<table><tr><td>Hi</td></tr></table>", NewsletterAddresses.emailIn("<!doctype html><html><head><title>x</title></head><body><table><tr><td>Hi</td></tr></table></body></html>"))
        assertNull(NewsletterAddresses.emailIn("<html><body></body></html>"))
    }

    @Test
    fun `Newsletter feeds lists every tag in its order, then No tag, each with its address`() {
        val a = address("aaaaaaaaaaaa", "topic:news")
        val rows = NewsletterAddresses.rows(listOf(tech, news), listOf(a))
        assertEquals(listOf("1", "topic:news", null), rows.map { it.topic?.id })
        assertEquals(listOf(null, "aaaaaaaaaaaa", null), rows.map { it.address?.code })
    }

    @Test
    fun pickForIsTheFeedsTagElseNoTag() {
        val feeds = listOf(Feed(url = "https://in.example/newsletters/aaaaaaaaaaaa/t", title = "Newsletters", folderId = "topic:news"), Feed(url = "https://in.example/newsletters/bbbbbbbbbbbb/t", title = "Newsletters"))
        assertEquals("topic:news", NewsletterAddresses.pickFor(feeds, feeds[0].url))
        assertEquals(NewsletterAddresses.NO_TAG, NewsletterAddresses.pickFor(feeds, feeds[1].url))
        assertEquals(NewsletterAddresses.NO_TAG, NewsletterAddresses.pickFor(feeds, "https://gone.example/feed"))
    }

    @Test
    fun chosenTagIsThePickWhileItIsATagElseTheFirstTag() {
        val tags = listOf(tech, news)
        assertEquals("1", NewsletterAddresses.chosenTag(tags, null))
        assertEquals("topic:news", NewsletterAddresses.chosenTag(tags, "topic:news"))
        assertNull(NewsletterAddresses.chosenTag(tags, NewsletterAddresses.NO_TAG))
        // A tag removed meanwhile: back to the first.
        assertEquals("1", NewsletterAddresses.chosenTag(tags, "gone"))
        // No tags at all: No tag.
        assertNull(NewsletterAddresses.chosenTag(emptyList(), null))
    }

    @Test
    fun activityCountsTheFeedsArticlesAndFindsTheNewest() {
        fun article(
            feed: String,
            id: String,
            published: Long?,
            fetched: Long,
        ) = Article(feedUrl = feed, id = id, title = id, link = null, author = null, html = "", publishedAt = published, fetchedAt = fetched)
        val url = "https://feeds.example/newsletters/aaaaaaaaaaaa/0123456789abcdef0123456789abcdef"
        val articles =
            listOf(
                article(url, "a", published = 100, fetched = 500),
                article(url, "b", published = null, fetched = 300),
                article("https://other.example/feed", "c", published = 900, fetched = 900),
            )
        assertEquals(NewsletterActivity(2, 300), NewsletterAddresses.activity(articles, url))
        assertEquals(NewsletterActivity(0, null), NewsletterAddresses.activity(articles, "https://none.example/feed"))
    }

    @Test
    fun `a newsletter shows its sender and the icon of the sender's website`() {
        val newsletters = Feed(url = feedOf("k7q2m9abcdef"), title = "Newsletters", folderId = "1")
        fun article(
            author: String?,
            authorUrl: String?,
        ) = Article(newsletters.url, "1", "Issue", null, author, "", null, 0, authorUrl = authorUrl)

        assertEquals(
            Feed(url = "https://weekly.example", title = "The Weekly", iconUrl = "https://weekly.example/favicon.ico", folderId = "1"),
            NewsletterAddresses.sender(newsletters, article("The Weekly", "https://Weekly.example/")),
        )
        // Without the sender's website (older emails): the name, with the envelope of the feed.
        assertEquals(newsletters.copy(title = "The Weekly"), NewsletterAddresses.sender(newsletters, article("The Weekly", null)))
        assertEquals(newsletters.copy(title = "The Weekly"), NewsletterAddresses.sender(newsletters, article("The Weekly", "http://weekly.example")))
        assertEquals(newsletters.copy(title = "The Weekly"), NewsletterAddresses.sender(newsletters, article("The Weekly", "https://weekly.example/path")))
        // No sender, or not a newsletter feed: the feed as it is.
        assertNull(NewsletterAddresses.sender(newsletters, article(" ", "https://weekly.example")))
        assertNull(NewsletterAddresses.sender(null, article("The Weekly", "https://weekly.example")))
        val blog = Feed(url = "https://blog.example/feed.xml", title = "Blog")
        assertNull(NewsletterAddresses.sender(blog, Article(blog.url, "1", "Post", null, "Bo", "", null, 0, authorUrl = "https://bo.example")))
    }

    @Test
    fun `a newsletter with its sender's icon gets an envelope badge, nothing else does`() {
        val newsletters = Feed(url = feedOf("k7q2m9abcdef"), title = "Newsletters")
        val sender = Feed(url = "https://weekly.example", title = "The Weekly", iconUrl = "https://weekly.example/favicon.ico")
        assertTrue(NewsletterAddresses.hasEnvelopeBadge(newsletters, sender))
        // The envelope is the icon already.
        assertFalse(NewsletterAddresses.hasEnvelopeBadge(newsletters, newsletters.copy(title = "The Weekly")))
        assertFalse(NewsletterAddresses.hasEnvelopeBadge(newsletters, newsletters))
        // RSS feeds: no badge.
        val blog = Feed(url = "https://blog.example/feed.xml", title = "Blog")
        assertFalse(NewsletterAddresses.hasEnvelopeBadge(blog, blog))
        assertFalse(NewsletterAddresses.hasEnvelopeBadge(null, null))
    }

    @Test
    fun `a new address for the same tag takes the newsletters of the old one along`() {
        val next = address("bbbbbbbbbbbb", "1")
        val old = feedOf("aaaaaaaaaaaa")
        val mails = listOf("1", "2").map { Article(old, it, it, null, null, "text", 1, 1, false) }
        val library = Library(feeds = listOf(Feed(old, "Newsletters", folderId = "1", renamed = true)), folders = listOf(tech), articles = mails)
        val result = NewsletterAddresses.reconcile(library, listOf(next), "Newsletters")
        assertEquals(listOf(next.feedUrl), result.feeds.map { it.url })
        assertEquals(listOf(next.feedUrl to "1", next.feedUrl to "2"), result.articles.map { it.feedUrl to it.id })
    }
}
