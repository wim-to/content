package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class FeedDatesTest {
    private val june3 = 1_212_491_130_000L // 2008-06-03T11:05:30Z

    @Test
    fun `reads RFC 822 dates in their common shapes`() {
        assertEquals(june3, FeedDates.parse("Tue, 03 Jun 2008 11:05:30 GMT"))
        assertEquals(june3, FeedDates.parse("3 Jun 2008 11:05:30 +0000"))
        assertEquals(june3, FeedDates.parse("Tue, 3 June 2008 13:05:30 +02:00"))
        assertEquals(june3, FeedDates.parse("Tue, 03 Jun 2008 07:05:30 EDT"))
        assertEquals(june3, FeedDates.parse("  Tue,  03 Jun 08 11:05:30 Z "))
        assertEquals(june3 - 30_000, FeedDates.parse("Tue, 03 Jun 2008 11:05 GMT"))
    }

    @Test
    fun `reads ISO 8601 dates`() {
        assertEquals(june3, FeedDates.parse("2008-06-03T11:05:30Z"))
        assertEquals(june3, FeedDates.parse("2008-06-03T13:05:30+02:00"))
        assertEquals(june3 + 250, FeedDates.parse("2008-06-03T11:05:30.25Z"))
        assertEquals(june3, FeedDates.parse("2008-06-03 11:05:30"))
        assertEquals(1_212_451_200_000L, FeedDates.parse("2008-06-03"))
    }

    @Test
    fun `returns null for what is not a date`() {
        assertNull(FeedDates.parse(null))
        assertNull(FeedDates.parse(""))
        assertNull(FeedDates.parse("yesterday"))
        assertNull(FeedDates.parse("Tue, 31 Feb 2008 11:05:30 GMT"))
        assertNull(FeedDates.parse("2008-13-03T11:05:30Z"))
        assertNull(FeedDates.parse("0001-01-01T00:00:00Z"))
        // An empty date in a site's database.
        assertNull(FeedDates.parse("Thu, 01 Jan 1970 00:00:00 +0000"))
        assertNull(FeedDates.parse("1970-01-01T00:00:00+01:00"))
        assertNotNull(FeedDates.parse("1969-07-20T20:17:00Z"))
        assertNull(FeedDates.parse("June 2008"))
    }

    @Test
    fun `reads a date with an unknown zone, without a time or with the month first`() {
        assertEquals(june3, FeedDates.parse("Tue, 03 Jun 2008 11:05:30 XYZ"))
        assertEquals(1_212_451_200_000L, FeedDates.parse("Tue, 3 Jun 2008"))
        assertEquals(june3, FeedDates.parse("June 3, 2008 11:05:30"))
        assertEquals(june3 + 12 * 3_600_000, FeedDates.parse("Tuesday, June 3rd, 2008, 11:05:30 PM GMT"))
        assertEquals(1_212_451_200_000L, FeedDates.parse("Jun 3, 2008 12:00 AM"))
        assertEquals(june3 + 12 * 3_600_000, FeedDates.parse("June 3, 2008, 11:05:30 p.m."))
        for (zone in listOf("+0200 (CEST)", "GMT+0200", "UTC+02:00", "GMT+2")) assertEquals(zone, june3, FeedDates.parse("Tue, 03 Jun 2008 13:05:30 $zone"))
    }
}
