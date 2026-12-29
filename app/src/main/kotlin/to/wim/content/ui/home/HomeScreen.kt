package to.wim.content.ui.home

import android.icu.text.RelativeDateTimeFormatter
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.DpSize
import to.wim.content.data.ReadingState
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import android.text.format.DateUtils
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import to.wim.content.data.ListView
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import to.wim.content.data.ArticleDays
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.animate
import to.wim.content.sync.LinkSent
import to.wim.content.ui.cookiePath
import to.wim.content.ui.Cookie
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.material3.ScaffoldDefaults
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.Role
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import to.wim.content.ui.LocalNow
import to.wim.content.ui.MessageHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import coil3.compose.AsyncImage
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import to.wim.content.R
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.CircularProgressIndicator
import to.wim.content.ui.settings.EmailLinkFields
import androidx.compose.material3.TextButton
import androidx.compose.foundation.layout.widthIn
import to.wim.content.data.Article
import to.wim.content.data.Feed
import to.wim.content.data.NewsletterAddresses
import to.wim.content.data.Folder
import to.wim.content.data.Item
import to.wim.content.data.Saved
import to.wim.content.data.SavedFilter
import to.wim.content.data.FeedChips
import to.wim.content.data.FeedSelection
import to.wim.content.data.NewsletterSender
import to.wim.content.data.NewsletterSenders
import to.wim.content.data.ScrollRead
import to.wim.content.data.ScrollReadBatch
import to.wim.content.data.ShownList
import to.wim.content.data.feedTagsInOrder
import kotlinx.coroutines.flow.distinctUntilChanged
import to.wim.content.feed.Html
import to.wim.content.ui.theme.PageMenu
import to.wim.content.ui.theme.PageMenuItem
import to.wim.content.ui.theme.InTextDirection
import to.wim.content.ui.theme.AppShapes
import to.wim.content.ui.theme.EmptyState
import to.wim.content.ui.theme.LocalEmptyStateBadge
import to.wim.content.ui.theme.Motion
import to.wim.content.ui.theme.SkeletonLine
import to.wim.content.ui.theme.readableWidth

/** What the article list shows. */
data class HomeState(
    val feeds: List<Feed>,
    val articles: List<Article>,
    val selection: FeedSelection,
    val unreadOnly: Boolean,
    val unreadCounts: Map<FeedSelection, Int>,
    val refreshing: Boolean,
    /** False until the first articles have been downloaded. */
    val hasAnyArticles: Boolean,
    /** False until the stored feeds have been read, so the empty state doesn't flash at start. */
    val loaded: Boolean = true,
    /** The stored feeds couldn't be read. */
    val loadFailed: Boolean = false,
    /** Show each article's picture as a thumbnail. */
    val showImages: Boolean = true,
    val folders: List<Folder> = emptyList(),
    val markReadOnScroll: Boolean = false,
    val listView: ListView = ListView.Medium,
    /** Which destination is shown: Feeds or Saved. */
    val section: HomeSection = HomeSection.Feeds,
    /** Saved, for its destination and the drawer. */
    val saved: SavedHome? = null,
    /** How many articles are unread in the tag, feed or sender picked: the number on Unread, and whether Mark all as read shows. */
    val unreadHere: Int = 0,
    /** How many are still to read under Saved's chosen chip: the number on To read. */
    val toReadCount: Int = 0,
    /** Signed in to a Content account: the Inbox shows in the navigation bar (#246). */
    val signedIn: Boolean = false,
    /** The Content account's address, for its picture on Settings in the search bar; null when signed out. */
    val accountEmail: String? = null,
    /** Feeds' topic chips: the topics with articles in the state shown, and the one chosen (feedChips). */
    val topicChips: List<String>? = null,
    /** Feeds' feed chips: the feeds (by address) with articles in the tab shown; null: every feed. */
    val feedChipsShown: Set<String>? = null,
    /** While a newsletter feed (or one of its senders) is picked: its senders, as chips after it (NewsletterSenders.chips). */
    val senderChips: List<NewsletterSender> = emptyList(),
    /** How many articles shared with you are unread, for the Inbox's badge. */
    val inboxUnread: Int = 0,
    /** The newsletters' dot on Saved in the bar (setting on and a newsletter waits unread). */
    val savedDot: Boolean = false,
    /** The Inbox, for its destination; null while signed out. */
    val inbox: InboxHome? = null,
    /** The keys of the articles that are in Saved: Feeds marks them. */
    val savedArticles: Set<String> = emptySet(),
)

/** The app's top-level destinations (#119, #246): Feeds, Saved and the Inbox. */
enum class HomeSection { Feeds, Saved, Inbox }

class HomeActions(
    val onSelect: (FeedSelection) -> Unit,
    val onUnreadOnlyChange: (Boolean) -> Unit,
    val onOpenArticle: (Article) -> Unit,
    /** Long-press › Mark as read or unread (#221). */
    val onToggleRead: (Article) -> Unit,
    /** Long-press › Save: saved, to read later (#107, #221). */
    val onReadLater: (Article) -> Unit = {},
    /** Long-press › Share (#221): a feed article, or a saved item. */
    val onShareArticle: (Article) -> Unit = {},
    /** A newsletter's long press › About its sender: the sender's page. */
    val onOpenSenderOf: (Article) -> Unit = {},
    /** A newsletter's long press › Mute its sender (a message offers Undo). */
    /** A sender chip's long press: the sender's page. */
    val onOpenSender: (NewsletterSender) -> Unit = {},
    val onShareItem: (Item) -> Unit = {},
    /** Puts an item shared with you in To read or the Archive (#167). */
    /** Shows the Inbox (#246): what other Content users shared with you. */
    val onShowInbox: () -> Unit = {},
    val onRefresh: () -> Unit,
    val onMarkAllRead: () -> Unit,
    /** Articles that scrolled off the top, with Mark as read on scroll on. */
    val onScrolledPast: (Set<String>) -> Unit,
    /**
     * Scrolled all the way into All caught up at the end of Unread (Mark as read on scroll): done
     * with the section, so the articles read this visit leave the list and the All caught up page shows.
     */
    val onScrolledToCaughtUp: () -> Unit = {},
    /**
     * New articles came in above the ones on screen and the list went to the top (#394): the
     * articles read this visit leave the Unread list, as after a refresh, instead of waiting under
     * the new ones to be scrolled past again.
     */
    val onNewArticlesOnTop: () -> Unit = {},
    val onAddFeed: () -> Unit,
    val onImportOpml: () -> Unit,
    /** Tries again to open the stored library, after that failed. */
    val onRetryLoad: () -> Unit,
    /** Emails a sign-in link from the welcome screen; gives back whether it was sent (#166). */
    val onSendLink: (email: String, result: (LinkSent) -> Unit) -> Unit = { _, result -> result(LinkSent.Failed) },
    val onOpenSettings: () -> Unit,
    /** The navigation bar's destinations. */
    val onShowFeeds: () -> Unit = {},
    val onShowSaved: () -> Unit = {},
    val onSavedFilter: (SavedFilter) -> Unit = {},
    val onOpenItem: (Item) -> Unit = {},
    /** The search bar's +, in every place: asks Subscribe to feed or Save article. */
    val onAdd: () -> Unit = {},
    /** Archives a saved item, or puts an archived one back to read (a card's menu in Saved). */
    val onArchiveItem: (Item) -> Unit = {},
    /** Opens Organise for a saved item (a card's menu in Saved). */
    val onFileItem: (Item) -> Unit = {},
    /** Long-press › Remove from Saved (#263), with Undo. */
    /** Opens the search through every feed's articles and Saved. */
    val onOpenSearch: () -> Unit = {},
    /** An empty newsletter feed's Show address: the Newsletters page on that feed's tag. */
    val onShowNewsletterAddress: (feedUrl: String) -> Unit = {},
)

