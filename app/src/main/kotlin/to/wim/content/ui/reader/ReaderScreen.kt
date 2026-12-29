package to.wim.content.ui.reader

import android.text.format.DateUtils
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.DisposableEffect
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import to.wim.content.data.InstapaperLinks
import to.wim.content.data.Item
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import to.wim.content.ui.MessageHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.produceState
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import to.wim.content.R
import to.wim.content.ui.ExternalApps
import to.wim.content.data.ArticleReport
import androidx.compose.ui.res.pluralStringResource
import java.util.UUID
import to.wim.content.data.Highlight
import to.wim.content.data.ArticleText
import to.wim.content.data.Anchors
import to.wim.content.data.Anchor
import to.wim.content.ui.theme.PageMenu
import to.wim.content.ui.theme.PageMenuItem
import to.wim.content.ui.theme.EmptyState
import to.wim.content.ui.theme.InTextDirection
import androidx.compose.foundation.layout.size
import androidx.compose.ui.text.style.TextOverflow
import to.wim.content.data.Place
import to.wim.content.data.Article
import to.wim.content.data.Feed
import to.wim.content.data.NewsletterAddresses
import to.wim.content.ui.home.LocalNewsletterSenders
import to.wim.content.data.FeedKind
import to.wim.content.data.FeedKinds
import to.wim.content.ui.home.FeedIcon
import to.wim.content.ui.home.FeedIconSize
import to.wim.content.data.ReaderStyle
import to.wim.content.feed.ArticleBlock
import to.wim.content.feed.ArticleBlocks
import to.wim.content.feed.EmailCleanup
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.launch
import androidx.compose.runtime.snapshots.Snapshot
import to.wim.content.data.ReadingPlace
import to.wim.content.data.ReadingPosition
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.first

/** Whether the reader shows the full article loaded from the website, and how far it got. */
sealed interface FullTextState {
    /** Showing the feed's text. */
    data object Off : FullTextState

    data object Loading : FullTextState

    data class Shown(val html: String) : FullTextState

    /** Loading failed; showing the feed's text. */
    data object Failed : FullTextState
}

/** What the reader's buttons do. Implemented by the navigation, which talks to other apps. */
class ReaderActions(
    val onBack: () -> Unit,
    val onStyleChange: (ReaderStyle) -> Unit,
    val onSave: () -> Unit,
    val onShare: () -> Unit,
    val onOpenInBrowser: () -> Unit,
    /** Null for what has no read state (an item that isn't a feed article). */
    val onMarkUnread: (() -> Unit)?,
    /** Switches between the full article and the feed's text. */
    val onToggleFullText: () -> Unit,
    /** Loads the full article again after it failed. */
    val onRetryFullText: () -> Unit = {},
    /** The feed sent more than a short intro. */
    val longText: Boolean = false,
    val onOpenLink: (String) -> Unit,
    /**
     * Signs in to the article's site (#180), so articles you pay for load in full; again when
     * [signedIn], as a site's sign-in can run out. Null without an https link.
     */
    val onSignIn: (() -> Unit)? = null,
    /** Signed in to the article's site: ⋮ offers Sign in again, as does a full article that didn't load. */
    val signedIn: Boolean = false,
    /** Reports a badly cleaned-up article (#181): a pre-filled GitHub issue in the browser. Null without a link. */
    val onReport: ((ArticleReport.Problem, String) -> Unit)? = null,
    /** A newsletter: its sender's page, opened by tapping the sender above the title. Null for other articles. */
    val onOpenSender: (() -> Unit)? = null,
    /** A newsletter feed's email: Unsubscribe from its sender, in ⋮ (NewsletterUnsubscribe). Null for other articles. */
    val onUnsubscribe: (() -> Unit)? = null,
)

/**
 * A saved item in the reader (#107, #119): its state and what its buttons do. Null for feed articles
 * not saved.
 */
class ReaderItem(
    val item: Item,
    /** Archive, or back to To read when archived; the reader stays open and a message says so. */
    val onArchive: () -> Unit = {},
    /** Opens the tag chips (the Tags sheet): the toolbar's Tags button. */
    val onTopics: () -> Unit = {},
    /** Opens the note (the Note sheet). */
    val onNote: () -> Unit = {},
    /** Like, or Unlike when liked. */
    val onLike: () -> Unit = {},
    /** Remove from Saved, in ⋮ (it asks first). */
    val onRemove: () -> Unit = {},
    /** How far it was read, 0 to 1, as the reader scrolls. */
    val onProgress: (Float) -> Unit,
)

