package to.wim.content.services

import to.wim.content.data.Anchors
import to.wim.content.data.Highlight
import to.wim.content.data.changeItem
import to.wim.content.data.item
import to.wim.content.sync.Json
import to.wim.content.sync.SyncException
import to.wim.content.sync.SyncRows
import kotlin.math.abs

/**
 * What became of one highlight at a service: its copy there ([remoteId]) with the note it was last
 * seen or sent with, or when the service refused it for its plan's limit ([refusedAt]).
 */
data class HighlightLink(
    val remoteId: String? = null,
    val note: String = "",
    val refusedAt: Long? = null,
)

/**
 * Keeps an article's highlights the same in Content and a service (#164), when the user turned that
 * on. Both ways: a highlight made in the service's own apps comes into Content (placed by its passage
 * and which occurrence it is), one deleted there is deleted here, and a note changed there comes in;
 * Content's go there. One with the same passage on both sides is the same highlight (another device
 * may have sent it). A note changed here is sent as a new highlight, since a service can't edit one,
 * and only then is the old one deleted, so the passage never goes missing there; a highlight deleted
 * here is deleted there. A plan's limit keeps the
 * highlight in Content, marked as not copied, and it is tried again a day later. Plain Kotlin,
 * tested with a fake service.
 */
object HighlightCopy {
    /** A highlight refused for a plan's limit is tried again after this long. */
    const val RETRY_MS = 24 * 60 * 60 * 1000L

    /** Before the service's id: the link of a copy there whose highlight has a newer one, to be deleted. */
    private const val REPLACED = "replaced:"

    /** Either way, as the device that wrote it may have had a clock that was far ahead. */
    private fun waits(
        link: HighlightLink,
        now: Long,
    ) = link.refusedAt != null && abs(now - link.refusedAt) < RETRY_MS

    /** Ids of highlights that came from a service start like this ("instapaper-501"). */
    fun idFor(
        service: String,
        remoteId: String,
    ) = "$service-$remoteId"

    /** Whether an article's highlights need sending: one new, with a changed note, deleted here, or due for a retry. */
    fun pending(
        highlights: List<Highlight>,
        links: Map<String, HighlightLink>,
        now: Long,
    ): Boolean {
        val ids = highlights.mapTo(HashSet()) { it.id }
        if (links.any { (id, link) -> id !in ids && link.remoteId != null }) return true
        return highlights.any { h ->
            val link = links[h.id]
            link == null || ((link.remoteId == null || link.note != h.note) && !waits(link, now))
        }
    }

    /** What [sync] left: the article's highlights and links, and why it stopped early (null when it got through). */
    data class Synced(
        val highlights: List<Highlight>,
        val links: Map<String, HighlightLink>,
        val problem: ServiceProblem?,
    )

    /** Where the outcome of a sync is kept while it goes on ([copy]). */
    interface Steps {
        /** Takes in what the service has ([takeIn]), and gives the highlights and links to go on with. */
        suspend fun take(remote: List<RemoteHighlight>): Pair<List<Highlight>, Map<String, HighlightLink>>

        /** Before each call, and with the links after it. */
        suspend fun step(links: Map<String, HighlightLink>) = Unit
    }

    /**
     * Syncs the highlights of the article [remoteId] at [service]: what changed there comes in, then
     * what changed here goes there. Without [look], an article with nothing to send costs no call.
     */
    suspend fun sync(
        service: HighlightService,
        serviceId: String,
        remoteId: String,
        highlights: List<Highlight>,
        links: Map<String, HighlightLink>,
        now: Long,
        look: Boolean = false,
        steps: Steps =
            object : Steps {
                override suspend fun take(remote: List<RemoteHighlight>) = takeIn(serviceId, highlights, links, remote)
            },
    ): Synced {
        if (!look && !pending(highlights, links, now)) return Synced(highlights, links, null)
        val remote =
            try {
                service.highlights(remoteId)
            } catch (e: ServiceException) {
                return Synced(highlights, links, e.problem)
            }
        val (taken, takenLinks) = steps.take(remote)
        return push(service, remoteId, taken, takenLinks, now, steps)
    }

