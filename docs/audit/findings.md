# Findings

| id | area | title | sev | status | where |
|---|---|---|---|---|---|
| C-1 | security | Extension fetches any https URL (incl. IPs/intranet) with all of the browser's cookies, for links taken from feed items | Medium | CONFIRMED (code path) | extension/background.js:15-35; web/src/lib/app.ts:934, proxy.ts:28 |
| C-2 | security | Unsolicited shares: sender-controlled title/image/from-name go straight into the recipient's Saved; Android push fetches sender's image URL with no tap | Medium | CONFIRMED (code path) | worker/src/share.ts:150-200; web/src/lib/sharing.ts:39; app/.../push/PushNotifications.kt:150-172 |
| C-3 | security | Inbox flood evicts real shares; no per-account storage cap (rows, texts) | Low | SUSPECTED | worker/src/account.ts MAX_INBOX, writeItems/writeText |
| C-4 | security | Device key in WebSocket URL query | Low | CONFIRMED | worker/src/account.ts handleAccount (live), AccountClient.kt:311 |
| C-5 | security | Web Push endpoint is any public https host; worker POSTs a VAPID JWT to it | Low | CONFIRMED | worker/src/share.ts pushSet, push.ts poke |
| C-6 | deps | dompurify 3.4.17 has 2 advisories (SAFE_FOR_TEMPLATES only, not used) | Low | CONFIRMED | web/package.json |
| C-7 | parity | Android feed/page fetch has no private/IP/localhost host check, worker and extension differ too | Low | CONFIRMED | FeedDiscovery.kt:29 vs worker/src/index.ts checkTarget |
| C-8 | functional | Proxy cache key ignores Accept / Accept-Language (cacheEverything) | Low | SUSPECTED | worker/src/index.ts:122 |
| C-9 | functional | Android FeedFetcher has per-read timeout only (slow trickle never ends) | Low | SUSPECTED | FeedFetcher.kt:30-60 |
| C-10 | security | Newsletter feed/email GET has no rate limit; mail to random codes creates DOs | Low | SUSPECTED | worker/src/index.ts, newsletters.ts receiveEmail |

