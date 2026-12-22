/**
 * Keeps an article's highlights the same in Content and a service (#164), when the user turned that
 * on, as the Android app's services/HighlightCopy.kt does. Both ways: a highlight made in the
 * service's own apps comes into Content (placed by its passage and which occurrence it is), one
 * deleted there is deleted here, and a note changed there comes in; Content's go there. One with the
 * same passage on both sides is the same highlight (another device may have sent it). A note changed
 * here is sent as a new highlight, since a service can't edit one, and only then is the old one
 * deleted, so the passage never goes missing there; a highlight deleted here is deleted there. A plan's limit keeps the highlight in Content, marked as not
 * copied, and it is tried again a day later.
 */

import { fold } from "./anchors";
import { bothNotes, changeItem, itemOf, type Highlight } from "./items";
import { isLinked, problemOf, Refusals, ServiceSyncError, type HighlightLink, type Keeper } from "./serviceSync";

export { linksInStep, type HighlightLink } from "./serviceSync";

/** A highlight as the service has it: which occurrence (from 0), and when it was made (milliseconds). */
export interface RemoteHighlight {
  remoteId: string;
  text: string;
  note: string;
  position?: number;
  createdAt?: number;
}

/** A service that keeps copies of highlights. addHighlight throws a ServiceSyncError "limit" when the plan allows no more. */
export interface HighlightService {
  highlights(remoteId: string): Promise<RemoteHighlight[]>;
  addHighlight(remoteId: string, text: string, note: string, position: number): Promise<RemoteHighlight>;
  removeHighlight(highlightId: string): Promise<void>;
}

/** A highlight refused for a plan's limit is tried again after this long. */
export const RETRY_MS = 24 * 60 * 60 * 1000;

/** Before the service's id: the link of a copy there whose highlight has a newer one, to be deleted. */
const REPLACED = "replaced:";

/** Either way, as the device that wrote it may have had a clock that was far ahead. */
const waits = (link: HighlightLink, now: number) => link.refusedAt !== null && Math.abs(now - link.refusedAt) < RETRY_MS;

/** Whether an article's highlights need sending: one new, with a changed note, deleted here, or due for a retry. */
export function pendingCopy(highlights: Highlight[], links: Record<string, HighlightLink>, now: number): boolean {
  const ids = new Set(highlights.map((h) => h.id));
  if (Object.entries(links).some(([id, link]) => !ids.has(id) && link.remoteId !== null)) return true;
  return highlights.some((h) => {
    const link = links[h.id];
    if (!link) return true;
    return (link.remoteId === null || link.note !== h.note) && !waits(link, now);
  });
}

export interface Synced {
  highlights: Highlight[];
  links: Record<string, HighlightLink>;
  /** Why it stopped early, or null when it got through. */
  problem: string | null;
}

/** Where the outcome of a sync is kept while it goes on (copyHighlights). */
export interface HighlightSteps {
  /** Takes in what the service has (takeInHighlights), and gives the highlights and links to go on with. */
  take: (remote: RemoteHighlight[]) => Promise<{ highlights: Highlight[]; links: Record<string, HighlightLink> }>;
  /** Before each call, and with the links after it. */
  step: (links: Record<string, HighlightLink>) => Promise<void>;
}

/**
 * Syncs the highlights of the article remoteId at the service: what changed there comes in, then
 * what changed here goes there. Without look, an article with nothing to send costs no call.
 */
export async function syncHighlights(
  service: HighlightService,
  serviceId: string,
  remoteId: string,
  highlights: Highlight[],
  links: Record<string, HighlightLink>,
  now: number,
  look = false,
  steps: HighlightSteps = { take: async (remote) => takeInHighlights(serviceId, highlights, links, remote), step: async () => undefined },
): Promise<Synced> {
  if (!look && !pendingCopy(highlights, links, now)) return { highlights, links, problem: null };
  let remote: RemoteHighlight[];
  try {
    remote = await service.highlights(remoteId);
  } catch (e) {
    if (e instanceof ServiceSyncError) return { highlights, links, problem: e.problem };
    throw e;
  }
  const taken = await steps.take(remote);
  return pushHighlights(service, remoteId, taken.highlights, taken.links, now, steps.step);
}

/**
 * Syncs the highlights of each article in step with the service (#164), those with something to send
 * and those in [look]. It stops at the first problem that isn't about one article only, and gives back
 * what went wrong; the rest goes next time.
 */
