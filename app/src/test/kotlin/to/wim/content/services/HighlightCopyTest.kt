package to.wim.content.services

import to.wim.content.data.Highlight
import to.wim.content.data.Library
import to.wim.content.data.addToReadingList
import to.wim.content.data.changeItem
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HighlightCopyTest {
    /** Highlights at a service in memory, with a limit on how many it makes. */
    private class FakeHighlights(
        var limit: Int = Int.MAX_VALUE,
    ) : HighlightService {
        val have = LinkedHashMap<String, RemoteHighlight>()
        var made = 0
        var listed = 0
        var fail: ServiceProblem? = null
        var onList: () -> Unit = {}

        override suspend fun highlights(remoteId: String): List<RemoteHighlight> {
            listed++
            onList()
            return have.values.toList()
        }

        override suspend fun addHighlight(
            remoteId: String,
            text: String,
            note: String,
            position: Int,
        ): RemoteHighlight {
            fail?.let { throw ServiceException(it) }
            if (text == "Bad") throw ServiceException(ServiceProblem.Invalid)
            if (made >= limit) throw ServiceException(ServiceProblem.LimitReached)
            made++
            val h = RemoteHighlight("r$made", text, note, position)
            have[h.remoteId] = h
            return h
        }

        override suspend fun removeHighlight(highlightId: String) {
            have.remove(highlightId)
        }
    }

    private fun h(
        id: String,
        quote: String,
        note: String = "",
        at: Long = 0,
    ) = Highlight(id = id, quote = quote, note = note, createdAt = at)

    private suspend fun FakeHighlights.sync(
        highlights: List<Highlight>,
        links: Map<String, HighlightLink>,
        now: Long = 0,
        look: Boolean = false,
    ) = HighlightCopy.sync(this, "instapaper", "1", highlights, links, now, look)

    @Test
    fun `copies new highlights and links them`() =
        runBlocking {
            val service = FakeHighlights()
            val all = listOf(h("a", "One"), h("b", "Two", "note", 1))
            val synced = service.sync(all, emptyMap())
            assertNull(synced.problem)
            assertEquals(setOf("One", "Two"), service.have.values.map { it.text }.toSet())
            assertEquals("note", service.have.values.first { it.text == "Two" }.note)
            assertEquals(all, synced.highlights)
            assertFalse(HighlightCopy.pending(all, synced.links, 0))
        }

    @Test
    fun `nothing to send costs no call unless asked to look`() =
        runBlocking {
            val links = mapOf("a" to HighlightLink("r1", ""))
            assertFalse(HighlightCopy.pending(listOf(h("a", "One")), links, 0))
            assertTrue(HighlightCopy.pending(listOf(h("a", "One", "changed")), links, 0))
            assertTrue(HighlightCopy.pending(emptyList(), links, 0))
            assertTrue(HighlightCopy.pending(listOf(h("b", "Two")), emptyMap(), 0))
            val service = FakeHighlights()
            service.have["r1"] = RemoteHighlight("r1", "One")
            service.sync(listOf(h("a", "One")), links)
            assertEquals(0, service.listed)
            service.sync(listOf(h("a", "One")), links, look = true)
            assertEquals(1, service.listed)
        }

    @Test
    fun `a passage already there is not copied twice`() =
        runBlocking {
            val service = FakeHighlights()
            service.have["x"] = RemoteHighlight("x", "It’s here", "")
            val synced = service.sync(listOf(h("a", "It's here")), emptyMap())
            assertEquals(0, service.made)
            assertEquals("x", synced.links["a"]?.remoteId)
        }

    @Test
    fun `a highlight made there comes in`() =
        runBlocking {
            val service = FakeHighlights()
            service.have["r9"] = RemoteHighlight("r9", " A passage ", "Their note", position = 2, createdAt = 5000)
            val synced = service.sync(emptyList(), emptyMap(), look = true)
            assertEquals(listOf(Highlight(id = "instapaper-r9", quote = "A passage", occurrence = 2, note = "Their note", createdAt = 5000)), synced.highlights)
            assertEquals(HighlightLink("r9", "Their note"), synced.links["instapaper-r9"])
            // Nothing sent back.
            assertEquals(0, service.made)
            assertFalse(HighlightCopy.pending(synced.highlights, synced.links, 0))
        }

    @Test
    fun `a highlight deleted there is deleted here`() =
        runBlocking {
            val service = FakeHighlights()
            val first = service.sync(listOf(h("a", "One"), h("b", "Two")), emptyMap())
            service.have.remove(first.links.getValue("a").remoteId)
            val second = service.sync(first.highlights, first.links, look = true)
            assertEquals(listOf("b"), second.highlights.map { it.id })
            assertNull(second.links["a"])
            assertEquals(1, service.have.size)
        }

    @Test
    fun `a note changed there comes in, unless it changed here too`() =
        runBlocking {
            val service = FakeHighlights()
            val first = service.sync(listOf(h("a", "One", "old")), emptyMap())
            val remoteId = first.links.getValue("a").remoteId!!
            service.have[remoteId] = service.have.getValue(remoteId).copy(note = "theirs")
            val taken = service.sync(first.highlights, first.links, look = true)
            assertEquals("theirs", taken.highlights.single().note)
            assertEquals(1, service.made)
            // Changed on both sides: this one goes there.
            service.have[remoteId] = service.have.getValue(remoteId).copy(note = "theirs again")
            val both = service.sync(listOf(h("a", "One", "mine")), taken.links, look = true)
            assertEquals("mine", both.highlights.single().note)
            assertEquals("mine", service.have.values.single().note)
        }

    @Test
    fun `a changed note makes the highlight again`() =
        runBlocking {
            val service = FakeHighlights()
            val first = service.sync(listOf(h("a", "One")), emptyMap())
            val second = service.sync(listOf(h("a", "One", "new note")), first.links)
            assertEquals(1, service.have.size)
            assertEquals("new note", service.have.values.single().note)
            assertEquals("new note", second.links["a"]?.note)
        }

    @Test
    fun `a highlight deleted here is deleted there`() =
        runBlocking {
            val service = FakeHighlights()
            val first = service.sync(listOf(h("a", "One")), emptyMap())
            val second = service.sync(emptyList(), first.links)
            assertTrue(service.have.isEmpty())
            assertTrue(second.links.isEmpty())
        }

    @Test
    fun `the limit keeps the rest and tries again a day later`() =
        runBlocking {
            val service = FakeHighlights(limit = 1)
            val all = listOf(h("a", "One", at = 1), h("b", "Two", at = 2), h("c", "Three", at = 3))
            val synced = service.sync(all, emptyMap(), now = 1000)
            assertNull(synced.problem)
            assertEquals(setOf("b", "c"), HighlightCopy.notCopied(synced.links))
            // Refused on a device whose clock is months ahead: it doesn't wait until then.
            assertTrue(HighlightCopy.pending(all, synced.links, 1000 - 90 * HighlightCopy.RETRY_MS))
            assertFalse(HighlightCopy.pending(all, synced.links, 1000 + HighlightCopy.RETRY_MS - 1))
            assertTrue(HighlightCopy.pending(all, synced.links, 1000 + HighlightCopy.RETRY_MS))
            service.limit = 3
            val later = service.sync(all, synced.links, now = 1000 + HighlightCopy.RETRY_MS)
            assertTrue(HighlightCopy.notCopied(later.links).isEmpty())
            assertEquals(3, service.have.size)
        }

    @Test
    fun `a passage the service refuses doesn't keep the others from going`() =
        runBlocking {
            val service = FakeHighlights()
            val all = listOf(h("a", "Bad", at = 1), h("b", "Good", at = 2))
            val synced = service.sync(all, emptyMap(), now = 1000)
            assertNull(synced.problem)
            assertEquals(listOf("Good"), service.have.values.map { it.text })
            assertEquals(setOf("a"), HighlightCopy.notCopied(synced.links))
            assertTrue(HighlightCopy.pending(all, synced.links, 1000 + HighlightCopy.RETRY_MS))
        }

    @Test
    fun `another problem stops and keeps what got through`() =
        runBlocking {
            val service = FakeHighlights()
            service.fail = ServiceProblem.Offline
            val synced = service.sync(listOf(h("a", "One")), emptyMap())
            assertEquals(ServiceProblem.Offline, synced.problem)
            assertTrue(HighlightCopy.pending(listOf(h("a", "One")), synced.links, 0))
        }

    @Test
    fun `what a sync takes in lands on the highlights as they are then`() =
        runBlocking {
            val service = FakeHighlights()
            var library = Library().addToReadingList("https://a.example/1", "One", 1).first
            val key = library.items.single().key

            fun set(vararg highlights: Highlight) {
                library = library.changeItem(key) { it.copy(highlights = highlights.toList()) }
            }
            set(h("a", "One"), h("b", "Two", "old"))
            val row = RemoteEntry("1", "https://a.example/1", "One", addedAt = 1, archived = false, liked = false, tags = emptyList())
            val keeper = OwnNotes(ServiceState("0", mapOf(key to row)), { change -> change(library).also { library = it } })
            assertNull(HighlightCopy.copy(service, "instapaper", keeper, 0))
            // There: "One" deleted, the note of "Two" changed, "New" made. Here, while that is asked for: "Three".
            service.have.remove("r1")
            service.have["r2"] = service.have.getValue("r2").copy(note = "theirs")
            service.have["r9"] = RemoteHighlight("r9", "New", "", 0)
            service.onList = { set(h("a", "One"), h("b", "Two", "old"), h("c", "Three")) }
            assertNull(HighlightCopy.copy(service, "instapaper", keeper, 0, setOf(key)))
            assertEquals(listOf("Two" to "theirs", "Three" to "", "New" to ""), library.items.single().highlights.map { it.quote to it.note })
            assertEquals(setOf("Two", "Three", "New"), service.have.values.map { it.text }.toSet())
        }

    @Test
    fun `a changed note that got there before the app closed isn't doubled`() =
        runBlocking {
            val service = FakeHighlights()
            val links = service.sync(listOf(h("a", "One")), emptyMap()).links
            // The new copy was made; that wasn't written down, and the old one is still there.
            service.addHighlight("1", "One", "new", 0)
            val synced = service.sync(listOf(h("a", "One", "new")), links, look = true)
            assertEquals(listOf(h("a", "One", "new")), synced.highlights)
            assertEquals(listOf("new"), service.have.values.map { it.note })
            assertFalse(HighlightCopy.pending(synced.highlights, synced.links, 0))
        }

    @Test
    fun `links are stored and read back`() {
        val links = mapOf("item" to mapOf("a" to HighlightLink("r1", "note"), "b" to HighlightLink(note = "", refusedAt = 5L)))
        assertEquals(links, HighlightCopy.decode(HighlightCopy.encode(links)))
        assertTrue(HighlightCopy.decode("not json").isEmpty())
        assertTrue(HighlightCopy.decode(null).isEmpty())
    }

    @Test
    fun `a highlight another device sent again under a new id is followed, not deleted`() =
        runBlocking {
            val service = FakeHighlights()
            val first = HighlightCopy.sync(service, "instapaper", "1", listOf(h("a", "One")), emptyMap(), 0)
            // The other device changed the note: the copy there is made again.
            service.removeHighlight("r1")
            service.addHighlight("1", "One", "new", 0)
            val synced = HighlightCopy.sync(service, "instapaper", "1", listOf(h("a", "One")), first.links, 0, look = true)
            assertEquals(listOf(h("a", "One", "new")), synced.highlights)
            assertEquals("r2", synced.links["a"]?.remoteId)
            assertEquals(1, service.have.size)
        }

    @Test
    fun `nothing is sent again when the changed note came through the account first`() =
        runBlocking {
            val service = FakeHighlights()
            val first = HighlightCopy.sync(service, "instapaper", "1", listOf(h("a", "One")), emptyMap(), 0)
            service.removeHighlight("r1")
            service.addHighlight("1", "One", "new", 0)
            val synced = HighlightCopy.sync(service, "instapaper", "1", listOf(h("a", "One", "new")), first.links, 0, look = true)
            assertEquals("r2", synced.links["a"]?.remoteId)
            assertEquals(setOf("r2"), service.have.keys.toSet())
        }

    @Test
    fun `a highlight whose changed note could not be sent stays, here and on another device`() =
        runBlocking {
            val service = FakeHighlights(limit = 1)
            val links = service.sync(listOf(h("a", "One")), emptyMap()).links
            // The old one is deleted there first, then the month's limit is reached.
            val changed = listOf(h("a", "One", "new"))
            val failed = service.sync(changed, links)
            assertEquals(changed, failed.highlights)
            val later = 1_000L * 24 * 60 * 60 * 1000
            for (known in listOf(failed.links, links)) assertEquals(changed, service.sync(changed, known, now = later, look = true).highlights)
            service.limit = 9
            service.sync(changed, links, now = later, look = true)
            assertEquals(listOf("new"), service.have.values.map { it.note })
        }

    @Test
    fun `a second copy of a highlight here isn't taken in`() =
        runBlocking {
            val service = FakeHighlights()
            val links = service.sync(listOf(h("a", "One")), emptyMap()).links
            service.have["other"] = RemoteHighlight("other", "One", "", 0)
            val synced = service.sync(listOf(h("a", "One")), links, look = true)
            assertEquals(listOf("a"), synced.highlights.map { it.id })
            assertEquals(2, service.have.size)
        }

    @Test
    fun `the same passage with a note on both sides keeps both notes`() =
        runBlocking {
            val service = FakeHighlights()
            service.have["r"] = RemoteHighlight("r", "One", "there", 0)
            val synced = service.sync(listOf(h("a", "One", "here")), emptyMap(), look = true)
            val note = synced.highlights.single().note
            assertTrue("here" in note && "there" in note)
            assertEquals(listOf(note), service.have.values.map { it.note })
        }

    @Test
    fun `the one at the same place is linked first when the words are marked in several`() =
        runBlocking {
            val service = FakeHighlights()
            service.have["r2"] = RemoteHighlight("r2", "One", "second", 1)
            service.have["r1"] = RemoteHighlight("r1", "One", "first", 0)
            val synced = service.sync(listOf(h("a", "One"), h("b", "One").copy(occurrence = 1)), emptyMap(), look = true)
            assertEquals(listOf("first", "second"), synced.highlights.map { it.note })
        }
}
