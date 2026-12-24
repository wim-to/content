package to.wim.content.ui.home

import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventTimeoutCancellationException
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.SubcomposeAsyncImage
import to.wim.content.ui.theme.ConnectedChoice
import to.wim.content.R
import to.wim.content.data.Feed
import to.wim.content.data.NewsletterAddresses
import to.wim.content.sync.Gravatar

/**
 * The title bar as a large search bar (#189): the magnifier, "Search articles" (which opens Search),
 * then + (Subscribe to feed or Save article, the same in Feeds, Saved and the Inbox; back in the bar
 * since 2026-11-07, owner's choice, so Mark all as read can be the FAB), and at the end Settings: the account's picture when it has one (Gravatar, with Show images on), else a cogwheel. There is no ☰ menu:
 * every place is a chip or in the navigation bar.
 */
@Composable
fun HomeSearchBar(
    onSearch: () -> Unit,
    onAdd: () -> Unit,
    onSettings: () -> Unit,
    /** The Content account's address, for its picture; null when signed out. */
    accountEmail: String? = null,
    showImages: Boolean = true,
) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp)
                .heightIn(min = 56.dp)
                .clip(CircleShape)
                .clickable(role = Role.Button, onClick = onSearch),
    ) {
        Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painterResource(R.drawable.ic_search),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 12.dp),
            )
            Text(
                stringResource(R.string.search_hint),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(horizontal = 4.dp),
            )
            IconButton(onClick = onAdd) {
                Icon(painterResource(R.drawable.ic_add), contentDescription = stringResource(R.string.add_title))
            }
            IconButton(onClick = onSettings) {
                val cog: @Composable () -> Unit = {
                    // The photo's place would stretch it.
                    Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                        Icon(painterResource(R.drawable.ic_settings), contentDescription = stringResource(R.string.menu_settings), modifier = Modifier.size(24.dp))
                    }
                }
                if (accountEmail != null && showImages) {
                    SubcomposeAsyncImage(
                        model = Gravatar.url(accountEmail, 96),
                        contentDescription = stringResource(R.string.menu_settings),
                        loading = { cog() },
                        error = { cog() },
                        modifier = Modifier.size(32.dp).clip(CircleShape),
                    )
                } else {
                    cog()
                }
            }
        }
    }
}

/**
 * Which view of the place: Unread / All in Feeds, To read / All in Saved. A connected button group, like
 * To read / Archive in the save sheet: the same articles narrowed, not separate pages, so no tabs and
 * no swiping sideways between them.
 */
@Composable
fun ViewSwitch(
    labels: List<String>,
    /** How many are in the first view (Unread, To read): its badge. */
    count: Int,
    selected: Int,
    onSelect: (Int) -> Unit,
) {
    ConnectedChoice(
        options = labels.indices.toList(),
        selected = selected,
        onSelect = onSelect,
        label = { labels[it] },
        badge = { if (it == 0) TabCount.badge(count) else null },
        modifier =
            Modifier
                .padding(horizontal = 16.dp)
                // No room under it: the chips' own touch area keeps them apart (#338: a tighter header).
                .padding(top = 4.dp),
    )
}

/**
 * A chip row: the groups as chips, one at a time (topics and feeds without one in Feeds, Liked and
 * topics in Saved, topics in Search): tapping the chosen one again lets go, so there is no X to
 * clear it (#307). Search puts its kind chips first ([state]), with a divider after them. Nothing
 * at all to show: no row.
 */
