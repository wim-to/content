# Content account

Signing in with an emailed link (#166, Settings › Account) signs in to the user's **Content
account**: the feed loader (`worker/`, on Cloudflare) keeps the user's feeds, folders, read articles,
Saved and settings there, so every device and the web app show the same. There is no password: the
emailed link confirms who the user is. Instapaper is only a connected service (#215, #251): it opens
no account.

## Signing in with an email link (#166)

1. Settings › Account: type the address, tap **Email me a sign-in link**. The app calls
   `POST /account/email/start` (`worker/src/email.ts`), which emails a link through Resend:
   `https://content.wim.to/signin#token=…`. Always `204`, whether or not the
   address has an account. `429` when too many were asked for: 5 a minute from one IP address, and
   one a minute and five an hour for one address, whoever asks.
2. The token is signed with a key derived from `ACCOUNT_KEY` and holds the address, when it ends (30
   minutes) and a random id. Nothing is stored until it is used.
3. Opening the link: on Android the App Link opens the app (`/signin` next to the Instapaper
   callback in `AndroidManifest.xml`; a debug build opens the web app instead), on the web the page
   reads the token. Both call `POST /account/email/finish {"token"}` and get `{"key", "email"}`. A
   link works once (`410` after), on the device or browser it is opened on.
4. Which account an address opens lives in its own Durable Object, named after an HMAC of the address:
   the account id (set the first time) and the used link ids. The address itself is not stored.
   A new address gets a new account (its id derived from that HMAC).
5. **Adding an address:** Settings › Account › Add an email address calls `POST
   /account/email/add` with the device key; the emailed link adds the address to that account
   (`{"email"}`), so either address opens the same library. An address that already opens another
   account is refused (`409`), unless that account was deleted (it holds nothing): then the address
   moves to this account. Such a link only works where that account is signed in: `finish` needs its
   device key, else `403`, and the link stays unused (2026-12-21). Otherwise anyone signed in could
   have the link sent to someone else, who by opening it would from then on sign in to the sender's
   account.
6. **A link nobody asked for here** (it was asked for on another device, or by someone else) always asks
   first, "Sign in as …?", also on an empty device: what is added there later would go to that account too
   (2026-12-23). The question says what would go along (feeds, saved articles, a connected Instapaper,
   hidden words, people shared with), or that only what you add from now on does. Signing in to another
   account than the one here also always asks when it replaces a library on this device
   (`AccountSwitch.question`, web `SignInQuestion.tsx`). Cancel signs in nowhere. The question comes back
   when the app or page was closed before the answer, as the link itself works only once.

The account key lives in its own file (`sync/ContentAccount.kt`, DataStore `account`; web:
IndexedDB `account`), apart from the Instapaper sign-in: disconnecting Instapaper doesn't sign out,
and signing out keeps Instapaper connected. The picture next to the address comes from Gravatar (`sync/Gravatar.kt`, `gravatarUrl` in
`web/src/lib/account.ts`).

## Device keys

Each sign-in gives the device a new **device key** (`<account id>.<random secret>`); the feed
loader keeps only a SHA-256 hash of the secret. The device keeps the key in its own file (Android:
the `account` DataStore file, left out of backups; web: IndexedDB) and sends it with every call.
Accounts opened with Instapaper before #166 keep their id (derived from the Instapaper user id and
the `ACCOUNT_KEY` secret); since #251 signing in with Instapaper no longer hands out keys.

Each account is one Cloudflare Durable Object (`Account` in `worker/src/account.ts`) with its own
small storage: the device keys, one sync document and the item rows (`docs/sync.md`).

| Call | What it does |
|---|---|
| `GET /account/sync` | The document and its version (`{"version": n, "data": {...} \| null}`); `304` when `If-None-Match: "n"` is still the latest |
| `PUT /account/sync` | `{"baseVersion": n, "data": {...}}`: saved as version n + 1, or `409` with the current version and document when another device saved first |
| `GET /account/items?since=n` | The item rows changed after items version n: `{"version": m, "rows": [{"key", "version", "data"}], "more": bool}`, at most 500 rows per page; ask again with `since=m` while `more` |
| `GET /account/texts?key=…` | The stored text of a saved item (`{"html"}`), or `404` when none is stored |
| `POST /account/texts` | `{"key", "html"}` (HTML up to 1 MB): stored when the item has no text yet (`201`); one already stored wins and comes back (`200`). With `"replace": true` (a device that loaded the article with a site's sign-in, #467, #468) it replaces the stored text when it has clearly more text (`isFuller`: a fifth more and 200 characters) (`201`). With `"whole": true` (a saved newsletter's own email) it replaces any text that has less in it |
| `POST /account/items` | `{"rows": [{"key", "baseVersion", "data"}]}` (at most 500): each row is saved when its stored version is still `baseVersion` (0 for new), all with one new items version; the others come back in `conflicts` with what is stored now: `{"version", "saved": [{"key", "version"}], "conflicts": [...], "refused": [key, ...]}`; `refused` names rows that are too large (key over 2,048 characters, data over 64 KB), which are not saved. With `"together": true` all rows are saved or, when one conflicts, none; with `"quiet": true` the other devices aren't told at once (rows about Instapaper only) |
| `POST /account/turn` | This device's turn to sync with Instapaper, for 90 seconds (`docs/sync.md`): `{"granted", "wait", "items"}`, `wait` the milliseconds another device can still have it, `items` the items version; `{"release": true}` gives it back |
| `GET /account/live?key=…` | A WebSocket that sends `{"version": n, "items": m}` whenever a device saves (and once right after connecting), with `"inbox": true` when something was shared with the account. Closed with code 4401 when the device is signed out |
| `POST /account/share/check` | `{"email"}`: `{"exists"}`, whether that address has a Content account (#167) |
| `POST /account/share` | `{"to", "from": {"email", "name"}, "items": [...], "message"?}`: into that account's inbox (your own too: every device of it is notified); one article at a time since #251 (no more tags); the apps send no `message` since #246; `429` when that inbox is full (4 MB; from one sender 50 articles or 1 MB), `404` without an account there, `403` when `from` isn't this account's address |
| `GET /account/inbox` | What others shared with this account: `{"messages": [...]}` |
| `POST /account/inbox/done` | `{"ids"}`: taken in, so they leave the inbox |
| `GET /account/push/key` | `{"publicKey"}`: the VAPID public key for Web Push (#235), or `404` when notifications aren't set up |
| `PUT /account/push` | `{"kind": "web", "endpoint"}` (a browser) or `{"kind": "fcm", "token"}` (the Android app's Firebase token): where this device gets a notification when something is shared with the account (one per device, encrypted, forgotten on sign-out); `DELETE` takes it back. Sharing then pokes every device's address with an empty, VAPID-signed Web Push message and forgets addresses the push service says are gone |
| `POST /account/profile` | `{"email"}`: `{"name"}`, the name on that address's Gravatar profile, or `""` (#234). The feed loader asks Gravatar (`api.gravatar.com/v3/profiles/<SHA-256 of the address>`); sharing also fills in the sender's name this way when the device sent none |
| `POST /account/signout` | Forgets this device's key |
| `POST /account/signout-others` | Forgets every other device's key (Settings › Account › Sign out other devices), with their push addresses and live connections |
| `DELETE /account` | Deletes the document and every device key |

All calls send the key as `Authorization: Bearer <key>` (the WebSocket, which a browser can't give
headers, in the address). A wrong or forgotten key gets `401`: the app then asks to sign in again.

## Stored texts

Each saved article gets one text in the account, the article as the reader shows it, so every
device shows the same text and highlights find their passage in it (`data/SharedText.kt`,
`web/src/lib/sharedText.ts`). The first device to open a saved article that needs its full text
extracts it and stores it; every other device takes that text and doesn't fetch the page at all,
which also helps the web app with sites that block the feed loader. When two devices extract it
at the same moment, the one stored first wins and both show it. Offline or signed out, a device
shows its own extraction. A device that loads the article with a site's sign-in (a site signed in
to on Android, the extension on the web) replaces a stored text that has clearly less in it, such as
a paywall's preview, and Instapaper gets the new text too (#467, #468). Texts are compressed and encrypted like item rows (tied to their account
and item), and are deleted with the rest of the account. A text that is no longer saved stays until
the account is deleted (later: removed with its item).
A saved newsletter has its text stored too: after the sync once it is saved, when it is opened and before its tag is removed. Its
email is deleted after 90 days or with the tag (docs/newsletters.md). It is the whole email, never an
extraction, so it replaces a stored text with less in it.

## Encryption

The document is compressed (gzip) and encrypted with AES-256-GCM before it is stored, with a key
derived for each account from the `ACCOUNT_KEY` secret (HKDF-SHA-256). The encrypted data is tied to
its account and version, so it can't be copied to another account or rolled back. Cloudflare also
encrypts its storage. This protects against someone getting a copy of the stored data; the feed
loader itself (and so the owner, who controls it) can decrypt it, as with most apps of this kind.

Item rows are encrypted the same way, each on its own (not compressed), tied to its account, id and
version. They are stored under an id derived from the row's key with `ACCOUNT_KEY` (HMAC-SHA-256), so
the stored names don't show links or feed addresses.
End-to-end encryption (a passphrase on every device) was considered and not chosen, see
`docs/decisions.md`.

## Signing out and deleting

- **Sign out** forgets this device's key on the server and on the device. Instapaper stays connected (#166).
  The library stays on the device; other devices keep syncing.
- **A sign-out the server didn't hear about** (offline) is sent again later on Android, which keeps
  that key in the `account` file until the server has forgotten it. The web app forgets the key at
  once and sends the sign-out once: a browser keeps no key after signing out.
- **Signing in to another account** while signed in (an emailed link for an address of another
  account, or one with no account yet) empties the library on this device first and then syncs: it
  shows that account's library (nothing, for a new one), and the account it left keeps its own.
  Until December 2026 the library here was combined with the new account's, which copied one
  account's feeds and saved items into the other. Signing in while signed out still combines,
  unless the device was last signed in to another account (see below).
- **Nothing of one account goes along to another** (both apps, 2026-12-04). The device remembers
  which account it was last signed in to (web: IndexedDB `lastAccount`; Android: `last_id` and
  `last_email` in the `account` DataStore file, never backed up: the account id and address, kept
  after signing out, never synced). On Android the library's own database also holds the account id
  (`owner`), so a library that Android's backup restored on a new phone still knows whose it is.
  A library without the account's id, while the account was synced before, is not the one that was
  synced (Android replaces a damaged database with an empty one): it is combined with the account's,
  so nothing is removed there. The web app keeps the library and the last synced copy in one
  database, and that copy names its account; one of another account is dropped.
  Signing in to
  another one, while signed in or after signing out, starts empty: the library, what was synced,
  the Instapaper connection (it stays connected in the account it belongs to), the people shared
  with, hidden words, newsletter names and import records, the articles kept for reading again, the sites you are
  signed in to (Android, 2026-12-29), and
  this device's notifications. The old device key is signed out. Theme, reader style and list view
  stay. The same account again, a new account with the same address (after Delete synced data), and
  a device that never had an account still combine. Other open tabs load again when the account
  changes in one.
- **On Android** (`sync/AccountSwitch.kt`, `SyncManager.settle`) the switch is one step before the
  first sync with the new account, in this order: Instapaper is disconnected here only and what was
  synced with it forgotten (so emptying the library removes nothing at Instapaper), notifications
  are turned off and the Firebase token forgotten, the kept articles are deleted, the library is
  emptied, the personal settings and the last synced copy are forgotten. It runs under the sync
  lock, so a sync that was running finishes with its own account first (before, it could read the
  emptied library and remove the old account's feeds and saved items). The account is remembered
  only afterwards, so a switch that was cut off (the app closed) is done again at the next start.
- **A push address has one owner.** When a browser or phone registers its address with another
  account or device than before, the one before forgets it (`worker/src/share.ts`,
  `claimPushAddress`; the directory keeps only the account id and device hash under a hash of the
  address). A device that drops off the list of 50 loses its address too.
- **An address whose account was deleted has no account**: sharing with it answers 404 until it
  signs in again, and a link to add it to an account that was deleted since no longer works. Signing in
  with an address that was added to a deleted account opens the address's own account. An account made
  again has the same id, so each one also gets a random id when it is first asked for (`born`); an added
  address remembers it and doesn't open the account made later. Addresses added before 2026-12-23 have none
  and work as before.
- **Delete synced data** (Settings › Account) deletes the document, the item rows and every device key in
  one step, and then empties its newsletter inboxes; one that can't be emptied then is tried again every ten minutes. Every
  device is signed out of sync; the library stays on each device. Signing in again starts a new
  document from that device's library.

## Owner setup (once)

The Durable Objects are created by the deploy itself (`wrangler.toml`, `[[durable_objects.bindings]]`
and `[[migrations]]`); there is no database to create. Only the encryption secret is needed:

1. Make a random key of at least 32 characters (a password manager's generator, 40 or more
   characters, or `openssl rand -base64 32`). Keep a copy in the password manager.
2. Cloudflare dashboard › Workers & Pages › `rss-reader-worker` › Settings › Variables and Secrets ›
   Add, type **Secret**, name `ACCOUNT_KEY`, the key as value. (Or `npx wrangler secret put ACCOUNT_KEY` in `worker/`.)

For email sign-in (#166), the Resend API key goes in the same place, as a **Secret** named
`RESEND_API_KEY` (a plain text variable would be removed by the next deploy, which writes the
`[vars]` of `wrangler.toml`). The sender (`EMAIL_FROM`) and where links point (`WEB_APP_ORIGIN`)
are in `wrangler.toml`; the domain wim.to must be verified in Resend. Without the
key, Email me a sign-in link says the email couldn't be sent (`503`).

For Android notifications, the Firebase service account's JSON key goes in the same place as the
**Secret** `FCM_SERVICE_ACCOUNT` (`docs/installation.md`, "Notifications"); the feed loader signs in to
Google with it and sends each phone a data-only message (`{"kind": "shared"}`).

For notifications when something is shared (#235, `worker/src/push.ts`), the private half of the
VAPID key pair goes in the same place, as a **Secret** named `VAPID_PRIVATE_KEY` (its public half is
`VAPID_PUBLIC_KEY` in `wrangler.toml`). Without it, `GET /account/push/key` answers `404` and the
apps don't offer notifications. A new pair means every browser has to turn notifications on again.

Without it, sign-in still works for Instapaper, sync says it isn't available, and the account calls
answer `503`. **Never change or lose the key**: the stored documents can then no longer be read and
the account ids change, so every device would start over from its own library.

## Limits and cost

Durable Objects with SQLite storage are part of Cloudflare's free plan: 100,000 requests a day for
the whole account and 5 GB of storage. A device on screen makes one live connection and a request per
change (and one a minute only while the live connection is down); an idle connection costs nothing
(hibernation). The document (folders, feeds, settings) is small; everything that grows is an item
row (at most 64 KB each), and one account holds at most 500 MB (then only
removals still go in; `413` for the rest), without new article texts past 250 MB. Each saved row
costs three storage writes (the free plan allows 100,000 a day): marking 500 articles read is 1,500.
Rows that were deleted stay as small markers, so other devices learn of the removal. A stored text
is typically 5 to 15 KB once compressed (one write when stored, one read per device that opens it),
so 1,000 saved articles take some 5 to 15 MB. It stays when the article is removed, until the account
is past 250 MB: then removing an article removes its text too.
