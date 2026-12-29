# Usage guide

## First launch

The app starts with **Welcome to Content**: sign in with your email address first (type it and tap
**Email me a sign-in link**). The same link makes your account when you are new, and from then on
your feeds and Saved are the same on every device and in the web app (see Sync between devices).
Under it, **Or start on this device only**: **Add feed**, or **Import from another reader** (OPML).
Signed in without feeds yet, the screen says **No feeds yet**, with Add feed and Import.

## Adding feeds

Content has two kinds of feed, both read in **Feed**: an **RSS feed** (a website's) and a
**newsletter feed** (an email address of your own whose newsletters arrive as articles). Tap **+** in
the search bar at the top (in Feed, Saved or the Inbox: it is the same everywhere; on the web, **+**
at the top of the list). Under **Add feed** pick **RSS feed**. (Also: **Add feed** on the empty
screen, or in Settings › **RSS feeds**.) The other choices: **Newsletter feed**, also under Add feed
(see Newsletters below), and, under **Save article**, **Save article**, which saves one article by
its address (see Saved). The **Add feed**
sheet opens: type an address, pick its **Tag** (**No tag**, or one of yours; it starts on the
tag you are looking at), and tap **Add**. **Edit tags** after the tag chips shows Manage tags
in the same sheet; its back arrow (or Back) brings you back to Add feed as you left it (see Tags). As the address, any of these work:

- a feed address (`https://example.com/feed.xml`);
- a website (`example.com`): the app looks for the feed the site announces, then tries common
  places such as `/feed` and `/rss.xml`;
- a `feed://` link.

Addresses are always opened over HTTPS. A site that only works over plain `http://` can't be
added (Android blocks unencrypted connections).

After adding, the list switches to the new feed. The app also looks up the website's small icon
(favicon) and shows it next to the feed's name in the list, its chip, Settings and the reader.
Until it is found, or when a site has none, the first letter of the feed's name is shown. Icons
sit on a light tile, so dark logos stay visible in dark mode.


### Newsletters

With a Content account, **every tag has its own email address, and so does No tag**, such as
`content+k7q2m9abcdef@in.wim.to`. Newsletters sent to one arrive as articles in that tag's
**Newsletters** feed, like any feed's: unread, Mark all as read, the dot on the tag's chip. Such a feed
has an envelope as its icon. Each newsletter in the list and in the reader shows who sent it instead,
with the icon of the sender's website and a small envelope on its corner, so it still reads as a newsletter (the envelope while that icon is unknown, as for newsletters
that arrived before 2026-11-15, or the first letter of the sender when the website has none). **+** › **Newsletter feed** and Settings › **Newsletter feeds** show the
same page, **Newsletters**: pick a tag with the chips (No tag first), and the page shows that tag's address with
**Copy address** and **Share**, and how many newsletters its feed has received and when the newest
came. Under the address, **How to use it** explains the three ways: enter the address in a new
newsletter's sign-up form, change your email address on the account page of one you already get, or
forward a sender's emails to it with a filter in your own mailbox. A Newsletters feed with nothing in
it yet says so and offers **Show address**, which opens this page on that feed's tag. For another address, tap **Edit tags** and make a new tag: it gets its own address straight
away and is chosen. An address can't be made,
renamed, moved or removed by hand, and its Newsletters feed doesn't appear in RSS feeds' Manage
feeds: both come and go with their tag. Removing a tag removes its address (mail to it is then
refused) and its Newsletters feed; its confirmation says so. Content keeps the newsletters in your
account, see PRIVACY.md. Without an account, the page offers **Sign in**.

**Get a new address.** When an address gets spam, tap **Get a new address** under it and confirm.
The tag gets a new address at once; its Newsletters feed and the newsletters in it stay as they are.
The old address keeps working for 14 days, so you can change it at the newsletters you want to keep
(the page says until when); after that, mail to it is refused.

Unread and saved newsletters stay: a Newsletters feed keeps every newsletter you haven't read yet
and every one you saved (or liked, tagged, noted or highlighted), even past the 200 newest a feed
keeps and after the feed loader no longer has the email.

**Senders.** A Newsletters feed mixes many newsletters, so each sender is a source of its own.
Each sender is a chip of its own, like a feed, in its Newsletters feed's place (on the web, also a
row in the side menu): tap one to see only that sender, tap it again to go back, as for a feed. This
holds for a feed's only sender too. The Newsletters chip itself only shows while that tag has no
newsletters yet, where press and hold shows its address; the address is always under Settings,
Newsletter feed.
Senders are grouped by their website, so newsletter@bozar.be and events@bozar.be are one "Bozar";
on platforms many newsletters share (Substack, Beehiiv, Gmail and the like) each newsletter name is
a sender of its own. Under the address, the Newsletter feed page lists the tag's senders: tap one to
give it another name (synced to your other devices) or to **Unsubscribe**. A sender's page also
opens from where the sender is: press and hold its chip (on the web, right-click it), press and hold
one of its newsletters › **About <sender>**, or tap the sender above a newsletter's title. At the
top of a sender's page a line says when the newest newsletter came, how often they come (about
daily, weekly, every two weeks or monthly, or now and then; left out until there are three) and how
many are unread, with **Open newest** to read the newest one.

**Unsubscribe.** A sender's page has an **Unsubscribe** button, and so does the reader's ⋮ menu for
a newsletter. Content's feed loader takes the sender's newest newsletter and does what it offers:
where the sender allows unsubscribing in one step (most large mailing services do), the feed loader
asks for it and a message says **Unsubscribed from <sender>** (the ones already here stay).
Otherwise the sender's unsubscribe page
opens in your browser, or a new email to the sender's unsubscribe address opens in your email app;
send it to finish. When the newsletter has none of these, the message says so: open its newest
newsletter and look for the link at its bottom. Nothing happens until you tap it. (Newsletters through your
Save to Instapaper address still arrive in Saved, under the **From Instapaper** chip; see Saved.)

