/**
 * Where a picture opened full screen is (click a picture in an article): how far it is zoomed in and
 * moved. `x` and `y` move the picture's centre from the screen's centre, in pixels; `scale` 1 is the
 * whole picture fitted to the screen. The same sums as Android's `ImageZoom.kt`.
 */
export type Zoom = { scale: number; x: number; y: number };
export type Extent = { width: number; height: number };

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };
/** Zoomed in at most this far. */
export const MAX_SCALE = 5;
/** A double click or tap zooms in this far, or back out when already zoomed in. */
export const DOUBLE_TAP_SCALE = 2.5;

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The picture's size on `screen` at scale 1: as large as fits, its proportions kept. */
export function fitted(picture: Extent, screen: Extent): Extent {
  if (picture.width <= 0 || picture.height <= 0) return screen;
  const factor = Math.min(screen.width / picture.width, screen.height / picture.height);
  return { width: picture.width * factor, height: picture.height * factor };
}

/** Kept from moving the picture's edge past the screen's, or the picture off centre when it is smaller. */
export function clamped(zoom: Zoom, shown: Extent, screen: Extent): Zoom {
  const scale = between(zoom.scale, 1, MAX_SCALE);
  const maxX = Math.max(0, (shown.width * scale - screen.width) / 2);
  const maxY = Math.max(0, (shown.height * scale - screen.height) / 2);
  return { scale, x: between(zoom.x, -maxX, maxX) + 0, y: between(zoom.y, -maxY, maxY) + 0 };
}

/**
 * After a pinch or scroll by `factor` around `center` (from the screen's centre) and a move by `pan`:
 * the point under the fingers or the pointer stays under them.
 */
export function transform(
  zoom: Zoom,
  factor: number,
  center: { x: number; y: number },
  pan: { x: number; y: number },
  shown: Extent,
  screen: Extent,
): Zoom {
  const scale = between(zoom.scale * factor, 1, MAX_SCALE);
  const ratio = scale / zoom.scale;
  const x = center.x - (center.x - zoom.x) * ratio + pan.x;
  const y = center.y - (center.y - zoom.y) * ratio + pan.y;
  return clamped({ scale, x, y }, shown, screen);
}

/** A double click or tap at `at` (from the screen's centre): in towards that point, or back out. */
export function doubleTap(zoom: Zoom, at: { x: number; y: number }, shown: Extent, screen: Extent): Zoom {
  return zoom.scale > 1 ? NO_ZOOM : transform(zoom, DOUBLE_TAP_SCALE, at, { x: 0, y: 0 }, shown, screen);
}

/** One press of + or − zooms in or out this far; an arrow key moves a zoomed picture this many pixels. */
export const KEY_SCALE = 1.5;
export const KEY_STEP = 80;

/**
 * A key pressed in the full-screen picture: + and − zoom around the centre, 0 shows the whole
 * picture again, the arrow keys move a zoomed picture (the part to the right comes into view with
 * the right arrow). Null for any other key, which the browser keeps.
 */
export function keyZoom(key: string, zoom: Zoom, shown: Extent, screen: Extent): Zoom | null {
  const centre = { x: 0, y: 0 };
  const move = (x: number, y: number) => transform(zoom, 1, centre, { x, y }, shown, screen);
  switch (key) {
    case "+":
    case "=":
      return transform(zoom, KEY_SCALE, centre, centre, shown, screen);
    case "-":
    case "_":
      return transform(zoom, 1 / KEY_SCALE, centre, centre, shown, screen);
    case "0":
      return NO_ZOOM;
    case "ArrowLeft":
      return move(KEY_STEP, 0);
    case "ArrowRight":
      return move(-KEY_STEP, 0);
    case "ArrowUp":
      return move(0, KEY_STEP);
    case "ArrowDown":
      return move(0, -KEY_STEP);
    default:
      return null;
  }
}