/**
 * One article, in the reader's font, size, spacing and page colour (#139). The top bar is for this
 * reading (Back, Aa, ⋮); the floating toolbar below is for this article in your library: one Save
 * before it is saved, then Archive, Like and Tags ([SavedBar]); its highlights, and Share. Remove
 * from Saved is in ⋮ ([ReaderMenu]), as is Open in browser.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReaderScreen(
    article: Article?,
    feed: Feed?,
    style: ReaderStyle,
    fullText: FullTextState,
    showImages: Boolean,
    snackbarHostState: SnackbarHostState,
    actions: ReaderActions,
    /** In Saved: the bar below shows Archive and Organise instead of Save. */
    item: ReaderItem? = null,
    /** Highlights (#102); null where the article can't be highlighted (no link). */
    highlights: ReaderHighlights? = null,
    /** The library isn't read yet, so whether the article is still there isn't known. */
    loading: Boolean = false,
) {
    var highlightsOpen by rememberSaveable { mutableStateOf(false) }
    var showStyleSheet by rememberSaveable { mutableStateOf(false) }
    var reportOpen by rememberSaveable { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    val scrollBehavior = TopAppBarDefaults.enterAlwaysScrollBehavior()
    val hasLink = article?.link != null
    val onList = item?.item?.readingList != null
    val scrollState = rememberScrollState()
    // The library actions float over the article (#139, #156, #305), stepping aside while you read down.
    val hasToolbar = article != null && (hasLink || onList)
    val touchExploration = rememberTouchExploration()
    val toolbarShown by remember(touchExploration) {
        derivedStateOf { ReaderToolbarVisibility.shown(scrollBehavior.state.collapsedFraction, atEnd = !scrollState.canScrollForward, touchExploration) }
    }
    // Whether the text on screen is the one to show: a long one is made ready in the background first.
    var textShown by remember(article?.key) { mutableStateOf(false) }
    // The position is worked out on the text that stays: not while the full text is still loading (#270).
    // One that isn't saved keeps its place too when the phone turns; only a saved one's is stored.
    val stored = item?.takeIf { onList }
    // Not before the library is read: whether it is saved, and its place, isn't known yet.
    if (!loading) ReadingProgress(scrollState, stored?.item?.progress ?: 0f, ready = textShown && fullText !is FullTextState.Loading, stored?.onProgress)

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        // Messages (Archived, with Undo) appear above the floating toolbar while it shows.
        snackbarHost = {
            MessageHost(snackbarHostState, Modifier.padding(bottom = if (hasToolbar && toolbarShown) ReaderToolbarHeight + ReaderToolbarMargin else 0.dp))
        },
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = {
                    IconButton(onClick = actions.onBack) {
                        Icon(painterResource(R.drawable.ic_arrow_back), contentDescription = stringResource(R.string.action_back))
                    }
                },
                actions = {
                    IconButton(onClick = { showStyleSheet = true }) {
                        Icon(painterResource(R.drawable.ic_text_format), contentDescription = stringResource(R.string.reader_text_settings))
                    }
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(painterResource(R.drawable.ic_more_vert), contentDescription = stringResource(R.string.action_more))
                    }
                    // What it offers follows ReaderMenu: a saved article's menu as soon as it is saved.
                    val entries =
                        ReaderMenu.entries(
                            feedArticle = actions.onMarkUnread != null,
                            saved = item != null && onList,
                            hasLink = hasLink,
                            longText = actions.longText,
                            canSignIn = actions.onSignIn != null,
                            canReport = actions.onReport != null,
                            signedIn = actions.signedIn,
                            newsletter = feed?.let { FeedKinds.of(it) } == FeedKind.Newsletter || NewsletterAddresses.isNewsletterEmail(article?.link),
                            canUnsubscribe = actions.onUnsubscribe != null,
                            private = InstapaperLinks.bookmarkId(article?.link) != null,
                        )
                    PageMenu(
                        menuOpen,
                        onClose = { menuOpen = false },
                        entries.map { entry ->
                            val (label, icon) =
                                when (entry) {
                                    ReaderMenu.Entry.MarkUnread -> R.string.action_mark_unread to R.drawable.ic_mark_unread
                                    ReaderMenu.Entry.ToggleText -> {
                                        val showingFull = fullText is FullTextState.Shown || fullText is FullTextState.Loading
                                        (if (showingFull) R.string.reader_show_feed_text else R.string.reader_show_full) to R.drawable.ic_article
                                    }
                                    ReaderMenu.Entry.OpenInBrowser -> R.string.action_open_in_browser to R.drawable.ic_open_in_new
                                    ReaderMenu.Entry.OriginalEmail -> R.string.action_show_original_email to R.drawable.ic_open_in_new
                                    ReaderMenu.Entry.Unsubscribe -> R.string.newsletter_unsubscribe to R.drawable.ic_unsubscribe
                                    ReaderMenu.Entry.SignIn -> R.string.site_sign_in_menu to R.drawable.ic_login
                                    ReaderMenu.Entry.SignInAgain -> R.string.site_sign_in_again_menu to R.drawable.ic_login
                                    ReaderMenu.Entry.Report -> R.string.report_menu to R.drawable.ic_flag
                                    ReaderMenu.Entry.Remove -> R.string.saved_remove to R.drawable.ic_delete
                                }
                            PageMenuItem(stringResource(label), icon) {
                                when (entry) {
                                    ReaderMenu.Entry.MarkUnread -> actions.onMarkUnread?.invoke()
                                    ReaderMenu.Entry.ToggleText -> actions.onToggleFullText()
                                    ReaderMenu.Entry.OpenInBrowser, ReaderMenu.Entry.OriginalEmail -> actions.onOpenInBrowser()
                                    ReaderMenu.Entry.Unsubscribe -> actions.onUnsubscribe?.invoke()
                                    ReaderMenu.Entry.SignIn, ReaderMenu.Entry.SignInAgain -> actions.onSignIn?.invoke()
                                    ReaderMenu.Entry.Report -> reportOpen = true
                                    ReaderMenu.Entry.Remove -> item?.onRemove?.invoke()
                                }
                            }
                        },
                    )
                },
                scrollBehavior = scrollBehavior,
                colors =
                    TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.surface,
                        scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                    ),
            )
        },
        containerColor = MaterialTheme.colorScheme.surface,
    ) { innerPadding ->
        if (article == null && loading) {
            // Opened before the library was read (a notification, the app started again): it comes in a moment.
            Box(Modifier.fillMaxSize())
        } else if (article == null) {
            // Like every empty screen: the shared empty state, with a way back.
            EmptyState(
                painterResource(R.drawable.ic_article),
                stringResource(R.string.reader_article_gone),
                modifier = Modifier.padding(innerPadding),
            ) {
                FilledTonalButton(onClick = actions.onBack) { Text(stringResource(R.string.action_back)) }
            }
        } else {
            Box(Modifier.fillMaxSize()) {
            ArticleBody(
                showImages = showImages,
                article = article,
                fullText = fullText,
                feed = feed,
                style = style,
                onOpenLink = actions.onOpenLink,
                onOpenInBrowser = actions.onOpenInBrowser,
                onSignInAgain = actions.onSignIn?.takeIf { actions.signedIn },
                onRetryFullText = actions.onRetryFullText,
                onOpenSender = actions.onOpenSender,
                scrollState = scrollState,
                onTextShown = { textShown = it },
                highlights = highlights,
                highlightsOpen = highlightsOpen,
                onHighlightsOpenChange = { highlightsOpen = it },
                // Room under the text, so its end can scroll clear of the toolbar.
                bottomSpace = if (hasToolbar) ReaderToolbarHeight + ReaderToolbarMargin else 0.dp,
                item = item,
                newsletter = feed?.let { FeedKinds.of(it) } == FeedKind.Newsletter || NewsletterAddresses.isNewsletterEmail(article.link),
                modifier = Modifier.padding(innerPadding),
            )
            if (hasToolbar) {
                // Save, or once saved Archive (or To read), Like and Tags; the highlights' count of
                // one not saved. No fills: the words of Save or Archive stand out.
                // Share apart, a FAB beside the pill like + in the lists (2026-11-07).
                val shareLabel = stringResource(R.string.action_share)
                ReaderToolbar(
                    visible = toolbarShown,
                    separate =
                        if (hasLink) {
                            {
                                Tipped(shareLabel) {
                                    FloatingActionButton(onClick = actions.onShare, elevation = FloatingActionButtonDefaults.elevation(ReaderToolbarElevation, ReaderToolbarElevation, ReaderToolbarElevation)) {
                                        Icon(painterResource(R.drawable.ic_share), contentDescription = shareLabel)
                                    }
                                }
                            }
                        } else {
                            null
                        },
                    modifier =
                        Modifier
                            .align(Alignment.BottomCenter)
                            .padding(innerPadding)
                            .padding(start = 16.dp, end = 16.dp, bottom = ReaderToolbarMargin),
                ) {
                    if (item != null && onList) {
                        SavedBar(item)
                    } else {
                        TextButton(onClick = actions.onSave, colors = toolbarTextButtonColors()) {
                            Icon(painterResource(R.drawable.ic_reading_list), contentDescription = null)
                            Text(
                                stringResource(R.string.action_save),
                                modifier = Modifier.padding(start = 8.dp),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    // A saved article shows its highlights under the title (SavedHeader); here only for one not saved.
                    val count = if (item != null && onList) 0 else highlights?.highlights?.size ?: 0
                    if (count > 0) {
                        val label = pluralStringResource(R.plurals.highlights_count, count, count)
                        TextButton(onClick = { highlightsOpen = true }, colors = toolbarTextButtonColors(), modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = label }) {
                            Icon(painterResource(R.drawable.ic_quote), contentDescription = null)
                            Text(count.toString(), modifier = Modifier.padding(start = 8.dp))
                        }
                    }
                }
            }
            }
        }
    }

    // Any article can be reported, saved or not (it only showed for saved ones before #251).
    if (reportOpen) {
        actions.onReport?.let { report ->
            ReportSheet(
                onSend = { problem, comment ->
                    reportOpen = false
                    report(problem, comment)
                },
                onDismiss = { reportOpen = false },
            )
        }
    }

    if (showStyleSheet) {
        ModalBottomSheet(
            onDismissRequest = { showStyleSheet = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
        ) {
            // Turned sideways the sheet is higher than the phone.
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    text = stringResource(R.string.reader_text_settings),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.padding(horizontal = 24.dp).semantics { heading() },
                )
                ReaderStyleControls(
                    style = style,
                    onChange = actions.onStyleChange,
                    modifier =
                        Modifier
                            .padding(vertical = 8.dp)
                            .navigationBarsPadding(),
                    horizontalPadding = 24.dp,
                )
            }
        }
    }
}

