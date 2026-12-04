/**
 * Where each place's list was scrolled to (Feeds, Saved, the Inbox), so going to another one and
 * back shows the same spot, as on Android. A place remembers one list: another feed, topic or
 * Saved filter starts at the top, and so does the first visit.
 */
export class ListPlaces {
  private places = new Map<string, { list: string; top: number }>();

  /** The list's place in [place] while it scrolls. */
  keep(place: string, list: string, top: number) {
    this.places.set(place, { list, top });
  }

  /** Where [list] was in [place], or the top if another list was shown there last. */
  top(place: string, list: string): number {
    const kept = this.places.get(place);
    return kept && kept.list === list ? kept.top : 0;
  }
}

/** The places of this visit to the app. */
export const listPlaces = new ListPlaces();
