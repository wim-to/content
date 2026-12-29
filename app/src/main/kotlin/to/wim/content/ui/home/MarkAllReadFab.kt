package to.wim.content.ui.home

import androidx.compose.animation.core.tween
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import to.wim.content.R

/**
 * Whether the FAB is fading out and how tall it is, so the screen's message can drop by the room
 * the screen still keeps for it ([ListEnd.messageDrop]) and show in its own place at once, not
 * above the vanishing FAB first (2026-12-05).
 */
@Stable
class FabRoom {
    internal var shown by mutableStateOf(true)
    internal var height by mutableIntStateOf(0)

    /** How far (px) the message drops now; read while placing it, so it follows every frame. */
    fun messageDrop(density: Density): Int = ListEnd.messageDrop(!shown, height, with(density) { FabSpacing.roundToPx() })
}

/** The space Material 3's Scaffold keeps between the FAB and the navigation bar. */
private val FabSpacing = 16.dp

/** What the button needs besides its words: its icon and padding, and the margins to the screen's edges. */
private val WordsRoom = 96.dp

/**
 * Mark all as read is the screen's FAB in Feeds and the Inbox (2026-11-07, owner's choice from
 * mockups; + moved to the search bar): Material 3's extended FAB, ✓✓ and its words, in its corner.
 * While scrolling down (the header slid away) it shrinks to ✓✓ alone, and grows back when scrolling
 * up. With nothing to mark it goes.
 */
@Composable
fun MarkAllReadFab(
    shown: Boolean,
    expanded: Boolean,
    onMarkAllRead: () -> Unit,
    room: FabRoom? = null,
) {
    SideEffect { room?.shown = shown }
    AnimatedVisibility(
        visible = shown,
        enter = scaleIn() + fadeIn(),
        // At once: the message with Undo comes in its place, and a shrinking button lay over it.
        exit = fadeOut(tween(75)),
    ) {
        // Its height while it is on screen (fading out too); none once it is gone.
        DisposableEffect(room) { onDispose { room?.height = 0 } }
        val label = stringResource(R.string.action_mark_all_read)
        // With very large text the words don't fit beside the icon on a phone: then the icon alone.
        val words = rememberTextMeasurer().measure(label, MaterialTheme.typography.titleMedium, softWrap = false).size.width
        val fits = with(LocalDensity.current) { words.toDp() } + WordsRoom <= with(LocalDensity.current) { LocalWindowInfo.current.containerSize.width.toDp() }
        ExtendedFloatingActionButton(
            modifier = Modifier.onSizeChanged { room?.height = it.height },
            onClick = onMarkAllRead,
            expanded = expanded && fits,
            // The button hides its words from TalkBack: the icon says them.
            icon = { Icon(painterResource(R.drawable.ic_done_all), contentDescription = label) },
            text = { Text(label, maxLines = 1) },
        )
    }
}
