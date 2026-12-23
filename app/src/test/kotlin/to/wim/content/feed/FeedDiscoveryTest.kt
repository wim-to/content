package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FeedDiscoveryTest {
    @Test
    fun `adds https to bare addresses and upgrades http and feed links`() {
        assertEquals("https://example.com", FeedDiscovery.normalizeUrl("example.com"))
        assertEquals("https://example.com/feed", FeedDiscovery.normalizeUrl("  http://example.com/feed "))
        assertEquals("https://example.com/rss", FeedDiscovery.normalizeUrl("feed://example.com/rss"))
        assertEquals("https://example.com/rss", FeedDiscovery.normalizeUrl("feed:https://example.com/rss"))
        assertEquals("https://Example.com/a?b=c", FeedDiscovery.normalizeUrl("HTTPS://Example.com/a?b=c"))
    }

    @Test
    fun `rejects what can't be a web address`() {
        assertNull(FeedDiscovery.normalizeUrl(""))
        assertNull(FeedDiscovery.normalizeUrl("hello world"))
        assertNull(FeedDiscovery.normalizeUrl("notahost"))
        assertNull(FeedDiscovery.normalizeUrl("ftp://example.com/feed"))
        assertNull(FeedDiscovery.normalizeUrl("javascript:alert(1)"))
    }

    @Test
    fun `finds feeds announced in a page head`() {
        val html =
            """
            <html><head>
              <link rel="stylesheet" href="/style.css">
              <link rel="alternate" type="application/rss+xml" title="RSS" href="/feed.xml">
              <LINK REL='alternate' TYPE='application/atom+xml' HREF='https://example.com/atom?a=1&amp;b=2'>
              <link rel="alternate" hreflang="nl" href="/nl/">
              <link rel="alternate" type="application/rss+xml" href="/feed.xml">
            </head></html>
            """.trimIndent()
        assertEquals(
            listOf("https://example.com/feed.xml", "https://example.com/atom?a=1&b=2"),
            FeedDiscovery.findFeedLinks(html, "https://example.com/blog/"),
        )
    }

    @Test
    fun `common feed paths are on the site root`() {
        assertEquals("https://example.com/feed", FeedDiscovery.commonFeedUrls("https://example.com/blog/post?x=1").first())
    }

    @Test
    fun `any Substack link stands for its publication`() {
        val burkeman = "https://oliverburkeman.substack.com/"
        assertEquals(burkeman, FeedDiscovery.substackPublication("https://substack.com/@oliverburkeman/note/c-372342871?r=56ok7v"))
        assertEquals(burkeman, FeedDiscovery.substackPublication("https://substack.com/@OliverBurkeman"))
        assertEquals(burkeman, FeedDiscovery.substackPublication("https://open.substack.com/pub/oliverburkeman/p/some-post?r=1"))
        assertEquals(burkeman, FeedDiscovery.substackPublication("https://oliverburkeman.substack.com/p/some-post?utm_source=share"))
        // Not a publication: Substack's own pages, and other sites (a publication on its own domain is found as it is).
        assertNull(FeedDiscovery.substackPublication("https://substack.com/home/post/p-123"))
        assertNull(FeedDiscovery.substackPublication("https://substack.com/"))
        assertNull(FeedDiscovery.substackPublication("https://example.com/@someone"))
        assertNull(FeedDiscovery.substackPublication("https://notsubstack.com/@someone"))
    }

    @Test
    fun `addresses browsers open work here too`() {
        assertEquals("https://xn--bcher-kva.example/feed", FeedDiscovery.normalizeUrl("bücher.example/feed"))
        assertEquals("https://my_blog.example.com/rss", FeedDiscovery.normalizeUrl("my_blog.example.com/rss"))
        assertEquals("https://example.com/caf%C3%A9?q=a%7Cb&c=[1]", FeedDiscovery.normalizeUrl("https://example.com/café?q=a|b&c=[1]"))
        // What is encoded stays; a loose % becomes one.
        assertEquals("https://example.com/%C3%A9/100%25", FeedDiscovery.normalizeUrl("https://example.com/%C3%A9/100%"))
        assertEquals("https://me:pw@example.com:8443/feed#a%23b", FeedDiscovery.normalizeUrl("https://me:pw@example.com:8443/feed#a#b"))
        assertEquals("https://example.com/%F0%9F%93%B0", FeedDiscovery.normalizeUrl("example.com/📰"))
    }

    @Test
    fun `an address that hides another host is refused`() {
        assertNull(FeedDiscovery.normalizeUrl("https://example.com\\@evil.example/"))
        assertNull(FeedDiscovery.normalizeUrl("https://exa mple.com/"))
        assertNull(FeedDiscovery.normalizeUrl("https://[::1]/feed"))
        // Java would make this strasse.example, another site than the browser opens.
        assertNull(FeedDiscovery.normalizeUrl("https://stra\u00DFe.example/feed"))
        assertNull(FeedDiscovery.normalizeUrl("https:///feed"))
    }

    @Test
    fun `links are followed as browsers do`() {
        assertEquals("https://example.com/blog/feed?page=2", FeedDiscovery.resolve("https://example.com/blog/feed?page=1", "?page=2"))
        assertEquals("https://example.com/my%20feed.xml", FeedDiscovery.resolve("https://example.com/blog", "/my feed.xml"))
        assertEquals("https://my_blog.example.com/feed", FeedDiscovery.resolve("https://my_blog.example.com/a/b", "/feed"))
    }

    /** testdata/feed-addresses.txt holds for both apps: the web app's test/feedAddresses.test.ts reads it too. */
    @Test
    fun `knows the same feed by its address as the web app does`() {
        val lines = java.io.File("../testdata/feed-addresses.txt").readLines().filterNot { it.startsWith("#") || it.isBlank() }
        assertTrue(lines.size > 10)
        for (line in lines) {
            val (one, two, expected) = line.split(" | ")
            assertEquals(line, expected, if (FeedDiscovery.feedKey(one) == FeedDiscovery.feedKey(two)) "same" else "other")
        }
        assertEquals("https://example.com/", FeedDiscovery.feedAddress("https://Example.com"))
    }
    @Test
    fun `reads link tags as browsers do`() {
        val page =
            """
            <!-- <link rel="alternate" type="application/rss+xml" href="/old"> -->
            <link title="News > Today" rel="alternate" type="application/rss+xml" href="/feed">
            """.trimIndent()
        val tag = FeedDiscovery.linkTags(page).single()
        assertEquals("/feed", tag["href"])
        assertEquals("News > Today", tag["title"])
        val scripts = """<!--><script>a = "<!--"; b = '<link rel="alternate" href="/no">'</script ><link href="/yes"><!-- <script> --><link href="/too"><!-- never ends <link href="/no">"""
        assertEquals(listOf("/yes", "/too"), FeedDiscovery.linkTags(scripts).map { it["href"] })
    }
}
