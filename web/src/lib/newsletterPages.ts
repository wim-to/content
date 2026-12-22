import type { ParsedFeed } from "./feedParser";
import { isNewsletterFeed } from "./newsletterAddresses";

/** The feed loader keeps at most 100 emails per address; a page holds at least one, usually 50. */
const MAX_PAGES = 100;

/**
 * A newsletter address's feed comes a page at a time (docs/newsletters.md): the feed loader keeps
 * more emails than fit in one download. Reads `first` on, page after page, until one ends with an
 * email that is in `known` (everything older was read before) or there are no more. Any other feed
 * stays as it is. When a page can't be read the whole feed fails: half of it would make the rest
 * look read before. The same as the Android app's NewsletterPages.kt.
 */
export async function readOn(feedUrl: string, first: ParsedFeed, known: ReadonlySet<string>, load: (url: string) => Promise<ParsedFeed>): Promise<ParsedFeed> {
  if (!isNewsletterFeed(feedUrl)) return first;
  const start = `${feedUrl.trim().replace(/\/+$/, "")}?before=`;
  const items = [...first.items];
  let page = first;
  for (let i = 0; i < MAX_PAGES; i++) {
    const last = page.items.at(-1);
    if (!page.nextUrl?.startsWith(start) || !last || known.has(last.id)) break;
    page = await load(page.nextUrl);
    items.push(...page.items);
  }
  return { ...first, items };
}
