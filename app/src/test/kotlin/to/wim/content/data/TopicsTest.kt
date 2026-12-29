package to.wim.content.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

class TopicsTest {
    private fun saved(
        key: String,
        vararg tags: String,
    ) = Item(
        key = key,
        url = "https://$key",
        title = key,
        createdAt = 1L,
        readingList = ReadingListEntry(ReadingState.ToRead, 1L),
        tags = tags.toList(),
    )

    private val library =
        Library(
            feeds = listOf(Feed("https://a/feed", "A", folderId = "f1"), Feed("https://b/feed", "B", folderId = "f2"), Feed("https://c/feed", "C")),
            folders = listOf(Folder("f1", "Tech", "computer"), Folder("f2", "News", "newspaper")),
            items = listOf(saved("x.example/1", "tech", "Recipes"), saved("x.example/2", "News"), saved("x.example/3", "recipes")),
        ).feedFoldersToTags()

    @Test
    fun `a new feed starts on the topic that is looked at, also by its chip`() {
        val library = Library(folders = listOf(Folder("t1", "Tech"), Folder("t2", "News")))
        assertEquals("t2", library.topicOf(FeedSelection.InFolder("t2")))
        assertEquals("t1", library.topicOf(FeedSelection.Tagged("tech")))
        assertEquals(null, library.topicOf(FeedSelection.Tagged("Own")))
        assertEquals(null, library.topicOf(FeedSelection.All))
    }

    @Test
    fun `every tag has its topic, made the same on every device`() {
        val settled = library.topicsForTags()
        // Tech and News have one already (case ignored); Recipes gets one at the end, once.
        assertEquals(listOf("Tech", "News", "Recipes"), settled.folders.map { it.title })
        assertEquals(Folder("topic:recipes", "Recipes"), settled.folders.last())
        assertEquals("topic:recipes", topicIdFor(" RECIPES "))
        assertSame(settled, settled.topicsForTags())
    }

    @Test
    fun `topics with the same name become one, with the feeds of both`() {
        val twice = library.copy(folders = library.folders + Folder("f3", "tech", "star"), feeds = library.feeds + Feed("https://d/feed", "D", folderId = "f3"))
        val joined = twice.topicsForTags()
        assertEquals(listOf("f1", "f2", "topic:recipes"), joined.folders.map { it.id })
        assertEquals("f1", joined.feed("https://d/feed")!!.folderId)
    }

    @Test
    fun `two devices that joined the same topics in another order keep the same one`() {
        val one = Folder("a1", "Work")
        val two = Folder("b2", "work")
        val here = Library(folders = listOf(two, Folder("n", "News"), one)).topicsForTags()
        val there = Library(folders = listOf(one, two, Folder("n", "News"))).topicsForTags()
        assertEquals(listOf("a1", "n"), here.folders.map { it.id })
        assertEquals(listOf("a1", "n"), there.folders.map { it.id })
    }

    @Test
    fun `adding a topic never makes a second one with the same name`() {
        assertSame(library, library.addTopic("new", " news "))
        assertSame(library, library.addTopic("new", "  "))
        val added = library.addTopic("new", " Sports ", "sports-soccer")
        assertEquals(Folder("new", "Sports", "sports-soccer"), added.folders.last())
        assertEquals("f2", library.topicNamed("NEWS")!!.id)
        assertNull(library.topicNamed("Sports"))
    }

    @Test
    fun `renaming a topic renames it on its feeds and saved articles`() {
        val renamed = library.topicsForTags().renameTopic("f1", "Technology", "memory")
        assertEquals(Folder("f1", "Technology", "memory"), renamed.folder("f1"))
        assertEquals(listOf("Technology"), renamed.feed("https://a/feed")!!.tags)
        assertEquals(listOf("Technology", "Recipes"), renamed.item("x.example/1")!!.tags)
        // A blank name changes nothing.
        assertSame(library, library.renameTopic("f1", " ", "memory"))
        // Only the name, or only the icon: the other stays as it is.
        assertEquals("Technology" to "star", renamed.renameTopic("f1", null, "star").folder("f1")!!.let { it.title to it.icon })
        assertEquals("Tech" to "memory", renamed.renameTopic("f1", "Tech", null).folder("f1")!!.let { it.title to it.icon })
    }

