package to.wim.content.sync

import android.content.Context
import android.database.SQLException
import androidx.datastore.core.DataStore
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.MutablePreferences
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.retryWhen
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.OkHttpClient
import java.io.IOException

/**
 * This device's key to the Content account, and the account's email address, in their own file,
 * which data_extraction_rules.xml keeps out of backups and phone transfers.
 */
private val Context.accountDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "account",
    // A damaged file never reads again: signed out, and signing in works.
    corruptionHandler = ReplaceFileCorruptionHandler { emptyPreferences() },
)

/** Signed in to a Content account: this device's key, and the email address when there is one. */
data class AccountSession(
    val key: String,
    val email: String? = null,
)

sealed interface AccountState {
    /** Not read from storage yet. */
    data object Loading : AccountState

    data object SignedOut : AccountState

    data class SignedIn(
        val session: AccountSession,
    ) : AccountState
}

/** The result of an emailed link opened on this device, shown once. */
enum class AccountNotice { SignedIn, EmailAdded, LinkExpired, EmailTaken, OtherAccount, Failed }

/**
 * The Content account on this device (#166): signed in with an emailed link, or opened by signing
 * in with Instapaper (docs/account.md). Instapaper is only a connected service: connecting or
 * disconnecting it doesn't change the account. SyncManager syncs with [state]'s key.
 */
