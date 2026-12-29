# Design of Content

This app's own design choices. They apply to this app only (see CLAUDE.md, "Decisions stay in this repository"). Everything not covered here follows Material 3 (the material-design-3-ui skill).

- Icon: a C built from the feed symbol's parts (a dot and two thick, round-ended arcs), gradient
  `#4FC3F7` → `#0091EA` → `#0D47A1` (sky to navy) on plain white (icon roll-out 2026-11-22; scaled
  1.0936 in the foreground group so its furthest point is 26.3dp from the middle). Themed layer:
  the same C. The status bar icon is the themed layer cropped to fill 24dp (`ic_notification`).
  The web app's favicon and sidebar logo (`web/public/icon.svg`), its PWA icons and the Chrome
  extension's icons show the same C. Only the maskable and Apple touch icons have a (white)
  background; the other PWA icons (used on desktops) and the favicon are the C alone.
- Seed `#0091EA` (azure, the icon gradient's middle stop), tertiary from the icon's sky blue.
- Shape: Material 3 Expressive's nine-sided **cookie** (owner's choice, 2026-11-03), drawn by the
  app (`ui/CookieShape.kt`). Android only: the web app keeps its own design language. Empty pages show their icon on it instead of a circle
  (the empty state's `LocalEmptyStateBadge`, set in `Theme.kt`), and bigger: 112 dp with a 56 dp
  icon (owner's wish, 2026-11-08; the badge's `size`). As a page appears its cookie springs in and turns a few degrees into place, then stays
  still; the icon on it doesn't move.
- **Material 3 Expressive** (owner's choice for all Android apps, 2026-12-05, experimental APIs
  included): the theme is `MaterialExpressiveTheme` with `MotionScheme.expressive()` (springier
  buttons, switches, menus and sheets; page transitions keep their shared axis). Every one-of-a-few
  choice is the **connected button group** (`ConnectedChoice` in `ui/theme/ConnectedChoice.kt`:
  `ToggleButton`s with `ButtonGroupDefaults` connected shapes, the chosen one a full pill with a
  check, or with the option's own icon), not the older segmented button.
- **Pull to refresh** is Material 3 Expressive's loading indicator in its own size, colors and place
  (2026-12-29: 48dp, `primaryContainer`, a 38dp shape that morphs with the pull and then by itself, no
  shadow; before, a 32dp shape stood in the older 40dp spinner's box). There is no pull past the end of
  a list any more (2026-11-07). Only when new items came in does its circle, once done, smoothly become
  the cookie with "+3" for a moment. Loading the full article keeps Material's thin progress bar.
  Going somewhere (a next item) would never use the cookie.
- **Menus** (⋮ in the reader, a row's long press) are Expressive's: a rounded group that springs open,
  each item with its own corners (`PageMenu` in `ui/theme/Menus.kt`, 2026-12-29), not the older square
  `DropdownMenu`.
- **Shadows**: only what floats over content has one. The reader's toolbar and Share beside it share
  one height (3dp); the Mark all as read button keeps Material's.
- Signature element: the reader page. Its font (Sans or Serif), text size, spacing, background
  (Theme, Sepia or Dark) and Auto dark (dark page whenever the app is dark) are set in one Text sheet that is also Settings › Article view; the whole
  screen, top bar and system bar icons included, takes the page colour.
- Article titles in the reader are the hero text (bold, in the reader's font). Unread rows in the
  list use SemiBold titles and a primary dot; read rows use `onSurfaceVariant`.
- Tags: one way to group feeds and saved articles (a feed in one tag, a saved article in any
  number), each with a name, an icon and its place in the user's order, which every chip row and
  the sheets follow. **Manage tags** (a sheet, from Settings' large button and from **Edit
  tags** in the Add feed, Edit feed and Save/Organise sheets, over them) shows them as a
  reorderable list (2026-11-01, instead of chips: rows don't reflow under the finger): each row the
  tag's icon, its name and the grip at the end (`ReorderableColumn`); **New tag** after them, with **Done** at the bottom right as its
  changes are kept at once. **Manage feeds** (a sheet from Settings' RSS feeds or Newsletter feeds
  button, with only that kind of feed: `FeedKinds`; a drag keeps the other kind's feeds in their
  places) shows the feeds the same way: rows (site icon, name, grip at the end) under a heading per tag (Title Small,
  `primary`, with the tag's icon; then No tag; an empty tag says "Drag a feed here"); a row
  dragged under another heading moves into that tag (`ReorderableSections`, `SectionOrder`); a failing
  feed's name in the error colour; then Add feed; tapping a feed opens the Edit feed sheet (name,
  address, tag chips, Save; Remove is a trash can at the top right and asks in a dialog). Tag chips look the same everywhere (#314): a `FilterChip` with the
  tag's icon and name, no check mark, in Feeds' and Saved's chip rows and in the sheets. After the
  chips in a sheet, **Edit tags** is a text button with a pen (an action, so it doesn't look like a
  tag chip). In Manage tags drag a row by its grip to reorder; tap it for the tag sheet
  (name, icon, a trash can at the top right; a name already taken joins the two). Remove tag asks
  in a dialog over the sheet. The web: still chips with a grip (← → on a focused chip) in dialogs, for now.
- Terms (owner's choice, 2026-11-11): **Feed** (the destination) holds two kinds of feed, an **RSS
  feed** (a website's) and a **Newsletter feed** (an email address of your own, docs/newsletters.md);
  **Saved** holds saved articles. The + sheet, Settings and Manage feeds use these words.
- **Grouped look** (the owner's choice, 2026-12-04; Android only). Settings and other lists of rows
  sit on tiles in `surfaceContainer` on the lighter page (`surface`). Tiles that belong together
  form a group: 20dp corners on the outside, 4dp corners between two tiles, a 2dp gap that shows the
  page, 16dp from the sides of the screen, and never a divider line (`ui/theme/Tiles.kt`). Row
  titles are Title Medium; a section label is Label Large in `primary`, lined up with the text
  inside the tiles. Screen titles are bold: `titleLarge` is SemiBold in the theme (top bars, sheet
  headings, empty pages), and a settings page has a large bold title that shrinks into the bar on
  scroll; on a wide window Back and the title start where the page's centered column does. The Back button of a settings page is an arrow in a round `surfaceContainerHigh`
  container; every other top bar icon is a plain icon button. A switch shows a check mark in its
  thumb while it is on. A choice between two or three options is a row of connected buttons
  (Theme, View, the reader's Font, Spacing and Background). A page whose first row already names
  its subject has no label above it (Account while signed out, Saved before Instapaper is
  connected). On a bottom sheet a group of tiles is `surfaceContainerHigh`, one step darker than
  on a page, as the sheet itself is darker (a newsletter feed's senders). The article lists keep
  their own rows: unread on `surfaceContainer`, read on `surfaceContainerLow`.
- Settings (the owner's choice, 2026-11-01, instead of one scrolling list; restructured
  2026-11-11; grouped look 2026-12-04): one group of three large tiles at the top, each with its icon on a `secondaryContainer`
  circle, the name and how many: **RSS feeds** and **Newsletter feeds** side by side (Manage feeds
  for RSS feeds; Newsletter feeds the same page as + › Newsletter feed: the tag chips, then the chosen tag's address large on `surfaceContainerHigh` with a filled Copy address and an outlined Share, and what its feed has received), then **Manage
  tags** across the whole width under them (the icon before the text). Then the pages, one per
  part of the app, each a `SettingItem` with a Material Symbol, its title, its state when it has one (Account: the
  address; Saved: Connected to Instapaper; Appearance: theme · list view; Feed and Article view
  none) and a chevron, in two groups (Account on its own, then the other four): Account (sign in with an emailed link; signed in, who, the last sync or what went wrong,
  Sync now, Sign out and Delete synced data in the error colour, which asks first), Feed (what only
  Feed's articles do: Mark as read on scroll, Hide articles with words, then Move to or from another
  reader), Saved (Instapaper), Article view (with Text and Sites you're signed in to), Appearance
  (Theme, Dynamic color, then the list view, which every list uses: Feed, Saved, the Inbox, Search);
  then the footer. The web: the same in one dialog, a page replacing the list with ← Settings above it. Every page is a `SettingsScaffold` with the
  page's name in the large top app bar and its sections inside.
- A longer explanation under a group (what the account does, what connecting Instapaper does) is
  footer text with the info icon above it (`SettingsExplanation`, Android; the owner's choice
  2026-12-05, after Assistant). The app has no illustrations: its settings set up nothing outside
  the app that a picture would make clearer, and its empty states keep their icon.
- Folder icons come from the whole Material Symbols set (outlined, rounded), picked with a search
  field and a grid in the folder sheet. The app's other icons (the reading list's To read (an open
  book), Liked, Archive (a box) and tags included) use the same outlined, rounded style; only an icon that
  shows something is on is filled (a selected destination, the Like heart once liked). Saved and
  the Save action use Material Symbols list (#142): Saved is more than a reading list, so the open
  book stays on To read only.
- Navigation (#113): a navigation bar at the bottom (a navigation rail on windows 600dp and wider)
  switches between the destinations, Feeds (feed symbol), Saved (a list) and, signed in, the Inbox
  (a bell, with Material's small badge in primary while something in it is unread; it was a bell in the search
  bar before). Search is
  an action in the top bar of both destinations (a magnifier) that opens one search page for
  everything: the field in its top bar, filter chips above the results (**Feeds** and **Saved**,
  toggles; a divider; the tag chips; with Feeds on, a second row of every feed as a chip with its
  icon, several can be picked, 2026-11-02, instead of a menu with check boxes), and the results as one list of article rows ranked by relevance, each with a small label
  (Feed or Saved). It is not a navigation bar item: it acts on the content of both
  destinations rather than being a place of its own. **Android has no ☰ drawer** (the owner's
  choice): Feeds, Saved and the Inbox are the navigation bar, and every place inside them is a chip.
  The search bar starts with the magnifier and ends with Settings: the account's picture
  (Gravatar, 32dp circle) while signed in with Show images on, else a cogwheel. The web's sidebar is
  always on screen, so there both sections stay open until you fold one, and stay as you left them.
  Back from Saved, the Inbox or a feed section goes to All articles.
- Three levels, the same in Feeds and Saved: the navigation bar says where (Feeds or Saved); a
  **connected button group** under the search bar (the same as To read / Archive in the save sheet, full
  width with 16dp sides; on the web's wide window in the sidebar) says which view (Feeds: **Unread**
  and **All**; Saved: **To read** and **All**); one row of chips under it says which group: the tags in Feeds (in All, with the small badge in primary at the end of a chip with something unread), Liked (heart),
  Newsletters (an envelope, with the same small badge in primary while one is unread) and the tags in Saved, in the tags' order, each only when it has something in the tab shown (the
  chosen one stays). Group chips have no check mark and chosen ones keep their weight, so a chip
  never changes width and the row never moves (#208). There is no X (Material 3's filter chips: an X is an input chip's "remove"; the web dropped
  its X too, 2026-11-01; one group at a time: tapping
  the chosen one again lets go) and no manage icon at the end (#307). In Feeds the feeds without a
  tag follow the tags in the same row, after a divider, as filter chips with their site icon
  (16dp). While a tag (or one of its feeds) is chosen, the **same row** shows only that tag (lit),
  then after the divider its feeds the same way (#338, owner's choice: one chip row, never two): tap
  one to show it alone (its tag stays lit), tap it again for the whole tag; tap the tag to let
  go, and every tag comes back. The web does the same (its row has the feeds without a tag too). Feeds' row only shows when a chip would narrow the list: not with a single
  chip (it would show what the list already shows), unless something is chosen or that chip is a tag
  with two or more feeds in the view (it leads to them). The chips sit right under the switch (their
  touch area is the gap). So every place is one or two taps from the list. **+** is an icon button in the search bar,
  before Settings, the same in Feeds, Saved and the Inbox (back there since 2026-11-07, owner's choice): the Add sheet: under a
  heading **Add feed** (Title Small, `primary`, with Feed's icon) the rows **RSS feed** and
  **Newsletter feed**, under a heading **Save article** (with Saved's icon) the row **Save article**
  (2026-11-11, owner's choice); each row `surfaceContainerHigh` with its icon on a
  `secondaryContainer` circle and a line saying what it does. **Mark all as read** is the FAB
  in Feeds and the Inbox (2026-11-07, owner's choice from mockups): Material 3's extended FAB in its
  corner (`primaryContainer`, ✓✓ and "Mark all as read"), which shrinks to ✓✓ while the header has
  slid away (scrolling down) and grows back with it; with nothing unread in the section shown (in the
  Inbox: nothing shared with you) it goes; it only marks that section. With Mark as read on scroll on,
  Feeds' Unread list ends in **All caught up** on the cookie (as on the empty page), as tall as the
  list's window, so scrolling on takes the last articles past the top and marks them. Over the last
  240 dp of scrolling its cookie (the page's size) shows as an `outlineVariant` outline with a
  3 dp `primary` line running round it from the top, clockwise, as far as you've scrolled (the old
  pull's line, owner's wish, 2026-11-08); the ✓✓ and the title come in with it (eased), and nothing
  shows under an unread article. At the top the line closes, the cookie fills in `secondaryContainer`
  (the page's grey-blue, owner's choice over `primary`), pops with a bouncy spring, turns 8°, and the
  ✓✓ springs in; 450 ms later the list becomes the All caught up page itself, fading in slowly
  (700 ms) while the header slides back in over the same time, with Refresh, as after Mark all as
  read: no tap needed. The web
  app keeps Mark all as read as an outlined button under the last article (no FABs there), in Unread
  and All too, and has no All caught up end (a web page can't scroll past its end).
- An article in Saved shows a tonal **Saved** label (Saved's list icon and the word, in
  `secondaryContainer`, the same kind of label as Search's Feed / Saved) at the end of its card's
  top line in Feeds.
- Saved's lists look like what they are for: To read and All are read through, so they use
  the feed list's rows and its view setting (Small, Medium, Large), with no line above them (their
  number is on the switch); a folder is a collection to browse, so its items are notes in Noter's style:
  `OutlinedCard`s on `surface` in a staggered grid (cells at least 160dp: two columns on a phone),
  the picture on top (96dp, cropped), the title (Title Medium, Medium weight, the reader's font, up to
  three lines), the first highlight (a `primary` quote mark and the reader's font in `onSurface`) or
  else the description (Body Medium, `onSurfaceVariant`), up to three lines either way; then your
  note, small (Label Medium, italic, `onSurfaceVariant`, a note icon, up to two lines); the tags as
  small chips (Label Small on `secondaryContainer`, small shape); then the site's icon and name, a
  marker icon with the highlight count and a heart when liked (#208).
  The reader's actions follow one rule (#139): the top bar is this reading (Back, the
  full article as an `IconToggleButton`, on while it shows, but not for a saved article, which
  always shows the whole article (#208), then Aa and ⋮); a **floating toolbar** (Material 3's
  floating toolbar, built from a `Surface` and a `Row` as Material 3 1.4 has none: a pill on
  `surfaceContainer`, 64dp high, 16dp above the bottom, in the middle) is this article in your
  library (2026-11-02, owner's choice): **no button has a fill**, all are in the toolbar's neutral
  colour (`onSurfaceVariant`); the next step stands out by its words. Before it is saved: **Save**
  (icon and word), the highlights, and **Share** apart, a FAB beside the pill in the same
  style as + in the lists (2026-11-07, owner's wish; Material 3's floating toolbar with a FAB). Saved: **Archive** (the Archive's box and its word; one tap archives it, the
  article stays open and shows Archived with Undo, #331) while it is to read, or only the unarchive
  icon (named To read, on a long press as a tooltip) once archived; then **Like** (an icon toggle, a
  heart filled while liked), **Tags** (the label icon: the Tags sheet) and **Share**. Right after
  Save in the reader the toolbar and ⋮ are a saved article's at once (`ReaderMenu`). What describes a
  saved article sits under its title and details (`SavedHeader`): an assist chip **+ Note** while it
  has none (the Note sheet; a note's sheet has the trash can at the top right, asking first) and with
  highlights an assist chip with the quote mark and how many (their list); a note shows below as a
  `surfaceContainerHigh` block, tapped to edit. Its tags are not shown there (the toolbar's Tags).
  There is no Organise sheet any more; **Remove from Saved** is in ⋮. The web's ghost buttons
  follow the same layout. It slides away while reading down and comes back scrolling up, at the top and
  at the end of the article; the text keeps room under its end, and messages show above it. The text ends
  with Read on website and nothing else. ⋮ holds the rare ones: Mark as unread and the text switch
  (only before it is saved), Open in browser, Sign in to this site (only while not signed in to
  it), Report a problem, Remove from Saved (only once saved).
- Highlights (#102): **Highlight** and **Note** come first in the menu over selected text, then
  Copy, Share, Select all and the apps that act on text (#251; the web: a small bar above the
  selection). A highlight is a marker yellow (`#FFD54F` at 45 %, 28 % on the dark page, where the light text on it was hard to read)
  behind the text, lighter and underlined when only found roughly; tapping it opens a
  `ModalBottomSheet` with the quote (a `primary` bar at its left, italic), its status, the note
  field, Remove highlight, Cancel and Save. With highlights, the floating toolbar has a quote mark and the
  count before Share, which opens the list.
- Save is the action's one name (#142), in the reader's floating toolbar, the long-press menus and the sheet's button;
  "Read later" names nothing. In the reader Save is one tap (2026-11-02, owner's choice): no sheet,
  as the toolbar then has Archive, Like and Tags; a snackbar says "Saved to To read" with **Undo**.
  Elsewhere the sheet opens, and after it a snackbar says "Saved to …", with **Open** (to the
  article in Saved): after a long press, Add link, or a share from another app (where the snackbar
  is all of Reader that shows).
- One **Save and share** sheet (#143, #256), wherever you meet an article: a `ModalBottomSheet` with,
  in this order, what is being saved (only before the save: the address field for Add link, or a
  shared link's title and site; no list to pick since #305: the Archive is a state, chosen by the
  buttons), **Tags** in one
  row (Like, then every tag in use as a `FilterChip` without a check mark, in a steady order so
  nothing moves when one is chosen, then a New tag `AssistChip` that opens a field to make a new
  one), **Note** with the room, then, signed in, **Send with Content**:
  the people as chips, the same way as tags (2026-11-02, owner's choice, instead of an
  email-style To field): every person shared with before as a `FilterChip` with their Gravatar
  picture (or first letter) and name, no check mark, tap to pick several; then an **Edit people**
  text button with a pen (as Edit tags; while there is nobody, a tonal **Add someone** with a + instead, as New tag), which
  opens **People** as a page of the same sheet (as Manage tags): each person as a `ListItem`
  (picture, name, address) with a trash can that forgets them, then an outlined **Email address**
  field across the page (Material's standard 4dp corners; the error under it) and under it, at the
  end, a tonal **Add** that checks for a
  Content account first and picks them at once. Section titles in Title Small, `primary`.
  **Cancel** sits at the bottom left (`SheetActions`), in this sheet and every other one (Add feed,
  the tag sheet, a highlight, Report a problem; Remove, in the error colour, next to it), and the
  main button at the bottom right; the heading is only the title (`SheetHeader`). Above the tags a
  connected-button **To read** / **Archive** choice (To read to start with when saving); **Save** (filled,
  only the word since 2026-11-02: the choice above has the icons) says **Save and send** or **Send** when
  sending: closing the sheet is Cancel, so only the button changes or sends
  anything; the heading is **Save** while saving. For an article saved before the same sheet opens
  as **Tags** (only the tag chips: the reader's Tags button, a row's long press) or **Note**
  (only the note); To read / Archive and Like are the reader's toggles. Right after a save
  Cancel (or closing the sheet) saves and sends nothing, so it takes the save back. Remove from Saved
  asks first in a dialog, and is only in the reader's ⋮: not in its toolbar nor in a row's long press
  (Archive, Tags, Share), so it stays rare and deliberate (2026-11-01); no Undo. Edit feed and the
  tag sheet have Remove as a trash can at the right end of the title row, asking first in a dialog. A
  folder or tag still being typed is taken by the button. One snackbar says where it went and who
  got it ("Saved to To read · Sent to …"). Other apps' share menus have three targets: Save and share
  (the same sheet), Send with Content (the sheet with only Send with Content,
  headed so) and Add feed (the Add feed dialog with the link). A person picked in Android's share
  menu opens Send with Content with them picked. After a save there, a tap anywhere but Open closes
  the message and goes back to the other app.
- Sheets and dialogs (#256): a bottom sheet for anything done with an article or that needs room
  (Save and share, Add feed with its tag chips (#307), Content's share sheet, highlights, Aa,
  Report a problem, the folder sheet with its icon search); a dialog only to confirm something or
  type one name (remove, rename, Add feed from the share menu); editing a feed is a sheet, like Add feed. No dialog opens on top of a sheet,
  except to confirm a removal (Remove feed?, Remove tag?, Remove from Saved?: the owner's choice,
  2026-11-01, a question pops up instead of sitting in the sheet's text), and no sheet on top of another (#323): a sheet opened from within one (Edit tags in Add feed, a
  feed or Add feed in Manage feeds, New tag in Manage tags) becomes a **page of the same sheet**,
  its header a back arrow and the title (`ContentSheet`, `SheetHeader`); the arrow or Back shows the
  sheet under it as it was. The web: the same in one dialog (Escape is Back there), and Manage feeds
  and Manage tags open as pages of the Settings dialog.
- Content's share sheet (#251): a `ModalBottomSheet` with the article's title and site, **Send with
  Content** the same To field as in the Save and share sheet, then a full-width Send button, then the apps as 48dp icons with their names,
  four to a row, Copy link and More last.
- Site icons sit on a fixed light tile (`#F4F4F4`, rounded, 10% padding) in light and dark mode,
  so logos drawn for light browser tabs keep their contrast; the letter fallback uses
  `tertiaryContainer`.
- Article list: three views (Small, Medium, Large card with a 16:9 picture). Unread rows sit on
  `surfaceContainer`, read rows on `surfaceContainerLow`; the feed name is in `primary`. Rows and
  cards don't swipe (#305): a long press holds their actions (Mark as read, Save, Share; in Saved
  Archive or Back to read first). There is no ⋮ menu (refresh is pull-down; adding
  feeds lives on Manage feeds). Unread and All are the switch above the chip row (the chips: 16dp
  sides, 8dp above and below, like the chips in Search). Unread, and To read in Saved, have how many are in
  them in a badge after the word ("999+" at most, none for 0): Material's large badge in `primary`, the other way
  round (`onPrimary`) on the chosen button; on the web shadcn/ui's neutral badge; the list doesn't swipe sideways. The web app has the same switch. The top bar holds only icon buttons, as Material 3's top app bar does.
  In a narrow window the web app has the same Feeds | Saved navigation bar at the bottom.
  Settings is the last button of the search bar (the account's picture or a cogwheel).
  The header (the search bar, the switch, then the chip row) is one block that slides away
  while scrolling down and comes back as soon as you scroll up (Material's "enter always"; the web
  app too since #323),
  staying on `surface` while articles pass under it (no grey band behind the tabs and chips, owner's
  choice); articles sit under sticky day headers (Today,
  Yesterday, date) in `primary` Title Small; Mark all as read is a button at the end of the list. The web
  app's sidebar and favicon use the app's logo (the launcher icon's C on its own: no circle or
  white tile).
- Settings starts with RSS feeds, Newsletter feeds and Manage tags, then the Account page; Feed holds OPML, Saved Instapaper. The first screen,
  signed out, is a welcome with the email sign-in first. See docs/architecture.md, "Navigation and
  settings: where everything lives".

### Other platforms (planned)

Reader may get a web app and later an iOS app. The brand is shared; the design language is
each platform's own, so no app feels like a port.

- Shared on every platform: the icon, the seed colour and tertiary sky blue, the wording (Unread |
  All, folders, Mark all read, Save, Share), the flows (folders as peer views of one article list,
  swipe or a quick action to toggle read, the reader page with its Text settings) and the tone.
- Android: Material 3, everything above.
- Web: [shadcn/ui](https://ui.shadcn.com) (Radix primitives with Tailwind), themed with the seed
  colour; a neutral look that copies neither Android nor iOS. Wide screens use three panes:
  folders and feeds in a sidebar, the article list, the open article. **No Material on the web**
  (2026-11-04, after an audit found it had crept in): the same behaviour as Android, in shadcn/ui's
  parts. Where Android has a Material part, the web uses:

  | Android (Material 3) | Web (shadcn/ui) |
  |---|---|
  | Filled tonal button | `secondary` button (neutral) |
  | Pill buttons (full round) | `rounded-md` buttons, `h-9` |
  | Connected button group with a check (Unread / All, To read / Archive) | Tabs list: muted track, the chosen one raised on `background`, no check |
  | Large badge in `primary` (the count on Unread and To read) | Badge, neutral (`ui/badge.tsx`), as in shadcn/ui's tabs list |
  | Filter chip with a check | Toggle (outline): bordered, `accent` when on, no check |
  | Navigation bar with a pill behind the selected icon | Plain tab bar: selected in the text colour, the others muted |
  | Navigation drawer items (pills) | Sidebar menu buttons (`rounded-md`, `accent` when chosen) |
  | Search bar (56 px, full round) | An input-style field (`h-9`, bordered) with the `/` shortcut shown |
  | Snackbar (dark, centred, text action) | Toast (Sonner's look): card colour with a border, bottom right, a small button |
  | Dialog actions as `primary` text buttons, Cancel bottom left | Footer at the right: Cancel (outline) then the main button; × at the top right |
  | Floating toolbar in the reader | Actions in the reader's top bar, before Aa and ⋮ |
  | `primary` list subheaders (Today, Settings sections) | Muted small headings / semibold headings |
  | Icon in a tinted circle (settings tiles, empty states) | Bordered cards with a muted icon; empty state: icon on a small muted square |
  | `primaryContainer` / `secondaryContainer` tints | `accent` and `secondary` are neutral; only `primary` is blue |
  | Shape scale (12–28 px corners), Expressive shapes | shadcn's radii (`--radius-lg` 10 px, `md` 8 px) |
  | Springy, bouncy motion | Short ease-out fades and zooms (≈200 ms) |

  **The family look, in shadcn/ui's parts (2026-12-04).** The owner's apps share a few ideas, each
  in its platform's own language. On the web:
  - Two tones: the page (`background`) is a light grey-blue, what you read or change sits on white
    cards (`card`). The sidebar and the article list are on the page tone, unread rows and the open
    article on white. Dialogs are on the page tone, their content in cards.
  - Rows that belong together share one bordered card with a line between them
    (`web/src/components/ui/group.tsx`: `Group`, `GroupLink`, `GroupRow`, `GroupBody`). Settings keeps
    its large buttons (RSS feeds, Newsletter feeds, Manage tags) and lists its pages as one group of
    rows; a page is one or more groups. Every row has its icon
    in the muted colour, a title and, where it helps, one line under it.
  - Dialog and empty-state titles are bold (`text-xl font-bold`); group labels stay small and
    semibold in the text colour, never blue.
  - What you should know is an alert bar (`ui/alert.tsx`): icon, one sentence, at most one button.
    `warning` (amber icon and edge, text in the text colour) for a feed or full article that
    couldn't load, `error` for a sync that failed.
  - An empty place says what it is: icon on a muted square, a bold title, one sentence, and a button
    where there is something to do. The reader pane does this too ("No article open").
  - The corners, buttons and colours stay shadcn's: 10 px and 8 px, no pills, only `primary` blue.
  The browser extension's popup uses the same two tones and one card.
- iOS: Apple's Human Interface Guidelines with standard SwiftUI parts (navigation bar, tab bar or
  sidebar, swipe actions, sheets).
- Shared code is the logic (feeds, library, read state, sync), not the screens.
- Where connected buttons get less than 112dp each (scaled with the text size: a three-way choice with large text), they use 8dp side padding and the chosen one shows only its fill, without the check, so a word never breaks in the middle ("Syst-em" before 2026-12-05).
