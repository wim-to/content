package to.wim.content.ui.settings

import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.InputChipDefaults
import androidx.compose.ui.text.input.ImeAction
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Surface
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import to.wim.content.ui.theme.ConnectedChoice
import to.wim.content.ui.MessageHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import to.wim.content.R
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.OutlinedButton
import to.wim.content.ui.feeds.ImportGuides
import to.wim.content.ui.home.rememberFolderIconPainter
import to.wim.content.data.Feed
import to.wim.content.data.FeedKind
import to.wim.content.data.FeedKinds
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import to.wim.content.data.Article
import to.wim.content.data.Folder
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Alignment
import to.wim.content.data.ArticleFilter
import to.wim.content.data.ListView
import to.wim.content.data.ReaderStyle
import to.wim.content.data.Settings
import to.wim.content.data.ThemeMode
import to.wim.content.sync.AccountState
import to.wim.content.sync.LinkSent
import to.wim.content.sync.SyncStatus
import to.wim.content.instapaper.InstapaperState
import to.wim.content.ui.reader.ReaderAutoDarkSetting
import to.wim.content.ui.reader.ReaderStyleChoices
import to.wim.content.ui.reader.ReaderTheme
import to.wim.content.ui.reader.labelRes
import to.wim.content.ui.reader.readerBodyStyle
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import to.wim.content.ui.theme.TileDefaults
import to.wim.content.ui.theme.TileItem
import to.wim.content.ui.theme.AppearanceSettings
import to.wim.content.ui.theme.SettingsBlock
import to.wim.content.ui.theme.SettingsSection
import to.wim.content.ui.theme.SettingItem
import to.wim.content.ui.theme.SettingsFooter
import to.wim.content.ui.theme.SettingsScaffold
import to.wim.content.ui.theme.SwitchSetting
import to.wim.content.ui.theme.rememberAppVersion

data class SettingsState(
    val settings: Settings,
    val syncStatus: SyncStatus = SyncStatus.Idle,
    val account: AccountState = AccountState.Loading,
    /** The name on the account address's Gravatar profile (#234), or null while unknown or without one. */
    val accountName: String? = null,
    /** Notifications when something is shared (#235): null when the build has none. */
    val notifyShared: Boolean? = null,
    /** Sites signed in to (#180). */
    val siteSignIns: List<String> = emptyList(),
    /** Whether there are feeds to export. */
    val hasFeeds: Boolean = false,
    /** Instapaper (#215): a connected service, next to the Content account. Null while unknown. */
    val instapaper: InstapaperSettingsState? = null,
    /** The feeds and topics, for how many the RSS feeds, Newsletter feeds and Manage tags buttons say. */
    val feeds: List<Feed> = emptyList(),
    val topics: List<Folder> = emptyList(),
    /** How many senders the newsletter feeds have. */
    val newsletters: Int = 0,
    /** The feed articles on the device: Hide articles with words previews what it would hide. */
    val articles: List<Article> = emptyList(),
)

/**
 * Settings' pages: the main page lists them, each opens its own (Settings › Account and so on). One
 * per part of the app (2026-11-11): Feed, Saved, the article, and how everything looks.
 */
enum class SettingsPage { Account, Feed, Saved, Reader, Appearance }

