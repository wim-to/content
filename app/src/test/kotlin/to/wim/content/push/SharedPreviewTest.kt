package to.wim.content.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SharedPreviewTest {
    @Test
    fun `reads the preview the feed loader sends`() {
        val data = mapOf("kind" to "shared", "title" to " A story ", "intro" to "Its intro.", "image" to "https://x.be/p.jpg", "sender" to "Ann", "count" to "3")
        assertEquals(SharedPreview("A story", "Its intro.", "Ann", 3), SharedPreview.of(data))
    }

    @Test
    fun `an older feed loader sends no preview, and odd values are made safe`() {
        assertNull(SharedPreview.of(mapOf("kind" to "shared")))
        val odd = SharedPreview.of(mapOf("title" to "T", "count" to "zero"))!!
        assertEquals(1, odd.count)
        assertEquals("", odd.from)
    }

    @Test
    fun `a picture address in the message is left alone, so nothing is downloaded before a tap`() {
        val withPicture = SharedPreview.of(mapOf("title" to "T", "image" to "https://tracker.example/p.jpg", "sender" to "Ann"))
        assertEquals(SharedPreview.of(mapOf("title" to "T", "sender" to "Ann")), withPicture)
        assertEquals(false, withPicture.toString().contains("tracker.example"))
    }
}
