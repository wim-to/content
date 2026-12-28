package to.wim.content.feed

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Downloads feeds and web pages over HTTPS. The app's only network code apart from pictures (Coil)
 * sync (sync/AccountClient.kt, sync/LiveUpdates.kt) and Instapaper (instapaper/): it fetches
 * exactly the addresses the user subscribed to (or typed), sends no identifiers, and follows at
 * most [MAX_REDIRECTS] redirects. The only cookies it sends are a site's own sign-in, to that site
 * ([cookieFor], #180), so the articles you pay for load in full; what that site sends back
 * ([onCookies]) keeps the sign-in fresh, as in a browser. Only while renewing a sign-in ([renew])
 * does the site's sign-in service get its own cookies.
 */
class FeedFetcher(
    private val userAgent: String,
    /**
     * The sign-in cookies for an address, or null (feed/SiteSignIns.kt). It may wait until the
     * sites signed in to are read, so a download right after the app starts (from the share menu)
     * still goes with the sign-in. The second value: whether a sign-in is being renewed, or a site
     * signed in to sent on to the address.
     */
    private val cookieFor: suspend (String, Boolean) -> String? = { _, _ -> null },
    /** A signed-in site's Set-Cookie headers, for an address its sign-in was sent to. */
    private val onCookies: (String, List<String>) -> Unit = { _, _ -> },
) {
    suspend fun fetch(url: String): Fetched = fetch(url, MAX_REDIRECTS, renewing = false)

    /**
     * Renews a site's sign-in (2026-12-05): opens where its sign-in starts ([SiteSignIn.renewUrl]) and
     * follows the redirects through its sign-in service back to the site, as the sign-in browser
     * would, with the sign-in browser's cookies for each ([cookieFor]) and keeping what each sends
     * back ([onCookies]). The address it ends on, or null when it couldn't be opened.
     */
    suspend fun renew(url: String): String? =
        try {
            fetch(url, MAX_RENEW_REDIRECTS, renewing = true).url
        } catch (_: FetchException) {
            null
        }

    private suspend fun fetch(
        url: String,
        maxRedirects: Int,
        renewing: Boolean,
    ): Fetched =
        withContext(Dispatchers.IO) {
            var current = FeedDiscovery.normalizeUrl(url) ?: throw FetchException(FetchError.NotFound)
            var fromSite = renewing
            repeat(maxRedirects + 1) {
                val connection =
                    try {
                        URL(current).openConnection() as HttpURLConnection
                    } catch (e: IOException) {
                        throw FetchException(FetchError.Offline, e)
                    }
                try {
                    connection.instanceFollowRedirects = false
                    connection.connectTimeout = TIMEOUT_MS
                    connection.readTimeout = TIMEOUT_MS
                    connection.useCaches = false
                    connection.setRequestProperty("User-Agent", userAgent)
                    connection.setRequestProperty("Accept", ACCEPT)
                    val signedIn = cookieFor(current, fromSite)?.also { connection.setRequestProperty("Cookie", it) } != null
                    val code = connection.responseCode
                    if (signedIn) {
                        fromSite = true
                        val setCookies = connection.headerFields.filterKeys { it.equals("Set-Cookie", ignoreCase = true) }.values.flatten()
                        if (setCookies.isNotEmpty()) onCookies(current, setCookies)
                    }
                    when {
                        code in 300..399 -> {
                            val location = connection.getHeaderField("Location") ?: throw FetchException(FetchError.ServerError)
                            current = redirectTarget(current, location) ?: throw FetchException(FetchError.NotFound)
                        }

                        code == 404 || code == 410 -> throw FetchException(FetchError.NotFound)

                        code !in 200..299 -> throw FetchException(FetchError.ServerError)

                        else -> return@withContext Fetched(current, readLimited(connection) { ensureActive() }, signedIn, ArticleExtractor.charsetOf(connection.contentType))
                    }
                } catch (e: IOException) {
                    throw FetchException(FetchError.Offline, e)
                } finally {
                    connection.disconnect()
                }
            }
            throw FetchException(FetchError.ServerError)
        }

    private fun redirectTarget(
        from: String,
        location: String,
    ): String? = FeedDiscovery.resolve(from, location)?.let(FeedDiscovery::normalizeUrl)

    /** [goOn] throws once nobody waits for the page any more (one that trickles in would go on for ever). */
    private fun readLimited(
        connection: HttpURLConnection,
        goOn: () -> Unit,
    ): ByteArray {
        if (connection.contentLengthLong > MAX_BYTES) throw FetchException(FetchError.TooLarge)
        return connection.inputStream.use { readAll(it, goOn) }
    }

    internal companion object {
        /** A page or feed that isn't in after this long: a refresh of all feeds waits for the slowest one. */
        const val MAX_READ_MS = 120_000L

        /** All of [input], unless it is too large or still coming in after [MAX_READ_MS] (each read has its own time limit). */
        fun readAll(
            input: InputStream,
            goOn: () -> Unit = {},
            nowMs: () -> Long = { System.nanoTime() / 1_000_000 },
        ): ByteArray {
            val started = nowMs()
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(16 * 1024)
            while (true) {
                goOn()
                if (nowMs() - started > MAX_READ_MS) throw FetchException(FetchError.Offline)
                val read = input.read(buffer)
                if (read < 0) break
                out.write(buffer, 0, read)
                if (out.size() > MAX_BYTES) throw FetchException(FetchError.TooLarge)
            }
            return out.toByteArray()
        }

        const val MAX_REDIRECTS = 5

        /** A sign-in goes to its service and back, often through a few more steps. */
        const val MAX_RENEW_REDIRECTS = 10
        const val TIMEOUT_MS = 20_000
        const val MAX_BYTES = 10 * 1024 * 1024
        const val ACCEPT =
            "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.8, */*;q=0.5"
    }
}