## C-1 Extension fetch scope (Medium)
What: the web app asks the extension for the article page of every opened feed item (articleText -> fetchViaProxy(url,true)). The link comes from the feed (attacker-controlled). background.js allows any https URL, `credentials: "include"`, follow redirects, no host filter (the worker refuses IPs/localhost/.local). So a hostile feed link causes a cookie-carrying GET to any site the user is signed in to (GET side effects, logout/unsubscribe links) or to https intranet/router hosts, and the page text is shown in the reader (and stored in the account via /account/texts). redirect:follow may also end on http.
Fix: in background.js refuse IP literals, localhost, *.local/*.internal, single-label hosts and redirects that leave https; consider sending cookies only after the user opts in per site (Android only sends cookies for sites signed in to).
The localhost:5173 trust in the extension is no longer true (manifest matches content.wim.to only). Note the worker's ALLOWED_ORIGINS still lists http://localhost:5173.

## C-2 Unsolicited shares (Medium)
What: any account owner who knows a recipient's address can send up to 500 items per share. takeInShared adds them to the library automatically (title, description, imageUrl, from.name all sender-chosen, name unverified). The Android push preview downloads the sender's `image` URL (Coil, any https) when the notification is built, zero-click, leaking IP/time to the sender and allowing "Name: PayPal" style impersonation; web/Android list views load the same image. Items are synced rows, growing the recipient's account. Probing addresses is already accepted; this is about content and fetches.
Fix: show shares in an inbox that needs accepting (or limit auto-add), do not fetch sender images before accepting (proxy or drop imageUrl in push), show the verified address next to the name, add per-sender/per-recipient limits and a block option.

## C-3
MAX_INBOX=200 drops oldest on each add, so a flood removes genuine shares. No cap on item rows or texts per account (only 120 req/min/IP). Fix: per-account row/byte quota, per-sender inbox limit.

## C-4
?key=<device key> appears in URLs (Cloudflare edge logs, proxies). Fix: short-lived ticket from an authenticated call, or Sec-WebSocket-Protocol.

## C-5
pushTargetOf only requires https and checkTarget; endpoint not restricted to known push services. Share notifications make the worker POST (blind) to a chosen public host with a VAPID JWT for that origin. Fix: allow-list fcm.googleapis.com, *.push.services.mozilla.com, *.notify.windows.com, web.push.apple.com.

## C-6 Bump dompurify >=3.4.19.
## C-7 Android allows https://192.168.x.x and localhost hosts; low impact (own device, own feeds, blind GET) but differs from worker.
## C-8 / C-9 / C-10 as in table: add Vary-like cache key or separate keys for kind=page; add total deadline in FeedFetcher; rate-limit by code/IP.

## Verified sound
- Account/sync IDOR: every external route derives account id and secret only from the device key, DO chosen by idFromName(accountId), `knows` checked for every route (read/write/items/texts/live/signout/delete/inbox/push/newsletters); internal routes not reachable (routeOf whitelist). Device secret stored as SHA-256 only; rows/docs/texts/inbox/push encrypted with AAD binding account+id+version.
- Sign-in links: HMAC token in URL fragment, 30 min, single use via directory DO, link origin from WEB_APP_ORIGIN (no Host injection); address-add conflicts return 409; deleted accounts release addresses.
- Share: sender address verified against directory; recipient deleted-account check.
- SSRF (worker): https/443 only, no credentials, IP literals (URL parser normalises hex/octal/decimal forms) and local suffixes refused, each redirect re-checked, size/type limits, Origin required so the proxy cannot be opened as a top-level page. DNS rebinding not testable here; Workers cannot reach private ranges.
- Instapaper forward: path regex allow-list (\d+ only), token never follows redirects, /instapaper/text needs a Content device key (#453).
- Newsletter page: CSP sandbox + default-src none; tokens HMAC, separate email token; feed token checked before touching the DO.
- Web XSS: DOMPurify then DOM post-processing; probe of 14 payloads (svg/mathml/mXSS/template/iframe srcdoc/javascript: links/data: img/form/meta/base/noscript) all neutralised (/tmp/xss/probe.test.ts). class/id forbidden so a hostile `data-player` attribute cannot match `a.embed[data-player]`. CSP script-src 'self', frame-ancestors none. Stored texts and shared items pass through sanitizeArticle on display.
- Extractor runs on DOMParser documents (inert); Android extractor WebView has blockNetworkLoads, no file access, shouldOverrideUrlLoading true.
- Android: exports limited to MainActivity, share aliases, AddFeedFromShare; services unexported; openLink allows http/https/mailto only; no FileProvider, no addJavascriptInterface; backup rules exclude tokens/cookies; minSdk 31 so data_extraction_rules apply; PendingIntent for custom tab is mutable but explicit.
- Account switch: web startEmpty and Android AccountSwitch clear library, Instapaper, recipients, texts and sign out the old device key.
- Instapaper OAuth state checked on web (sessionStorage) and Android (PENDING_STATE).
- Date parsing and sync row (de)serialisation match between web and Android; i18n complete in all languages; Playwright renders (320, 900, 2560 px, light/dark) show no overflow (docs/audit/screens).
- Git history: no key-like secrets found.
- Not checked: Android runtime behaviour (process death, rotation), ArticleBlocks/Compose rendering, real Cloudflare DNS behaviour, defuddle's index.full.js global-document use.

# Second audit, 2026-12-21 and 22

Four rounds, each fixed test-first where a test was possible, with a hostile review of rounds 1 to 3. What was
decided is in `docs/decisions.md` (2026-12-21 and 2026-12-22); the status of each point is in `report.md`.

# Full audit, 2026-12-22 and 23

The findings with their severity and status are in the first table of `report.md`; how each was decided is in `docs/decisions.md`.

# Full audit 4, 2026-12-23

| id | area | title | sev | status | where |
|---|---|---|---|---|---|
| D-1 | security | Any host's `/@name/id/embed` counted as a Mastodon embed and loaded with scripts on opening the article | High | FIXED (loads after a tap) | web/src/lib/embeds.ts, embedPlayer.ts; app/.../feed/Embeds.kt, ui/reader/ArticleBlocksView.kt |
| D-2 | functional | Expired read marks were deleted from the account by any device's clock, turning articles unread elsewhere | Medium | FIXED | web/src/lib/syncRows.ts; app/.../sync/ItemSync.kt |
| D-3 | functional | Inbox message taken in again when `inbox/done` failed, bringing back a removed article | Medium | FIXED | web/src/lib/app.ts takeInShared; app/.../data/Sharing.kt TakenIn, sync/SyncManager.kt |
| D-4 | functional | Android: uncaught exception ended the sync collectors; `rows.getValue` on a twin listed twice | Medium | FIXED | app/.../sync/SyncManager.kt, services/ServiceManager.kt, services/ServiceSync.kt |
| D-5 | functional | Android: `readThisVisit` in saved state without a bound | Medium | FIXED | app/.../ui/ReadThisVisit.kt |
| D-6 | security | Unasked sign-in link signs an empty device in silently | Medium | PROPOSAL | web/src/lib/app.ts finishEmailLink; app/.../sync/AccountSwitch.kt question |
| D-7 | parity | Deletion at Instapaper: like, tags and folder differed | Low | FIXED | web/src/lib/serviceSync.ts; app/.../services/ServiceSync.kt |
| D-8 | functional | Instapaper paging without an end when a page repeats | Low | SUSPECTED, guarded | instapaperSync.ts; InstapaperReadingList.kt |
| D-9 | functional | `$` in names through `String.replace`; hero picture twice with `&` | Low | FIXED | web/src (replace calls), web/src/lib/sanitize.ts showsPicture |
| D-10 | ci | Fork branch named `claude/` skipped checks | Low | FIXED | .github/workflows/ci.yml |
