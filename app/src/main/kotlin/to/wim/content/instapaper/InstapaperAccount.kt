package to.wim.content.instapaper

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.MutablePreferences
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.preferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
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
import okhttp3.OkHttpClient
import to.wim.content.sync.SharedInstapaper
import java.io.IOException

/**
 * The token is kept in its own file, which data_extraction_rules.xml keeps out of backups and phone
 * transfers. Signed in to a Content account, it is also kept in the account's synced settings, so
 * every device of the account is connected at once (sync/SharedInstapaper.kt).
 */
private val Context.instapaperDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "instapaper",
    corruptionHandler = ReplaceFileCorruptionHandler { preferencesOf(UNREADABLE to true) },
)

/** Set when Android found the file damaged: that is no sign-out, and mustn't disconnect the account's other devices. */
private val UNREADABLE = booleanPreferencesKey("unreadable")

sealed interface InstapaperState {
    /** Not read from storage yet. */
    data object Loading : InstapaperState

    data object SignedOut : InstapaperState

    /** The file with the sign-in can't be read (now): not known whether there is one. The account's sign-in repairs it. */
    data object Unreadable : InstapaperState

    data class SignedIn(
        val session: InstapaperSession,
    ) : InstapaperState
}

/** The result of coming back from Instapaper's sign-in page, shown once. */
enum class InstapaperNotice { SignedIn, Failed }

/**
 * The user's Instapaper account on this phone: sign in and sign out. Its reading list is synced by
 * services/ServiceManager.kt.
 */
class InstapaperAccount(
    context: Context,
    private val scope: CoroutineScope,
    private val http: OkHttpClient,
) {
    private val dataStore = context.applicationContext.instapaperDataStore

    val state: StateFlow<InstapaperState> =
        dataStore.data
            .map { prefs -> stateOf(prefs) }
            .retryWhen { error, attempt ->
                if (error !is IOException) return@retryWhen false
                if (attempt >= 3) {
                    emit(InstapaperState.Unreadable)
                    delay(RETRY_MS)
                }
                true
            }
            .distinctUntilChanged()
            .stateIn(scope, SharingStarted.Eagerly, InstapaperState.Loading)

    private val noticeFlow = MutableStateFlow<InstapaperNotice?>(null)
    val notice: StateFlow<InstapaperNotice?> = noticeFlow

    fun clearNotice() {
        noticeFlow.value = null
    }

    /** Starts a sign-in: remembers a fresh state and returns Instapaper's sign-in address. */
    suspend fun begin(): String {
        val state = InstapaperAuth.newState()
        dataStore.edit { it[PENDING_STATE] = state }
        return InstapaperAuth.authorizeUrl(state)
    }

    /** Finishes a sign-in with the address Instapaper sent the user back to. */
    suspend fun finish(link: String) {
        val expected = dataStore.data.first()[PENDING_STATE]
        dataStore.edit { it.remove(PENDING_STATE) }
        val answer = InstapaperAuth.parseCallback(link)
        if (answer !is InstapaperAuth.Callback.Code || expected.isNullOrEmpty() || answer.state != expected) {
            noticeFlow.value = InstapaperNotice.Failed
            return
        }
        noticeFlow.value =
            try {
                adopt(InstapaperAuth.exchange(http, answer.code))
                InstapaperNotice.SignedIn
            } catch (e: InstapaperException) {
                InstapaperNotice.Failed
            }
    }

    /** Keeps [session], from Instapaper's sign-in page, as this device's sign-in. */
    private suspend fun adopt(session: InstapaperSession) {
        dataStore.edit { it.signIn(session) }
    }

    private fun MutablePreferences.signIn(session: InstapaperSession) {
        this[TOKEN] = session.token
        this[USERNAME] = session.username
        if (session.userId != null) this[USER_ID] = session.userId else remove(USER_ID)
        remove(UNREADABLE)
    }

    private fun MutablePreferences.signOut() {
        remove(TOKEN)
        remove(USER_ID)
        remove(USERNAME)
        remove(UNREADABLE)
    }

    /**
     * Does what a sync with the Content account asks ([action]), and remembers in the same step
     * what the account had then ([shared], null when nothing): the base for the next sync.
     */
    suspend fun follow(
        action: SharedInstapaper.Action,
        shared: String?,
    ) {
        val now = dataStore.data.first()
        if (action == SharedInstapaper.Action.None && now[SHARED] == shared) return
        dataStore.edit { prefs ->
            when (action) {
                SharedInstapaper.Action.None -> Unit
                SharedInstapaper.Action.SignOut -> {
                    prefs.signOut()
                    // A sync here that ran on meanwhile may have written some of what was seen there again.
                    prefs[FORGET] = true
                }
                is SharedInstapaper.Action.SignIn -> {
                    prefs.signIn(action.session)
                    prefs.remove(FORGET)
                }
            }
            if (shared != null) prefs[SHARED] = shared else prefs.remove(SHARED)
        }
    }

    /** The sign-in the Content account had at the last sync, as [follow] kept it; null when there is none or it can't be read. */
    suspend fun shared(): String? =
        try {
            dataStore.data.first()[SHARED]
        } catch (_: IOException) {
            null
        }

    /** Whether the Content account still has to forget what was seen at the Instapaper that was disconnected here. */
    suspend fun toForget(): Boolean =
        try {
            dataStore.data.first()[FORGET] == true
        } catch (_: IOException) {
            false
        }

    suspend fun forgotten() {
        dataStore.edit { it.remove(FORGET) }
    }

    /** The state once read from storage. */
    suspend fun loaded(): InstapaperState = state.first { it != InstapaperState.Loading }

    /** The signed-in account once read from storage, or null. */
    suspend fun session(): InstapaperSession? = (loaded() as? InstapaperState.SignedIn)?.session

    /** Another Content account takes this device: the connection goes here only. */
    suspend fun leave() {
        dataStore.edit {
            it.signOut()
            it.remove(SHARED)
            it.remove(FORGET)
        }
    }

    /** Disconnects Instapaper on this device, and through the next sync on the account's others. The Content account stays signed in (#166). */
    suspend fun signOut() = signOut(only = null)

    /** Instapaper refused [token]: signs out, unless there is a newer sign-in (from another device) by now. */
    suspend fun refused(token: String) = signOut(only = token)

    private suspend fun signOut(only: String?) {
        dataStore.edit { prefs ->
            if (only != null && prefs[TOKEN] != only) return@edit
            prefs.signOut()
            prefs[FORGET] = true
        }
    }

    private fun stateOf(prefs: Preferences): InstapaperState {
        val token = prefs[TOKEN]
        return when {
            !token.isNullOrEmpty() -> InstapaperState.SignedIn(InstapaperSession(token, prefs[USER_ID], prefs[USERNAME].orEmpty()))
            prefs[UNREADABLE] == true -> InstapaperState.Unreadable
            else -> InstapaperState.SignedOut
        }
    }

    private companion object {
        val TOKEN = stringPreferencesKey("token")
        val USERNAME = stringPreferencesKey("username")
        val USER_ID = longPreferencesKey("user_id")
        val PENDING_STATE = stringPreferencesKey("pending_state")

        /** The Content account's sign-in at the last sync. Here and not with the library, which Android backs up. */
        val SHARED = stringPreferencesKey("shared")
        val FORGET = booleanPreferencesKey("forget")

        /** A file that can't be read is tried again this often. */
        const val RETRY_MS = 30_000L
    }
}
