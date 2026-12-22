package to.wim.content.sync

/** The document as this device last saved or read it, with the account's version of it. */
data class SyncBase(
    val version: Long,
    /** "" when the account had no document yet. */
    val text: String,
    /** What this device was saving on top of it: it can have arrived while the answer got lost. */
    val sending: String? = null,
    /** The settings the app knew then; null in one from an older version. A setting it learned since was never synced here. */
    val names: Set<String>? = null,
) {
    /** Without the settings this app didn't know when it was stored: carried along then, never this device's. */
    fun withoutNew(known: Set<String>): SyncBase {
        val learned = if (names == null) emptySet() else known - names
        val document = SyncDocument.decode(text)
        if (document == null || learned.none { it in document.settings }) return this

        fun without(doc: SyncDocument) = SyncDocument.encode(doc.copy(settings = doc.settings - learned))
        // Read afresh: the account's document may be the same, but not what it means here.
        return copy(version = NO_VERSION, text = without(document), sending = sending?.let(SyncDocument::decode)?.let(::without))
    }

    companion object {
        /** A version the account never has: its document is read again. */
        const val NO_VERSION = -1L
    }
}

/**
 * One sync with the account, the same as the web app's syncRound (web/src/lib/sync.ts): reads the
 * document, lets mergeIn merge it into this device's library (it gets the base and the remote
 * document, applies the result and returns it), and saves the result when it differs. When another
 * device saved in between, it merges again with that device's document. What was merged in is the
 * base from then on (`reached`), which mergeIn stores in the same step as the library: apart, a sync
 * that stops in between would take it for this device's own change next time.
 */
object SyncRound {
    /** Saves after another device's save are tried again this often, then given up until next time. */
    const val MAX_ATTEMPTS = 4

    suspend fun run(
        target: SyncTarget,
        saved: SyncBase?,
        /** Stores the base with what is about to be saved, before it is sent. */
        keep: suspend (SyncBase) -> Unit = {},
        mergeIn: suspend (base: SyncDocument?, remote: SyncDocument?, reached: SyncBase?) -> SyncDocument,
    ): SyncBase {
        var base = saved?.let { SyncDocument.decode(it.text) }
        var answer: Versioned = target.read(saved?.takeIf { base != null }?.version) ?: Versioned(saved!!.version, saved.text)
        val sent = saved?.sending?.let(SyncDocument::decode)
        val now = answer.text?.let(SyncDocument::decode)
        if (now != null && sent != null) base = reached(base, sent, now)
        // Versions only go up: the account was deleted and made again, and nothing was synced with this one.
        if (saved != null && answer.version < saved.version) base = null
        var attempt = 1
        while (true) {
            val remote = answer.text?.let { SyncDocument.decode(it) ?: throw SyncException(SyncProblem.UnreadableFile) }
            // Without a document there is nothing to merge with: this device's library becomes it.
            val reached = remote?.let { SyncBase(answer.version, SyncDocument.encode(it)) }
            val out = mergeIn(if (remote == null) null else base, remote, reached)
            val text = SyncDocument.encode(out)
            if (reached?.text == text) return reached
            keep(SyncBase(answer.version, reached?.text.orEmpty(), sending = text))
            when (val result = target.write(answer.version, text)) {
                is WriteResult.Saved -> return SyncBase(result.version, text)
                is WriteResult.Conflict -> {
                    if (attempt++ >= MAX_ATTEMPTS) throw SyncException(SyncProblem.ServerError)
                    // What was just merged in is this device's state now, so it is the base for the next try.
                    base = remote
                    answer = result.current
                }
            }
        }
    }

    /**
     * The base, now that the account has [now]: where that is what this device was sending, it arrived.
     * Another device may have changed something else in it since. The Instapaper sign-in is looked at by
     * itself, as a new one isn't kept in [sent].
     */
    private fun reached(
        base: SyncDocument?,
        sent: SyncDocument,
        now: SyncDocument,
    ): SyncDocument? {
        val token = SyncSettings.INSTAPAPER_TOKEN

        fun apart(doc: SyncDocument) = SyncDocument.encode(doc.copy(settings = doc.settings - token))
        val settings = agreed(base?.settings.orEmpty(), sent.settings, now.settings)
        if (apart(sent) == apart(now)) return now.copy(settings = now.settings - token + settings.filterKeys { it == token })
        if (base == null) return null

        fun <T : Any> records(
            list: (SyncDocument) -> List<T>,
            fields: (T, T, T) -> T,
            key: (T) -> String,
        ) = agreed(list(base).associateBy(key), list(sent).associateBy(key), list(now).associateBy(key), fields).values.toList()
        return SyncDocument(records({ it.folders }, ::folder) { it.id }, records({ it.feeds }, ::feed) { it.url }, settings)
    }

    private fun <T : Any> agreed(
        known: Map<String, T>,
        sent: Map<String, T>,
        now: Map<String, T>,
        /** A record that arrived and was changed elsewhere since, per field: what is as it was sent arrived. */
        fields: (known: T, sent: T, now: T) -> T = { old, _, _ -> old },
    ): Map<String, T> {
        val out = LinkedHashMap<String, T>()
        for (key in known.keys + sent.keys) {
            val old = known[key]
            val mine = sent[key]
            val there = now[key]
            (if (mine == there) mine else if (old != null && mine != null && there != null) fields(old, mine, there) else old)?.let { out[key] = it }
        }
        return out
    }

    private fun <T> field(
        known: T,
        sent: T,
        now: T,
    ): T = if (sent == now) sent else known

    private fun folder(
        known: SyncFolder,
        sent: SyncFolder,
        now: SyncFolder,
    ) = sent.copy(title = field(known.title, sent.title, now.title), icon = field(known.icon, sent.icon, now.icon))

    private fun feed(
        known: SyncFeed,
        sent: SyncFeed,
        now: SyncFeed,
    ) = SyncFeed(
        url = sent.url,
        title = field(known.title, sent.title, now.title),
        renamed = field(known.renamed, sent.renamed, now.renamed),
        folderId = field(known.folderId, sent.folderId, now.folderId),
        siteUrl = field(known.siteUrl, sent.siteUrl, now.siteUrl),
        iconUrl = field(known.iconUrl, sent.iconUrl, now.iconUrl),
        tags = field(known.tags, sent.tags, now.tags),
    )
}
