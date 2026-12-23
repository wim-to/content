package to.wim.content.ui.home

import to.wim.content.R
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Icon
import to.wim.content.data.NewsletterAddresses
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import to.wim.content.data.Feed

/**
 * The feed's website icon, or the first letter of its name on a tinted square while the icon is
 * unknown or can't be loaded. Decorative: the feed's name is always shown next to it.
 */
@Composable
fun FeedIcon(
    feed: Feed?,
    size: Dp,
    modifier: Modifier = Modifier,
    envelopeBadge: Boolean = false,
) {
    if (envelopeBadge) {
        // A newsletter shown with its sender's icon (NewsletterAddresses.hasEnvelopeBadge): a small
        // envelope on the corner, so it still reads as a newsletter.
        Box(modifier.size(size)) {
            FeedIcon(feed, size)
            val badge = (size * 0.6f).coerceAtLeast(10.dp)
            Box(
                Modifier
                    .align(Alignment.BottomEnd)
                    .offset(x = badge / 4, y = badge / 4)
                    .size(badge)
                    .background(MaterialTheme.colorScheme.tertiaryContainer, CircleShape)
                    .border(1.dp, MaterialTheme.colorScheme.surface, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Icon(painterResource(R.drawable.ic_mail), contentDescription = null, tint = MaterialTheme.colorScheme.onTertiaryContainer, modifier = Modifier.size(badge * 0.7f))
            }
        }
        return
    }
    val shape = RoundedCornerShape(size / 4)
    var failed by remember(feed?.iconUrl) { mutableStateOf(false) }
    val boxModifier =
        modifier
            .size(size)
            .clip(shape)
    // A newsletter address (NewsletterAddresses): an envelope, so it reads as an email address everywhere.
    if (NewsletterAddresses.codeOfFeed(feed?.url) != null) {
        Box(boxModifier.background(MaterialTheme.colorScheme.tertiaryContainer), contentAlignment = Alignment.Center) {
            Icon(painterResource(R.drawable.ic_mail), contentDescription = null, tint = MaterialTheme.colorScheme.onTertiaryContainer, modifier = Modifier.size(size * 0.7f))
        }
    } else if (feed?.iconUrl != null && !failed) {
        // Site icons are made for light browser tabs: a light tile keeps dark logos visible in
        // dark mode too, and gives every icon the same shape.
        Box(
            boxModifier
                .background(ICON_TILE)
                .padding(size / 10),
            contentAlignment = Alignment.Center,
        ) {
            AsyncImage(
                model = feed.iconUrl,
                contentDescription = null,
                contentScale = ContentScale.Fit,
                onError = { failed = true },
                modifier = Modifier.fillMaxSize(),
            )
        }
    } else {
        Box(
            boxModifier.background(MaterialTheme.colorScheme.tertiaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = feed?.title?.firstOrNull { it.isLetterOrDigit() }?.uppercase() ?: "",
                color = MaterialTheme.colorScheme.onTertiaryContainer,
                fontSize = with(LocalDensity.current) { (size * 0.55f).toSp() },
                // Else the text style's, which grows with the text size and would push the letter out of its circle.
                lineHeight = with(LocalDensity.current) { (size * 0.55f).toSp() },
                style = MaterialTheme.typography.labelLarge,
            )
        }
    }
}

/** Behind site icons in light and dark mode; Chrome uses a similar light tile for favicons. */
private val ICON_TILE = Color(0xFFF4F4F4)

/** Sizes used across the app. */
object FeedIconSize {
    val Small = 16.dp
    val Medium = 24.dp
    val Large = 32.dp
}
