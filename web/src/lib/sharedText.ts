/**
 * One text per saved article, shared by every device (docs/account.md, "Stored texts"), the same
 * as the Android app's data/SharedText.kt: highlights then find their passage in the same text on
 * the phone, on the web and later elsewhere. The first device to extract the article stores it in
 * the Reader account; every other one takes that, and when two extract it at the same moment, the
 * one stored first wins for both.
 */

/**
 * The text to show for an article: for a saved one, the account's (`stored`) when it has one, else
 * this device's extraction (`extract`), stored for the others (`store` gives back the one that won);
 * otherwise just this device's. Null when there is none at all. A failed account call (offline,
 * signed out) counts as no stored text: the device's own is shown.
 */
export async function resolveText(
  saved: boolean,
  stored: () => Promise<string | null>,
  extract: () => Promise<string | null>,
  store: (html: string) => Promise<string | null>,
): Promise<string | null> {
  if (saved) {
    const known = await stored().catch(() => null);
    if (known) return known;
  }
  const own = await extract();
  if (own === null || !saved) return own;
  return (await store(own).catch(() => null)) ?? own;
}

/**
 * After this browser loaded a saved article with the user's own sign-ins (the extension, #467,
 * #468): when `own` has clearly more text than the account's (a paywall's preview another device
 * stored), it replaces that one (`replace`, true when the account took it), so every device and
 * Instapaper get the whole article. False when nothing changed, also offline. As the Android app's
 * `SharedText.upgrade`.
 */
export async function upgradeText(own: string, stored: () => Promise<string | null>, replace: (html: string) => Promise<boolean>): Promise<boolean> {
  let known: string | null;
  try {
    known = await stored();
  } catch {
    return false;
  }
  if (!isFuller(own, known)) return false;
  return replace(own).catch(() => false);
}

/**
 * Whether `html` has clearly more text than `stored`: at least a fifth more, and 200 characters
 * (another extraction of the same page differs a little). The feed loader keeps to the same rule
 * (worker/src/account.ts), so no device swaps a text for a shorter one.
 */
export function isFuller(html: string, stored: string | null): boolean {
  if (stored === null) return true;
  const plain = (text: string) => text.replace(/<[^>]*>/g, " ").replace(/&[#a-zA-Z0-9]+;/g, " ").replace(/\s+/g, " ").trim().length;
  return plain(html) >= plain(stored) * 1.2 + 200;
}
