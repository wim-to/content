/**
 * This browser's open tabs share one stored library, one sync base and one account. What must not
 * run in two of them at once runs under a named Web Lock (an older browser without it: at once).
 */
export function locked<T>(name: string, run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : (navigator.locks as LockManager | undefined);
  return locks ? (locks.request(name, run) as Promise<T>) : run();
}

/** What a tab tells the others: it stored the library or a setting, or another account is coming in (leaving) or in (changed). */
export type TabMessage = "library" | "settings" | "leaving" | "changed";
