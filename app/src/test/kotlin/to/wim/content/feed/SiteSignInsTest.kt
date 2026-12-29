package to.wim.content.feed

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SiteSignInsTest {
    private val standaard = SiteSignIn("standaard.be", "sid=1; plan=pro", 5)
    private val other = SiteSignIn("news.example.com", "x=2", 6)

    @Test
    fun `names the site of an address`() {
        assertEquals("standaard.be", SiteSignIns.siteOf("https://www.standaard.be/cnt/dmf2026"))
        assertEquals("m.standaard.be", SiteSignIns.siteOf("https://M.Standaard.be/a"))
        assertNull(SiteSignIns.siteOf("http://www.standaard.be/a"))
        assertNull(SiteSignIns.siteOf("not an address"))
        assertNull(SiteSignIns.siteOf("https://localhost/a"))
    }

    @Test
    fun `sends a site's cookies only to that site and its subdomains`() {
        val all = listOf(standaard, other)
        assertEquals("sid=1; plan=pro", SiteSignIns.cookieFor("https://www.standaard.be/cnt/1", all))
        assertEquals("sid=1; plan=pro", SiteSignIns.cookieFor("https://m.standaard.be/cnt/1", all))
        assertNull(SiteSignIns.cookieFor("https://notstandaard.be/1", all))
        assertNull(SiteSignIns.cookieFor("https://standaard.be.evil.com/1", all))
        assertNull(SiteSignIns.cookieFor("http://www.standaard.be/1", all))
        assertNull(SiteSignIns.cookieFor("https://example.com/1", all))
        assertEquals("x=2", SiteSignIns.cookieFor("https://news.example.com/1", all))
    }

    @Test
    fun `the closest site wins`() {
        val parent = SiteSignIn("example.com", "p=1", 1)
        assertEquals("x=2", SiteSignIns.cookieFor("https://news.example.com/1", listOf(parent, other)))
        assertEquals("p=1", SiteSignIns.cookieFor("https://www.example.com/1", listOf(parent, other)))
    }

    @Test
    fun `reads cookie names and keeps sign-ins`() {
        assertEquals(listOf("sid", "plan"), SiteSignIns.cookieNames("sid=1; plan=pro"))
        assertEquals(listOf(standaard, other), SiteSignIns.decode(SiteSignIns.encode(listOf(standaard, other))))
        assertEquals(emptyList<SiteSignIn>(), SiteSignIns.decode("nonsense"))
    }

    @Test
    fun `sends the sign-in browser's cookies of now, the copy only when it has none`() {
        val all = listOf(standaard)
        val browser = mapOf("https://www.standaard.be/cnt/1" to "sid=renewed; plan=pro")
        assertEquals("sid=renewed; plan=pro", SiteSignIns.cookieFor("https://www.standaard.be/cnt/1", all) { browser[it] })
        assertEquals("sid=1; plan=pro", SiteSignIns.cookieFor("https://www.standaard.be/cnt/2", all) { browser[it] })
        assertEquals("sid=1; plan=pro", SiteSignIns.cookieFor("https://www.standaard.be/cnt/2", all) { "" })
        // The browser keeps them from a subdomain that they aren't for.
        assertNull(SiteSignIns.cookieFor("https://someone.standaard.be/1", all) { "" })
        assertEquals("a=1", SiteSignIns.cookieFor("https://someone.standaard.be/1", all) { "a=1" })
        // Characters that java.net.URI refuses, as some sites' links have them.
        assertEquals("sid=1; plan=pro", SiteSignIns.cookieFor("https://www.standaard.be/cnt?a=1|2&b=50%", all))
        // Never for a site not signed in to, whatever the browser has.
        assertNull(SiteSignIns.cookieFor("https://example.com/1", all) { "a=1" })
    }

    @Test
    fun `remembers where signing in left the site and came back`() {
        val visited =
            listOf(
                "https://www.standaard.be/cnt/dmf1",
                "https://www.standaard.be/auth/login?return=%2Fcnt%2Fdmf1",
                "https://login.mediahuis.be/authorize?client_id=ds",
                "https://login.mediahuis.be/login",
                "https://www.standaard.be/auth/callback?code=1",
                "https://www.standaard.be/cnt/dmf1",
            )
        assertEquals(
            SignInRenewal("https://www.standaard.be/auth/login?return=%2Fcnt%2Fdmf1", listOf("login.mediahuis.be")),
            SiteSignIns.renewalOf("standaard.be", visited),
        )
        // Never left, or left and never came back: nothing to renew with.
        assertNull(SiteSignIns.renewalOf("standaard.be", visited.take(2)))
        assertNull(SiteSignIns.renewalOf("standaard.be", visited.take(4)))
        // The last round trip counts.
        val again = visited + listOf("https://www.standaard.be/auth/login?x=2", "https://id.example.net/a", "https://standaard.be/back")
        assertEquals(SignInRenewal("https://www.standaard.be/auth/login?x=2", listOf("id.example.net")), SiteSignIns.renewalOf("standaard.be", again))
    }

    @Test
    fun `the sign-in service gets only its own cookies from the sign-in browser, never the site's`() {
        val signIn = standaard.copy(renewUrl = "https://www.standaard.be/auth/login", hosts = listOf("login.mediahuis.be"))
        val browser = mapOf("https://login.mediahuis.be/authorize" to "idp=1")
        assertEquals("idp=1", SiteSignIns.cookieFor("https://login.mediahuis.be/authorize", listOf(signIn), renewing = true) { browser[it] })
        // A feed that only links there doesn't get them.
        assertNull(SiteSignIns.cookieFor("https://login.mediahuis.be/authorize", listOf(signIn)) { browser[it] })
        assertNull(SiteSignIns.cookieFor("https://login.mediahuis.be/other", listOf(signIn), renewing = true) { browser[it] })
        assertNull(SiteSignIns.cookieFor("http://login.mediahuis.be/authorize", listOf(signIn), renewing = true) { browser[it] })
        assertNull(SiteSignIns.cookieFor("https://mediahuis.be/authorize", listOf(signIn), renewing = true) { "x=1" })
        // Only sign-ins on the site itself count as signed in.
        assertNull(SiteSignIns.forUrl("https://login.mediahuis.be/authorize", listOf(signIn)))
        assertEquals(listOf(signIn), SiteSignIns.decode(SiteSignIns.encode(listOf(signIn))))
    }

    @Test
    fun `removing a site takes away its secure cookies and those of the folders signing in used`() {
        val signIn = SiteSignIn("example.com", "a=1", 0, renewUrl = "https://www.example.com/account/login?x=1")
        val live = mapOf("https://www.example.com/account/login" to "__Host-sid=2; a=1")
        val removals = SiteSignIns.removals(signIn) { live[it] }
        assertTrue(removals.all { "Max-Age=0" in it.setCookie && it.setCookie.contains("; Secure") })
        assertTrue(SiteSignIns.CookieRemoval("https://www.example.com/", "__Host-sid=; Max-Age=0; Path=/; Secure") in removals)
        assertTrue(SiteSignIns.CookieRemoval("https://example.com/", "a=; Max-Age=0; Path=/; Secure; Domain=example.com") in removals)
        assertTrue(removals.any { it.setCookie == "a=; Max-Age=0; Path=/account; Secure" })
    }

    @Test
    fun `a link in a feed never takes the sign-in service's cookies along`() {
        val withService = standaard.copy(hosts = listOf("login.example.net"))
        val live = { _: String -> "account=1" }
        assertNull(SiteSignIns.cookieFor("https://login.example.net/delete", listOf(withService), renewing = false, live))
        assertEquals("account=1", SiteSignIns.cookieFor("https://login.example.net/renew", listOf(withService), renewing = true, live))
    }
}
