# Testing

## Running the tests

```sh
./gradlew testDebugUnitTest lintDebug assembleDebug assembleRelease
python3 -m unittest discover -s scripts/tests
```

## What CI runs

On every pull request and push to `main`:

**Pull requests from a Claude session** (branch `claude/…`) skip the tests and lint (and the whole web job) and only
build, because the session ran them before opening the pull request (`CLAUDE.md`). They run on
every push to `main`, on Dependabot's and on other pull requests, also one from a branch named `claude/…` in
someone else's copy of the repository. The release workflow doesn't run
them again: it checks that CI passed on the commit it releases.

| Check | Command | Catches |
|---|---|---|
| Script tests | `python3 -m unittest discover -s scripts/tests` | Version maths, keystore-secret decoding, the emulator tests' screen reader and test library |
| Unit tests | `./gradlew testDebugUnitTest` | Logic bugs in plain-Kotlin classes (`app/src/test/`) |
| Lint | `./gradlew lintDebug` | Android API misuse, missing translations, accessibility, hard-coded text, … (errors fail the build) |
| Debug build | `./gradlew assembleDebug` | Compile errors; produces the APK to test on the phone |
| Release build | `./gradlew assembleRelease` | Problems caused by R8 minification / resource shrinking |
| Emulator tests (by hand only, not part of CI) | `scripts/emulator-flows.sh` (own workflow, see "Emulator tests" below) | The real Android app on an emulator: it opens, taps work, Saved, Search, the Add sheet, Settings, rotation, dark mode, largest text, Dutch, no crash |
| Web app and feed loader | `npm test`, `npm run lint`, `npm run build` in `web/`; `npm test`, `npm run typecheck` in `worker/` | Parser ids that match Android, feed links only http and https (no `javascript:`), reading the Android app's sync file, merge (also settings), one sync with the account (conflicts merged again), the account client and live connection, OPML, HTML cleaning (picture sizes, lazy-loaded and tracking pictures, paragraph breaks), embed cards, items (one per link, memberships, tags), the library in IndexedDB (only changes written, older libraries read, Saved from before #106 moved in), Saved (`test/saved.test.ts`: the tabs, Liked, tags and type, folders and tags renamed or removed, saving into a folder with a note, filing and archiving, the card's note, highlight or description, an item shown like its feed article), search over saved items (folders, notes and highlights too), the Search tab's list without words and its filters, per-item sync (the same cases as Android's `ItemSyncTest`, `test/syncRows.test.ts`), Save and share's sending (the same cases as `SendToTest`, `test/sendTo.test.ts`), a saved article's reading progress (where it is, where to scroll back to, what is worth storing: `test/readingProgress.test.ts`), when to load the full article, the full-article cache, reader text settings, mark as read on scroll (and All caught up at the end of Unread: when it shows, how it comes in, when it is reached), when the header and the reader's floating toolbar slide away (`test/header.test.ts`), dragging the chip row with the mouse (`test/dragScroll.test.ts`: a short move stays a click); the Worker's origin check, address rules, redirects (garbled ones too), answers cut off halfway, size and type limits, and its accounts (device keys, versions and conflicts, encryption, sign-out and delete; item rows: changes since a version, conflicts, deletions, pages, encrypted under ids that don't show the key); newsletter addresses (`test/newsletters.test.ts`: codes and addresses, reading an email without its attachments, the inbox's limits and encryption, the Atom feed, the website found once for emails kept without one (from the address or the links, a few per load), and from sign-in through an email to the feed, its page and the web app's feed loader; wrong tokens, unknown addresses, too large emails, removing an address and deleting the account; a new address (2026-11-15): same feed, the old one delivering into it for 14 days and refused after, a second new address, removing the address removes every code it had, sign-in and the account's own address required, at most 5 old addresses at once) |

Reports (test results, lint HTML) are attached to every CI run as the `reports` artifact, also
when the run fails.

## Random devices (web)

`web/test/fuzz.test.ts` lets made-up devices save, tag, remove, highlight, lose their connection and close
at random, with a pretend account and Instapaper, and checks that nothing is lost, doubled, comes back
or reaches another account. `syncSimulator.ts` runs the sync functions, `storeSimulator.ts` the
whole web app with tabs and two accounts. The same seed gives the same actions. `npm test` runs a few hundred;
after a change to sync, run more in `web/`:

```sh
FUZZ_FROM=1000 FUZZ_COUNT=100 npx vitest run test/fuzz.test.ts
```

A hundred at a time finishes in time; start several with another `FUZZ_FROM` next to each other for more.