export async function copyHighlights(service: HighlightService, serviceId: string, keeper: Keeper, now: number, look: { has(key: string): boolean }): Promise<string | null> {
  const refusals = new Refusals();
  try {
    for (const [key, row] of Object.entries(keeper.notes.rows)) {
      const item = itemOf(keeper.current(), key);
      if (!isLinked(row) || !item?.readingList) continue;
      const own = keeper.notes.links[key] ?? {};
      if (!look.has(key) && !pendingCopy(item.highlights, own, now)) continue;
      await keeper.tick();
      const synced = await syncHighlights(service, serviceId, row.remoteId, item.highlights, own, now, true, {
        take: async (remote) => {
          const lib = await keeper.take((lib, notes) => {
            const have = itemOf(lib, key);
            if (!have?.readingList || !notes.rows[key]) return lib;
            const taken = takeInHighlights(serviceId, have.highlights, notes.links[key] ?? {}, remote);
            notes.links[key] = taken.links;
            const same = JSON.stringify(taken.highlights) === JSON.stringify(have.highlights);
            return same ? lib : changeItem(lib, key, (i) => ({ ...i, highlights: taken.highlights }));
          });
          const now = itemOf(lib, key);
          // Taken out of Saved meanwhile: nothing goes there for it (the article itself is removed there).
          if (!now?.readingList || !keeper.notes.rows[key]) throw new ServiceSyncError(GONE);
          return { highlights: now.highlights, links: keeper.notes.links[key] ?? {} };
        },
        step: async (links) => {
          keeper.note((notes) => void (notes.links[key] = links));
          await keeper.tick();
        },
      }).catch((e: unknown) => {
        if (e instanceof ServiceSyncError && e.problem === GONE) return null;
        throw e;
      });
      if (synced) keeper.note((notes) => void (notes.links[key] = synced.links));
      if (synced?.problem && !refusals.passes(synced.problem)) return synced.problem;
      if (synced && !synced.problem) refusals.worked();
    }
    return refusals.problem;
  } catch (e) {
    return problemOf(e);
  }
}

const GONE = "gone";

/**
 * The article's highlights and links after taking in what the service has: one deleted there goes
 * here too, a note changed there (and not here) comes in, one with the same passage as a highlight
 * here is linked to it, and the rest become Content's.
 */
export function takeInHighlights(
  serviceId: string,
  highlights: Highlight[],
  links: Record<string, HighlightLink>,
  remote: RemoteHighlight[],
): { highlights: Highlight[]; links: Record<string, HighlightLink> } {
  const byId = new Map(remote.map((r) => [r.remoteId, r]));
  const out: Record<string, HighlightLink> = { ...links };
  // A changed note that got there, while the page closed before that was written down: that copy is
  // the highlight now, and the one with the old note goes.
  for (const h of highlights) {
    const link = out[h.id];
    if (!link?.remoteId || link.note === h.note || !byId.has(link.remoteId)) continue;
    const newer = remote.find((r) => !Object.values(out).some((l) => l.remoteId === r.remoteId) && fold(r.text) === fold(h.quote) && (r.position ?? 0) === h.occurrence && r.note.trim() === h.note.trim());
    if (!newer) continue;
    out[REPLACED + link.remoteId] = { ...link, refusedAt: null };
    out[h.id] = { remoteId: newer.remoteId, note: h.note, refusedAt: null };
  }
  // Sent again under a new id, by another device whose note changed (pushHighlights): the same
  // passage, so the same highlight, not one that was deleted.
  const taken = new Set(Object.values(out).flatMap((l) => (l.remoteId ? [l.remoteId] : [])));
  for (const h of highlights) {
    const link = out[h.id];
    if (!link?.remoteId || byId.has(link.remoteId)) continue;
    const again = remote.filter((r) => !taken.has(r.remoteId) && fold(r.text) === fold(h.quote));
    const match = again.find((r) => (r.position ?? 0) === h.occurrence) ?? again[0];
    if (!match) continue;
    taken.add(match.remoteId);
    // Its note came here through the account already: nothing to send again.
    out[h.id] = { ...link, remoteId: match.remoteId, note: match.note.trim() === h.note.trim() ? h.note : link.note };
  }
  // Deleted there: deleted here too. Not one whose note changed here or on another device since: the
  // changed note is sent as a new highlight, the old one deleted first, so it is gone there without
  // anyone deleting it. It stays, and is sent (again).
  const gone = new Set(Object.entries(out).flatMap(([id, l]) => (l.remoteId !== null && !byId.has(l.remoteId) ? [id] : [])));
  for (const id of gone) delete out[id];
  const result = highlights
    .filter((h) => !gone.has(h.id) || h.note !== links[h.id].note)
    .map((h) => {
      const link = out[h.id];
      const there = link?.remoteId ? byId.get(link.remoteId) : undefined;
      // A note changed there and not here comes in.
      if (link && there && there.note.trim() !== link.note && h.note === link.note) {
        out[h.id] = { ...link, note: there.note.trim() };
        return { ...h, note: there.note.trim() };
      }
      return h;
    });
  const linked = new Set(Object.values(out).flatMap((l) => (l.remoteId ? [l.remoteId] : [])));
  const unlinked = (r: RemoteHighlight, exact: boolean) =>
    result.findIndex((h) => !out[h.id]?.remoteId && fold(h.quote) === fold(r.text) && (!exact || h.occurrence === (r.position ?? 0)));
  // The ones at exactly the same place first: the same words can be marked in several places.
  const exact = remote.filter((r) => unlinked(r, true) >= 0);
  for (const r of [...exact, ...remote.filter((r) => !exact.includes(r))]) {
    if (linked.has(r.remoteId) || !r.text.trim()) continue;
    const text = fold(r.text);
    const same = unlinked(r, true);
    const index = same >= 0 ? same : unlinked(r, false);
    if (index >= 0) {
      // The same passage: the same highlight, with the notes of both.
      const h = result[index];
      result[index] = { ...h, note: bothNotes(h.note, r.note.trim()) };
      out[h.id] = { remoteId: r.remoteId, note: r.note.trim(), refusedAt: null };
    } else if (!result.some((h) => out[h.id]?.remoteId && fold(h.quote) === text && h.occurrence === (r.position ?? 0))) {
      // Not a second copy of one here already (two devices sent it at the same moment): it stays there.
      const id = `${serviceId}-${r.remoteId}`;
      result.push({ id, quote: r.text.trim(), prefix: "", suffix: "", occurrence: r.position ?? 0, note: r.note.trim(), createdAt: r.createdAt ?? 0 });
      out[id] = { remoteId: r.remoteId, note: r.note.trim(), refusedAt: null };
    }
    linked.add(r.remoteId);
  }
  return { highlights: result, links: out };
}

