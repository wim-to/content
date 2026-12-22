package to.wim.content.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ReadingPlaceTest {
    /** An article opened at [start] on a page of 1000. */
    private fun opened(start: Float) = ReadingPlace(start).apply { found() }

    private fun ReadingPlace.turn(
        scroll: Int,
        max: Int,
    ) {
        progress(scroll, max)
        pageChanges(byResize = true)
    }

    @Test
    fun `nothing is stored before the place is found`() {
        val place = ReadingPlace(0.3f)
        assertNull(place.progress(0, 200))
        assertEquals(300, place.scrollTo(1000))
        place.found()
        assertEquals(0.3f, place.progress(300, 1000))
    }

    @Test
    fun `turning the phone twice in a row keeps the part read, not the progress it opened with`() {
        val place = opened(0.3f)
        place.turn(800, 1000)
        place.turn(800, 2000)
        assertEquals(1600, place.scrollTo(2000))
    }

    @Test
    fun `leaving right after turning stores the part read`() {
        val place = opened(0.3f)
        place.turn(800, 1000)
        assertEquals(0.8f, place.progress(800, 2000))
    }

    @Test
    fun `a finished article is still finished after turning, and one at the top still at the top`() {
        val end = opened(0f)
        end.turn(4500, 4500)
        assertEquals(8000, end.scrollTo(8000))
        val top = opened(0.3f)
        top.turn(0, 4500)
        assertEquals(0, top.scrollTo(8000))
    }

    @Test
    fun `loading the full text later doesn't move the reader`() {
        val place = opened(0.3f)
        place.turn(800, 1000)
        place.found()
        place.progress(900, 1000)
        place.pageChanges(byResize = false)
        assertNull(place.scrollTo(5000))
        assertEquals(0.9f, place.progress(0, 0))
    }

    @Test
    fun `coming back to a finished article shows its end, opening it again its start`() {
        assertEquals(1000, ReadingPlace(1f, cameBack = true).scrollTo(1000))
        assertNull(ReadingPlace(1f).scrollTo(1000))
        // The stored progress may still be the old one: where the screen was scrolled to counts.
        assertNull(ReadingPlace(0f, cameBack = true).scrollTo(1000))
    }
}
