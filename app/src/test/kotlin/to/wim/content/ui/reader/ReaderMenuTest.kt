package to.wim.content.ui.reader

import org.junit.Assert.assertEquals
import org.junit.Test
import to.wim.content.ui.reader.ReaderMenu.Entry

class ReaderMenuTest {
    @Test
    fun `a saved article keeps the text switch when its feed sent more than an intro`() {
        assertEquals(
            listOf(Entry.ToggleText, Entry.OpenInBrowser, Entry.Report, Entry.Remove),
            ReaderMenu.entries(feedArticle = false, saved = true, hasLink = true, longText = true, canSignIn = false, canReport = true),
        )
    }

    @Test
    fun `a feed article not saved can be marked unread and switch its text`() {
        assertEquals(
            listOf(Entry.MarkUnread, Entry.ToggleText, Entry.OpenInBrowser, Entry.SignIn, Entry.Report),
            ReaderMenu.entries(feedArticle = true, saved = false, hasLink = true, canSignIn = true, canReport = true),
        )
    }

    @Test
    fun `once saved, also right after Save in the reader, it is a saved article's menu`() {
        val saved = listOf(Entry.OpenInBrowser, Entry.Report, Entry.Remove)
        assertEquals(saved, ReaderMenu.entries(feedArticle = true, saved = true, hasLink = true, canSignIn = false, canReport = true))
        // The same as one opened from Saved.
        assertEquals(saved, ReaderMenu.entries(feedArticle = false, saved = true, hasLink = true, canSignIn = false, canReport = true))
    }

    @Test
    fun `signed in to the site, it offers to sign in again instead`() {
        assertEquals(
            listOf(Entry.OpenInBrowser, Entry.SignInAgain, Entry.Report, Entry.Remove),
            ReaderMenu.entries(feedArticle = false, saved = true, hasLink = true, canSignIn = true, canReport = true, signedIn = true),
        )
    }

    @Test
    fun `without a link only what needs none`() {
        assertEquals(listOf(Entry.MarkUnread), ReaderMenu.entries(feedArticle = true, saved = false, hasLink = false, canSignIn = false, canReport = false))
    }

    @Test
    fun `a newsletter feed's article has no text switch, sign-in or report, and shows its original email`() {
        assertEquals(
            listOf(Entry.MarkUnread, Entry.OriginalEmail),
            ReaderMenu.entries(feedArticle = true, saved = false, hasLink = true, canSignIn = true, canReport = true, newsletter = true),
        )
        assertEquals(
            listOf(Entry.OriginalEmail, Entry.Remove),
            ReaderMenu.entries(feedArticle = true, saved = true, hasLink = true, canSignIn = true, canReport = true, signedIn = true, newsletter = true),
        )
    }

    @Test
    fun `an email or PDF from Instapaper has no public report`() {
        assertEquals(
            listOf(Entry.OpenInBrowser, Entry.Remove),
            ReaderMenu.entries(feedArticle = false, saved = true, hasLink = true, canSignIn = false, canReport = true, private = true),
        )
    }

    @Test
    fun `a newsletter feed's email offers Unsubscribe after Show original email, other articles never`() {
        assertEquals(
            listOf(Entry.MarkUnread, Entry.OriginalEmail, Entry.Unsubscribe),
            ReaderMenu.entries(feedArticle = true, saved = false, hasLink = true, canSignIn = true, canReport = true, newsletter = true, canUnsubscribe = true),
        )
        assertEquals(
            listOf(Entry.OriginalEmail, Entry.Unsubscribe, Entry.Remove),
            ReaderMenu.entries(feedArticle = true, saved = true, hasLink = true, canSignIn = false, canReport = false, newsletter = true, canUnsubscribe = true),
        )
        assertEquals(
            listOf(Entry.MarkUnread, Entry.ToggleText, Entry.OpenInBrowser, Entry.SignIn, Entry.Report),
            ReaderMenu.entries(feedArticle = true, saved = false, hasLink = true, canSignIn = true, canReport = true, canUnsubscribe = true),
        )
    }
}