/** The article list: Feeds, Saved or the Inbox, with their chips; no ☰ menu (every place is a chip). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    state: HomeState,
    snackbarHostState: SnackbarHostState,
    actions: HomeActions,
    /** What the feed list showed, kept while it is off screen (an article, Saved, the Inbox; #394). */
    shownList: ShownList = remember { ShownList() },
) {
    // Saved replaces the feed sections: its own title, tabs and chips, no Mark all read.
    val reading = state.saved?.takeIf { state.section == HomeSection.Saved }
    val inbox = state.inbox?.takeIf { state.section == HomeSection.Inbox }
    val inFeeds = reading == null && inbox == null
    // Mark all as read is the FAB in Feeds (Unread and All) and the Inbox while something is unread (2026-11-07).
    val markAll: () -> Unit = {
        when {
            inbox != null -> inbox.onMarkAllRead()
            reading != null -> reading.onMarkAllRead()
            else -> actions.onMarkAllRead()
        }
    }
    val markAllRead =
        when {
            inbox != null -> ListEnd.inboxHasUnread(inbox.items)
            // Saved: while an unread newsletter is in the list shown.
            reading != null -> reading.items.any { it.unread }
            inFeeds -> state.articles.isNotEmpty() && ListEnd.showsMarkAllRead(state.unreadHere)
            else -> false
        }
    val feedTags = state.topicChips ?: remember(state.feeds, state.folders) { feedTagsInOrder(state.feeds, state.folders) }
    val wide = isWideWindow()
    val fabRoom = remember { FabRoom() }
    // Feeds, Saved and the Inbox each keep where their list was while another one shows.
    val sections = rememberSaveableStateHolder()
    // Feed, Saved and the Inbox in the navigation bar (#189, #246); Search opens from the search bar.
    val tab =
        when {
            reading != null -> MainTab.Saved
            inbox != null -> MainTab.Inbox
            else -> MainTab.Feeds
        }
    val onTab: (MainTab) -> Unit = { t ->
        when (t) {
            MainTab.Feeds -> actions.onShowFeeds()
            MainTab.Saved -> actions.onShowSaved()
            MainTab.Inbox -> actions.onShowInbox()
            MainTab.Search -> actions.onOpenSearch()
        }
    }

    run {
        val hasArticles =
            when {
                reading != null -> reading.items.isNotEmpty()
                inbox != null -> inbox.items.isNotEmpty()
                else -> state.articles.isNotEmpty()
            }
        // The whole header slides away while scrolling down and returns when scrolling up.
        val scrollBehavior = TopAppBarDefaults.enterAlwaysScrollBehavior(canScroll = { hasArticles })
        // Another section, or a list with nothing left to scroll, shows the header again. When the
        // list turns into the All caught up page (scrolled into it), the header slides back in as
        // slowly as the page fades in, not at once.
        LaunchedEffect(state.selection, state.section, reading?.filter, hasArticles) {
            val from = scrollBehavior.state.heightOffset
            if (!hasArticles && from != 0f) {
                animate(from, 0f, animationSpec = tween(ListEnd.CAUGHT_UP_FADE_MS, easing = Motion.Standard)) { value, _ ->
                    scrollBehavior.state.heightOffset = value
                }
            } else {
                scrollBehavior.state.heightOffset = 0f
            }
        }
        // On wide windows Feed and Saved move to a navigation rail at the side.
        Row(Modifier.fillMaxSize()) {
            if (wide) MainNavigationRail(tab, onTab, state.inbox != null, state.inboxUnread, state.savedDot)
            Scaffold(
                modifier = Modifier.weight(1f).nestedScroll(scrollBehavior.nestedScrollConnection),
                // The rail already keeps clear of what is at its own side.
                contentWindowInsets = if (wide) ScaffoldDefaults.contentWindowInsets.only(WindowInsetsSides.Vertical + WindowInsetsSides.End) else ScaffoldDefaults.contentWindowInsets,
                // While the FAB fades out (all marked read), the message shows in its own place
                // straight away, not above the vanishing FAB first (2026-12-05).
                snackbarHost = { MessageHost(snackbarHostState, Modifier.offset { IntOffset(0, fabRoom.messageDrop(this)) }) },
                topBar = {
                    CollapsingHeader(scrollBehavior, besideRail = wide) {
                        HomeSearchBar(
                            onSearch = actions.onOpenSearch,
                            onAdd = actions.onAdd,
                            onSettings = actions.onOpenSettings,
                            accountEmail = state.accountEmail,
                            showImages = state.showImages,
                        )
                        if (reading != null) {
                            ViewSwitch(
                                labels = listOf(stringResource(R.string.reading_list_to_read), stringResource(R.string.filter_all)),
                                count = state.toReadCount,
                                selected = Saved.states.indexOf(reading.filter.tab).coerceAtLeast(0),
                                // A topic stays chosen when the view changes.
                                onSelect = { i -> Saved.states.getOrNull(i)?.let { actions.onSavedFilter(reading.filter.copy(tab = it)) } },
                            )
                            // No chips (no tags, nothing liked): keep their room, so the cards don't touch the switch (#333).
                            if (!Saved.showsChips(reading.tags, reading.showsLiked, reading.showsNewsletters)) Spacer(Modifier.height(8.dp))
                            TagChips(
                                tags = reading.tags,
                                top = 0.dp,
                                iconOf = { name -> state.folders.firstOrNull { it.title.equals(name, ignoreCase = true) }?.icon },
                                selected = reading.filter.tags.firstOrNull(),
                                onSelect = { t -> actions.onSavedFilter(reading.filter.copy(likedOnly = false, newslettersOnly = false, tags = setOfNotNull(t))) },
                                // Liked is a group like a tag (#206): one at a time, before the tags; only when
                                // something liked is in the tab shown (or Liked is chosen). Newsletters follows it,
                                // the same way: only when a newsletter is in the tab shown.
                                liked =
                                    if (!reading.showsLiked && !reading.showsNewsletters) {
                                        null
                                    } else {
                                        {
                                            if (reading.showsLiked) {
                                                val on = reading.filter.likedOnly
                                                FilterChip(
                                                    selected = on,
                                                    onClick = { actions.onSavedFilter(reading.filter.copy(likedOnly = !on, newslettersOnly = false, tags = emptySet())) },
                                                    label = { Text(stringResource(R.string.reading_list_liked)) },
                                                    leadingIcon = {
                                                        Icon(
                                                            painterResource(if (on) R.drawable.ic_favorite_filled else R.drawable.ic_favorite),
                                                            contentDescription = null,
                                                            modifier = Modifier.size(FilterChipDefaults.IconSize),
                                                        )
                                                    },
                                                )
                                            }
                                            if (reading.showsNewsletters) NewslettersChip(reading) { on -> actions.onSavedFilter(reading.filter.copy(likedOnly = false, newslettersOnly = on, tags = emptySet())) }
                                        }
                                    },
                            )
                        } else if (inFeeds && state.feeds.isNotEmpty()) {
                            ViewSwitch(
                                labels = listOf(stringResource(R.string.filter_unread), stringResource(R.string.filter_all)),
                                count = state.unreadHere,
                                selected = if (state.unreadOnly) 0 else 1,
                                onSelect = { i -> actions.onUnreadOnlyChange(i == 0) },
                            )
                            val feedDot: (Feed) -> Boolean = { feed -> FeedChips.showsUnreadDot(state.unreadOnly, state.unreadCounts[FeedSelection.Single(feed.url)] ?: 0) }
                            // Press and hold a Newsletters feed's chip: its tag's address, on the Newsletters page.
                            val showAddressLabel = stringResource(R.string.newsletter_show_address)
                            val newsletterAddressOf: (Feed) -> (() -> Unit)? = { feed ->
                                if (NewsletterAddresses.isNewsletterFeed(feed.url)) ({ actions.onShowNewsletterAddress(feed.url) }) else null
                            }
                            val chips =
                                remember(state.feeds, state.folders, feedTags, state.selection, state.feedChipsShown, state.senderChips) {
                                    FeedChips.of(state.feeds, state.folders, feedTags, state.selection, state.feedChipsShown, state.senderChips)
                                }
                            // A feed's chip, and after a newsletter feed's its senders, each a chip of its own like a feed:
                            // tapping one shows it alone, tapping it again goes [back] (its topic, or everything).
                            val feedChip: @Composable (Feed, FeedSelection) -> Unit = { feed, back ->
                                val on = chips.feedChosen(feed.url)
                                // A newsletter feed with senders: only its senders, each a chip of its own.
                                if (chips.showsFeedChip(feed.url)) {
                                    FeedChip(
                                        feed,
                                        on,
                                        feedDot(feed),
                                        onLongClick = newsletterAddressOf(feed),
                                        longClickLabel = showAddressLabel.takeIf { NewsletterAddresses.isNewsletterFeed(feed.url) },
                                    ) { actions.onSelect(if (on) back else FeedSelection.Single(feed.url)) }
                                }
                                chips.sendersOf(feed.url).forEach { sender ->
                                    val chosen = sender.key == chips.chosenSender && feed.url == chips.chosenFeed
                                    FeedChip(
                                        sender.shownAs(feed),
                                        chosen,
                                        FeedChips.showsUnreadDot(state.unreadOnly, sender.unread),
                                        envelopeBadge = true,
                                        // Press and hold: the sender's page (rename, mute, combine).
                                        onLongClick = { actions.onOpenSender(sender) },
                                        longClickLabel = stringResource(R.string.newsletter_sender_about, sender.name),
                                    ) {
                                        actions.onSelect(if (chosen) back else FeedSelection.Sender.of(sender))
                                    }
                                }
                            }
                            // Only with more than one chip: a single one filters nothing.
                            if (chips.rowShown) {
                            TagChips(
                                tags = chips.rowTopics,
                                top = 0.dp,
                                iconOf = { name -> state.folders.firstOrNull { it.title.equals(name, ignoreCase = true) }?.icon },
                                selected = chips.chosenTopic,
                                // A topic, or nothing: tapping the chosen topic (or its feed's) again lets go.
                                onSelect = { t -> actions.onSelect(if (t == null) FeedSelection.All else FeedSelection.Tagged(t)) },
                                // In All, a dot on the chips with something unread (in Unread they all have).
                                dotted = { t -> FeedChips.showsUnreadDot(state.unreadOnly, state.unreadCounts[FeedSelection.Tagged(t)] ?: 0) },
                                // After the topics and a divider, in the same row: the feeds without a topic
                                // (#251 had them in ☰), or, while a topic is chosen, that topic's feeds.
                                loose =
                                    when {
                                        chips.chosenTopic != null && chips.topicFeeds.isNotEmpty() -> {
                                            {
                                                val topic = chips.chosenTopic
                                                chips.topicFeeds.forEach { feed -> feedChip(feed, FeedSelection.Tagged(topic)) }
                                            }
                                        }
                                        chips.rowLoose.isNotEmpty() -> {
                                            {
                                                chips.rowLoose.forEach { feed -> feedChip(feed, FeedSelection.All) }
                                            }
                                        }
                                        else -> null
                                    },
                            )
                            }
                        }
                    }
                },
                bottomBar = { if (!wide) MainNavigationBar(tab, onTab, state.inbox != null, state.inboxUnread, state.savedDot) },
                floatingActionButton = {
                    // Mark all as read is the FAB in Feeds and the Inbox (2026-11-07; + is in the search
                    // bar): with its words while the header shows, just ✓✓ while scrolling down.
                    MarkAllReadFab(
                        shown = markAllRead,
                        expanded = ListEnd.fabExpanded(scrollBehavior.state.collapsedFraction),
                        onMarkAllRead = markAll,
                        room = fabRoom,
                    )
                },
            ) { innerPadding ->
                Box(
                    Modifier
                        .fillMaxSize()
                        .padding(innerPadding),
                ) {
                // Each place keeps its own list and where it was scrolled to while another one shows.
                sections.SaveableStateProvider(tab.name) {
                if (!state.loaded && state.loadFailed) {
                    EmptyState(painterResource(R.drawable.ic_info), stringResource(R.string.library_failed), body = stringResource(R.string.library_failed_body)) {
                        Button(onClick = actions.onRetryLoad) { Text(stringResource(R.string.retry)) }
                    }
                } else if (inbox != null) {
                    CookieRefreshBox(
                        isRefreshing = state.refreshing,
                        onRefresh = actions.onRefresh,
                        shownKeys = remember(inbox.items) { inbox.items.map { it.key } },
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        InboxContent(inbox, state.listView, state.showImages)
                    }
                } else if (reading != null) {
                    CookieRefreshBox(
                        isRefreshing = state.refreshing,
                        onRefresh = actions.onRefresh,
                        shownKeys = remember(reading.items) { reading.items.map { it.key } },
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        SavedContent(
                            reading,
                            state.showImages,
                            actions.onOpenItem,
                            onArchive = actions.onArchiveItem,
                            onFile = actions.onFileItem,
                            onShare = actions.onShareItem,
                            onClearFilters = { actions.onSavedFilter(reading.filter.copy(likedOnly = false, newslettersOnly = false, tags = emptySet())) },
                        )
                    }
                } else {
                CookieRefreshBox(
                    isRefreshing = state.refreshing,
                    onRefresh = actions.onRefresh,
                    shownKeys = remember(state.articles) { state.articles.map { it.key } },
                    modifier = Modifier.fillMaxSize(),
                ) {
                    val content =
                        when {
                            !state.loaded -> HomeContent.Loading
                            // Signed in every account has a feed for newsletters, which no one added.
                            state.feeds.isEmpty() ||
                                !state.hasAnyArticles && !state.refreshing && state.feeds.all { NewsletterAddresses.isNewsletterFeed(it.url) } &&
                                !NewsletterAddresses.isNewsletterFeed((state.selection as? FeedSelection.Single)?.feedUrl) -> HomeContent.NoFeeds
                            !state.hasAnyArticles && state.refreshing -> HomeContent.Loading
                            // The feed for newsletters itself: Empty shows its address.
                            !state.hasAnyArticles &&
                                (state.unreadOnly || !NewsletterAddresses.isNewsletterFeed((state.selection as? FeedSelection.Single)?.feedUrl)) -> HomeContent.NoArticles
                            state.articles.isEmpty() -> HomeContent.Empty
                            else -> HomeContent.Articles
                        }
                    AnimatedContent(
                        targetState = content,
                        transitionSpec = {
                            // Scrolled into All caught up: the page fades in slowly, with the header.
                            if (initialState == HomeContent.Articles && targetState == HomeContent.Empty) {
                                val slow = tween<Float>(ListEnd.CAUGHT_UP_FADE_MS, easing = Motion.Standard)
                                fadeIn(slow) togetherWith fadeOut(slow)
                            } else {
                                fadeIn(Motion.fadeSpec()) togetherWith fadeOut(Motion.fadeSpec())
                            }
                        },
                        label = "home",
                    ) { shown ->
                        when (shown) {
                            HomeContent.NoFeeds ->
                                if (state.signedIn) {
                                    NoFeeds(actions.onAddFeed, actions.onImportOpml)
                                } else {
                                    Welcome(actions.onSendLink, actions.onAddFeed, actions.onImportOpml)
                                }
                            HomeContent.Loading -> ArticleSkeletons()
                            HomeContent.NoArticles -> NothingToShow(unread = null, state.refreshing, actions.onRefresh)
                            HomeContent.Empty -> {
                                val newsletterFeed =
                                    (state.selection as? FeedSelection.Single)?.feedUrl?.takeIf { NewsletterAddresses.isNewsletterFeed(it) }
                                if (newsletterFeed != null && !state.unreadOnly) {
                                    NoNewsletters { actions.onShowNewsletterAddress(newsletterFeed) }
                                } else {
                                    NothingToShow(unread = state.unreadOnly.takeIf { it }, state.refreshing, actions.onRefresh)
                                }
                            }
                            HomeContent.Articles -> ArticleList(state, actions, shownList)
                        }
                    }
                }
                }
                }
                }
            }
        }
    }
}

