package to.wim.content.feed

import to.wim.content.data.ItemKeys
import to.wim.content.sync.Json
import java.net.URI

/** Signed in to a site you subscribe to (#180): its sign-in cookies, kept on this device only. */
data class SiteSignIn(
    /** The site, without "www." ("standaard.be"). */
    val site: String,
    /** The Cookie header the site set while signing in ("a=1; b=2"). */
    val cookie: String,
    val savedAt: Long,
    /**
     * Where the site's sign-in starts, remembered from signing in ("https://www.standaard.be/auth/login?…"):
     * opening it again lets the site's sign-in service, which still knows you, give the site a new
     * sign-in without asking (2026-12-05). Null when signing in never left the site.
     */
    val renewUrl: String? = null,
    /** The sign-in service's hosts that signing in went through ("login.mediahuis.be"), only used to renew. */
    val hosts: List<String> = emptyList(),
)

/** How a site's sign-in is renewed: open [url] and follow it through [hosts] back to the site. */
data class SignInRenewal(
    val url: String,
    val hosts: List<String>,
)

/**
 * Which sign-in goes with an address (#180): a site's cookies go only to that site and its
 * subdomains, over HTTPS, so the full text of articles you pay for loads. Plain Kotlin, unit tested.
 */
object SiteSignIns {
    /** The site of an address, without "www.", or null when it isn't an https address. */
    fun siteOf(url: String): String? {
        if (!url.trim().startsWith("https://", ignoreCase = true)) return null
        return ItemKeys.siteHost(url)?.lowercase()?.removePrefix("www.")?.takeIf { it.contains('.') }
    }

    /** The sign-in for [url]: its own site's, or a parent site's ("www.standaard.be" uses "standaard.be"). */
    fun forUrl(
        url: String,
        signIns: Collection<SiteSignIn>,
    ): SiteSignIn? {
        val host = siteOf(url) ?: return null
        return signIns.filter { host == it.site || host.endsWith("." + it.site) }.maxByOrNull { it.site.length }
    }

    /** Whether [url] is on [site] or one of its subdomains, over https. */
    fun isOn(
        url: String,
        site: String,
    ): Boolean {
        val host = siteOf(url) ?: return false
        return host == site || host.endsWith(".$site")
    }

    /**
     * The sign-in for [url] including its sign-in service ([SiteSignIn.hosts]), whose cookies only
     * matter while a sign-in is renewed: requests there only happen then.
     */
    private fun withServiceFor(
        url: String,
        signIns: Collection<SiteSignIn>,
    ): SiteSignIn? {
        forUrl(url, signIns)?.let { return it }
        val host = ItemKeys.siteHost(url)?.lowercase()?.takeIf { url.trim().startsWith("https://", ignoreCase = true) } ?: return null
        return signIns.firstOrNull { host in it.hosts }
    }

    /**
     * How to renew the sign-in to [site], from the pages the sign-in browser opened while signing
     * in ([visited], in order): the last time it left the site for other hosts (the sign-in
     * service) and came back, the site's page it left from, and those hosts. Null when it never did.
     */
    fun renewalOf(
        site: String,
        visited: List<String>,
    ): SignInRenewal? {
        val pages = visited.filter { siteOf(it) != null }
        var result: SignInRenewal? = null
        var i = 0
        while (i < pages.size) {
            if (isOn(pages[i], site) && i + 1 < pages.size && !isOn(pages[i + 1], site)) {
                var j = i + 1
                val hosts = mutableListOf<String>()
                while (j < pages.size && !isOn(pages[j], site)) {
                    ItemKeys.siteHost(pages[j])?.lowercase()?.let { if (it !in hosts) hosts += it }
                    j++
                }
                if (j < pages.size) result = SignInRenewal(pages[i], hosts)
                i = j
            } else {
                i++
            }
        }
        return result
    }

