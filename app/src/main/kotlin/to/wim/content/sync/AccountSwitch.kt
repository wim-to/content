package to.wim.content.sync

/** An account as this device knows it: its id (the part of a device key before the dot) and its address. */
data class AccountRef(
    val id: String,
    val email: String?,
)

/**
 * Asked before an emailed link signs in as [email]. [replaces]: whose library this device holds and
 * would lose ("" when that has no address); null when the library here is added to the account.
 * [empty]: nothing is here to add or lose, only what the user adds from now on.
 */
data class SignInQuestion(
    val email: String,
    val replaces: String?,
    val empty: Boolean = false,
)

/**
 * Whose library is on this device. What is here (the library, the Instapaper connection, the
 * people shared with) belongs to the account this device last synced with, so it isn't carried
 * into another one: not by an emailed link for another address while signed in, and not by signing
 * out (or deleting the synced data) and signing in to another account. A device key is
 * "<account id>.<secret>"; a new key for the same account is not a switch.
 */
object AccountSwitch {
    /** What a sync does first, for the account now signed in. */
    enum class Step {
        /** The same account as before: sync goes on from the last synced copy. */
        Keep,

        /**
         * Just signed in to the account this device had, or its first, or the library here isn't the one that was last
         * synced: it is combined with the account's.
         */
        Combine,

        /** Another account than the one this device had: it starts empty and the account's library comes down. */
        Replace,
    }

    fun switches(
        before: String?,
        after: String?,
    ): Boolean = before != null && after != null && idOf(before) != idOf(after)

    fun idOf(key: String): String = key.substringBefore('.')

    /**
     * [last] is the account this device last synced with (kept through signing out; null when it
     * never had one), [now] the one signed in, [keyChanged] whether the device key changed while
     * the app runs (signed in, or a new link). The same address is the same person's account even
     * with another id (signed in again after Delete synced data), so it still combines.
     *
     * [owner] is the account id stored in the library itself. The last synced copy is kept in another
     * file: it only says what was removed here while both are this account's. When Android found the
     * library damaged and started an empty one, that has no owner, and going on would remove every
     * feed and article from the account and all its devices.
     */
    fun step(
        last: AccountRef?,
        now: AccountRef,
        keyChanged: Boolean,
        owner: String?,
    ): Step =
        when {
            last != null && !same(last, now) -> Step.Replace
            keyChanged -> Step.Combine
            // [last] null with an owner: the library was restored on this phone (backups leave [last] out), as
            // old as that backup. Both null: from before either was remembered.
            (last != null || owner != null) && (last?.id != now.id || owner != now.id) -> Step.Combine
            else -> Step.Keep
        }

    /** What to ask before [now] signs in with an emailed link, or null to go on without asking. */
    fun question(
        last: AccountRef?,
        now: AccountRef,
        /** Whether an account is signed in here now. */
        signedIn: Boolean,
        /** The address this device last asked a link for. */
        asked: String?,
        hasLibrary: Boolean,
    ): SignInQuestion? {
        val email = now.email.orEmpty()
        val replaces = step(last, now, keyChanged = true, owner = null) == Step.Replace
        // A link someone else sent would otherwise take this library, or all that is added later, into their account.
        val expected = (signedIn && !replaces) || (asked != null && asked.trim().equals(email.trim(), ignoreCase = true))
        return when {
            hasLibrary && replaces -> SignInQuestion(email, last?.email.orEmpty())
            expected -> null
            else -> SignInQuestion(email, null, empty = !hasLibrary)
        }
    }

    private fun same(
        a: AccountRef,
        b: AccountRef,
    ): Boolean {
        if (a.id == b.id) return true
        val first = a.email?.trim()?.lowercase().orEmpty()
        return first.isNotEmpty() && first == b.email?.trim()?.lowercase()
    }
}
