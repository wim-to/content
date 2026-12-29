package to.wim.content.ui.theme

import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Badge
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.ToggleButtonShapes
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import to.wim.content.R

/**
 * One choice out of two to four, as Material 3 Expressive's connected button group (2026-12-05,
 * owner's choice for all Android apps): separate buttons with a small gap, the chosen one a full
 * pill with a check, the others on a tonal fill so they read as buttons on a tile. It replaces the older segmented button. Tapping the chosen one again keeps it:
 * there is always one choice.
 *
 * [icon] gives an option its own icon (list views, To read / Archive); without one, the chosen
 * option shows the check. [badge] gives an option a count: Material's large badge at the end of the
 * label. Not in Material's default error colour, which hardly stands out on the chosen button's
 * primary and says something is wrong: in primary like the app's other badges, and the other way
 * round on the chosen button.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun <T> ConnectedChoice(
    options: List<T>,
    selected: T,
    onSelect: (T) -> Unit,
    label: @Composable (T) -> String,
    modifier: Modifier = Modifier,
    icon: (@Composable (T) -> Painter)? = null,
    labelStyle: @Composable (T) -> TextStyle = { MaterialTheme.typography.labelLarge },
    badge: (T) -> String? = { null },
) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        // In a narrow place (a popup, or large text) a share of the width can't hold the check, a word
        // and Material's own padding, so words broke mid-word ("Syst-em"). There the buttons get less
        // padding, and the chosen one shows only its fill when the check doesn't fit either.
        val gaps = ButtonGroupDefaults.ConnectedSpaceBetween * (options.size - 1)
        val share = (maxWidth - gaps) / options.size
        val measurer = rememberTextMeasurer()
        val badgeStyle = MaterialTheme.typography.labelSmall
        val density = LocalDensity.current
        // At least as wide as it is high, so one digit in large text stays in a circle.
        val badgeWidth = with(density) { badgeStyle.lineHeight.toDp() }
        // The longest word of each option, with its badge after it.
        val counts = options.map { option -> badge(option)?.let { with(density) { BadgeSpacing.roundToPx() + maxOf(measurer.measure(it, badgeStyle).size.width + (BadgePadding * 2).roundToPx(), badgeWidth.roundToPx()) } } ?: 0 }
        val words = options.mapIndexed { i, option -> label(option).split(' ', '-').maxOf { measurer.measure(it, labelStyle(option)).size.width } + counts[i] }
        val iconSpace = ToggleButtonDefaults.IconSize + ToggleButtonDefaults.IconSpacing
        val full = ButtonDefaults.contentPaddingFor(ButtonDefaults.MinHeight)
        val fits = { padding: Dp, withIcon: Boolean -> with(density) { words.max() + RoundingSlack <= (share - padding * 2 - if (withIcon) iconSpace else 0.dp).roundToPx() } }
        val fullPadding = full.calculateStartPadding(LocalLayoutDirection.current)
        // Nor may the check break a label of several words over two lines ("Non letti").
        val whole = options.mapIndexed { i, option -> measurer.measure(label(option), labelStyle(option)).size.width + counts[i] }.max()
        val onOneLine = { padding: Dp, withIcon: Boolean -> with(density) { whole + RoundingSlack <= (share - padding * 2 - if (withIcon) iconSpace else 0.dp).roundToPx() } }
        // Also when a long word with its icon or check needs that padding ("Pequeña"), or a label to stay on one line.
        val narrow = share < NarrowButtonWidth * density.fontScale || !fits(fullPadding, true) || (!onOneLine(fullPadding, true) && onOneLine(NarrowPadding, false))
        val padding = if (narrow) NarrowPadding else fullPadding
        val checkFits = fits(padding, true) && (onOneLine(padding, true) || !onOneLine(padding, false))
        // A label over two lines makes its button higher: then the others are as high.
        val wrapped = !onOneLine(padding, if (icon != null) true else checkFits)
        val button: @Composable (T, Modifier, ToggleButtonShapes) -> Unit = { option, place, shapes ->
            val chosen = option == selected
            ToggleButton(
                checked = chosen,
                onCheckedChange = { if (!chosen) onSelect(option) },
                // One of several, to a screen reader; a toggle button calls itself a checkbox.
                modifier = place.semantics { role = Role.RadioButton },
                colors = connectedChoiceColors(),
                shapes = shapes,
                contentPadding = if (narrow) PaddingValues(horizontal = NarrowPadding) else full,
            ) {
                val painter = icon?.invoke(option) ?: if (chosen && checkFits) painterResource(R.drawable.ic_check) else null
                if (painter != null) {
                    Icon(painter, contentDescription = null, modifier = Modifier.size(ToggleButtonDefaults.IconSize))
                    Spacer(Modifier.size(ToggleButtonDefaults.IconSpacing))
                }
                // Two lines rather than a cut-off word when the text is large.
                val name = label(option)
                val count = badge(option)
                Text(
                    name,
                    // Read out as one: "Unread 12".
                    modifier = Modifier.weight(1f, fill = false).semantics { if (count != null) contentDescription = "$name $count" },
                    style = labelStyle(option),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center,
                )
                if (count != null) {
                    Spacer(Modifier.size(BadgeSpacing))
                    val colors = MaterialTheme.colorScheme
                    Badge(
                        Modifier.widthIn(min = badgeWidth).clearAndSetSemantics {},
                        containerColor = if (chosen) colors.onPrimary else colors.primary,
                        contentColor = if (chosen) colors.primary else colors.onPrimary,
                    ) { Text(count, maxLines = 1) }
                }
            }
        }
        // With very large text not even less padding makes the longest word fit: then the buttons go under each other.
        if (!fits(NarrowPadding, icon != null)) {
            Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                options.forEach { button(it, Modifier.fillMaxWidth(), ButtonGroupDefaults.connectedMiddleButtonShapes()) }
            }
        } else {
            Row((if (wrapped) Modifier.height(IntrinsicSize.Max) else Modifier).fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                options.forEachIndexed { index, option -> button(option, if (wrapped) Modifier.weight(1f).fillMaxHeight() else Modifier.weight(1f), connectedShapes(index, options.size)) }
            }
        }
    }
}

/** Between a label and its badge, and the badge's own side padding (Material's). */
private val BadgeSpacing = 6.dp
private val BadgePadding = 4.dp

/** Pixels: widths are rounded up on their way to the label. */
private const val RoundingSlack = 2

/** The padding of a button in a narrow place. */
private val NarrowPadding = 8.dp

/** Below this width per button (at normal text size) the check and full padding no longer fit beside a word. */
private val NarrowButtonWidth = 112.dp

/** The outer ends round, the inner ends small, as the connected group's shapes do. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun connectedShapes(
    index: Int,
    count: Int,
): ToggleButtonShapes =
    when (index) {
        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
        count - 1 -> ButtonGroupDefaults.connectedTrailingButtonShapes()
        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
    }

/**
 * The unchosen buttons get the tonal secondary container. Material's default for them is
 * surfaceContainer, the same tone as the settings tiles, so on a tile they looked like plain text.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun connectedChoiceColors() =
    ToggleButtonDefaults.colors(
        containerColor = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
    )