@Composable
fun TagChips(
    tags: List<String>,
    selected: String?,
    onSelect: (String?) -> Unit,
    /** Chips before the groups, set apart by a divider (Search's Feeds and Saved). */
    state: (@Composable () -> Unit)? = null,
    /** Saved's Liked chip (#206), the first group. */
    liked: (@Composable () -> Unit)? = null,
    /** Feeds' feeds after the topics and a divider (FeedChips): those without a topic, or the chosen topic's. */
    loose: (@Composable () -> Unit)? = null,
    /** A topic's icon by its name (#314: the same chips in Feeds and Saved); null: no icon. */
    iconOf: (String) -> String? = { null },
    /** Room above the row: none right under the view switch, whose touch area already makes the gap. */
    top: Dp = 8.dp,
    /** The topics with the unread dot (Feeds' All view: something unread in them). */
    dotted: (String) -> Boolean = { false },
) {
    if (state == null && tags.isEmpty() && liked == null && loose == null) return
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(start = 16.dp, end = 16.dp, top = top, bottom = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (state != null) {
            state()
            if (tags.isNotEmpty() || liked != null) VerticalDivider(Modifier.height(24.dp))
        }
        liked?.invoke()
        tags.forEach { tag ->
            val on = selected != null && tag.equals(selected, ignoreCase = true)
            // No check mark: it would widen the chip and push the others along. The fill shows it.
            FilterChip(
                selected = on,
                onClick = { onSelect(if (on) null else tag) },
                label = { Text(tag) },
                trailingIcon = if (dotted(tag)) ({ UnreadChipDot() }) else null,
                leadingIcon =
                    iconOf(tag)?.let { icon ->
                        { Icon(rememberFolderIconPainter(icon), contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
                    },
            )
        }
        if (loose != null) {
            if (tags.isNotEmpty() || liked != null) VerticalDivider(Modifier.height(24.dp))
            loose()
        }
    }
}

/** A feed as a chip, with its icon: one without a topic, or one of the chosen topic's feeds. */
@Composable
fun FeedChip(
    feed: Feed,
    chosen: Boolean,
    /** The unread dot (Feeds' All view: something unread in it, FeedChips.showsUnreadDot). */
    dot: Boolean = false,
    /** A newsletter sender's chip: the envelope on its icon. */
    envelopeBadge: Boolean = false,
    /** Press and hold (a sender chip: its page), also offered to screen readers as [longClickLabel]. */
    onLongClick: (() -> Unit)? = null,
    longClickLabel: String? = null,
    onClick: () -> Unit,
) {
    val haptics = LocalHapticFeedback.current
    FilterChip(
        selected = chosen,
        onClick = onClick,
        modifier =
            if (onLongClick == null) {
                Modifier
            } else {
                Modifier
                    .longPress {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        onLongClick()
                    }.semantics {
                        customActions = listOf(CustomAccessibilityAction(longClickLabel.orEmpty()) { onLongClick().let { true } })
                    }
            },
        label = { Text(feed.title, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 200.dp)) },
        leadingIcon = { FeedIcon(feed, FeedIconSize.Small, envelopeBadge = envelopeBadge && !NewsletterAddresses.isNewsletterFeed(feed.url)) },
        trailingIcon = if (dot) ({ UnreadChipDot() }) else null,
    )
}

/** The small dot at the end of a chip with something unread in it, read out as "Unread". */
@Composable
fun UnreadChipDot() {
    val label = stringResource(R.string.article_unread)
    NewBadge(Modifier.semantics { contentDescription = label })
}

/**
 * Press and hold on a control that has its own tap (a chip): seen before the control does, and the
 * release after it is used up, so the tap doesn't also run.
 */
private fun Modifier.longPress(onLongPress: () -> Unit): Modifier =
    pointerInput(onLongPress) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            // Only when the time ran out: null is also a press that became a swipe of the row.
            val held =
                try {
                    withTimeout(viewConfiguration.longPressTimeoutMillis) { waitForUpOrCancellation(PointerEventPass.Initial) }
                    false
                } catch (_: PointerEventTimeoutCancellationException) {
                    true
                }
            if (held) {
                onLongPress()
                // Use up the rest of the press, so the chip's own tap doesn't follow.
                do {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    event.changes.forEach { it.consume() }
                } while (event.changes.any { it.pressed })
            }
        }
    }
