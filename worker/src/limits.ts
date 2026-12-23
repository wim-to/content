// Not in index.ts: a Worker's main file may only export handlers, and `wrangler dev` refuses to start with more.

/** The largest feed or page passed on. */
export const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Names Reader honestly, in the form browsers use ("Mozilla/5.0 (compatible; …)"), because some
 * sites refuse any request whose name doesn't start like a browser's.
 */
export const USER_AGENT = "Mozilla/5.0 (compatible; Reader/web; +https://github.com/wimvdon/reader)";
