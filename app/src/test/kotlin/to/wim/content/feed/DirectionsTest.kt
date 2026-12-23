package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Test

class DirectionsTest {
    @Test
    fun `the first letter says which way a text is written`() {
        assertEquals(true, Directions.isRightToLeft("שלום world"))
        assertEquals(true, Directions.isRightToLeft("2026: مرحبا"))
        assertEquals(true, Directions.isRightToLeft("<a href=\"https://a.example\">&quot;שלום</a>"))
        assertEquals(false, Directions.isRightToLeft("Hello שלום"))
        assertEquals(null, Directions.isRightToLeft("12:30 …"))
        assertEquals(null, Directions.isRightToLeft(""))
    }

    @Test(timeout = 2_000)
    fun `a text of nothing but brackets keeps nothing busy`() {
        for (piece in listOf("<", "&", "1")) assertEquals(null, Directions.isRightToLeft(piece.repeat(2_000_000)))
    }
}