private enum class HomeContent { NoFeeds, Loading, NoArticles, Empty, Articles }

private const val SKELETON_ROWS = 6

/** A newsletter row's long-press entries about its sender: its page, and Mute; none for other articles. */
@Composable
private fun senderMenu(
    article: Article,
    feed: Feed?,
    actions: HomeActions,
): List<RowMenuAction> {
    if (!NewsletterAddresses.isNewsletterFeed(article.feedUrl)) return emptyList()
    val senders = LocalNewsletterSenders.current
    if (NewsletterSenders.keyOf(article) == null) return emptyList()
    val name = senders.shown(feed, article)?.title ?: return emptyList()
    return listOf(
        RowMenuAction(R.drawable.ic_mail, stringResource(R.string.newsletter_sender_about, name)) { actions.onOpenSenderOf(article) },
    )
}

@Composable
private fun ArticleList(
    state: HomeState,
    actions: HomeActions,
    shown: ShownList,
) {
    // A different feed starts at the top.
    val listState = rememberSaveable(state.selection, saver = LazyListState.Saver) { LazyListState() }
    // One feed shows no feed name, except a newsletter feed, which mixes many senders.
    val showFeedName =
        when (val selection = state.selection) {
            is FeedSelection.Single -> NewsletterAddresses.isNewsletterFeed(selection.feedUrl)
            is FeedSelection.Sender -> false
            else -> true
        }
    val feedsByUrl = remember(state.feeds) { state.feeds.associateBy { it.url } }
    val days = remember(state.articles) { ArticleDays.group(state.articles, ZoneId.systemDefault()) }
    // Where each list item is: a date header, or how many articles come before it.
    val articlesBefore =
        remember(days) {
            buildList {
                var count = 0
                days.forEach { (_, articles) ->
                    add(count)
                    articles.forEach { _ -> add(count++) }
                }
            }
        }
    // New articles arriving above the ones on screen (a refresh on coming back, another device)
    // bring the list back to the top, so they aren't hidden above it and marked read unseen (#394).
    // Also while it was off screen: back from an article, Saved or the Inbox, it goes to the top then.
    val articleKeys = remember(state.articles) { state.articles.map { it.key } }
    val list = state.selection
    LaunchedEffect(articleKeys) {
        val visible = listState.layoutInfo.visibleItemsInfo.mapNotNull { it.key as? String }
        if (shown.arrived(list, articleKeys, visible)) {
            listState.scrollToItem(0)
            // A fresh list: what was read this visit leaves it, as after a refresh.
            actions.onNewArticlesOnTop()
        }
    }
    DisposableEffect(listState) {
        onDispose { shown.left(list, listState.layoutInfo.visibleItemsInfo.mapNotNull { it.key as? String }) }
    }
    // Scrolled all the way into All caught up at the end: its cookie fills and pops.
    var caughtUp by remember(listState) { mutableStateOf(false) }
    if (state.markReadOnScroll) {
        val articles by rememberUpdatedState(state.articles)
        val positions by rememberUpdatedState(articlesBefore)
        val onScrolledPast by rememberUpdatedState(actions.onScrolledPast)
        val onScrolledToCaughtUp by rememberUpdatedState(actions.onScrolledToCaughtUp)
        val caughtUpEnd by rememberUpdatedState(ListEnd.showsCaughtUpEnd(state.markReadOnScroll, state.unreadOnly, state.articles.size))
        // Stored read together when the list stops, not one by one while it moves: each change of
        // the library works the lists out again, which made scrolling stutter.
        val batch = remember(listState) { ScrollReadBatch() }
        val store = { batch.take().takeIf { it.isNotEmpty() }?.let { onScrolledPast(it) } }
        LaunchedEffect(listState) {
            snapshotFlow { listState.isScrollInProgress }.collect { moving -> if (!moving) store() }
        }
        DisposableEffect(listState) { onDispose { store() } }
        LaunchedEffect(listState) {
            // Only articles that were on screen count (#157): new ones arriving above aren't marked unseen.
            val seen = HashSet<String>()
            snapshotFlow { Triple(listState.firstVisibleItemIndex, listState.layoutInfo.totalItemsCount, listState.layoutInfo.visibleItemsInfo.mapNotNull { it.key as? String }) }
                .distinctUntilChanged()
                .collect { (first, total, visible) ->
                    seen += visible
                    batch.add(ScrollRead.scrolledPast(articles, positions.getOrElse(first) { articles.size }, seen))
                    // Everything has gone past the top: the list becomes the All caught up page.
                    if (!caughtUp && ListEnd.reachedCaughtUp(caughtUpEnd, first, total)) {
                        store()
                        // The cookie fills and pops first, then the page takes over.
                        caughtUp = true
                        delay(ListEnd.CAUGHT_UP_POP_MS.toLong())
                        onScrolledToCaughtUp()
                    }
                }
        }
    }
    LazyColumn(
        state = listState,
        modifier =
            Modifier
                .fillMaxSize()
                .readableWidth(),
        // Room at the end for the Mark all as read FAB.
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 88.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        days.forEach { (day, articles) ->
            stickyHeader(key = "day:$day") { DayHeader(day) }
            items(articles, key = { it.key }) { article ->
                // No swipes (#305): the long press holds every action.
                Box(Modifier.animateItem()) {
                    ArticleRow(
                        article = article,
                        feed = if (showFeedName) feedsByUrl[article.feedUrl] else null,
                        view = state.listView,
                        showImage = state.showImages,
                        saved = article.key in state.savedArticles,
                        onClick = { actions.onOpenArticle(article) },
                        onFeedClick = { actions.onSelect(FeedSelection.Single(article.feedUrl)) },
                        // Long-press (#221): read or unread, Save, Share; a newsletter also its sender's page and Mute.
                        menu =
                            listOfNotNull(
                                RowMenuAction(
                                    if (article.read) R.drawable.ic_mark_unread else R.drawable.ic_mark_read,
                                    stringResource(if (article.read) R.string.action_mark_unread else R.string.action_mark_read),
                                ) { actions.onToggleRead(article) },
                                article.link?.let { RowMenuAction(R.drawable.ic_reading_list, stringResource(R.string.action_save)) { actions.onReadLater(article) } },
                                article.link?.let { RowMenuAction(R.drawable.ic_share, stringResource(R.string.action_share)) { actions.onShareArticle(article) } },
                            ) + senderMenu(article, feedsByUrl[article.feedUrl], actions),
                    )
                }
            }
        }
        // Mark as read on scroll, in Unread: All caught up after the last article, as tall as the
        // list's window, so you can just keep scrolling and the last articles go past the top too;
        // scrolled all the way, the list turns into the All caught up page.
        if (ListEnd.showsCaughtUpEnd(state.markReadOnScroll, state.unreadOnly, state.articles.size)) {
            item(key = CAUGHT_UP_END) {
                val minimum = with(LocalDensity.current) { CAUGHT_UP_MIN_HEIGHT.roundToPx() }
                // Only a new window size changes it: reading the layout here directly redrew it every frame.
                val height by remember(listState, minimum) {
                    derivedStateOf {
                        val info = listState.layoutInfo
                        ListEnd.caughtUpHeight(info.viewportSize.height, info.beforeContentPadding, info.afterContentPadding, minimum)
                    }
                }
                val fadeDistance = with(LocalDensity.current) { CAUGHT_UP_FADE_DISTANCE.toPx() }
                // Where it is before scrolling, for a short list (read and kept while drawing, no recomposition).
                val restTop = remember(listState) { IntArray(1) { -1 } }
                CaughtUpEnd(
                    Modifier.height(with(LocalDensity.current) { height.toDp() }),
                    // How far into the last stretch it is: nothing under the last articles, all the
                    // way at the top (read while drawing, so scrolling doesn't recompose).
                    progress = {
                        val top = listState.layoutInfo.visibleItemsInfo.lastOrNull { it.key == CAUGHT_UP_END }?.offset
                        if (top == null) {
                            0f
                        } else {
                            val rest = ListEnd.caughtUpRestTop(top, listState.firstVisibleItemIndex, listState.firstVisibleItemScrollOffset, restTop[0].takeIf { it >= 0 })
                            if (rest != null) restTop[0] = rest
                            ListEnd.caughtUpProgress(top, fadeDistance, rest)
                        }
                    },
                    filled = caughtUp,
                )
            }
        }
    }
}

