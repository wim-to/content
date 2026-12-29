package to.wim.content.ui

import to.wim.content.ui.settings.SettingsPage
import to.wim.content.data.NewsletterAddresses
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.filterNotNull
import android.content.ClipData
import android.content.ClipboardManager
import android.widget.Toast
import androidx.core.content.pm.ShortcutManagerCompat
import to.wim.content.data.LauncherFolders
import to.wim.content.data.ShareApps
import to.wim.content.data.Sharing
import to.wim.content.data.ShownList
import to.wim.content.instapaper.InstapaperReadingList
import to.wim.content.services.ServiceStatus
import to.wim.content.ui.reader.ShareSheet
import to.wim.content.ui.reader.messageRes
import to.wim.content.ui.settings.InstapaperImportDialog
import to.wim.content.ui.settings.InstapaperSettingsState
import to.wim.content.data.FailedFeeds
import to.wim.content.data.Feed
import to.wim.content.data.Inbox
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.background
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.runtime.toMutableStateList
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import to.wim.content.R
import to.wim.content.ui.feeds.FeedEdit
import to.wim.content.ui.feeds.TopicEditActions
import to.wim.content.data.ArticleReport
import to.wim.content.sync.AccountState
import to.wim.content.sync.ShareResult
import to.wim.content.feed.SiteCookieJar
import to.wim.content.feed.SiteSignIn
import to.wim.content.feed.SiteSignIns
import to.wim.content.ui.reader.SiteSignInScreen
import to.wim.content.data.Item
import to.wim.content.data.ItemSearch
import to.wim.content.data.Place
import to.wim.content.data.SaveChoice
import to.wim.content.data.SaveChoices
import to.wim.content.data.SendTo
import to.wim.content.data.Saved
import to.wim.content.data.SharedText
import to.wim.content.data.SavedFilter
import to.wim.content.data.SavedTab
import to.wim.content.data.ReadingLists
import to.wim.content.data.ReadingState
import to.wim.content.data.addToReadingList
import to.wim.content.data.addHighlight
import to.wim.content.data.removeHighlight
import to.wim.content.data.setHighlightNote
import to.wim.content.data.changeItem
import to.wim.content.data.putItem
import to.wim.content.data.item
import to.wim.content.data.itemFor
import to.wim.content.data.savedArticleKeys
import to.wim.content.data.needsDescription
import to.wim.content.data.topicNames
import to.wim.content.data.topicOf
import to.wim.content.data.up
import to.wim.content.data.chipTag
import to.wim.content.data.feedChips
import to.wim.content.data.feedsWithArticles
import to.wim.content.data.tagWithFeedFolder
import to.wim.content.data.removeTag
import to.wim.content.data.renameTag
import to.wim.content.data.setLiked
import to.wim.content.data.setReadingState
import to.wim.content.data.tagCounts
import to.wim.content.feed.FeedDiscovery
import to.wim.content.ui.home.HomeSection
import to.wim.content.ui.home.SavedHome
import to.wim.content.ui.reader.RemoveDialog
import to.wim.content.ui.reader.SaveChoiceSaver
import to.wim.content.ui.reader.SaveSheet
import to.wim.content.ui.reader.ReaderHighlights
import to.wim.content.ui.reader.SheetKind
import to.wim.content.ui.reader.ReaderItem
import to.wim.content.ui.reader.fontFamily
import to.wim.content.data.AddFeedResult
import to.wim.content.data.Article
import to.wim.content.data.ArticleOpening
import to.wim.content.data.ArticleFilter
import to.wim.content.data.ArticleSearch
import to.wim.content.data.withoutHidden
import to.wim.content.data.NewsletterSender
import to.wim.content.data.NewsletterSenders
import to.wim.content.data.NewsletterUnsubscribe
import to.wim.content.ui.home.LocalNewsletterSenders
import to.wim.content.ui.home.SenderActions
import to.wim.content.ui.home.SenderPage
import to.wim.content.data.SearchFilters
import to.wim.content.data.SearchHit
import to.wim.content.data.SearchResults
import to.wim.content.ui.home.MainTab
import to.wim.content.data.SearchFilter
import to.wim.content.ui.home.SearchActions
import to.wim.content.ui.home.SearchScreen
import to.wim.content.ui.home.SearchState
import to.wim.content.data.FeedSelection
import to.wim.content.data.FeedTab
import to.wim.content.data.Library
import to.wim.content.data.Settings
import to.wim.content.data.needsFullText
import to.wim.content.data.wantsFullText
import to.wim.content.instapaper.InstapaperNotice
import to.wim.content.sync.AccountNotice
import to.wim.content.ui.settings.SignInQuestionDialog
import to.wim.content.instapaper.InstapaperState
import to.wim.content.rssReaderApp
import to.wim.content.ui.home.AddFeedSheet
import to.wim.content.ui.home.AddChoiceSheet
import to.wim.content.ui.home.NewsletterChoices
import to.wim.content.ui.home.NewsletterFeedPage
import to.wim.content.data.FeedKind
import to.wim.content.ui.feeds.ManageFeedsActions
import to.wim.content.ui.feeds.ManageFeedsSheet
import to.wim.content.ui.feeds.ManageTopicsSheet
import to.wim.content.ui.home.HomeActions
import to.wim.content.ui.home.HomeScreen
import to.wim.content.ui.home.HomeState
import to.wim.content.ui.home.InboxHome
import to.wim.content.ui.home.errorRes
import to.wim.content.ui.reader.FullTextState
import to.wim.content.ui.reader.ReaderActions
import to.wim.content.ui.reader.ReaderScreen
import to.wim.content.ui.reader.ReaderTheme
import to.wim.content.ui.settings.SettingsActions
import to.wim.content.ui.settings.SettingsScreen
import to.wim.content.ui.settings.SettingsPageScreen
import to.wim.content.ui.settings.SettingsState
import to.wim.content.ui.theme.Motion
import to.wim.content.ui.theme.SystemBarsFollowTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import to.wim.content.data.Newsletters

/** Screens of the app. A tiny back stack; no navigation library needed. */
sealed interface Screen {
    data object Home : Screen

    /** A feed article ("<feed url> <id>") or a saved item ("item <item key>"). */
    data class Reader(val articleKey: String) : Screen

    data object Settings : Screen

    /** One of Settings' pages: Account, Feed, Saved, Article view, Appearance. */
    data class SettingsPage(val page: to.wim.content.ui.settings.SettingsPage) : Screen

    /** Search through every feed's articles and Saved. */
    data object Search : Screen


    /** Signing in to a site (#180), at this address. */
    data class SiteSignIn(val url: String) : Screen

    companion object {
        fun encode(screen: Screen): String =
            when (screen) {
                Home -> "home"
                Settings -> "settings"
                Search -> "search"
                is Reader -> "reader:" + screen.articleKey
                is SiteSignIn -> "signin:" + screen.url
                is SettingsPage -> "settings:" + screen.page.name
            }

        fun decode(text: String): Screen =
            when {
                text == "settings" -> Settings
                text.startsWith("settings:") ->
                    to.wim.content.ui.settings.SettingsPage.entries
                        .firstOrNull { it.name == text.removePrefix("settings:") }
                        ?.let(::SettingsPage) ?: Settings
                // Manage topics and a topic's page were screens of their own before: now sheets from Settings.
                text == "feeds" || text == "manage-saved" || text.startsWith("topic:") -> Settings
                text == "search" -> Search
                text.startsWith("reader:") -> Reader(text.removePrefix("reader:"))
                text.startsWith("signin:") -> SiteSignIn(text.removePrefix("signin:"))
                else -> Home
            }
    }
}

private val BackStackSaver =
    listSaver<SnapshotStateList<Screen>, String>(
        save = { stack -> stack.map(Screen::encode) },
        // The Inbox was a screen of its own before it got its place in the navigation bar (#246): left out.
        restore = { saved -> saved.filter { it != "inbox" }.map(Screen::decode).toMutableStateList() },
    )

private const val OPML_FILE_NAME = "rss-reader-feeds.opml"