class SettingsActions(
    val onBack: () -> Unit,
    val onReaderStyleChange: (ReaderStyle) -> Unit,
    val onInstapaperSignIn: () -> Unit = {},
    val onInstapaperSync: () -> Unit = {},
    val onInstapaperSignOut: () -> Unit = {},
    val onInstapaperImport: (everything: Boolean) -> Unit = {},
    val onImportOpml: () -> Unit = {},
    val onExportOpml: () -> Unit = {},
    val onFullArticlesChange: (Boolean) -> Unit,
    val onAlwaysOpenWebsiteChange: (Boolean) -> Unit,
    val onNewsletterUnreadChange: (Boolean) -> Unit = {},
    val onShowImagesChange: (Boolean) -> Unit,
    val onMarkReadOnScrollChange: (Boolean) -> Unit,
    /** Hide articles with words (#277): the words as typed. */
    val onHiddenWordsChange: (opened: List<String>, edited: List<String>) -> Unit = { _, _ -> },
    val onListViewChange: (ListView) -> Unit,
    val onThemeModeChange: (ThemeMode) -> Unit,
    val onDynamicColorChange: (Boolean) -> Unit,
    val onSyncNow: () -> Unit,
    val onSignOut: () -> Unit,
    val onSignOutOthers: () -> Unit,
    val onDeleteAccountData: () -> Unit,
    /** Emails a sign-in link (or, signed in, one that adds the address); gives back whether it was sent (#166). */
    val onSendLink: (email: String, result: (LinkSent) -> Unit) -> Unit = { _, _ -> },
    /** Turns notifications on or off (#235); the result says whether that worked. */
    val onNotifyShared: (Boolean, (Boolean) -> Unit) -> Unit = { _, _ -> },
    /** Forgets a site's sign-in (#180). */
    val onRemoveSiteSignIn: (String) -> Unit = {},
    /** Opens one of Settings' pages. */
    val onOpenPage: (SettingsPage) -> Unit = {},
    /** The buttons at the top: Manage feeds for RSS feeds or newsletter feeds, and Manage tags. */
    val onManageFeeds: (FeedKind) -> Unit = {},
    val onManageTopics: () -> Unit = {},
)

/**
 * Settings (2026-11-11; grouped look 2026-12-04): what is managed most at the top, one group of
 * three tiles: side by side the two kinds of feed, RSS feeds and Newsletter feeds (Manage feeds with
 * that kind), and a wide one under them for Manage tags (sheets, so they open from other places
 * too); then one row per page, each with its icon, its state (only when it has one) and a chevron (Account in a group
 * of its own, then Feed, Saved, Article view, Appearance), then the app's version. Every page is a [SettingsPageScreen] with the same large top app bar.
 */
@Composable
fun SettingsScreen(
    state: SettingsState,
    snackbarHostState: SnackbarHostState,
    actions: SettingsActions,
) {
    SettingsScaffold(
        title = stringResource(R.string.menu_settings),
        backLabel = stringResource(R.string.action_back),
        onBack = actions.onBack,
        snackbarHost = { MessageHost(snackbarHostState) },
    ) {
        item(key = "manage") {
            val rss = remember(state.feeds) { FeedKinds.only(state.feeds, FeedKind.Rss).size }
            // One group of three tiles: the two kinds of feed side by side, the tags under them.
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(start = TileDefaults.Margin, end = TileDefaults.Margin, top = 12.dp)
                    .clip(TileDefaults.GroupShape),
                verticalArrangement = Arrangement.spacedBy(TileDefaults.Gap),
            ) {
                val feeds = @Composable { modifier: Modifier, wide: Boolean ->
                    ManageButton(R.string.settings_rss_feeds, pluralStringResource(R.plurals.feeds_count, rss, rss), "rss-feed", { actions.onManageFeeds(FeedKind.Rss) }, modifier, wide)
                    ManageButton(R.string.settings_newsletter_feeds, pluralStringResource(R.plurals.newsletter_count, state.newsletters, state.newsletters), "mail", { actions.onManageFeeds(FeedKind.Newsletter) }, modifier, wide)
                }
                // Large text breaks "Newsletters" in half a phone's width: then under each other, like the tags.
                if (LocalDensity.current.fontScale >= 1.3f) {
                    feeds(Modifier, true)
                } else {
                    // Both tiles as tall as the taller one, also when one count takes two lines.
                    Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(TileDefaults.Gap)) {
                        feeds(Modifier.weight(1f).fillMaxHeight(), false)
                    }
                }
                ManageButton(R.string.manage_title, pluralStringResource(R.plurals.topics_count, state.topics.size, state.topics.size), "label", actions.onManageTopics, wide = true)
            }
        }
        item(key = "account") {
            SettingsSection(title = null) {
                val email = (state.account as? AccountState.SignedIn)?.session?.email
                PageRow(SettingsPage.Account, email ?: stringResource(R.string.settings_account_signed_out), "account-circle", actions)
            }
        }
        item(key = "pages") {
            SettingsSection(title = null) {
                // A page's row shows its state, or nothing when the page has none (Feed, Article view).
                PageRow(SettingsPage.Feed, null, "rss-feed", actions)
                PageRow(SettingsPage.Saved, if (SettingsSummary.instapaperConnected(state.instapaper)) stringResource(R.string.settings_saved_connected) else null, "list", actions)
                PageRow(SettingsPage.Reader, null, "chrome-reader-mode", actions)
                PageRow(
                    SettingsPage.Appearance,
                    stringResource(R.string.settings_appearance_summary, stringResource(state.settings.appearance.themeMode.labelRes()), stringResource(state.settings.listView.labelRes())),
                    "palette",
                    actions,
                )
            }
        }
        item(key = "footer") {
            SettingsFooter("${stringResource(R.string.app_name)} ${rememberAppVersion()}")
        }
    }
}