private const val CAUGHT_UP_END = "end:caught-up"

private val CAUGHT_UP_MIN_HEIGHT = 240.dp

/** How far from the top All caught up starts to show: the last stretch of scrolling. */
private val CAUGHT_UP_FADE_DISTANCE = 240.dp

/**
 * The end of the list with Mark as read on scroll on: All caught up on Content's cookie, the size of
 * the empty page's. Over the last stretch a `primary` line runs round its outline as far as you have
 * scrolled ([progress], read while drawing), the ✓✓ and the title coming in with it, as the old pull
 * past the end did (owner's wish, 2026-11-08). Once [filled] (scrolled all the way), the cookie fills
 * in the page's grey-blue (`secondaryContainer`), pops with a bouncy spring and turns a few degrees,
 * and the ✓✓ springs in; then the page takes over.
 */
@Composable
private fun CaughtUpEnd(
    modifier: Modifier,
    progress: () -> Float,
    filled: Boolean,
) {
    val badge = LocalEmptyStateBadge.current
    val fill = remember { Animatable(0f) }
    val pop = remember { Animatable(1f) }
    val turn = remember { Animatable(0f) }
    val tick = remember { Animatable(1f) }
    LaunchedEffect(filled) {
        if (!filled) return@LaunchedEffect
        val bouncy = spring<Float>(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow)
        launch { fill.animateTo(1f, tween(ListEnd.CAUGHT_UP_POP_MS / 2)) }
        launch { pop.snapTo(0.88f); pop.animateTo(1f, bouncy) }
        launch { turn.animateTo(8f, bouncy) }
        launch { tick.snapTo(0.5f); tick.animateTo(1f, bouncy) }
    }
    val fillColor = MaterialTheme.colorScheme.secondaryContainer
    val track = MaterialTheme.colorScheme.outlineVariant
    val line = MaterialTheme.colorScheme.primary
    val tickColor = MaterialTheme.colorScheme.onSecondaryContainer
    val stroke = with(LocalDensity.current) { 3.dp.toPx() }
    Column(
        modifier.fillMaxWidth().padding(horizontal = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
    ) {
        Box(
            Modifier
                .padding(bottom = 8.dp)
                .size(badge.size)
                .graphicsLayer {
                    scaleX = pop.value
                    scaleY = pop.value
                    rotationZ = turn.value
                }.drawWithCache {
                    val outline = cookiePath(Cookie.points(size.minDimension), size.width / 2, size.height / 2)
                    // The line runs inside the edge, from the top, clockwise.
                    val inner = cookiePath(Cookie.points(size.minDimension - stroke), size.width / 2, size.height / 2)
                    val measure = PathMeasure().apply { setPath(inner, false) }
                    val length = measure.length
                    val segment = Path()
                    onDrawBehind {
                        val p = progress()
                        val k = fill.value
                        if (k > 0f) drawPath(outline, fillColor, alpha = k)
                        drawPath(inner, track, alpha = ListEnd.caughtUpTrackAlpha(p) * (1f - k), style = Stroke(stroke))
                        segment.reset()
                        if (measure.getSegment(0f, length * p, segment, true)) {
                            drawPath(segment, line, alpha = 1f - k, style = Stroke(stroke, cap = StrokeCap.Round))
                        }
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                painterResource(R.drawable.ic_done_all),
                contentDescription = null,
                Modifier
                    .size(badge.size / 2)
                    .graphicsLayer {
                        alpha = if (filled) 1f else ListEnd.caughtUpAlpha(progress())
                        scaleX = tick.value
                        scaleY = tick.value
                        rotationZ = -turn.value
                    },
                tint = tickColor,
            )
        }
        Text(
            stringResource(R.string.home_caught_up_title),
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Center,
            modifier =
                Modifier
                    .semantics { heading() }
                    .graphicsLayer { alpha = if (filled) 1f else ListEnd.caughtUpAlpha(progress()) },
        )
    }
}

/** "Today", "Yesterday", or the date, above that day's articles; stays at the top while scrolling. */
@Composable
private fun DayHeader(day: LocalDate) {
    val context = LocalContext.current
    val today = Instant.ofEpochMilli(LocalNow.current).atZone(ZoneId.systemDefault()).toLocalDate()
    val label =
        when (day) {
            today -> stringResource(R.string.day_today)
            today.minusDays(1) -> stringResource(R.string.day_yesterday)
            else -> {
                val millis = day.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
                val flags =
                    DateUtils.FORMAT_SHOW_WEEKDAY or DateUtils.FORMAT_SHOW_DATE or
                        if (day.year == today.year) DateUtils.FORMAT_NO_YEAR else DateUtils.FORMAT_SHOW_YEAR
                DateUtils.formatDateTime(context, millis, flags)
            }
        }
    Text(
        text = label,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier =
            Modifier
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.surface)
                .padding(start = 4.dp, top = 12.dp, bottom = 4.dp)
                .semantics { heading() },
    )
}

/** One entry of a row's long-press menu (#221). */
internal class RowMenuAction(
    val icon: Int,
    val label: String,
    val onClick: () -> Unit,
)

/**
 * A row or card that opens [menu] on a long press (#221), with a short vibration; screen readers
 * get the same entries as actions. Without entries it is a plain click.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun Modifier.longPressMenu(
    menu: List<RowMenuAction>,
    onClick: () -> Unit,
    onOpen: () -> Unit,
): Modifier {
    val haptics = LocalHapticFeedback.current
    return this
        .combinedClickable(
            onClick = onClick,
            onLongClick =
                if (menu.isEmpty()) {
                    null
                } else {
                    {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onOpen()
                    }
                },
        ).semantics {
            if (menu.isNotEmpty()) {
                customActions =
                    menu.map { action ->
                        CustomAccessibilityAction(action.label) {
                            action.onClick()
                            true
                        }
                    }
            }
        }
}

/** The long-press menu itself, under the row. */
@Composable
internal fun RowMenu(
    menu: List<RowMenuAction>,
    open: Boolean,
    onClose: () -> Unit,
) {
    PageMenu(open, onClose, menu.map { PageMenuItem(it.label, it.icon, it.onClick) })
}

@Composable
internal fun ArticleRow(
    article: Article,
    feed: Feed?,
    view: ListView,
    showImage: Boolean,
    onClick: () -> Unit,
    /** False for saved items: they have no read state, so they are never dimmed and have no dot (#157). */
    showReadState: Boolean = true,
    /** What kind of article this is, shown at the end of its top line (Search: Feed or Saved). */
    label: String? = null,
    modifier: Modifier = Modifier,
    /** Tapping the feed's name shows only that feed (#185); null where it isn't a filter. */
    onFeedClick: (() -> Unit)? = null,
    /** What a long press offers (#221). */
    menu: List<RowMenuAction> = emptyList(),
    /** Shown where the feed's name goes: who shared it, in the inbox (#246). */
    source: (@Composable () -> Unit)? = null,
    /** In Saved: a tonal Saved label at the end of its top line (Feeds). */
    saved: Boolean = false,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val shown = if (showReadState) article else article.copy(read = false)
    val now = LocalNow.current
    val time =
        remember(shown.sortTime, now) {
            // Not "0 min. ago"; an article that came in since the last minute isn't from the future either.
            if (shown.sortTime > now - DateUtils.MINUTE_IN_MILLIS && shown.sortTime <= now + DateUtils.MINUTE_IN_MILLIS) {
                return@remember RelativeDateTimeFormatter.getInstance().format(RelativeDateTimeFormatter.Direction.PLAIN, RelativeDateTimeFormatter.AbsoluteUnit.NOW)
            }
            DateUtils
                .getRelativeTimeSpanString(
                    shown.sortTime,
                    // An article that came in since the last minute isn't from the future.
                    maxOf(now, minOf(shown.sortTime, now + DateUtils.MINUTE_IN_MILLIS)),
                    DateUtils.MINUTE_IN_MILLIS,
                    DateUtils.FORMAT_ABBREV_RELATIVE,
                ).toString()
        }
    val snippet = remember(shown.html) { Html.snippet(shown.html) }
    val image = shown.imageUrl?.takeIf { showImage && view != ListView.Small }
    Surface(
        shape = AppShapes.Item,
        color = if (shown.read) MaterialTheme.colorScheme.surfaceContainerLow else MaterialTheme.colorScheme.surfaceContainer,
        modifier =
            modifier
                .fillMaxWidth()
                .clip(AppShapes.Item)
                .longPressMenu(menu, onClick) { menuOpen = true },
    ) {
        RowMenu(menu, menuOpen) { menuOpen = false }
        Box {
            when (view) {
                ListView.Small -> {
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        MetaLine(shown, feed, time, showReadState, label, onFeedClick, source, saved)
                        ArticleTitle(shown, MaterialTheme.typography.titleSmall, maxLines = 2)
                    }
                }

                ListView.Medium -> {
                    Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            MetaLine(shown, feed, time, showReadState, label, onFeedClick, source, saved)
                            ArticleTitle(shown, MaterialTheme.typography.titleMedium, maxLines = 3)
                            Snippet(snippet, maxLines = 2)
                        }
                        if (image != null) Thumbnail(image, Modifier.padding(top = 20.dp))
                    }
                }

                ListView.Large -> {
                    Column {
                        if (image != null) LargePicture(image)
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            MetaLine(shown, feed, time, showReadState, label, onFeedClick, source, saved)
                            ArticleTitle(shown, MaterialTheme.typography.titleLarge, maxLines = 3)
                            Snippet(snippet, maxLines = 3)
                        }
                    }
                }
            }
        }
    }
}

