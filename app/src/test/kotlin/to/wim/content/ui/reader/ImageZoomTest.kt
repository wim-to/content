package to.wim.content.ui.reader

import org.junit.Assert.assertEquals
import org.junit.Test

class ImageZoomTest {
    private val screen = Extent(1000f, 2000f)

    @Test
    fun aWidePictureFitsTheScreensWidth() {
        assertEquals(Extent(1000f, 500f), ImageZoom.fitted(Extent(2000f, 1000f), screen))
    }

    @Test
    fun aTallPictureFitsTheScreensHeight() {
        assertEquals(Extent(500f, 2000f), ImageZoom.fitted(Extent(1000f, 4000f), screen))
    }

    @Test
    fun aPictureWithoutASizeFillsTheScreen() {
        assertEquals(screen, ImageZoom.fitted(Extent(0f, 0f), screen))
    }

    @Test
    fun pinchingKeepsThePointUnderTheFingers() {
        val shown = Extent(1000f, 2000f)
        val zoomed = ImageZoom.transform(Zoom(), 2f, 100f, 200f, 0f, 0f, shown, screen)
        assertEquals(Zoom(2f, -100f, -200f), zoomed)
    }

    @Test
    fun zoomStaysBetweenTheWholePictureAndTheMaximum() {
        val shown = Extent(1000f, 2000f)
        assertEquals(1f, ImageZoom.transform(Zoom(), 0.2f, 0f, 0f, 0f, 0f, shown, screen).scale)
        assertEquals(ImageZoom.MAX_SCALE, ImageZoom.transform(Zoom(4f), 3f, 0f, 0f, 0f, 0f, shown, screen).scale)
    }

    @Test
    fun theWholePictureCantBeMoved() {
        val shown = Extent(1000f, 500f)
        assertEquals(Zoom(), ImageZoom.transform(Zoom(), 1f, 0f, 0f, 300f, 300f, shown, screen))
    }

    @Test
    fun aZoomedPictureMovesOnlyUntilItsEdgeReachesTheScreens() {
        val shown = Extent(1000f, 500f)
        // At 2x the picture is 2000 x 1000: 500 to spare left and right, none up and down.
        val moved = ImageZoom.transform(Zoom(2f), 1f, 0f, 0f, 800f, 300f, shown, screen)
        assertEquals(Zoom(2f, 500f, 0f), moved)
    }

    @Test
    fun aDoubleTapZoomsInTowardsTheTapAndBackOut() {
        val shown = Extent(1000f, 2000f)
        val zoomedIn = ImageZoom.doubleTap(Zoom(), 200f, 0f, shown, screen)
        assertEquals(ImageZoom.DOUBLE_TAP_SCALE, zoomedIn.scale)
        assertEquals(200f - 200f * ImageZoom.DOUBLE_TAP_SCALE, zoomedIn.x)
        assertEquals(Zoom(), ImageZoom.doubleTap(zoomedIn, 0f, 0f, shown, screen))
    }
}
