# Sync

Reader keeps feeds, folders, read articles, the reading list, Bookmarks (with notes, tags and
highlights) and settings the same on every device and in the web app through the user's **Reader
account**, which signing in with Instapaper opens (`docs/account.md`). The account's feed loader
stores, encrypted, one small sync document per account (folders, feeds, settings) and one row per
item (#106): the reading list and Bookmarks, and every read article.

## When it syncs

Only while the app (or the web page) is on screen, never in the background:

- when it comes on screen;
- **at once when another device saves**: while on screen, the app keeps a live connection to the
  account (a WebSocket), which says when the document changed;
- about a second after a change (a feed added, renamed, moved or removed, a folder changed, an
  article read or unread, a synced setting; a row of changes, such as marking while scrolling, goes
  as one). A change made while a sync runs is synced right after it;
- on refresh (pull down, or the refresh button), before the feeds are downloaded, so articles read
  elsewhere arrive already read;
- every minute, but only while the live connection is down;
- with **Sync now** in Settings › Account.

Coming back and the minute skip a sync when the last one was less than ten seconds ago
(`SyncTiming` on Android, the same constants in `web/src/lib/sync.ts`). A refresh never skips. A
sync that finds nothing new costs one small request (`304 Not Modified`).

**Instapaper goes after the account.** A change is synced with the account first and only then sent to
Instapaper, and only when the account was synced: two seconds after a change made here, five after
one that came from another device, so the device that made it sends it. Offline, or with the account
refusing (also when it signed this device out), Instapaper waits for the next sync that works, and its settings page says so
(`ServiceManager.sync`, `accountReady`; `sync` in `web/src/lib/app.ts`). One device at a time syncs
with Instapaper, see "What was seen at Instapaper" below.

## The sync file

The account's document (it was `rss-reader-sync.json` in Google Drive before), UTF-8 JSON:

```json
{
  "format": "rss-reader-sync",
  "version": 3,
  "folders": [{ "id": "…uuid…", "title": "News", "icon": "newspaper" }],
  "feeds": [
    {
      "url": "https://example.com/feed.xml",
      "title": "Example",
      "renamed": false,
      "folderId": "…uuid… or null",
      "siteUrl": "https://example.com or null",
      "iconUrl": "https://example.com/icon.png or null",
      "tags": ["News"]
    }
  ],
  "settings": { "articles.fullArticles": "true", "android.theme": "System" }
}
```

- `folders` and `feeds` are in the user's order.
- `folders` are the **topics** (2026-10-31): a feed's `folderId` is its topic, and a saved item's
  `tags` are its topics by name (case ignored). Each app gives every tag a topic (id `topic:<name>`,
  the same on every device) and joins topics with the same name after every change: the one with
  the smallest id stays, at the place of the first, so that devices that do it at once agree. A feed that was put in the other one
  meanwhile goes along, by the name (`merge`)
  (`data/Topics.kt`, `web/src/lib/topics.ts`). The format itself is unchanged.
- `icon` is a Material Symbols name from the app's icon catalog.
- A feed's `tags` (#187) are left out when it has none, so the file reads the same for older
  apps, which ignore the field. An older app that writes the file back drops them; a feed in a
  folder then gets its folder's name as its tag again.
- Version 2 files also held `read`, the read articles (key `<feed url> <article id>`, value the
  article's date); they are per-item rows now (below). A version 3 app reading a version 2 file keeps
  those marks for the articles it doesn't have and syncs them as rows; it never writes `read` back.
- Articles themselves are not synced: every device downloads them from the feeds.
- `settings` (added in version 2) maps shared names to text values (`SyncSettings` on Android,
  `web/src/lib/syncSettings.ts`). Each app reads the names it knows and keeps the others, so a
  setting only one app has survives a sync by the other. **How things look syncs under each app's
  own prefix**: `android.` settings are the same on every Android device, `web.` settings in every
  browser, and the two never mix, since a phone and a computer often want a different look. **What
  the app does is shared by both** under `articles.` (the owner's choice, 2026-11-02; before, those
  were per app too). Until a file has an `articles.` name, each app reads its own name of before
  (`android.fullArticles`, `web.hiddenWords`, …) and drops it when it saves:

  | Name | Values | Apps |
  |---|---|---|
  | `android.theme` | `System`, `Light`, `Dark` | Android |
  | `android.dynamicColor` | `true`, `false` | Android |
  | `android.reader.font`, `.textSize`, `.spacing`, `.background`, `.autoDark` | `Sans`/`Serif`; 14 to 28 (sp); `Compact`/`Normal`/`Relaxed`; `Default`/`Sepia`/`Dark`; `true`/`false` | Android |
  | `android.showImages` | `true`, `false` | Android |
  | `android.listView` | `Small`, `Medium`, `Large` | Android |
  | `web.theme` | `system`, `light`, `dark` | web |
  | `web.reader.font`, `.textSize`, `.spacing`, `.background`, `.autoDark` | `sans`/`serif`; 14 to 28 (px); `compact`/`normal`/`relaxed`; `default`/`sepia`/`dark`; `true`/`false` | web |
  | `web.showImages` | `true`, `false` | web |
  | `web.listView` | `small`, `medium`, `large` | web |
  | `articles.fullArticles`, `articles.markReadOnScroll`, `articles.alwaysOpenWebsite` | `true`, `false` | both |
  | `articles.hiddenWords` | Hide articles with words (#277): the words as typed, separated by commas or new lines; `""` for none | both |
  | `articles.newsletterSenders` | Newsletter senders' names (`NewsletterSenders`, `newsletterSenders.ts`): one renamed sender a line, its key and the name given, then an empty field and `0`, separated by tabs (2026-11-15). The empty field and `0` keep the four fields that older apps read; the combined, muted and tag fields an earlier version stored are ignored, so only names still apply; `""` for none | both |
  | `articles.newsletterUnread` | Mark incoming newsletters as unread: `true`, `false` (missing: off; 6.12.0 wrote `articles.newsletterDot`, read while this is missing and dropped on saving) | both |
  | `services.instapaper.token` | the Instapaper sign-in, shared by every device of the account (`SharedInstapaper.kt`, `web/src/lib/sharedInstapaper.ts`, see `instapaper.md`): `{"token", "username", "userId"}`; `""` once disconnected | both |
  | `sharing.recipients` | the people shared with (#235): a JSON list of email addresses in lower case, most recent first, at most 12 | both |
  | `services.instapaper.imported` | the answer to the import question when Instapaper was connected (#251): `{"at": ms, "count": n, "everything": true}` (`false`: not imported); one without `everything` (from before #251) counts as everything; an app without one keeps the file's; gone when Instapaper is disconnected, or connected again and not asked yet, so the question comes back | both |

  Names earlier versions wrote are dropped when a device saves the file: `services.<id>.scope`
  (what each service synced, gone with #251: everything syncs), `services.raindrop.*`, and
  `fullArticles` and `markReadOnScroll`, which both apps shared before; a device that finds them
  and not its own prefixed names takes their value once. Older versions' unprefixed view names
  (`theme`, `reader.font`, …) are ignored.

  Not synced: the Save and Share targets (each phone has its own apps), Tag with the feed's
  folder, the share sheet's counts (#251), notifications (each phone registers itself) and
  Unread | All (it is where you are in the list, not a setting; each device remembers its own).
- A reader that finds a higher `version` leaves the file alone and asks to update the app.

## Per-item sync (#106)

Everything that grows with the library syncs one row per item, so the account has no size limit
and a change sends only what changed (`sync/SyncRows.kt` and `sync/ItemSync.kt` on Android,
`web/src/lib/syncRows.ts`). Each row has a key, the account's **items version** of its last save,
and JSON data (`null` once deleted):

| Key | Data |
|---|---|
| `item:<item key>` | A saved item (`data/Items.kt`): `url`, `title`, `imageUrl`, `feedUrl`, `articleId`, `createdAt`, `readingList` (`{"state": "toread" \| "archived", "addedAt"}` or `null`), `folder` (its folder while to read, #119, or `null`), `bookmark` (`{"addedAt", "collection"}` or `null`; from before #119, moved into `folder` by the Android app), `service` (the service it is kept in, `"instapaper"` or `"raindrop"`, #121, or `null`), `liked`, `tags`, `note`, `highlights` (each `{"id", "quote", "prefix", "suffix", "occurrence", "note", "createdAt"}`), `progress` (thousandths, 0 to 1000) and `sharedBy` (who shared it with you, #167: `{"email", "name", "at", "waits", "read"}` or `null`; `waits` is true while it is in the inbox (#246), whether or not it also has `readingList`, and `read` once opened there; the latest share replaces the earlier one; a `message` from before #246 is ignored) and `unread` (`true` for an email from Instapaper not opened yet, else `false`; missing: read. Only an item to read can be unread; both sides changed, read wins) |
| `read:<feed url> <article id>` | A read feed article: `{"time": <the article's date in ms>}` |
| `ip:<item key>` | What was last seen of that article at Instapaper, see below |
| `ip:` | Which Instapaper user that is about, and up to where Instapaper was read: `{"user", "cursor", "at"}` |

- The item key is the link without `http(s)://`, `www.`, a trailing slash, the `#part` and tracking
  parameters (`utm_…`, `fbclid` and the like; other parameters stay in their order), in lower case
  (`ItemKeys`, web `keyOfLink`), so a saved feed article and its item share one key. Tracking
  parameters count since #253; an item still under a key with them (from before, or from an older
  app) moves to its new key and joins the item already there (`joinDuplicateItems`): the old row
  is removed and the new one saved, once.
- The article id is the item's `guid` (RSS) or `id` (Atom), else its link, else `hash:` + the hex of
  Java's `String.hashCode` of `title|date|first 500 characters of the text` (see
  `FeedParser.fallbackId`). The web app computes the same ids.
- **No article text** is in a row: not the feed's text, not Reader's extraction, not the description.
  Every device downloads or extracts the text again. Tests check the payload (`ItemSyncTest`,
  `syncRows.test.ts`).
- A feed article dated more than two years ago is read when its feed is refreshed (#317): its mark
  would be gone, so it would otherwise turn up unread again after a reinstall or on a new device.
- Read marks of articles older than two years are forgotten by each device for itself; they stay in the
  account (2026-12-23). Before, the device that noticed removed them there, and a device with a wrong clock, or
  one that dated an article differently, turned articles unread on the others. A device removes a
  mark from the account only when its own article is unread. Until #245 the period was 120 days, too short for a feed
  that posts rarely and still lists articles from months back. Marks of articles a device doesn't have yet are kept in
  `Library.readElsewhere`, so those articles arrive read.
- Kinds of rows a version doesn't know are left alone.

One sync, after the document:

1. **Read the changes:** `GET /account/items?since=<items version>` (in pages of at most 500 rows;
   a page never splits one save). Each row is merged three ways with the row as this device last
   synced it (the base, kept in the `sync_rows` table, web `syncRows` store) and this device's own
   data: whatever differs from the base on one side is a change on that side and wins; both changed,
   this device wins, except that an edit by the user beats a removal. No edit of theirs: a feed's own new title, website or icon,
   an article's title or picture found by the app, or a tag that changed because the tag itself was renamed or removed. Items merge per field, tags as a set (each
   side's additions and removals count) and highlights per highlight.
2. **Save this device's changes:** every row whose data differs from its base, with that base's
   version (`POST /account/items`, at most 500 rows and 3 MB per call, as the account takes 4 MB at a time). A row another device saved first comes
   back as a conflict with what is there now; it is merged the same way and saved again (at most
   four rounds per sync).
   A row that is too large for the account (a key over 2,048 characters or data over 64 KB: a very
   long link, very many highlights) is not sent, and one the account still finds too large comes
   back by its key in `refused`. Such a row stays on its device, the others are saved, and it is
   looked at again at the next sync. Before 2026-12-04 one such row made the account refuse the
   whole save, so nothing synced any more.

Articles others shared are taken in after that, saved in the account by a second round of these steps,
and only then taken out of the account's inbox, so they are never on one device alone. When taking them
out fails, the device remembers which ones it took in (until the app closes) and doesn't take them in
again: one the user removed meanwhile would come back.

The base is stored **in the same step as the library** (2026-12-22: one transaction, Android
`LibraryDao.writeWith`, web `storage.ts`), after each round. Stored apart, an app or page closed in
between would take what was merged in for this device's own change at the next sync, and a row
another device added for a removal. The same goes for the document and its base. On Android the settings are
in a file of their own, so the account's settings they were merged with are kept there too, in one step. A
device that can't store the library stops the sync with "couldn't be stored on this device" and
saves nothing to the account.

**A save whose answer got lost** (2026-12-22). A save can arrive while the connection breaks before the
answer. Until then the next sync found its own row in the account and took it for another device's
change: a removal undone meanwhile was removed again. So what is about to be sent is stored first, next
to the base: a row under `sending:<key>` for each row (on the device only), and for the document an extra
text. At the next sync, whatever in the account equals what was being sent counts as synced: a whole row,
else per field, tag and highlight, as another device may have changed the rest. Once everything is read, what is
left of these notes never arrived, and is forgotten.

**Versions only go up.** An account with a lower version than the base was deleted and made again: the base
is dropped, and both sides are combined as when signing in.

A read mark's date is only used to clean up old marks. Two devices that date the same article
differently (a feed that changes its dates) keep one mark; before 2026-12-21 they rewrote each
other's row at every sync.

The live connection's message carries both versions (`{"version": n, "items": m}`), so a save by
another device to either brings a sync. When something was shared with the account it also has
`"inbox": true`: the inbox has no version, so that brings a sync too.

## What was seen at Instapaper (2026-12-22)

To know what changed at Instapaper, an app compares it with what it saw there last. Until December
2026 every device kept those notes for itself, so a change could reach a device twice (through the
account and through Instapaper) and be taken for something else. Now the notes are in the account,
one row per article, shared by every device (`services/SharedNotes.kt`,
`web/src/lib/sharedNotes.ts`, the same rules and tests).

| Field of `ip:<item key>` | Meaning |
|---|---|
| `id`, `url`, `title`, `addedAt`, `archived`, `liked`, `tags`, `progress` | The article as last seen or sent there (`progress` in thousandths) |
| `linked` | `false`: known there but not in step with Saved (not imported, or a second copy under another address, key `ip:twin:<id>`) |
| `want` | What a device is about to send, or `null` for a removal. Written down before it is sent, so a device that goes on after one that stopped halfway knows the change is Content's own, not one made at Instapaper |
| `highlights` | Which copy there belongs to which highlight: `{"<highlight id>": {"remoteId", "note", "refusedAt"}}` |

- **One at a time.** A device first asks for the turn (`POST /account/turn`); it lasts 90 seconds, is
  asked for again while the sync runs, and is given back at the end. Another device waits and
  goes on after it. A device that lost its turn stops at once and writes nothing more; so does one
  that was paused for longer than a turn (the computer slept, Android froze the app), or that finds records of another device among those it
  already read. It goes on
  about 20 seconds later, after reading what the others did.
- **The account first.** What comes in from Instapaper is saved in the account before it is in the
  device's own library, an article and its row in one save (`"together": true`: all or none). So no
  device ever has one without the other.
- **An article only one device has** (too large for the account) is saved there as `linked: false`,
  also right after that device added it at Instapaper: else the others would take it for removed
  from Saved, and remove it at Instapaper. One whose link is too long for a row is remembered on the
  device itself.
- **The `ip:` row goes last**, so a sync that was cut off reads the same changes again.
- **The first time**, the device that gets the turn puts its own notes in the account. Notes about
  another Instapaper user aren't used, and neither are a device's own notes in an account without the record of
  an import (`services.instapaper.imported`): Instapaper was disconnected elsewhere since, and maybe connected
  again, so they would make articles that left Saved in between look removed here.
- **The text of an article** to send is waited for at most 20 seconds; then the article goes there without it.
  Before, one page that never answered used up the turn at every sync, and nothing went to Instapaper any more.
- **Disconnecting** Instapaper removes the rows from the account. A device that is syncing then finds its rows
  gone at the next save and stops, also when Instapaper was connected again meanwhile.
- **Without an account** a device keeps the notes by itself, as before. Signed in, it also keeps a copy,
  for after signing out.
- **Older versions** of the apps leave the rows alone and go on with their own notes, so the old small
  problems remain until every device is updated; nothing is lost.

## Merging

Each device keeps the document as it last saved or read it (the *base*), with the account's version
of it. On sync it reads the account's document and merges three ways (`sync/SyncMerge.kt`), then
saves the result with the version it read (`sync/SyncRound.kt`, `syncRound` in
`web/src/lib/sync.ts`). When another device saved in between, the account refuses (`409`) and
returns that device's document; the device merges again, with what it already merged as the base,
and saves again (at most four tries per sync). So two devices never overwrite each other's changes.

- Whatever differs from the base on one side is a change on that side, and is kept.
- When both sides changed the same feed or folder, each field counts by itself: an icon or name found
  here by itself doesn't undo a name, folder or tag given on another device. The same field changed on
  both sides: this device wins, but a feed's name given by the user goes before the feed's own, and
  tags added and taken off on both sides all count. An edit beats a removal,
  but a tag renamed or removed everywhere is no edit of the articles that had it (`editedByUser`);
  another tag that the user gave the article meanwhile is one (`becameOf`).
- The order comes from the side that reordered.
- An article here that got a tag while another device removed or renamed that tag follows it
  (`followTopics`), else the article would make the tag again.
- An item the account sends that this version can't read stays as it is there, and isn't overwritten.
- Tags get their place in the list only once the document and the items are both in: halfway, a tag
  renamed or removed elsewhere would be made again from an article that still has its old name.
- Read marks: an article read or unread on one side follows that side; both changed, read wins.
  Articles a device doesn't have yet count as unchanged; when they arrive they arrive already
  read. A read article that leaves a device (a feed's newest 200, or a removed feed) keeps its mark
  there, so it never turns unread on the others, and a feed added again brings it back read
  (#157).
- Settings: per name, a change on one side wins; both changed, this device wins. One exception:
  a new Instapaper sign-in made on another device beats this device's "signed out", as that one
  only says the older sign-in was refused. A setting that is new to this device (its app was just updated)
  takes the account's value: what is here is only the default. The base remembers which settings the app knew.
- Without a document (the first device), the device's library becomes the document. Without a
  base (a device signing in), both sides are combined: a feed or tag in both is as the account has
  it, and an item in both keeps the note, highlights, tags, like and furthest progress of either
  (two different notes become one, the account's first), as nothing says which empty value was
  meant (`combineItems` in `SyncRows.kt` and `syncRows.ts`). A device that has no synced
  settings in its base (new, or last synced before settings were in the file) takes the file's
  settings, keeping its own only for names the file doesn't have, so its defaults never overwrite
  the user's choices. What the user wrote or connected (hidden words, newsletter senders, people
  shared with, Instapaper) isn't replaced by an empty value in the account (`SyncSettings.join`,
  `joinSettings`).

## Several tabs of the web app (2026-12-21)

Tabs of one browser share its storage. A change is made under a browser lock (`web/src/lib/tabs.ts`,
the Web Locks API) on the library as it is stored, not as the tab last saw it, and the other tabs are
told to show it; only one tab syncs at a time. Before, the tab that saved last put back the library it
had in memory, and its next sync removed for every device what the other tab had added.

A library that can't be read from the browser's storage shows a page that says so, with Retry. It is
never taken for an empty one, which would then sync as "everything removed".