/** Unread dot, feed icon and name (or [source]), age, and the Saved label when [saved]. */
@Composable
private fun MetaLine(
    article: Article,
    feed: Feed?,
    time: String,
    showUnreadDot: Boolean,
    label: String?,
    onFeedClick: (() -> Unit)? = null,
    source: (@Composable () -> Unit)? = null,
    saved: Boolean = false,
) {
    if (!saved) {
        MetaLineRow(article, feed, time, showUnreadDot, label, onFeedClick, source, savedWord = null)
        return
    }
    // Only its icon where the word would leave little room for the feed's name: beside a picture, in a long language, with large text.
    BoxWithConstraints {
        val measurer = rememberTextMeasurer()
        val type = MaterialTheme.typography
        val word = stringResource(R.string.article_saved)
        val taken = measurer.measure(time, type.labelMedium).size.width + measurer.measure(word, type.labelSmall).size.width
        val left = maxWidth - with(LocalDensity.current) { taken.toDp() } - MetaLineChrome
        val name = with(LocalDensity.current) { measurer.measure(feed?.title.orEmpty(), type.labelMedium, maxLines = 1).size.width.toDp() }
        MetaLineRow(article, feed, time, showUnreadDot, label, onFeedClick, source, savedWord = left >= minOf(name, FeedNameRoom))
    }
}

