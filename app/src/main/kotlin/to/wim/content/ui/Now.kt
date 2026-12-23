package to.wim.content.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/** The time that "5 min. ago" and "Today" go by; [ProvideNow] keeps it going. */
val LocalNow = compositionLocalOf { System.currentTimeMillis() }

private const val MINUTE = 60_000L

/** Moves [LocalNow] on every minute, and at once when the app comes back to the front. */
@Composable
fun ProvideNow(content: @Composable () -> Unit) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) {
        owner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive) {
                now = System.currentTimeMillis()
                delay(MINUTE - now % MINUTE)
            }
        }
    }
    CompositionLocalProvider(LocalNow provides now, content = content)
}
