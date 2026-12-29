/**
 * Where the keyboard was, newest last: a dialog, menu or picture that closes gives the focus back to
 * what opened it, or Tab would start at the top of the page again. Radix does that only for a dialog
 * with a trigger of its own, and what opened one may itself be gone by then (a menu's entry).
 */
const recent: HTMLElement[] = [];
const KEPT = 200;

if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    const at = recent.indexOf(el);
    if (at >= 0) recent.splice(at, 1);
    recent.push(el);
    if (recent.length > KEPT) recent.shift();
  });
}

/** Focuses the last thing that had it, outside `closing`. A text field is left alone: on a phone it would open the keyboard. */
export function giveFocusBack(closing: Element | null) {
  for (const el of [...recent].reverse()) {
    if (!el.isConnected || closing?.contains(el) || el.closest('[role="menu"]') || el.getAttribute("role") === "dialog") continue;
    if (el.matches("input, textarea")) return;
    el.focus({ preventScroll: true });
    if (document.activeElement === el) return;
  }
}

/** After closing what held the focus (an article, Search): back to `to` or what opened it, once that shows again. */
export function focusAfterClosing(to?: string) {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const target = to ? Array.from(document.querySelectorAll<HTMLElement>(to)).find((el) => el.getClientRects().length > 0) : null;
    if (target) target.focus({ preventScroll: true });
    else giveFocusBack(null);
  });
}

/** The arrow keys in a group of choices (`role="radiogroup"`) choose the next or the one before. */
export function radioKeys(e: React.KeyboardEvent<HTMLElement>) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const choices = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
  const at = choices.indexOf(document.activeElement as HTMLElement);
  if (!by || at < 0) return;
  e.preventDefault();
  const next = choices.at((at + by) % choices.length)!;
  next.focus();
  next.click();
}

/** The entries of a menu that show: one can be there for narrow windows only. */
export const menuEntries = (menu: HTMLElement): HTMLElement[] =>
  Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter((entry) => getComputedStyle(entry).display !== "none");

/** The arrow keys, Home and End in a menu (`role="menu"`) go along its entries. */
export function menuKeys(e: React.KeyboardEvent<HTMLElement>) {
  const entries = menuEntries(e.currentTarget);
  const at = entries.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[e.key];
  if (to === undefined || entries.length === 0) return;
  e.preventDefault();
  entries.at(to % entries.length)?.focus();
}
