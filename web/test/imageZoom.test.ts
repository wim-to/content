import { describe, expect, it } from "vitest";
import { DOUBLE_TAP_SCALE, MAX_SCALE, NO_ZOOM, doubleTap, fitted, transform } from "../src/lib/imageZoom";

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
