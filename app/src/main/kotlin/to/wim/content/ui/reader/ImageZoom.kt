package to.wim.content.ui.reader

import kotlin.math.max
import kotlin.math.min

/**
 * Where a picture opened full screen is (tap a picture in an article): how far it is zoomed in and
 * moved. [x] and [y] move the picture's centre from the screen's centre, in pixels; [scale] 1 is the
 * whole picture fitted to the screen. The same sums as the web app's `imageZoom.ts`.
 */
data class Zoom(
    val scale: Float = 1f,
    val x: Float = 0f,
    val y: Float = 0f,
)

/** A width and a height, in pixels. */
data class Extent(
    val width: Float,
    val height: Float,
)

object ImageZoom {
    /** Zoomed in at most this far. */
    const val MAX_SCALE = 5f

    /** A double tap zooms in this far, or back out when already zoomed in. */
    const val DOUBLE_TAP_SCALE = 2.5f

    /** The picture's size on [screen] at scale 1: as large as fits, its proportions kept. */
    fun fitted(
        picture: Extent,
        screen: Extent,
    ): Extent {
        if (picture.width <= 0f || picture.height <= 0f) return screen
        val factor = min(screen.width / picture.width, screen.height / picture.height)
        return Extent(picture.width * factor, picture.height * factor)
    }

    /**
     * After a pinch by [factor] around [centerX], [centerY] (from the screen's centre) and a move by
     * [panX], [panY]: the point under the fingers stays under them.
     */
    fun transform(
        zoom: Zoom,
        factor: Float,
        centerX: Float,
        centerY: Float,
        panX: Float,
        panY: Float,
        shown: Extent,
        screen: Extent,
    ): Zoom {
        val scale = (zoom.scale * factor).coerceIn(1f, MAX_SCALE)
        val ratio = scale / zoom.scale
        val x = centerX - (centerX - zoom.x) * ratio + panX
        val y = centerY - (centerY - zoom.y) * ratio + panY
        return clamped(Zoom(scale, x, y), shown, screen)
    }

    /** A double tap at [tapX], [tapY] (from the screen's centre): in towards that point, or back out. */
    fun doubleTap(
        zoom: Zoom,
        tapX: Float,
        tapY: Float,
        shown: Extent,
        screen: Extent,
    ): Zoom =
        if (zoom.scale > 1f) {
            Zoom()
        } else {
            transform(zoom, DOUBLE_TAP_SCALE, tapX, tapY, 0f, 0f, shown, screen)
        }

    /** Kept from moving the picture's edge past the screen's, or the picture off centre when it is smaller. */
    fun clamped(
        zoom: Zoom,
        shown: Extent,
        screen: Extent,
    ): Zoom {
        val scale = zoom.scale.coerceIn(1f, MAX_SCALE)
        val maxX = max(0f, (shown.width * scale - screen.width) / 2f)
        val maxY = max(0f, (shown.height * scale - screen.height) / 2f)
        return Zoom(scale, zoom.x.coerceIn(-maxX, maxX), zoom.y.coerceIn(-maxY, maxY))
    }
}