    @Test
    fun `a tag can't take another tag's name, so tags are never merged`() {
        val settled = library.topicsForTags()
        assertSame(settled, settled.renameTopic("topic:recipes", " news ", "restaurant"))
        assertSame(settled, settled.renameTopic("f1", "News", "computer"))
        assertTrue(settled.folders.nameTaken("f1", " news "))
        assertFalse(settled.folders.nameTaken("f2", "News"))
        assertTrue(settled.folders.nameTaken(null, "TECH"))
        assertFalse(settled.folders.nameTaken(null, "Sports"))
    }

    @Test
    fun `removing a topic keeps its feeds and saved articles, without it`() {
        val removed = library.topicsForTags().removeTopic("f1")
        assertEquals(listOf("f2", "topic:recipes"), removed.folders.map { it.id })
        assertNull(removed.feed("https://a/feed")!!.folderId)
        assertEquals(emptyList<String>(), removed.feed("https://a/feed")!!.tags)
        assertEquals(listOf("Recipes"), removed.item("x.example/1")!!.tags)
        assertEquals(3, removed.items.size)
    }

    @Test
    fun `counts feeds and saved articles per topic, and orders names like the topics`() {
        val settled = library.topicsForTags()
        assertEquals(
            mapOf("f1" to TopicCount(1, 1, 1), "f2" to TopicCount(1, 1, 1), "topic:recipes" to TopicCount(0, 2, 2)),
            settled.topicCounts(),
        )
        assertEquals(listOf("tech", "News", "recipes", "Zoo"), settled.inTopicOrder(listOf("Zoo", "recipes", "News", "tech")))
        assertEquals(listOf("Tech", "News", "Recipes"), settled.topicNames())
        assertEquals("computer", settled.topicIcons()["tech"])
    }

    @Test
    fun `saving a feed article gives it the feed's topic`() {
        val article = Article("https://a/feed", "1", "Post", "https://a.example/post", null, "", null, 0L)
        val withArticle = library.topicsForTags().copy(articles = listOf(article))
        val (saved, item) = withArticle.addToReadingList("https://a.example/post", "Post", 5L)
        val tagged = saved.tagWithFeedFolder(item!!.key)
        // In the topic's spelling of a tag already in use ("tech" on another article).
        assertEquals(listOf("tech"), tagged.item(item.key)!!.tags)
    }

    @Test
    fun `Feeds' places are the topics with feeds, and Back goes up a level`() {
        val settled = library.topicsForTags()
        assertEquals(listOf("f1", "f2"), feedTopics(settled.feeds, settled.folders).map { it.id })
        // From a feed to its topic, from a topic to All, from All nowhere (the app closes).
        assertEquals(FeedSelection.InFolder("f1"), FeedSelection.Single("https://a/feed").up(settled.feeds))
        assertEquals(FeedSelection.All, FeedSelection.Single("https://c/feed").up(settled.feeds))
        assertEquals(FeedSelection.All, FeedSelection.InFolder("f1").up(settled.feeds))
        assertNull(FeedSelection.All.up(settled.feeds))
    }

    @Test
    fun `reorders topics, and one topic's feeds without moving the others`() {
        val settled = library.topicsForTags()
        assertEquals(listOf("topic:recipes", "f1", "f2"), settled.reorderTopics(listOf("topic:recipes", "f1")).folders.map { it.id })
        assertSame(settled, settled.reorderTopics(listOf("f1", "f2", "topic:recipes")))
        val more = settled.copy(feeds = settled.feeds + Feed("https://d/feed", "D", folderId = "f1"))
        // a(f1), b(f2), c(none), d(f1): f1's feeds swap places, b and c stay where they are.
        val swapped = more.reorderFeedsIn("f1", listOf("https://d/feed", "https://a/feed"))
        assertEquals(listOf("https://d/feed", "https://b/feed", "https://c/feed", "https://a/feed"), swapped.feeds.map { it.url })
        assertSame(more, more.reorderFeedsIn("f1", listOf("https://a/feed", "https://d/feed")))
    }

    @Test
    fun `a feed dragged into another topic moves there, in the place it was dropped`() {
        val settled = library.topicsForTags()
        // a(f1), b(f2), c(none): a dropped before b in f2.
        val moved = settled.moveFeedInto("https://a/feed", "f2", listOf("https://a/feed", "https://b/feed"))
        assertEquals("f2", moved.feed("https://a/feed")!!.folderId)
        assertEquals(listOf("https://a/feed", "https://b/feed"), moved.feeds.filter { it.folderId == "f2" }.map { it.url })
        // Out of every topic.
        val loose = settled.moveFeedInto("https://b/feed", null, listOf("https://c/feed", "https://b/feed"))
        assertNull(loose.feed("https://b/feed")!!.folderId)
        assertEquals(listOf("https://c/feed", "https://b/feed"), loose.feeds.filter { it.folderId == null }.map { it.url })
    }

