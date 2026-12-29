package to.wim.content

import to.wim.content.instapaper.InstapaperText
import to.wim.content.data.InstapaperLinks
import android.app.Application
import android.content.Context
import android.database.SQLException
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.widget.Toast
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.request.crossfade
import to.wim.content.data.FullArticle
import to.wim.content.data.FullArticles
import to.wim.content.data.SharedText
import to.wim.content.data.IconCatalog
import to.wim.content.data.LibraryRepository
import to.wim.content.data.NewsletterAddresses
import to.wim.content.data.SettingsStore
import to.wim.content.feed.FeedFetcher
import to.wim.content.instapaper.InstapaperAccount
import to.wim.content.instapaper.InstapaperState
import to.wim.content.push.PushNotifications
import to.wim.content.data.SiteSignInStore
import to.wim.content.feed.SignInRenewals
import to.wim.content.feed.SiteCookieJar
import to.wim.content.feed.SiteSignIns
import to.wim.content.feed.WebArticleExtractor
import to.wim.content.sync.AccountState
import to.wim.content.sync.ContentAccount
import to.wim.content.ui.DirectShare
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import to.wim.content.services.ServiceManager
import to.wim.content.sync.SyncManager
import to.wim.content.sync.SyncSettings
import okhttp3.OkHttpClient
import java.io.File
import java.io.IOException

