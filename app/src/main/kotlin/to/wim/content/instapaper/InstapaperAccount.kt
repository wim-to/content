package to.wim.content.instapaper

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.retry
import kotlinx.coroutines.flow.stateIn
import okhttp3.OkHttpClient
import java.io.IOException

/**
 * The token is kept in its own file, which data_extraction_rules.xml keeps out of backups and phone
 * transfers. Signed in to a Content account, it is also kept in the account's synced settings, so
 * every device of the account is connected at once (sync/SharedInstapaper.kt).
 */
private val Context.instapaperDataStore: DataStore<Preferences> by preferencesDataStore(name = "instapaper")

sealed interface InstapaperState {
    /** Not read from storage yet. */
    data object Loading : InstapaperState

    data object SignedOut : InstapaperState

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
            .retry(3) { it is IOException }
            .catch { error -> if (error is IOException) emit(emptyPreferences()) else throw error }
            .map { prefs -> stateOf(prefs) }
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

    /** Keeps [session] as this device's sign-in: from Instapaper's sign-in page, or from another device through the Content account. */
    suspend fun adopt(session: InstapaperSession) {
        dataStore.edit { prefs ->
            prefs[TOKEN] = session.token
            prefs[USERNAME] = session.username
            if (session.userId != null) prefs[USER_ID] = session.userId else prefs.remove(USER_ID)
        }
    }

    /** The signed-in account once read from storage, or null. */
    suspend fun session(): InstapaperSession? = (state.first { it != InstapaperState.Loading } as? InstapaperState.SignedIn)?.session

    /** Disconnects Instapaper on this device, and through the next sync on the account's others. The Content account stays signed in (#166). */
    suspend fun signOut() = signOut(only = null)

    /** Instapaper refused [token]: signs out, unless there is a newer sign-in (from another device) by now. */
    suspend fun refused(token: String) = signOut(only = token)

    private suspend fun signOut(only: String?) {
        dataStore.edit { prefs ->
            if (only != null && prefs[TOKEN] != only) return@edit
            prefs.remove(TOKEN)
            prefs.remove(USER_ID)
            prefs.remove(USERNAME)
        }
    }

    private fun stateOf(prefs: Preferences): InstapaperState {
        val token = prefs[TOKEN]
        return if (token.isNullOrEmpty()) {
            InstapaperState.SignedOut
        } else {
            InstapaperState.SignedIn(InstapaperSession(token, prefs[USER_ID], prefs[USERNAME].orEmpty()))
        }
    }

    private companion object {
        val TOKEN = stringPreferencesKey("token")
        val USERNAME = stringPreferencesKey("username")
        val USER_ID = longPreferencesKey("user_id")
        val PENDING_STATE = stringPreferencesKey("pending_state")
    }
}