    @Test
    fun `Feeds' chips leave out topics with nothing in the tab shown, except the one chosen`() {
        val article = { feed: String, id: String, read: Boolean -> Article(feed, id, id, null, null, "", null, 0L, read = read) }
        val withArticles = library.topicsForTags().copy(articles = listOf(article("https://a/feed", "1", false), article("https://b/feed", "2", true)))
        // Tech has an unread article; News only a read one.
        assertEquals(listOf("Tech"), withArticles.feedChips(FeedTab.Unread, chosen = null))
        assertEquals(listOf("News", "Tech"), withArticles.feedChips(FeedTab.All, chosen = null).sorted())
        // The chosen one stays, so it doesn't disappear under your finger.
        assertEquals(listOf("Tech", "News"), withArticles.feedChips(FeedTab.Unread, chosen = "news"))
    }

    @Test
    fun `Feeds' feed chips are the feeds with articles in the tab shown`() {
        val article = { feed: String, id: String, read: Boolean -> Article(feed, id, id, null, null, "", null, 0L, read = read) }
        val lib = library.copy(articles = listOf(article("https://a/feed", "1", false), article("https://b/feed", "2", true)))
        assertEquals(setOf("https://a/feed"), lib.feedsWithArticles(FeedTab.Unread))
        assertEquals(setOf("https://a/feed", "https://b/feed"), lib.feedsWithArticles(FeedTab.All))
    }

    @Test
    fun `Saved's chips leave out topics and Liked with nothing in the state shown, except the chosen ones`() {
        val archived = saved("x.example/9", "Old").copy(readingList = ReadingListEntry(ReadingState.Archived, 1L), liked = true)
        val lib = library.copy(items = library.items + archived).topicsForTags()
        assertEquals(listOf("tech", "News", "Recipes"), Saved.chipTags(lib, SavedFilter(SavedTab.ToRead)))
        assertEquals(listOf("Old"), Saved.chipTags(lib, SavedFilter(SavedTab.Archive)))
        assertEquals(listOf("tech", "Old"), Saved.chipTags(lib, SavedFilter(SavedTab.Archive, tags = setOf("tech"))))
        assertFalse(Saved.showsLiked(lib, SavedFilter(SavedTab.ToRead)))
        assertTrue(Saved.showsLiked(lib, SavedFilter(SavedTab.Archive)))
        assertTrue(Saved.showsLiked(lib, SavedFilter(SavedTab.ToRead, likedOnly = true)))
    }

    @Test
    fun `the Add feed sheet's topic is none once it is gone`() {
        assertEquals("f1", chosenTopic("f1", library.folders))
        assertNull(chosenTopic("gone", library.folders))
        assertNull(chosenTopic(null, library.folders))
    }

    @Test
    fun `articles follow a tag removed or renamed on another device`() {
        val lib = Library(items = listOf(saved("x.example/1", "work", "Home")))
        val work = mapOf("a" to "Work")
        assertEquals(listOf("Home"), lib.followTopics(work, emptyMap()).items[0].tags)
        assertEquals(listOf("Job", "Home"), lib.followTopics(work, mapOf("a" to "Job")).items[0].tags)
        // Still a tag, or never one of the account's: it stays.
        assertSame(lib, lib.followTopics(work, mapOf("b" to "work")))
        assertSame(lib, lib.followTopics(mapOf("c" to "News"), emptyMap()))
    }

    @Test
    fun `an item with nothing but a tag goes with it when it is removed on another device`() {
        val only = saved("x.example/2", "work").copy(readingList = null)
        val lib = Library(items = listOf(only, only.copy(key = "x.example/3", liked = true)))
        assertEquals(listOf("x.example/3"), lib.followTopics(mapOf("a" to "Work"), emptyMap()).items.map { it.key })
    }

    @Test
    fun `a tag with the first name of a renamed tag gets an id of its own`() {
        val lib = Library(folders = listOf(Folder(topicIdFor("Work"), "Job")), items = listOf(saved("x.example/1", "Work"))).topicsForTags()
        assertEquals(listOf("topic:work" to "Job", "topic:work~2" to "Work"), lib.folders.map { it.id to it.title })
    }
}