@Composable
private fun ArticleBody(
    article: Article,
    fullText: FullTextState,
    feed: Feed?,
    style: ReaderStyle,
    showImages: Boolean,
    onOpenLink: (String) -> Unit,
    onOpenInBrowser: () -> Unit,
    /** Signed in to the site: a full article that didn't load offers to sign in again (its sign-in may have run out). */
    onSignInAgain: (() -> Unit)?,
    onRetryFullText: () -> Unit,
    scrollState: ScrollState,
    onTextShown: (Boolean) -> Unit,
    /** A newsletter: tapping its sender opens the sender's page. */
    onOpenSender: (() -> Unit)? = null,
    highlights: ReaderHighlights?,
    highlightsOpen: Boolean,
    onHighlightsOpenChange: (Boolean) -> Unit,
    bottomSpace: Dp = 0.dp,
    /** A saved article: its tags, note and highlights under the title ([SavedHeader]). */
    item: ReaderItem? = null,
    /** An article of a newsletter feed: the email's own chrome (View in browser, preheader) is left out. */
    newsletter: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val linkColor = MaterialTheme.colorScheme.primary
    val openLink by rememberUpdatedState(onOpenLink)
    val html = (fullText as? FullTextState.Shown)?.html ?: article.html
    val baseUrl = article.link ?: article.feedUrl
    val hero = article.imageUrl?.takeIf { showImages }
    // Nothing until it is ready: the place in the article would be lost in a shorter page.
    val source = ArticleSource(html, baseUrl, hero, showImages, newsletter)
    val prepared = preparedArticle(article.key, source)
    SideEffect { onTextShown(prepared?.source == source) }
    if (prepared == null) return
    val blocks = prepared.blocks
    val links = TextLinkStyles(SpanStyle(color = linkColor, textDecoration = TextDecoration.Underline))
    val bodyStyle = readerBodyStyle(style)
    val articleText = prepared.text
    val placed = remember(articleText, highlights?.highlights) { highlights?.let { articleText.place(it.highlights) } }
    var openHighlight by rememberSaveable(article.key) { mutableStateOf<String?>(null) }
    // A new highlight waiting for its note (Note in the selection menu).
    // Kept when the phone is turned: a note may be half written.
    var draft by rememberSaveable(article.key, stateSaver = DraftSaver) { mutableStateOf<Highlight?>(null) }
    val highlighting =
        if (highlights != null && placed != null) {
            Highlighting(
                marks = placed.marks,
                onCreate = { index, selected, withNote ->
                    articleText.locate(index, selected.text, selected.from)?.let { range ->
                        val made = Anchors.create(articleText.text, range.first, range.last + 1, UUID.randomUUID().toString(), System.currentTimeMillis())
                        if (withNote) draft = made else highlights.onAdd(made)
                    }
                },
                onOpen = { openHighlight = it },
            )
        } else {
            null
        }
    var nextParagraph = 0

    fun paragraph(count: Int = 1): Paragraph? {
        val first = nextParagraph
        nextParagraph += count
        return highlighting?.let { Paragraph(first, it) }
    }
    val context = LocalContext.current
    val date =
        article.publishedAt?.let {
            DateUtils.formatDateTime(context, it, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_YEAR or DateUtils.FORMAT_SHOW_TIME)
        }
    // A newsletter's sender is already shown above the title, in the feed's place.
    val meta = listOfNotNull(article.author.takeIf { LocalNewsletterSenders.current.shown(feed, article) == null }, date).joinToString(" · ")

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .verticalScroll(scrollState),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier =
                Modifier
                    .widthIn(max = 680.dp)
                    .fillMaxWidth()
                    .padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 32.dp + bottomSpace),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            prepared?.hero?.let { HeroImage(it) }
            if (feed != null) {
                // A newsletter shows who sent it, with their website's icon.
                val shown = LocalNewsletterSenders.current.shown(feed, article) ?: feed
                val senderLabel = stringResource(R.string.newsletter_sender_about, shown.title)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier =
                        if (onOpenSender != null && shown !== feed) {
                            Modifier.heightIn(min = 48.dp).clickable(onClickLabel = senderLabel, role = Role.Button, onClick = onOpenSender)
                        } else {
                            Modifier
                        },
                ) {
                    FeedIcon(shown, FeedIconSize.Medium, envelopeBadge = NewsletterAddresses.hasEnvelopeBadge(feed, shown))
                    Text(shown.title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                }
            }
            // Tapping the title opens the article on its website, like ⋮ › Open in browser.
            val openLabel = stringResource(R.string.action_open_in_browser)
            InTextDirection(article.title) { place ->
                Text(
                    text = article.title,
                    style =
                        MaterialTheme.typography.headlineSmall.copy(
                            fontFamily = style.font.fontFamily(),
                            fontWeight = FontWeight.Bold,
                        ),
                    modifier =
                        place
                            .semantics { heading() }
                            .then(
                                if (article.link != null) {
                                    Modifier
                                        .clip(MaterialTheme.shapes.small)
                                        .clickable(onClickLabel = openLabel, role = Role.Button, onClick = onOpenInBrowser)
                                } else {
                                    Modifier
                                },
                            ),
                )
            }
            if (meta.isNotEmpty()) {
                Text(meta, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (item != null && item.item.readingList != null) {
                SavedHeader(item, highlights?.highlights?.size ?: 0) { onHighlightsOpenChange(true) }
            }
            when (fullText) {
                FullTextState.Loading -> {
                    val loading = stringResource(R.string.reader_loading_full)
                    LinearProgressIndicator(
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .semantics { contentDescription = loading },
                    )
                }

                FullTextState.Failed -> {
                    Text(
                        text = stringResource(if (onSignInAgain != null) R.string.reader_full_failed_signed_in else R.string.reader_full_failed),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                    if (onSignInAgain != null) {
                        OutlinedButton(onClick = onSignInAgain, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) {
                            Icon(painterResource(R.drawable.ic_login), contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                            Text(stringResource(R.string.site_sign_in_again), modifier = Modifier.padding(start = 8.dp))
                        }
                    } else {
                        OutlinedButton(onClick = onRetryFullText) { Text(stringResource(R.string.retry)) }
                    }
                }

                else -> Unit
            }
            // Off the main thread: Android looks at every app for them.
            val textApps by produceState(emptyList<ExternalApps.TextApp>(), context) { value = withContext(Dispatchers.IO) { ExternalApps.processTextApps(context) } }
            CompositionLocalProvider(LocalTextApps provides textApps) {
                for (block in blocks) {
                    when (block) {
                        is ArticleBlock.Text -> {
                            val place = paragraph()
                            InTextDirection(block.html) { TextBlock(block.html, bodyStyle, links, it, place) { link -> openLink(link) } }
                        }
                        is ArticleBlock.Heading -> {
                            val place = paragraph()
                            InTextDirection(block.html) { HeadingBlock(block, bodyStyle, links, place, it) { link -> openLink(link) } }
                        }
                        is ArticleBlock.Quote -> {
                            val place = paragraph(block.paragraphs.size)
                            InTextDirection(block.paragraphs.first()) { QuoteBlock(block, bodyStyle, links, place) { link -> openLink(link) } }
                        }
                        is ArticleBlock.Code -> CodeBlock(block, bodyStyle, paragraph())
                        is ArticleBlock.ListBlock -> {
                            val place = paragraph(block.items.size)
                            InTextDirection(block.items.first().html) { ListBlockView(block, bodyStyle, links, place) { link -> openLink(link) } }
                        }
                        is ArticleBlock.Image -> InlineImage(block.url, block.caption, block.alt, if (block.caption == null) null else paragraph())
                        is ArticleBlock.Embed -> EmbedBlock(block, showThumbnail = showImages, onOpen = openLink)
                    }
                }
            }
        }
    }
    if (highlights != null) {
        HighlightDialogs(
            highlights = highlights,
            anchors = placed?.anchors.orEmpty(),
            openId = openHighlight,
            onOpenIdChange = { openHighlight = it },
            draft = draft,
            onDraftChange = { draft = it },
            listOpen = highlightsOpen,
            onListOpenChange = onHighlightsOpenChange,
        )
    }
}

private val DraftSaver =
    listSaver<Highlight?, Any>(
        // Not a quote so long that the state the system keeps would be too large.
        save = { if (it == null || it.quote.length + it.note.length > 100_000) emptyList() else listOf(it.id, it.quote, it.prefix, it.suffix, it.occurrence, it.note, it.createdAt) },
        restore = { v ->
            if (v.isEmpty()) null else Highlight(v[0] as String, v[1] as String, v[2] as String, v[3] as String, v[4] as Int, v[5] as String, v[6] as Long)
        },
    )

/** What an article's page is made from. */
private data class ArticleSource(
    val html: String,
    val baseUrl: String,
    val hero: String?,
    val showImages: Boolean,
    val newsletter: Boolean,
)

/** An article ready to show. */
private class PreparedArticle(
    val source: ArticleSource,
) {
    val blocks: List<ArticleBlock> =
        ArticleBlocks
            .split(if (source.newsletter) EmailCleanup.clean(source.html) else source.html, source.baseUrl)
            // Without pictures, keep only text and embeds.
            .filterNot { it is ArticleBlock.Image && !source.showImages }

    /** The picture above the title: not when the text shows it itself, with its caption and where it belongs. */
    val hero: String? = source.hero?.takeIf { hero -> blocks.none { ArticleBlocks.isSameImage((it as? ArticleBlock.Image)?.url ?: (it as? ArticleBlock.Embed)?.thumbnailUrl, hero) } }

    /** The text's paragraphs, in order, as one text that highlights are anchored in (#102). */
    val text =
        ArticleText(
            blocks
                .flatMap { b ->
                    when (b) {
                        is ArticleBlock.Text -> listOf(paragraphText(b.html))
                        is ArticleBlock.Heading -> listOf(paragraphText(b.html))
                        is ArticleBlock.Quote -> b.paragraphs.map(::paragraphText)
                        is ArticleBlock.ListBlock -> b.items.map { paragraphText(it.html) }
                        is ArticleBlock.Code -> listOf(b.text)
                        is ArticleBlock.Image -> listOfNotNull(b.caption)
                        is ArticleBlock.Embed -> emptyList()
                    }
                },
        )
}

/**
 * [source] ready to show. A usual article at once, so it opens without an empty moment; a long one in the
 * background (null until then), so it can't hold up the app. After a change (the full article came) the
 * one before stays until the new one is ready.
 */
@Composable
private fun preparedArticle(
    articleKey: String,
    source: ArticleSource,
): PreparedArticle? {
    var ready by remember(articleKey) { mutableStateOf(if (source.html.length <= PREPARED_AT_ONCE) PreparedArticle(source) else null) }
    LaunchedEffect(articleKey, source) {
        if (ready?.source != source) ready = withContext(Dispatchers.Default) { PreparedArticle(source) }
    }
    return ready
}

/** Up to this many characters of HTML an article is made ready at once. */
private const val PREPARED_AT_ONCE = 50_000

/** The highlight sheets of the reader: one highlight, a new one's note, and the list. */
@Composable
private fun HighlightDialogs(
    highlights: ReaderHighlights,
    anchors: Map<String, Anchor>,
    openId: String?,
    onOpenIdChange: (String?) -> Unit,
    draft: Highlight?,
    onDraftChange: (Highlight?) -> Unit,
    listOpen: Boolean,
    onListOpenChange: (Boolean) -> Unit,
) {
    val open = openId?.let { id -> highlights.highlights.firstOrNull { it.id == id } }
    val openSheet: @Composable () -> Unit = {
        if (open != null) {
            HighlightSheet(
                highlight = open,
                anchor = anchors[open.id],
                onSave = { note, before -> if (note.trim() != before) highlights.onNote(open.id, note) },
                onRemove = { highlights.onRemove(open.id) },
                onDismiss = { onOpenIdChange(null) },
            )
        }
    }
    // Tapped in the text: its own sheet. From the list: a page of the list's sheet (below).
    if (!listOpen) openSheet()
    if (draft != null) {
        HighlightSheet(
            highlight = draft,
            anchor = null,
            onSave = { note, _ -> highlights.onAdd(draft.copy(note = note.trim())) },
            onRemove = null,
            onDismiss = { onDraftChange(null) },
        )
    }
    if (listOpen) {
        HighlightsSheet(
            highlights = highlights.highlights,
            anchors = anchors,
            notCopied = highlights.notCopied,
            // The highlight opens as a page of the list (back arrow to it), not a second sheet.
            onOpen = { onOpenIdChange(it) },
            onDismiss = {
                onOpenIdChange(null)
                onListOpenChange(false)
            },
            page = openSheet,
        )
    }
}

/**
 * Keeps an item's reading progress: scrolls back to where it was left when it opens, and reports
 * the position (0 to 1) when the article is left or the app goes to the background, so reading
 * doesn't send a change at every pause. Scrolling back waits until the text is [ready] and the
 * page's height has settled (#270); until then nothing is reported, so the stored progress stays.
 */
@OptIn(FlowPreview::class)
@Composable
private fun ReadingProgress(
    scrollState: ScrollState,
    start: Float,
    ready: Boolean,
    /** Null: nothing is stored. */
    onProgress: ((Float) -> Unit)?,
) {
    val report by rememberUpdatedState(onProgress)
    // Not kept when Android closes the screen and brings it back: the page is then short again until its
    // text has loaded, and leaving it before the position is found would store the top as the progress.
    val place = remember { ReadingPlace(start, cameBack = scrollState.value > 0) }
    fun position(): Float? = place.progress(scrollState.value, scrollState.maxValue)

    fun store() {
        val save = report ?: return
        place.toStore(scrollState.value, scrollState.maxValue)?.let(save)
    }
    // Rotated or folded: the same text has another height, so the place is found again from the part read.
    // Noted while composing, when the scroll position still belongs to the page as it was.
    val width = LocalConfiguration.current.screenWidthDp
    val shown = remember { arrayOf(width to ready) }
    if (shown[0] != width to ready) {
        Snapshot.withoutReadObservation { position() }
        place.pageChanges(byResize = width != shown[0].first)
        shown[0] = width to ready
    }
    LaunchedEffect(ready, width) {
        if (!ready) return@LaunchedEffect
        // Scrolled by hand meanwhile: that is where the reader is.
        var byHand = false
        val watch = launch { byHand = snapshotFlow { scrollState.isScrollInProgress }.first { it } }
        val max = snapshotFlow { scrollState.maxValue }.debounce(ReadingPosition.SETTLE_MS).first { it in 1 until Int.MAX_VALUE }
        watch.cancel()
        if (!byHand) place.scrollTo(max)?.let { scrollState.scrollTo(it) }
        place.found(ReadingPosition.of(scrollState.value, scrollState.maxValue), byHand)
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { store() }
    DisposableEffect(Unit) { onDispose { store() } }
}
