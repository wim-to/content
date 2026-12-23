package to.wim.content.sync

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class AccountSyncTest {
    private val feed = SyncFeed(url = "f", title = "F", renamed = false, folderId = null, siteUrl = null, iconUrl = null)

    private fun doc(vararg feeds: String) = SyncDocument(feeds = feeds.map { feed.copy(url = it) })

    private fun urls(text: String?) = SyncDocument.decode(text!!)!!.feeds.mapTo(HashSet()) { it.url }

    /** An account in memory, like the Worker: versions, and conflicts for old bases. */
    private class FakeAccount(
        var version: Long = 0,
        var text: String? = null,
    ) : SyncTarget {
        var writes = 0
        var beforeWrite: () -> Unit = {}

        /** Saves arrive, but the connection is lost before the answer. */
        var lost = false

        override suspend fun read(knownVersion: Long?): Versioned? = if (knownVersion == version) null else Versioned(version, text)

        override suspend fun write(
            baseVersion: Long,
            text: String,
        ): WriteResult {
            beforeWrite()
            if (baseVersion != version) return WriteResult.Conflict(Versioned(version, this.text))
            writes++
            version++
            this.text = text
            if (lost) throw SyncException(SyncProblem.Offline)
            return WriteResult.Saved(version)
        }
    }

    @Test
    fun `the first device's library becomes the document`() =
        runBlocking {
            val account = FakeAccount()
            val next =
                SyncRound.run(account, null) { _, remote, _ ->
                    assertNull(remote)
                    doc("f a")
                }
            assertEquals(1L, next.version)
            assertEquals(setOf("f a"), urls(account.text))
        }

    @Test
    fun `nothing is saved when nothing changed`() =
        runBlocking {
            val text = SyncDocument.encode(doc("f a"))
            val account = FakeAccount(4, text)
            val next = SyncRound.run(account, SyncBase(4, text)) { base, remote, _ -> remote ?: base!! }
            assertEquals(SyncBase(4, text), next)
            assertEquals(0, account.writes)
        }

    @Test
    fun `another device's save in between is merged in, with what was merged as the base`() =
        runBlocking {
            val account = FakeAccount(1, SyncDocument.encode(doc("f a")))
            var library = doc("f b")
            account.beforeWrite = {
                // Another device adds feed "f c" while this one merges; only once.
                if (account.version == 1L) {
                    account.version = 2
                    account.text = SyncDocument.encode(doc("f a", "f c"))
                }
            }
            var merges = 0
            val next =
                SyncRound.run(account, null) { base, remote, _ ->
                    merges++
                    library = if (remote == null) library else SyncMerge.merge(base, library, remote)
                    library
                }
            assertEquals(2, merges)
            assertEquals(3L, next.version)
            assertEquals(setOf("f a", "f b", "f c"), urls(account.text))
        }

    @Test
    fun `a document from a newer version is left alone`() {
        val account = FakeAccount(1, """{"format":"rss-reader-sync","version":99}""")
        val e = assertThrows(SyncException::class.java) { runBlocking { SyncRound.run(account, null) { _, _, _ -> doc() } } }
        assertEquals(SyncProblem.UnreadableFile, e.problem)
    }

    @Test
    fun `the server's answers are read`() {
        assertEquals(Versioned(2, null), AccountClient.documentFrom("""{"version":2,"data":null}"""))
        val doc = AccountClient.documentFrom("""{"version":3,"data":{"format":"rss-reader-sync","version":2}}""")
        assertEquals(3L, doc.version)
        assertEquals(mapOf("format" to "rss-reader-sync", "version" to 2L), Json.parse(doc.text!!))
        assertEquals(5L, AccountClient.versionFrom("""{"version":5}"""))
        assertThrows(SyncException::class.java) { AccountClient.documentFrom("<html>") }
        assertEquals(SyncProblem.SignedOut, AccountClient.problemOf(401))
        assertEquals(SyncProblem.NotSetUp, AccountClient.problemOf(503))
        assertEquals(SyncProblem.ServerError, AccountClient.problemOf(500))
    }

    @Test
    fun `the live connection's address and messages`() {
        assertEquals("wss://worker.example/account/live?key=a.b", AccountClient.liveUrl("a.b", "https://worker.example"))
        assertEquals(LiveVersions(7L, null), LiveUpdates.versionOf("""{"version":7}"""))
        assertEquals(LiveVersions(7L, 3L), LiveUpdates.versionOf("""{"version":7,"items":3}"""))
        assertEquals(LiveVersions(7L, 3L, inbox = true), LiveUpdates.versionOf("""{"version":7,"items":3,"inbox":true}"""))
        assertNull(LiveUpdates.versionOf("pong"))
        assertEquals(2_000L, LiveUpdates.retryDelay(1))
        assertEquals(4_000L, LiveUpdates.retryDelay(2))
        assertEquals(60_000L, LiveUpdates.retryDelay(20))
    }

    @Test
    fun `the stored base keeps its version`() {
        val base = SyncBase(12, """{"a":1}""")
        assertEquals(base, SyncManager.baseFrom(SyncManager.baseText(base)))
        // A base from the Google Drive version (just the document) is no base.
        assertNull(SyncManager.baseFrom("""{"format":"rss-reader-sync"}"""))
        assertNull(SyncManager.baseFrom(""))
    }

    @Test
    fun `what was merged in is the base before saving, so a failed save isn't taken for a change here`() =
        runBlocking {
            val account = FakeAccount(3, SyncDocument.encode(doc("f a")))
            account.beforeWrite = { throw SyncException(SyncProblem.Offline) }
            var kept: SyncBase? = null
            runCatching {
                SyncRound.run(account, null) { _, remote, reached ->
                    kept = reached
                    SyncMerge.merge(null, doc("f b"), remote!!)
                }
            }
            assertEquals(3L, kept?.version)
            assertEquals(setOf("f a"), urls(kept?.text))
        }

    /** A device that stores its base as the app does. */
    private class Device(
        var doc: SyncDocument,
    ) {
        var stored = ""

        fun sync(account: FakeAccount) {
            fun keep(base: SyncBase) {
                stored = SyncManager.baseText(SyncManager.withoutToken(base).copy(names = SyncSettings.known))
            }
            runCatching {
                runBlocking {
                    val saved = SyncManager.baseFrom(stored)?.let { SyncManager.withToken(it, "shared") }
                    keep(
                        SyncRound.run(account, saved, { keep(it) }) { base, remote, reached ->
                            doc = if (remote == null) doc else SyncMerge.merge(base, doc, remote)
                            reached?.let(::keep)
                            doc
                        },
                    )
                }
            }.onFailure { if (it !is SyncException) throw it }
        }
    }

    @Test
    fun `a feed added while the answer got lost, then removed, stays removed`() {
        for (first in listOf(doc("f a"), doc())) {
            val account = FakeAccount()
            val a = Device(first)
            if (first.feeds.isNotEmpty()) a.sync(account)
            a.doc = SyncDocument(feeds = first.feeds + feed.copy(url = "f b"))
            account.lost = true
            a.sync(account)
            account.lost = false
            // Another device adds one meanwhile.
            val b = Device(doc())
            b.sync(account)
            b.doc = b.doc.copy(feeds = b.doc.feeds + feed.copy(url = "f c"))
            if (first.feeds.isNotEmpty()) b.sync(account)
            a.doc = first
            a.sync(account)
            assertEquals(false, "f b" in urls(account.text))
            assertEquals(first.feeds.isNotEmpty(), "f c" in urls(account.text))
        }
    }

    @Test
    fun `an account deleted and made again gets this device's feeds`() {
        val old = FakeAccount(7, SyncDocument.encode(doc("f a")))
        val a = Device(doc("f a"))
        a.sync(old)
        val again = FakeAccount(1, SyncDocument.encode(doc("f b")))
        a.sync(again)
        assertEquals(setOf("f a", "f b"), urls(again.text))
        assertEquals(setOf("f a", "f b"), a.doc.feeds.map { it.url }.toSet())
    }

    @Test
    fun `an updated app takes the account's value of a setting that is new to it`() {
        val name = SyncSettings.NEWSLETTER_UNREAD

        fun with(vararg settings: Pair<String, String>) = SyncDocument(settings = mapOf(SyncSettings.THEME to "Dark", *settings))
        val account = FakeAccount(2, SyncDocument.encode(with(name to "true")))
        // The version before carried the name along without knowing it.
        val base = SyncBase(2, account.text!!, names = SyncSettings.known - name)
        val saved = SyncManager.baseFrom(SyncManager.baseText(base))!!.withoutNew(SyncSettings.known)
        var merged = with(name to "false")
        runBlocking {
            SyncRound.run(account, saved) { b, remote, _ -> SyncMerge.merge(b, merged, remote!!).also { merged = it } }
        }
        assertEquals("true", merged.settings[name])
        // A base from before names were kept says nothing about it.
        assertEquals(SyncBase(2, account.text!!), SyncManager.baseFrom("2\n${account.text}")!!.withoutNew(SyncSettings.known))
    }

    @Test
    fun `the Instapaper sign-in is never in the stored base`() {
        val token = SyncSettings.INSTAPAPER_TOKEN

        fun doc(value: String) = SyncDocument.encode(SyncDocument(settings = mapOf(token to value)))
        val same = SyncManager.withoutToken(SyncBase(1, doc("secret"), sending = doc("secret")))
        assertEquals(false, "secret" in SyncManager.baseText(same))
        assertEquals(SyncBase(1, doc("secret"), sending = doc("secret")), SyncManager.withToken(same, "secret"))
        assertEquals(SyncBase.NO_VERSION, SyncManager.withToken(same, null)?.version)
        val other = SyncManager.withoutToken(SyncBase(1, doc(""), sending = doc("secret")))
        assertEquals(false, "secret" in SyncManager.baseText(other))
        assertEquals(false, "secret" in SyncManager.baseText(SyncManager.withoutToken(SyncBase(0, "", sending = doc("secret")))))
        assertNull(SyncManager.withToken(SyncBase(3, ""), "secret"))
    }

    @Test
    fun `connecting Instapaper while the answer got lost isn't undone`() {
        val token = SyncSettings.INSTAPAPER_TOKEN

        fun doc(value: String) = SyncDocument(settings = mapOf(SyncSettings.THEME to "Dark", token to value))
        val account = FakeAccount()
        val a = Device(doc(""))
        a.sync(account)
        a.doc = doc("shared")
        account.lost = true
        a.sync(account)
        account.lost = false
        a.sync(account)
        assertEquals("shared", a.doc.settings[token])
        assertEquals("shared", SyncDocument.decode(account.text!!)!!.settings[token])
    }

    @Test
    fun `a change that arrived without an answer can be undone, next to another device's change of the same feed`() {
        fun doc(
            title: String,
            folder: String,
        ) = SyncDocument(folders = listOf(SyncFolder("f", "F", "x"), SyncFolder("g", "G", "x")), feeds = listOf(feed.copy(title = title, renamed = true, folderId = folder)))
        val account = FakeAccount()
        val a = Device(doc("T1", "f"))
        a.sync(account)
        a.doc = doc("T2", "f")
        account.lost = true
        a.sync(account)
        account.lost = false
        account.text = SyncDocument.encode(doc("T2", "g"))
        account.version++
        a.doc = doc("T1", "f")
        a.sync(account)
        assertEquals(doc("T1", "g").feeds, SyncDocument.decode(account.text!!)!!.feeds)
    }

    @Test
    fun `settings merged just before the app was closed aren't taken for a change here`() {
        fun with(theme: String) = SyncDocument(feeds = doc("f").feeds, settings = mapOf(SyncSettings.THEME to theme, SyncSettings.INSTAPAPER_TOKEN to "secret"))
        val stored = SyncManager.withoutToken(SyncBase(3, SyncDocument.encode(with("Light"))))
        // Version 4 was merged into this device's settings; the library and its base weren't stored any more.
        val note = SyncManager.settingsNote(SyncBase(4, SyncDocument.encode(with("Dark"))))!!
        assertEquals(false, "secret" in note)
        val base = SyncManager.withToken(SyncManager.withSettings(stored, note), "secret")!!
        assertEquals(SyncBase(3, SyncDocument.encode(with("Dark"))), base)
        // Another device set it back since: that counts.
        val account = FakeAccount(5, SyncDocument.encode(with("Light")))
        val merged = runBlocking { SyncRound.run(account, base) { b, remote, _ -> SyncMerge.merge(b, with("Dark"), remote!!) } }
        assertEquals("Light", SyncDocument.decode(merged.text)!!.settings[SyncSettings.THEME])
        // One the library's base has reached or passed says nothing.
        assertEquals(stored.copy(version = 4), SyncManager.withSettings(stored.copy(version = 4), note))
        assertEquals(stored, SyncManager.withSettings(stored, null))
    }

    @Test
    fun `after a damaged settings file the account's settings win over the defaults`() {
        fun with(theme: String) = SyncDocument(feeds = doc("f").feeds, settings = mapOf(SyncSettings.THEME to theme))
        val stored = SyncBase(3, SyncDocument.encode(with("Dark")), sending = SyncDocument.encode(with("Dark")))
        val base = SyncManager.withSettings(stored, to.wim.content.data.SettingsStore.LOST)
        val account = FakeAccount(3, SyncDocument.encode(with("Dark")))
        val merged = runBlocking { SyncRound.run(account, base) { b, remote, _ -> SyncMerge.merge(b, with("System"), remote!!) } }
        assertEquals("Dark", SyncDocument.decode(merged.text)!!.settings[SyncSettings.THEME])
        assertEquals("Dark", SyncDocument.decode(account.text!!)!!.settings[SyncSettings.THEME])
    }
}