    /**
     * Syncs the highlights of each article in step with the service (#164), those with something to
     * send and those in [look]. It stops at the first problem that isn't about one article only, and
     * gives back what went wrong; the rest goes next time.
     */
    suspend fun copy(
        service: HighlightService,
        serviceId: String,
        keeper: Keeper,
        now: Long,
        look: Set<String> = emptySet(),
    ): ServiceProblem? {
        val refusals = Refusals()
        try {
            for ((key, row) in keeper.notes.rows.toList()) {
                val item = keeper.current().item(key)?.takeIf { it.readingList != null } ?: continue
                if (!row.inStep) continue
                val own = keeper.notes.links[key].orEmpty()
                if (key !in look && !pending(item.highlights, own, now)) continue
                keeper.tick()
                var gone = false
                val steps =
                    object : Steps {
                        override suspend fun take(remote: List<RemoteHighlight>): Pair<List<Highlight>, Map<String, HighlightLink>> {
                            val library =
                                keeper.take { library, notes ->
                                    val have = library.item(key)?.takeIf { it.readingList != null }
                                    if (have == null || key !in notes.rows) return@take library
                                    val (highlights, links) = takeIn(serviceId, have.highlights, notes.links[key].orEmpty(), remote)
                                    notes.links[key] = links
                                    if (highlights == have.highlights) library else library.changeItem(key) { it.copy(highlights = highlights) }
                                }
                            val saved = library.item(key)?.takeIf { it.readingList != null }
                            // Taken out of Saved meanwhile: nothing goes there for it (the article itself is removed there).
                            gone = saved == null || key !in keeper.notes.rows
                            return if (gone) emptyList<Highlight>() to emptyMap() else saved!!.highlights to keeper.notes.links[key].orEmpty()
                        }

                        override suspend fun step(links: Map<String, HighlightLink>) {
                            keeper.note { it.links[key] = links }
                            keeper.tick()
                        }
                    }
                val synced = sync(service, serviceId, row.remoteId, item.highlights, own, now, look = true, steps = steps)
                if (gone) continue
                keeper.note { it.links[key] = synced.links }
                if (synced.problem == null) refusals.worked() else if (!refusals.passes(synced.problem)) return synced.problem
            }
            return refusals.problem
        } catch (e: ServiceException) {
            return e.problem
        } catch (e: SyncException) {
            return ServiceSync.problemOf(e)
        }
    }

    /**
     * The article's highlights and links after taking in what the service has: one deleted there goes
     * here too, a note changed there (and not here) comes in, one with the same passage as a highlight
     * here is linked to it, and the rest become Content's.
     */
    fun takeIn(
        serviceId: String,
        highlights: List<Highlight>,
        links: Map<String, HighlightLink>,
        remote: List<RemoteHighlight>,
    ): Pair<List<Highlight>, Map<String, HighlightLink>> {
        val byId = remote.associateBy { it.remoteId }
        val out = links.toMutableMap()
        // A changed note that got there, while the app closed before that was written down: that copy is
        // the highlight now, and the one with the old note goes.
        for (h in highlights) {
            val link = out[h.id] ?: continue
            if (link.remoteId == null || link.note == h.note || link.remoteId !in byId) continue
            val known = out.values.mapNotNullTo(HashSet()) { it.remoteId }
            val newer = remote.firstOrNull { it.remoteId !in known && Anchors.fold(it.text) == Anchors.fold(h.quote) && it.position == h.occurrence && it.note.trim() == h.note.trim() } ?: continue
            out[REPLACED + link.remoteId] = link.copy(refusedAt = null)
            out[h.id] = HighlightLink(newer.remoteId, h.note)
        }
        // Sent again under a new id, by another device whose note changed: the same passage, so the
        // same highlight, not one that was deleted.
        val taken = out.values.mapNotNullTo(HashSet()) { it.remoteId }
        for (h in highlights) {
            val link = out[h.id] ?: continue
            if (link.remoteId == null || link.remoteId in byId) continue
            val again = remote.filter { it.remoteId !in taken && Anchors.fold(it.text) == Anchors.fold(h.quote) }
            val match = again.firstOrNull { it.position == h.occurrence } ?: again.firstOrNull() ?: continue
            taken += match.remoteId
            // Its note came here through the account already: nothing to send again.
            out[h.id] = link.copy(remoteId = match.remoteId, note = if (match.note.trim() == h.note.trim()) h.note else link.note)
        }
        // Deleted there: deleted here too. Not one whose note changed here or on another device since:
        // the changed note is sent as a new highlight, the old one deleted first, so it is gone there
        // without anyone deleting it. It stays, and is sent (again).
        val gone = out.filterValues { it.remoteId != null && it.remoteId !in byId }.keys
        gone.forEach(out::remove)
        val result =
            highlights.filter { it.id !in gone || it.note != links[it.id]?.note }.mapTo(ArrayList()) { h ->
                val link = out[h.id]
                val there = link?.remoteId?.let(byId::get)
                // A note changed there and not here comes in.
                if (link != null && there != null && there.note.trim() != link.note && h.note == link.note) {
                    out[h.id] = link.copy(note = there.note.trim())
                    h.copy(note = there.note.trim())
                } else {
                    h
                }
            }
        val linked = out.values.mapNotNullTo(HashSet()) { it.remoteId }

        fun unlinked(
            r: RemoteHighlight,
            samePlace: Boolean,
        ) = result.indexOfFirst { h -> out[h.id]?.remoteId == null && Anchors.fold(h.quote) == Anchors.fold(r.text) && (!samePlace || h.occurrence == r.position) }
        // The ones at exactly the same place first: the same words can be marked in several places.
        val (exact, others) = remote.partition { unlinked(it, samePlace = true) >= 0 }
        for (r in exact + others) {
            if (r.remoteId in linked || r.text.isBlank()) continue
            val text = Anchors.fold(r.text)
            val index = unlinked(r, samePlace = true).takeIf { it >= 0 } ?: unlinked(r, samePlace = false)
            if (index >= 0) {
                // The same passage: the same highlight, with the notes of both.
                val h = result[index]
                val note = SyncRows.bothNotes(h.note, r.note.trim())
                result[index] = h.copy(note = note)
                out[h.id] = HighlightLink(r.remoteId, r.note.trim())
            } else if (result.none { h -> out[h.id]?.remoteId != null && Anchors.fold(h.quote) == text && h.occurrence == r.position }) {
                // Not a second copy of one here already (two devices sent it at the same moment): it stays there.
                val made = Highlight(id = idFor(serviceId, r.remoteId), quote = r.text.trim(), occurrence = r.position, note = r.note.trim(), createdAt = r.createdAt)
                result += made
                out[made.id] = HighlightLink(r.remoteId, made.note)
            }
            linked += r.remoteId
        }
        return result to out
    }

