# Architecture

## Overview

Content's Android app is a single-activity Jetpack Compose app. It downloads the feeds the user
subscribes to itself, keeps them on the phone, and shows them in a list and a reader. It works
without an account; with a Content account (`account.md`) feeds, read marks, Saved and settings
sync through the feed loader (`worker/`), which also serves the web app (`web/`).

```
MainActivity ─ RssReaderAppTheme ─ RssReaderNavigation (back stack: Home › Reader / Settings / Feeds)
                                        │ state ▲          │ clicks
                                        ▼       │          ▼
RssReaderApp ── SettingsStore ── DataStore "settings" (Preferences)
             └─ LibraryRepository ── Room "library.db" (Library ⇄ LibraryRows, data/db)
                        │
                        └─ FeedFetcher (HTTPS) → FeedParser / FeedFinder / Opml (plain Kotlin)
```

## Components

| Component | Responsibility |
|---|---|
| `RssReaderApp` | Application object: owns the stores and a process-wide coroutine scope, so a refresh survives leaving a screen. |
| `data/Library.kt` | The whole state of the user's reading: `Folder`s (the tags: a name and an icon), `Feed`s (each in at most one tag), `Article`s with read state and `Item`s (Saved). Immutable; every change (merge a download, mark read, remove a feed) returns a new `Library`. Plain Kotlin, unit tested. |
| `data/Items.kt`, `LibraryItems.kt` | One item per link (#106): Saved's place (to read, archived, a folder), liked, tags, note, highlights and reading progress. `ItemKeys` normalises links, so a feed article and its saved item share one key. The changes (save, archive, keep as bookmark, tags) are functions on `Library`. |
| `data/db/`, `data/LibraryRows.kt` | The Room database (`library.db`): tables for folders, feeds, articles, items, item texts (per source, on the device only) and a small `meta` table. `LibraryRows` turns rows into the `Library` and back, and `LibraryChanges` works out what a change needs to write. |
| `data/LibraryRepository.kt` | Holds the `Library` in memory and in the database (one change at a time, `update`), refreshes all feeds (four at a time), adds feeds, imports and exports OPML, and remembers which feeds failed. On first start it moves in the files of older versions (`LegacyLibrary`: `library.txt` through `LibraryCodec`, and Saved without an account). |
| `data/SettingsStore.kt`, `Settings.kt` | Theme, dynamic colour, reader style, Save and Share targets, list options (Unread filter, Mark as read on scroll, Hide articles with words), in Preferences DataStore. |
| `feed/FeedFetcher.kt` | The only network code: HTTPS GET with timeouts, a 10 MB limit and at most 5 redirects. |
| `feed/FeedParser.kt` | RSS 2.0/0.9x, RSS 1.0 (RDF) and Atom into `ParsedFeed`, with the platform XML parser (external entities off). Retries with HTML entities fixed. |
| `feed/FeedFinder.kt`, `FeedDiscovery.kt` | From what the user typed to a feed: normalise the address, try it as a feed, then feeds the page links to, then common paths. |
| `feed/ArticleExtractor.kt`, `feed/WebArticleExtractor.kt` | "Reader view": the web app's `web/src/lib/articleExtractor.ts` (Defuddle as it is, keeping only what the reader can show) finds the article. The Android build bundles it from `web/` into the app's assets (`bundleArticleExtractor` in `app/build.gradle.kts`), and `WebArticleExtractor` runs it in a hidden, offline WebView: it loads nothing from the network and gets the downloaded page as a string. `ArticleExtractor` holds the plain parts around it (the call, reading the result, the page's charset). One extractor and one Defuddle version (`web/package-lock.json`) for both apps. |
| `feed/ArticleBlocks.kt` | Splits article HTML into text, picture and embed blocks; finds article pictures; turns iframes into embed cards (YouTube, Vimeo, video, other). |
| `ui/reader/ArticleBlocksView.kt` | Hero picture, text blocks, inline pictures and embed cards. Pictures load with Coil (`RssReaderApp` is its `SingletonImageLoader.Factory`). |
| `data/FullArticles.kt` | Loads full articles for summary-only feeds and keeps them in the cache folder (300 most recent). The file names carry a version (`PREFIX`), raised when the extractor changes, so articles kept from before are extracted again. |
| `data/Anchors.kt` | Highlights anchored by quote (#102): making one from a selection, and finding it again in a text, exactly, roughly or not at all; typographic variants fold. The web app's `lib/anchors.ts` is the same. |
| `data/ArticleText.kt` | The reader's paragraphs as one text to anchor highlights in, and each highlight's marks per paragraph. The web app's `lib/highlightDom.ts` reads the page the same way. |
| `data/ScrollRead.kt` | Mark as read on scroll: which list articles that were on screen have scrolled off the top; and whether new articles arrived above the ones on screen, which sends the list back to the top (#394; web: `lib/scrollRead.ts`). |
| `data/MixedSearch.kt` | Search's one list: feed and Saved matches ranked together (whole query in the title, then words in the title, then newest), filtered by the kind; `SearchResults` is the Search tab's list (everything, newest first, without words) with its filters (`SearchFilters`: the kind, the feeds picked in the second chip row, a tag) and the tag chips; `ItemSearch` searches Saved (title, website, description, folder, tags, note, highlights). The web app does the same in `web/src/lib/search.ts`. |
| `data/ArticleFilter.kt` | Hide articles with words (#277): the entries from Settings (commas or new lines); an entry hides an article when each of its words is in the title or the feed's name (whole words, case ignored); Home lists, counts and chips use the library without those articles (`withoutHidden`); `preview` is what the setting's dialog shows while typing (how many it hides, the newest five). The web app does the same in `web/src/lib/articleFilter.ts` (its lists, counts and chips use `useListedLibrary`). |
| `data/ArticleSearch.kt` | Search: the stored articles whose title, feed name, author or text hold every word of the query (case and accents ignored), title matches first. |
| `feed/SiteIcon.kt` | Picks a website's icon from its home page (`<link rel="icon">`, `apple-touch-icon`, largest first; no SVG), or `/favicon.ico`. The repository looks it up once per feed (after a refresh or adding a feed) and stores it with the feed. `ui/home/FeedIcon.kt` shows it with a letter fallback. |
| `data/IconCatalog.kt` | Folder icons: the Material Symbols set in `assets/material_symbols.txt` (name, category, path data per icon; Apache 2.0, licence next to it), with search and the names of the icons folders had before. `RssReaderApp.iconCatalog` reads it once in the background; `ui/home/FolderIcons.kt` turns an icon into a vector. |
| `feed/FeedDates.kt`, `Html.kt`, `Opml.kt` | Date formats of real feeds; HTML clean-up, plain text and snippets; OPML read and write. |
| `ui/Navigation.kt` | Back stack (Home, Reader, Settings and its pages, Search, site sign-in), wiring between screens and stores, Saved's actions, the Add sheet, the Add feed sheet and the save sheet (both with tag editing inside, `TopicEditActions`), OPML file pickers, share hand-offs. |
| `ui/home/` | Article list with pull-to-refresh, loading placeholders, empty states, Mark all as read as the floating button (an extended FAB that shrinks while scrolling down, for the section shown: All, a tag or a feed; `MarkAllReadFab`, `ListEnd`), with Mark as read on scroll the list ending in All caught up as tall as the screen; a header (the search bar, the view switch and the chip rows) that slides away on scroll (`HomeHeader`); the navigation bar or rail (Feeds, Saved, the Inbox; `MainNavigation`, shared by Home and Search); `HomeBar.kt`: the search bar with + and Settings at its end, the view switch (`ViewSwitch`, a connected button group: Unread and All, To read and All), the chip row (`TagChips`: the tags then the feeds without a tag, or the chosen tag then its feeds); the Add sheet (`AddChoiceSheet`: Subscribe to feed or Save article); Saved (`SavedContent`); the inbox (`InboxContent`, #246, with `data/Sharing.kt`'s `Inbox`); a feed article's long press saves it to To read (no swipes, #305); the Add feed sheet (`AddFeedSheet`, and the dialog for the share menu); the search page (`SearchScreen`: feed articles and Saved in one list ranked by `data/MixedSearch.kt`, labelled Feed or Saved, with chips: Feeds, Saved, the tags, and with Feeds on a second row of the feeds). |
| `ui/reader/` | Reader screen, Text sheet, reader colours (theme, sepia, dark). `ReaderStyleControls` is shared with Settings. |
| `web/` | The web app (see `web/README.md`): `src/lib/` holds the logic (feed parser with Android-compatible ids, library with its items (`items.ts`, one per link, like Android's), search (`search.ts`, like Android's), Saved (`saved.ts`, the Android app's rules: tabs, filters, folders, cards), sync merge and the Content account with its live connection, IndexedDB storage (`libraryStore.ts`: an article and an item per record), feed loading through the Worker, Defuddle with a full-article cache, DOMPurify with embed cards, reader text settings, mark as read on scroll) and `src/lib/app.ts` the state the screens subscribe to; `src/components/` the screens. |
| `worker/` | The Cloudflare Worker the web app loads feeds and pages through (CORS): one address per request, https and public hosts only, feeds and pages only, the web app's origin only, rate limited, nothing stored or logged. It also swaps the Instapaper sign-in code and keeps the Content accounts: one Durable Object per account with the encrypted sync document and a live connection per open device (`src/account.ts`, `docs/account.md`). Article pages (`?kind=page`) are asked for as a browser asks (its Accept header and the reader's languages); a site that refuses (401, 403, 429, 451, 503 or a Cloudflare bot check) gets a 403 "blocked" answer, which the web reader turns into "this site doesn't let the web app load it" with Read on website. |
| `sync/` | Sync with the user's Content account (see `docs/sync.md`, `docs/account.md`): `SyncRows` and `ItemSync` (per-item sync of Saved and read marks: the rows, their three-way merge, and one round of reading changes and saving this device's), `SyncDocument` (the shared JSON document: folders, feeds, settings), `SyncMerge` (three-way merge with the last synced document, applied to the `Library` in one update), `SyncRound` (read, merge, save with the version read, merge again after another device's save), `AccountClient` (the account's calls over OkHttp, with the device key from the email sign-in), `LiveUpdates` (the WebSocket that says when another device saved), and `SyncManager` (syncs while the app is on screen: on coming back, live, every minute only while the live connection is down (`whileVisible`), a second after a change, on refresh and on request, with the timing in `SyncTiming`; keeps the base and its version; keeps what it last synced of the items in the database). |
| `data/Topics.kt` | Tags: a `Folder` is a tag of feeds (`Feed.folderId`) and of saved articles (`Item.tags`, by name) at once. `topicsForTags` gives every tag its tag (id `topic:<name>`, the same on every device) and joins tags with the same name, when the library is read and after every change; adding, renaming (on feeds and saved articles; to another tag's name joins the two) and removing a tag; counts and the tags' order for chips and sheets. The web app's `web/src/lib/topics.ts` is the same. |
| `data/FeedArrangement.kt` | The manage page as a flat list of folder headers and feeds: which moves are allowed while dragging, and turning the dragged order back into folder order, feed order and each feed's folder. |
| `ui/feeds/` | Tag and feed editing shared by the sheets and Settings (Manage feeds' rows under tag headings: `ReorderableSections.kt` with `data/SectionOrder.kt`; Manage tags' rows: the kit's `ReorderableColumn`): `TopicChips.kt` (`TopicChipRow`: the tag chips with Edit tags, or always editing in the Manage tags sheet, `ManageTopicsSheet`; `ReorderableChips`: chips with a grip and a pen, dragged among each other, for tags and feeds), `ManageFeedsSheet.kt` (the feeds as chips by tag, Add feed), `FolderDialogs.kt` (the tag sheet with the icon search, #256, and the Edit feed sheet, `FeedSheet`), the import guides (`ImportGuides.kt`), shown in Settings › Feed. |
| `ui/settings/` | Settings built from the shared `SettingsKit`: the main page has large buttons (RSS feeds, the Manage feeds sheet for RSS feeds, `data/FeedKinds.kt`, and Newsletter feeds, each tag's newsletter address, `data/NewsletterAddresses.kt`; Manage tags across the width) and lists the pages (`SettingsPage`), each a `SettingsPageScreen`: Account (email sign-in, sync and notifications, `AccountSettings.kt`), Feed (Mark as read on scroll, hidden words, OPML), Saved (Instapaper, `InstapaperSettings.kt`; the main page row says "Connected to Instapaper", `SettingsSummary.kt`), Article view (with Sites you're signed in to), Appearance (Theme, Dynamic color, the list view). |
| `ui/theme/` | The app's palette and the design kit. |
| `ui/ExternalApps.kt` | Browser, Android's share menu (More in Content's share sheet, without Content's own aliases), sending to one app, the apps that act on selected text (the reader's selection menu), Play Store intents. |
| `ui/reader/ShareSheet.kt` | Content's own share sheet (#251): Send with Content to the people as chips, as tags (`SendToSection.kt`; **Edit people** opens `ManagePeopleSheet` as a page of the sheet to add or forget someone), the apps picked most in it (`data/ShareApps.kt` ranks them; the counts stay on the phone), Copy link and More. |
| `ui/reader/ItemSheets.kt`, `SendToSection.kt` | Organise (#143, #304): the one sheet for saving and filing an article; it doesn't send (#304). Its `sendOnly` form is the share menu's Send with Content (`data/SendTo.kt`: who it offers, the button, one message for how sending went; tested). Report a problem is a sheet too (`ReportSheet.kt`). |
| `ui/DirectShare.kt` | The people shared with as sharing shortcuts in other apps' share menus (#235, #256: they open Send with Content, that person picked), kept out of the launcher; the launcher's menu offers the feed folders instead (`data/ShareShortcuts.kt`: `LauncherFolders`, #251). |

## Data flow

1. On start the repository reads the database (`library.db`); the list shows stored articles at once. Android's
   backup to the cloud gets a copy of it that stays under Android's 25 MB (`data/db/LibraryBackupAgent.kt`), which takes the
   library's place at the first start after restoring.
2. The first time the list appears after the app starts (and on pull-to-refresh), every feed is
   downloaded and parsed, and then all results are merged in one update (`Library.mergeAll`), so
   the list changes once, in date order. Dates in the future count as now. In the merge new articles are added unread, known ones keep their read state,
   and each feed keeps its newest 200 articles.
3. Screens observe `StateFlow`s (`library`, `settings`, `refreshing`, `problems`) and call
   repository functions on the app scope; the new state flows back to the screens.
4. Opening an article marks it read. If its feed text looks like a summary (under 1 500
   characters, or a teaser with a link to the article itself, such as "Read full article") and
   Load full articles is on, the reader fetches the article's page and shows the extracted article.
5. Read later (the reader's Save) saves the link to To read (`addToReadingList`), the same
   item as the feed article, and opens the sheet to like and tag it (`AddedSheet`); set to another
   app, it hands the link over with an `ACTION_SEND` intent instead. A link without a title gets
   the page's own (`LibraryRepository.describe`, `feed/PageInfo.kt`).
6. Content also takes shares (#97, #103), as three targets in other apps' share menus, each
   accepting `ACTION_SEND` with `text/plain` and reading the first web link and a title
   (`instapaper/SharedLink.kt`) on a see-through screen over the app that shared it; the rest of
   Content doesn't open. Two exported aliases of `SaveFromTabActivity`, told apart by
   `data/ShareShortcuts.kt` (`ShareTargets`): `ui.ShareActivity` (Save: the Organise sheet) and `ui.SendActivity` (Send with Content only, also for the people in the
   share menu). `ui.AddFeedFromShareActivity` opens Add feed with the link filled in. Content leaves
   all three out of its own share menu (`EXTRA_EXCLUDE_COMPONENTS`).
7. Web links open in a custom tab (#95, `ExternalApps.openInTab`, AndroidX Browser) with a Save
   action button. Its `PendingIntent` (mutable, so the browser can add the page shown as the data)
   opens `SaveFromTabActivity` with the link and title Content opened; `SharedLink.fromTab` keeps
   that title only while the tab still shows that page. That activity is see-through
   (`Theme.RssReader.Translucent`, not exported) and lands on top of the tab in Content's task: it
   shows the save sheet over it for the page; saving or closing the sheet finishes it,
   back on the tab.

## Patterns

- **Logic in plain Kotlin** (no Android types) so it runs in JVM unit tests: `Library`,
  `LibraryCodec`, `Settings`, everything in `feed/` except `FeedFetcher`.
- **Composables only display state and forward clicks**; screens get a state class and an actions
  class (`HomeState`/`HomeActions`, `SettingsState`/`SettingsActions`, `ReaderActions`).
- **One source of truth** per kind of data: the library in Room, settings and the sign-in in DataStore, exposed as `StateFlow`.
- **No navigation library:** a `Screen` back stack with a shared-axis transition, and a
  `SaveableStateHolder` so the list keeps its scroll position while an article is open. Home has
  one more inside it, per place (Feeds, Saved, the Inbox), so each keeps its scroll position while
  another one shows (web: `lib/listPlaces.ts`).

## Why this design

See [decisions.md](decisions.md): a database (Room) since the library holds saved articles with notes and highlights (#106), kept in memory as one value so the logic stays plain
Kotlin; no JSON library; no background work means no battery use when the app is closed.

## Saved and connected services

Saved (#107, #119) is the library's items with a reading list place (`data/Items.kt`,
`LibraryItems.kt`): each is in one place, To read, one folder (`Item.folder`, only while to read)
or the archive. `data/Saved.kt` gives its tabs and filters (`SavedTab`, `SavedFilter`: Liked, tags
that must all match, the type read from the link), folders and their counts, chips, saving from the
save sheet, filing, removing, renaming and removing folders, and `foldersToTags` (#187: a folder
becomes a tag when the library is read or a row syncs in). `data/ReadingLists.kt` gives
reading times and an item as a list/reader `Article` (with the feed article's text when the library
still has it). `ui/home/SavedContent.kt` shows it: To read and Archive with the feed list's
`ArticleRow`, a folder as notes (`NoteCard`, after Noter) in a staggered grid; `HomeBar.kt` the
view switch (`ViewSwitch`: To read and All) and the chip row; `ui/reader/ItemSheets.kt`
Organise (#304), and `ReaderScreen` its floating toolbar (`ReaderToolbar.kt`, shown by `ReaderToolbarVisibility`; `SavedBar.kt`: Archive in words (or the To read icon), Like and Tags as icons, then Share, none with a fill; `ReaderMenu`: what ⋮ offers, a saved article's menu as soon as it is saved,
#251) and reading progress.

`services/` connects a section to a service (#109): `ReadingListService` (the core every
reading-list service shares, the features it supports), `ServiceSync` (a three-way merge with the
service's articles as last seen, then sending what changed; failures keep everything and are tried
again), `ServiceManager` (when to sync, while the app is on screen; the service's own text). Only
`instapaper/InstapaperReadingList.kt` knows Instapaper (API v2 `since`, folders as tags, parsed text,
progress). `instapaper/` also holds `InstapaperClient` (API v2 over OkHttp, with pure parsing
helpers), `InstapaperAuth` (sign-in address, callback parsing, token swap through the Worker) and
`InstapaperAccount` (the token in its own DataStore file). Content is the library and a service is
somewhere it is also kept (#145): everything in Saved, both ways, highlights included, with nothing
to choose (#251). Connecting asks once whether to import what the service has (`ServiceStatus.ImportChoice`,
answered with `ServiceManager.chooseImport`; `ServiceSync.import` brings in everything, or marks it
all as seen); the answer is a synced record (`data/ServiceImport.kt`). Then `ServiceSync.run` keeps
everything in step per field (rows are what was last seen or sent, so a value is never sent back
right after it came in; both sides changed, the later change wins). `ui/settings/InstapaperSettings.kt`
is the Instapaper part of Settings › Saved and the import question. See `instapaper.md`.

## Navigation and settings: where everything lives

Reviewed when tags replaced folders and tags (2026-10-31), and again on 2026-11-01 with the owner
(tabs, one + and Settings' pages). The rule: **every place is the navigation bar, a tab or a chip
(no ☰ on Android); tabs are views of the same content, chips are filters; managing is in Settings' pages.**

| What | Where | Why there |
|---|---|---|
| Reading feeds, Saved, the inbox | Navigation bar: **Feeds**, **Saved** and, signed in, the **Inbox** with a badge while something is unread (on wide windows the rail; the web's sidebar) | The top-level destinations (two to five in the bar). The inbox was a bell in the search bar until it became a place of its own. |
| What you see | A view switch under the search bar (a connected button group on Android since 2026-12-05), the same in both: **Unread** / **All** in Feeds (`FeedTab`; All replaced Read), **To read** / **All** in Saved (`Saved.states`; All replaced the Archive); only the view shown is computed, and the list doesn't swipe sideways (`ViewSwitch`; the web: `ViewSwitch.tsx`, above the list on a narrow window, in the sidebar between the places and the filters on a wide one) | The two are the same articles narrowed, not separate pages, so not tabs; the same control as To read / Archive in the save sheet (owner's choice). The state chip with its menu (#205) hid the choice. |
| Narrowing what you read | One chip row under the tabs: the groups (tags and the feeds without a tag; Liked and tags), in the user's order, each only when it has something in the tab shown (the chosen one stays); in Feeds, while a tag is chosen, the same row holds only that tag and its feeds (`data/FeedChips.kt`, the web's `feedChipRow`; a feed too only with something in the tab shown) | Chips filter a collection. |
| Every place | The navigation bar (**Feeds**, **Saved**, the **Inbox**), then the tabs and chips. Settings is the search bar's last button (the account's picture or a cogwheel). The web keeps its sidebar | ☰ was dropped on Android (the owner's choice): it listed the feed places but not Saved's, and every place now fits the chip rows. |
| Adding | **+**, the floating button, in every destination (in the search bar until the owner moved it, 2026-11-01): the **Add** sheet asks, under **Add feed**, **RSS feed** (the Add feed sheet) or **Newsletter feed** (tag chips, then the chosen tag's email address with Copy and Share, a page of the sheet), and under **Save article**, **Save article** (the save sheet, asking for the address); the headings carry Feed's and Saved's icons (2026-11-11) | The + did different things in Feeds and Saved without saying so; asking first makes it the same everywhere, the Inbox included. |
| Going back | Back goes up a level: feed → its tag → All; Saved, the Inbox → Feeds | The hierarchy of places. |
| Search | The search bar; on its page one chip row: **Feeds** (a menu: All feeds, or some feeds ticked), **Saved**, a divider, the tags (`SearchFilters`, `SearchResults.topics`) | An action from every destination. One row instead of a kind row and a filter row: a tag is about both kinds, and picking feeds already says "only feeds". |
| Archiving what you read | The reader's floating toolbar: **Archive** in words while to read, the To read icon once archived (no fills); the article stays open, with Undo | Done with an article is the most common step after reading it: one tap, not Organise › Archive › Save. |
| Organising | **Manage feeds** and **Manage tags**, sheets (the web: dialogs) opened from Settings' large buttons: **RSS feeds** and **Newsletter feeds** side by side (always the same height: room for two lines of title), each Manage feeds with only that kind (`FeedKinds.only`; a drag keeps the other kind's feeds in their places, `FeedKinds.withOrder`; the newsletter one's button is New address), and **Manage tags** across the width under them. Manage feeds: the feeds as chips by tag, every tag shown (`ReorderableChipGroups`: drag to reorder or into another tag, `ChipOrder.slotAt`/`movedAcross`, stored with `moveFeedInto`; tap for the Edit feed sheet), Add feed. Manage tags: the tags as editing chips (`TopicChipRow(alwaysEditing)`: drag, tap for the tag sheet, New tag; a name already taken merges). The Add feed, Edit feed and Save/Organise sheets have **Edit tags** after their tag chips, which opens Manage tags as a page of the same sheet (`ContentSheet`: a sheet opened from within a sheet is a page of it, with a back arrow; it stops below the status bar and only closes on a swipe, a tap beside it or Back once the keyboard is closed and it has settled, `SheetDismissGuard`; the web's `Dialog` does the same) | Chips, like everywhere else, instead of list rows and a page per tag (the owner's choice). Sheets rather than pages, so they open from other places: Edit tags in a sheet comes back to that sheet as it was. Merging is renaming to the other's name. |
| Organising one article | The save sheet while saving; once saved, the reader's toolbar (Archive, Tags, Note, Like) and the small Tags and Note sheets; Remove in ⋮ | Where the article is. |
| Settings | Large buttons (RSS feeds, Newsletter feeds, Manage tags), then a short list of pages (`SettingsPage`), one per part of the app: **Account**, **Feed** (Mark as read on scroll, Hide articles with words, Move to or from another reader), **Saved** (Instapaper), **Article view** (with Sites you're signed in to, the paywalls), **Appearance** (Theme, Dynamic color, the list view); each a `SettingsPageScreen` with the same large top app bar. The web: the same in one dialog | The owner's choice (2026-11-01): one long list had grown too long; what is managed most is one tap away, and each page holds one subject. Restructured 2026-11-11 (owner's wish): a page per part of the app instead of Integrations and Article list, whose Mark as read on scroll and hidden words only apply to Feed; the list view applies to every list, so it sits with the theme. |
| First launch | Welcome: the Content account first (an emailed link signs in or makes the account), then Add feed or Import | The account keeps feeds and Saved on every device and in the web app. |