## Moving from another reader

Feeds on an address with a port of its own (`https://site.example:8443/feed`) load on the phone only: the
web app's feed loader doesn't go there.

Export your feeds as an **OPML** file in your old reader, then tap **Import OPML** (on
the empty start screen or in Settings › Feed › Move to or from another reader) and pick the file. All feeds are added (feeds
you already follow are skipped), each folder of your old reader as a tag, and the app downloads
their articles. **Export OPML** does the reverse, with your tags as its folders and without your newsletter addresses, which are only yours. Read and starred states don't
come along.

Under Import OPML, **From Feedly**, **From Inoreader** and **From Substack** open numbered steps
(both apps):

- **Feedly**: sign in on feedly.com and go to feedly.com/i/opml; boards and Read Later stay in
  Feedly.
- **Inoreader**: Preferences (the gear) › Import/Export › Export to OPML file.
- **Substack** has no file: open the publication, one of its posts or a note, Share › Content ›
  **Add feed**, then **Add**; on the web, paste the link in Add feed. **Add feed** takes any
  Substack link (`substack.com/@name/…`, `open.substack.com/pub/name/…`, `name.substack.com/p/…`)
  for its publication, `name.substack.com`.

## Tags

A **tag** groups what belongs together, such as *News*, *Tech* or *Recipes*: your feeds and what
you save, at once. A feed is in one tag (or none); a saved article can have several. Every tag
has a name and an icon, and its place in your order. The same tags are on your phone and in the
web app.

**Managing them: Manage tags** (the large button at the top of Settings, or **Edit tags** in a
sheet; on the web the same). A sheet with your tags as a list, in your order, each with its icon
and a grip (⋮⋮) at the end. Drag a row by its grip to reorder: this order is the one everything uses
(the chips and the sheets). Tap a row to rename it, change its icon or remove it (its feeds and
saved articles stay, without it). Two tags can't have the same name: the sheet says so and Save
waits for another name. **New tag**
makes one: a name and an icon from the whole Material Symbols set (type in English, such as
*news*, *car* or *food*). Changes are kept at once: **Done** closes it.

