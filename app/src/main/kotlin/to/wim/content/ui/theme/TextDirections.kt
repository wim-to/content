package to.wim.content.ui.theme

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import to.wim.content.feed.Directions

/**
 * [content] laid out the way [text] is written, whatever the device's language: an Arabic text starts at
 * the right, with its bullets and quote bar, also on a phone in English. The modifier makes a short text
 * as wide as its place when it goes the other way than the device, so that it starts at that side.
 */
@Composable
fun InTextDirection(
    text: String,
    content: @Composable (Modifier) -> Unit,
) {
    val device = LocalLayoutDirection.current
    val own =
        when (remember(text) { Directions.isRightToLeft(text) }) {
            true -> LayoutDirection.Rtl
            false -> LayoutDirection.Ltr
            null -> device
        }
    if (own == device) return content(Modifier)
    CompositionLocalProvider(LocalLayoutDirection provides own) { content(Modifier.fillMaxWidth()) }
}