@Composable
fun RssReaderNavigation(
    /** An article to open (its reader key), asked for by the share sheet's Open (#142). */
    openRequest: String? = null,
    onOpened: () -> Unit = {},
) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val app = context.rssReaderApp
    val repository = app.library
    val settings by app.settings.settings.collectAsStateWithLifecycle()
    val libraryOrNull by repository.library.collectAsStateWithLifecycle()
    val refreshing by repository.refreshing.collectAsStateWithLifecycle()
    val problems by repository.problems.collectAsStateWithLifecycle()
    val syncStatus by app.sync.status.collectAsStateWithLifecycle()
    val serviceStatuses by app.services.statuses.collectAsStateWithLifecycle()
    val notCopied by app.services.notCopied.collectAsStateWithLifecycle()
    val instapaperState by app.instapaper.state.collectAsStateWithLifecycle()
    val instapaperNotice by app.instapaper.notice.collectAsStateWithLifecycle()
    val accountState by app.account.state.collectAsStateWithLifecycle()
    // The name on the account address's Gravatar profile (#234), asked once per address.
    val accountEmail = (accountState as? AccountState.SignedIn)?.session?.email
    val accountName by produceState<String?>(null, accountEmail) { value = accountEmail?.let { app.sync.profileName(it) } }
    val signInQuestion by app.account.question.collectAsStateWithLifecycle()
    val accountNotice by app.account.notice.collectAsStateWithLifecycle()
    val siteSignIns by app.siteSignIns.signIns.collectAsStateWithLifecycle()
    val current = settings ?: Settings()
    val libraryFailed by repository.loadFailed.collectAsStateWithLifecycle()
    val library = libraryOrNull ?: Library()
    // Newsletter senders' names.
    val senders = remember(current.newsletterSenders) { NewsletterSenders.decode(current.newsletterSenders) }
    val snackbar = remember { SnackbarHostState() }
    val uiScope = rememberCoroutineScope()
    // One message at a time: a new one replaces the one showing, so they never queue up; a tap
    // elsewhere or moving to another screen closes it (2026-11-02).
    val messages = remember(uiScope) { LatestOnly(uiScope) }
    val messageArea = remember { MessageArea() }

    val backStack = rememberSaveable(saver = BackStackSaver) { mutableStateListOf<Screen>(Screen.Home) }
    var selection by rememberSaveable(stateSaver = SelectionSaver) { mutableStateOf<FeedSelection>(FeedSelection.All) }
    // Articles opened from the Unread list stay in it (marked as read) until the list changes:
    // another feed, the other filter, or a refresh. Otherwise rows would jump away.
    var readThisVisit by rememberSaveable(stateSaver = ReadThisVisitSaver) { mutableStateOf(setOf<String>()) }
    // The last Mark as read on scroll write, waited for before All caught up empties the list.
    val scrollReadJob = remember { AtomicReference<Job?>(null) }

    // The destination shown (Feeds or Saved) and Saved's tab, chips and type.
    var section by rememberSaveable { mutableStateOf(HomeSection.Feeds) }
    var savedFilter by rememberSaveable(stateSaver = SavedFilterSaver) { mutableStateOf(SavedFilter()) }
    // The save sheet while it is open: the link (empty: type one) and its title.
    var saveOpen by rememberSaveable { mutableStateOf(false) }
    var saveUrl by rememberSaveable { mutableStateOf("") }
    var saveTitle by rememberSaveable { mutableStateOf<String?>(null) }

    fun openSave(
        url: String?,
        title: String?,
    ) {
        saveUrl = url.orEmpty()
        saveTitle = title
        saveOpen = true
    }

    fun push(screen: Screen) {
        if (backStack.last() != screen) backStack.add(screen)
    }

    // Keeps each screen's saved state (such as the list's scroll position) while it is in the
    // back stack, and forgets it when the screen is closed.
    val screenStates = rememberSaveableStateHolder()

    // What the feed list showed, kept while an article is open too, so new articles that came in
    // meanwhile above the ones you were at send it back to the top (#394).
    val feedListShown = remember { ShownList() }

    fun pop() {
        if (backStack.size > 1) screenStates.removeState(Screen.encode(backStack.removeAt(backStack.lastIndex)))
    }

    /** The place a message belongs to: the screen, and on Home its section (Feeds, Saved, Inbox). */
    fun messagePlace(): Any = backStack.last().let { if (it == Screen.Home) it to section else it }

    fun showMessage(text: String) {
        messages.launch(messagePlace()) { snackbar.showSnackbar(text) }
    }

    /** A message while a sheet is open, which covers the place of [showMessage]. */
    fun showOverSheet(text: String) {
        Toast.makeText(context, text, Toast.LENGTH_LONG).show()
    }

    /** A feed's new name and topic, from its dialog in Manage topics or on a topic's page. */
    fun editFeed(
        feed: Feed,
        edit: FeedEdit,
    ) {
        app.appScope.launch {
            if (edit.renamed) repository.renameFeed(feed.url, edit.title)
            if (edit.moved) repository.moveFeed(feed.url, edit.topicId)
        }
    }

    /** Puts [text] on the clipboard; Android says so itself. */
    fun copyToClipboard(text: String) {
        context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText(resources.getString(R.string.app_name), text))
    }

    /** A message with one action (Undo, File), run when it is tapped. */
    fun showMessage(
        text: String,
        action: String,
        onAction: () -> Unit,
    ) {
        messages.launch(messagePlace()) {
            if (snackbar.showSnackbar(text, actionLabel = action, duration = SnackbarDuration.Short) == SnackbarResult.ActionPerformed) onAction()
        }
    }


    /** A change to the newsletter senders' choices, on the stored ones (not a stale copy). */
    fun editSenders(change: (NewsletterSenders) -> NewsletterSenders) {
        app.appScope.launch {
            val stored = NewsletterSenders.decode(app.settings.settings.filterNotNull().first().newsletterSenders)
            app.settings.setNewsletterSenders(change(stored).encode())
        }
    }

    /** A change to the senders' choices with a message offering Undo, which puts back the choices as they were. */
    fun editSendersUndoable(
        message: String,
        change: (NewsletterSenders) -> NewsletterSenders,
    ) {
        app.appScope.launch {
            val before = app.settings.settings.filterNotNull().first().newsletterSenders
            app.settings.setNewsletterSenders(change(NewsletterSenders.decode(before)).encode())
            showMessage(message, resources.getString(R.string.action_undo)) {
                app.appScope.launch { app.settings.setNewsletterSenders(before) }
            }
        }
    }

    // Unsubscribe (2026-11-15): the feed loader unsubscribes with the sender's newest email, or says what to open.
    fun unsubscribe(
        sender: NewsletterSender,
        open: Article? = null,
    ) {
        // A sender's page (without an opened newsletter) is a sheet over where messages show.
        fun tell(text: String) = if (open == null) showOverSheet(text) else showMessage(text)
        val emails = NewsletterUnsubscribe.toTry(library.articles, sender, open)
        if (emails.isEmpty()) {
            tell(resources.getString(R.string.newsletter_unsubscribe_none, sender.name))
            return
        }
        uiScope.launch {
            var answer: NewsletterUnsubscribe.Answer? = NewsletterUnsubscribe.Answer.None
            for (email in emails) {
                val id = NewsletterUnsubscribe.emailIdOf(email.id) ?: continue
                answer = app.sync.unsubscribeNewsletter(email.feedUrl, id)
                if (answer != NewsletterUnsubscribe.Answer.None) break
            }
            when (answer) {
                NewsletterUnsubscribe.Answer.Done -> tell(resources.getString(R.string.newsletter_unsubscribe_done, sender.name))
                is NewsletterUnsubscribe.Answer.Open ->
                    if (!ExternalApps.openInTab(context, answer.url, null)) tell(resources.getString(R.string.newsletter_unsubscribe_failed))
                is NewsletterUnsubscribe.Answer.Mailto ->
                    if (!ExternalApps.openLink(context, answer.uri)) tell(resources.getString(R.string.newsletter_unsubscribe_failed))
                NewsletterUnsubscribe.Answer.None -> tell(resources.getString(R.string.newsletter_unsubscribe_none, sender.name))
                null -> tell(resources.getString(R.string.newsletter_unsubscribe_failed))
            }
        }
    }

    // What a sender's page changes, wherever it opens.
    val senderActions =
        SenderActions(
            onRename = { key, name -> editSenders { it.renamed(key, name) } },
            onUnsubscribe = { unsubscribe(it) },
        )

    // The sender page open over the lists or the reader: its feed and its key.
    var senderPageFeed by rememberSaveable { mutableStateOf<String?>(null) }
    var senderPageKey by rememberSaveable { mutableStateOf<String?>(null) }

    fun openSenderPage(sender: NewsletterSender?) {
        senderPageFeed = sender?.feedUrl
        senderPageKey = sender?.key
    }

    fun editLibrary(change: (Library) -> Library) {
        app.appScope.launch { repository.edit(change = change) }
    }

    // Manage topics inside the Add feed and Save sheets (#307): stored at once, like Manage topics itself.
    val topicActions =
        TopicEditActions(
            onNew = { title, icon -> app.appScope.launch { repository.addFolder(title, icon) } },
            onEdit = { topic, title, icon -> app.appScope.launch { repository.updateFolder(topic.id, title, icon) } },
            onRemove = { topic, removed ->
                app.appScope.launch {
                    // Its newsletter feed goes with it, and so does its address.
                    val gone = app.sync.removeTag(topic.id)
                    withContext(Dispatchers.Main) { if (gone) removed() else showOverSheet(resources.getString(R.string.folder_remove_failed, topic.title)) }
                }
            },
            onReorder = { ids -> app.appScope.launch { repository.reorderTopics(ids) } },
        )

    // The saved item whose Topics (or Note) sheet is open: the reader's buttons, or Topics in a
    // card's long press in Saved.
    var fileKey by rememberSaveable { mutableStateOf<String?>(null) }
    var fileNote by rememberSaveable { mutableStateOf(false) }
    // Remove from Saved asks first, wherever it is tapped; from the reader, the reader closes after.
    var removingKey by rememberSaveable { mutableStateOf<String?>(null) }
    var removingFromReader by rememberSaveable { mutableStateOf(false) }

    fun askRemove(
        key: String,
        fromReader: Boolean,
    ) {
        removingKey = key
        removingFromReader = fromReader
    }

    /** Archives a saved item, with Undo (back where it was, in its folder); an archived one goes back to read. */
    fun archive(item: Item) {
        if (item.archived) {
            editLibrary { it.setReadingState(item.key, ReadingState.ToRead) }
            showMessage(resources.getString(R.string.saved_to, resources.getString(R.string.reading_list_to_read)))
            return
        }
        val folder = item.folder
        editLibrary { it.setReadingState(item.key, ReadingState.Archived) }
        showMessage(resources.getString(R.string.saved_archived), resources.getString(R.string.action_undo)) {
            editLibrary { Saved.file(it, item.key, folder) }
        }
    }

    // A refresh syncs before it downloads; the indicator shows from the pull to the end of both,
    // set at once so it doesn't spring back and drop down again when the download starts.
    var refreshRunning by remember { mutableStateOf(false) }

    /** Pulling down refreshes the tab that is open; [feeds]: download the feeds whatever tab that is (app start, an import). */
    fun refresh(feeds: Boolean = section == HomeSection.Feeds) {
        // The indicator is the open tab's: not while feeds load behind another one.
        refreshRunning = !feeds || section == HomeSection.Feeds
        if (!feeds) {
            app.appScope.launch {
                try {
                    app.sync.sync()
                    app.services.sync()
                } finally {
                    refreshRunning = false
                }
            }
            return
        }
        if (section == HomeSection.Feeds) readThisVisit = emptySet()
        app.appScope.launch {
            try {
                // Read marks and feeds from other devices first, so they apply to the new articles.
                app.sync.sync()
                val failed = repository.refreshAll()
                if (failed > 0) {
                    val problems = repository.problems.value
                    val feeds = repository.library.value?.feeds.orEmpty()
                    if (FailedFeeds.offline(problems, feeds.size)) {
                        showMessage(resources.getString(R.string.problem_offline))
                    } else {
                        // Name them, so it's clear which feeds to look at (Settings, RSS feeds marks them too).
                        val names = FailedFeeds.names(repository.library.value?.feedTitles(problems.keys).orEmpty())
                        showMessage(resources.getQuantityString(R.plurals.refresh_failed, failed, failed, names))
                    }
                }
            } finally {
                refreshRunning = false
            }
        }
    }

    // What was typed in Search; kept while reading a result, so Back returns to the same results.
    var searchQuery by rememberSaveable { mutableStateOf("") }
    // Which kind of results Search shows (the chips) and that kind's filters (#171).
    var searchFilters by rememberSaveable(stateSaver = SearchFiltersSaver) { mutableStateOf(SearchFilters()) }

    // Add feed dialog, shared by the list, the drawer and Settings.
    var addDialogOpen by rememberSaveable { mutableStateOf(false) }
    // The search bar's +: RSS feed, Newsletter feed or Save article, asked first.
    var addChoiceOpen by rememberSaveable { mutableStateOf(false) }
    // The Manage feeds sheet for RSS feeds, Newsletter feeds, and Manage tags (Settings' buttons).
    var manageFeedsKind by rememberSaveable { mutableStateOf<FeedKind?>(null) }
    // The tag the Newsletters page opens on (from a Newsletters chip or an empty Newsletters feed); null: the first.
    var newslettersTag by rememberSaveable { mutableStateOf<String?>(null) }
    var manageTopicsOpen by rememberSaveable { mutableStateOf(false) }
    // Add feed from a topic page: the topic to add into ("" for No topic), and stay on that page.
    var addIntoTopic by rememberSaveable { mutableStateOf<String?>(null) }
    var addBusy by remember { mutableStateOf(false) }
    var addError by remember { mutableStateOf<String?>(null) }
    // Which search Add feed waits for: one from before the sheet was closed says nothing about the sheet open now.
    var addAttempt by remember { mutableIntStateOf(0) }

    // OPML import and export through the system file picker (no storage permission needed).
    val importLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri == null) return@rememberLauncherForActivityResult
            app.appScope.launch {
                val bytes =
                    withContext(Dispatchers.IO) {
                        runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                    }
                val added = bytes?.let { repository.importOpml(it) }
                when {
                    added == null -> showMessage(resources.getString(R.string.import_failed))
                    added == 0 -> showMessage(resources.getString(R.string.import_nothing_new))
                    else -> {
                        showMessage(resources.getQuantityString(R.plurals.import_added, added, added))
                        refresh(feeds = true)
                    }
                }
            }
        }
    val exportLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/x-opml")) { uri ->
            if (uri == null) return@rememberLauncherForActivityResult
            app.appScope.launch {
                val opml = repository.exportOpml(resources.getString(R.string.app_name))
                val written =
                    withContext(Dispatchers.IO) {
                        // "wt" empties an existing file first, or the end of a longer old one stays behind the new text.
                        runCatching { checkNotNull(context.contentResolver.openOutputStream(uri, "wt")).use { it.write(opml.toByteArray()) } }.isSuccess
                    }
                showMessage(resources.getString(if (written) R.string.export_done else R.string.export_failed))
            }
        }
    val importOpml = { importLauncher.launch(arrayOf("text/x-opml", "text/xml", "application/xml", "application/octet-stream", "*/*")) }
    val exportOpml = { exportLauncher.launch(OPML_FILE_NAME) }

    // Fresh articles once per app start, as soon as the stored library is known.
    LaunchedEffect(libraryOrNull != null) {
        if (libraryOrNull != null) {
            app.sync.start()
            app.services.start()
        }
        if (libraryOrNull != null && !app.refreshedThisSession && library.feeds.isNotEmpty()) {
            app.refreshedThisSession = true
            refresh(feeds = true)
        }
    }

    // Coming back from Instapaper's sign-in page: say how it went, once.
    LaunchedEffect(instapaperNotice) {
        val notice = instapaperNotice ?: return@LaunchedEffect
        showMessage(resources.getString(if (notice == InstapaperNotice.SignedIn) R.string.instapaper_sign_in_done else R.string.instapaper_sign_in_failed))
        app.instapaper.clearNotice()
    }

    // Something another Content user shared arrived (#167): say so, once.
    LaunchedEffect(Unit) {
        app.sync.received.collect { got ->
            val names = got.from.joinToString(", ") { it.label }
            // Open goes to the inbox (#246).
            showMessage(resources.getQuantityString(R.plurals.share_user_received, got.count, names, got.count), resources.getString(R.string.action_open)) {
                while (backStack.size > 1) pop()
                section = HomeSection.Inbox
            }
        }
    }

    // An emailed sign-in link opened here (#166): say how it went, once.
    LaunchedEffect(accountNotice) {
        val notice = accountNotice ?: return@LaunchedEffect
        showMessage(
            resources.getString(
                when (notice) {
                    AccountNotice.SignedIn -> R.string.account_link_signed_in
                    AccountNotice.EmailAdded -> R.string.account_link_added
                    AccountNotice.LinkExpired -> R.string.account_link_expired
                    AccountNotice.EmailTaken -> R.string.account_link_taken
                    AccountNotice.OtherAccount -> R.string.account_link_other
                    AccountNotice.Failed -> R.string.account_link_failed
                },
            ),
        )
        app.account.clearNotice()
    }

    // Sync while the app is on screen: when it comes back, live while it stays, and every minute
    // while the live connection is down (SyncManager); the reading list's service when it comes back.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle, libraryOrNull != null) {
        if (libraryOrNull != null) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                // In the app's scope: a sync that runs when the app is left finishes.
                app.appScope.launch { app.services.sync() }
                app.sync.whileVisible()
            }
        }
    }

    // Apps that accept shared links, for Settings › Save and share; apps may have been installed
    // or removed while this app was in the background.
    var shareApps by remember { mutableStateOf(emptyList<ExternalApps.ShareApp>()) }
    LaunchedEffect(lifecycle) {
        // Dozens of names and icons to read: not on the main thread.
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { shareApps = withContext(Dispatchers.IO) { ExternalApps.shareApps(context) } }
    }

    // Content's own share sheet (#251) while it is open: the article's title and link.
    var shareTitle by rememberSaveable { mutableStateOf<String?>(null) }
    var shareUrl by rememberSaveable { mutableStateOf<String?>(null) }
    /** Opens Content's share sheet for the article (#251). */
    fun share(article: Article) {
        val link = article.link ?: return
        shareTitle = article.title
        shareUrl = link
    }


    /**
     * Saves [link] to To read (#107). From the reader ([inReader]) that is all (one tap, 2026-11-02):
     * "Saved to To read" with Undo, as its toolbar then has Archive, Like and Tags. Elsewhere (a long
     * press) the sheet opens to file, like, tag and note it (#143); when it closes, a message says
     * where it went, with Open (#142). A link without a title gets the page's own afterwards.
     */
    fun readLater(
        link: String,
        title: String?,
        inReader: Boolean,
    ) {
        app.appScope.launch {
            var added: Item? = null
            var before: Item? = null
            var made: Item? = null
            repository.edit { library ->
                val (updated, item) = library.addToReadingList(link, title, System.currentTimeMillis())
                added = item
                before = item?.let { library.item(it.key) }
                val next = if (item != null) updated.tagWithFeedFolder(item.key) else updated
                made = item?.let { next.item(it.key) }
                next
            }
            val item = added
            if (item == null) {
                showMessage(resources.getString(R.string.add_link_invalid))
                return@launch
            }
            // One tap, no sheet (2026-11-02): the message says where it went. In the reader (whose
            // toolbar has Archive, Like and Tags) with Undo, as if Save was never tapped; from a long
            // press with Open, to the article (#142).
            val text = resources.getString(R.string.saved_to, resources.getString(R.string.reading_list_to_read))
            if (inReader) {
                val was = before
                val left = made
                showMessage(text, resources.getString(R.string.action_undo)) { editLibrary { SaveChoices.undoSave(it, item.key, was, left) } }
            } else {
                showMessage(text, resources.getString(R.string.action_open)) { push(Screen.Reader(ReadingLists.readerKey(item))) }
            }
            repository.describe(item.key)
        }
    }

    /** Where the sheet put an article, as the message says it: To read, the folder, or Archive. */
    fun placeName(place: Place): String =
        when (place) {
            Place.ToRead -> resources.getString(R.string.reading_list_to_read)
            Place.Archive -> resources.getString(R.string.reading_list_archive)
            is Place.Folder -> place.name
        }

    /**
     * Sends with Content to everyone picked (#256), then one message says
     * how it went, after [saved] (where it was saved, or null when only sent), with Open for [open]
     * (the saved article, when not in it already).
     */
    fun sendAll(
        to: List<String>,
        title: String,
        url: String,
        saved: Place?,
        open: Item? = null,
    ) {
        app.appScope.launch {
            val results = to.map { email -> email to app.sync.share(email, listOf(Sharing.articleFor(library, url, title))) }
            val sent =
                when (val outcome = SendTo.outcome(results)) {
                    is SendTo.Outcome.Sent ->
                        outcome.to.singleOrNull()?.let { resources.getString(R.string.share_user_sent, it) }
                            ?: resources.getQuantityString(R.plurals.share_sent_people, outcome.to.size, outcome.to.size)
                    is SendTo.Outcome.Failed -> resources.getString(outcome.result.messageRes())
                    null -> return@launch
                }
            val text = saved?.let { resources.getString(R.string.saved_and_sent, resources.getString(R.string.saved_to, placeName(it)), sent) } ?: sent
            if (open != null) {
                showMessage(text, resources.getString(R.string.action_open)) { push(Screen.Reader(ReadingLists.readerKey(open))) }
            } else {
                showMessage(text)
            }
        }
    }

    /** Send with Content (#167): the article to [email]'s inbox; the message says how it went. */
    fun sendTo(
        email: String,
        title: String,
        url: String,
        result: (ShareResult) -> Unit = {},
    ) {
        uiScope.launch {
            val r = app.sync.share(email, listOf(Sharing.articleFor(library, url, title)))
            result(r)
            showMessage(
                resources.getString(
                    when (r) {
                        ShareResult.Sent -> R.string.share_user_sent
                        ShareResult.NoAccount -> R.string.share_user_no_account
                        ShareResult.SignedOut -> R.string.share_user_signed_out
                        ShareResult.Offline -> R.string.problem_offline
                        ShareResult.Failed -> R.string.problem_server
                    },
                    email,
                ),
            )
        }
    }

    /** Saves a link from the save sheet (#143), says where it went, and fills in the page's title and picture. */
    fun save(
        url: String,
        title: String?,
        choice: SaveChoice,
    ) {
        app.appScope.launch {
            var saved: Item? = null
            repository.edit { library ->
                val (updated, item) = SaveChoices.saveNew(library, url, title, System.currentTimeMillis(), choice)
                saved = item
                if (item != null) updated.tagWithFeedFolder(item.key) else updated
            }
            val item = saved
            if (item == null) {
                showMessage(resources.getString(R.string.add_link_invalid))
                return@launch
            }
            if (choice.sendTo.isNotEmpty()) {
                // Saved and sent (#256): one message for both.
                sendAll(choice.sendTo, item.title, url, choice.place, item)
            } else {
                // Not in the article yet: Open goes there (#142).
                showMessage(resources.getString(R.string.saved_to, placeName(choice.place)), resources.getString(R.string.action_open)) {
                    push(Screen.Reader(ReadingLists.readerKey(item)))
                }
            }
            repository.describe(item.key)
        }
    }

    /** Mark incoming newsletters as unread; turned off, the ones waiting unread are read (no unread state without it). */
    fun setNewsletterUnread(enabled: Boolean) {
        app.appScope.launch { app.settings.setNewsletterUnread(enabled) }
        if (!enabled) editLibrary { lib -> Newsletters.markAllRead(lib, Newsletters.unread(lib).map { it.key }) }
    }

    fun openItem(item: Item) = push(Screen.Reader(ReadingLists.readerKey(item)))

    /** A feed article: in the reader, or on its website with Always open the website (marked read then too). */
    fun openArticle(article: Article) {
        val website = ArticleOpening.websiteFor(current.alwaysOpenWebsite, article)
        if (website != null && ExternalApps.openInTab(context, website, article.title)) {
            if (!article.read) app.appScope.launch { repository.setRead(article.key, true) }
        } else {
            push(Screen.Reader(article.key))
        }
    }

    LaunchedEffect(openRequest) {
        val key = openRequest ?: return@LaunchedEffect
        val folder = LauncherFolders.folderOf(key)
        // A sheet that is still open would stay in front of it (the ones with something typed in them do).
        manageFeedsKind = null
        manageTopicsOpen = false
        addChoiceOpen = false
        openSenderPage(null)
        shareUrl = null
        removingKey = null
        // The notification (#235): the inbox (#246), not an article.
        if (key == MainActivity.OPEN_SHARED) {
            while (backStack.size > 1) pop()
            section = HomeSection.Inbox
        } else if (folder != null) {
            // A folder from the launcher's menu (#251): its articles, on Home.
            ShortcutManagerCompat.reportShortcutUsed(context, LauncherFolders.idOf(folder))
            while (backStack.size > 1) pop()
            if (selection != FeedSelection.InFolder(folder)) readThisVisit = emptySet()
            selection = FeedSelection.InFolder(folder)
            section = HomeSection.Feeds
        } else {
            section = HomeSection.Saved
            push(Screen.Reader(key))
        }
        onOpened()
    }

    BackHandler(enabled = backStack.size > 1) { pop() }

    // Settings and its pages share what they show and what they can do.
    val settingsState =
        SettingsState(
            settings = current,
            syncStatus = syncStatus,
            account = accountState,
            accountName = accountName,
            notifyShared = current.notifyShared.takeIf { app.push.available },
            siteSignIns = siteSignIns.map { it.site },
            hasFeeds = library.feeds.isNotEmpty(),
            feeds = library.feeds,
            topics = library.folders,
            newsletters = remember(library.feeds, library.articles, senders) { senders.all(library).size },
            articles = library.articles,
            instapaper =
                InstapaperSettingsState(
                    instapaper = instapaperState,
                    status = serviceStatuses[InstapaperReadingList.ID] ?: ServiceStatus.None,
                ),
        )
    val settingsActions =
        SettingsActions(
            onBack = ::pop,
            onOpenPage = { push(Screen.SettingsPage(it)) },
            onManageFeeds = { manageFeedsKind = it },
            onManageTopics = { manageTopicsOpen = true },
            onReaderStyleChange = { style -> app.appScope.launch { app.settings.setReaderStyle(style) } },
            onInstapaperSignIn = { app.appScope.launch(Dispatchers.Main) { ExternalApps.openLink(context, app.instapaper.begin()) } },
            onInstapaperSync = { app.appScope.launch { app.services.sync() } },
            // Disconnects Instapaper only; the Content account stays signed in (#166).
            onInstapaperSignOut = { app.appScope.launch { app.instapaper.signOut() } },
            onInstapaperImport = { everything -> app.appScope.launch { app.services.chooseImport(InstapaperReadingList.ID, everything) } },
            onImportOpml = importOpml,
            onExportOpml = exportOpml,
            onFullArticlesChange = { enabled -> app.appScope.launch { app.settings.setFullArticles(enabled) } },
            onAlwaysOpenWebsiteChange = { enabled -> app.appScope.launch { app.settings.setAlwaysOpenWebsite(enabled) } },
            onNewsletterUnreadChange = ::setNewsletterUnread,
            onShowImagesChange = { enabled -> app.appScope.launch { app.settings.setShowImages(enabled) } },
            onMarkReadOnScrollChange = { enabled -> app.appScope.launch { app.settings.setMarkReadOnScroll(enabled) } },
            onHiddenWordsChange = { opened, edited -> app.appScope.launch { app.settings.changeHiddenWords(opened, edited) } },
            onListViewChange = { view -> app.appScope.launch { app.settings.setListView(view) } },
            onThemeModeChange = { mode -> app.appScope.launch { app.settings.setThemeMode(mode) } },
            onDynamicColorChange = { enabled -> app.appScope.launch { app.settings.setDynamicColor(enabled) } },
            onSyncNow = {
                app.appScope.launch {
                    app.sync.sync()
                    app.services.sync()
                }
            },
            onSignOut = { app.appScope.launch { app.sync.signOut() } },
            onSignOutOthers = {
                app.appScope.launch {
                    val done = app.sync.signOutOtherDevices()
                    showMessage(resources.getString(if (done) R.string.account_others_signed_out else R.string.sync_failed_offline))
                }
            },
            onRemoveSiteSignIn = { site ->
                siteSignIns.firstOrNull { it.site == site }?.let { SiteCookieJar.forget(it) }
                app.appScope.launch { app.siteSignIns.remove(site) }
            },
            onNotifyShared = { on, result ->
                uiScope.launch {
                    if (on) {
                        // Null: it couldn't be stored, which is said already.
                        var ok: Boolean? = null
                        app.saving { ok = push.turnOn() }
                        if (ok == false) showMessage(resources.getString(R.string.sync_failed_offline))
                        result(ok == true)
                    } else {
                        app.saving { push.turnOff() }
                        result(true)
                    }
                }
            },
            onSendLink = { email, result ->
                uiScope.launch { result(app.account.trySendLink(email)) }
            },
            onDeleteAccountData = {
                app.appScope.launch {
                    val deleted = app.sync.deleteAccountData()
                    showMessage(resources.getString(if (deleted) R.string.account_deleted else R.string.sync_failed_offline))
                }
            },
        )

    val appDark = current.appearance.isDark(isSystemInDarkTheme())
    val axisOffset = with(LocalDensity.current) { 30.dp.roundToPx() }
    // Moving to another screen (or section) closes a message shown on the one before.
    val place = messagePlace()
    LaunchedEffect(place) { messages.movedTo(place) }
    CompositionLocalProvider(LocalMessageArea provides messageArea, LocalNewsletterSenders provides senders) {
        AnimatedContent(
            targetState = backStack.size to backStack.last(),
            // Behind screens that fade into each other. The window's own color stays as the app was opened,
            // while the theme can change to dark in the meantime.
            modifier = Modifier.background(MaterialTheme.colorScheme.background).closesMessageOnTap(messageArea) { messages.cancel() },
            transitionSpec = { Motion.sharedAxisX(forward = targetState.first > initialState.first, offsetPx = axisOffset) },
            contentKey = { it.second },
            label = "screen",
        ) { (_, screen) ->
            // Players in the reader wait until it has moved in (a WebView in a fading screen draws black).
            val settled = ScreenSettled.of(transition.currentState, transition.targetState)
            screenStates.SaveableStateProvider(Screen.encode(screen)) {
                when (screen) {
                    Screen.Home -> {
                        SystemBarsFollowTheme(appDark)
                        // A removed feed or folder can't stay selected.
                        val shownSelection = library.shown(selection)
                        val shownFilter = remember(library, savedFilter) { Saved.shown(library, savedFilter) }
                        // Back goes up a level: from Saved to Feeds, from a feed to its topic, from a topic to
                        // All; back on All leaves the app.
                        BackHandler(enabled = backStack.size == 1 && (shownSelection != FeedSelection.All || section != HomeSection.Feeds)) {
                            if (section != HomeSection.Feeds) {
                                // Back from Saved keeps what Feeds showed (#157).
                                section = HomeSection.Feeds
                            } else {
                                readThisVisit = emptySet()
                                selection = shownSelection.up(library.feeds) ?: FeedSelection.All
                            }
                        }
                        // Without the articles hidden by their words (#277): the lists, counts and chips.
                        // And without the muted newsletter senders' newsletters.
                        val listed = remember(library, current.hiddenWords) { library.withoutHidden(ArticleFilter.parse(current.hiddenWords)) }
                        val articles =
                            remember(listed, shownSelection, readThisVisit, current.unreadOnly) {
                                listed.articlesFor(shownSelection, FeedTab.of(current.unreadOnly), keep = readThisVisit)
                            }
                        val unreadCounts = remember(listed) { listed.unreadCounts() }
                        val savedItems = remember(library, shownFilter) { Saved.items(library, shownFilter) }
                        // The newsletters' dot: while one waits unread (only with Mark incoming newsletters as unread on).
                        val newsletterDot = remember(library) { Newsletters.hasUnread(library) }
                        // What others shared arrives with a sync (#167): take it in when the Inbox shows, not only at the next one.
                        LaunchedEffect(section) { if (section == HomeSection.Inbox) app.appScope.launch { app.sync.syncIfDue() } }
                        HomeScreen(
                            state =
                                HomeState(
                                    feeds = library.feeds,
                                    folders = library.folders,
                                    markReadOnScroll = current.markReadOnScroll,
                                    listView = current.listView,
                                    articles = articles,
                                    savedArticles = remember(library) { library.savedArticleKeys() },
                                    selection = shownSelection,
                                    unreadOnly = current.unreadOnly,
                                    unreadCounts = unreadCounts,
                                    unreadHere = remember(listed, shownSelection) { listed.unreadCount(shownSelection) },
                                    refreshing = refreshing || refreshRunning,
                                    hasAnyArticles = library.articles.isNotEmpty(),
                                    loaded = libraryOrNull != null,
                                    loadFailed = libraryFailed,
                                    showImages = current.showImages,
                                    section = section,
                                    saved =
                                        SavedHome(
                                            filter = shownFilter,
                                            items = savedItems,
                                            folders = remember(library) { Saved.folders(library) },
                                            tags = remember(library, shownFilter) { Saved.chipTags(library, shownFilter) },
                                            showsLiked = remember(library, shownFilter) { Saved.showsLiked(library, shownFilter) },
                                            showsNewsletters = remember(library, shownFilter) { Saved.showsNewsletters(library, shownFilter) },
                                            dot = newsletterDot,
                                            onMarkRead = { item -> editLibrary { Newsletters.markRead(it, item.key) } },
                                            onMarkAllRead = {
                                                val keys = Newsletters.unreadKeys(savedItems)
                                                if (keys.isNotEmpty()) {
                                                    editLibrary { Newsletters.markAllRead(it, keys) }
                                                    showMessage(resources.getQuantityString(R.plurals.marked_read, keys.size, keys.size), resources.getString(R.string.action_undo)) {
                                                        editLibrary { Newsletters.undoMarkAllRead(it, keys) }
                                                    }
                                                }
                                            },
                                            library = library,
                                            titleFont = current.reader.font.fontFamily(),
                                            listView = current.listView,
                                        ),
                                    toReadCount = remember(library, shownFilter) { Saved.toReadCount(library, shownFilter) },
                                    signedIn = accountState is AccountState.SignedIn,
                                    inboxUnread = remember(library) { Inbox.unread(library) },
                                    savedDot = newsletterDot,
                                    inbox =
                                        if (accountState !is AccountState.SignedIn) {
                                            null
                                        } else {
                                            InboxHome(
                                                items = remember(library) { Inbox.items(library) },
                                                library = library,
                                                onOpen = { item ->
                                                    editLibrary { Inbox.markRead(it, item.key) }
                                                    openItem(item)
                                                },
                                                onToggleRead = { item -> editLibrary { Inbox.markRead(it, item.key, read = item.sharedBy?.read != true) } },
                                                onSave = { item -> readLater(item.url, item.title, inReader = false) },
                                                onShare = { item -> share(ReadingLists.article(item, library)) },
                                                onRemove = { item ->
                                                    editLibrary { Inbox.remove(it, item.key) }
                                                    showMessage(resources.getString(R.string.inbox_removed), resources.getString(R.string.action_undo)) {
                                                        editLibrary { lib -> lib.item(item.key)?.let { lib.putItem(it.copy(sharedBy = item.sharedBy)) } ?: lib.putItem(item) }
                                                    }
                                                },
                                                onMarkAllRead = {
                                                    val keys = Inbox.unreadKeys(library)
                                                    if (keys.isNotEmpty()) {
                                                        editLibrary { Inbox.markAllRead(it) }
                                                        showMessage(resources.getQuantityString(R.plurals.marked_read, keys.size, keys.size), resources.getString(R.string.action_undo)) {
                                                            editLibrary { Inbox.markUnread(it, keys) }
                                                        }
                                                    }
                                                },
                                            )
                                        },
                                    topicChips = remember(listed, current.unreadOnly, shownSelection) { listed.feedChips(FeedTab.of(current.unreadOnly), shownSelection.chipTag(library.folders)) },
                                    feedChipsShown = remember(listed, current.unreadOnly) { listed.feedsWithArticles(FeedTab.of(current.unreadOnly)) },
                                    senderChips =
                                        remember(listed, current.unreadOnly, shownSelection, senders) {
                                            senders.chips(listed, shownSelection, current.unreadOnly)
                                        },
                                    accountEmail = accountEmail,
                                ),
                            snackbarHostState = snackbar,
                            shownList = feedListShown,
                            actions =
                                HomeActions(
                                    onSendLink = { email, result ->
                                        uiScope.launch { result(app.account.trySendLink(email)) }
                                    },
                                    onSelect = {
                                        // The same feed or folder again keeps the articles read this visit (#157).
                                        if (it != selection) readThisVisit = emptySet()
                                        selection = it
                                        section = HomeSection.Feeds
                                    },
                                    onUnreadOnlyChange = {
                                        readThisVisit = emptySet()
                                        // To Unread: a chip with nothing unread there lets go (hidden words count).
                                        if (it) selection = listed.selectionForUnread(shownSelection)
                                        app.appScope.launch { app.settings.setUnreadOnly(it) }
                                    },
                                    onOpenArticle = { article ->
                                        readThisVisit = readThisVisit + article.key
                                        openArticle(article)
                                    },
                                    onToggleRead = { article ->
                                        // Stays in its tab (Unread or Read) until the list changes, like opened articles.
                                        readThisVisit = readThisVisit + article.key
                                        app.appScope.launch { repository.setRead(article.key, !article.read) }
                                    },
                                    // Long-press › Save, like the reader's Save button.
                                    onReadLater = { article -> article.link?.let { readLater(it, article.title, inReader = false) } },
                                    onRefresh = ::refresh,
                                    onMarkAllRead = {
                                        // Done with the section: nothing read stays in the Unread list (#157).
                                        readThisVisit = emptySet()
                                        app.appScope.launch {
                                            // What the list shows: not the articles the hidden words leave out.
                                            val keys = listed.unreadKeys(shownSelection)
                                            if (keys.isEmpty()) return@launch
                                            repository.setRead(keys, true)
                                            showMessage(resources.getQuantityString(R.plurals.marked_read, keys.size, keys.size), resources.getString(R.string.action_undo)) {
                                                app.appScope.launch { repository.setRead(keys, false) }
                                            }
                                        }
                                    },
                                    onScrolledPast = { keys ->
                                        // Kept in the Unread list until it changes, like opened articles.
                                        readThisVisit = readThisVisit + keys
                                        scrollReadJob.set(app.appScope.launch { repository.setRead(keys, true) })
                                    },
                                    onScrolledToCaughtUp = {
                                        // Scrolled through to All caught up: done with the section, like
                                        // Mark all as read, so nothing read stays in the Unread list (#157).
                                        // Once the last ones are stored read, so none comes back unread for a moment.
                                        val pending = scrollReadJob.get()
                                        uiScope.launch {
                                            pending?.join()
                                            readThisVisit = emptySet()
                                        }
                                    },
                                    onNewArticlesOnTop = {
                                        // Gone to the top for new articles (#394): a fresh list, as after a
                                        // refresh, once what was scrolled past is stored read.
                                        if (readThisVisit.isNotEmpty()) {
                                            val pending = scrollReadJob.get()
                                            uiScope.launch {
                                                pending?.join()
                                                readThisVisit = emptySet()
                                            }
                                        }
                                    },
                                    onAddFeed = { addDialogOpen = true },
                                    onImportOpml = importOpml,
                                    onRetryLoad = repository::open,
                                    onOpenSettings = { push(Screen.Settings) },
                                    onShowFeeds = { section = HomeSection.Feeds },
                                    onShowSaved = { section = HomeSection.Saved },
                                    onShowInbox = { section = HomeSection.Inbox },
                                    onSavedFilter = {
                                        savedFilter = it
                                        section = HomeSection.Saved
                                    },
                                    onOpenItem = ::openItem,
                                    onAdd = { addChoiceOpen = true },
                                    onArchiveItem = ::archive,
                                    onFileItem = {
                                        fileKey = it.key
                                        fileNote = false
                                    },
                                    onShareArticle = ::share,
                                    onOpenSenderOf = { article -> openSenderPage(senders.senderOf(library.articles, article)) },
                                    onOpenSender = ::openSenderPage,
                                    onShareItem = { item -> share(ReadingLists.article(item, library)) },
                                    onOpenSearch = { push(Screen.Search) },
                                    onShowNewsletterAddress = { url ->
                                        newslettersTag = NewsletterAddresses.pickFor(library.feeds, url)
                                        manageFeedsKind = FeedKind.Newsletter
                                    },
                                ),
                        )
                    }

                    is Screen.Reader -> {
                        val itemKey = ReadingLists.itemKeyOf(screen.articleKey)
                        // A feed article, or an item of the reading list; a saved feed article is both (#104).
                        val feedArticle = if (itemKey == null) library.article(screen.articleKey) else null
                        val item = itemKey?.let { library.item(it) } ?: feedArticle?.let { library.itemFor(it) }
                        val fromFeed = feedArticle ?: item?.let { ReadingLists.feedArticle(it, library) }
                        // Opening an unread newsletter reads it, however it was opened (Saved, Search, a link).
                        val unreadKey = item?.key?.takeIf { item.unread }
                        LaunchedEffect(unreadKey) { if (unreadKey != null) editLibrary { Newsletters.markRead(it, unreadKey) } }
                        // Always Reader's own text: the feed's, else the full article it extracts (#134).
                        val article = feedArticle ?: fromFeed ?: item?.let { ReadingLists.article(it, library) }
                        // The full article loads by itself when the setting is on and the feed only has a
                        // summary; the reader's menu switches between the two (null: follow the setting).
                        var fullTextChoice by rememberSaveable(screen.articleKey) { mutableStateOf<Boolean?>(null) }
                        val isSummary = remember(article?.html, article?.link) { article != null && needsFullText(article.html, article.link) }
                        // A newsletter feed's article is the whole newsletter: never the website's text.
                        // A saved one whose email is gone here has its text in the account (SyncManager.keepNewsletterTexts).
                        val newsletter = NewsletterAddresses.isNewsletterFeed(fromFeed?.feedUrl)
                        val newsletterKey = item?.takeIf { newsletter && it.readingList != null }?.key
                        LaunchedEffect(newsletterKey) {
                            if (newsletterKey != null && fromFeed != null) app.appScope.launch { app.sync.keepNewsletterTexts(listOf(NewsletterAddresses.Kept(newsletterKey, item.url, fromFeed.html))) }
                        }
                        val wantFullText = article?.link != null && !newsletter && wantsFullText(fullTextChoice, current.fullArticles, fromFeed != null, isSummary, saved = item?.readingList != null)
                        var fullText by remember(screen.articleKey) { mutableStateOf<FullTextState>(FullTextState.Off) }
                        // Signed in to the article's site (#180): its text loads again, with the sign-in.
                        val signedIn = article?.link?.let { SiteSignIns.forUrl(it, siteSignIns) }
                        var fullTextTries by remember(screen.articleKey) { mutableIntStateOf(0) }
                        LaunchedEffect(screen.articleKey, wantFullText, signedIn?.savedAt, fullTextTries) {
                            val link = article?.link
                            fullText =
                                if (!wantFullText || link == null) {
                                    FullTextState.Off
                                } else {
                                    fullText = FullTextState.Loading
                                    // A saved article shows the one text every device shows (stored in the account),
                                    // unless this device is signed in to its site: then its own full text (#180).
                                    val saved = item?.readingList != null && signedIn == null
                                    val html =
                                        SharedText.resolve(
                                            saved,
                                            stored = { item?.let { app.sync.storedText(it.key) } },
                                            extract = { app.articleText(link) },
                                            store = { own -> item?.let { app.sync.storeText(it.key, own) } },
                                            kept = { item?.let { repository.text(it.key, ReadingLists.EXTRACTED) } },
                                        )
                                    if (html != null) {
                                        // Kept with the item, for the next time it is opened.
                                        item?.let { app.appScope.launch { repository.putText(it.key, ReadingLists.EXTRACTED, html) } }
                                        // Loaded with the sign-in: the whole article replaces a preview stored before,
                                        // in the account and in Instapaper (#467, #468).
                                        if (item?.readingList != null && signedIn != null) app.appScope.launch { app.upgradeText(item.key, html) }
                                        FullTextState.Shown(html)
                                    } else {
                                        FullTextState.Failed
                                    }
                                }
                        }
                        // Opening a feed article marks it as read.
                        LaunchedEffect(screen.articleKey, fromFeed != null) { fromFeed?.let { a -> app.appScope.launch { repository.setRead(a.key, true) } } }
                        // A saved article's highlights made in Instapaper's own apps come in when it opens (#164).
                        LaunchedEffect(screen.articleKey) { item?.takeIf { it.readingList != null }?.let { app.services.lookAtHighlights(it.key) } }
                        // One that came in without the page's picture (the inbox, Instapaper, or saved before #268)
                        // gets it when it opens (#275).
                        LaunchedEffect(screen.articleKey) { item?.takeIf { it.needsDescription() }?.let { app.appScope.launch { repository.describe(it.key) } } }
                        SystemBarsFollowTheme(current.reader.isDark(appDark))
                        CompositionLocalProvider(LocalScreenSettled provides settled) {
                            ReaderTheme(style = current.reader, appearance = current.appearance, appDark = appDark) {
                                ReaderScreen(
                                    article = article,
                                    feed = fromFeed?.let { library.feed(it.feedUrl) } ?: item?.let { ReadingLists.source(it, library) },
                                    style = current.reader,
                                    // The same with or without a service, which only syncs Saved.
                                    fullText = fullText,
                                    loading = libraryOrNull == null,
                                    showImages = current.showImages,
                                    snackbarHostState = snackbar,
                                    highlights =
                                        (item?.url ?: article?.link)?.let { link ->
                                            ReaderHighlights(
                                                highlights = item?.highlights.orEmpty(),
                                                // A feed article that isn't saved yet goes to To read with its first highlight.
                                                onAdd = { h -> editLibrary { it.addHighlight(link, article?.title, h, System.currentTimeMillis()) } },
                                                onNote = { id, note -> item?.let { i -> editLibrary { it.setHighlightNote(i.key, id, note) } } },
                                                onRemove = { id -> item?.let { i -> editLibrary { it.removeHighlight(i.key, id) } } },
                                                notCopied = item?.let { notCopied[it.key] }.orEmpty(),
                                            )
                                        },
                                    actions =
                                        ReaderActions(
                                            onBack = ::pop,
                                            onStyleChange = { style -> app.appScope.launch { app.settings.setReaderStyle(style) } },
                                            onSave = { article?.let { it.link?.let { link -> readLater(link, it.title, inReader = true) } } },
                                            onShare = { article?.let(::share) },
                                            onOpenInBrowser = { article?.let { a -> a.link?.let { ExternalApps.openInTab(context, it, a.title) } } },
                                            // Sign in, or sign in again once signed in: the copy Content keeps can run out while
                                            // the sign-in browser is still signed in, so again is mostly just Done, which
                                            // replaces the stored sign-in.
                                            onSignIn = article?.link?.takeIf { SiteSignIns.siteOf(it) != null }?.let { link -> { push(Screen.SiteSignIn(link)) } },
                                            longText = !isSummary,
                                            signedIn = signedIn != null,
                                            onReport =
                                                article?.link?.let { link ->
                                                    { problem, comment ->
                                                        val version = runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull().orEmpty()
                                                        // The text the reader shows, so it can be compared with the page (#251).
                                                        val text = ArticleReport.textOf((fullText as? FullTextState.Shown)?.html ?: article.html)
                                                        val report = ArticleReport.report(link, problem, comment, "Android", version, text)
                                                        if (report.cut) copyToClipboard(text)
                                                        ExternalApps.openLink(context, report.url)
                                                    }
                                                },
                                            onMarkUnread =
                                                feedArticle?.let { a ->
                                                    {
                                                        app.appScope.launch { repository.setRead(a.key, false) }
                                                        pop()
                                                    }
                                                },
                                            onOpenLink = { url -> ExternalApps.openInTab(context, url, null) },
                                            onToggleFullText = { if (wantFullText && fullText == FullTextState.Failed) fullTextTries++ else fullTextChoice = !wantFullText },
                                            onRetryFullText = { fullTextTries++ },
                                            onOpenSender = article?.let { a -> senders.senderOf(library.articles, a) }?.let { s -> { openSenderPage(s) } },
                                            onUnsubscribe =
                                                article
                                                    ?.takeIf { NewsletterUnsubscribe.canUnsubscribe(it) }
                                                    ?.let { a -> senders.senderOf(library.articles, a) }
                                                    ?.let { s -> { unsubscribe(s, article) } },
                                        ),
                                    item =
                                        item?.let { i ->
                                            ReaderItem(
                                                item = i,
                                                // Archive (or back to To read) keeps the reader open: a message says so.
                                                onArchive = { archive(i) },
                                                onTopics = {
                                                    fileKey = i.key
                                                    fileNote = false
                                                },
                                                onNote = {
                                                    fileKey = i.key
                                                    fileNote = true
                                                },
                                                onLike = { editLibrary { it.setLiked(i.key, !i.liked) } },
                                                // Asks first; once removed, the reader closes.
                                                onRemove = { askRemove(i.key, fromReader = true) },
                                                onProgress = { progress ->
                                                    if (kotlin.math.abs(progress - i.progress) >= 0.01f) {
                                                        editLibrary { lib -> lib.changeItem(i.key) { if (it.readingList == null) it else it.copy(progress = progress) } }
                                                    }
                                                },
                                            )
                                        },
                                )
                            }
                        }
                    }

                    Screen.Settings -> {
                        SystemBarsFollowTheme(appDark)
                        SettingsScreen(settingsState, snackbar, settingsActions)
                    }

                    is Screen.SettingsPage -> {
                        SystemBarsFollowTheme(appDark)
                        SettingsPageScreen(screen.page, settingsState, snackbar, settingsActions)
                    }

                    is Screen.SiteSignIn -> {
                        SystemBarsFollowTheme(appDark)
                        SiteSignInScreen(
                            url = screen.url,
                            onBack = ::pop,
                            onDone = { site, cookie, visited ->
                                pop()
                                if (cookie == null) {
                                    showMessage(resources.getString(R.string.site_sign_in_nothing, site))
                                } else {
                                    // Where the sign-in starts, to renew it later; kept from before when this time didn't show it.
                                    val renewal = SiteSignIns.renewalOf(site, visited)
                                    val before = siteSignIns.firstOrNull { it.site == site }
                                    app.appScope.launch {
                                        app.siteSignIns.save(
                                            SiteSignIn(
                                                site,
                                                cookie,
                                                System.currentTimeMillis(),
                                                renewUrl = renewal?.url ?: before?.renewUrl,
                                                hosts = renewal?.hosts ?: before?.hosts.orEmpty(),
                                            ),
                                        )
                                        app.fullArticles.forget(screen.url)
                                    }
                                    showMessage(resources.getString(R.string.site_sign_in_saved, site))
                                }
                            },
                        )
                    }

                    Screen.Search -> {
                        SystemBarsFollowTheme(appDark)
                        // Preparing every article's text takes a moment with many feeds: off the main thread.
                        val search by produceState<ArticleSearch?>(null, library) { value = withContext(Dispatchers.Default) { ArticleSearch(library) } }
                        // Without words typed, the list is everything the filters let through (#171).
                        // So is searching itself, or typing stutters; the results before stay until the new ones are there.
                        val found by produceState<Pair<Pair<String, SearchFilters>, List<SearchHit>?>?>(null, search, library, searchQuery, searchFilters) {
                            value =
                                withContext(Dispatchers.Default) {
                                    val feedMatches = if (searchQuery.isBlank()) emptyList() else search?.search(searchQuery) { ensureActive() }
                                    val itemMatches = ItemSearch.search(library.items.filter { it.readingList != null }, searchQuery)
                                    (searchQuery to searchFilters) to feedMatches?.let { SearchResults.of(searchQuery, library, it, itemMatches, searchFilters) }
                                }
                        }
                        SearchScreen(
                            state =
                                SearchState(
                                    query = searchQuery,
                                    results = found?.second,
                                    resultsFor = found?.first,
                                    feeds = library.feeds,
                                    listView = current.listView,
                                    showImages = current.showImages,
                                    hasItems = library.items.any { it.readingList != null },
                                    filters = searchFilters,
                                    library = library,
                                    topics = remember(library, searchFilters) { SearchResults.topics(library, searchFilters.scope, searchFilters.topic) },
                                    folders = library.folders,
                                    menuFeeds = remember(library, searchFilters.topic) { SearchResults.menuFeeds(library, searchFilters.topic) },
                                    titleFont = current.reader.font.fontFamily(),
                                ),
                            actions =
                                SearchActions(
                                    onQueryChange = { searchQuery = it },
                                    onFiltersChange = { searchFilters = it },
                                    onTopic = { searchFilters = searchFilters.withTopic(it, library) },
                                    onOpenArticle = { article ->
                                        // Like from the list: it stays in the Unread list when you go back (#157).
                                        readThisVisit = readThisVisit + article.key
                                        openArticle(article)
                                    },
                                    onOpenItem = ::openItem,
                                    onTab = { tab ->
                                        pop()
                                        section =
                                            when (tab) {
                                                MainTab.Saved -> HomeSection.Saved
                                                MainTab.Inbox -> HomeSection.Inbox
                                                else -> HomeSection.Feeds
                                            }
                                    },
                                    onBack = ::pop,
                                ),
                        )
                    }

                }
            }
        }
    }

    // A saved one's topics or note (the reader's buttons, a card's long press): the one sheet (#143),
    // which writes what it says on Save.
    val sheetItem = fileKey?.let { library.item(it) }
    if (sheetItem != null) {
        // Kept with the choice (SaveSheet): what changed elsewhere meanwhile isn't taken for a change made here.
        val opened = rememberSaveable(sheetItem.key, fileNote, saver = SaveChoiceSaver) { SaveChoices.of(sheetItem) }
        SaveSheet(
            kind = if (fileNote) SheetKind.Note else SheetKind.Topics,
            initial = opened,
            folders = Saved.folders(library),
            allTags = library.topicNames(),
            onSave = { _, choice -> editLibrary { SaveChoices.apply(it, sheetItem.key, choice, opened) } },
            onDismiss = { fileKey = null },
            key = sheetItem.key,
            topics = library.folders,
            topicActions = topicActions,
        )
    }

    removingKey?.let { key ->
        RemoveDialog(
            onRemove = {
                editLibrary { Saved.remove(it, key) }
                if (removingFromReader) pop()
                showMessage(resources.getString(R.string.saved_removed))
            },
            onDismiss = { removingKey = null },
        )
    }

    if (saveOpen) {
        SaveSheet(
            kind = SheetKind.New,
            // Add link from a folder in Saved starts in that folder.
            initial =
                SaveChoice(
                    place =
                        (savedFilter.tab as? SavedTab.Folder)
                            ?.takeIf { saveUrl.isEmpty() && section == HomeSection.Saved }
                            ?.let { Place.Folder(it.name) } ?: Place.ToRead,
                ),
            url = saveUrl.ifEmpty { null },
            title = saveTitle,
            folders = Saved.folders(library),
            allTags = library.topicNames(),
            onSave = { url, choice ->
                url?.let {
                    val title = saveTitle.takeIf { saveUrl.isNotEmpty() }
                    // Saving sends too; Don't save only sends.
                    if (choice.keep) save(it, title, choice) else sendAll(choice.sendTo, title ?: it, it, saved = null)
                }
            },
            onDismiss = { saveOpen = false },
            topics = library.folders,
            topicActions = topicActions,
        )
    }

    // Just connected Instapaper (#251): import what it has, once, or not. Asked again next time if dismissed.
    var importAsked by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(serviceStatuses[InstapaperReadingList.ID]) {
        // Disconnected or connected in between: a next connection asks again.
        if (serviceStatuses[InstapaperReadingList.ID] != ServiceStatus.ImportChoice) importAsked = false
    }
    if (serviceStatuses[InstapaperReadingList.ID] == ServiceStatus.ImportChoice && !importAsked) {
        InstapaperImportDialog(
            onChoose = { everything ->
                importAsked = true
                app.appScope.launch { app.services.chooseImport(InstapaperReadingList.ID, everything) }
            },
            onDismiss = { importAsked = true },
        )
    }

    // A sign-in link that would add this device's library to an account, or replace it.
    signInQuestion?.let { SignInQuestionDialog(it, onAnswer = app.account::answerQuestion) }

    // Content's own share sheet (#251).
    val sharing = shareUrl
    if (sharing != null) {
        val title = shareTitle ?: sharing
        val close = {
            shareUrl = null
            shareTitle = null
        }
        ShareSheet(
            title = title,
            url = sharing,
            signedIn = accountState is AccountState.SignedIn,
            apps = remember(shareApps, current.shareCounts) { ShareApps.rank(shareApps, current.shareCounts, { it.id }, { it.target.label }).take(ShareApps.SHOWN) },
            onSend = { emails ->
                close()
                // One message for everyone picked, as the share menu's Send with Content says it.
                app.appScope.launch {
                    val results = emails.map { email -> email to app.sync.share(email, listOf(Sharing.articleFor(library, sharing, title))) }
                    when (val outcome = SendTo.outcome(results)) {
                        is SendTo.Outcome.Sent ->
                            showMessage(
                                outcome.to.singleOrNull()?.let { resources.getString(R.string.share_user_sent, it) }
                                    ?: resources.getQuantityString(R.plurals.share_sent_people, outcome.to.size, outcome.to.size),
                            )
                        is SendTo.Outcome.Failed -> showMessage(resources.getString(outcome.result.messageRes()))
                        null -> Unit
                    }
                }
            },
            hasAccount = app.sync::hasAccount,
            onApp = { picked ->
                close()
                app.appScope.launch { app.settings.countShare(picked.id) }
                if (!ExternalApps.send(context, picked.target, title, sharing, resources.getString(R.string.action_share))) {
                    showMessage(resources.getString(R.string.share_target_missing_short, picked.target.label))
                }
            },
            onCopyLink = {
                close()
                copyToClipboard(sharing)
            },
            onMore = {
                close()
                ExternalApps.share(context, title, sharing, resources.getString(R.string.action_share))
            },
            onDismiss = close,
        )
    }

    // Add feed, from Manage feeds a page of that sheet (declared inside it), else a sheet of its own.
    val addFeedSheet: @Composable () -> Unit = {
        if (addDialogOpen) {
            // "" from the Manage feeds sheet: no topic, and it stays open; else the topic being viewed, if any.
            val fromTopicPage = addIntoTopic
            AddFeedSheet(
                busy = addBusy,
                error = addError,
                topics = library.folders,
                initialTopic = if (fromTopicPage != null) fromTopicPage.ifEmpty { null } else library.topicOf(library.shown(selection)),
                onAdd = { address, topicId ->
                    val attempt = ++addAttempt
                    addBusy = true
                    addError = null
                    app.appScope.launch {
                        val result =
                            try {
                                repository.addFeed(address, topicId)
                            } finally {
                                if (attempt == addAttempt) addBusy = false
                            }
                        val waiting = attempt == addAttempt && addDialogOpen
                        val error = result.errorRes()
                        if (error != null) {
                            // Closed while it looked: the problem comes as a message instead.
                            val text = resources.getString(error)
                            if (waiting) addError = text else if (fromTopicPage != null) withContext(Dispatchers.Main) { showOverSheet(text) } else showMessage(text)
                        } else if (result is AddFeedResult.Added) {
                            if (waiting) {
                                addDialogOpen = false
                                addIntoTopic = null
                            }
                            // From Manage feeds, you stay there; else the new feed shows.
                            if (fromTopicPage == null && (waiting || !addDialogOpen)) {
                                selection = FeedSelection.Single(result.feed.url)
                                section = HomeSection.Feeds
                            }
                            val added = resources.getString(R.string.add_feed_added, result.feed.title)
                            // Manage feeds is still open over the lists.
                            if (fromTopicPage != null) withContext(Dispatchers.Main) { showOverSheet(added) } else showMessage(added)
                        }
                    }
                },
                // A sheet closes when swiped down too: what it was looking for still comes, as a message.
                onDismiss = {
                    addDialogOpen = false
                    addIntoTopic = null
                    addError = null
                    addAttempt++
                    addBusy = false
                },
                topicActions = topicActions,
            )
        }
    }
    // The same, with Open newest, which needs the screens below: out of the sender's page, and of the Newsletter feed page it may be a page of, into the reader.
    val senderPageActions =
        senderActions.copy(
            onOpenNewest = { articleKey ->
                // Out of the sender's page, and of the Newsletter feed page it may be a page of, into the reader.
                openSenderPage(null)
                manageFeedsKind = null
                addChoiceOpen = false
                library.article(articleKey)?.let {
                    readThisVisit = readThisVisit + it.key
                    openArticle(it)
                }
            },
        )
    // What Newsletter feed needs, from + and from Settings; Sign in closes where it came from.
    fun newsletterChoices(onSignIn: () -> Unit) =
        NewsletterChoices(
            signedIn = accountState is AccountState.SignedIn,
            onSignIn = onSignIn,
            topics = library.folders,
            loadAddresses = { app.sync.newsletters() },
            renewAddress = { code -> app.sync.renewNewsletter(code) },
            topicActions = topicActions,
            activity = { feedUrl -> NewsletterAddresses.activity(library.articles, feedUrl) },
            senders = { feedUrl -> senders.list(library.articles, feedUrl) },
            senderActions = senderPageActions,
            onCopy = ::copyToClipboard,
            onShare = { address -> ExternalApps.shareText(context, address, resources.getString(R.string.action_share)) },
        )

    when (manageFeedsKind) {
        FeedKind.Rss ->
            ManageFeedsSheet(
                feeds = library.feeds,
                topics = library.folders,
                problems = problems,
                actions =
                    ManageFeedsActions(
                        onAddFeed = {
                            // Without a topic, as a page of Manage feeds; back there afterwards.
                            addIntoTopic = ""
                            addDialogOpen = true
                        },
                        onEditFeed = { feed, edit -> editFeed(feed, edit) },
                        onRemoveFeed = { feed -> app.appScope.launch { repository.removeFeed(feed.url) } },
                        onReorderFeeds = { topicId, urls -> app.appScope.launch { repository.reorderFeedsIn(topicId, urls) } },
                        onMoveFeed = { feed, topicId, urls -> app.appScope.launch { repository.moveFeedInto(feed.url, topicId, urls) } },
                    ),
                topicActions = topicActions,
                onDismiss = { manageFeedsKind = null },
                addFeed = { addFeedSheet() },
            )
        // Newsletter feeds: every tag's address, as in + › Newsletter feed.
        FeedKind.Newsletter ->
            NewsletterFeedPage(
                newsletterChoices {
                    manageFeedsKind = null
                    push(Screen.SettingsPage(SettingsPage.Account))
                },
                onBack = {
                    manageFeedsKind = null
                    newslettersTag = null
                },
                initialTag = newslettersTag,
            )
        null -> Unit
    }
    // A sender's page, from a sender chip's long press, a newsletter's long press or the reader's sender line.
    senderPageFeed?.let { feedUrl ->
        val list = senders.list(library.articles, feedUrl)
        list.firstOrNull { it.key == senderPageKey }?.let { sender ->
            SenderPage(
                sender = sender,
                givenName = senders.rule(sender.key)?.name,
                actions = senderPageActions,
                onBack = { openSenderPage(null) },
            )
        }
    }
    if (manageTopicsOpen) {
        ManageTopicsSheet(topics = library.folders, actions = topicActions, onDismiss = { manageTopicsOpen = false })
    }

    if (addChoiceOpen) {
        AddChoiceSheet(
            onSubscribe = {
                addChoiceOpen = false
                addDialogOpen = true
            },
            // The save sheet asks for the address (into the folder shown in Saved).
            onSaveArticle = {
                addChoiceOpen = false
                openSave(null, null)
            },
            onDismiss = { addChoiceOpen = false },
            newsletters = newsletterChoices {
                addChoiceOpen = false
                push(Screen.SettingsPage(SettingsPage.Account))
            },
        )
    }

    // Manage feeds for RSS feeds has Add feed as its page.
    if (manageFeedsKind != FeedKind.Rss) addFeedSheet()
}

