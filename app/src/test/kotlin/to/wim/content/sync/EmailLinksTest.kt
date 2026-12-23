package to.wim.content.sync

import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class EmailLinksTest {
    @Test
    fun `reads the token of an emailed link`() {
        assertEquals("abc.def", EmailLinks.tokenOf("https://content.wim.to/signin#token=abc.def"))
        assertEquals("abc", EmailLinks.tokenOf("https://content.wim.to/signin#x=1&token=abc"))
        assertNull(EmailLinks.tokenOf("https://content.wim.to/signin"))
        assertNull(EmailLinks.tokenOf("https://evil.example/signin#token=abc"))
        assertNull(EmailLinks.tokenOf("https://content.wim.to/instapaper/callback?code=1"))
    }

    @Test
    fun `reads what a used link gave`() {
        assertEquals(EmailLinkResult("k.s", "me@example.com"), EmailLinks.resultFrom("""{"key":"k.s","email":"me@example.com"}"""))
        assertEquals(EmailLinkResult(null, "me@example.com"), EmailLinks.resultFrom("""{"email":"me@example.com"}"""))
        assertNull(EmailLinks.resultFrom("""{"key":"k.s"}"""))
        assertNull(EmailLinks.resultFrom("not json"))
    }

    @Test
    fun `asks Gravatar for the address in one form`() {
        // SHA-256 of "me@example.com".
        val url = Gravatar.url("  Me@Example.com ")
        assertEquals(Gravatar.url("me@example.com"), url)
        assertEquals(true, url.startsWith("https://gravatar.com/avatar/"))
        assertEquals(true, url.endsWith("?s=96&d=404"))
        assertEquals(64, url.removePrefix("https://gravatar.com/avatar/").substringBefore('?').length)
    }

    @Test
    fun `reads the Gravatar name the feed loader found (#234)`() {
        assertEquals("Ann Example", Gravatar.nameFrom("""{"name":" Ann Example "}"""))
        assertEquals("", Gravatar.nameFrom("""{"name":""}"""))
        assertEquals("", Gravatar.nameFrom("""{}"""))
        assertEquals("", Gravatar.nameFrom("not json"))
    }

    /** Answers every request with [code] and [body], and remembers the last one. */
    private class FakeServer(
        val code: Int,
        val body: String,
    ) {
        var asked: Request? = null
        val http =
            OkHttpClient
                .Builder()
                .addInterceptor { chain ->
                    asked = chain.request()
                    Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("").body(body.toResponseBody()).build()
                }.build()
    }

    @Test
    fun `asking for a second link within a minute has its own answer`() {
        assertThrows(TooSoonException::class.java) { runBlocking { EmailLinks(FakeServer(429, "").http).send("me@example.com", null) } }
        assertThrows(SyncException::class.java) { runBlocking { EmailLinks(FakeServer(502, "").http).send("me@example.com", null) } }
    }

    @Test
    fun `a used link says which account is signed in here`() =
        runBlocking {
            val server = FakeServer(200, """{"email":"me@example.com"}""")
            assertEquals(EmailLinkResult(null, "me@example.com"), EmailLinks(server.http).finish("t", "k.s"))
            assertEquals("Bearer k.s", server.asked?.header("Authorization"))
            EmailLinks(server.http).finish("t", null)
            assertNull(server.asked?.header("Authorization"))
        }

    @Test
    fun `a link for another account than the one here says so`() {
        val e = assertThrows(EmailLinkException::class.java) { runBlocking { EmailLinks(FakeServer(403, "").http).finish("t", "k.s") } }
        assertEquals(AccountNotice.OtherAccount, e.notice)
    }
}
