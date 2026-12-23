package to.wim.content.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.MutablePreferences
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.preferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.retry
import kotlinx.coroutines.flow.stateIn
import to.wim.content.sync.SyncSettings
import java.io.IOException

private val Context.settingsDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "settings",
    // A damaged file never reads again: the defaults, until the account's settings come back with a sync.
    corruptionHandler = ReplaceFileCorruptionHandler { preferencesOf(SYNCED_BASE to SettingsStore.LOST) },
)

private val SYNCED_BASE = stringPreferencesKey("synced_base")

/** The user's settings, stored with DataStore. */
class SettingsStore(
    context: Context,
    scope: CoroutineScope,
) {
    private val dataStore = context.applicationContext.settingsDataStore

    /** `null` until read for the first time, so the first frame never shows the wrong theme. */
    val settings: StateFlow<Settings?> =
        dataStore.data
            // A read that fails once must not pass for settings that are empty: those would sync.
            .retry(3) { it is IOException }
            .catch { error -> if (error is IOException) emit(emptyPreferences()) else throw error }
            .map(::read)
            .distinctUntilChanged()
            .stateIn(scope, SharingStarted.Eagerly, null)

    suspend fun setThemeMode(mode: ThemeMode) = edit { it[THEME_MODE] = mode.name }

    suspend fun setDynamicColor(enabled: Boolean) = edit { it[DYNAMIC_COLOR] = enabled }

    suspend fun setReaderStyle(style: ReaderStyle) =
        edit {
            it[READER_FONT] = style.font.name
            it[READER_TEXT_SIZE] = style.textSize
            it[READER_SPACING] = style.spacing.name
            it[READER_BACKGROUND] = style.background.name
            it[READER_AUTO_DARK] = style.autoDark
        }

    suspend fun setUnreadOnly(unreadOnly: Boolean) = edit { it[UNREAD_ONLY] = unreadOnly }

    suspend fun setFullArticles(enabled: Boolean) = edit { it[FULL_ARTICLES] = enabled }

    suspend fun setShowImages(enabled: Boolean) = edit { it[SHOW_IMAGES] = enabled }

    suspend fun setMarkReadOnScroll(enabled: Boolean) = edit { it[MARK_READ_ON_SCROLL] = enabled }

    suspend fun setAlwaysOpenWebsite(enabled: Boolean) = edit { it[ALWAYS_OPEN_WEBSITE] = enabled }

    suspend fun setNewsletterUnread(enabled: Boolean) = edit { it[NEWSLETTER_UNREAD] = enabled }

    /** The hidden words after a change in their dialog, which opened with [opened]. */
    suspend fun changeHiddenWords(
        opened: List<String>,
        edited: List<String>,
    ) = edit { it[HIDDEN_WORDS] = ArticleFilter.text(ArticleFilter.merged(opened, edited, ArticleFilter.words(it[HIDDEN_WORDS].orEmpty()))) }

    suspend fun setNewsletterSenders(text: String) = edit { it[NEWSLETTER_SENDERS] = text }

    suspend fun setListView(view: ListView) = edit { it[LIST_VIEW] = view.name }

    suspend fun setNotifyShared(enabled: Boolean) = edit { it[NOTIFY_SHARED] = enabled }

    /** What was imported from [service], or null to forget it (disconnected). */
    suspend fun setImport(
        service: String,
        record: ServiceImport?,
    ) = edit {
        val all = ServiceSettings.readImports(it[IMPORTS])
        it[IMPORTS] = ServiceSettings.writeImports(if (record == null) all - service else all + (service to record))
    }

    /** Counts one more pick of a share app in Content's share sheet ([ShareApps.idOf]). */
    suspend fun countShare(app: String) = edit { it[SHARE_COUNTS] = ShareApps.encode(ShareApps.count(ShareApps.decode(it[SHARE_COUNTS]), app)) }

    /** Remembers that [email] was just shared with (#235), first among the recipients. */
    suspend fun rememberRecipient(email: String) = edit { it[RECIPIENTS] = Recipients.encode(Recipients.remember(Recipients.decode(it[RECIPIENTS]).orEmpty(), email)) }

    /** Forgets [email] as a recipient: no longer offered, on every device (synced). */
    suspend fun forgetRecipient(email: String) = edit { it[RECIPIENTS] = Recipients.encode(Recipients.forget(Recipients.decode(it[RECIPIENTS]).orEmpty(), email)) }

    /**
     * Takes the synced settings from another device (see SyncSettings.applyTo); the rest stays as it
     * is. [merge] makes them from this device's settings in the same step, so one the user changes
     * at that very moment isn't put back; it also says whether Instapaper was just connected. [base] is
     * what they were merged with (SyncManager.settingsNote), kept in the same step ([syncedBase]).
     */
    suspend fun applySynced(
        base: String?,
        merge: (Settings) -> Pair<Map<String, String>, Boolean>,
    ): Map<String, String> {
        var merged = emptyMap<String, String>()
        edit { prefs ->
            val current = read(prefs)
            val (values, connected) = merge(current)
            merged = values
            if (base == null) prefs.remove(SYNCED_BASE) else prefs[SYNCED_BASE] = base
            val s = SyncSettings.applyTo(current, values, connected)
            if (s != current) {
                prefs[THEME_MODE] = s.appearance.themeMode.name
                prefs[DYNAMIC_COLOR] = s.appearance.dynamicColor
                prefs[READER_FONT] = s.reader.font.name
                prefs[READER_TEXT_SIZE] = s.reader.textSize
                prefs[READER_SPACING] = s.reader.spacing.name
                prefs[READER_BACKGROUND] = s.reader.background.name
                prefs[READER_AUTO_DARK] = s.reader.autoDark
                prefs[UNREAD_ONLY] = s.unreadOnly
                prefs[FULL_ARTICLES] = s.fullArticles
                prefs[SHOW_IMAGES] = s.showImages
                prefs[MARK_READ_ON_SCROLL] = s.markReadOnScroll
                prefs[ALWAYS_OPEN_WEBSITE] = s.alwaysOpenWebsite
                prefs[NEWSLETTER_UNREAD] = s.newsletterUnread
                prefs[HIDDEN_WORDS] = s.hiddenWords
                prefs[NEWSLETTER_SENDERS] = s.newsletterSenders
                prefs[LIST_VIEW] = s.listView.name
                prefs[IMPORTS] = ServiceSettings.writeImports(s.imports)
                prefs[RECIPIENTS] = Recipients.encode(s.recipients)
            }
        }
        return merged
    }

    /**
     * Forgets what belongs to the account this device had, when another one signs in
     * (sync/AccountSwitch.kt): the people shared with, the hidden words, the newsletter senders and
     * what was imported. How the app looks stays.
     */
    suspend fun forgetPersonal() =
        edit {
            it.remove(RECIPIENTS)
            it.remove(HIDDEN_WORDS)
            it.remove(NEWSLETTER_SENDERS)
            it.remove(IMPORTS)
        }

    /** What was imported from [service], as stored now: [settings] may still be a moment behind. */
    suspend fun importOf(service: String): ServiceImport? = read(dataStore.data.first()).imports[service]

    /** The account's settings these were last merged with, or null: the library's own base may be older. */
    suspend fun syncedBase(): String? = dataStore.data.first()[SYNCED_BASE]

    /** Forgets when the last sync was and what the settings were merged with, for a new sign-in. */
    suspend fun forgetSynced() =
        edit {
            it.remove(LAST_SYNCED_AT)
            it.remove(SYNCED_BASE)
        }

    suspend fun setLastSyncedAt(time: Long) = edit { it[LAST_SYNCED_AT] = time }

    /** A change that has begun is finished, also when the screen that made it closes. */
    private suspend fun edit(change: (MutablePreferences) -> Unit) {
        withContext(NonCancellable) { dataStore.edit(change) }
    }

    private fun read(p: Preferences): Settings {
        val defaults = Settings()
        return Settings(
            appearance =
                Appearance(
                    themeMode = enumOr(p[THEME_MODE], defaults.appearance.themeMode),
                    dynamicColor = p[DYNAMIC_COLOR] ?: defaults.appearance.dynamicColor,
                ),
            reader =
                ReaderStyle(
                    font = enumOr(p[READER_FONT], defaults.reader.font),
                    spacing = enumOr(p[READER_SPACING], defaults.reader.spacing),
                    background = enumOr(p[READER_BACKGROUND], defaults.reader.background),
                    autoDark = p[READER_AUTO_DARK] ?: defaults.reader.autoDark,
                ).withTextSize(p[READER_TEXT_SIZE] ?: defaults.reader.textSize),
            unreadOnly = p[UNREAD_ONLY] ?: defaults.unreadOnly,
            fullArticles = p[FULL_ARTICLES] ?: defaults.fullArticles,
            showImages = p[SHOW_IMAGES] ?: defaults.showImages,
            markReadOnScroll = p[MARK_READ_ON_SCROLL] ?: defaults.markReadOnScroll,
            alwaysOpenWebsite = p[ALWAYS_OPEN_WEBSITE] ?: defaults.alwaysOpenWebsite,
            // Named for its dot in 6.12.0: read once from there.
            newsletterUnread = p[NEWSLETTER_UNREAD] ?: p[NEWSLETTER_DOT_BEFORE] ?: defaults.newsletterUnread,
            hiddenWords = p[HIDDEN_WORDS] ?: defaults.hiddenWords,
            newsletterSenders = p[NEWSLETTER_SENDERS] ?: defaults.newsletterSenders,
            listView = enumOr(p[LIST_VIEW], defaults.listView),
            imports = ServiceSettings.readImports(p[IMPORTS]),
            recipients = Recipients.decode(p[RECIPIENTS]).orEmpty(),
            shareCounts = ShareApps.decode(p[SHARE_COUNTS]),
            notifyShared = p[NOTIFY_SHARED] ?: defaults.notifyShared,
            lastSyncedAt = p[LAST_SYNCED_AT],
        )
    }

    private inline fun <reified T : Enum<T>> enumOr(
        name: String?,
        default: T,
    ): T = enumValues<T>().firstOrNull { it.name == name } ?: default

    companion object {
        /** [syncedBase] after the settings were lost (a damaged file): what they were merged with says nothing any more. */
        const val LOST = "lost"

        private val THEME_MODE = stringPreferencesKey("theme_mode")
        private val DYNAMIC_COLOR = booleanPreferencesKey("dynamic_color")
        private val READER_FONT = stringPreferencesKey("reader_font")
        private val READER_TEXT_SIZE = intPreferencesKey("reader_text_size")
        private val READER_SPACING = stringPreferencesKey("reader_spacing")
        private val READER_BACKGROUND = stringPreferencesKey("reader_background")
        private val READER_AUTO_DARK = booleanPreferencesKey("reader_auto_dark")
        private val UNREAD_ONLY = booleanPreferencesKey("unread_only")
        private val FULL_ARTICLES = booleanPreferencesKey("full_articles")
        private val SHOW_IMAGES = booleanPreferencesKey("show_images")
        private val MARK_READ_ON_SCROLL = booleanPreferencesKey("mark_read_on_scroll")
        private val ALWAYS_OPEN_WEBSITE = booleanPreferencesKey("always_open_website")
        private val NEWSLETTER_UNREAD = booleanPreferencesKey("newsletter_unread")
        private val NEWSLETTER_DOT_BEFORE = booleanPreferencesKey("newsletter_dot")
        private val HIDDEN_WORDS = stringPreferencesKey("hidden_words")
        private val NEWSLETTER_SENDERS = stringPreferencesKey("newsletter_senders")
        private val LIST_VIEW = stringPreferencesKey("list_view")
        private val IMPORTS = stringPreferencesKey("service_imports")
        private val RECIPIENTS = stringPreferencesKey("share_recipients")
        private val SHARE_COUNTS = stringPreferencesKey("share_counts")
        private val NOTIFY_SHARED = booleanPreferencesKey("notify_shared")
        private val LAST_SYNCED_AT = longPreferencesKey("last_synced_at")
    }
}
