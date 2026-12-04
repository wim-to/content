package to.wim.content.sync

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
}
