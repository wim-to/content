package to.wim.content.ui.reader

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.size.Precision
import to.wim.content.R

/**
 * A picture from an article on its own, over the whole screen on black: pinch to zoom in, drag to
 * move around, double tap to zoom in or back out. Close or Back returns to the article.
 */
@Composable
fun ImageViewer(
    url: String,
    description: String?,
    onClose: () -> Unit,
) {
    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        var screen by remember { mutableStateOf(Extent(0f, 0f)) }
        var picture by remember(url) { mutableStateOf(Extent(0f, 0f)) }
        var zoom by remember(url) { mutableStateOf(Zoom()) }
        var failed by remember(url) { mutableStateOf(false) }
        Box(
            modifier =
                Modifier
                    .fillMaxSize()
                    .background(Color.Black)
                    .onSizeChanged {
                        screen = Extent(it.width.toFloat(), it.height.toFloat())
                        zoom = ImageZoom.clamped(zoom, ImageZoom.fitted(picture, screen), screen)
                    }.pointerInput(url) {
                        detectTapGestures(
                            onDoubleTap = { tap ->
                                zoom = ImageZoom.doubleTap(zoom, tap.x - size.width / 2f, tap.y - size.height / 2f, ImageZoom.fitted(picture, screen), screen)
                            },
                        )
                    }.pointerInput(url) {
                        detectTransformGestures { centroid, pan, factor, _ ->
                            zoom =
                                ImageZoom.transform(
                                    zoom,
                                    factor,
                                    centroid.x - size.width / 2f,
                                    centroid.y - size.height / 2f,
                                    pan.x,
                                    pan.y,
                                    ImageZoom.fitted(picture, screen),
                                    screen,
                                )
                        }
                    },
        ) {
            val context = LocalContext.current
            AsyncImage(
                // Larger than the screen, so zooming in shows more of the picture and not larger dots;
                // the article's own copy stands there until it is ready.
                model =
                    remember(url) {
                        ImageRequest
                            .Builder(context)
                            .data(url)
                            .size(MAX_PIXELS)
                            .precision(Precision.INEXACT)
                            .placeholderMemoryCacheKey(url)
                            .build()
                    },
                contentDescription = description,
                contentScale = ContentScale.Fit,
                onError = { failed = true },
                onSuccess = { state ->
                    failed = false
                    val size = state.painter.intrinsicSize
                    picture = Extent(size.width, size.height)
                },
                modifier =
                    Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            scaleX = zoom.scale
                            scaleY = zoom.scale
                            translationX = zoom.x
                            translationY = zoom.y
                        },
            )
            if (failed) {
                Text(
                    stringResource(R.string.reader_image_failed),
                    style = MaterialTheme.typography.bodyLarge,
                    color = Color.White,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp).semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
            IconButton(
                onClick = onClose,
                colors = IconButtonDefaults.iconButtonColors(containerColor = Color.Black.copy(alpha = 0.5f), contentColor = Color.White),
                modifier =
                    Modifier
                        .align(Alignment.TopStart)
                        .windowInsetsPadding(WindowInsets.safeDrawing)
                        .padding(8.dp),
            ) {
                Icon(painterResource(R.drawable.ic_close), contentDescription = stringResource(R.string.action_close))
            }
        }
    }
}

/** At most this many pixels wide and high: larger pictures take too much memory. */
private const val MAX_PIXELS = 4096