/** What the line of an article in Saved has beside its words: the dot, the feed's and Saved's icon, and the space between. */
private val MetaLineChrome = 84.dp

/** The feed's name can be tapped a little around it, but not on the title right under it, which opens the article. */
private class NameTouch(
    view: ViewConfiguration,
) : ViewConfiguration by view {
    override val minimumTouchTargetSize = DpSize(48.dp, 28.dp)
}

/** So much of a feed's name shows before Saved gets its word. */
private val FeedNameRoom = 96.dp

/** [savedWord]: null without the Saved label, else whether it has its word. */
@Composable
private fun MetaLineRow(
    article: Article,
    feed: Feed?,
    time: String,
    showUnreadDot: Boolean,
    label: String?,
    onFeedClick: (() -> Unit)?,
    source: (@Composable () -> Unit)?,
    savedWord: Boolean?,
) {
    val view = LocalViewConfiguration.current
    val unreadLabel = stringResource(R.string.article_unread)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (showUnreadDot && !article.read) {
            Box(
                Modifier
                    .size(8.dp)
                    .background(MaterialTheme.colorScheme.primary, CircleShape)
                    .clearAndSetSemantics { contentDescription = unreadLabel },
            )
        }
        if (source != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.weight(1f, fill = false),
            ) { source() }
        } else if (feed != null) {
            CompositionLocalProvider(LocalViewConfiguration provides remember(view) { NameTouch(view) }) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier =
                        Modifier
                            .weight(1f, fill = false)
                            .then(if (onFeedClick != null) Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = onFeedClick) else Modifier),
                ) {
                    // A newsletter shows who sent it, with their website's icon.
                    val shown = LocalNewsletterSenders.current.shown(feed, article) ?: feed
                    FeedIcon(shown, FeedIconSize.Small, envelopeBadge = NewsletterAddresses.hasEnvelopeBadge(feed, shown))
                    Text(
                        text = shown.title,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        Text(
            text = time,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
        )
        // In Saved (Feeds): a tonal label, the same kind as Search's Feed / Saved one, with Saved's icon.
        if (savedWord != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier =
                    Modifier
                        .background(MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.shapes.small)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Icon(
                    painterResource(R.drawable.ic_list),
                    contentDescription = if (savedWord) null else stringResource(R.string.article_saved),
                    tint = MaterialTheme.colorScheme.onSecondaryContainer,
                    modifier = Modifier.size(if (savedWord) 12.dp else if (LocalDensity.current.fontScale < 1.5f) 14.dp else 20.dp),
                )
                if (savedWord) {
                    Text(
                        text = stringResource(R.string.article_saved),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSecondaryContainer,
                        maxLines = 1,
                    )
                }
            }
        }
        if (label != null) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                maxLines = 1,
                modifier =
                    Modifier
                        .background(MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.shapes.small)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
            )
        }
    }
}