/** Saved's tab, Liked, tags and type, kept across rotation and process death. */
private val SavedFilterSaver =
    Saver<SavedFilter, String>(
        save = { f ->
            val tab =
                when (val t = f.tab) {
                    SavedTab.ToRead -> "toread"
                    SavedTab.All -> "all"
                    SavedTab.Archive -> "archive"
                    is SavedTab.Folder -> "folder:" + t.name
                }
            // The third slot was the type (dropped); it stays empty so older saved states still read.
            listOf(tab, f.likedOnly.toString(), "", f.tags.joinToString("\u0001"), f.newslettersOnly.toString()).joinToString("\u0000")
        },
        restore = {
            val parts = it.split('\u0000')
            val tab = parts.getOrNull(0).orEmpty()
            SavedFilter(
                tab =
                    when {
                        // Saved's tabs are To read and All: the Archive, kept from before, opens All.
                        tab == "all" || tab == "archive" -> SavedTab.All
                        tab.startsWith("folder:") -> SavedTab.Folder(tab.removePrefix("folder:"))
                        else -> SavedTab.ToRead
                    },
                likedOnly = parts.getOrNull(1) == "true",
                tags = parts.getOrNull(3)?.split('\u0001')?.filter { t -> t.isNotEmpty() }?.toSet().orEmpty(),
                newslettersOnly = parts.getOrNull(4) == "true",
            )
        },
    )

