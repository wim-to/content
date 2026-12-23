// Not in index.ts: a Worker's main file may only export handlers, and `wrangler dev` refuses to start with more.

/**
 * Who a limit per internet address counts for. One connection has 2^64 IPv6 addresses, so of those the first
 * half counts, or it could use another one for every request.
 */
export function clientOf(request: Request): string {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [start = "", end] = ip.toLowerCase().split("::");
  const first = start ? start.split(":") : [];
  const last = end ? end.split(":") : [];
  const groups = end === undefined ? first : [...first, ...Array<string>(Math.max(0, 8 - first.length - last.length)).fill("0"), ...last];
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** The largest feed or page passed on. */
export const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Names Reader honestly, in the form browsers use ("Mozilla/5.0 (compatible; …)"), because some
 * sites refuse any request whose name doesn't start like a browser's.
 */
export const USER_AGENT = "Mozilla/5.0 (compatible; Reader/web; +https://github.com/wimvdon/reader)";
