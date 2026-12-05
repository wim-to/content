package to.wim.content.feed

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Renews a site's sign-in by itself when an article doesn't load while signed in to it
 * (2026-12-05, De Standaard): the site's own sign-in runs out after a while, while its sign-in
 * service still knows you, so opening where the sign-in starts gives the site a new one without
 * asking, as tapping the profile icon on its page does. At most once per site in [WAIT_MS], one at
 * a time, so articles that really have no text don't keep knocking. Plain Kotlin, unit tested.
 */
class SignInRenewals(
    /** Opens a sign-in's [SiteSignIn.renewUrl] and returns the address it ended on, or null. */
    private val open: suspend (String) -> String?,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val mutex = Mutex()
    private val tried = mutableMapOf<String, Pair<Long, Boolean>>()

    /**
     * Whether [signIn] has a new sign-in to try the article again with: renewed now, or shortly
     * before. False when it can't be renewed (no [SiteSignIn.renewUrl], or the service asked to
     * sign in again: it didn't come back to the site).
     */
    suspend fun renew(signIn: SiteSignIn): Boolean {
        val url = signIn.renewUrl ?: return false
        return mutex.withLock {
            val last = tried[signIn.site]
            if (last != null && now() - last.first < WAIT_MS) return@withLock last.second
            val end = open(url)
            val renewed = end != null && SiteSignIns.isOn(end, signIn.site)
            tried[signIn.site] = now() to renewed
            renewed
        }
    }

    companion object {
        const val WAIT_MS = 10 * 60 * 1000L
    }
}