    /** Sends what changed here: new ones made there, changed notes made again, deleted ones deleted there. */
    private suspend fun push(
        service: HighlightService,
        remoteId: String,
        highlights: List<Highlight>,
        links: Map<String, HighlightLink>,
        now: Long,
        steps: Steps,
    ): Synced {
        val out = links.toMutableMap()

        suspend fun drop(
            id: String,
            copy: String?,
        ) {
            steps.step(out.toMap())
            if (copy != null) service.removeHighlight(copy)
            out.remove(id)
        }
        try {
            val ids = highlights.mapTo(HashSet()) { it.id }
            for ((id, link) in links) if (id !in ids) drop(id, link.remoteId)
            var limitReached = false
            for (h in highlights.sortedBy { it.createdAt }) {
                val link = out[h.id]
                if (link?.remoteId != null && link.note == h.note) continue
                if (link?.refusedAt != null && (limitReached || waits(link, now))) continue
                // Refused: an older copy there stays, with its note.
                val refused = HighlightLink(link?.remoteId, if (link?.remoteId != null) link.note else h.note, now)
                if (limitReached) {
                    out[h.id] = refused
                    continue
                }
                steps.step(out.toMap())
                try {
                    val made = service.addHighlight(remoteId, h.quote, h.note, h.occurrence)
                    // A changed note: the service can't edit one, so the old copy goes now that the new one is there.
                    val old = link?.remoteId?.takeIf { it != made.remoteId }
                    if (old != null) out[REPLACED + old] = link.copy(refusedAt = null)
                    out[h.id] = HighlightLink(made.remoteId, h.note)
                    if (old != null) drop(REPLACED + old, old)
                } catch (e: ServiceException) {
                    when (e.problem) {
                        ServiceProblem.LimitReached -> limitReached = true
                        // This one passage: the others go on, and it is tried again a day later.
                        ServiceProblem.Invalid -> Unit
                        else -> throw e
                    }
                    out[h.id] = refused
                }
            }
        } catch (e: ServiceException) {
            return Synced(highlights, out, e.problem)
        }
        return Synced(highlights, out, null)
    }

    /**
     * The links of the articles that are still the same bookmark at the service. An article removed
     * there and saved again is a new one without the old highlights: with the old links they would
     * look deleted there, and be deleted here. Without them they are sent again.
     */
    fun linksInStep(
        links: Map<String, Map<String, HighlightLink>>,
        before: Map<String, RemoteEntry>,
        after: Map<String, RemoteEntry>,
    ): Map<String, Map<String, HighlightLink>> = links.filterKeys { key -> after[key]?.let { it.remoteId == before[key]?.remoteId } == true }

    /** The highlights the service refused (shown as "Not in Instapaper"). */
    fun notCopied(links: Map<String, HighlightLink>): Set<String> = links.filterValues { it.remoteId == null && it.refusedAt != null }.keys

    /** Every article's links, by item key and highlight id, as stored text. */
    fun encode(links: Map<String, Map<String, HighlightLink>>): String =
        Json.write(
            links.filterValues { it.isNotEmpty() }.mapValues { (_, byId) ->
                byId.mapValues { (_, l) -> linkedMapOf<String, Any?>("id" to l.remoteId, "note" to l.note, "refusedAt" to l.refusedAt) }
            },
        )

    fun decode(text: String?): Map<String, Map<String, HighlightLink>> {
        val root = text?.takeIf { it.isNotEmpty() }?.let { runCatching { Json.parse(it) }.getOrNull() } as? Map<*, *> ?: return emptyMap()
        val out = HashMap<String, Map<String, HighlightLink>>()
        for ((key, value) in root) {
            if (key !is String || value !is Map<*, *>) continue
            val byId = HashMap<String, HighlightLink>()
            for ((id, link) in value) {
                if (id !is String || link !is Map<*, *>) continue
                byId[id] = HighlightLink(link["id"] as? String, link["note"] as? String ?: "", (link["refusedAt"] as? Number)?.toLong())
            }
            out[key] = byId
        }
        return out
    }
}