class RssReaderApp :
    Application(),
    SingletonImageLoader.Factory {
    /**
     * Pictures in articles and the list (Coil, with its OkHttp network layer). Kept in memory and
     * in the cache folder, which Android may clear and never backs up.
     */
    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader
            .Builder(context)
            .crossfade(true)
            .build()

    /** Process-wide scope for work that must outlive a single screen, such as a refresh. */
    val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default + CoroutineExceptionHandler { context, error ->
        LoggingExceptionHandler.handleException(context, error)
        if (error is SQLException) sayNotSaved()
    })

    /** Stores something for a screen: on a full phone it says so instead of closing the app. */
    suspend fun saving(store: suspend RssReaderApp.() -> Unit) =
        try {
            store()
        } catch (e: IOException) {
            Log.w("RssReader", "Not stored", e)
            sayNotSaved()
        }

    private var saidNotSavedAt = 0L

    /** A change couldn't be written, mostly as the phone is full: said once for several at a time, over any "Saved to". */
    private fun sayNotSaved() {
        Handler(Looper.getMainLooper()).post {
            val now = SystemClock.elapsedRealtime()
            if (saidNotSavedAt != 0L && now - saidNotSavedAt < NOT_SAVED_AGAIN_MS) return@post
            saidNotSavedAt = now
            Toast.makeText(this, R.string.sync_failed_storage, Toast.LENGTH_LONG).show()
        }
    }

    val settings: SettingsStore by lazy { SettingsStore(this, appScope) }

    private val fetcher: FeedFetcher by lazy {
        val version = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull().orEmpty()
        FeedFetcher(
            userAgent = "RSSReader/$version (Android)",
            // The sign-in browser's own cookies, live: one store, renewed as in a browser (2026-11-03).
            // Waits for the sites signed in to, so the first download after a share has them too.
            cookieFor = { url, renewing -> SiteSignIns.cookieFor(url, siteSignIns.loaded(), renewing, SiteCookieJar::cookie) },
            onCookies = SiteCookieJar::keep,
        )
    }

    val library: LibraryRepository by lazy { LibraryRepository(this, appScope, fetch = fetcher::fetch) }

    private val http: OkHttpClient by lazy { OkHttpClient() }

    /** The user's Instapaper account (sign-in, saving, and the saved list). See instapaper/. */
    val instapaper: InstapaperAccount by lazy { InstapaperAccount(this, appScope, http) }


    /** The user's Content account on this device: an emailed sign-in link, or opened by Instapaper (#166). See docs/account.md. */
    val account: ContentAccount by lazy { 
        ContentAccount(this, appScope, http, owner = { library.owner() }, hasLibrary = {
            library.current().let { it.feeds.isNotEmpty() || it.items.isNotEmpty() } ||
                // Also without articles: a connected Instapaper or hidden words would go along as well.
                instapaper.loaded() != InstapaperState.SignedOut ||
                SyncSettings.hasPersonal(SyncSettings.of(settings.settings.filterNotNull().first()))
        })
    }

    /** Sync with the user's Content account. See sync/ and docs/account.md. */
    val sync: SyncManager by lazy {
        SyncManager(this, appScope, library, settings, account, instapaper, http, fetch = fetcher::fetch, onReplace = {
            services.leave()
            push.leftAccount()
            fullArticles.forgetAll()
            // Nor the sites the other account read signed in.
            siteSignIns.loaded().forEach {
                SiteCookieJar.forget(it)
                siteSignIns.remove(it.site)
            }
        }, onSynced = { services.accountSynced() })
    }

    /** Saved's connected service (Instapaper). See services/. */
    val services: ServiceManager by lazy {
        ServiceManager(
            appScope,
            library,
            instapaper,
            http,
            importOf = settings::importOf,
            recordImport = { id, record -> settings.setImport(id, record) },
            markNewslettersUnread = { settings.settings.value?.newsletterUnread == true },
            accountReady = { sync.inStep() },
            sharedNotes = { user, token, own -> sync.sharedNotes(user, token, own) },
            // The one text every device shows for a saved article (data/SharedText.kt), so Instapaper shows it too (#247).
            textOf = { item ->
                SharedText.resolve(
                    saved = true,
                    stored = { sync.storedText(item.key) },
                    extract = { articleText(item.url) },
                    store = { html -> sync.storeText(item.key, html) },
                )?.let { text -> if (NewsletterAddresses.isNewsletterEmail(item.url)) extractor.extract(text, item.url) ?: text else text }
            },
        )
    }

    /** Notifications when something is shared (#235). See push/. */
    val push: PushNotifications by lazy { PushNotifications(this, settings, sync) }

    /** Sites signed in to (#180): their cookies go with requests to them. On this device only. */
    val siteSignIns: SiteSignInStore by lazy { SiteSignInStore(this, appScope) }

    private val instapaperText: InstapaperText by lazy { InstapaperText(http) }

    /**
     * This device's text for the article at [url]: the full article Content extracts from its page,
     * or, for an Instapaper article without a web address (a forwarded email: `InstapaperLinks`),
     * Instapaper's text through the feed loader. Null when there is none.
     */
    suspend fun articleText(url: String): String? {
        val bookmark = InstapaperLinks.bookmarkId(url) ?: return (fullArticles.load(url) as? FullArticle.Loaded)?.html
        val token = instapaper.session()?.token ?: return null
        val accountKey = account.session()?.key ?: return null
        return instapaperText.load(token, bookmark, accountKey)
    }

    /** Whether this device is signed in to the site of [url] (#180). */
    suspend fun signedInTo(url: String): Boolean = SiteSignIns.forUrl(url, siteSignIns.loaded()) != null

    /**
     * Saved item [itemKey]'s text as this device loaded it with a site's sign-in ([own]): when it has
     * clearly more than the account's (a paywall's preview another device or a sign-in that ran out
     * stored, #467, #468), it replaces that one and goes to Instapaper again.
     */
    suspend fun upgradeText(
        itemKey: String,
        own: String,
    ) {
        if (SharedText.upgrade(own, stored = { sync.storedText(itemKey) }, replace = { sync.replaceText(itemKey, it) })) {
            services.resendText(itemKey, own)
        }
    }

    private val extractor: WebArticleExtractor by lazy { WebArticleExtractor(this) }

    val fullArticles: FullArticles by lazy {
        FullArticles(
            File(cacheDir, "articles"),
            fetch = fetcher::fetch,
            // A newsletter's own page is the whole email: extracting would drop parts of it.
            extract = { html, url -> if (NewsletterAddresses.isNewsletterEmail(url)) NewsletterAddresses.emailIn(html) else extractor.extract(html, url) },
            signedIn = { url -> SiteSignIns.forUrl(url, siteSignIns.loaded()) != null },
            renew = { url -> SiteSignIns.forUrl(url, siteSignIns.loaded())?.let { signInRenewals.renew(it) } ?: false },
        )
    }

    /** Renews a site's sign-in through its sign-in service when its articles stop loading (2026-12-05). */
    private val signInRenewals: SignInRenewals by lazy { SignInRenewals(open = fetcher::renew) }

    /** Folder icons (Material Symbols), read from the assets the first time they are needed. */
    val iconCatalog: IconCatalog by lazy {
        IconCatalog.parse(assets.open("material_symbols.txt").bufferedReader().use { it.readText() })
    }

    override fun onCreate() {
        super.onCreate()
        // Read the folder icons in the background now, so the first screen doesn't wait for them.
        appScope.launch { iconCatalog }
        // Notifications (#235): Firebase starts when the build has its settings; signing out turns them off.
        push.start()
        appScope.launch {
            account.state.collect { state -> if (state is AccountState.SignedOut) push.signedOut() }
        }
        // Once signed in and the settings are read: this phone's token to the feed loader again. Also after
        // signing in again (signed out on another device): the feed loader forgot it with the old key.
        appScope.launch {
            settings.settings.filterNotNull().first()
            account.state.map { (it as? AccountState.SignedIn)?.session?.key }.distinctUntilChanged().collect { key -> if (key != null) push.refresh() }
        }
        // Direct share (#235, #256): the people shared with, in other apps' share menus, while signed in;
        // the feed folders in the launcher's menu (#251).
        appScope.launch {
            val folders = library.library.filterNotNull().map { lib -> lib.folders.map { Triple(it.id, it.title, it.icon) } }.distinctUntilChanged()
            combine(settings.settings.filterNotNull(), account.state, folders) { s, state, f ->
                Triple(state is AccountState.SignedIn, s.recipients, s.showImages) to f
            }.distinctUntilChanged().collect { (shown, _) ->
                val (signedIn, recipients, showImages) = shown
                // A failure here must not end the collecting: the next change would never be published (#249).
                runCatching {
                    val lib = library.library.value
                    DirectShare.publish(
                        this@RssReaderApp,
                        if (signedIn) recipients else emptyList(),
                        showImages,
                        sync::profileName,
                        lib?.folders.orEmpty(),
                        iconCatalog::icon,
                    )
                }.onFailure { Log.w("RssReader", "Shortcuts not published", it) }
            }
        }
    }

    /** The article list refreshes once per app start; later refreshes are pull-to-refresh. */
    var refreshedThisSession = false
}

private const val NOT_SAVED_AGAIN_MS = 10_000L

/**
 * Background work here is best effort (a failed write must not crash the app, e.g. when
 * storage is full), so failures are logged instead of propagated.
 */
val LoggingExceptionHandler =
    CoroutineExceptionHandler { _, error ->
        Log.w("RssReader", "Background task failed", error)
    }

val Context.rssReaderApp: RssReaderApp
    get() = applicationContext as RssReaderApp
