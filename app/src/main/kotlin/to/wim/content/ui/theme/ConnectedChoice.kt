package to.wim.content.ui.theme

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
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
 * option shows the check.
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
) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        // In a narrow place (a popup, or large text) a share of the width can't hold the check, a word
        // and Material's own padding, so words broke mid-word ("Syst-em"). There the buttons get less
        // padding and the chosen one shows only its fill, no check.
        val gaps = ButtonGroupDefaults.ConnectedSpaceBetween * (options.size - 1)
        val share = (maxWidth - gaps) / options.size
        val measurer = rememberTextMeasurer()
        val words = options.map { option -> label(option).split(' ', '-').maxOf { measurer.measure(it, labelStyle(option)).size.width } }
        val iconSpace = ToggleButtonDefaults.IconSize + ToggleButtonDefaults.IconSpacing
        val full = ButtonDefaults.contentPaddingFor(ButtonDefaults.MinHeight)
        val density = LocalDensity.current
        val fits = { padding: Dp, withIcon: Boolean -> with(density) { words.max() <= (share - padding * 2 - if (withIcon) iconSpace else 0.dp).roundToPx() } }
        // Also when a long word with its icon or check needs that padding ("Pequeña").
        val narrow = share < NarrowButtonWidth * density.fontScale || !fits(full.calculateStartPadding(LocalLayoutDirection.current), true)
        val button: @Composable (T, Modifier, ToggleButtonShapes) -> Unit = { option, place, shapes ->
            val chosen = option == selected
            ToggleButton(
                checked = chosen,
                onCheckedChange = { if (!chosen) onSelect(option) },
                modifier = place,
                colors = connectedChoiceColors(),
                shapes = shapes,
                contentPadding = if (narrow) PaddingValues(horizontal = NarrowPadding) else full,
            ) {
                val painter = icon?.invoke(option) ?: if (chosen && !narrow) painterResource(R.drawable.ic_check) else null
                if (painter != null) {
                    Icon(painter, contentDescription = null, modifier = Modifier.size(ToggleButtonDefaults.IconSize))
                    Spacer(Modifier.size(ToggleButtonDefaults.IconSpacing))
                }
                // Two lines rather than a cut-off word when the text is large.
                Text(label(option), style = labelStyle(option), maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
            }
        }
        // With very large text not even less padding makes the longest word fit: then the buttons go under each other.
        if (!fits(NarrowPadding, icon != null)) {
            Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                options.forEach { button(it, Modifier.fillMaxWidth(), ToggleButtonDefaults.shapesFor(ButtonDefaults.MinHeight)) }
            }
        } else {
            Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                options.forEachIndexed { index, option -> button(option, Modifier.weight(1f), connectedShapes(index, options.size)) }
            }
        }
    }
}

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