private val SelectionSaver =
    Saver<FeedSelection, String>(
        save = {
            when (it) {
                FeedSelection.All -> ""
                is FeedSelection.InFolder -> "folder:" + it.folderId
                is FeedSelection.Single -> "feed:" + it.feedUrl
                is FeedSelection.Tagged -> "tag:" + it.tag
                is FeedSelection.Sender -> "sender:" + (listOf(it.feedUrl, it.key) + it.members).joinToString("\t")
            }
        },
        restore = {
            when {
                it.startsWith("folder:") -> FeedSelection.InFolder(it.removePrefix("folder:"))
                it.startsWith("feed:") -> FeedSelection.Single(it.removePrefix("feed:"))
                it.startsWith("tag:") -> FeedSelection.Tagged(it.removePrefix("tag:"))
                it.startsWith("sender:") ->
                    it.removePrefix("sender:").split('\t').let { parts ->
                        if (parts.size >= 2) FeedSelection.Sender(parts[0], parts[1], parts.drop(2).toSet().ifEmpty { setOf(parts[1]) }) else FeedSelection.All
                    }
                else -> FeedSelection.All
            }
        },
    )

/** Search's kind, picked feeds and topic, kept across rotation and process death. */
private val SearchFiltersSaver =
    Saver<SearchFilters, String>(
        save = { f -> listOf(f.scope.name, f.feedUrls.joinToString("\u0001"), f.topic.orEmpty()).joinToString("\u0000") },
        restore = {
            val parts = it.split('\u0000')
            SearchFilters(
                scope = SearchFilter.entries.firstOrNull { s -> s.name == parts.getOrNull(0) } ?: SearchFilter.All,
                // A state kept from the older filters (five parts) starts without them.
                feedUrls = if (parts.size == 3) parts[1].split('\u0001').filter { u -> u.isNotEmpty() }.toSet() else emptySet(),
                topic = if (parts.size == 3) parts[2].ifEmpty { null } else null,
            )
        },
    )
