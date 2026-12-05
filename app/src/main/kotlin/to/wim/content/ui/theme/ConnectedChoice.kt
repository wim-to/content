package to.wim.content.ui.theme

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import to.wim.content.R

/**
 * One choice out of two to four, as Material 3 Expressive's connected button group (2026-12-05,
 * owner's choice for all Android apps): separate buttons with a small gap, the chosen one a full
 * pill with a check. It replaces the older segmented button. Tapping the chosen one again keeps it:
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
    Row(
        modifier.fillMaxWidth().selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        options.forEachIndexed { index, option ->
            val chosen = option == selected
            ToggleButton(
                checked = chosen,
                onCheckedChange = { if (!chosen) onSelect(option) },
                modifier = Modifier.weight(1f),
                shapes = connectedShapes(index, options.size),
            ) {
                val painter = icon?.invoke(option) ?: if (chosen) painterResource(R.drawable.ic_check) else null
                if (painter != null) {
                    Icon(painter, contentDescription = null, modifier = Modifier.size(ToggleButtonDefaults.IconSize))
                    Spacer(Modifier.size(ToggleButtonDefaults.IconSpacing))
                }
                // Two lines rather than a cut-off word when the text is large.
                Text(label(option), style = labelStyle(option), maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
            }
        }
    }
}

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
