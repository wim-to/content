import { describe, expect, it } from "vitest";
import { DOUBLE_TAP_SCALE, KEY_SCALE, KEY_STEP, MAX_SCALE, NO_ZOOM, doubleTap, fitted, keyZoom, transform } from "../src/lib/imageZoom";

const screen = { width: 1000, height: 2000 };
const none = { x: 0, y: 0 };

describe("image zoom", () => {
  it("fits a picture to the screen, its proportions kept", () => {
    expect(fitted({ width: 2000, height: 1000 }, screen)).toEqual({ width: 1000, height: 500 });
    expect(fitted({ width: 1000, height: 4000 }, screen)).toEqual({ width: 500, height: 2000 });
    expect(fitted({ width: 0, height: 0 }, screen)).toEqual(screen);
  });

  it("keeps the point under the fingers while pinching", () => {
    expect(transform(NO_ZOOM, 2, { x: 100, y: 200 }, none, { width: 1000, height: 2000 }, screen)).toEqual({ scale: 2, x: -100, y: -200 });
  });

  it("zooms between the whole picture and the maximum", () => {
    const shown = { width: 1000, height: 2000 };
    expect(transform(NO_ZOOM, 0.2, none, none, shown, screen).scale).toBe(1);
    expect(transform({ scale: 4, x: 0, y: 0 }, 3, none, none, shown, screen).scale).toBe(MAX_SCALE);
  });

  it("doesn't move the whole picture", () => {
    expect(transform(NO_ZOOM, 1, none, { x: 300, y: 300 }, { width: 1000, height: 500 }, screen)).toEqual(NO_ZOOM);
  });

  it("moves a zoomed picture only until its edge reaches the screen's", () => {
    expect(transform({ scale: 2, x: 0, y: 0 }, 1, none, { x: 800, y: 300 }, { width: 1000, height: 500 }, screen)).toEqual({ scale: 2, x: 500, y: 0 });
  });

  it("zooms in towards a double tap, and back out on the next", () => {
    const shown = { width: 1000, height: 2000 };
    const zoomedIn = doubleTap(NO_ZOOM, { x: 200, y: 0 }, shown, screen);
    expect(zoomedIn.scale).toBe(DOUBLE_TAP_SCALE);
    expect(zoomedIn.x).toBe(200 - 200 * DOUBLE_TAP_SCALE);
    expect(doubleTap(zoomedIn, none, shown, screen)).toEqual(NO_ZOOM);
  });
});

describe("image zoom with the keyboard", () => {
  const shown = { width: 1000, height: 500 };

  it("zooms in and out around the centre with + and −, and back to the whole picture with 0", () => {
    const zoomed = keyZoom("+", NO_ZOOM, shown, screen);
    expect(zoomed).toEqual({ scale: KEY_SCALE, x: 0, y: 0 });
    expect(keyZoom("=", NO_ZOOM, shown, screen)).toEqual(zoomed);
    expect(keyZoom("-", zoomed!, shown, screen)).toEqual(NO_ZOOM);
    expect(keyZoom("0", { scale: 3, x: 200, y: 0 }, shown, screen)).toEqual(NO_ZOOM);
    expect(keyZoom("-", NO_ZOOM, shown, screen)).toEqual(NO_ZOOM);
  });

  it("brings the part beside the screen into view with the arrows, up to the picture's edge", () => {
    const zoomed = { scale: 2, x: 0, y: 0 };
    expect(keyZoom("ArrowRight", zoomed, shown, screen)).toEqual({ scale: 2, x: -KEY_STEP, y: 0 });
    expect(keyZoom("ArrowLeft", { scale: 2, x: 480, y: 0 }, shown, screen)).toEqual({ scale: 2, x: 500, y: 0 });
    // The picture is no taller than the screen: nothing to move up or down.
    expect(keyZoom("ArrowDown", zoomed, shown, screen)).toEqual(zoomed);
    expect(keyZoom("ArrowRight", NO_ZOOM, shown, screen)).toEqual(NO_ZOOM);
  });

  it("leaves other keys to the browser", () => {
    expect(keyZoom("Tab", NO_ZOOM, shown, screen)).toBeNull();
    expect(keyZoom("Escape", NO_ZOOM, shown, screen)).toBeNull();
  });
});
