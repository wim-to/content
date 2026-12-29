package to.wim.content.ui.reader

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import to.wim.content.rssReaderApp
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import to.wim.content.sync.Gravatar
import coil3.compose.SubcomposeAsyncImage

/**
 * What Send to a Content user offers (#235): the people shared with before, most recent first, how to
 * find their Gravatar names (#234), and whether pictures may load (Show images).
 */
class ShareRecipients(
    val emails: List<String> = emptyList(),
    val showImages: Boolean = false,
    val nameOf: suspend (String) -> String? = { null },
    /** Forgets someone: no longer offered (Edit people, then the trash can). */
    val forget: suspend (String) -> Unit = {},
    /** Remembers someone added in Edit people, first in the list (on every device). */
    val add: suspend (String) -> Unit = {},
)

/** The recipients for Send with Content, which opens over the app (SaveFromTabActivity) and from Manage tags. */
val LocalShareRecipients = staticCompositionLocalOf { ShareRecipients() }

/**
 * Gives [content] the people shared with before, with their Gravatar names and pictures (Show images),
 * kept up to date. Around every screen that can open Send with Content: the app and the screen over
 * other apps (#249).
 */
@Composable
fun ProvideShareRecipients(content: @Composable () -> Unit) {
    val app = LocalContext.current.rssReaderApp
    val settings by app.settings.settings.collectAsStateWithLifecycle()
    val emails = settings?.recipients.orEmpty()
    val showImages = settings?.showImages ?: false
    val recipients = remember(emails, showImages) { ShareRecipients(emails, showImages, app.sync::profileName, { app.saving { app.settings.forgetRecipient(it) } }, { app.saving { app.settings.rememberRecipient(it) } }) }
    CompositionLocalProvider(LocalShareRecipients provides recipients, content)
}

/** A recipient's Gravatar name, or null while unknown or without one. */
@Composable
fun recipientName(
    recipients: ShareRecipients,
    email: String,
): String? {
    val name by produceState<String?>(null, email) { value = recipients.nameOf(email)?.takeIf { it.isNotBlank() } }
    return name
}

/** A recipient's Gravatar picture, else the first letter of their name or address in a circle. */
@Composable
fun RecipientAvatar(
    email: String,
    name: String?,
    showImages: Boolean,
    size: Dp = 24.dp,
) {
    val letter: @Composable () -> Unit = {
        Box(
            Modifier.size(size).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                (name ?: email).trim().take(1).uppercase(),
                style = MaterialTheme.typography.labelMedium,
                // The circle keeps its size at a larger text size, and so does the letter in it.
                fontSize = with(LocalDensity.current) { (size * 0.5f).toSp() },
                lineHeight = with(LocalDensity.current) { (size * 0.5f).toSp() },
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
        }
    }
    if (!showImages) {
        letter()
        return
    }
    SubcomposeAsyncImage(
        model = Gravatar.url(email, 64),
        contentDescription = null,
        loading = { letter() },
        error = { letter() },
        modifier = Modifier.size(size).clip(CircleShape),
    )
}
