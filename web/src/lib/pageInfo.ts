import type { Item } from "./items";
import { MAX_NAME_LENGTH, shortLink } from "./library";
import { isTracker } from "./pixels";
import { shallow } from "./shallow";

/** What a web page says about itself: its title, description and picture (Open Graph, else the page's own), as on Android. */
export interface PageInfo {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
}

const MAX_DESCRIPTION = 400;

/** Reads `html` of the page at `url`. Only https pictures are kept, and nothing longer than the library keeps (on Android a row that is too large can't be read back). */
export function parsePageInfo(html: string, url: string): PageInfo {
  const doc = new DOMParser().parseFromString(shallow(html), "text/html");
  const meta = (...names: string[]): string | null => {
    for (const name of names) {
      const value = doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content")?.trim();
      if (value) return value;
    }
    return null;
  };
  return {
    title: (meta("og:title", "twitter:title") ?? (doc.title.trim() || null))?.slice(0, MAX_NAME_LENGTH) ?? null,
    description: meta("og:description", "description", "twitter:description")?.slice(0, MAX_DESCRIPTION) ?? null,
    imageUrl: notTracker(shortLink(httpsAddress(shortLink(meta("og:image", "twitter:image")), url))),
  };
}

const notTracker = (address: string | null) => (address && isTracker(address) ? null : address);

function httpsAddress(address: string | null, base: string): string | null {
  try {
    const url = address ? new URL(address, base) : null;
    return url?.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Whether `describedBy` could add something to this item: it has no title of its own, description or picture yet. */
export const needsDescription = (item: Item): boolean => item.title === item.url || item.description.trim() === "" || item.imageUrl === null;

/** This item with what the page says about itself filled in where the item has nothing; what it has stays. */
export const describedBy = (item: Item, info: PageInfo): Item => ({
  ...item,
  title: item.title === item.url ? (info.title ?? item.title) : item.title,
  description: item.description.trim() ? item.description : (info.description ?? ""),
  imageUrl: item.imageUrl ?? info.imageUrl,
});
