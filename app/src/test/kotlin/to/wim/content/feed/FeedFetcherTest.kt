package to.wim.content.feed

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.InputStream

class FeedFetcherTest {
    @Test
    fun `a page is read whole`() {
        val page = ByteArray(40_000) { it.toByte() }
        assertArrayEquals(page, FeedFetcher.readAll(ByteArrayInputStream(page)))
    }

    @Test
    fun `a page that trickles in without end is given up`() {
        var now = 0L
        val trickle =
            object : InputStream() {
                override fun read(): Int {
                    now += 10_000
                    return 'x'.code
                }

                override fun read(
                    b: ByteArray,
                    off: Int,
                    len: Int,
                ): Int {
                    b[off] = read().toByte()
                    return 1
                }
            }
        val error = assertThrows(FetchException::class.java) { FeedFetcher.readAll(trickle, nowMs = { now }) }
        assertEquals(FetchError.Offline, error.error)
        assertEquals(FeedFetcher.MAX_READ_MS + 10_000, now)
    }
}
