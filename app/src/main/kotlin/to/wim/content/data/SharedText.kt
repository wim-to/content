package to.wim.content.data

/**
 * One text per saved article, shared by every device (docs/account.md, "Stored texts"): highlights
 * then find their passage in the same text on the phone, on the web and later elsewhere. The first
 * device to extract the article stores it in the Reader account; every other device takes that one,
 * and when two extract it at the same moment, the one stored first wins for both. Plain Kotlin.
 */
object SharedText {
    /**
     * The text to show for an article: for a saved one ([saved]), the account's ([stored]) when it
     * has one, else this device's extraction ([extract]), stored for the others ([store] gives back
     * the one that won); otherwise just this device's. Null when there is none at all. A failed
     * account call (offline, signed out) counts as no stored text: the device's own is shown. When the
     * page can't be loaded either, a saved article shows the text [kept] on this device from an earlier time.
     */
    suspend fun resolve(
        saved: Boolean,
        stored: suspend () -> String?,
        extract: suspend () -> String?,
        store: suspend (String) -> String?,
        kept: suspend () -> String? = { null },
    ): String? {
        if (saved) runCatching { stored() }.getOrNull()?.let { return it }
        val own = extract() ?: (if (saved) kept() else null) ?: return null
        if (!saved) return own
        return runCatching { store(own) }.getOrNull() ?: own
    }

    /**
     * After this device loaded a saved article with a site's sign-in ([own], #467, #468): when it
     * has clearly more text than the account's ([stored]: a paywall's preview another device or an
     * expired sign-in stored), it replaces that one ([replace], true when the account took it), so
     * every device and Instapaper get the whole article. False when nothing changed, also offline.
     */
    suspend fun upgrade(
        own: String,
        stored: suspend () -> String?,
        replace: suspend (String) -> Boolean,
    ): Boolean {
        val known = runCatching { stored() }.getOrElse { return false }
        if (!isFuller(own, known)) return false
        return runCatching { replace(own) }.getOrDefault(false)
    }

    /**
     * Whether [html] has clearly more text than [stored]: at least a fifth more, and 200 characters
     * (another extraction of the same page differs a little). The feed loader keeps to the same
     * rule (worker/src/account.ts), so no device swaps a text for a shorter one.
     */
    fun isFuller(
        html: String,
        stored: String?,
    ): Boolean {
        if (stored == null) return true
        fun plain(text: String) = text.replace(TAGS, " ").replace(ENTITIES, " ").replace(SPACES, " ").trim().length
        return plain(html) >= plain(stored) * FULLER + FULLER_MIN
    }

    private const val FULLER = 1.2
    private const val FULLER_MIN = 200
    private val TAGS = Regex("<[^>]*>")
    private val ENTITIES = Regex("&[#a-zA-Z0-9]+;")
    private val SPACES = Regex("\\s+")
}
