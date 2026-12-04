import { type RefObject, useLayoutEffect } from "react";
import { listPlaces } from "@/lib/listPlaces";

/**
 * Scrolls [ref]'s list to where it was in [place] (Feeds, Saved, the Inbox) when it shows again,
 * and keeps its place while it scrolls; another [list] in that place starts at the top.
 */
export function useListPlace(ref: RefObject<HTMLElement | null>, place: string, list: string) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.scrollTop = listPlaces.top(place, list);
    const keep = () => listPlaces.keep(place, list, element.scrollTop);
    element.addEventListener("scroll", keep, { passive: true });
    return () => element.removeEventListener("scroll", keep);
  }, [ref, place, list]);
}
