package to.wim.content.sync

/**
 * Signing in to another account while signed in (an emailed link for another address): the library
 * on this device belongs to the account it was signed in to, so it isn't carried into the new one.
 * A device key is "<account id>.<secret>"; a new key for the same account is not a switch.
 */
object AccountSwitch {
    fun switches(
        before: String?,
        after: String?,
    ): Boolean = before != null && after != null && accountIdOf(before) != accountIdOf(after)

    private fun accountIdOf(key: String): String = key.substringBefore('.')
}
