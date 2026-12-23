package to.wim.content.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AccountSwitchTest {
    @Test
    fun anotherAccountIsASwitch() {
        assertTrue(AccountSwitch.switches("aaa.secret1", "bbb.secret2"))
    }

    @Test
    fun aNewKeyForTheSameAccountIsNot() {
        assertFalse(AccountSwitch.switches("aaa.secret1", "aaa.secret2"))
    }

    @Test
    fun signingInOrOutIsNot() {
        assertFalse(AccountSwitch.switches(null, "aaa.secret"))
        assertFalse(AccountSwitch.switches("aaa.secret", null))
    }

    private val anna = AccountRef("aaa", "anna@example.com")
    private val ben = AccountRef("bbb", "ben@example.com")

    @Test
    fun theSameAccountGoesOnWhereItWas() {
        assertEquals(AccountSwitch.Step.Keep, AccountSwitch.step(anna, anna, keyChanged = false, owner = "aaa"))
    }

    @Test
    fun aLibraryThatIsNotTheOneLastSyncedCombines() {
        // Android found the database damaged and started an empty one: its missing feeds weren't removed by anyone.
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, anna, keyChanged = false, owner = null))
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, anna, keyChanged = false, owner = "bbb"))
    }

    @Test
    fun theSameAddressWithANewAccountCombinesAlsoWhenTheAppWasClosedInBetween() {
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, AccountRef("ccc", "anna@example.com"), keyChanged = false, owner = "aaa"))
    }

    @Test
    fun aDeviceThatNeverHadAnAccountCombines() {
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(null, anna, keyChanged = true, owner = "aaa"))
    }

    @Test
    fun anAccountFromBeforeThisWasRememberedGoesOn() {
        assertEquals(AccountSwitch.Step.Keep, AccountSwitch.step(null, anna, keyChanged = false, owner = null))
    }

    @Test
    fun `a library restored on another phone is combined, as it is older than what the account has`() {
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(null, anna, keyChanged = false, owner = "aaa"))
    }

    @Test
    fun signingInAgainToTheSameAccountCombines() {
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, anna, keyChanged = true, owner = "aaa"))
    }

    @Test
    fun anotherAccountWhileSignedInReplaces() {
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, ben, keyChanged = true, owner = "aaa"))
    }

    @Test
    fun anotherAccountAfterSigningOutReplaces() {
        // The account this device had is remembered through signing out.
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, ben, keyChanged = true, owner = "aaa"))
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, AccountRef("bbb", null), keyChanged = true, owner = "aaa"))
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(AccountRef("aaa", null), AccountRef("bbb", null), keyChanged = true, owner = "aaa"))
    }

    @Test
    fun aSwitchThatWasCutOffIsDoneAgainWhenTheAppStarts() {
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, ben, keyChanged = false, owner = "aaa"))
    }

    @Test
    fun theSameAddressWithANewAccountCombines() {
        // Signed in again after Delete synced data: the address opens a new account, the library is the same person's.
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, AccountRef("ccc", " Anna@Example.com"), keyChanged = true, owner = "aaa"))
    }

    @Test
    fun theAccountIdIsTheKeyUpToTheDot() {
        assertEquals("aaa", AccountSwitch.idOf("aaa.secret"))
    }

    private fun ask(
        last: AccountRef?,
        now: AccountRef,
        signedIn: Boolean = false,
        asked: String? = null,
        hasLibrary: Boolean = true,
    ) = AccountSwitch.question(last, now, signedIn, asked, hasLibrary)

    @Test
    fun aLinkAskedForHereSignsInWithoutAQuestion() {
        assertEquals(null, ask(null, anna, asked = " Anna@example.com"))
        assertEquals(null, ask(anna, anna, signedIn = true))
    }

    @Test
    fun aLinkNobodyAskedForHereIsAskedFirst() {
        assertEquals(SignInQuestion("anna@example.com", null), ask(null, anna))
        assertEquals(SignInQuestion("anna@example.com", null), ask(null, anna, asked = "ben@example.com"))
    }

    @Test
    fun aLinkNobodyAskedForIsAlsoAskedOnAnEmptyDevice() {
        // What is added later would otherwise go to the sender's account.
        assertEquals(SignInQuestion("anna@example.com", null, empty = true), ask(null, anna, hasLibrary = false))
        assertEquals(SignInQuestion("ben@example.com", null, empty = true), ask(anna, ben, signedIn = true, hasLibrary = false))
        assertEquals(null, ask(null, anna, asked = "anna@example.com", hasLibrary = false))
        assertEquals(null, ask(anna, ben, signedIn = true, asked = "ben@example.com", hasLibrary = false))
        assertEquals(null, ask(anna, anna, signedIn = true, hasLibrary = false))
    }

    @Test
    fun anotherAccountIsAlwaysAskedFirst() {
        assertEquals(SignInQuestion("ben@example.com", "anna@example.com"), ask(anna, ben, signedIn = true, asked = "ben@example.com"))
        // A library restored on a new phone knows its account's id only.
        assertEquals(SignInQuestion("ben@example.com", ""), ask(AccountRef("aaa", null), ben, asked = "ben@example.com"))
    }
}
