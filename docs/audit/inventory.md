# Inventory

## Worker endpoints (worker/src) and guard
- GET /?url=&kind=page : Origin must be in ALLOWED_ORIGINS (incl. http://localhost:5173), IP rate limit LIMITER 120/min, checkTarget (https, 443, no IP/localhost/.local/.internal, redirects re-checked, 10 MB, type allow-list). No auth (decided: proxy).
- /instapaper/token (code exchange), /instapaper/api/* (allow-listed routes, user's Instapaper bearer; Origin required), /instapaper/text (Bearer + X-Content-Key device key via DO `knows`).
- /account/email/{start,add,finish}: LIMITER, MAIL_LIMITER, per-address DO pacing; add needs device key; finish needs HMAC token.
- /account/sync GET/PUT, /items GET/POST, /texts GET/POST, /live (WS, ?key=), /signout, DELETE /account, /newsletters GET/POST/DELETE, /newsletters/new: device key "<32hex>.<43 b64url>", account id selects DO (idFromName), secret hash checked in DO `knows`.
- /account/share, /share/check, /inbox, /inbox/done, /profile, /push, /push/key: device key; sender email must map to sender's account.
- /newsletters/<code>/<token>[/<id>] feed, /e/<id>/<emailtoken> page, POST .../unsubscribe: HMAC tokens; no origin/rate limit on GET. Email Routing `email` handler: any code.
- DO internal routes (device, inboxAdd, push*, email*, holds, nl*) reachable only via stubs; routeOf whitelists external ones.

## Storage (Durable Object per account, encrypted AES-GCM with HKDF from ACCOUNT_KEY, AAD binds account/id/version)
devices (hash of secret), document, itemsVersion, r:<id>, v:<ver>:<id> rows, t:<id> texts, i: inbox, p:<devicehash> push targets, newsletters list, owner/account/used/mailed (directory DOs email:<hmac>, push:<hmac>), newsletter:<code> inboxes (emails m:*).
Web: IndexedDB rss-reader (kv incl. "account" device key plaintext, instapaper token, library, articles, items, syncRows). Android: DataStores settings, account (key), instapaper, site_signins (cookies), sync-base.json, Room library DB; backup excludes account, instapaper, site_signins, sync-base.json, app_webview.

## Env/secrets
ALLOWED_ORIGINS, INSTAPAPER_CLIENT_ID/_REDIRECT_URI/_CLIENT_SECRET, INSTAPARSER_API_KEY, ACCOUNT_KEY, RESEND_API_KEY, EMAIL_FROM, WEB_APP_ORIGIN, VAPID_PUBLIC/PRIVATE_KEY, FCM_SERVICE_ACCOUNT, NEWSLETTER_ADDRESS, LIMITER, MAIL_LIMITER, ACCOUNTS.

## Outbound hosts
Worker: arbitrary public https (feeds, unsubscribe POST, web-push endpoints), www.instapaper.com, api.resend.com, api.gravatar.com, oauth2.googleapis.com, fcm.googleapis.com. Web: content-worker.wim.to (CSP connect-src), any https for img/media/frames. Android: feeds/pages directly, content-worker.wim.to, Instapaper, Coil images, Firebase. Extension: any https (host_permissions <all_urls>).

## Screens
Web: App.tsx single page (Feed, Saved, Settings, article view, dialogs, sign-in /signin#token, /instapaper/callback, ?save=, ?open=shared). Android: MainActivity (exported, App Links /signin, /instapaper/callback), SaveFromTabActivity (unexported; aliases ShareActivity/SendActivity exported for SEND text/plain), AddFeedFromShareActivity (exported), SharedMessagingService (unexported). Compose navigation in ui/Navigation.kt. Extension: popup, context menu, bridge.js on content.wim.to only.
