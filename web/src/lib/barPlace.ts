/** The bar over a selection keeps this far from its text, and is about this high (on a touch screen). */
const GAP = 8;
const HEIGHT = 54;
/** The reader's own toolbar above the text. */
const TOP = 60;

/**
 * Where the bar over a selection goes: `y` is its bottom edge. Above the selected text; under it when
 * there is no room above, and at the top of the window for a text that fills it. Not shown while the
 * text itself is scrolled out of the window.
 */
export function barPlace(box: { left: number; width: number; top: number; bottom: number }, windowHeight: number): { x: number; y: number; shown: boolean } {
  const x = box.left + box.width / 2;
  const shown = box.bottom > TOP && box.top < windowHeight;
  if (box.top - GAP - HEIGHT >= TOP) return { x, y: box.top - GAP, shown };
  const under = box.bottom + GAP + HEIGHT;
  return { x, y: under <= windowHeight - GAP ? under : TOP + GAP + HEIGHT, shown };
}