    /**
     * The cookies to send to [url], or null: only for a site signed in to. They come from the
     * sign-in browser's own cookies ([live], what it has for [url] now), the one place a site's
     * sign-in is kept and renewed, as in a browser; the copy taken at Done only when it has none.
     * A copy alone runs out while the site still knows you (2026-11-03: De Standaard).
     * [live] gives "" when the browser has nothing for [url]: then the copy goes to the site itself only, as the
     * browser keeps cookies from a subdomain that the site didn't mean them for (someone else's blog there).
     */
    fun cookieFor(
        url: String,
        signIns: Collection<SiteSignIn>,
        /** Whether a sign-in is being renewed now, or the site itself sent on to there: only then its sign-in service gets its cookies. */
        renewing: Boolean = false,
        live: (String) -> String? = { null },
    ): String? {
        val signIn = (if (renewing) withServiceFor(url, signIns) else forUrl(url, signIns)) ?: return null
        val inBrowser = live(url)
        val own = inBrowser?.takeIf { it.isNotBlank() }
        // The sign-in service only gets its own cookies, never the site's copy.
        return when {
            own != null || forUrl(url, signIns) == null -> own
            inBrowser != null && siteOf(url) != signIn.site -> null
            else -> signIn.cookie.takeIf { it.isNotBlank() }
        }
    }

    /** A Set-Cookie header for [url] that takes a cookie away. */
    data class CookieRemoval(
        val url: String,
        val setCookie: String,
    )

    /**
     * What to set so [signIn]'s cookies are gone from the sign-in browser ([live]: what it has for an
     * address). A cookie only goes with the same path and domain it came with, which the browser
     * doesn't tell, so each is tried for the site, for its subdomains and for every folder of the
     * page signing in started from. Secure, or the ones named __Secure- and __Host- would stay.
     */
    fun removals(
        signIn: SiteSignIn,
        live: (String) -> String?,
    ): List<CookieRemoval> {
        val site = signIn.site
        val renew = signIn.renewUrl?.takeIf { isOn(it, site) }?.let { runCatching { URI(it) }.getOrNull() }
        val hosts = listOfNotNull(site, "www.$site", renew?.host?.lowercase()).distinct()
        val folders = renew?.rawPath.orEmpty().split('/').filter { it.isNotEmpty() }.runningFold("/") { path, part -> path.trimEnd('/') + "/" + part }
        val paths = folders.flatMap { if (it == "/") listOf(it) else listOf(it, "$it/") }
        return hosts.flatMap { host ->
            val names = (listOf(signIn.cookie) + paths.map { live("https://$host$it").orEmpty() }).flatMap(::cookieNames).distinct()
            names.flatMap { name ->
                paths.flatMap { path ->
                    val gone = "$name=; Max-Age=0; Path=$path; Secure"
                    listOf(gone, "$gone; Domain=$site", "$gone; Domain=$host").distinct().map { CookieRemoval("https://$host$path", it) }
                }
            }
        }
    }

    /** The names of the cookies in a Cookie header, to remove them from the sign-in browser. */
    fun cookieNames(cookie: String): List<String> = cookie.split(';').mapNotNull { part -> part.substringBefore('=').trim().takeIf { it.isNotEmpty() } }

    fun encode(signIns: Collection<SiteSignIn>): String =
        Json.write(
            signIns.map {
                linkedMapOf<String, Any?>("site" to it.site, "cookie" to it.cookie, "savedAt" to it.savedAt).apply {
                    it.renewUrl?.let { url -> put("renewUrl", url) }
                    if (it.hosts.isNotEmpty()) put("hosts", it.hosts)
                }
            },
        )

    fun decode(text: String?): List<SiteSignIn> {
        val list = text?.let { runCatching { Json.parse(it) }.getOrNull() } as? List<*> ?: return emptyList()
        return list.mapNotNull { v ->
            val m = v as? Map<*, *> ?: return@mapNotNull null
            SiteSignIn(
                m["site"] as? String ?: return@mapNotNull null,
                m["cookie"] as? String ?: return@mapNotNull null,
                (m["savedAt"] as? Number)?.toLong() ?: 0L,
                m["renewUrl"] as? String,
                (m["hosts"] as? List<*>)?.filterIsInstance<String>().orEmpty(),
            )
        }
    }
}