@Composable
private fun ArticleTitle(
    article: Article,
    style: TextStyle,
    maxLines: Int,
) {
    InTextDirection(article.title) { place ->
        Text(
            text = article.title,
            style = style,
            fontWeight = if (article.read) FontWeight.Normal else FontWeight.SemiBold,
            color = if (article.read) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
            modifier = place,
        )
    }
}

@Composable
private fun Snippet(
    snippet: String,
    maxLines: Int,
) {
    if (snippet.isEmpty()) return
    InTextDirection(snippet) { place ->
        Text(
            text = snippet,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
            modifier = place,
        )
    }
}

/** The Large view's picture across the card. Disappears when it can't be loaded. */
@Composable
private fun LargePicture(url: String) {
    var failed by remember(url) { mutableStateOf(false) }
    if (failed) return
    AsyncImage(
        model = url,
        contentDescription = null,
        contentScale = ContentScale.Crop,
        onError = { failed = true },
        modifier =
            Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .background(MaterialTheme.colorScheme.surfaceContainerHighest),
    )
}

/** The article's picture, square, beside the text. Disappears when it can't be loaded. */
@Composable
private fun Thumbnail(
    url: String,
    modifier: Modifier = Modifier,
) {
    var failed by remember(url) { mutableStateOf(false) }
    if (failed) return
    AsyncImage(
        model = url,
        contentDescription = null,
        contentScale = ContentScale.Crop,
        onError = { failed = true },
        modifier =
            modifier
                .size(THUMBNAIL_SIZE)
                .clip(MaterialTheme.shapes.medium)
                .background(MaterialTheme.colorScheme.surfaceContainerHighest),
    )
}

