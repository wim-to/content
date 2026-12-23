package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import to.wim.content.data.Library

class PageInfoTest {
    @Test
    fun `reads the page's title, description and picture, Open Graph first`() {
        val info =
            PageInfo.parse(
                """<html><head><title>Plain title</title>
                <meta property="og:title" content=" Shared title ">
                <meta name="description" content="What it is about">
                <meta property="og:image" content="/img/p.jpg"></head><body></body></html>""",
                "https://example.com/a/b",
            )
        assertEquals("Shared title", info.title)
        assertEquals("What it is about", info.description)
        assertEquals("https://example.com/img/p.jpg", info.imageUrl)
    }

    @Test
    fun `takes the next picture when the first is empty, also written the other way round`() {
        val info = PageInfo.parse("""<meta property="og:image" content=""><meta property="twitter:image" content="/t.jpg">""", "https://example.com/a")
        assertEquals("https://example.com/t.jpg", info.imageUrl)
    }

    @Test
    fun `falls back to the page title, and keeps only https pictures`() {
        val info = PageInfo.parse("""<title>Only a title</title><meta property="og:image" content="http://example.com/p.jpg">""", "http://example.com/")
        assertEquals("Only a title", info.title)
        assertNull(info.description)
        assertNull(info.imageUrl)
        assertNull(PageInfo.parse("", "https://example.com/").title)
    }

    @Test
    fun `a title or address of megabytes is cut or left out`() {
        val long = "x".repeat(3_000_000)
        val info = PageInfo.parse("""<meta property="og:title" content="$long"><meta property="og:image" content="https://example.com/$long">""", "https://example.com/")
        assertTrue(info.title!!.length <= Library.MAX_NAME_LENGTH)
        assertNull(info.imageUrl)
    }
}