/** Sends what changed here: new ones made there, changed notes made again, deleted ones deleted there. */
async function pushHighlights(
  service: HighlightService,
  remoteId: string,
  highlights: Highlight[],
  links: Record<string, HighlightLink>,
  now: number,
  step: HighlightSteps["step"],
): Promise<Synced> {
  const out: Record<string, HighlightLink> = { ...links };
  try {
    const ids = new Set(highlights.map((h) => h.id));
    const drop = async (id: string, copy: string | null) => {
      await step({ ...out });
      if (copy !== null) await service.removeHighlight(copy);
      delete out[id];
    };
    for (const [id, link] of Object.entries(links)) if (!ids.has(id)) await drop(id, link.remoteId);
    let limitReached = false;
    for (const h of [...highlights].sort((a, b) => a.createdAt - b.createdAt)) {
      const link: HighlightLink | undefined = out[h.id];
      if (link?.remoteId && link.note === h.note) continue;
      if (link && link.refusedAt !== null && (limitReached || waits(link, now))) continue;
      // Refused: an older copy there stays, with its note.
      const refused = { remoteId: link?.remoteId ?? null, note: link?.remoteId ? link.note : h.note, refusedAt: now };
      if (limitReached) {
        out[h.id] = refused;
        continue;
      }
      await step({ ...out });
      try {
        const made = await service.addHighlight(remoteId, h.quote, h.note, h.occurrence);
        // A changed note: the service can't edit one, so the old copy goes now that the new one is there.
        const old = link?.remoteId && link.remoteId !== made.remoteId ? link.remoteId : null;
        if (old) out[REPLACED + old] = { ...link!, refusedAt: null };
        out[h.id] = { remoteId: made.remoteId, note: h.note, refusedAt: null };
        if (old) await drop(REPLACED + old, old);
      } catch (e) {
        // This one passage: the others go on, and it is tried again a day later.
        const invalid = e instanceof ServiceSyncError && e.problem === "invalid";
        if (!invalid && !(e instanceof ServiceSyncError && e.problem === "limit")) throw e;
        limitReached ||= !invalid;
        out[h.id] = refused;
      }
    }
  } catch (e) {
    if (e instanceof ServiceSyncError) return { highlights, links: out, problem: e.problem };
    throw e;
  }
  return { highlights, links: out, problem: null };
}

/** The highlights the service refused (shown as "Not in Instapaper"). */
export function notCopied(links: Record<string, HighlightLink> | undefined): Set<string> {
  return new Set(Object.entries(links ?? {}).flatMap(([id, l]) => (l.remoteId === null && l.refusedAt !== null ? [id] : [])));
}