**Managing feeds: RSS feeds** (the first large button at the top of Settings; **Newsletter feeds** beside it shows every tag's email address, see Newsletters). It opens a sheet with your RSS feeds as a list, each with its site icon,
a pen and a grip (⋮⋮) at the end, under a heading per tag (in your order, then **No tag**; every
tag, an empty one too, with "Drag a feed here"); a feed that can't be downloaded has its name in
red. Drag a row by its grip up or down to reorder the feeds of a tag, or past another tag's
heading to move it there (the newsletter feeds keep their places). Tap one for the **Edit feed** sheet: its
name (empty brings back the feed's own), its address, why it fails if it does, its tag as chips,
**Remove** (it asks first, in the sheet) and **Save**. **Add feed** at the end adds one, in the same sheet; afterwards you are back in the list. A sheet opened from within a sheet
always opens in it like this, with a back arrow at the top left, never as a second sheet on top. OPML import and export are in Settings › **Feed**.

**Feeds:** the chips under the search bar list the tags that have feeds, in your order, then
the feeds without a tag, each as a chip with its site icon. Pick a tag and the row shows only
that tag, followed by its feeds: tap one to read only that feed, tap it again for the whole tag,
and tap the tag to see all your tags again. With only one chip to show (say, all your unread
articles are in one feed), there is no chip row: it would show the same list. A single tag whose
unread articles are in two or more feeds keeps its chip, so you can still get to one of those feeds. The web app does the same (with a wide window, the
sidebar lists them). A feed added while a tag
is open goes into that tag. Long-pressing Content's icon on the home screen offers your first four
tags: tap one to open the app on it (#251).

**Sheets:** every sheet (Add, save, Add feed, Edit feed, a tag, a highlight, Report a
problem) has **Cancel** at the bottom left and its main button at the bottom right (Manage feeds and Manage tags: **Done** at the bottom right; on the web an arrow back at the top). On the web, **+** in the
search bar asks the same as on the phone, and Settings has the same two buttons and pages. A tall sheet stops
just below the status bar. With the keyboard open, Back, a swipe down or a tap beside the sheet
closes the keyboard first; the sheet stays until you do it again.

**Saved:** an article you save from a feed gets the feed's tag by itself (Save, the long press, the
save sheet). In the save sheet you turn tags on or off, every tag in your order,
and **Edit tags** shows Manage tags in the same sheet, with a back arrow. **Editing tags:** in Manage tags every tag is a row with a pen and a grip at the end (on the web a chip
with a grip and a pen): drag it to reorder your tags (on the web also ← → on a focused chip), tap one
to rename it, change its icon or remove it (the sheet asks first); another tag's name isn't
accepted. **Done** ends it. A tag you renamed or removed is renamed or removed in the
sheet too. Every chip row shows the tags with their icons, in Feeds and Saved alike. A tag that comes in from Instapaper (where it is a tag) or another device is added
at the end of your tags.

## Sync between devices

Sign in on every phone and in the web app, and your feeds, tags, read articles and settings stay the same on all
of them. Content keeps them in your Content account on its own server, encrypted. A phone signing in
for the first time combines its feeds with the account's and takes the settings you already have.

**Signing in:** Settings › **Account**: type your email address and tap **Email me a sign-in link**.
Open the link in that email on the same phone (it opens Content) or in the same browser. A link
works once, for 30 minutes. No password. Your Gravatar picture shows next to your address, and your Gravatar name above it (#234; also the name people see on what you share with them), if you
have one. Opening a sign-in link for another address while you are signed in switches to that
account: the library on this phone or browser is replaced by that account's (a new account starts
empty), and the account you were in keeps its own; Content asks first. It also asks first when you
didn't ask for the link on this device (so also when you asked for it on another one). **Add an email address** (only for an account that has none yet, from before you signed in with an address) adds one to the same library.
Open that email's link on a phone or browser where you are signed in. Instapaper is only a
connected service (#215), not a way to sign in (Settings › Saved › Instapaper): connecting or
disconnecting it doesn't sign you in or out.

The Account section also points to the other app: on the phone, **Content on the web** opens
content.wim.to in the browser (sign in there with the same address); in the web app, **Content for
Android** says it is coming to the Google Play Store (no link until it is there).

Of the settings, those of what the app does sync: Load full articles, Always open the website, Mark as read
on scroll, Hide articles with words, Mark incoming newsletters as unread, your newsletter senders' names, the
people you share with, and the Instapaper sign-in. How the app looks (theme, the reader's font, size,
spacing and page colour, Show images and the list view) syncs between phones and between browsers,
but not from one to the other: a phone and a laptop can each have their own.

The app syncs while it is on screen: when you open it, **at once when another device changes
something** (an article read on the laptop turns read on the phone within a second or two), about a
second after you read an article or change a feed, when you refresh, and when you tap **Sync now**.
The line under your name in Settings › Account says when it last did, or what went wrong.

- **Sign out** stops syncing on this device. Your feeds stay, and Instapaper stays connected.
  Signing in again with the same address picks up where you were: what is on this device and what is in
  the account are combined, so something you removed on another device in the meantime, and that is still
  here, comes back. Signing in with
  another account's address after signing out starts with that account's library, as a switch does:
  what was here (the feeds, Saved, the people you shared with, your hidden words, notifications)
  stays with the account it belongs to, including its Instapaper connection.
- **Sign out other devices** signs out every device but this one, for a phone you lost or a computer
  you don't use anymore. What is on those devices stays there; to sync again they need a new sign-in link.
  Newsletters keep arriving there: their feed address is on the device. To stop that for a
  tag's newsletters, remove the tag in Manage tags: its address stops working. Then make the tag again and
  subscribe with its new address.
- **Delete synced data** removes everything Content keeps for your account from its server and
  signs out every device. Each device keeps its own feeds and read articles.

See [account.md](account.md) and [sync.md](sync.md) for how it works.

## Reading the list

- The **bar at the bottom** switches between **Feeds**, **Saved** and, signed in, the **Inbox** (with
  a dot while something shared with you is unread). On a tablet or in landscape it sits at the left
  side. On the web the same three places are the bar at the bottom of a phone-sized window, and the
  top of the **sidebar** in a wide one.
- **On the web, in a wide window**, the sidebar has the same levels as the phone, laid out for a
  large screen: at the top the places (Feeds, Saved, Inbox, with their counts), under them the
  switch **Unread / All** (Feeds) or **To read / All** (Saved), then what the phone's chips do for the place shown (Feeds: All feeds, the tags, a tag's feeds under it while
  you're in it, the feeds without a tag; Saved: everything, Liked and the tags), and Settings at
  the bottom. The chip row is left out there. A phone-sized window has the bar at the bottom and the
  switch and the chips above the list (the chips scroll sideways with a finger, a mouse wheel, or by
  dragging them with the mouse), and Settings in the search bar.
- After a refresh, feeds that couldn't be refreshed are named in a message (and marked in Settings, RSS feeds).
  In the web app, feeds whose site blocks the feed loader (every Substack feed does) get a line
  of their own that says so and asks you to install the browser extension, which loads them from your own
  browser. With the extension installed they are only named if that fails too.
- **Refresh** (web) is the round arrow in the search bar, in every place (or press **r**). **Mark all as read** is a button under the last article, in Unread and All
  (on the phone it is the round button at the bottom right).
- Under the search bar, **a switch** says **what you see**: in Feeds **Unread** or **All** (every
  article, read ones too), in Saved **To read** or **All** (everything saved, archived articles
  too). It looks like To read / Archive in the save sheet; tap the other half to change. Under the
  switch, one row of chips: your **tags** and then the feeds without a tag
  (Feeds), or **Liked** and your **tags** (Saved), in your order: tap one to show only that, tap
  it again to show everything again (only one is picked at a time, so there is no X). With a tag
  picked in Feeds, the same row shows that tag and its feeds instead (the web too). Switching keeps the tag you picked. A
  tag (or Liked) with nothing in the view shown has no chip: in Unread, only tags with unread
  articles; in All, every tag with articles. Feeds' feed chips do the same: a feed with nothing
  unread has no chip in Unread. The one you picked stays. In **All**, a tag or feed chip with something unread
  has a small dot at its end, so you see where something new is without switching to Unread (not on
  Feed in the bar at the bottom).
- **There is no ☰ menu in the Android app.** Feeds, Saved and the Inbox are the bar at the
  bottom; everything inside them is the switch or a chip. **+** in the search bar (before Settings) adds, the same in
  every place: under **Add feed** it asks **RSS feed** (the Add feed sheet) or **Newsletter feed**, and
  under **Save article** **Save article** (the save sheet, which asks for the address).
  **Settings** is the button at the end of the search bar: your Gravatar picture while signed in, else a cogwheel. On the web, a wide window
  shows the sidebar at the left all the time, with the same places; a narrow one has them at the bottom, as the phone does.
- **Search** (tap the search bar; on the web also the **/** key) searches everything: the articles of all your feeds that are on the device (titles,
  text, feed names and authors) and Saved, archived articles too (titles, websites, descriptions,
  tags, notes and highlights). Every word you type must appear; capitals and accents
  don't matter ("cafe" finds "Café"). The results are one list, best match first: the whole search
  in the title, then more of its words in the title, then the newest. Each result says **Feed** or
  **Saved** when both kinds are shown. Chips above the results: **Feeds**, **Saved**, then your **tags**.
  **Feeds** shows only feed articles, with a second row of chips: every feed (with a tag picked,
  only that tag's feeds); tap one or more to search only those, tap again to let go. Tap Feeds
  again for both kinds. **Saved** shows only Saved; tap it again for both. A **tag** narrows both kinds: feeds with that tag and
  saved articles with it. With nothing typed,
  Search lists everything those chips let through, newest first: with no filter that is all your
  feed articles and all of Saved (archive included).
  Everything and **Saved** show their results as notes; **Feeds** shows rows, like your feeds.
  The web app has the same chips.
- Articles are grouped under **Today**, **Yesterday** and then the date; the date stays at the
  top while you scroll through that day.
- **Each place keeps its spot.** Going from Feeds to Saved or the Inbox and back (or to Search and
  back) shows the list where you left it. Another feed, tag or Saved view starts at the top, and so
  does reopening the app. When new articles came in meanwhile, Feeds goes to the top (see below).
- **New articles always show up.** When new articles come in above the ones you are looking at
  (when you come back to the app after a while, or from your other devices), the list goes back
  to the top, so you see them before you tap Mark all as read (#394). In Unread, the articles you
  already read (opened, or scrolled past with Mark as read on scroll) leave the list then, as after
  a refresh.
- **Mark all as read** is the round button at the bottom right of Feeds (in the web app: a button under the
  last article), in Unread and All, and marks what the section shows: ✓✓ with its words; while you
  scroll down it shrinks to just ✓✓, and scrolling up brings the words back. With nothing unread it goes.
- **Unread** and **To read** in the switch show how many articles are in them, in a badge after the word, for the tag, feed
  or chip you picked, also while you look at All. The number goes down as you read or archive; articles you
  read that are still in the Unread list don't count. Above 999 it says "999+".
- **What stays in the Unread list.** An article you read (opened, also from Search,
  marked with its button or scrolled past) stays in the list, dimmed, so nothing disappears under
  your finger. The list starts afresh only when
  you pick another feed or tag, switch between Unread and All, or refresh yourself. Going to Saved and back, or tapping the
  same feed again, keeps it as it was; a refresh the app does by itself does too.
- Scrolling down slides the search bar, the switch and the chips out of the way, so you see
  more articles; scroll up a little and they come straight back.
- An article that is in Saved (To read or Archive) has a small **Saved** label (with the Saved icon)
  at the end of its card's top line, so you see in Feeds what you already saved.
- The list doesn't swipe sideways (use the switch), and articles themselves don't swipe (#305). **Press and hold** a feed article for a menu: **Mark as read** (or unread), **Save** and
  **Share**. In the web app, right-click it (or press and hold on a touch screen) for the same
  menu; the round button that appears on an article when you point at it marks it read or unread,
  and so does **m** for the open article. Next to it, **Open in a new tab** (an arrow out of a box)
  opens the article's website in a new browser tab without opening it in Content; Saved's cards and
  Search's results have it too.
- **Pull down** to download new articles (on the phone, when new articles came in, the round
  indicator turns into Content's cookie with how many, "+3", for a moment); with nothing (unread) to show, the **Refresh** button
  does the same (#251). The app also does this once every time it starts. All feeds are downloaded
  first and then added at once, each article in its place by date.
- **Back** goes up a level: from one feed to its tag, from a tag to All, from Saved or the Inbox to Feeds;
  back on All closes the app.
- The **✓✓ Mark all as read** button, at the bottom right (web app: under the last
  article), marks everything in the section you are in as
  read: all feeds on All, the tag's feeds in a tag, or the one feed you opened, also the
  ones you haven't scrolled to. You're done with it, so the Unread list empties (All caught up).
  A message says how many; **Undo** brings them back.
- **Settings › Appearance › View** chooses how big articles are in every list (Feed, Saved, the Inbox, Search): **Small** (title
  only), **Medium** (title, start of the text and a small picture) or **Large** (a card with a
  wide picture).
- **Mark as read on scroll** (in **Settings › Feed**, off by default): articles are
  marked as read once you scroll them off the top of the list, only ones that were on screen: new
  articles arriving above are never marked unseen. On the phone they are stored as read when the
  list stops moving, so scrolling stays smooth. They stay in the unread list (see above), so
  you can scroll back to them. On the phone the Unread list then ends in **All caught up**, with room
  under it, so you can just keep scrolling: the last articles go past the top too and are marked
  read. Over the last bit of scrolling, a line runs round All caught up's cookie as far as you've
  scrolled (it isn't there under an unread article); at the top the cookie fills and pops, and then
  the list slowly turns into the All caught up page: the
  search bar and switch slide back in as it fades in, with **Refresh**, as after Mark all as read,
  with no need to tap it. The web app does the same in its own, plainer look: under the last
  article (and Mark all as read) comes **All caught up**, a ✓✓ on a small grey square with its
  title, as tall as the list. It fades in over the last bit of scrolling; at the top the square
  turns blue, and then the list becomes the All caught up page with **Refresh**.
- **Hide articles with words** (in **Settings › Feed**, on the phone and the web): add
  a word or a group of words at a time: type it and tap **+** (or press Enter). Each one shows as a
  chip; its **X** takes it out again, and **Save** keeps the chips (and anything still in the
  field). An article is left out of the article lists, the
  unread counts and the tag chips when every word of an entry is in its title or in its feed's
  name, in any order: "WIRED coupon code" hides WIRED's coupon code articles, "wired" alone all of
  WIRED, "crypto" every title with crypto in it. A word counts as a whole word, or its plural or
  possessive ("code" also finds "Coupon Codes", "Kohl" finds "Kohl's"), and capitals don't
  matter: "AI" hides "New AI rules", not "He said so"; "code" doesn't find "Coders". The article's text isn't searched,
  and Search still finds hidden articles. While you type, the dialog shows how many of the recent
  articles on the device the words would hide, with the five newest (title and feed), so you see
  what goes before you tap Save. Empty the field to show everything again. The words are the same
  on your phones and in the web app (synced as `articles.hiddenWords`).
- If some feeds can't be downloaded, a message says how many; **Manage feeds** (in Settings) shows
  which ones (in red); tap one to see why.

## The reader

Tap an article to read it. It is marked as read. Saved articles have no read state of their
own (archiving is what puts them away), but opening one marks the feed article it came from as
read, in both apps. Tap (or click) the article's **title** to open it on its
website (in the web app, in a new tab) (the same as ⋮ › **Open in browser**, on the web **Open website**). In the top bar:

| Button | What it does |
|---|---|
| **Aa** | Text settings: font (Sans or Serif), text size, spacing (Compact, Normal, Relaxed), background (Theme, Sepia or Dark) and **Auto dark** (the dark page whenever the app is dark, e.g. Sepia by day and dark at night). Changes apply right away and are remembered for every article. |
| ⋮ | In this order: **Mark as unread** (back to the list, where it waits unread; the web app keeps the article open and offers **Mark as read** too), **Show full article** / **Show feed text** (a feed article: the whole article from the website, or the feed's own text; a saved article shows the whole article when its feed only sent a short text, and has this switch when the feed sent more), **Open in browser**, **Sign in to this site** (#180: for a site you pay for, such as standaard.be; sign in on its page and tap **Done**, and from then on its articles load in full; once signed in it reads **Sign in to this site again**, for when the site's sign-in has run out and its articles stop loading: its page usually still knows you, so tap **Done** (sign in first if it asks), and the new sign-in replaces the old one; Content uses that small browser's own sign-in, so it stays valid as long as the site keeps you signed in there; when the site's own sign-in runs out but its sign-in service (such as the Mediahuis account) still knows you, Content renews it by itself, as the site does when you tap its profile icon; a sign-in made before 5 December 2026 needs **Sign in again** once for that; a full article that doesn't load while you're signed in to its site also offers **Sign in again**; a saved article opened or saved while you're signed in to its site replaces the preview your other devices and Instapaper had with the whole article (#467, #468; in the web app with the extension); Settings › Article view › Sites you're signed in to lists them, with **Remove**), **Report a problem with this article** (#181: pick what is wrong, add a comment if you like, and **Send** opens a pre-filled report on GitHub in your browser, with the article's link and the text Content shows, #251, so it can be compared with the website; a text too long for the address is cut short there and put whole on the clipboard to paste; submit it there). **Remove from Saved** (a saved article: instead of Mark as unread). A newsletter feed's article has neither the text switch nor **Sign in to this site**: its text is the whole newsletter, so it never loads the website's text. There **Open in browser** reads **Show original email** and opens the email as it was sent (the reader itself leaves out its "View in browser" link, hidden preview text and spacer pictures). After it comes **Unsubscribe** (see Newsletters, Unsubscribe). Open in browser, and links in an article, open in a tab of your browser on top of Content, with a **Save** button in its toolbar: it opens the save sheet over the page (see Saving from other apps); save or close it to keep reading. |

The **floating toolbar** (a rounded bar at the bottom in the middle, over the text) is the article
in your library, with **Share** in its own button beside it, shaped like **+** in the lists (Content's share sheet, or
straight to the app you chose). It slides out of the way while you read down, and comes back when you scroll up a little,
at the top and at the end of the article. (In the web app these buttons sit in the reader's top
bar, before Aa and ⋮, and stay there; on a narrow window Save and Archive show only their icon.)
Before it is saved it has **Save** on the left: it
saves the article to **To read** (by default), or sends it to the app you chose (see below). Once
saved (right away, without leaving the article) the toolbar is **Archive** (in words; once
archived, the To read icon puts it back), **Like**, **Tags** and Share; one tap on Archive archives
it, the article stays open and says **Archived** with **Undo**. No button has a colour of its own:
the words show the next step. ⋮ then shows a saved article's options. How many highlights it has stands under its title, and opens them (for an article that isn't saved: a
quote mark with a count before Share). Content remembers how far you read and opens the
article there again.

**Highlights and notes.** Press and hold on a word, drag the handles over a passage, and tap
**Highlight** in the menu over it, or **Note** to write a note with it: on the phone they come
first, then Copy, Share, Select all and the apps that act on text, such as Translate (#251). In
the web app, select text with the mouse and pick **Highlight** or **Note** in the small bar above it.
The passage gets a yellow marker; tap or click it to change its note or remove it. The quote mark with
the count lists every highlight of the article. Highlighting a feed article
saves it to **To read**, so the highlight is kept. A highlight is kept as its passage and a few
words around it, not a position, so it is found again in the feed's text, the full article or a
newer version; when the text changed it is lighter and underlined ("approximate"), and when it
isn't there at all it is listed as "not found". A highlight is never thrown away. Highlights and
their notes sync between your devices with your Content account, and Saved's cards show the first
one when the article has no note. On the phone a highlight stays within one paragraph.
With Instapaper connected, highlights are the same both ways too, with nothing to turn on (#251):
yours go to the article in Instapaper, and ones you make, change or delete in Instapaper's own apps
come into Content (when the article opens, or at the next sync). Free Instapaper accounts allow
five new ones a month: the others stay in Content, say "Not in Instapaper yet" in the list of
highlights, and are tried again the next day.

**Save** in the reader saves in one tap: "Saved to To read" shows, with **Undo**, and the toolbar
then has Archive, Like and Tags. Saving from a long press does the same, with **Open** in the message.
**+** › **Save article** and another app's share menu open the save sheet (#304): the **Tags** with **Like** in front (every tag, in your
order, tap to turn one on or off; **Edit tags** opens Manage tags over the sheet) and a **Note**. It
doesn't send: to send an article to people with Content, use **Share** (or the share menu's **Send
with Content**). Above the tags, **To read** or **Archive** says where the article goes (To read
to start with when saving; Archive for something you've read already and only want to keep); the
**Save** button shows the same icon. Save keeps what you chose, also a tag you typed but didn't
add yet, and a message says where it went ("Saved to Archive"), with **Undo** when you saved from
the article. **Cancel** (at the bottom left, or closing the sheet) saves nothing: right after Save
in the reader, it takes the save back, as if you never saved it.
For an article saved before there is no big sheet: its toolbar in the reader has each action as a
button (see Saved), and pressing and holding it in Saved (web: right-click) offers **Archive** (or
**Back to read** in the Archive), **Tags** (the tag chips only) and **Share**. **Remove from
Saved** is in the reader's **⋮**; it asks first, in a popup. When it
closes, a message says where the article went; after a long press, **+** › **Save article** or a link shared from
another app it also has **Open**, which goes to the article in Saved.

**Inbox** (#167, #246). Signed in, the **Inbox** is the third place in the bar at the bottom (on the web,
also in the sidebar). What other Content users send you lands there, not in Saved: a list like a feed's, newest first, with
who sent it (their Gravatar picture and name) where the feed's name would be. Unread ones are bold
with a dot, and a dot on the Inbox's icon says something unread waits; opening one marks it read. Press and
hold one (web: right-click) for **Mark as read/unread**, **Save** (it stays in the inbox, as a feed
article stays in its feed), **Share** and **Remove from inbox** (with
**Undo**). Something already in Saved arrives in the inbox too, and stays where it is in Saved; the
same article shared again comes back unread with its latest sender. Removing a saved article from
Saved leaves it in the inbox. Opening the inbox checks for new shares first, so they show up right away.
While something in it is unread, **Mark all as read** is the round button at the bottom right, as in Feeds (in the web app
it ends the list): tap it, and **Undo**
brings them back.
For a notification when something arrives, see Notifications below.

**Full articles.** Many feeds contain only the start of an article, or a few paragraphs with a
"Read full article" link. Then the reader fetches the
whole article from the website by itself: a thin bar shows while it loads, and the text is
replaced by the complete article (without the site's menus, ads and comments). If that fails, the
feed's text stays and a line says so. **Show feed text** and **Show full article** in ⋮ switch
between the two for the open article; **Settings › Article view › Load full articles** turns the
automatic loading off. Full articles are kept for a while, so opening one again is instant.
⋮ › **Open in browser** (**Open website** in the web app) always opens the original page. 

**Pictures and videos.** The list shows each article's picture as a thumbnail; a link you save or
share from another app gets the picture (and description) the page itself names, and so does a saved article without a picture when you open it. In the reader the
picture appears above the title, unless the text shows the same one itself, and the pictures inside the article appear between the
paragraphs, with their captions. Tap a picture (the one above the title too) to see it on its own,
full screen on black: pinch to zoom in, drag to move around, double tap to zoom in or back out, and
**Close** (✕) or Back to return to the article. In the web app click it; scroll to zoom, drag to
move, double click, and close with ✕, Escape or a click beside the picture. With the keyboard,
Tab reaches a picture and Enter opens it; then + and − zoom, 0 shows the whole picture and the arrow
keys move it. Embedded videos and audio from **YouTube, Vimeo, Spotify, SoundCloud, Dailymotion,
Apple Music, Apple Podcasts, Bandcamp, TikTok and Twitch**, posts from **Bluesky, Mastodon, Threads
and Reddit**, and **Google Maps, CodePen and GIPHY** show the service's own player right in the
article as soon as you open it (a post as high as it is; a Mastodon post and a CodePen after a tap on the card, as those can hold anything); it plays when you tap play, and **Open in …** under it opens the
same thing in the service's app or site. Full screen works from the player's own button. A video
the website hosts itself shows in a plain video player the same way. Those services see that you
opened the article (see PRIVACY.md). X and Instagram posts, and embeds of other kinds, are cards that
open in their app or the browser. **Settings › Article view › Show images** turns pictures and previews
off (for example to save data); those cards stay, without preview.

## Save and Share

The reader has a **Save** button and a **Share** button (#256: there are no settings for them any
more). **Save** saves the article to **To read** in one tap, with **Undo** in the message (see Saved). **Share** opens Content's share sheet.

**Content's share sheet** (#251; the web app's Share too). At the top, signed in, **Send with
Content**: the people you sent something to before as chips, as tags are; tap one or more to pick
them, then **Send** sends to everyone picked. **Edit people** after the chips (a more visible **Add someone**
while there is nobody yet) opens **People**: type an email address and tap **Add** (it checks that they
have a Content account, then they are picked), or tap the trash can next to someone to forget them
on all your devices; the back arrow returns to the sheet. Below, the apps: the ones you pick most
in this sheet first (Android doesn't tell apps which ones you use elsewhere, so Content counts the
picks here, on this phone only; until then well-known messaging and mail apps come first), then
**Copy link**, and **More** for Android's own share menu with every app.

Connecting Instapaper changes nothing here: what is in Saved is also kept in the connected service.

**From other apps** (#235, #256). Content has three targets in other apps' share menus, each opening
over the app you were in:

- **Save**: the save sheet (list, tags, note). It only saves; to send, pick the next one.
- **Send with Content**: only the people to send it to; nothing lands in Saved. Signed out, it asks
  you to sign in to your Content account first.
- **Add feed**: Add feed with the shared link filled in; tap **Add**.

Signed in, the share menu also has the last few people you sent something to at the top: pick one
and Send with Content opens with that person picked; tap **Send**. Each ends with a message over
the app you were in ("Saved to …", with **Open**; "Sent to …"; "Added …"), which goes when you tap
anywhere (but Open), back to that app. In
the web app, signed in, **Share** opens Send with Content with the people you sent to before, and
**Other apps** (or **Copy link** where the browser has no share menu) for everything else. One article at a time: sharing a whole
tag is gone (#251). You can send to yourself too: it lands in your own inbox, with a notification
on every device where they are on.

**Notifications** (#235). Settings › Account › **Notify me when something is shared with me**, on the
phone and in the web app. On the phone it asks Android's permission and then, even when Content is
closed, shows what was shared: the article's title, its intro and picture, who sent it and how many
more there are. It arrives silently (Android's settings › Apps › Content › Notifications can make it
louder); tap it for the inbox. In the web app it
asks your browser's permission; from then on the browser shows "Something was shared with you", even
with Content closed, and clicking it opens the inbox. Per browser; signing out turns it
off.

**Saving from other apps.** In Chrome or any app that shares links, tap Share and pick
**Content**. Only the **Save** sheet opens, over the app you were in (the rest of Content
stays closed): the site, then the **List** (To read, or **Archive** for a link you keep
for reference), the **Tags** with **Like** in front, and a **Note**. **Save** saves
it and says where it went, and you are back in that app; **Cancel** saves nothing. **+** ›
**Save article** opens the same sheet with a field for the address. A
link shared without a title gets the page's own title, description and picture. Shared text without
a web link says "No link to save".

## Settings

At the top of Settings, two large buttons side by side, **RSS feeds** and **Newsletter feeds** (how
many of each; see Managing feeds), and under them **Manage tags** across the width (see Tags); they
open as sheets, so the sheets that edit tags can open Manage tags too. Under them a short list
of pages, one per part of the app, each with its icon and, where it has one, its state, such as the address you are signed in with (on the phone as rounded tiles: Account on its own, then Feed, Saved, Article view and Appearance together); tap one to open it, and the back arrow returns to
the list. On the phone the app's version is at the bottom. The web app's Settings is the same, in one dialog.

- **Account:** your Content account: sign in with an emailed link to sync; signed in, your
  address, **Sync now**, **Sign out**, **Sign out other devices**, **Delete synced data**, **Add an email address** (only when the account has none) and
  **Notify me when something is shared with me** (see Sync between devices).
- **Feed:** what only Feed's articles do: **Mark as read on scroll** and **Hide articles with
  words**; then **Move to or from another reader** (**Import OPML** / **Export OPML**, with the steps
  for Feedly, Inoreader and Substack; see Moving from another reader).
- **Saved:** **Instapaper**, the service Saved is also kept in (see Instapaper account).
- **Article view:** **Always open the website** (off by default: tapping a feed article opens its website in the browser tab over Content, with its Save button, and marks it read; on the web in a new tab; saved articles still open in the reader, which keeps your place, highlights and notes; this, Load full articles, Mark as read on scroll and Hide articles with words are the same on your phones and in the web app, while how things look is set per app), **Load full articles**, **Show images**, then **Text**: the same text settings as **Aa**, with a preview in the page colour you chose; then **Sites you're signed in to** (Android): the sites you pay for and signed in to from an article (see The reader), each with **Remove**.
- **Appearance:** Theme (System, Light or Dark) and Dynamic color (wallpaper colours instead of the
  app's blue), then **View** (Small, Medium, Large), how big articles are in every list.

## Backup and moving to a new phone

The app uses Android's built-in backup. When **Backup by Google One** (or **Google backup**) is on
in the phone's settings, Android backs up your feeds, read state and settings to your Google
account about once a day, while the phone is charging and on Wi-Fi. Setting up a new phone with
that backup, or copying data from the old phone, restores them when the app is installed again
from the same source. Downloaded full articles are not backed up; they load again when needed.
Android backs up at most 25 MB per app. With more in it than that (from about 25 feeds that send whole
articles), your feeds, tags and saved articles still all go, but the texts of older feed articles stay out (with a great
many saved articles also those of the oldest saved ones, and with tens of thousands of articles the
oldest feed articles themselves): after restoring they show their title and link, and get their text again when their feed is refreshed or
you open them. Copying from phone to phone takes everything.

## Language

The app follows the phone's language. To choose another one for this app only: Android
**Settings › System › Languages › App languages › Content**.

## Saved

**Saved** (#119) holds everything you save, in one place: articles to read and the archive, each
with its tags. It is Content's own: it works without an account, is kept on the device
(and in its backup), and syncs between your devices through your Content account. Signed in to
Instapaper, it is also kept in your Instapaper account (see Instapaper account).

- **Where you stopped reading:** a saved article opens where you left it, on the phone and in the
  web app, and that place syncs between your devices and with Instapaper (both ways), so you can
  start on one and go on on another. An article you barely began or finished opens at the top.
- **Each article is on one list:** **To read** (where everything new arrives) or the **Archive**,
  with any number of tags.
- **Getting articles in:** **Save** in an article; press and hold a feed article › **Save** (saved to To read at once; the message offers **Open**); **+** in the search bar ›
  **Save article** (the save sheet, which asks for the address); and sharing a link to Content from another app. These go to To read unless you tap
  **Archive** in the save sheet. A feed article you save stays the same article: its feed, text and
  picture come along, and it isn't copied.
- **Archive when you're done:** **Archive** (the coloured button with the box) in a saved article's
  floating toolbar (the article stays open; a message says so, with **Undo**), or press and hold its
  card › **Archive**. In an archived article that button says **To read**: tap it to put the article
  back.
- **The switch** under the search bar (in the web app's sidebar on a wide window): **To read** or
  **All** (everything saved, archived articles too; it replaced the Archive). Under it **the chips**: **Liked** (set apart by its heart),
  **From Instapaper** (with an envelope: the emails that came in through Instapaper, see below; only while there are any)
  and your tags, in your order, one at a time.
- **New newsletters can be unread:** with **Settings › Saved › Instapaper › Mark incoming
  newsletters as unread** on (off by default; the same on your phones and in the web app), an email
  that reaches Saved through Instapaper after you connected it (a newsletter sent or forwarded to
  your Instapaper address) is bold with a dot until you open it, and a dot on **Saved** in the bar
  at the bottom (on the web, in the sidebar too) and on the **From Instapaper** chip says one waits.
  Off, newsletters come in like any saved article; turning it off reads the ones still unread. Press and hold one (web: right-click) ›
  **Mark as read** to read it without opening it; archiving or removing it reads it too. There is no
  way to make it unread again. While one is unread, **Mark all as read** is the round button at the
  bottom right, as in Feeds and the Inbox (in the web app it ends the list), with **Undo**. What
  you read on one device is read on the others. Emails imported when you connected Instapaper come in read.
- **Saved articles look like a page of notes**: cards in two columns, each with its picture, the title,
  a few lines of your first highlight (quoted) or else the article's description, a glimpse of your
  note in small letters, its tags as small chips, then the site, a marker icon with how many
  highlights it has, and a heart when liked.
- In the reader, under a saved article's title: **+ Note** (or your note itself, tap it to edit;
  the trash can at the top of the Note sheet removes it) and, with highlights, how many (tap for
  the list). The floating toolbar at the bottom has **Archive** (or, once archived, the To read
  icon), then **Like** (the heart), **Tags** and **Share**. Right after **Save** in the reader the
  toolbar and ⋮ become a saved article's. **Remove from Saved**
  is in **⋮**; it asks first and takes the note, tags and highlights with it (Archive keeps it
  searchable instead).
- **Manage tags** (Settings, or Edit tags in a sheet): your tags as a list: drag by the grip to reorder,
  tap to rename, change the icon or remove one (a name already taken isn't accepted).
- **In the web app** Saved is the same: the same tabs, chips and cards, and **+** › **Save article**
  in the search bar. In an article everything is in the top bar: **Save** before it is saved (in one click, with **Undo**), then
  **Archive**, **Like**, **Tags** and Share, followed by Aa and ⋮. Archiving keeps the article open and shows a message with **Undo**. Keys: **j**/**k** next
  and previous, **m** read or unread, **o** open on the website, **r** refresh, **/** search, and
  **Esc** closes a menu, then the article.
- **Settings › Saved › Instapaper**: the service Saved is also kept in. Everything in Saved syncs. Feeds are
  Content's own.

## Instapaper account

Settings › Saved › Instapaper › **Sign in with Instapaper** opens Instapaper's own page in
your browser. Approve it there and you come back connected; the app never sees your Instapaper
password. Instapaper only keeps Saved in step: it is not how you sign in to Content (#215, see Sync
between devices). There are no options (#251):

- **Import, once, or not:** right after connecting, Content asks **Import from Instapaper?**
  **Import** brings in everything Instapaper has now, each article where it belongs: archived in
  the Archive, liked, with its tags. **Don't import** leaves what is there until it changes. Closed without an answer, the Instapaper section
  asks the same with two buttons.
- **Everything syncs:** everything in Saved, highlights included. What you add, archive, like or
  tag there, and how far you read, goes both ways, while the app is open (when it opens, a moment
  after a change, and when you pull down on Saved). Articles in Instapaper's folders arrive in To read.
- Instapaper's home list is **To read** and its archive is the **Archive**.
- **Forwarded emails** (and PDFs you uploaded to Instapaper) come into Saved too, titled by their
  subject. They come in read, unless **Mark incoming newsletters as unread** is on, and the **From Instapaper** chip shows them all (see Saved). Open one to read it in Content: its text comes from Instapaper the first time (the
  first open takes a moment), and highlights work as in any article. If Instapaper can't give the text
  right then, you see its opening lines and **Open in browser** shows it in Instapaper. Emails you
  forwarded before this update come in at the next sync.
- The reader always shows Content's own full article, for every account: an article that came in
  from Instapaper reads exactly like one saved from a feed.
- If Instapaper doesn't answer or asks to wait, nothing is lost: the rest goes the next time.

**Sign out** disconnects Instapaper; signed in to your Content account, on all your devices (they share the sign-in through it). Saved stays.

Until Instapaper has approved Content, only the owner's own account works; other accounts see
"Instapaper hasn't approved Content for your account yet." Setup and details: `instapaper.md`.


## The browser extension (web app)

The web app can't load other websites itself, so it uses Content's feed loader, which many news sites
block. The **Content extension** (Chrome, Edge, Firefox and other Chromium browsers; see
`extension/README.md` to install it) loads those pages from your own browser instead.

- **Save to Content:** click the C in the toolbar, then the button: the web app opens and saves the
  page you're on. Or right-click a page (**Save to Content**) or a link (**Save link to Content**).
- **Sites you pay for** (#180): there is no separate sign-in in the web app. Sign in on the site
  itself, in a normal tab of the same browser; with the extension installed, Content then loads its
  articles in full with that sign-in. Open the article again (or reload the web app) after signing in.
- In your browser's language (English, Dutch, French, German, Spanish or Italian).

## Common problems

| Problem | What to do |
|---|---|
| "No feed found at this address" | Try the site's feed address instead; look for an RSS or feed link on the site. |
| "Couldn't connect" | Check the internet connection and pull down to try again. |
| A feed shows only short summaries | That is what the site publishes; tap ⋮ › **Open in browser** (**Open website** in the web app). |
| Not sure Save worked | The **Save** sheet opens and the message says "Saved to To read"; the article is in **Saved › To read**. |