/** A page's title, for its top app bar and its row on the main page. */
@StringRes
fun SettingsPage.titleRes(): Int =
    when (this) {
        SettingsPage.Account -> R.string.section_account
        SettingsPage.Feed -> R.string.home_tab_feed
        SettingsPage.Saved -> R.string.saved_title
        SettingsPage.Reader -> R.string.section_article_view
        SettingsPage.Appearance -> R.string.section_appearance
    }

/**
 * One of the large tiles at the top of Settings: its icon on a circle, its name and how many it
 * holds. The group around them rounds the outer corners. Side by side (RSS feeds, Newsletter
 * feeds) the title always takes two lines' room, so the two have the same height; [wide] (Manage
 * tags, the whole width under them) puts the icon before the text, as the Add sheet's choices.
 */
@Composable
private fun ManageButton(
    @StringRes title: Int,
    detail: String,
    icon: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    wide: Boolean = false,
) {
    Surface(onClick = onClick, shape = TileDefaults.TileShape, color = TileDefaults.color, modifier = if (wide) modifier.fillMaxWidth() else modifier) {
        val badge = @Composable {
            Box(Modifier.size(40.dp).background(MaterialTheme.colorScheme.secondaryContainer, CircleShape), contentAlignment = Alignment.Center) {
                Icon(rememberFolderIconPainter(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
            }
        }
        if (wide) {
            Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                badge()
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(stringResource(title), style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        } else {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                badge()
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    // Room for two lines of title in both, so the two buttons are always the same height,
                    // whatever the language.
                    Text(stringResource(title), style = MaterialTheme.typography.titleMedium, minLines = 2)
                    Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

/** One row of the main page: the page's icon (a Material Symbol), title, its state if it has one, and a chevron. */
@Composable
private fun PageRow(
    page: SettingsPage,
    summary: String?,
    icon: String,
    actions: SettingsActions,
) {
    SettingItem(
        title = stringResource(page.titleRes()),
        summary = summary,
        onClick = { actions.onOpenPage(page) },
        icon = rememberFolderIconPainter(icon),
        trailing = { Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null) },
    )
}

/** One of Settings' pages, with the same large top app bar and back button as Settings itself. */
@Composable
fun SettingsPageScreen(
    page: SettingsPage,
    state: SettingsState,
    snackbarHostState: SnackbarHostState,
    actions: SettingsActions,
) {
    SettingsScaffold(
        title = stringResource(page.titleRes()),
        backLabel = stringResource(R.string.action_back),
        onBack = actions.onBack,
        snackbarHost = { MessageHost(snackbarHostState) },
    ) {
        when (page) {
            SettingsPage.Account ->
                item(key = "account") {
                    AccountSection(
                        state = state.account,
                        name = state.accountName,
                        notifyShared = state.notifyShared,
                        onNotifyShared = actions.onNotifyShared,
                        status = state.syncStatus,
                        lastSyncedAt = state.settings.lastSyncedAt,
                        onSendLink = actions.onSendLink,
                        showImages = state.settings.showImages,
                        onSyncNow = actions.onSyncNow,
                        onSignOut = actions.onSignOut,
                        onSignOutOthers = actions.onSignOutOthers,
                        onDeleteData = actions.onDeleteAccountData,
                    )
                }
            SettingsPage.Feed -> {
                item(key = "list") { FeedRows(state, actions) }
                // Moving to or from another reader: the feeds in and out.
                item(key = "opml") {
                    SettingsSection(title = stringResource(R.string.feeds_opml_title)) {
                        SettingsBlock {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                // At a large text size, under each other instead of words cut in two.
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = actions.onImportOpml, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.feeds_import), textAlign = TextAlign.Center) }
                                    OutlinedButton(onClick = actions.onExportOpml, enabled = state.hasFeeds, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.feeds_export), textAlign = TextAlign.Center) }
                                }
                                Text(stringResource(R.string.feeds_opml_hint), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        ImportGuides()
                    }
                }
            }
            SettingsPage.Saved -> {
                // The service Saved is also kept in.
                state.instapaper?.let { instapaper ->
                    item(key = "instapaper") {
                        // Not connected, the first row already says "Instapaper".
                        val connected = instapaper.instapaper is InstapaperState.SignedIn
                        SettingsSection(title = if (connected) stringResource(R.string.section_instapaper) else null) {
                            InstapaperSettings(
                                instapaper,
                                actions.onInstapaperSignIn,
                                actions.onInstapaperSync,
                                actions.onInstapaperSignOut,
                                actions.onInstapaperImport,
                                newsletterUnread = state.settings.newsletterUnread,
                                onNewsletterUnreadChange = actions.onNewsletterUnreadChange,
                            )
                        }
                        // What connecting does or, connected, what signing out does (with an account, which the sign-in travels with), as footer text under the group.
                        when {
                            connected -> if (state.account is AccountState.SignedIn) SettingsExplanation(R.string.instapaper_sign_out_body)
                            instapaper.instapaper !is InstapaperState.Loading -> SettingsExplanation(R.string.services_reading_body)
                        }
                    }
                }
            }
            SettingsPage.Appearance -> item(key = "appearance") { AppearanceRows(state.settings, actions) }
            SettingsPage.Reader -> {
                item(key = "reader") { Column { ReaderRows(state.settings, actions) } }
                // Sites you pay for belong to reading: they decide which articles load in full (#180).
                item(key = "sites") { SiteSignInsSection(state.siteSignIns, actions) }
            }
        }
    }
}

/**
 * Footer text under a group: an explanation longer than a row's subtext. The info icon above it
 * marks it as a note, not a setting.
 */
@Composable
fun SettingsExplanation(
    @StringRes text: Int,
) {
    Column(
        modifier = Modifier.padding(start = 32.dp, end = 32.dp, top = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(painterResource(R.drawable.ic_info), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            stringResource(text),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The sites signed in to (#180), each with Remove. */
@Composable
private fun SiteSignInsSection(
    sites: List<String>,
    actions: SettingsActions,
) {
    var removing by rememberSaveable { mutableStateOf<String?>(null) }
    removing?.let { site ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text(stringResource(R.string.site_sign_in_remove_title, site)) },
            text = { Text(stringResource(R.string.site_sign_in_remove_confirm)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        removing = null
                        actions.onRemoveSiteSignIn(site)
                    },
                ) { Text(stringResource(R.string.site_sign_in_remove)) }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
    SettingsSection(title = stringResource(R.string.site_sign_ins_title)) {
        for (site in sites) {
            TileItem(
                title = site,
                trailing = { TextButton(onClick = { removing = site }) { Text(stringResource(R.string.site_sign_in_remove)) } },
            )
        }
        SettingsBlock {
            Text(
                stringResource(if (sites.isEmpty()) R.string.site_sign_ins_none else R.string.site_sign_ins_hint),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** Settings › Feed: what only Feed's articles do (the list view is Appearance's: every list has it). */
@Composable
private fun FeedRows(
    state: SettingsState,
    actions: SettingsActions,
) {
    val settings = state.settings
    SettingsSection(title = null) {
        SwitchSetting(
            title = stringResource(R.string.setting_mark_read_on_scroll_title),
            summary = null,
            checked = settings.markReadOnScroll,
            onCheckedChange = actions.onMarkReadOnScrollChange,
        )
        HiddenWordsSetting(settings.hiddenWords, state.articles, state.feeds, actions.onHiddenWordsChange)
    }
}

/**
 * Hide articles with words (#277): the words in the summary; a dialog to change them, each word or
 * group of words a chip with an X and a field to add one (2026-11-02), which shows how many recent
 * articles they would hide and the newest of them.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HiddenWordsSetting(
    text: String,
    articles: List<Article>,
    feeds: List<Feed>,
    onChange: (opened: List<String>, edited: List<String>) -> Unit,
) {
    var editing by rememberSaveable { mutableStateOf(false) }
    val words = remember(text) { ArticleFilter.words(text) }
    SettingItem(
        title = stringResource(R.string.setting_hidden_words_title),
        summary = if (words.isEmpty()) stringResource(R.string.setting_hidden_words_none) else words.joinToString(", "),
        onClick = { editing = true },
    )
    if (editing) {
        // Each word or group of words is a chip with an X (2026-11-02); the field adds one at a time.
        val opened by rememberSaveable { mutableStateOf(words) }
        var entries by rememberSaveable { mutableStateOf(opened) }
        var typed by rememberSaveable { mutableStateOf("") }
        // What Save stores: the chips, and what is still in the field.
        val draft = ArticleFilter.withEntry(entries, typed)

        fun add() {
            entries = ArticleFilter.withEntry(entries, typed)
            typed = ""
        }
        AlertDialog(
            onDismissRequest = { editing = false },
            title = { Text(stringResource(R.string.setting_hidden_words_title)) },
            text = {
                // The feed's name counts too ("WIRED coupon code").
                val preview =
                    remember(draft, articles, feeds) {
                        val names = feeds.associate { it.url to it.title }
                        ArticleFilter.parse(ArticleFilter.text(draft)).preview(articles) { names[it.feedUrl] }
                    }
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (entries.isNotEmpty()) {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            entries.forEach { entry ->
                                val remove = stringResource(R.string.setting_hidden_words_remove, entry)
                                InputChip(
                                    selected = false,
                                    onClick = { entries = ArticleFilter.withoutEntry(entries, entry) },
                                    label = { Text(entry, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 200.dp)) },
                                    trailingIcon = { Icon(painterResource(R.drawable.ic_close), contentDescription = remove, modifier = Modifier.size(InputChipDefaults.IconSize)) },
                                )
                            }
                        }
                    }
                    OutlinedTextField(
                        value = typed,
                        onValueChange = { typed = it },
                        label = { Text(stringResource(R.string.setting_hidden_words_label)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { add() }),
                        trailingIcon = {
                            IconButton(onClick = ::add, enabled = typed.isNotBlank()) {
                                Icon(painterResource(R.drawable.ic_add), contentDescription = stringResource(R.string.action_add))
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        stringResource(R.string.setting_hidden_words_hint),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (draft.isNotEmpty()) HiddenPreview(preview, feeds)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onChange(opened, draft)
                    editing = false
                }) { Text(stringResource(R.string.action_save)) }
            },
            dismissButton = { TextButton(onClick = { editing = false }) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

/** How many recent articles the words would hide, then the newest of them: title and feed. */
@Composable
private fun HiddenPreview(
    preview: ArticleFilter.Preview,
    feeds: List<Feed>,
) {
    Column(Modifier.padding(top = 8.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            if (preview.count == 0) {
                stringResource(R.string.setting_hidden_words_preview_none)
            } else {
                pluralStringResource(R.plurals.setting_hidden_words_preview, preview.count, preview.count)
            },
            style = MaterialTheme.typography.titleSmall,
        )
        preview.newest.forEach { article ->
            Column {
                Text(article.title, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                feeds.firstOrNull { it.url == article.feedUrl }?.let { feed ->
                    Text(feed.title, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@StringRes
private fun ListView.labelRes(): Int =
    when (this) {
        ListView.Small -> R.string.list_view_small
        ListView.Medium -> R.string.list_view_medium
        ListView.Large -> R.string.list_view_large
    }

@DrawableRes
private fun ListView.iconRes(): Int =
    when (this) {
        ListView.Small -> R.drawable.ic_view_small
        ListView.Medium -> R.drawable.ic_view_medium
        ListView.Large -> R.drawable.ic_view_large
    }

/** Settings › Article view: how articles open, then their text (the reader's Text sheet) with a preview. */
@Composable
private fun ReaderRows(
    settings: Settings,
    actions: SettingsActions,
) {
    val style = settings.reader
    SettingsSection(title = null) {
        SwitchSetting(
            title = stringResource(R.string.reader_always_website_title),
            summary = stringResource(R.string.reader_always_website_summary),
            checked = settings.alwaysOpenWebsite,
            onCheckedChange = actions.onAlwaysOpenWebsiteChange,
        )
        SwitchSetting(
            title = stringResource(R.string.reader_full_articles_title),
            summary = stringResource(R.string.reader_full_articles_summary),
            checked = settings.fullArticles,
            onCheckedChange = actions.onFullArticlesChange,
        )
        SwitchSetting(
            title = stringResource(R.string.reader_show_images_title),
            summary = stringResource(R.string.reader_show_images_summary),
            checked = settings.showImages,
            onCheckedChange = actions.onShowImagesChange,
        )
    }
    SettingsSection(title = stringResource(R.string.reader_text_settings)) {
        SettingsBlock { ReaderStyleChoices(style = style, onChange = actions.onReaderStyleChange) }
        ReaderAutoDarkSetting(style = style, onChange = actions.onReaderStyleChange)
        val appDark = settings.appearance.isDark(isSystemInDarkTheme())
        SettingsBlock {
            // The preview is a small piece of the reader page: same page colour (and Auto dark) as the
            // reader itself, with a thin outline so the default colour still stands out from its tile.
            val outline = MaterialTheme.colorScheme.outlineVariant
            ReaderTheme(style = style, appearance = settings.appearance, appDark = appDark) {
                Text(
                    text = stringResource(R.string.reader_preview),
                    style = readerBodyStyle(style),
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium)
                            .border(1.dp, outline, MaterialTheme.shapes.medium)
                            .padding(16.dp),
                )
            }
        }
    }
}

/**
 * Settings › Appearance: System, Light or Dark, and Dynamic color; then the articles' rows (Small,
 * Medium or Large), which Feed, Saved, the Inbox and Search all use.
 */
@Composable
private fun AppearanceRows(
    settings: Settings,
    actions: SettingsActions,
) {
    SettingsSection(title = null) {
        AppearanceSettings(
            themeLabel = stringResource(R.string.setting_theme_title),
            themeOptions = ThemeMode.entries.map { stringResource(it.labelRes()) },
            selectedTheme = settings.appearance.themeMode.ordinal,
            onThemeSelect = { actions.onThemeModeChange(ThemeMode.entries[it]) },
            dynamicColorTitle = stringResource(R.string.setting_dynamic_color_title),
            dynamicColorSummary = stringResource(R.string.setting_dynamic_color_summary),
            dynamicColor = settings.appearance.dynamicColor,
            onDynamicColorChange = actions.onDynamicColorChange,
            // minSdk 31: dynamic color is always available.
            dynamicColorSupported = true,
        )
        SettingsBlock {
            Text(stringResource(R.string.setting_list_view), style = MaterialTheme.typography.titleMedium)
            ConnectedChoice(
                options = ListView.entries,
                selected = settings.listView,
                onSelect = actions.onListViewChange,
                label = { stringResource(it.labelRes()) },
                icon = { painterResource(it.iconRes()) },
            )
        }
    }
}

@StringRes
private fun ThemeMode.labelRes(): Int =
    when (this) {
        ThemeMode.System -> R.string.theme_system
        ThemeMode.Light -> R.string.theme_light
        ThemeMode.Dark -> R.string.theme_dark
    }
