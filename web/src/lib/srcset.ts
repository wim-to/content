/**
 * A picture's `srcset` ("a.jpg 400w, b.jpg 800w") as its candidates, read the way browsers do: an
 * address runs until a space, so the commas inside it stay (Substack's and other image servers'
 * addresses hold them, as in `…/w_424,c_limit,f_auto/…`); a comma after an address or its
 * descriptor ends the candidate. The same as the Android app's `ArticleBlocks.srcsetCandidates`.
 */
export interface SrcsetCandidate {
  url: string;
  /** "400w", "2x", or "" without one. */
  descriptor: string;
}

export function parseSrcset(srcset: string | null | undefined): SrcsetCandidate[] {
  const out: SrcsetCandidate[] = [];
  if (!srcset) return out;
  let i = 0;
  const n = srcset.length;
  const space = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
  while (i < n) {
    while (i < n && (space(srcset[i]) || srcset[i] === ",")) i++;
    if (i >= n) break;
    let end = i;
    while (end < n && !space(srcset[end])) end++;
    let url = srcset.slice(i, end);
    i = end;
    let descriptor = "";
    if (url.endsWith(",")) {
      let last = url.length;
      while (last > 0 && url[last - 1] === ",") last--;
      url = url.slice(0, last);
    } else {
      // The descriptors, up to the comma that ends the candidate (none inside parentheses).
      let depth = 0;
      const start = i;
      while (i < n && (srcset[i] !== "," || depth > 0)) {
        if (srcset[i] === "(") depth++;
        else if (srcset[i] === ")") depth = Math.max(0, depth - 1);
        i++;
      }
      descriptor = srcset.slice(start, i).trim();
    }
    if (url) out.push({ url, descriptor });
  }
  return out;
}

/** The candidate's size for picking the largest: the number of "800w" or "2x", 1 without one. */
export function candidateSize(c: SrcsetCandidate): number {
  return Number.parseFloat(c.descriptor) || 1;
}

/** The address of the widest picture in a srcset ("a.jpg 400w, b.jpg 800w"), or null. */
export function largestFromSrcset(srcset: string | null): string | null {
  let best: SrcsetCandidate | null = null;
  for (const c of parseSrcset(srcset)) if (!best || candidateSize(c) > candidateSize(best)) best = c;
  return best?.url ?? null;
}

/**
 * An `<img>`'s picture: the largest version, also where a page only loads it once you scroll to it. The first
 * of its addresses that [usable] makes something of: such a page writes a placeholder in the others.
 */
export function chosenSource(img: Element, usable: (address: string) => string | null): string | null {
  const addresses = [
    () => largestFromSrcset(img.getAttribute("srcset")),
    () => largestFromSrcset(img.getAttribute("data-srcset")),
    () => img.getAttribute("data-src"),
    () => img.getAttribute("data-lazy-src"),
    () => img.getAttribute("src"),
  ];
  for (const address of addresses) {
    const written = address();
    const url = written?.trim() ? usable(written) : null;
    if (url) return url;
  }
  return null;
}

/** A `srcset` up to this long is quick to read however it is written. */
const SHORT_SRCSET = 1_000;

/** So much is left of a longer one at most; that of an article with twenty versions is about half of this. */
const LONGEST_SRCSET = 10_000;

/**
 * A `srcset` for the article finder, which takes quadratic time on an address without a size after it: half a
 * minute for a picture of 200 KB written into the page itself (`data:`). Without those, every address with a size, and
 * of a very long one only the largest version. Null when nothing is left.
 */
export function shortSrcset(srcset: string): string | null {
  // With a comma it is written anew: Defuddle splits an address with commas in it.
  if (srcset.length <= SHORT_SRCSET && !/data:|,/i.test(srcset)) return srcset;
  const kept = parseSrcset(srcset).filter((c) => !/^data:/i.test(c.url) && c.url.length <= LONGEST_SRCSET && c.descriptor.length <= 20);
  const written = kept.map((c) => `${c.url} ${c.descriptor || "1x"}`).join(", ");
  if (written.length <= LONGEST_SRCSET) return written || null;
  const best = kept.reduce((a, b) => (candidateSize(b) > candidateSize(a) ? b : a));
  return `${best.url} ${best.descriptor || "1x"}`;
}