class ContentAccount(
    context: Context,
    scope: CoroutineScope,
    private val http: OkHttpClient,
    private val links: EmailLinks = EmailLinks(http),
    /** The id of the account the library here belongs to, which came along with it when it was restored from a backup. */
    private val owner: suspend () -> String? = { null },
    /** Whether this device holds something of the user's own: feeds, saved articles, a connected Instapaper, hidden words. */
    private val hasLibrary: suspend () -> Boolean = { false },
) {
    private val dataStore = context.applicationContext.accountDataStore

    val state: StateFlow<AccountState> =
        dataStore.data
            .retryWhen { error, attempt ->
                // Not read is not signed out: that would forget what was synced. Until it can be read, nothing syncs.
                if (error is IOException && attempt >= READ_RETRIES) delay(RETRY_MS)
                error is IOException
            }
            .map { prefs -> prefs[KEY]?.takeIf { it.isNotEmpty() }?.let { AccountState.SignedIn(AccountSession(it, prefs[EMAIL])) } ?: AccountState.SignedOut }
            .distinctUntilChanged()
            .stateIn(scope, SharingStarted.Eagerly, AccountState.Loading)

    private val noticeFlow = MutableStateFlow<AccountNotice?>(null)
    val notice: StateFlow<AccountNotice?> = noticeFlow

    fun clearNotice() {
        noticeFlow.value = null
    }

    /** The signed-in account once read from storage, or null. */
    suspend fun session(): AccountSession? = (state.first { it != AccountState.Loading } as? AccountState.SignedIn)?.session

    /** Emails a sign-in link to [email] (or, signed in, a link that adds it to this account). */
    suspend fun sendLink(email: String) {
        val key = session()?.key
        try {
            links.send(email, key)
        } catch (e: SyncException) {
            // Signed out on another device: this phone's key says nothing any more, so an ordinary sign-in link.
            if (e.problem != SyncProblem.SignedOut || key == null) throw e
            links.send(email, null)
        }
        dataStore.edit { it[LINK_ASKED] = email.trim() }
    }

    /** [sendLink], with what came of it for the screen. */
    suspend fun trySendLink(email: String): LinkSent =
        try {
            sendLink(email)
            LinkSent.Sent
        } catch (_: TooSoonException) {
            LinkSent.TooSoon
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            LinkSent.Failed
        }

    private val questionFlow = MutableStateFlow<SignInQuestion?>(null)

    /** A sign-in link was opened that nobody asked for here, or that would replace this device's library: asked first. */
    val question: StateFlow<SignInQuestion?> = questionFlow

    private var answer: CompletableDeferred<Boolean>? = null

    /** The answer to [question]. */
    fun answerQuestion(yes: Boolean) {
        answer?.complete(yes)
    }

    private suspend fun ask(question: SignInQuestion): Boolean {
        val asked = CompletableDeferred<Boolean>().also { answer = it }
        questionFlow.value = question
        return try {
            asked.await()
        } finally {
            questionFlow.value = null
        }
    }

    /** One link at a time: a second one waits for the answer to the first one's question. */
    private val finishing = Mutex()

    /** Finishes an emailed link opened on this device. */
    suspend fun finish(link: String) = finishing.withLock { finishLink(link) }

    /** A question the app closed on is asked again: its link only worked once. */
    suspend fun askAgain() =
        finishing.withLock {
            val prefs = dataStore.data.first()
            val key = prefs[PENDING_KEY] ?: return@withLock
            try {
                noticeFlow.value = signIn(AccountSession(key, prefs[PENDING_EMAIL]), session()) ?: return@withLock
            } catch (e: IOException) {
                noticeFlow.value = AccountNotice.Failed
            } catch (e: SQLException) {
                noticeFlow.value = AccountNotice.Failed
            }
        }

    private suspend fun finishLink(link: String) {
        val token = EmailLinks.tokenOf(link)
        if (token == null) {
            noticeFlow.value = AccountNotice.Failed
            return
        }
        noticeFlow.value =
            try {
                val before = session()
                val result = links.finish(token, before?.key)
                if (result.key != null) {
                    signIn(AccountSession(result.key, result.email), before) ?: return
                } else {
                    dataStore.edit { if (it[KEY] == before?.key) it[EMAIL] = result.email }
                    AccountNotice.EmailAdded
                }
            } catch (e: EmailLinkException) {
                e.notice
            } catch (e: IOException) {
                AccountNotice.Failed
            } catch (e: SQLException) {
                AccountNotice.Failed
            }
    }

    /** Signs in to [now] with the key a link gave, after the question when it needs one; null when the answer was no. */
    private suspend fun signIn(
        now: AccountSession,
        before: AccountSession?,
    ): AccountNotice? {
        val last = lastAccount() ?: before?.let { AccountRef(AccountSwitch.idOf(it.key), it.email) }
        val question = AccountSwitch.question(last, AccountRef(AccountSwitch.idOf(now.key), now.email), before != null, dataStore.data.first()[LINK_ASKED], hasLibrary())
        if (question != null) {
            dataStore.edit {
                it.forgetPending(now.key)
                it[PENDING_KEY] = now.key
                now.email?.let { email -> it[PENDING_EMAIL] = email }
            }
            if (!ask(question)) {
                dataStore.edit { it.forgetPending(now.key) }
                // The key this link gave is of no use to anyone now.
                runCatching { AccountClient(http, now.key).signOut() }
                return null
            }
            // The question can have waited for days: a key that was signed out meanwhile must not replace anything here.
            if (refused(now.key)) {
                dataStore.edit { it.forgetPending(now.key) }
                return AccountNotice.Failed
            }
        }
        dataStore.edit {
            // The old account forgets this device, also when the app closes before the switch is done.
            it[KEY]?.takeIf { old -> AccountSwitch.switches(old, now.key) }?.let { old -> it[LEFT_KEYS] = it[LEFT_KEYS].orEmpty() + old }
            it[KEY] = now.key
            now.email?.let { email -> it[EMAIL] = email }
            it.remove(LINK_ASKED)
            it.forgetPending(now.key)
        }
        return AccountNotice.SignedIn
    }

    private suspend fun refused(key: String): Boolean =
        try {
            AccountClient(http, key).readItems(NO_ROWS_SINCE)
            false
        } catch (e: SyncException) {
            e.problem == SyncProblem.SignedOut
        }

    /** The question is over; another sign-in than [now] that still waited is given up, which the server is told later. */
    private fun MutablePreferences.forgetPending(now: String) {
        this[PENDING_KEY]?.takeIf { it != now }?.let { this[LEFT_KEYS] = this[LEFT_KEYS].orEmpty() + it }
        remove(PENDING_KEY)
        remove(PENDING_EMAIL)
    }

    /** The account this device last synced with, kept through signing out ([AccountSwitch]); null when it never had one. */
    suspend fun lastAccount(): AccountRef? =
        dataStore.data.first().let { prefs -> prefs[LAST_ID]?.takeIf { it.isNotEmpty() }?.let { AccountRef(it, prefs[LAST_EMAIL]) } }
            ?: owner()?.let { AccountRef(it, null) }

    /** Keys that were signed out here while the server may not know yet (offline): it is told later ([signedOutOnServer]). */
    suspend fun signOutsToSend(): Set<String> = dataStore.data.first()[LEFT_KEYS].orEmpty()

    suspend fun signOutOnServerLater(key: String) {
        dataStore.edit { it[LEFT_KEYS] = it[LEFT_KEYS].orEmpty() + key }
    }

    suspend fun signedOutOnServer(key: String) {
        dataStore.edit { it[LEFT_KEYS] = it[LEFT_KEYS].orEmpty() - key }
    }

    /** Remembers [ref] as the account whose library is on this device. */
    suspend fun rememberLast(ref: AccountRef) {
        if (lastAccount() == ref) return
        dataStore.edit {
            it[LAST_ID] = ref.id
            if (ref.email != null) it[LAST_EMAIL] = ref.email else it.remove(LAST_EMAIL)
        }
    }

    /** Forgets this device's key here (SyncManager forgets what was synced). Whose library is here is remembered. */
    suspend fun forget() {
        dataStore.edit {
            it.remove(KEY)
            it.remove(EMAIL)
        }
    }

    private companion object {
        val KEY = stringPreferencesKey("key")
        val EMAIL = stringPreferencesKey("email")
        val LAST_ID = stringPreferencesKey("last_id")
        val LAST_EMAIL = stringPreferencesKey("last_email")
        val LINK_ASKED = stringPreferencesKey("link_asked")

        /** What a sign-in link gave while its question waits for an answer. */
        val PENDING_KEY = stringPreferencesKey("pending_key")
        val PENDING_EMAIL = stringPreferencesKey("pending_email")
        val LEFT_KEYS = stringSetPreferencesKey("left_keys")
        /** Newer than any account's rows, and still a number the server takes: only the key matters. */
        const val NO_ROWS_SINCE = 999_999_999_999_999L
        const val READ_RETRIES = 3L

        /** A file that can't be read is tried again this often. */
        const val RETRY_MS = 30_000L
    }
}