private val THUMBNAIL_SIZE = 76.dp

@Composable
private fun ArticleSkeletons() {
    val loading = stringResource(R.string.loading)
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .padding(16.dp)
                .clearAndSetSemantics { contentDescription = loading },
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        repeat(SKELETON_ROWS) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surfaceContainerLow, AppShapes.Item)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                SkeletonLine(Modifier.fillMaxWidth(0.3f), height = 12.dp)
                SkeletonLine(Modifier.fillMaxWidth(0.9f), height = 18.dp)
                SkeletonLine(Modifier.fillMaxWidth(0.7f))
            }
        }
    }
}

@Composable
private fun NoFeeds(
    onAddFeed: () -> Unit,
    onImportOpml: () -> Unit,
) {
    EmptyState(
        painterResource(R.drawable.ic_rss_feed),
        stringResource(R.string.home_no_feeds_title),
        body = stringResource(R.string.home_no_feeds_body),
    ) {
        Button(onClick = onAddFeed, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) {
            Icon(painterResource(R.drawable.ic_add), contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
            Text(stringResource(R.string.feeds_add), modifier = Modifier.padding(start = 8.dp))
        }
        OutlinedButton(onClick = onImportOpml) { Text(stringResource(R.string.feeds_import)) }
    }
}

/**
 * The first screen, signed out and without feeds: the Content account first (an emailed link
 * signs in, or makes the account), as it keeps feeds and Saved on every device and in the web
 * app; starting on this phone only (Add feed, or importing from another reader) comes second.
 */
@Composable
private fun Welcome(
    onSendLink: (email: String, result: (LinkSent) -> Unit) -> Unit,
    onAddFeed: () -> Unit,
    onImportOpml: () -> Unit,
) {
    EmptyState(
        painterResource(R.drawable.ic_rss_feed),
        stringResource(R.string.welcome_title),
        // The address field stays above the keyboard.
        modifier = Modifier.imePadding(),
        body = stringResource(R.string.welcome_body),
    ) {
        EmailLinkFields(R.string.account_email_send, onSendLink, Modifier.widthIn(max = 400.dp), wideButton = true)
        Text(
            stringResource(R.string.welcome_without_account),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 16.dp),
        )
        OutlinedButton(onClick = onAddFeed, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) {
            Icon(painterResource(R.drawable.ic_add), contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
            Text(stringResource(R.string.feeds_add), modifier = Modifier.padding(start = 8.dp))
        }
        TextButton(onClick = onImportOpml) { Text(stringResource(R.string.welcome_import), textAlign = TextAlign.Center) }
    }
}

/**
 * Nothing to show: no articles (yet) ([unread] null, also All with nothing in it), or all caught up
 * in Unread. Refresh looks for new articles.
 */
@Composable
private fun NothingToShow(
    unread: Boolean?,
    refreshing: Boolean,
    onRefresh: () -> Unit,
) {
    EmptyState(
        painterResource(if (unread == true) R.drawable.ic_done_all else R.drawable.ic_article),
        stringResource(
            if (unread == true) R.string.home_caught_up_title else R.string.home_no_articles_title,
        ),
    ) {
        OutlinedButton(onClick = onRefresh, enabled = !refreshing) { Text(stringResource(R.string.action_refresh)) }
    }
}

/** A newsletter feed with nothing in it yet: what to do, and Show address for its tag. */
@Composable
private fun NoNewsletters(onShowAddress: () -> Unit) {
    EmptyState(
        painterResource(R.drawable.ic_mail),
        stringResource(R.string.newsletter_none_yet),
        body = stringResource(R.string.newsletter_empty_body),
    ) {
        OutlinedButton(onClick = onShowAddress) { Text(stringResource(R.string.newsletter_show_address)) }
    }
}

/** Saved's Newsletters chip, after Liked: the emails from Instapaper; with the setting on, a dot while one waits unread. */
@Composable
private fun NewslettersChip(
    reading: SavedHome,
    onChoose: (Boolean) -> Unit,
) {
    val on = reading.filter.newslettersOnly
    val waiting = stringResource(R.string.newsletters_unread)
    FilterChip(
        selected = on,
        onClick = { onChoose(!on) },
        label = { Text(stringResource(R.string.saved_chip_instapaper)) },
        leadingIcon = { Icon(painterResource(R.drawable.ic_mail), contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) },
        trailingIcon = if (reading.dot) ({ NewBadge(Modifier.semantics { contentDescription = waiting }) }) else null,
    )
}