"Problems found before" replays the ones these devices found. Known to fail, very rarely (about 1 in 1,000):
devices of the version before the shared record of Instapaper (6.18) next to newer ones, which can't be
fixed in that old version, and two devices marking the same passage at the same moment while one of the marks is
removed at Instapaper, and a page closed right as a highlight reaches Instapaper while another device removes it. Any other failing seed is a bug. Devices also save while the answer gets lost. Android has the
same rules but no such test, only tests of its parts: `SharedNotesTest` (what was seen at Instapaper, in
the account; the web's `sharedNotes.test.ts`), `ServiceSyncTest`, `HighlightCopyTest` and `ItemSyncTest`.

## What is covered

| Test | Covers |
|---|---|
| `FeedParserTest` | RSS 2.0, RSS 1.0, Atom (relative links, xml:base, xhtml/text content), namespaced look-alike elements, HTML entities, ids for items without guid or link, rejecting web pages, no external entities |
| `FeedDatesTest` | RFC 822 and ISO 8601 variants, time zones, invalid dates |
| `HtmlTest` | Clean-up for the reader, plain text, snippets, entities, escaping |
| `FeedDiscoveryTest` | Address normalising (https, feed://), feed links in a page, common paths |
| `FeedFinderTest` | Address → feed with a fake web: direct feed, linked feed, common path, no feed, errors |
| `LatestOnlyTest` | Messages don't queue: a new one cancels the one showing, and of several waiting only the last shows; moving to another screen closes one (one shown on the new screen stays), and so does a tap elsewhere; the web's `test/messages.test.ts` checks the same for its views |
| `ScreenSettledTest` | Embedded players wait while a screen moves in or out, and load once it has fully moved in (a WebView in a fading screen draws black) |
| `ArticleExtractorTest` | The plain parts around the article extractor: handing the page to the WebView as JavaScript strings, reading its result (also no article, errors and unexpected values), charsets, when a feed text counts as a summary (short, or a teaser that links to its own article). Finding the article is the web app's code, tested by `web/test/articleExtractor.test.ts` with the sample pages in `testdata/articles/` for both apps |
| `SharedTextTest` | One text per saved article: the first device's is stored and every device shows it, two at once (the one stored first wins), offline the device's own, nothing stored for articles that aren't saved (the web app's `sharedText.test.ts` checks the same) |
| `TextLayoutTest` | Article text as reader blocks: a block per paragraph (also from divs and double line breaks), headings, bulleted, numbered and nested lists, quotes, code |
| `FullArticlesTest` | Loaded full articles are kept in the cache and not downloaded again; ones kept by an older extractor are extracted again and removed; a page that can't be downloaded fails; a site's preview kept without the sign-in is not shown once signed in (the whole article is downloaded and kept instead), and forgetting an article forgets both |
| `EmailCleanupTest` | Newsletter clean-up: hidden preheader text goes (display:none always; the weaker signs only on short plain text; an element never closed stays), a "View in browser" style link near the top goes in six languages with "Having trouble viewing…" before it, links further down and look-alikes stay, spacer pictures go, a pixel by its style. The web app's `emailCleanup.test.ts` runs the same cases, plus the mail platforms' tracking pixels in `sanitizeArticle` |
| `ArticleBlocksTest` | Splitting articles into text, pictures (captions, srcset, lazy-loaded, tracking pixels skipped, https) and embeds (YouTube, Vimeo, videos, others); first picture; same picture in other sizes; a caption written twice in a row shows once |
| `ArticleFidelityTest` | Articles stay as the site wrote them: brackets in attributes and code, links, lists, icons and formulas, late-loading players; and hostile authors and letter sizes that must not keep the app busy. The web app's `articleFidelity.test.ts` has the same cases |
| `DirectionsTest`, `FeedParserTest` (damaged feeds) | A text in Arabic or Hebrew starts at the right; feeds with forbidden characters, a lone &, a warning in front or unexplained prefixes are read, and a megabyte of damage keeps nothing busy. On the web: `articleFidelity.test.ts` |
| `OpmlTest` | Import with folders and duplicates, an Inoreader export with folders, export round trip with folders, non-OPML files |
| `LibraryTest` | Merging downloads (read state kept, duplicates, limits), sorting, Unread filter and Feeds' Unread and Read tabs (`FeedTab`), counts, mark read (and undo), remove feed, rename feed (kept through refreshes), a whole refresh merged at once, future dates; folders: add, edit, remove, move feeds, folder selection, OPML import into folders and export; newsletter addresses stay out of the OPML export |
| `LibraryItemsTest` | Links with tracking parameters are one item and duplicates from before join with everything of both (#253); a saved feed article tagged with its feed's folder (#120: existing spelling reused, not twice, nothing outside folders); one item per link (#106): links written another way are one item, saving a feed article makes its item without a copy, saving again brings it back to read, archive keeps the bookmark, keep as bookmark keeps the reading list place, remove bookmark keeps the reading list place, read again, tags cleaned and renamed (joined), lists newest first, removing a feed keeps its items; which feed articles get the Saved mark in Feeds (`savedArticleKeys`, the same in the web's `test/items.test.ts`) |
| `LibraryRowsTest` | The library to database rows and back unchanged (order, tabs, line breaks, tags, highlights), broken rows repaired, only changed articles and items written, an empty database filled |
| `EmailLinksTest` | Email sign-in (#166): the token read from an emailed link (only Content's own address), what a used link gave (a key or an added address), the Gravatar address of an email in one form. The web app's `emailLinks.test.ts` does the same and checks the calls; the Worker's `email.test.ts` checks signed tokens (changed, ended, another key), a link that works once, the same account every time, adding an address to an Instapaper account and refusing one that opens another, and what the email says; the device key goes along with a used link, and a link for another account says so |
| Web `appSync.test.ts` | The whole web app against a pretend browser and account (`web/test/fakeBrowser.ts`): two tabs don't undo each other, a library that can't be read isn't taken for an empty one, a cut-off or unstored sync removes nothing for others, shares stay in the account until stored and saved there, a last synced copy of another account is ignored, signing out during a sync, switching accounts and links nobody asked for ask first, another account signing in while Instapaper answers, a tag removed elsewhere not coming back, one article changed in two tabs, a change that comes in while the tags sheet is open |
| Web `extension.test.ts` | The browser extension (#168): whether it is installed, asking it for a page and reading its bytes and final address, ignoring messages from other origins, and giving up when it says no or doesn't answer. The extension itself (`extension/`) has no build and is tried by hand (see `extension/README.md`) |

| `ArticleReportTest` | Reporting a badly cleaned-up article (#181): the pre-filled GitHub issue has the `parser` label, a title with the problem and website, the link, problem and app in its body, no empty comment, a long comment cut, spaces kept, and the text Content shows (#251): one paragraph per block, whole when it fits, else cut at a word so the address stays short enough. The web app's `articleReport.test.ts` checks the same report |
| `SendToTest` | Save and share (#256): what looks like an email address, the people offered (those shared with before, then added ones, each once), picking and unpicking (case ignored), the button (Save, Save and send, Send for the share menu's Send with Content), sending only needs someone to send to, one message for who it reached or the first one it didn't |
| `ShareAppsTest` | Content's share sheet (#251): apps picked most first, then well-known messaging and mail apps, then by name; an app's share targets counted apart; the counts stored and read back. `ShareShortcutsTest` also checks the launcher's folders (the first four, and the open request they make) |
| `SiteSignInsTest` | Signing in to sites you pay for (#180): the site of an address (https only, without www.), a site's cookies only to that site and its subdomains (not to look-alike or http addresses), the closest site winning, cookie names, sign-ins stored and read back, where signing in left the site and came back (to renew it), the sign-in service getting only its own cookies |
| `SignInRenewals` | Renewing a site's sign-in through its sign-in service: renewed only when it comes back to the site, never without a place to start, at most once per site in 10 minutes |
| `SharingTest` | Sharing with other Content users (#167) and the inbox (#246): shared articles land in the inbox, unread, with who shared them, not in Saved; saving one keeps it in the inbox and removing it from Saved too; one already saved arrives in the inbox and keeps its place in Saved; one shared again comes back unread with its latest sender; the inbox newest first, read and unread; a tag's articles newest first; who shared it synced and merged with the item and stored in the database; the account's inbox read. The web app's `sharing.test.ts` runs the same cases, and the Worker's `share.test.ts` checks the account check, the inbox until taken in, and refusing a false sender or an address without an account |
| `HighlightCopyTest` | Highlights with Instapaper, both ways (#164): new ones copied and linked, nothing to send costs no call unless the article is opened, a passage already there is linked instead of copied, one made there comes in (its passage, occurrence and note) and isn't sent back, one deleted there is deleted here, a note changed there comes in unless it changed here too, a changed note made again, one deleted here deleted there, the monthly limit keeps the rest and retries a day later, another problem stops and keeps what got through, a sync's changes land on highlights edited meanwhile, the links stored and read back. The web app's `highlightCopy.test.ts` runs the same cases, and the Worker's test checks the three highlight calls it lets through; a highlight another device sent again under a new id is followed, one whose changed note could not be sent stays, and a second copy there is left alone |
| `AnchorsTest` | Highlights (#102): quote, surroundings and occurrence; found again exactly, with typographic variants, letter case as a last resort, a repeated quote told apart by its surroundings, roughly when the text changed, and kept when not found. The web app's `anchors.test.ts` runs the same cases, and `highlightDom.test.ts` reads and marks a page |
| `ArticleTextTest` | The reader's paragraphs as one text, a selection's place in it, and the marks per paragraph |
| `ScrollReadTest` | Mark as read on scroll: which articles have scrolled past (unread only, not the top one, only ones that were on screen); new articles above the ones on screen send the list to the top, ones below, removed ones or a first list don't (#394) |
| `JsonTest` | JSON round trip (escapes, emoji, numbers, nesting), whitespace, broken text |
| `SyncDocumentTest` | Sync file round trip (with settings, the same text as the web app), other or newer files left alone, broken entries skipped, taking folders and feeds (not read marks) from the library, a version 2 file's read marks read but never written |
| `ItemSyncTest` | Per-item sync between two devices: items and read marks arrive, **no article text in the payload**, changes to different parts of an item both stay, tags as a set and highlights per highlight, this device wins the same field but an edit beats a removal (a tag renamed or removed everywhere is no edit), removals and unread again arrive, marks of articles not here yet arrive read, the mark of a months-old article arrives (#245), an item from an older app under a key with tracking parameters moves once on every device (#253), old marks leave the account without making anything unread, syncing again saves nothing, pages, rows of unknown kinds left alone, the account's answers; two devices that date a read article differently leave each other's mark alone, saves stay under 4 MB, a sync that stops halfway keeps what it reached as the base; an article saved on two devices, or here before signing in again, empties nothing in the account |
| `SyncMergeTest` | Three-way merge: changes and removals from either side, this device wins but an edit beats a removal, order from the side that reordered, first sync without base; a version 2 file's read marks kept for articles not here; applying the result to the library; syncing twice changes nothing; settings per setting, and a device without synced settings taking the file's; a new Instapaper sign-in from another device beats signing out of the refused one |
| `AccountSyncTest` | One sync with the account: the first device's library becomes the document, nothing saved when nothing changed, another device's save in between merged in (with the right base), newer documents left alone; reading the server's answers and problems; the live connection's address, messages and retry delays; the stored base with its version; the base is kept before a save, so a failed save isn't taken for a change here |
| `SyncSettingsTest` | Every Android setting under `android.` and back, the web app's and older names leaving them alone, the shared Load full articles and Mark as read on scroll from before read once and dropped, Save/Share targets and notifications not synced, unknown names kept, bad values ignored, the Instapaper sign-in in the file only when given, the Instapaper import record carried, the people shared with, and the hidden words (#277) |
| `AccountSwitchTest` | Whose library is on the device: the same account goes on, a first sign-in or the same account again combines, another account (while signed in, after signing out, or cut off and found at the next start) replaces, the same address with a new account combines, and so does a library that isn't the one last synced (a damaged database); when opening a sign-in link asks first |
| `SharedInstapaperTest` (and the web's `sharedInstapaper.test.ts`) | One Instapaper sign-in for the account: its text and back, damaged values, what a device sends (its sign-in, a disconnect, or nothing when it never had one), connecting and disconnecting after another device did, and the same user's new token keeping what was synced |
| `SyncTimingTest` | When a sync is due: never synced, or more than ten seconds ago (also when the clock went back) |
| `SiteIconTest` | Choosing a site's icon: largest size, apple-touch-icon, relative and http addresses, skipping SVG and inline icons, home page and favicon.ico fallback |
| `IconCatalogTest` | Reading the icon file, search order (name, words, categories, related words), suggestions, old icon names, and that the bundled file has every suggested and migrated icon |
| `ArticleDaysTest` | Grouping the list by local day, time zones |
| `MixedSearchTest` | Search's ranking: the whole query in a title above single words above text-only matches, feed and reading list results in one list (then newest), the All/Feeds/Reading list chips; `SearchResultsTest`: the Search tab without words (everything, newest first) and its chips (several feeds picked in the feeds row, Saved, a tag for both kinds, the tag chips and the feeds row for a tag); `ReaderMenuTest`: the reader's ⋮ for a feed article and, once saved, a saved article's, and a newsletter's Unsubscribe (web: `test/readerMenu.test.ts`); `ItemSearchTest`: the reading list searched by title, website, description, tags, note and highlights, title matches first; the web app's `test/search.test.ts` checks the ranking too |
| `SavedTest` | Saved (#119): each item in one place (To read, a folder, Archive) and All with them all, newest first; Liked and tags (all of them); chips in the tags' order (alphabetical without tags); folders and counts, a filter without a folder or tags that are gone; filing and archiving (out of the folder); renaming (joining) and removing folders; the folder through sync and its merge |
| `TopicsTest` | Tags: every tag gets its tag once (the same id on every device), tags with one name joined with their feeds, no second tag with a taken name, renaming on feeds and saved articles (never to another tag's name, so tags are never merged), removing keeps feeds and articles, counts and the tags' order, a saved feed article gets its feed's tag; Feeds' places and Back going up a level; reordering tags and one tag's feeds; the tag being viewed (Edit tag). The web app's `test/topics.test.ts` checks the same library the same way. |
| `FeedChipsTest` | Feeds' chip rows without ☰: the tags then the feeds without a tag, a chosen tag's feeds, one row (only the chosen tag, then its feeds, no loose ones), no row with a single chip unless something is chosen or it is a tag with two or more feeds, a feed keeping its tag lit (or lit itself in the first row when it has none), the chosen tag staying a chip, a tagged feed counting as in its tag |
| `ReadingListsTest` | An item shown like its feed article (or with its description), its source (feed or website with favicon) |
| `ServiceSyncTest` | An article the service has twice, with and without tracking parameters, becomes one here and there, rows from before move to the new key (#253); Saved and a fake service (#145): connecting imports the whole account, or nothing when the user says so (#251: what is there stays until it changes, Saved still goes there), folders in and out (filing, archiving leaves the folder), adding, archiving, liking and tagging sent once, what came in not sent back, removing sent (a bookmark stays), changes on both sides to other fields both kept, the same field: the later change wins (Reader's without a time from the service), deleted at the service leaves Saved unless changed here or another service keeps it in step, removed here but changed there stays, a link the service has joins it, a failure keeps everything and the rest goes next time, progress, notes; a save reaches every service whose scope covers its folder, a scope losing a folder archives its articles there (never deletes) and gaining it brings them back, an import lands each article in its place and leaves the rest there until it changes, another device's import, folder origins kept, entries stored and read back (rows from before #145 in step), what is stored during a sync is all it did there, a second copy there under another address, a new article sent with Content's text to a service that takes it only when saved in the last week, and added without it when there is none (#247); the web app's `test/serviceSync.test.ts` covers the same rules |
| `FeedKindsTest` | RSS feeds and newsletter feeds: a newsletter address's feed is a newsletter feed, any other an RSS feed; reordering one kind in Manage feeds keeps the other kind's feeds in their places in the tag, and a feed dragged in from another tag keeps its place among its kind. The web app's `feedKinds.test.ts` the same |
| `NewsletterAddressesTest` | Newsletter addresses: a newsletter address's feed is recognised and read from the feed loader's answer (one whose feed doesn't match its code refused); a tag is sent only as the SHA-256 of its id (the same as the web's); every tag and No tag is asked for once; an address whose tag is gone is removed after a day, never No tag's; the library gets one Newsletters feed per address under its tag (its own name, so a refresh keeps it), feeds of no address or of a gone tag are removed and a moved one goes back; removing a tag removes its newsletter feed; the page lists every tag, then No tag; Get a new address's answer takes the old one's place (same feed) and the old one shows until it stops. `LibraryTest` (and the web's `misc.test.ts`): a Newsletters feed keeps its unread and saved newsletters past the 200-article cap, not read ones, and RSS feeds only the 200 newest. The web app's `newsletterAddresses.test.ts` the same |
| `NewsletterUnsubscribeTest` | Unsubscribe: the email id from a newsletter article's id, the route at the newsletter feed's address, only newsletter emails offered, the newest email of a sender, the feed loader's answers read and anything but https pages and mailto: links refused. The web app's `test/unsubscribe.test.ts` runs the same cases, and the call with a fake fetch; the Worker's `test/newsletters.test.ts` reads List-Unsubscribe, the HTML's unsubscribe link in six languages, refuses private hosts, and runs the route end to end (one-click, open, mailto, none, CORS, wrong tokens) |
| `NewsletterSendersTest` | Newsletter senders: a sender is its website, on a shared platform its website and name, without a website its name; a feed's senders by name with counts and the newest name; renaming (empty: the own name again); the names stored as text and read back, and the combined, muted and moved senders of an earlier version ignored; a sender chosen lists only its newsletters and Back goes to its feed; the sender chips. `FeedChipsTest` checks the chip row with a newsletter feed chosen. The web app's `newsletterSenders.test.ts` runs the same cases |
| `NewslettersTest` | Newsletters (emails from Instapaper): recognised by Instapaper's page as their address; Mark as read reads one and nothing else, archiving or removing reads it and back to read it stays read; Mark all as read takes the unread ones in the list shown and Undo brings back those still to read; the Newsletters chip filters to them and shows only while there are any (or it is chosen); the card says unread; `unread` in the sync row, missing in an older app's row means read, read wins in a merge; the local database keeps it. `ServiceSyncTest`: with Mark incoming newsletters as unread off an email comes in read; on, an email that arrives after connecting is unread, one from the import, an article with an address and one archived there aren't, a later change there doesn't make it unread, archiving there reads it. `SyncSettingsTest`: `articles.newsletterUnread`, read from 6.12.0's `articles.newsletterDot` while missing. The web app's `test/newsletters.test.ts` and `serviceSync.test.ts` cover the same rules, and that the stored library keeps `unread` and `sharedBy` |
| `InstapaperReadingListTest` | Instapaper as the reading list's service, with recorded answers: `since` page by page with deletions and folders, filing into a folder made there when missing, the first sync asks for everything, adding with tags and archive, adding with Content's text and with the link alone when Instapaper refuses the text (#247), only changes sent (taking the folder's tag off moves it home), problems mapped; a forwarded email (no address) comes in with Instapaper's page as its address, a cursor from before reads everything once, odd addresses stay out. `InstapaperLinksTest` (and the web's `instapaperLinks.test.ts`): that address and back; `InstapaperTextTest`: an email's text through the feed loader, none when credits are used up; `ServiceSyncTest`: such an email is never saved to Instapaper as a link. The Worker's `instapaper.test.ts` checks `/instapaper/text` (the key and token sent, Android without `Origin`, limits passed on) |
| `PageInfoTest` | A page's title, description and picture (Open Graph first, https pictures only) for links saved without a title |
| `ArticleFilterTest` | Hide articles with words (#277): entries split on commas, semicolons and new lines, added as groups (each once) and removed one by one, stored one per line, every word of an entry in the title or the feed's name ("WIRED coupon code", also "Coupon Codes"), whole words or their plurals and possessives only, case ignored, accented letters as letters, hidden articles out of the list and the unread counts, the preview (how many are hidden, the newest first); the web app's `test/articleFilter.test.ts` checks the same, and `test/sync.test.ts` its `web.hiddenWords` |
| `ArticleSearchTest` | Search: every word, case and accents ignored, title, text, feed name and author, title matches first, removed feeds left out |
| `FeedArrangementTest` | Manage page order: rows per folder, dragging feeds between folders and out of them, forbidden moves, reordering folders |
| `SectionOrderTest` | Manage feeds' list in sections: headings and rows flattened, a row passing headings, nothing above the first heading, a drop moving a feed into another tag (or reordering its own) |
| `SettingsTest` | Text size limits, reader and theme darkness (and Auto dark), Save/Share targets (storage and the old Save setting), defaults |
| `ListEndTest` | Mark all as read (the FAB): in Feeds' Unread and All while something in the section is unread; in the Inbox while something shared is unread; with its words while the header shows; All caught up at the end only in Unread with Mark as read on scroll, as tall as the list's window, when it has been scrolled all the way into, how far the line round its cookie has run over the last stretch (with a short list, nothing before scrolling, also after an article leaves the list), and how the tick, title and outline come in |
| `TabCountTest` | The number on Unread and To read: after the name, none for 0, "999+" above 999 (the web's `test/tabCount.test.ts` too) |
| `CookieTest` | Content's cookie (nine bumps, its dips) and the pill that pull to refresh's indicator turns from |

## Strategy

Everything that decides something is plain Kotlin and tested on the JVM. Network code
(`FeedFetcher`), DataStore wiring and Compose screens are thin and checked by hand on the phone.
No instrumented/UI tests (AndroidX Test, Compose UI tests). What needs a device goes in the
emulator tests below.

### Writing tests
- Every logic change gets a test, in `app/src/test/kotlin/`, mirroring the package.
- Test names describe behaviour in words: `` fun `merge keeps read state of known articles`() ``.
- Network-dependent logic takes the download as a function (see `FeedFinder`), so tests pass a
  fake.

## Emulator tests

Unit tests run on the JVM; some bugs only show on a real phone (a gesture on a slow frame, a
screen that loses its state when the phone turns). For those, `.github/workflows/emulator.yml`
("Emulator tests") starts an Android 14 emulator (Pixel 6). It runs **only when started**:
Actions → Emulator tests → Run workflow on a branch, or a Claude Code session starts it when a
change needs a device (see `CLAUDE.md`). A run takes 10 to 15 minutes. It builds and installs the
Android app's debug APK (the web app, the Worker and the extension are not involved) and runs
`scripts/emulator-flows.sh`, which taps through the app with `adb` and checks what is on screen with
`uiautomator` (`scripts/emulator_ui.py`, tested in `scripts/tests/`). The emulator has no Content
account, and no feed is added (that would depend on a website being up), so Content starts empty and
signed out. At the end `scripts/emulator_seed.py` puts a feed and two newsletter senders with articles in
the app's database. It checks:

- the first screen, Welcome: the account first, then "start on this device only";
- Saved: its empty To read and All views, and back to Feed;
- Search: opening it, typing, "Nothing found", back;
- the Add sheet: its three choices, the Add feed sheet, an address that can't be one being refused
  (and kept when the phone turns to landscape and back), Cancel;
- Settings: the main page and the Account, Saved and Article view pages; Hide articles with words
  (add a word, it shows in Settings, remove it again); Appearance (Dark and Large show in its row,
  then back to System and Medium);
- dark mode, the largest font size (tabs, Add and Settings still reachable) and Dutch as the app's language;
- with articles: the numbers on Unread and To read, Mark all as read for everything, a feed and one
  newsletter sender, saving an article;
- no crash or freeze in the log, and the app still runs at the end.

**Not covered:** most of what needs feeds or an account: the reader, filing articles, the Inbox, sharing, newsletters, sync, and
adding a feed (the address is checked, but not looked up online). Also not reachable: the share
menu entries (Save, Send with Content, Add feed), the launcher's folder shortcuts and
notifications. The made-up articles can bring more of these screens into reach.

Every step keeps a screenshot (and what uiautomator saw). Results: the job summary, the
`emulator-results` artifact, and the branch `emulator-results/<branch>` (README.md with every
check, `shots/`, `video/`, `logcat.txt`), which can be read on GitHub without downloading anything.
These branches are overwritten on every run; delete old ones whenever you like.

When you change a screen a person can see, add a check for it to the "App flows" in
`scripts/emulator-flows.sh`. The helpers above it (`check_tap`, `check_text`, `check_gone`,
`check_type` for a text field, `pref` for a DataStore value, `rotate`, `rec_start`/`rec_stop`) are
the building blocks. Find things by their visible text or description from `strings.xml`; a text
field's label is not visible to uiautomator, so check a text next to it instead.

To run them yourself, start an emulator (Android Studio → Device Manager), then from the
repository root:

```sh
./gradlew assembleDebug
bash scripts/emulator-flows.sh
```

The emulator on GitHub's runners is slow and sometimes stalls. When a check fails, look at its
screenshot first: a screen that was still loading is a timing problem in the script (give
`check_text` more seconds), not a bug in the app.

## Manual checks on the phone

For each pull request (before or after it is merged: merging only waits for green CI), install the
debug APK (see [installation.md](installation.md), "Testing a pull request") and follow the steps in the pull request description. In addition, check every now
and then (always before a release). The emulator tests' screenshots already show dark mode,
rotation, Dutch and the largest text on an emulator; these checks are about how it looks on your
own phone:

- [ ] Add a feed by website address and by feed address; articles appear.
- [ ] Open an article, change every text setting (font, size, spacing, background), go back: the
      list keeps its scroll position and the article shows as read.
- [ ] In an article, tap the title: the page opens in the browser. Aa › Auto dark on, background
      Sepia, phone in dark mode: the page is dark; in light mode: sepia.
- [ ] Open an article from a summary-only feed (e.g. `theverge.com`): the full article loads.
      ⋮ › Show feed text / Show full article switches; Settings › Article view › Load full articles off
      stops it.
- [ ] **Backup:** with a cable and `adb`, `adb shell bmgr backupnow to.wim.content`,
      uninstall, reinstall, `adb shell bmgr restore to.wim.content` (or set up a
      new phone from backup): feeds and settings come back.
- [ ] **Pictures:** list rows show thumbnails; the reader shows the picture above the title and
      pictures between paragraphs; a YouTube embed shows a card with a preview that opens YouTube.
      Settings › Article view › Show images off hides them all.
- [ ] **Forwarded emails** (needs `INSTAPARSER_API_KEY` on the Worker): forward an email to your
      Instapaper address; after a sync it is in Saved, titled by its subject. Open it: its text shows
      (the first time after a moment). Open in browser shows it in Instapaper. Web: the same.
- [ ] **Sync** (needs `ACCOUNT_KEY` on the Worker, `docs/account.md`, and the Instapaper sign-in
      below): signed in, Settings › Account says "Last synced just now". Sign in on the web app (or
      a second phone) with the same Instapaper account: the same feeds, folders and read marks
      appear. Read an article on one with both open: within a few seconds it is read on the other,
      without refreshing. Rename a feed: the same. Delete synced data: both say to sign in again.
- [ ] **Save** (the open book of To read, where it goes) puts the article in Saved (or sends it to the app chosen in Settings ›
      Save and share); **Share** opens the share menu or the chosen app. An uninstalled app falls back
      to the share menu. Settings › Save and share looks the same signed in to Instapaper or not.
- [ ] **List:** at app start the list shows loading placeholders, never "No feeds yet" first.
      Rows don't swipe (#305); long press one for Mark as read, Save and Share. Save: no sheet, at once
      "Saved to To read" with **Open**, which opens the article. The Unread chip in its own row under the folder tabs (not in the top bar) switches unread only (filled, check) / all.
      Scroll down: the title, the folder tabs and the Unread chip slide away together; scroll up a
      little: they come back; pulling down at the very top refreshes, and the spinner stays in place
      until the refresh is done (no jump back up and down again), also on the reading list. Settings › Appearance › View: Small,
      Medium and Large each look right, with and without pictures.
- [ ] **Website icons:** after a refresh, feeds show their site's icon in the list, their chips,
      manage page and reader, on a light tile; in dark mode dark logos are still visible; a feed
      without one shows its first letter.
- [ ] **Manage feeds and folders:** drag a feed into another folder and above another feed; drag
      a folder above another; the chips follow the new order. Tap a feed, rename
      it, refresh: the name stays; clear it: the feed's own name comes back after a refresh.
- [ ] **Search tab (#171):** the bottom bar has Feeds, Saved and Search; Search shows everything
      (feeds and Saved, newest first) before you type. Feeds › Folder and Feed narrow it to a folder
      or one feed; Saved › Folder, Tag and Type narrow Saved. Saved has no All tab any more. Tapping
      Feeds or Saved goes back there.
- [ ] **Search:** typing
      *cafe* finds articles with "Café" in the title (first) or the text; two words find articles with
      both; nothing found shows "Nothing found"; opening a result and going back shows the same results.
      The magnifier is on the reading list too; a word from a reading list article's title, website,
      tag or note finds it (labelled Reading list, archived ones too), and tapping it opens it with ♥,
      Keep and Archive. A bookmark's collection finds it too (labelled Bookmark; it opens its page);
      the Bookmarks chip shows only bookmarks.
- [ ] **Navigation bar:** a bar at the bottom has Feeds and Saved, and signed in the Inbox with a
      dot while something in it is unread (a rail at the left in landscape on a tablet). The Mark all
      read button and messages sit above the bar. Signed out, there is no Inbox.
- [ ] **Navigation:** there is no ☰. The search bar ends with Settings (your picture signed in,
      else a cogwheel). Feeds has the tabs Unread and Read (Read: only articles already read; no
      Mark all read button there), Saved To read and All. Under them the chips: in Feeds the tags,
      then the feeds without a tag, with no X (tap a chosen chip again for everything); picking a
      tag leaves only that tag in the row, followed by its feeds (one row, never two); tapping one
      shows that feed alone, tapping the tag brings every tag back. With unread articles in only one
      feed, Unread shows no chip row at all; pick All and it comes back. With unread articles in one
      tag but two of its feeds, that tag's chip shows, and tapping it shows the two feeds.
      Web app (narrow window): the same. The round **+**
      button at the bottom right (Feeds, Saved and the Inbox alike; no + in the search bar) opens Add: under the heading Add feed, RSS feed opens
      Add feed and Newsletter feed its page; under Save article, Save article opens the save sheet
      asking for the address. In a
      tag, a feed, Saved or the Inbox, Back goes up a level; on All, Back closes the app.
- [ ] **Archive from the reader:** a saved article in To read has an Archive button next to its
      list at the bottom; tapping it closes the article, shows Archived with Undo, and Undo puts it
      back. An archived article has no Archive button.
- [ ] **Saved:** tabs To read and All (archived articles too); the Liked chip and tag chips
      filter it. To read and All look like the feed list (Settings › View applies); a folder shows notes in two
      columns (picture, title, note or description, site, tags). Add link asks for an address and a
      folder. In the reader (#139): the top bar has the full-article button (lit while the full article
      shows; tap: the feed's text, tap again: the full article), Aa and ⋮, before and after saving;
      the bar below has Save on the left, or once saved the folder and the tags side by side (both
      icons in the same colour), and Share at the right end; nothing after the text (Open in browser is in ⋮); ⋮
      has Open in browser, Mark as unread and Remove from Saved (asks first, everywhere), no Tags. Web app: the same.
      Nothing says "Finished reading", in any language.
      Leave an article halfway and open it again: it opens where you were. Manage tags
      renames and removes folders (their articles go to the Archive, not back to To read) and tags. An app updated from a
      version with Bookmarks shows them in folders (their collection, or "Bookmarks").
      The Undo message after Mark all as read shows above the folder bar.
- [ ] **Mark as read on scroll** on: scroll down the Unread list; the articles that leave the
      top of the screen are marked read (their dot goes) but stay until you refresh. Scroll down,
      pull to refresh so new articles arrive at the top: they stay unread (#157).
- [ ] **What stays in the Unread list (#157):** open an article and go back, open one from Search,
      long press one › Mark as read: each stays, dimmed. Go to Saved and back, or tap the same feed again: they
      are still there. Pick another feed, switch Unread/All, or pull to refresh: they are gone.
      Mark all as read (✓✓ and its words) is the round button at the bottom right, in Unread and in
      All; scroll down and it shrinks to ✓✓, scroll up and the words come back. With nothing unread in
      the section it goes. + is in the search bar, before Settings, in Feeds, Saved and the Inbox.
      Tap Mark all as read: Unread empties ("All caught up"); Undo brings them back unread.
      The Inbox: the same button while something shared with you is unread.
- [ ] **Keep scrolling to the end:** turn on Settings › Feed › Mark as read on scroll, then
      scroll down through Unread. After the last article comes All caught up on the cookie; keep
      scrolling until it fills the screen: over the last bit a blue line runs round the cookie's
      outline as far as you scroll (back when you scroll up; nothing under an unread article); at the
      top the cookie fills grey-blue and pops, then the screen slowly becomes the All caught up page, the search bar and
      the switch sliding back in as it fades in, with Refresh, and the Mark all as read button gone. All (not Unread) and the
      setting off: the list just ends after the last article.
      Web app: the button is under the last article, in Unread, All and the Inbox.
- [ ] Saved rows (also archived ones and Saved hits in Search) are never dimmed and have no dot.
      Opening a saved article saved from a feed marks that feed article read, in both apps.
- [ ] Web app: pointing at an article in the list shows a round button that marks it read or
      unread; it stays in the Unread list after marking it read. **m** does the same for the open
      article; ⋮ in the reader offers Mark as read / Mark as unread.
- [ ] Two devices: let a read article drop out of a busy feed (or remove the feed) on one; on the
      other it stays read. Add the feed again: its read articles come back read.
- [ ] Import and export OPML (for example an Inoreader export); folders come along both ways.
- [ ] **+ in the search bar (#307):** in Feeds it opens the Add feed sheet (address, Tag chips
      starting on the tag shown, Cancel and Add); in Saved the save sheet asking for an address;
      not in the Inbox. Saved has no round button any more.
- [ ] **Sheets alike:** Save on a feed article: the sheet is headed **Save**, **To read** / **Archive**
      above the tags (To read picked), Cancel at the bottom left and **Save** at the bottom right
      with the icon of the choice. Organise on a saved article: headed **Organise**, the same choice
      showing where it is. Add feed, New tag, a highlight and Report a problem: Cancel at the
      bottom left. Manage feeds and Manage tags: Done at the bottom right. Edit tags is a text
      button, not a chip. Web: the same.
- [ ] **Tag chips (#314):** Feeds' and Saved's chip rows show each tag's icon. In the Add feed
      and Organise sheets the tags have their icons too, then **Edit tags**. New
      tag: name and icon, Save: the new tag is chosen. Edit: each chip gets a grip and a pen and
      Edit says **Done**; drag a chip by its grip onto another place: the order changes there and in
      the chip rows. Tap a chip: rename it (to another tag's name: they join), change its icon, or
      Remove (the trash can at the top right; it asks in a popup). Web app: the same, dragging with the mouse or ← → on a chip.
- [ ] **Manage feeds** and **Manage tags:** every row has a pen before its grip; tapping the row opens its edit page.
- [ ] **Settings** starts with two large buttons side by side, RSS feeds and Newsletter feeds (how
      many under each), then Manage tags across the width, then Account, Feed, Saved, Article view and
      Appearance; each page opens and back returns to the list. **RSS feeds** (the Manage feeds sheet,
      only RSS feeds; **Newsletter feeds** opens the page with every tag's address, as in + › Newsletter
      feed): the feeds as rows under a heading per tag (a
      failing one in red), each with a grip at the end; drag one by its grip up or down within its
      tag, and past another heading into that tag (or No tag, or an empty tag, "Drag a feed
      here"): the rows move smoothly one place at a time, the dragged one lifted with a shadow; it
      stays there after closing and reopening the sheet, and the sheet doesn't scroll while dragging; tap one: the Edit feed sheet (rename, another tag,
      the trash can at the top right asks Remove feed? in a popup), shown in the same sheet with a back arrow; Add feed the same. **Manage tags** (a sheet): the tags as
      rows with a grip at the end; drag to reorder, tap to rename, change the icon or remove; New tag.
      Dragging one kind leaves the other kind's feeds where they were in the tag. **Feed**: Mark as
      read on scroll, Hide articles with words, then OPML import and export. **Saved**: Instapaper.
      **Appearance**: Theme, Dynamic color and View. Web: the same in the Settings dialog.
- [ ] **Edit tags:** in Add feed, Edit feed and Save/Organise, Edit tags after the chips opens
      Manage tags in the same sheet, with a back arrow; rename a tag there, tap the arrow (or
      Back): back in the sheet, with what you typed, and the chip renamed. Never two sheets on top
      of each other. Web: the same in one dialog (Escape goes back a page); Settings › RSS feeds,
      Newsletter feeds and Manage tags are pages of the Settings dialog.
- [ ] **Header:** the tabs are secondary tabs (a thin line under the chosen one). Scroll the list
      down: the search bar, tabs and chips slide away; scroll up a little: they come back. Web: the
      same.
- [ ] **Swipe between tabs:** swipe the Feeds list left: Read; right: Unread. The same in Saved (To
      read, All). Web on a phone: the same with a touch swipe.
- [ ] **Hide articles with words, as chips:** type `WIRED coupon code` and tap **+**: one chip
      "wired coupon code" (not three). Add `crypto` with Enter: a second chip. Tap a chip's **X**: it
      goes, and the preview changes. Cancel: nothing changes; Save: the chips are kept, also on the
      web (and the other way round). Words left in the field when you tap Save are kept too.
- [ ] **Hide articles with words, combined:** type `WIRED coupon code` (with a WIRED feed): only
      WIRED's articles with "coupon code" in their title are in the preview, not other feeds' coupon
      articles nor WIRED's others. Save: they leave the list. Web app: the same.
- [ ] **Sheets don't close by accident:** in the Note sheet, a highlight's note and Report a
      problem, type something, then tap beside the sheet or swipe it down: the keyboard closes, the
      sheet stays with the text; again: then it closes. Cancel, Save and Done slide the sheet down
      instead of making it vanish. In the highlights list, tap one: it opens in the same sheet with a
      back arrow, which returns to the list. Web app: typing in a dialog, a click beside it ends the
      typing; a second click closes it.
- [ ] **Posts and other embeds** (an article with a Bluesky, Mastodon, Threads or Reddit post, or
      a Twitch video, Google map, CodePen or GIPHY): the post or map shows in the article, a post as
      high as it is (no big empty space, nothing cut off), its links open in the browser or app. A
      Mastodon post and a CodePen show a card first and load after a tap.
      Web app: the same.
- [ ] **Players show straight away** (an article with a Spotify, SoundCloud, Bandcamp or YouTube
      player): open it: the players are there at once, no card to tap first, and nothing plays by
      itself. Each shows whole (Spotify with its cover, SoundCloud with its play button, Bandcamp
      with its artwork and controls) and plays when you tap play. Web app: the same, with a click.
- [ ] **Saved mark in Feeds:** in Feeds, press and hold an article and tap Save: its card now shows
      a small tonal "Saved" label (with the Saved icon) at the end of its top line, in every list
      view. Archive it in Saved: the label stays. Remove it from Saved: it goes. Web app: the same
      (right-click › Save).
- [ ] **No black flash with players** (Android; an article with several players, such as
      Stereogum's "The 5 Best Songs Of The Week"): open it: the article area never goes black; each
      player's box shows, then its player once loaded. Back out: no black flash.
- [ ] **Settings sync between phone and web:** on the phone, turn on Always open the website and
      add a hidden word; sync. In the web app (same account, after a sync): both are the same there,
      and clicking a feed article opens its website in a new tab. Change the theme or the list view
      on one: the other keeps its own.
- [ ] **Hide articles with words** (Settings › Feed): type a word that is in a few recent
      titles (and add it). Under the field: "3 recent articles would be hidden:" and their titles with the feed,
      newest first, changing as you type; a word in no title: "No recent articles would be
      hidden." Cancel: nothing changes. Save: those articles are gone from the lists, the counts
      and the chips (Search still finds them). Web app: the same, in Settings › Feed.
- [ ] **Search:** chips: Feeds, Saved, then the tags. Tap **Feeds**: only feed articles, and a
      second row of chips with every feed (icon and name); tap some: only those feeds, tap again to
      let go; tap Feeds again: both kinds and no second row. A tag narrows feeds and Saved; with a
      tag picked the second row has only its feeds.
- [ ] **Dark mode** and **Settings › Appearance**: switch Theme and Dynamic color. Text stays
      readable, status bar icons stay visible (also on sepia and dark reader pages).
- [ ] **Rotation**: the screen keeps its state.
- [ ] **Language**: Settings › System › Languages › App languages › Reader › each language.
      All text is translated.
- [ ] **Large text**: Settings › Display › Font size at maximum. Nothing is cut off.
- [ ] **Back** gesture/button behaves as expected (also with the Text sheet open).
- [ ] **No connection**: pull to refresh shows how many feeds failed; stored articles still open.
- [ ] After a release: install the release APK over the previous release. It updates without
      losing feeds.

## Reading a crash from a release build
Release builds are minified, so stack traces show short names like `a.b.c`. Download
`content-<version>-mapping.txt` from the matching GitHub Release and decode the trace with R8's
`retrace` (Android SDK `cmdline-tools/latest/bin/retrace`):
```sh
retrace content-<version>-mapping.txt stacktrace.txt
```
Or ask Claude Code to do it: give it the stack trace and the version.

## Instapaper (by hand, on the released app)

Sign-in needs the real Instapaper, the Worker's secret and a verified App Link, so it can't be tested
in CI. Use the signed release build, not a debug APK (see `instapaper.md`).

- [ ] Settings › Manage tags › Instapaper › **Sign in with Instapaper** opens Instapaper; approving returns to the app
      with "Signed in to Instapaper", and Settings shows your user name.
- [ ] Right after signing in, everything in the Instapaper account appears in Saved (archived ones
      under Archive, Instapaper's folders as folders), and what was in Saved appears in Instapaper.
      Settings › Connected services says Saved is synced with your account.
- [ ] **Save** on a feed article: it appears in Instapaper's Unread list within seconds.
      Archive, like, tag and remove it in Reader: each change shows in Instapaper. Do the same in
      Instapaper's own app and pull down on the reading list: the change shows in Reader.
- [ ] File an article in a folder (also a new one): it moves to that folder in Instapaper (made
      there when missing); archiving it moves it to Instapaper's archive.
- [ ] An article that came in from Instapaper (or an added link) shows its full text in the reader,
      with nothing above the title saying where the text came from.
- [ ] Read an article halfway, leave it: Instapaper shows the same progress.
- [ ] **Sign out** returns Settings to "Sign in"; Saved stays.
- [ ] Signed out: **Save** keeps the article in Saved; the sheet offers Like and
      tags; the articles are still there after restarting the app.


## Sharing to Reader (#103)

- [ ] In Chrome, Share › **Content Dev**: only the save sheet slides up over Chrome; Reader's own
      screens don't open. **Save** shows where it went and you are back in Chrome.
- [ ] Share plain text without a link: "No link to save", and nothing else opens.
- [ ] Reader's own Share button doesn't list Reader itself.

## Web app: folders without an account (#119)

- [ ] Signed out, save an article, open it, tap the folder button and make a new folder: the article
      moves there, the sidebar lists the folder with its count, and Saved no longer shows it.
- [ ] Archive it: it leaves the folder, and the folder disappears with its last article.
- [ ] Sidebar › **Folders and tags**: delete a folder; its articles are back in Saved.

## Feed to Saved to folder or archive (smooth flow)

- [ ] In an article from a feed, tap **Save**: the sheet's heading says "Saved to To read", then
      **Folder** chips (To read and Archive with their icons, a thin line, then your folders),
      **Tags** with Like in front, and **Note**, then **Remove** (red) and **Save**. Tap a folder chip
      (the heading stays "Saved to To read"), or New folder and type one, and **Save**: it is in
      that folder. Type a tag without tapping + and tap Save: the tag is on it too. Pick another
      folder and swipe the sheet away instead: it stays in To read. Tap **Remove**: "Removed from
      Saved", and it isn't in Saved at all.
- [ ] Saved, filtered to nothing (Liked or a tag with no match): **Show all** brings the tab back.
      Add link from a folder tab starts in that folder. Empty To read on the web offers Add link.
- [ ] Removing a feed, a feed folder, a Saved folder or a tag asks first (both apps); Remove is red.
      Remove from Saved says "Removed from Saved".
- [ ] Organise (#304): Save in the reader, Add link and the share menu's Save all open a sheet
      headed Organise, with no Send with Content in it (both apps). Share a link from another app to
      a person at the top of the share menu: Send with Content opens with them picked, the button
      says Send. The sheet has no Don't save anywhere; the share menu's Save saves; its Send with Content only sends; its Add feed
      opens Add feed with the link. After saving, a tap anywhere but Open goes back to the other app.
- [ ] Send with Content: the people shared with before are chips with their picture and name;
      tap two: both are filled, Send is on. **Edit people** opens **People** in the same sheet
      (back arrow): type an address without a Content account and tap Add: it says so; one with an
      account: it is added and, back in the sheet, picked. The trash can forgets someone (also on
      the other device after a sync). With nobody yet there is only a tonal **Add someone** button. Web app:
      the same. Dragging a feed in Manage feeds
      and folders and dropping it: it glides into place, nothing jumps.
- [ ] Notifications on (phone): something shared with you shows its title, intro and sender,
      without a picture (nothing is downloaded before a tap), makes no sound, and opens the inbox.
- [ ] Web app: Escape closes a menu, then the article; shortcuts do nothing behind a dialog. On a
      phone, messages show above the bottom bar, and the round read button shows on every row.
      Moving a feed up or down in Manage feeds always moves it within its folder.
- [ ] Long press a feed article › **Save**: no sheet; "Saved to To read" with **Open** at once.
- [ ] **One message at a time:** long press › Save on one article, then quickly on another: the
      second message replaces the first, it doesn't wait for it to go.
- [ ] **Unread lets go of an empty chip:** in Feeds › All, tap a tag or feed whose articles are all
      read, then switch to **Unread**: no chip is chosen and the list shows every unread article.
      With a tag that has unread ones, it stays chosen. Web app: the same (the sidebar too).
- [ ] **Messages close when you leave them:** save from a long press, then tap anywhere else (not
      the message): it goes; scrolling the list doesn't close it. Save again, then open Saved or an
      article: it goes. Its **Open** or **Undo** still works. Remove a saved article from the
      reader's ⋮: the reader closes and "Removed" stays. Web app: the same with a click.
- [ ] **Highlights (#102):** in an article, press and hold a word, drag over a sentence and tap
      **Highlight** in the menu: it turns yellow. Select another and tap **Note**, type, Save. The
      bottom bar shows a quote mark with 2; tap it: both, with the note. Tap a marker: change its
      note or **Remove highlight**. A feed article you highlight appears in Saved › To read. Switch
      to the feed's text with the page button: the highlights are still there (or say approximate).
      Web app: select text with the mouse, pick Highlight or Note in the bar above it; click a
      marker to edit; a highlight made on the phone shows on the web after sync, and the other way.
- [ ] In a saved article the floating toolbar has no coloured buttons: **Archive** (box and word),
      then the icons **Like** (heart) and **Tags** (label); **Share** apart beside it, a button like + in the lists. Tap **Archive**: the article
      stays open, "Archived" shows with **Undo**, and Archive becomes an icon only (a box with an
      arrow: To read); tap it: back to To read. **Like**: the heart fills, and the article is under
      Liked in Saved. **Tags**: the Tags sheet. Under the title and details: **+ Note** (no note yet)
      and, with highlights, "3 highlights", no tags. + Note: the Note sheet, keyboard open; once
      written the note shows there as a block, and tapping it edits it; the Note sheet of a note has
      a trash can at the top right, which asks and then removes the note. "3 highlights" opens
      their list. Web app: the same.
- [ ] Open a feed article (not saved): the toolbar shows **Save** (word), and Share. ⋮ has Mark as
      unread and Show full article. Tap **Save**: no sheet opens; "Saved to To read" shows with
      **Undo** (tap it: the article isn't saved any more, Save is back). Save again: without leaving the
      article, the toolbar becomes Archive, Like, Tags, Share, and ⋮ has no Mark as unread or text
      switch any more, but **Remove from Saved** at the end. Web app: the same.
- [ ] **Add link** and a link shared from another app: the sheet asks for the address (or shows the
      link), **To read** / **Archive** (To read picked), **Cancel** at the bottom left saves nothing,
      and **Save** at the right. With Archive picked: "Saved to Archive"; else "Saved to To read".
- [ ] Long press a card in Saved › **Tags**: the tag chips only; **Cancel** changes nothing.
- [ ] **The reader's ⋮:** a feed article: Mark as unread, Show full article (or Show feed text),
      Open in browser, Sign in to this site, Report a problem, in that order; no page icon in the top
      bar. A saved article: these, then **Remove from Saved** (asks in a popup; once removed, the
      reader closes).
- [ ] Nothing in a sheet asks which service, and no sheet explains an empty field.
- [ ] **Save, the list icon and Open (#142):** nothing says "Read later", in any language; the
      navigation bar's Saved is a list icon, To read keeps the open book, and so do the one-tap Save
      buttons (the reader's toolbar, a long press; web: the same). After saving from the
      reader the message has no Open; after a long press › Save, Add link or a share (over Chrome) it has
      **Open**, which lands on that article. Web app: the same icons, and Open after Add link.
- [ ] Web app: **Save** in a feed article's menu saves at once, "Saved to To read" with **Open**; **Add link** in Saved opens the save sheet, with Cancel.
- [ ] Nothing swipes (#305): not feed rows, the Inbox or Saved. Long press a card in Saved › To
      read: **Archive** first (archived, with Undo), then Tags and Share. In Archive the first
      entry is **Back to read**. Web app: the same with right-click.

## Web app: Saved like Android's (#147)

- [ ] Saved shows **To read**, **All**, each folder and **Archive** as tabs, with **Liked** and the
      tab's tags as chips under them.
- [ ] A folder shows cards: your note, else the first highlight (with a quote mark), else the
      description (three lines), a glimpse of the note, the tags as chips, then the site, the
      highlight count and a heart when liked.
- [ ] In a saved article, the note button opens the note; write one and close it: the card in its
      folder shows it, it shows above the text, and Search finds it. A note written on the phone
      shows here after a sync, and the other way round.
- [ ] Nothing in Saved says Instapaper: Archive / Back to read, Like / Unlike, Folder, Tags, Note,
      Remove from Saved.

## Web app: the same Saved signed in or not

- [ ] Signed out, save a few articles and put one in a folder. Sign in with Instapaper: Saved looks
      the same (same tabs, same buttons); within a few seconds the articles are in Instapaper too, the
      filed one in its folder.
- [ ] Archive, like and tag an article in the web app: the change shows in Instapaper's own app.
      Change one in Instapaper and reload the page: the change shows in the web app.
- [ ] Sign out: Saved stays exactly as it was.

## Web app: an article whose site blocks loading

- [ ] Open a feed article from a site that blocks the web app (many big news sites do): instead of an
      empty page or a vague error, a box says the website doesn't let the web app load it, with
      **Read on website**. The feed's own text stays below it.

## One text per saved article

- [ ] Signed in on the phone and the web: save an article from a summary-only feed and open it on the
      phone (the full article loads). Open it in the web app: the same text, also when the site blocks
      the web app. A highlight made on one shows in the same place on the other.

## Feeds and Saved header (Android)

- [ ] Scroll the feed list or Saved: the area behind the folder tabs and chips stays the page's colour,
      with no grey band.
