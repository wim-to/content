package to.wim.content.ui.theme

import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuGroup
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenuPopup
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource

// Design kit for this app.

/** One action of a [PageMenu]: what it does, its icon, and the tap. */
data class PageMenuItem(
    val label: String,
    @DrawableRes val icon: Int,
    val onClick: () -> Unit,
)

/**
 * A menu in Material 3 Expressive's form (2026-12-29): a rounded group that springs open, its items
 * with their own corners, instead of the older square menu. A tap closes it before it acts; a menu
 * taller than the window scrolls.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun PageMenu(
    open: Boolean,
    onClose: () -> Unit,
    items: List<PageMenuItem>,
) {
    DropdownMenuPopup(expanded = open, onDismissRequest = onClose) {
        // A step above Material's own tone: in the dark theme that one is nearly the list's, and a shadow hardly shows there.
        DropdownMenuGroup(shapes = MenuDefaults.groupShape(0, 1), containerColor = MaterialTheme.colorScheme.surfaceContainerHigh) {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                items.forEachIndexed { index, item ->
                    DropdownMenuItem(
                        onClick = {
                            onClose()
                            item.onClick()
                        },
                        text = { Text(item.label) },
                        shape = MenuDefaults.itemShape(index, items.size).shape,
                        leadingIcon = { Icon(painterResource(item.icon), contentDescription = null, modifier = Modifier.size(MenuDefaults.LeadingIconSize)) },
                    )
                }
            }
        }
    }
}
