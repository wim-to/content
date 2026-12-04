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
        assertEquals(AccountSwitch.Step.Keep, AccountSwitch.step(anna, anna, keyChanged = false))
    }

    @Test
    fun aDeviceThatNeverHadAnAccountCombines() {
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(null, anna, keyChanged = true))
    }

    @Test
    fun anAccountFromBeforeThisWasRememberedGoesOn() {
        assertEquals(AccountSwitch.Step.Keep, AccountSwitch.step(null, anna, keyChanged = false))
    }

    @Test
    fun signingInAgainToTheSameAccountCombines() {
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, anna, keyChanged = true))
    }

    @Test
    fun anotherAccountWhileSignedInReplaces() {
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, ben, keyChanged = true))
    }

    @Test
    fun anotherAccountAfterSigningOutReplaces() {
        // The account this device had is remembered through signing out.
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, ben, keyChanged = true))
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, AccountRef("bbb", null), keyChanged = true))
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(AccountRef("aaa", null), AccountRef("bbb", null), keyChanged = true))
    }

    @Test
    fun aSwitchThatWasCutOffIsDoneAgainWhenTheAppStarts() {
        assertEquals(AccountSwitch.Step.Replace, AccountSwitch.step(anna, ben, keyChanged = false))
    }

    @Test
    fun theSameAddressWithANewAccountCombines() {
        // Signed in again after Delete synced data: the address opens a new account, the library is the same person's.
        assertEquals(AccountSwitch.Step.Combine, AccountSwitch.step(anna, AccountRef("ccc", " Anna@Example.com"), keyChanged = true))
    }

    @Test
    fun theAccountIdIsTheKeyUpToTheDot() {
        assertEquals("aaa", AccountSwitch.idOf("aaa.secret"))
    }
}
