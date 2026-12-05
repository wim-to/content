package to.wim.content.feed

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SignInRenewalsTest {
    private val signIn = SiteSignIn("standaard.be", "sid=1", 1, "https://www.standaard.be/auth/login", listOf("login.mediahuis.be"))
    private var clock = 0L
    private val opened = mutableListOf<String>()

    private fun renewals(end: String?) =
        SignInRenewals(open = { url ->
            opened += url
            end
        }, now = { clock })

    @Test
    fun `renewed when the sign-in comes back to the site`() {
        assertTrue(runBlocking { renewals("https://www.standaard.be/cnt/1").renew(signIn) })
        assertEquals(listOf("https://www.standaard.be/auth/login"), opened)
    }

    @Test
    fun `not renewed when the service asks to sign in, or nothing opens`() {
        assertFalse(runBlocking { renewals("https://login.mediahuis.be/login").renew(signIn) })
        assertFalse(runBlocking { renewals(null).renew(signIn) })
    }

    @Test
    fun `a sign-in without a place to renew it is left alone`() {
        assertFalse(runBlocking { renewals("https://www.standaard.be/").renew(signIn.copy(renewUrl = null)) })
        assertTrue(opened.isEmpty())
    }

    @Test
    fun `tries a site at most once in a while`() {
        val failing = renewals("https://login.mediahuis.be/login")
        assertFalse(runBlocking { failing.renew(signIn) })
        clock += 60_000
        assertFalse(runBlocking { failing.renew(signIn) })
        assertEquals(1, opened.size)
        clock += SignInRenewals.WAIT_MS
        runBlocking { failing.renew(signIn) }
        assertEquals(2, opened.size)
    }
}
