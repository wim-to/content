# Full audit 32, 2026-12-29 (seventeenth of the new series, with a visual round)

One round over the whole app by seven new reviewers. **Nothing Critical or High: the second clean round in a row**, which was the goal. The
fixes below were made after it, small and each with a test or a comparison on the 1,568 real pages (no page came out differently).

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | On some layouts a long discussion could still come instead of the article (both, in the branch) | Medium | FIXED |
| Screens | Web on a phone, with many chips: after a tap on a feed's name the chosen chip can be out of sight, so nothing says which feed it is | Medium | OPEN |
| Data | Web: a setting changed right after a sync with full storage was put back | Low | FIXED |
| Privacy | Newsletters: a picture hidden by its own style was still loaded (both) | Low | FIXED |
| Bugs | Android: text in lists more than 15 deep had no room left | Low | FIXED |
| Bugs | Web: the Inbox stayed after signing out, and didn't look for new shares when opened; new articles stayed out of sight above the list after a tap while scrolling | Low | FIXED |
| Docs | Sentences in the user guide about settings that are gone; the date in PRIVACY.md | Low | FIXED |
| Screens | Android: with very large text on a small phone the Undo message breaks words; newsletters in Search show "Newsletters" instead of the sender; web: a message over the Done button after Unsubscribe | Low | OPEN |
| Data | Android: one article with more than 2 MB of notes makes the library unreadable; far beyond normal use | Low | OPEN |

# Full audit 31, 2026-12-29 (sixteenth of the new series, with a visual round)

One round over the whole app by seven new reviewers. **Nothing Critical or High**: the first clean round of the two in a row. On the 1,568 real
pages the article finder does as well as in round 30.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | The readers' comments could come instead of the article, on a paid article with far more comments than text (both, in the branch) | Medium | FIXED |
| Bugs | Android: an article that isn't saved opens at the top again after Android closed the app halfway (also in the released version) | Medium | OPEN |
| Data | A long saved newsletter comes back cut after Delete synced data and signing in again (both); before, it was lost altogether | Low | OPEN: very rare |
| Data | Android: a newsletter emptied to fit in a backup counted as a text | Low | FIXED (web too) |
| Security | Web: a drawing in an article could lay an invisible link over the article | Low | FIXED |
| Screens | Android: the answer after sending the sign-in link was under the edge of a phone on its side; words broken in Saved with very large text; "Address for No tag … under No tag" (web too); "Neueste Gestern"; the article's picture had no name for TalkBack; tab names against the edge; a button's text to the left | Low | FIXED |
| Screens | Web: focus after going back in Settings; buttons over a title's last letters; Retry opened a half-read article at the top | Low | FIXED |
| Bugs | Android: a picture between comment signs became the thumbnail; two messages when notifications can't be stored | Low | FIXED |
| Screens | Android: on a very small phone a row can lack the feed's name; web: the list moves when a feed turns out to be broken; the Newsletters page says "check your connection" when signed out elsewhere | Low | OPEN |
| Bugs | Feeds: words a feed declares itself (Android), a title that names an HTML tag (web), wrong encoding names (Android), slight differences in finding a feed | Low | OPEN: very rare |
| Speed | Web: hundreds of feeds without a tag; thousands of tables in each other | Low | OPEN |

# Full audit 30, 2026-12-29 (fifteenth of the new series, with a visual round)

One round over the whole app by seven new reviewers. **Two High, both in the article finder** and none elsewhere. The finder was compared on 1,568
saved pages of real websites this time, which showed what made-up pages hadn't. After the fixes it finds 2,893 of the sentences that must be
there on those pages (the released version: 2,830), gives no article on 54 (released: 65), and shows somewhat more that isn't the article
(635 against 616). The count of two clean rounds in a row starts again.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | On 8 of the 1,568 pages the teasers beside the article came instead of the article: WordPress' own `tag-…` names and Drupal's `label-hidden` were read as the site's names for tags and hidden things (both, in the branch) | High | FIXED |
| Bugs | No article at all where a picture has its spare copy inside `<picture>` (both, also in the released version) | High | FIXED |
| Bugs | The readers' comments of taz.de came along, or its box halfway cut the article (both) | Medium | FIXED |
| Data | Web: after settings couldn't be stored (a full disk), the next try can put back what another tab changed meanwhile | Medium | OPEN: needs a full disk and two changes at once |
| Data | Android: a phone restored from an old backup combines its library with the account's, so what was removed since comes back | Medium | OPEN: chosen so nothing gets lost; needs a look at how old the backup is |
| Screens | Android: buttons of unequal height when a label takes two lines; no reason beside an address that isn't one; tab names against the edge on wide screens; "Newest Today" | Low | FIXED |
| Bugs | Android: a setting changed on a full phone could close the app | Low | FIXED: it says so |
| Screens | Web: Escape in a row's menu closed the article too; dots in high contrast; focus after Undo; long words on the Add tiles; right-click on a sender in the side menu | Low | FIXED |
| Bugs | Web: "Install the extension" where it is installed | Low | FIXED |
| Bugs | Signing in to a site on a phone without Android's WebView; a very long article is laid out in one go (Android); a feed's own name comes back only at the next refresh (both); a page's language isn't part of the feed loader's cache | Low | OPEN |

# Full audit 29, 2026-12-29 (fourteenth of the new series, with a visual round)

One round over the whole app by seven new reviewers: articles, how Android looks and moves, how the web app looks and works with a keyboard, lost
data and sync, security and privacy, feeds from adding to reading, and everything that changed since 6.21.2. **Nothing Critical or High**, in the
app or in the changes. The first clean round since the fixes of rounds 12 and 13.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Answers hidden under a title without a question mark stayed away when others had one (both, in the branch) | Medium | FIXED |
| Screens | Web, touch: a picture that doesn't load left the row's buttons over the text | Medium | FIXED |
| Bugs | A table at the very end of an article went missing (both) | Medium | FIXED |
| Bugs | Teasers with a picture and a summary in a box without a telling name can show under an article (both; most also in the released version) | Medium | OPEN: guessing harder would lose articles |
| Bugs | An introduction in the article's header, the newest version on some changelogs, very short posts beside teasers (both, also in the released version) | Medium | OPEN |
| Bugs | A YouTube video showed its picture above the title and again as the player (both) | Low | FIXED |
| Screens | Android: text in the search field jumped to a title's size; "Unread" broke over two lines in Italian and French with large text; the wrong button was the round one when they stand under each other; the icon beside a feed's name; menu icons a size too large | Low | FIXED |
| Screens | Android: TalkBack called tags checkboxes where only one can be chosen | Low | FIXED |
| Screens | A newsletter address that couldn't be loaded had no Retry (both) | Low | FIXED |
| Screens | Web: focus after closing a page in a dialog, focus marks in high contrast, a long email address, Save on a line of its own in the highlight dialog | Low | FIXED |
| Security | Web: `<dialog>` in a feed's text; PRIVACY.md didn't name one thing the extension loads | Low | FIXED |
| Security | The web app's deploy may fetch the newest Wrangler instead of a fixed version | Low | PROPOSAL: a new package in `web/` |
| Data | Two links that are one article at Instapaper: deleted there, one stays here and can't be sent anymore (both) | Low | OPEN: very rare |
| Bugs | Accents in feeds of 1999 with a DOCTYPE, `http://` links and pictures only in `<noscript>` (web); links in captions, rare signs, "No feed found" when a feed can't be reached (Android) | Low | OPEN |
| Screens | Android: French with very large text on a small phone: the feed's name beside Saved, "Boîte de réception" | Low | OPEN |

# Full audit 28, 2026-12-29 (thirteenth of the new series, with a visual round)

One round over the whole app by new reviewers, among them one only for the changes waiting to be merged and one only for how Android looks and
moves. **Nothing Critical or High in the app**, but **one High** in the article finder's newest rules (never released), so the count of two clean
rounds in a row starts again. The finder now tries a second time with fewer rules of its own when it finds much less text than the page has. On
9,064 made-up pages in the style of about 90 kinds of sites, 522 miss a piece of the article, where the released version misses one on 1,253. One page is worse
than before.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | A topic of a forum (phpBB) showed one post out of several; so did a GitHub issue that ends in code (both, in the branch) | High | FIXED |
| Bugs | A short last section went missing when it had an everyday word in it ("comments", "download") or share buttons after it (both) | Medium | FIXED |
| Bugs | A YouTube video without a description showed no player (Android) | Medium | FIXED |
| Screens | Android: a tap on the top of a title could open the feed instead of the article | Medium | FIXED |
| Screens | Android: with TalkBack on, the reader's toolbar was gone after scrolling | Medium | FIXED: it stays |
| Screens | Android: TalkBack called one of several choices a checkbox | Low | FIXED: a radio button |
| Screens | Web: the focus got lost after Back in Settings, Retry in an article and a dialog on a dialog; main buttons had no edge in Windows' high contrast | Low | FIXED |
| Security | An email address added to an account still opens it after "Sign out other devices" (both) | Medium | PROPOSAL (round 27) |
| Security | Someone you share with can fill your library by sharing 500 articles over and over (both) | Low | PROPOSAL: a limit per sender and day |
| Security | The release build runs npm while the signing key is on the build machine; no limit per day on sign-in emails | Low | OPEN |
| Bugs | A XenForo topic with 2 to 5 posts misses some (both, also in the released version) | Medium | OPEN |
| Screens | Android: tag, note and share sheets from the reader follow the app's colours, not the reader's; dragging in Manage feeds doesn't scroll at the edge; long feed names there at 200% text | Low | OPEN |
| Screens | Web: a browser that refuses notifications is told as a problem of the server; three messages go away while the pointer is on them | Low | OPEN |

# Full audit 27, 2026-12-29 (twelfth of the new series, with a visual round)

One round over the whole app by seven new reviewers, one of them only for the changes waiting to be merged and one only for how Android looks and
moves (Material 3 Expressive, light and dark, small and wide windows, large text, three languages). **One High**, in the article finder's newest
rules (never released), so the count of two clean rounds in a row starts again.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | A short list went missing from an article when an item only looked like a date ("March 3 – Ghent", "Android 6.21.0", "Margarine 50 g") (both, in the branch) | High | FIXED: only a whole date with its year counts |
| Bugs | The last section in a box of its own, and the paragraph before "About the author", went missing in short articles (both) | Medium | FIXED |
| Bugs | Teasers under "Latest news" and a long cookie question could show in an article; a recipe for cookies was taken for a question (both, in the branch) | Medium | FIXED |
| Screens | Android: beside a picture "Saved" pushed the feed's name off its line, in French and German | Medium | FIXED: only its icon when there is little room |
| Screens | Android: a menu was hardly to be told from the list in the dark theme; highlighted text was hard to read there | Medium | FIXED |
| Screens | Web: on a dark device the app started with a light page | Medium | FIXED |
| Screens | Android: "Mark all as read" shrank over its message; the reader's toolbar turned see-through; the refresh cookie turned into a dark spot as it left; the title beside a cutout; a check mark missing or too many; "0 min. ago" | Low | FIXED |
| Privacy | Android: the sites you are signed in to stayed when another account took over the phone | Low | FIXED: they are forgotten |
| Security | The emulator tests ran an action by a name that can change | Low | FIXED: by commit |
| Bugs | Web: Escape closed Search only from its field; long German words broke in Settings on a narrow screen | Low | FIXED |
| Security | An email address added to an account can't be seen or removed later, and still opens it after "Sign out other devices" (both) | Medium | PROPOSAL: tell the first address by email, and let you remove addresses |
| Bugs | Web: a browser's Back leaves the app instead of closing the article | Medium | PROPOSAL (round 22) |
| Bugs | Android: a web page opened from Content is gone when you come back through the app's icon | Medium | OPEN: needs other ways to start the app, to be tried on a phone |
| Bugs | Articles: the newest version on some changelog pages, an introduction beside the title, "Sources" with only links at the end (both, also in the released version) | Medium | OPEN |
| Screens | Android: "All caught up" comes twice when you scroll past the end; labels of the bottom bar differ in size with very large text | Low | OPEN |
| Bugs | Web: footnotes open the website; a saved article comes twice in Search (both); tag names with a Turkish İ; a player may go on playing after leaving the app; pages with more than 20,000 elements are slow | Low | OPEN |

# Full audit 26, 2026-12-29 (eleventh of the new series)

One round over the whole app by seven new reviewers, one of them only for the changes waiting to be merged: **nothing Critical or High**, in the app or
in the fixes. The first clean round of this series.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Add feed didn't start on the tag whose chip is chosen, as the guide says (both) | Medium | FIXED |
| Bugs | A full article that didn't load had no way to try again (both) | Medium | FIXED: Retry |
| Bugs | Most links in "Show original email" did nothing | Medium | FIXED |
| Bugs | The article finder left out a list of linked reviews after a short introduction, a chapter about cookies with a button in it, and a last box of a short article; formulas in feeds fell apart on the web (in the branch) | Medium | FIXED |
| Data | "Delete synced data" could keep only the first part of a very long newsletter when loading it failed (both, in the branch) | Medium | FIXED: nothing is deleted then |
| Bugs | Android: a feed or OPML file that says UTF-16 and isn't couldn't be read | Medium | FIXED |
| Bugs | BBC News: an updated article comes back as a new one (both) | Medium | PROPOSAL (round 24) |
| Bugs | Web: a browser's Back leaves the app instead of closing the article | Medium | PROPOSAL (round 22) |
| Screens | A browser that was signed out from another device only says so in Settings, Account | Medium | PROPOSAL: a line above the list, in both apps |
| Bugs | A feed's hidden pictures (tall ones for Pinterest) and hidden text are shown (both) | Medium | OPEN: not seen on a real feed; what is hidden can also be meant to open with a click |
| Data | Web: a setting changed while the browser's storage is full was lost without a word | Low | FIXED: a message says so |
| Bugs | Web: a feed picture that asks for special permission (`crossorigin`) didn't show; hidden words with an opening curly quote (both) | Low | FIXED |
| Data | Android: a note typed in the sheet over another app is lost when Android closes Content meanwhile; two links that are one article at Instapaper; tens of thousands of highlights in Instapaper | Low | OPEN |
| Bugs | Formulas written as scripts, tag names in titles, very old feeds with a DOCTYPE, pictures in `media:content`, posts with only a video | Low | OPEN |
| Server | An address for newsletters cut off half-way while it is renewed; old random codes stay longer than 14 days | Low | OPEN |

# Full audit 25, 2026-12-29 (tenth of the new series)

One round over the whole app by six new reviewers, divided by what the user does: **nothing Critical or High in the app**. The seventh, who only
looked at the changes waiting to be merged, found **two High** in the fixes of round 24 (never released), so this round doesn't count as clean.
The article finder's extra rules were made fewer and more careful for it. On 4,500 made-up pages the new version misses 1,640 pieces of article
text where the released one misses 4,780; in 17 pages it misses something that the released one had, in 933 it is the other way round.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Chapters, articles and pages with "cookies" in their name were taken for a cookie question (both, in the fixes of round 24) | High | FIXED |
| Bugs | Later parts of an article in several `<article>`s, updates of a live blog and replies went missing (both, in the fixes of round 24) | High | FIXED: only what is surely a teaser or a comment is left out |
| Bugs | Teasers under an article; the last section of a short article; sites whose address starts with "login" (both, in the branch) | Medium | FIXED |
| Data | "Delete synced data" failed with more than about 70 saved newsletters (both, in the fixes of round 24) | Medium | FIXED: it uses the emails first, waits when the account takes no more questions, and goes on where it stopped |
| Bugs | A forum's quotes and link cards (Discourse) were missing (both) | Medium | FIXED |
| Security | With the browser extension, a hostile site or feed can have the browser open an address of another site with your sign-in there (it can't read the answer) | Medium | PROPOSAL: feeds and pages from an outside link without sign-ins; a feed or a saved page behind a sign-in would then not load at once |
| Bugs | A feed without dates that lists its oldest articles first, with more than 200 of them, never shows its new ones (both) | Medium | OPEN: very rare, and needs the order of each feed to be remembered on every device |
| Bugs | Hidden words with an apostrophe missed titles with a curly one (both); answers hidden under a question and pictures of AMP pages (both) | Low | FIXED |
| Screens | Web: press and hold failed when the finger moved a little; focus after a long form; a very wide formula | Low | FIXED |
| Bugs | Android: "Remove" confirmed after another article was opened closed that one; "Sign in with Instapaper" closed the app on a full phone | Low | FIXED |
| Privacy | PRIVACY.md didn't say that a shared article keeps its sender, what stays after "Delete synced data" and that the extension also loads a page you save | Low | FIXED |
| Bugs | Footnotes of Python's documentation; `&copy` without a semicolon on Android; two settings on a full phone; the sign-in question at 200% text on a small phone; French button text at 200% | Low | OPEN |

# Full audit 24, 2026-12-29 (ninth of the new series)

One round over all five areas by six new reviewers: **nothing Critical or High in the app**. The seventh, who only looked at the fixes of
round 23, found **three High** in them (never released), so this round doesn't count as clean. About 14,000 random sync runs and 42,000 cases
compared between Android and the web gave no difference and no loss.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | The second look for a missing part took in teasers and comments on sites whose boxes have no name (both, in the fixes of round 23) | High | FIXED |
| Bugs | A list with a linked title per block ("Best lamps") showed only its start (both, in the fixes of round 23) | High | FIXED |
| Bugs | Android: a saved article lost its reading place when the system had closed the app (in the fixes of round 23) | High | FIXED |
| Bugs | A paragraph beside a picture without a caption came twice, or the whole article did (both; WordPress blogs with centered text) | Medium | FIXED |
| Bugs | A page that asks about cookies or to sign in showed as the article, instead of the feed's summary (both) | Medium | FIXED for a separate address (consent., myprivacy., login.) and for cookie boxes; a paywall's or "not found" page with a lot of text can still show |
| Data | "Delete synced data" took the text of saved newsletters along (both) | Medium | FIXED: kept on this device first |
| Data | Android said "Saved to" when the phone was too full to save | Medium | FIXED: a message says so, for every change |
| Security | Android: a site's sign-in went to a subdomain that the browser keeps it from (someone else's blog there) | Medium | FIXED |
| Bugs | BBC News: an updated article comes back as a new one, as its id in the feed changes | Medium | PROPOSAL: leave the changing part out of the id; articles from before would come back unread once |
| Bugs | Web: a browser's Back leaves the app instead of closing the article | Medium | PROPOSAL (round 22) |
| Data | Two pages of a site with addresses like `/#/post/1` count as one saved article (both) | Medium | PROPOSAL: it changes how saved articles are recognised on every device |
| Data | An article with very long highlights (over 64 KB) doesn't sync, without a word (both) | Low | OPEN: chosen on 2026-12-04 |
| Bugs | Android: no message after adding a feed from Settings; links with "\|" missed the site's sign-in; a crash on a player when Android's WebView is turned off | Low | FIXED |
| Screens | Web: Undo went away while it had the focus; focus after editing a feed; "To read" and "Archive" at 200% text; the extension's description was too long for Chrome's store | Low | FIXED |
| Bugs | Feeds: not found under `/blog/`, the sound of a podcast, more than one picture of a Mastodon post, "Read also" links between paragraphs, footnote links in feed texts, a short note that is part of the one there | Low | OPEN |
| Bugs | Web: "Mark all as read" is far down in a very long list; the same error twice in Account | Low | OPEN |

# Full audit 23, 2026-12-29 (eighth of the new series)

One round over all five areas by six new reviewers, and one more who only looked at the fixes of round 22. **Two High**, both in full articles and
both made by the same fix of round 22, so the count of two clean rounds in a row starts again. The other areas (lost data, security and privacy,
the screens of both apps, sync with Instapaper, Android): nothing above Medium. That fix is gone. Instead the finder now looks at its own
result: when a good part of the paragraphs, or a whole block, is missing, it tries a second time with those marked as the article, and takes that
only when it has more of them. Compared before and after on 90 kinds of pages, 800 made-up combinations of blocks and the pages of the reviewers.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | An article in blocks of which one has no long paragraph ("The good, the bad") showed only that block (both, in the fixes of round 22) | High | FIXED |
| Bugs | GitHub issues and pull requests gave no article (both, in the fixes of round 22) | High | FIXED |
| Bugs | Full articles took in cookie notices, closing headings and picture credits, or lost dates in lists and a link with a mistake in its address (both, in the fixes of round 22) | Medium | FIXED |
| Bugs | A video from a YouTube feed opened as the page around it, without the player (both, in the fixes of round 21) | Medium | FIXED: the player with the description under it |
| Data | A newsletter that was saved without being opened had no text on a device that didn't have the email (both) | Medium | FIXED: its text goes to the account after it is saved |
| Instapaper | Saving a second link (a short one) to an article that Instapaper has took away its tags, like, title and place there (both) | Medium | FIXED: the two join |
| Bugs | Android: turning the phone lost the place in an article that isn't saved | Medium | FIXED |
| Screens | Web, touch: the title of a note's card ran under its button | Medium | FIXED |
| Security | Someone who shares an article chooses the name you see, and only the name shows | Medium | PROPOSAL: show the address beside the name of someone new. The privacy page now says that the name is the sender's choice |
| Bugs | Android: a sender's new name was lost when the sheet was swiped away; links with "\|" or "{" had no site name | Low | FIXED |
| Screens | Tables broke words, long words stuck out of the guide's steps (web); a feed with a problem, and "Link sent", weren't told by a screen reader (Android) | Low | FIXED |
| Screens | Web: at 200% text on a small phone little of a dialog's middle is left to scroll; the Saved grid runs down the columns | Low | OPEN |
| Release | The signing key is on the build machine while npm packages build | Low | PROPOSAL: build those first |
| Security | No maximum for how many accounts share one mailbox, or for sign-in emails a day in all | Low | PROPOSAL, with the daily maxima of round 22 |
| Bugs | LWN's comments show under its articles; dates with Dutch, German or French month names; a Chinese "turn on JavaScript" page counts as an article (both) | Low | OPEN |

# Full audit 22, 2026-12-29 (seventh of the new series)

One round over all five areas by six new reviewers, and one more who only looked at the fixes of round 21. **Two High**, both in full articles,
so the count of two clean rounds in a row starts again. The other five areas (the web app in use, Android, the worker and sync, security and
privacy, Saved with Instapaper and the texts): nothing above Medium.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | An article that a site cuts in blocks around an ad (Ars Technica), or a discussion with one long post (Discourse, XenForo, phpBB), kept only the longest one (both) | High | FIXED |
| Bugs | Hacker News discussions gave no article or no comments (both, in the fixes of round 21) | High | FIXED |
| Bugs | Full articles left out: answers that open with a click, titles of a live blog's updates, words beside a picture, a word like "publicité" in a sentence, tips with a button, last chapters called "Further reading" (both) | Medium | FIXED |
| Bugs | Full articles showed some lines about the author and hidden words (both, in the fixes of round 21) | Medium | FIXED |
| Bugs | Web: Enter right after "Save to Content" (extension) closed the sheet and threw the article away | Medium | FIXED: Enter saves |
| Bugs | Web: a double click on Save also liked the article, or opened Tags on a phone | Medium | FIXED |
| Screens | Web: in the list of highlights a screen reader only said "button" | Medium | FIXED, and the reader's ⋮ menu has a name |
| Bugs | A saved video with a long description showed only that, without the player (both, in the fixes of round 21) | Medium | FIXED |
| Bugs | A short Chinese or Japanese article counted as none; a text without tags lost its paragraphs (both) | Low | FIXED |
| Privacy | A player from SoundCloud, Apple or Bandcamp could start by itself when the site asked for it; a tracking picture that a feed names as the article's picture was loaded (both) | Low | FIXED |
| Performance | Web: an article with tens of players loaded all of them at once; the extension took in all of a huge file before refusing it | Low | FIXED |
| Bugs | Web: "Couldn't reach Content's server" stayed after the connection was back; tag icons weren't tried again | Low | FIXED |
| Texts | The messages for a site that blocks the web app name the extension, as the one for feeds did; "Ann, Ben deelde"; Android's search says that it also looks in Saved | Low | FIXED |
| Bugs | Web: a browser's Back leaves the app instead of closing the article | Low | PROPOSAL: Back closes an article on a phone |
| Security | One account can use up the month's texts from Instaparser, or have many sign-in emails sent; newsletter inboxes don't count for an account's 500 MB | Low | PROPOSAL: a daily maximum for each |
| Bugs | "Delete synced data" says it failed when only its answer got lost | Low | OPEN: taking "signed out" for success would say so too when another device signed this one out and nothing was deleted |
| Bugs | Cancelling a sign-in for another address leaves an empty account that keeps that address | Low | OPEN |
| Instapaper | A highlight made at Instapaper on a second copy of the same article doesn't arrive (both) | Low | OPEN |
| Bugs | Android: "&copy" without a semicolon in a title stays as it is | Low | OPEN |
| Screens | Web: "Newsletter feed" sticks out of its card at 200% text on a phone | Low | OPEN |

# Full audit 21, 2026-12-29 (sixth of the new series)

One round over all five areas by six new reviewers, and one more who only looked at the fixes of round 20. **Two High**, again the finder of
full articles leaving out text, so the count of two clean rounds in a row starts again. Data at rest, sync, accounts, security, Instapaper and
screens: nothing above Medium. This time the cause itself was taken on: everything between the article's paragraphs is now marked as the
article's at every level of the page, unless it says that it is the page's own. Compared before and after on 23 kinds of sites (Elementor,
TYPO3, Drupal, BBC, New York Times and others) and about 4,500 made-up pages.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Chapters with a word like "social", "share" or "popular" in their heading were gone from full articles on sites that put each text in several boxes (both) | High | FIXED |
| Bugs | Short texts and lists were gone from full articles of sites made with older Elementor (both) | High | FIXED |
| Bugs | Names, products and dates disappeared from the middle of sentences in full articles, by where they link to (both) | Medium | FIXED |
| Bugs | Widgets and cards of the site showed in full articles (both, in the fixes of round 20) | Medium | FIXED |
| Bugs | An article saved while its whole text showed went back to the feed's shorter one, without a way back (both) | Medium | FIXED: it stays, and a saved article has the text switch when its feed sent more than an intro |
| Bugs | Search didn't find "don't", "foto's" or "l'europe" when the site prints a curly apostrophe (both) | Medium | FIXED, also for special hyphens, "œ" and "æ" |
| Bugs | Articles of YouTube channels, and podcasts with only a summary, opened without a text (both) | Medium | FIXED: the description shows |
| Data | Android: with a full phone a change is lost without a word, also after "Saved to" | Medium | OPEN |
| Security | Whoever gets a link to one of your newsletters can work out the address it came in at, and send junk to it | Low | PROPOSAL: a separate code in links; older links stay as they are |
| Bugs | The extension couldn't follow a site that redirects over `http://` (in the fixes of round 20) | Low | FIXED |
| Instapaper | A rounded reading place counted as a change here and could undo a newer one from Instapaper (both) | Low | FIXED |
| Bugs | Web: a feed added to a tag that is removed meanwhile; tag icons missing after one failed download. Android: the order of tags in an exported file; Firebase kept its token when turning on notifications failed | Low | FIXED |
| Data | Web: Safari may clear a browser without an account after a week | Low | PROPOSAL, with `navigator.storage.persist` of round 19 |
| Screens | Android: an article's reading place after the system closed the app; web: the French search text at 360 px | Low | OPEN |
| Bugs | Dates with Dutch or German month names (both) | Low | OPEN |

# Full audit 20, 2026-12-29 (fifth of the new series)

One round over all five areas by six new reviewers, and one more who only looked at the fixes of round 19. **Three High**, all of one
kind: the finder of full articles leaves out text by the words in it. The count of two clean rounds in a row starts again. The fixes of
round 19 had a serious fault of their own ("Comments" and "Loading..." were taken out of sentences, headings and tables), found and fixed
before the merge. Accounts, sync, Instapaper and security: nothing above Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Paragraphs and headings in an element of their own were gone from full articles when they had a word like "share" or "social" in them, or were short (BBC, sites made of blocks) (both) | High | FIXED |
| Bugs | Whole chapters were gone from full articles when named "Error handling", "Related work", "Next steps" and the like (both) | High | FIXED |
| Bugs | The closing paragraph before "Related posts" or "Lees ook", key takeaways, notes and galleries without captions were gone (both) | High | FIXED |
| Bugs | Words that only styles hold apart ran together ("Weight12 kg") (both, in the fixes of round 19) | Medium | FIXED |
| Performance | A page with thousands of posts of X took 10 seconds (both, in the fixes of round 19) | Medium | FIXED |
| Instapaper | Two saved links that Instapaper keeps as one: removing one took the bookmark of the other along (both) | Medium | FIXED |
| Bugs | A large formula on a line of its own showed as code (both) | Low | FIXED: it stays a picture |
| Bugs | Articles without a date showed 1 January 1970 (both). Android: importing a file without feeds said "0 feeds added" | Low | FIXED |
| Screens | Web: the row menu under a message, the icon chooser on narrow screens, the place in a saved article after a slow picture | Low | FIXED |
| Security | The browser extension could follow a redirect to an address in your own network | Low | FIXED |
| Privacy | Which account and device last had a push address stays on the server after turning notifications off | Low | FIXED in the text: `PRIVACY.md` says so |
| Release | Actions are pinned by version, not by commit, and packages may run scripts while installing | Low | OPEN: hardening |
| Bugs | Saving an article again replaces a good title by a worse one; pages that differ only after `#/` count as one (both) | Low | OPEN |
| Bugs | Android: files in UTF-8 that say they are UTF-16; the site's name for odd addresses. Web: words of buttons in feed articles; accented letters in very old RSS | Low | OPEN |
| Screens | Android: a sender's new name is lost when the sheet is swiped away. Web: keyboard focus after a page of a dialog, some labels at 200% text | Low | OPEN |
| Bugs | Full articles: text folded in until you tap it, a list of only links at the end, a small recipe card | Low | OPEN: it looks the same as what a website adds itself |

# Full audit 19, 2026-12-29 (fourth of the new series)

One round over all five areas by five new reviewers, and one more who only looked at the fixes of round 18. **One High**, so the count
of two clean rounds in a row starts again. The fixes of round 18 had five smaller faults of their own, all fixed.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Full articles stopped at a line like "© 2024 …" under a photo or "Originally published in 1962, the novel …": the rest of the article was gone (both) | High | FIXED |
| Security | One share of up to 500 articles counted as one, so someone could fill your inbox past the 50 articles per sender | Medium | FIXED: articles are counted; a larger tag only with nothing else waiting |
| Bugs | Posts of X, Instagram and Bluesky, and Ghost's link cards, were gone from full articles when in an element of their own (both) | Medium | FIXED |
| Bugs | Full articles had spaces within words with formatting in them, "the.NET" and joined emoji taken apart (both) | Medium | FIXED |
| Bugs | A short last part ("Verdict", two lines) was gone from long full articles (both) | Medium | FIXED |
| Screens | Web: a saved article with pictures opened at another place than where it was left | Medium | FIXED |
| Sync | Web: with two windows open, a sync in one could undo a setting changed in the other | Medium | FIXED |
| Bugs | A feed that doesn't answer holds up the new articles of all others for up to 30 seconds (both) | Medium | OPEN |
| Data | Web: a browser short of room may clear Content's storage; without an account that is everything | Medium | PROPOSAL: ask the browser to keep it (`navigator.storage.persist`); Firefox shows a question for it |
| Bugs | Android: a tap that has to store something when the phone is full closes the app | Low | OPEN |
| Screens | Struck out words and quotes in full articles; texts from right to left in the list; web: Settings pages opened halfway, a long hidden word, the icon chooser with the keyboard, icons of feeds without a website | Low | FIXED |
| Performance | Web: texts of full articles pile up when two tabs are open | Low | OPEN |

# Full audit 18, 2026-12-29 (third of the new series)

One round over all five areas by six new reviewers, and one more who only looked at the fixes of round 17. **Nothing Critical or High:
the first clean round of two.** 9 Medium and about 20 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Screens | Web on a phone: the buttons of a row covered its title in the list of one feed or sender | Medium | FIXED |
| Screens | Web: with j and k in Saved and Search the list didn't follow; in Feeds a row could end under the day's heading | Medium | FIXED |
| Bugs | Formulas of WordPress sites tore sentences apart (both) | Medium | FIXED: they show as their text |
| Bugs | Ingredients were gone from full articles when the checkbox stands beside its words (both) | Medium | FIXED |
| Bugs | Android: sharing a link that ends in a bracket (many Wikipedia pages) lost the bracket | Medium | FIXED |
| Screens | Android: while typing in Search, the best matches could be hidden above the list | Medium | FIXED |
| Screens | Android: very tall pictures (comics, infographics) are too blurred to read | Medium | OPEN: needs a try on a phone, as larger pictures can fail to draw |
| Sync | Removing more than 20 saved articles, and more than half, between two syncs with Instapaper holds back every later removal there | Medium | PROPOSAL: ask once and then let them through; the brake itself is there on purpose |
| Security | Someone with an account who knows your address can keep filling your inbox | Medium | PROPOSAL: a limit per sender per day, or blocking a sender |
| Screens | Web: a long word on a tile of Settings and "Ongelezen" in the sidebar didn't fit | Low | FIXED |
| Bugs | Web: previews showed the code of embeds. Android: attributes without a space between them broke a link or paragraph | Low | FIXED |
| Privacy | Android's web views could send usage statistics to Google, for who allows that on the phone; five outdated lines in `PRIVACY.md` | Low | FIXED |
| Sync | An article that two devices saved in the same seconds can come back once after removing it | Low | OPEN |
| Bugs | Titles that name an HTML tag (`<template>`) lose that word; a video before the first paragraph of a full article; hidden words in Chinese or Japanese | Low | OPEN |
| Screens | Android: new items in Inbox and Saved can arrive above the list; status bar icons when the phone goes dark with an article open; Search doesn't open the keyboard. Web: some controls at 200% text on a phone | Low | OPEN |

The review of round 17's fixes found 1 Medium and 3 Low, fixed before the merge.

# Full audit 17, 2026-12-29 (second of the new series)

One round over all five areas by six new reviewers, with the fixes of round 16 in. **Three High** (two of them very rare), so the count
of two clean rounds in a row starts again. 5 Medium and about 15 Low. Sync, data safety and security: nothing above Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Android: an article with a table in which a link or bold text starts before the first cell of a row kept the reader busy forever | High | FIXED |
| Performance | A full article with thousands of rows that each have a date took 9 to 17 seconds (both apps use this finder) | High | FIXED: half a second to 2 seconds |
| Performance | A full article with 100,000 digits in a row took 8 seconds | High | FIXED |
| Bugs | Pictures that load late came twice in full articles (both), and in feeds where the copy for browsers without scripts comes first (Android) | Medium | FIXED |
| Bugs | Android: the questions of a list of questions were gone when they are buttons; in full articles in both | Medium | FIXED |
| Screens | Web: adding a feed gave no sign that it worked, or that it didn't when the dialog was closed meanwhile; the list didn't go to the new feed, as the user guide says | Medium | FIXED, as on Android |
| Bugs | Words on two lines of a heading ran together in full articles | Low | FIXED |
| Screens | Android: how Unsubscribe went, and a tag that couldn't be removed, was said behind the sheet that was open | Low | FIXED |
| Screens | Web: a stray line before the chips when there are no tags. "Done" in French and Italian wasn't the agreed word everywhere | Low | FIXED |
| Security | A sender's name of signs that show nothing hid who shared an article; five accounts together could push out what a friend shared | Low | FIXED |
| Docs | `PRIVACY.md` didn't say that your Gravatar name goes along when you share, and named a way to share that is gone | Low | FIXED |
| Bugs | Web: pictures of a feed that are only in the copy for browsers without scripts don't show | Low | OPEN |
| Screens | Web: after Back in Settings the keyboard starts at the top of the dialog again | Low | OPEN |
| Bugs | Android: a phone without a working WebView could close the app when it opens a full article | Low | OPEN, suspected only |

# Full audit 16, 2026-12-29 (first of a new series)

One round over all five areas by seven new reviewers. **Two High**, so the count of two clean rounds in a row starts again. 6 Medium and
about 20 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | One newsletter email whose sender's name holds nothing but a control character made both apps crash in Feeds, at every start | High | FIXED in both apps and on the server, also for emails kept before |
| Performance | Web: a full article with a large picture written into the page itself, as one of a picture's versions, froze the page: 200 KB took half a minute | High | FIXED |
| Sync | Android: reading further in an article, when just that one call to Instapaper failed, counted as sent: the article could go back to the old place on every device | Medium | FIXED |
| Bugs | Pictures of feeds that load late were gone when a placeholder stood in the first of their addresses (both) | Medium | FIXED |
| Screens | Android: TalkBack didn't read the description that sites give their pictures | Medium | FIXED |
| Performance | Web: table cells over a thousand rows and columns, in an article made for it, froze or closed the tab | Medium | FIXED |
| Performance | Web: long articles of nothing but numbers took up to 20 seconds to open | Medium | FIXED |
| Screens | Web: the question Remove …? didn't dim the dialog under it, so the two ran together | Medium | FIXED |
| Sync | Web: with two tabs, an article read on another device could turn unread everywhere | Low | FIXED |
| Bugs | Web: Add feed said there is no feed when the connection dropped or the feed loader was busy | Low | FIXED |
| Bugs | Web: a sheet whose article was removed on another device kept the keyboard's shortcuts off | Low | FIXED |
| Bugs | Web: a connection that died without a word held up all later refreshes | Low | FIXED |
| Screens | Android: code in a line of text looked like the rest | Low | FIXED |
| Screens | Web: no space between sections of some feeds; long lines of code cut off on paper; labels against their field; a menu wider than a narrow window at large text | Low | FIXED |
| Bugs | A tag made while a sync runs, and removed before the next one, can come back empty; four rounds of changes during one sync show "server error" until the next (Android) | Low | OPEN |
| Bugs | Unread, then its feed removed before the sync: that one mark isn't sent | Low | OPEN |
| Bugs | Quotation marks of `<q>` are gone in full articles; feeds without ids or links with an apostrophe in their text get another id per app; web previews with a ">" in an attribute; emails that say ASCII but aren't | Low | OPEN |
| Screens | Web: chosen tags look fainter than other chosen filters, and the chosen half of a switch hardly shows in dark; the text moves when the large picture loads; Settings' focus after Back; the icons of Edit tag at 200% text | Low | OPEN |
| Security | An added email address still opens the account after Sign out other devices; sign-in emails have no limit for all together; the release builds with npm packages while the signing key is there | Low | PROPOSAL (known, see before) |

**The fixes were reviewed by two others** before the merge: nothing Critical or High, 2 Medium and 4 Low, all fixed except one: three
new articles in a row that Instapaper always refuses with a server error hold up the ones after them on Android, as on the web already.

**Not checked:** a real phone, a real Instapaper or email account, Semgrep's own rule sets (their repository's were used).

# Full audit 15, 2026-12-28 (second of the new series)

One round over all five areas by new reviewers. **Nothing Critical or High, as in the round before: two clean rounds in a row, so the
rounds are finished.** 2 Medium and 3 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Performance | Web: an article made for it, with thousands of pictures in one `<picture>`, froze the page for up to half a minute | Medium | FIXED: at most 30 versions and 300 pictures in one |
| Bugs | Android: one feed that sends its answer very slowly held up the refresh of all feeds, without a message | Medium | FIXED: a feed gets two minutes |
| Bugs | Android: Content reopened from the recent apps could use an old sign-in link again ("link expired") or open an old article | Low | FIXED |
| Performance | Web: finding the article in a page of thousands of unclosed tables takes 2 to 4 seconds | Low | OPEN |
| Bugs | Feed loader: a page can come in the language of someone who asked for it just before, for five minutes | Low | OPEN, not reproduced |

Not checked: a real phone, a real Instapaper or email account, Cloudflare's own cache.

# Full audit 14, 2026-12-27 (first of a new series)

One round over all five areas by new reviewers. **Nothing Critical or High.** 2 Medium and 5 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Screens | Web: on a phone the browser's Back leaves Content instead of closing the article | Medium | PROPOSAL: a step in the browser's history per opened article; it changes how Back works |
| Performance | Web: taking in a library of 10,000 or more saved articles for the first time freezes the page for a second at a time | Low | OPEN |
| Performance | Web: the whole app is one file of 350 kB (compressed); the article finder could load later | Low | OPEN |
| Performance | Android: a small article made for it, with figures hidden inside each other, froze the app when opened | Medium | FIXED |
| Screens | Web: Escape on a page of Settings closed Settings instead of going back | Low | FIXED |
| Screens | Web: a highlight inside a quote was hard to read on dark pages (3.2:1) | Low | FIXED |
| Screens | Web: at 200% text the article's toolbar covers the + of the list in German | Low | OPEN |

# Full audit 13, 2026-12-23 (eighth of the new rounds)

One round over all five areas by six new reviewers. **Nothing Critical or High, as in the round before: two clean rounds in a row, so
the rounds are finished.** 3 Medium and about 8 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Android: a link or bold text around a heading or several paragraphs was lost, so "Read more" buttons in newsletters did nothing | Medium | FIXED |
| Screens | Web: newsletters showed as boxes in boxes, from the tables that lay them out | Medium | FIXED |
| Performance | Web: a short text with hundreds of lines that open something (`<summary>`) and are never closed froze the page for half a minute | Medium | FIXED |
| Bugs | Web: reloading the page lost where you were in a saved article | Low | FIXED |
| Bugs | Unsubscribe said there is no way to when only the newest email has none (both) | Low | FIXED |
| Screens | Android: the choice for text size broke a long word in Spanish. Web: the text size didn't fit at 200% text | Low | FIXED |
| Docs | User guide and README: five places that no longer matched the apps | Low | FIXED |

**The fixes were reviewed by two others** before the merge: nothing Critical or High, 4 Medium and 6 Low, all fixed except one rare
case below. A link that was never closed before a table spread into all its cells; reloading an article you had finished set it back to
the start, and an old place could win from reading further on another device; the guide's new advice for a lost phone was wrong.

**Left as they are, small:** a quote inside a list item isn't styled as a quote on Android; with a clock that is two years ahead, a new
feed's articles are read; feed addresses with an odd "%", "\\" or "|" are written differently by the two apps, so such a feed can stand
there twice; on the web a data table inside a link in an oddly nested newsletter loses that link; thousands of notes of thousands of characters don't fit in Android's backup.

# Full audit 12, 2026-12-23 (seventh of the new rounds)

One round over all five areas by six new reviewers. **Nothing Critical or High: one of the two clean rounds in a row.** 7 Medium and
about 15 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Data | Android's backup of a very large library: from about 190 full feeds it stayed over the limit, from about 100 it left out all saved texts although they fit | Medium | FIXED |
| Performance | Web: tags within a line that are never closed, with text from right to left, froze an article made for it | Medium | FIXED |
| Performance | Web: a paragraph with thousands of links took minutes to check for "read more" | Medium | FIXED |
| Bugs | An article saved halfway didn't remember where you were (both) | Medium | FIXED |
| Bugs | A new account saw "No articles yet" instead of the first screen that helps to add feeds (both) | Medium | FIXED |
| Security | The limits per internet address on the server didn't hold for IPv6, where one connection has endless addresses | Medium | FIXED |
| Bugs | The message about an article that can't be loaded spoke of the feed's text when there was none (both) | Low | FIXED |
| Bugs | Articles with footnotes or a table of contents counted as summaries (both) | Low | FIXED |
| Bugs | A channel's live player on YouTube didn't play (both) | Low | FIXED |
| Bugs | Android: text typed in a page of a sheet was lost when the phone was turned | Low | FIXED |
| Screens | Web: six places where a long word or name ran out of its box | Low | FIXED |
| Screens | Dutch: "aanmelden" and "inloggen" were mixed | Low | FIXED |
| Docs | User guide: old names (Organise, Add link); privacy policy: players' cookies, sender's address, times of sign-in emails | Low | FIXED |

**The fixes were reviewed by two others** before the merge: nothing Critical or High, 4 Medium and 6 Low, all fixed. The new backup
of large libraries left out more texts than needed, or articles in place of texts, and didn't fit with very many read marks; summaries
whose link has a tracking part after a "#" no longer loaded in full; an article saved, undone and saved again lost its place.

**Left as they are, small:** the state of syncing is one row, which gets too large for Android from about 4,000 feeds; an old newsletter
that wasn't saved and whose text didn't fit in the backup can't be loaded again on a new phone.

# Full audit 11, 2026-12-23 (sixth of the new rounds)

One round over all five areas by six new reviewers. **One High**, so the count of two clean rounds in a row starts again. 7 Medium and
about 15 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Data | Android stopped backing up the app, without saying so, once the library was over 25 MB (about 25 feeds with whole articles): a new phone then started empty or with an old library | High | FIXED |
| Performance | Android: a text with thousands of unfinished links froze the app when it was opened | Medium | FIXED |
| Performance | Web: text styles that end inside a table weren't counted, so a page made for it could still freeze the app | Medium | FIXED |
| Security | Report a problem, which is public, was offered for private emails and PDFs from Instapaper (both) | Medium | FIXED |
| Bugs | A tag made with Edit tags › New tag wasn't chosen for the article or feed it was made for (both) | Medium | FIXED |
| Screens | Web: messages with a button had a column of a few letters left for their text on a phone | Medium | FIXED |
| Screens | Web: the message about feeds that failed covered the articles in a low window | Medium | FIXED |
| Sync | What was removed on another device while this one was signed out comes back when it signs in again | Medium | The guide now says so; PROPOSAL below |
| Bugs | Whole WordPress articles counted as summaries because of the line under them (both) | Low | FIXED |
| Bugs | Android: a picture that loads late stood in the text twice | Low | FIXED |
| Bugs | Web: a triple click on the last paragraph offered no highlight | Low | FIXED |
| Screens | French: "?", ":" and "»" could start a line; long words ran out of two lines of text; some words differed between the apps | Low | FIXED |
| Docs | Privacy policy: which settings sync, the text of removed articles, permissions. User guide: six small things | Low | FIXED |

**The fixes were reviewed by two others** before the merge, who found one Critical and one High in the new backup, both fixed before
anyone had it (a third then found nothing serious left): a phone set up from a backup lost its library when Android made the next backup before the app was opened, and backups
made by earlier versions lost theirs on restoring. Also fixed: an error while making the copy could pass for an empty backup; Android
kept the blurred version of a picture instead of the sharp one; three more ways to freeze the web app with a page made for it; Edit
feed on the web still didn't choose a new tag; the bar with Highlight got into the selected text after a triple click. The backup was
tried with Android's own code on a computer, not yet on a phone with a Google account.

**Proposal:** remember what was last synced after signing out, so that signing in again to the same account also takes over what was
removed elsewhere. Not done now: when it goes wrong, for example after Delete synced data, it empties a library; combining never loses anything.

**Left as they are, small:** a tag removed right after it was made or renamed on another device can come back; browsers may clear a
site's storage when the disk is full (Firefox asks a question to prevent it; signed in nothing is lost); taking 20,000 articles at once into a Saved
that has as many takes the web app half a minute.

# Full audit 10, 2026-12-23 (fifth of the new rounds)

One round over all five areas by six new reviewers. **Two High**, so the count of two clean rounds in a row starts again. 5 Medium and
about 20 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Performance | Android and web: importing everything from Instapaper compared every article with every other: 5,000 articles took over a minute | High | FIXED |
| Performance | Web: an article with thousands of choices of a form, or of a few other rare tags, froze the page | High | FIXED |
| Bugs | Android: the picture above the title took the same one out of the text, with its caption | Medium | FIXED |
| Bugs | Web: the picture above the title stood in the text again when the site gave it in another size | Medium | FIXED |
| Bugs | Android: pictures with the same file name were taken for one, and gone from the text | Medium | FIXED |
| Bugs | A tiny picture (a portrait, 72 pixels) became the article's picture (both) | Medium | FIXED |
| Bugs | Links in newsletters in plain text couldn't be opened, not even the one that confirms a subscription | Medium | FIXED |
| Bugs | Web: a space between two styled words was lost in highlights | Low | FIXED |
| Bugs | Android: previews stopped at a loose "<" | Low | FIXED |
| Bugs | Android: some letters in feeds with an old Chinese, Japanese, Korean or Turkish character set | Low | FIXED |
| Bugs | Old RSS feeds in a namespace of their own were empty (both) | Low | FIXED |
| Bugs | Android: a feed's link with ">" in its title wasn't found; one inside a comment was | Low | FIXED |
| Bugs | Web: a page without a title took that of a drawing in it; feeds with an odd file type were refused | Low | FIXED |
| Bugs | Web: a live connection that died without saying so was noticed only much later | Low | FIXED |
| Screens | Web: + > Save article didn't start in the address field | Low | FIXED |
| Screens | Web: printing an article gave one page; high contrast didn't show which switch or tab was on; text at 200% | Low | FIXED |
| Screens | Android: the two top tiles of Settings broke words at large text | Low | FIXED |
| Screens | Signing out of Instapaper didn't say that it does so on every device (both) | Low | FIXED |
| Docs | User guide and overview: old names, archiving on the web, forwarded emails, what syncs | Low | FIXED |

**The fixes were reviewed by two others** before the merge: nothing Critical or High, 3 Medium and about 15 Low. Fixed: a new slowness
on the web with boxes that are never closed, which also lost list items; the two top tiles of Settings on the web stood narrow on a wide
window; rare tags that crash a browser tab or keep it busy; pictures with a name that says nothing ("5000.jpg", "image.png") counted
as the same (both); a tiny picture is now used when an article has no other (both); switches dropped under their text on a narrow
phone; the line about signing out of Instapaper shows only with an account; French wording; names in the user guide.

**Left as they are, small:** a short highlight over a space that used to be lost isn't found again; a few long words still break at 200%
text; on Android a link with odd characters in it is written slightly differently than on the web.

# Full audit 9, 2026-12-23 (fourth of the new rounds)

One round over all five areas by six new reviewers. **One High**, so the count of two clean rounds in a row starts again. 9 Medium and
about 15 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Android: an article saved from a page with a title or address of megabytes made the app close at every start | High | FIXED |
| Sync | The same tag made on two devices at once, and both lists put in order: the topics kept changing places | Medium | FIXED |
| Bugs | Formulas of KaTeX, as in many technical blogs, stood in the article twice (both) | Medium | FIXED |
| Performance | Android: a code block made of thousands of tags kept the reader busy; web: a page with thousands of forms | Medium | FIXED |
| Bugs | Web: a sync with Instapaper that failed said nothing, not even when it had signed the user out | Medium | FIXED |
| Bugs | A second sign-in email within a minute said "couldn't send", while the first was under way (both) | Medium | FIXED |
| Performance | Read marks were looked through once for every feed at a refresh (both) | Medium | FIXED |
| Performance | Android: Mark all as read wrote every article whole; the apps to share with were read on the main thread | Medium | FIXED |
| Performance | Android: a very large library didn't fit in memory and closed the app | Medium | FIXED in part: more memory and a message; PROPOSAL: read article texts only when needed |
| Bugs | Web: code written as a list lost its lines or was gone; the cells of a table with one column ran together | Medium | FIXED |
| Bugs | Android: a shortcut opened behind a sheet that was still open | Low | FIXED |
| Bugs | Android: adding a feed that was closed while searching could close or change the next sheet | Low | FIXED |
| Screens | Settings counted newsletter feeds, the page behind it senders (both) | Low | FIXED |
| Screens | Deleting the synced data didn't say that saved articles, notes and highlights go too; Dutch and French wording | Low | FIXED |
| Architecture | The server's main file exported a number, which the local test server refuses | Low | FIXED |

**The fixes were reviewed by two others** before the merge: nothing Critical or High, 3 Medium and 10 Low. Fixed: a feed put in a
topic that another device had just joined with one of the same name lost its topic (both); pages with thousands of closed forms or
buttons were still slow; the message about a library that can't be opened showed only in Feeds, had no Retry, and sharing to the app
showed nothing; a library with such a long title from an earlier version is now repaired when it is opened; empty lines in code whose
lines end in a line break; a formula of which a feed had emptied one copy.

**Left as they are, small:** what Instapaper answered is forgotten when the web page is reloaded; while the library can't be opened,
Settings counts nothing; a page with thousands of formulas takes the article finder long; a double tap on Back goes back twice; the reader builds all paragraphs of an article at once; on the web
some German words touch at 200% text on a narrow phone; two articles of a feed with the same id count as one; the storage of the phone
app has no tests of its own, only its parts.

# Full audit 8, 2026-12-23 (third of the new rounds)

One round over all five areas by six new reviewers. **Nothing Critical or High**: the first clean round of the two in a row that the
owner asked for. 10 Medium and about 30 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | Full articles still lost short lists: ingredients per part of a recipe, pros and cons, specifications (both) | Medium | FIXED |
| Bugs | Formulas in full articles were gone or stood there twice; code written as a list was one line (both) | Medium | FIXED |
| Performance | Web: an article with thousands of players or empty forms kept the page busy for seconds to minutes | Medium | FIXED |
| Bugs | A feed with one forbidden character, a warning before it or an unexplained prefix was refused whole (both) | Medium | FIXED |
| Screens | Web: a double click on Mark all as read closed its Undo at once | Medium | FIXED |
| Screens | Android: Arabic and Hebrew text started at the left when the phone is in another language | Medium | FIXED |
| Bugs | Android: empty cells of a table moved the ones after it to the wrong column; code in separate blocks was one line | Medium | FIXED |
| Bugs | Android: what stood inside a form was gone | Medium | FIXED |
| Security | Android: a link in a feed to the sign-in service of a news site took that service's cookies along | Medium | FIXED |
| Bugs | YouTube and podcast feeds have nothing to play in the article (both) | Medium | PROPOSAL |
| Screens | Android: a swipe that began on a chip could count as holding it | Low | FIXED |
| Bugs | Dates with an unknown zone, without a time or with the month first were read as "no date" (both) | Low | FIXED |
| Bugs | Android: a note being written at a new highlight was lost when the phone was turned | Low | FIXED |
| Screens | Android: the settings button was larger than its neighbours without a profile photo | Low | FIXED |
| Bugs | Web: an address with a space in it was tried as a feed | Low | FIXED |
| Security | Web: no Strict-Transport-Security header | Low | FIXED |

**The fixes were reviewed by two others** before the merge: nothing Critical or High, 4 Medium and 9 Low. Fixed: three slow spots on
pages made for it (a list of digits, thousands of lists, thousands of notes in one formula), Arabic lists at the wrong side of the
page on Android, code that got empty lines between its lines, dates with "p.m." or "GMT+2", and code laid out from the right on a
phone in Arabic.

**Dependencies:** `domutils` has a known weakness, but only comes along with the article finder's version for servers; it isn't in the
web app that visitors load. The server has none.

**Left as they are, small:** on the phone at most six addresses of a site are tried for its feed; undoing a removal on the web puts
back the article as it was, over a change made on another device in those seconds; removing a tag there while a note is added here keeps
the removal; tag names that differ only in the Turkish İ and ı count as different on the phone; copying a link on Android 12 shows no
confirmation; "Newsletter-Feeds" breaks in German on a very narrow phone; a newsletter of a megabyte made of nested hidden parts takes
some seconds; the feed loader also answers a web app on `localhost:5173`, for development (without the account's key that gives
nothing beyond public feeds).

# Full audit 7, 2026-12-23 (second of the new rounds)

One round over all five areas by six new reviewers. Nothing Critical; one High, in a fix of audit 6 that wasn't live yet and was
repaired there. The rest: about 20 Medium and 25 Low.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | A picture's description with a ">" in it broke the article around it (both) | Medium | FIXED |
| Bugs | Android: links written from the site's root, numbered lists, formulas and small icons weren't shown as the site wrote them | Medium | FIXED |
| Bugs | Android: a highlight couldn't be made in code or under a picture, and one on a word that was there twice landed on the first | Medium | FIXED |
| Bugs | Players that a page only loads while scrolling were missing (both) | Medium | FIXED |
| Bugs | Full articles lost short lists such as ingredients (both) | Medium | FIXED |
| Bugs | Newsletters built with letters of size 0 around their columns lost those columns (both) | Medium | FIXED |
| Bugs | Web and server: Instapaper that doesn't answer kept syncing waiting without end | Medium | FIXED |
| Screens | Web: a message lay under an open dialog; a click beside a dialog closed it with what was typed | Medium | FIXED |
| Screens | Web: small drawings were as wide as the page | Medium | FIXED |
| Screens | Android: pictures were blurred when zoomed in, and one that couldn't load showed nothing | Medium | FIXED |
| Screens | Android: "Today" and "5 minutes ago" stood still while the app stayed open; Edit feed opened a second sheet over the first | Low | FIXED |
| Screens | Web: an opened article didn't have the keyboard, so Space didn't scroll it | Low | FIXED |
| Wording | Different words on phone and web for the same thing in Dutch, French, German and Spanish | Low | FIXED |

**The fixes were reviewed by two others** before the merge. They found one more High, in a fix of this round: an author of a few
thousand brackets froze the app at every start (both). Also: letter sizes of thousands of zeros froze a newsletter, the button in
a message closed the dialog under it, and about ten Low points. All fixed, with tests that time them.

**Checks at the end:** all tests, lint and builds pass; 240 simulated runs with random devices without a fault; 275,000 random
hostile articles through the web app's cleaning without a script, style or foreign frame coming through.

**Left as they are:** feed articles without an id and without a link can come back once as new, because their text is now read
better; a highlight of one word that is a whole paragraph can move to a caption with the same word; two saved newsletters with the
same mail id count as one; an address with a "|" in it and hosts with "ß" are read differently on phone and web (changing that would
change stored ids); a picture that a page writes twice (once for browsers without scripts) can show twice.

# Full audit 6, 2026-12-23 (first of the new rounds)

One round over all five areas by six new reviewers. Nothing Critical, one High.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Bugs | A removed article came back on every device when its tag had been renamed or removed on another one (both) | High | FIXED |
| Bugs | Full articles lost their tables, numbered lists started at 1 again, and emoji pictures were shown as large pictures (both) | Medium | FIXED |
| Bugs | Android: text and lists inside a figure were lost; a caption could end up under the wrong picture | Medium | FIXED |
| Bugs | Android: the preview of an email could be its style sheet | Medium | FIXED |
| Performance | Web: an article with very many quotes or pictures took seconds to open | Medium | FIXED |
| Performance | Android: search kept a second copy of every article's text and could run out of memory in a very large library | Medium | FIXED |
| Screens | Android, phone on its side: the last choices of four sheets couldn't be reached, and the top bar ran under the camera or the navigation bar | Medium | FIXED |
| Screens | Web: Arabic and Hebrew articles read from the left | Medium | FIXED |
| Screens | Web: marking read while scrolling could miss articles | Low | FIXED |
| Bugs | The question about an unasked sign-in link was lost when the app or page closed; its link works only once (both) | Low | FIXED |
| Bugs | Web: a video started again when a passage was marked | Low | FIXED |
| Bugs | A saved newsletter whose feed was gone showed under another newsletter, or as Content's own address (both) | Low | FIXED |
| Bugs | Android: curly quotes in old Western pages; "no longer available" while the library was still being read; opening an app that no longer allows it | Low | FIXED |
| Bugs | Feeds that a server calls `application/octet-stream` were refused on the web | Low | FIXED |

**Checks at the end:** all tests, lint and builds pass; 800 simulated runs with random devices, of which three with an app of 6.18 or
older among new ones fail exactly as they did before this round (seeds 97086, 98007 and 98373: archived there shows as to read, or a
highlight there twice).

**The fixes were reviewed by two others**, who found nothing Critical or High, 3 Medium and about 12 Low points in them. Fixed: an
article moved to another tag while that tag was renamed or removed elsewhere kept the old one; one broken letter made a whole page
be read in the wrong character set; a slow preview for long articles; a real picture taken for an emoji; two sign-in questions in two
tabs; a waiting sign-in that was signed out meanwhile.

**Open, small:** a feed removed on one device while its tag is renamed on another, before either synced, stays; every own change is
followed by a second, empty sync; an email's unsubscribe link can be the wrong one of several; German labels in narrow tiles break
in the middle of a word; a signed-out browser isn't told so when that happened elsewhere; a page made for it (thousands of tags that
are never closed) takes a few seconds to read on the web; pictures in a gallery that share a file name show once.

# Full audit 5, 2026-12-23 (one round by Opus)

One round over all five areas by seven new reviewers, with extra attention to the fixes of full audit 4. Nothing Critical. Two High.

**Counts:** Critical 0, High 2, Medium 13, Low about 45. Both High and ten Medium points are fixed; three Medium points are proposals.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Performance | Web: a feed item, page or newsletter with tags that are never closed (200 KB of `<b>`) froze the app for up to half a minute, at every start. Nesting is now limited before a browser reads it | High | FIXED |
| Bugs | A saved newsletter lost its text, or all but the first part, on every device when its tag was removed on another one (both). The text is now kept first, in the account or on the device | High | FIXED |
| Security | An address added to an account that was deleted opened the account its owner made later (server) | Medium | FIXED |
| Security | A link in an email could make the unsubscribe reading take minutes (server) | Medium | FIXED |
| Security | A CodePen in an article ran its maker's scripts as soon as the article opened (both). It loads after a tap now | Medium | FIXED |
| Performance | Android: a page or email made for it could keep the search for feeds and the email clean-up busy for minutes (two patterns) | Medium | FIXED |
| Bugs | Android: a saved article's text that was kept on the phone wasn't used when the account couldn't be reached | Medium | FIXED |
| Privacy | `PRIVACY.md` said read marks are kept for 120 days; they stay until you undo them | Medium | FIXED |
| Screens | Web: a click on the picture closed the picture viewer | Medium | FIXED |
| Screens | Web: long addresses and names ran out of questions and dialogs | Medium | FIXED |
| Screens | Web: closing an article or Search lost the keyboard's place; Unread/All and the save choices ignored the arrow keys | Medium | FIXED |
| Security | An added email address can't be seen or removed, and stays after "Sign out other devices" | Medium | PROPOSAL |
| Security | One internet address can ask for about 120 sign-in emails in 24 minutes, to many people | Medium | PROPOSAL |
| Screens | The phone's Back button leaves the installed web app instead of closing the article | Medium | PROPOSAL |
| Bugs | Server: limits on newsletter addresses could be passed by asking many at once; a new address was given while the old one kept taking mail for good; an object that failed gave the web app "no internet"; calls to other services had no time limit; an email that arrived while its address was deleted stayed | Low | FIXED |
| Bugs | Both: a read mark was cleared from the account when the article had left this device | Low | FIXED |
| Bugs | Web: feeds with HTML entities got other article ids than on Android; half an emoji at the end of a cut text; items with nothing but a removed tag stayed as empty rows; a library that couldn't be read once looked empty; dragging a tag chip to another group could get stuck | Low | FIXED |
| Bugs | Android: an unforeseen error in a service sync stopped it until a restart; closing Add feed or a share halfway | Low | FIXED |
| Screens | Web: titles in Arabic and Hebrew, dark scroll bars, messages read aloud, letters with emoji in icons | Low | FIXED |

**Full audit 4's fixes** hold: the Mastodon tap, read marks, the shared inbox and sync errors were each tried again.

**Proposals, not changed** (besides the three above; those of full audit 4 still stand):
- A limit per account for Instaparser texts.
- Actions in the workflows named by exact commit; zizmor and Semgrep say the same.

**Open, small:** the `m` key does nothing in the Inbox; the list's header shifts a little while loading under 1024 px wide; the
reader's buttons overlap with very large text; pictures that fail leave a gap; Escape while dragging a tag chip still saves the order; the page
cache is shared between languages and also keeps errors for a while; a few small records stay after an account is deleted. Android: opening
the app again from Recents can repeat a link; a few errors while connecting Instapaper or importing OPML show no message. The release
workflow has the signing key on disk while npm installs run.

**Scanners:** gitleaks: one hit, a made-up test key. OSV-Scanner (offline): known problems in `css-what` and `domutils`, both only used
by Defuddle outside a browser and not in the built web app; `css-what` and one `domutils` are updated, the other has no fix within
range. Semgrep (rules from its repository): nothing reachable. zizmor: only the action pinning above.

**Reviews of the fixes:** two by reviewers who hadn't written them. The first found seven faults in the fixes, the second seven more; all are
fixed. The most serious: the freeze guard could be passed with rarer tags. It was then tried with 37,000 random combinations of tags:
the depth stays under 2,600, where a browser needs at most a few seconds for 1 MB.

**Verified sound:** the clean-up of articles (196,564 random documents, no script or request), content rules and framing, addresses of players,
XML bombs, requests to inside addresses, one account reading another's rows, sign-in links, sync pages and removals, database
upgrades, what Android backs up, contrast, keyboard focus in dialogs, speed (largest part shown within 1.24 s, 60 frames a second,
no growing memory).

**Not checked:** a real phone, a real Instapaper account, the live server. Remaining edges: a page made to be slow can still take some
seconds when opened; when neither the account nor the browser can store a newsletter's text, sync waits and says so; with app 6.18 or
older among newer ones a removed highlight can stay on the old one (simulator seed 83018, the same before these changes); an article without an id
in a feed with HTML entities can show once more as new on the web.

**Checks at the end:** web 702, server 187, scripts 39 and Android 792 tests pass (before: 659, 176, 39 and 785); lint, types and build
clean; 400 runs of the random-device simulator pass but for the seed above.

# Full audit 4, 2026-12-23 (one round by Fable)

One round over all five areas, by seven reviewers who read the code before the earlier findings. Nothing Critical. One High.

**Counts:** Critical 0, High 1, Medium 5, Low about 40. The High and Medium points are fixed, but for one Medium that is a proposal.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Security | An article could make the reader load any web page, with its scripts, as soon as it opened: an address shaped like a Mastodon post counts as one on any website (both). A Mastodon post now loads after a tap | High | FIXED |
| Bugs | A device with a wrong clock, or one that dated an article differently, turned articles unread on every other device, by clearing "old" read marks from the account (both). Old marks now stay in the account | Medium | FIXED |
| Bugs | An article someone shared, which you removed, came back when the app couldn't tell the account it had taken it in (both) | Medium | FIXED |
| Bugs | Android: one error nobody foresaw during a sync stopped all syncing until the app restarted; one known way was Instapaper answering with the same article twice | Medium | FIXED |
| Bugs | Android: reading thousands of articles in one visit could close the app when it went to the background (too much saved screen state) | Medium | FIXED |
| Security | A sign-in link nobody asked for signs an empty device in without a question; what you add later is then in the sender's account (both) | Medium | FIXED after the owner's yes (2026-12-23): it always asks |
| Bugs | An article deleted at Instapaper lost its like and tags on the web and kept its folder on Android; now the same in both | Low | FIXED |
| Bugs | Instapaper answering with the same full page again would never end the reading (both). Not seen happening | Low (suspected) | FIXED |
| Bugs | Web: a name with "$" in it (feed, tag, sender) was shown wrongly in messages; the article's picture showed twice when its address has "&" | Low | FIXED |
| Screens | Web: a menu stayed open when Tab left it; Save and Archive in an article were 36 px wide on a phone, now 44 | Low | FIXED |
| CI | A pull request from someone else's copy with a branch named `claude/…` skipped tests and lint | Low | FIXED |

**Compared with the earlier audits:** the High point and the read marks were not found before. The share and push points
(a flood of shares from many accounts pushing out real ones, whether an address has an account, a push address on any host) and the
extension fetching pages with your cookies were known (C-1, C-2, C-3, C-5 in `findings.md`) and are unchanged.

**Proposals, not changed:**
- Read marks older than two years now stay in the account; the server could clear them by its own clock. They are small (the limit is 500 MB).
- The release workflow: actions named by version, not by exact commit, while the signing key is on the build machine.
- The extension follows redirects with your cookies to any site; `?save=<address>` on the web app saves without proof it came from the extension.
- Limits per account at the server for sign-in emails and for Instaparser; share limits per pair of sender and receiver.
- Android sends a site's sign-in cookie to every subdomain of that site (wrong for sites that host other people's pages).
- Speed: the web app as one 1.1 MB file (336 kB packed; proposed before); Android's search index and the web lists redo work for the whole library on every change.
- Reading time in Saved exists on Android only.

**Not changed, small:** pictures hidden with `display:none` in an article still load (removing them would also remove pictures that
fade in); Escape from a search result doesn't close search; Cancel in Add feed while it is adding doesn't stop it; a nested
question is hard to tell from the dialog under it; the page language of the web app; a few comments and docs that lag behind.

**Scanners:** gitleaks on the 50 newest commits found two keys, both made-up test keys (`web/test/notifications.test.ts`,
`worker/test/push.test.ts`). `npm audit`: 4 High and 1 Moderate as before, all in what Defuddle uses outside a browser. Semgrep,
OSV-Scanner and zizmor could not run here (not installed, their servers are blocked).

**Reviews of the fixes:** the two reviewer agents planned for the critical review could not start (usage limit), so that review
was done by the author of the fixes alone. It is the weakest part of this round.

**Not checked:** a real phone, a real Instapaper account, the live server. Remaining edge: a shared article taken in, then the app
closed before the account heard of it, can still come back once.

**Checks at the end:** web 659, server 176, scripts 39 and Android 785 tests pass (before: 653, 176, 39 and 778); lint, types and
build clean; 300 runs of the random-device simulator pass.

# Full audit 3, 2026-12-23

All five areas again, by five new reviewers, then two critical reviews of the fixes. Nothing Critical or High, so the rounds end here.

**Counts:** Critical 0, High 0, Medium 7, Low about 25. Fixed, or listed under "Not changed". Three of the Medium points (an
item made to freeze the app when it is opened) are close to what the first full audit called High; they are fixed too.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Speed | An email or drawing made for it froze the web app when opened (long gaps before "View in browser", in a drawing's color) | Medium | FIXED |
| Speed | Android: a very long article held up the app while it was made ready; that now happens in the background | Medium | FIXED |
| Speed | Many highlights in a long text took a search of the whole text each (both) | Medium | FIXED |
| Speed | Web: Saved as cards drew every card at once; now in parts of 100 | Medium | FIXED |
| Security | A video could count who opened an article, which pictures can't, and web videos loaded before Play (both) | Medium | FIXED |
| Bugs | One feed could be followed twice when its address was written differently (both, and between phone and web) | Medium | FIXED |
| Bugs | An email address added to an account that was deleted could only open the empty account | Medium | FIXED |
| Security | Web: a tracking pixel could become an article's picture in the list | Low | FIXED |
| Security | Server: a text of only "<" kept it busy for a minute | Low | FIXED |
| Bugs | OPML files without a body (web); "<" in a title (Android); a page's second picture when the first is empty (Android); the feed form sent twice (web); a page open while the extension was updated waited for nothing | Low | FIXED |
| Screens | Large text on Android: cut letters in round icons, OPML buttons and settings tiles; long words on web cards; focus rings cut off in lists; filled icons between outlined ones; two words for feeds and highlights in Spanish | Low | FIXED |

The critical reviews found two mistakes in these fixes before they went out, both corrected: a long article could open at its end
instead of where you left off, and a sign-in link could be used up while the server restarted.

**Not changed, proposals:** joining feeds that were already added twice; asking a site whether a feed changed before downloading it
(needs a change of Android's database); a smaller list of icons to download on the web (2.5 MB, 699 KB packed); a way to take an added email address off an
account; removing two unused files (`ManageIcons.tsx`, `ChipOrder.kt`).

**Not changed, small:** Escape on a settings page closes the whole dialog (web, as shadcn/ui does); the line under a title wraps
untidily at 200% (web); a site icon that failed is tried again after a restart; an address added to an account that was deleted
and then made again still opens that one.

**Dependencies:** `npm audit` names 4 High and 1 Moderate, all in what Defuddle uses outside a browser (linkedom); the web app never runs that part.

**Not checked:** a real phone, a real Instapaper account and the live server.

**Checks at the end:** web 629, server 176 and Android 778 tests pass (before: 619, 173 and 769); lint and types clean.

# Focused round 2, 2026-12-23

Only sync, accounts and lost data, by three new reviewers. A new full audit follows.

**Counts:** Critical 0, High 1, Medium 3, Low 6. All fixed.

| What | Severity | Status |
| --- | --- | --- |
| Removing a tag deleted its newsletters' emails, and with them the text of the ones you had saved (both). Their text now goes to your account first; if that fails, the tag stays | High | FIXED |
| Android: a damaged settings file stopped every change of a setting and all syncing for good. The app now starts with the default settings and takes back the account's | Medium | FIXED |
| Signed out from another device, notifications didn't come back after signing in again (both) | Medium | FIXED |
| Web: notifications that couldn't be turned on at the server stayed on in the browser | Medium | FIXED |
| Signed out from another device, the form to sign in again came and went on the web, and was missing on Android | Low | FIXED |
| Android: a sign-in link asked for with a refused key wasn't sent | Low | FIXED |
| Saved newsletters are gone at the server after 90 days: opening one now stores its text in the account (both) | Low | FIXED |
| Web: a link shared to the app in another spelling than the saved one opened an empty save sheet | Low | FIXED |
| Web: Escape in a field just typed in closed the dialog and lost the text | Low | FIXED |
| Android: text typed in the save sheet was lost when Android ended the app in the background | Low | FIXED |

**Not changed:** asking the browser to never clear the web app's data (Firefox shows a question for it); an account that is
full (250 MB of texts) can't take the text of saved newsletters, so a tag that has them can't be removed until there is room.

**Checked and sound:** two and three made-up devices, thousands of random runs, without a new failure.

# Full audit 2, 2026-12-23

All five areas again, by five new reviewers, then two critical reviews of the fixes. Because one finding was High, a new
focused round (sync, accounts, lost data) and a new full audit follow.

**Counts:** Critical 0, High 1, Medium 11, Low about 18. Fixed, or listed under "Not changed".

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Security | Web: one article made for it could freeze the web app at every start (plain text of its HTML) | High | FIXED |
| Security | Server: an email with thousands of unclosed links kept the server busy for half a minute | Medium | FIXED |
| Security | Web: links and pictures inside drawings (SVG) and image maps passed the rules for articles | Medium | FIXED |
| Bugs | A link saved in the old spelling (accents) showed no Saved mark, or could be saved twice, on the web | Medium | FIXED |
| Bugs | Large feeds without dates brought their old articles back as new at every refresh (both) | Medium | FIXED |
| Bugs | OPML files with a bare `&`, a blank first line or other capitals weren't read (both) | Medium | FIXED |
| Bugs | Android: older Western feeds without a named charset had garbled letters | Medium | FIXED |
| Bugs | Loading many feeds used up the room for syncing at the server | Medium | FIXED |
| Bugs | Web: signed out from another device, the account page gave no way to sign in again | Medium | FIXED |
| Speed | Web: Saved drew every article at once | Medium | FIXED |
| Screens | Android: a data table lost its rows; it is now one line per row, cells joined by a dot | Medium | FIXED |
| Screens | Android: at double text size tab names and choices broke in the middle of a word | Medium | FIXED |
| Screens | Web: offline, a message listed every feed by name; the reader's buttons fell off narrow windows; row buttons covered titles on touch screens; double focus rings | Low | FIXED |
| Bugs | HTML 4 letters and signs from old Windows editors (Android); feeds added during a refresh waited for the next one (Android) | Low | FIXED |

The critical reviews found mistakes in these fixes before they went out, all corrected: the focus of a menu, the sign-in
link of a signed-out browser, highlights across table cells between phone and web, a guessed icon that would have
gone to the phone, a cache rule that could keep a wrong file for a year (taken out), and new articles skipped in feeds without dates.

**Not changed, proposals:** let Android ask a site whether a feed changed before downloading it again (needs a change of its database); split
the web app's code so the first load is smaller; let the browser keep the app's files without asking (needs a real "not found" for missing ones).

**Not changed, small:** articles with neither an id nor a link get another id on the phone than on the web; Add feed says "no feed found"
when the server is busy during its search; the list moves a little while loading at 390 px; the save sheet open while the
item is removed elsewhere keeps the shortcuts off; a feed without dates that lists more than 200 articles with the oldest first when it is
added shows none of the later ones.

**Checked and sound:** two accounts can't reach each other's data; article HTML can't run code; workflows, permissions and backup rules as before.
OSV-Scanner and Semgrep couldn't run (servers blocked in the cloud session).

**Tests:** web 592, now 610; server 172; Android 754, now 764. All pass, lint is clean. 100 runs of made-up devices without a failure.

# Full audit of 2026-12-22 and 23

All five areas (bugs, screens, structure, security, speed), by five new reviewers, then three reviews of the fixes.
The earlier rounds, mostly about sync and accounts, are further down. Next: a focused round on sync, accounts and
lost data, then a full audit again, until a full audit finds nothing Critical or High.

**Counts:** Critical 0, High 7 (plus 1 that a fix here had caused itself), all fixed. Medium and Low: fixed, or listed
under "Not changed" below.

| Area | What | Severity | Status |
| --- | --- | --- | --- |
| Speed | Web: with thousands of articles, opening, scrolling, j and k and Saved took seconds | High | FIXED |
| Bugs | Web: an article behind an http:// link never loaded its full text | High | FIXED |
| Bugs | Web: with many feeds (a large import) part of them didn't load, because the feed loader was full | High | FIXED |
| Bugs | Android: letters written as `&eacute;` in a feed disappeared ("Expos" for "Exposé") | High | FIXED |
| Bugs | Android: one feed nested thousands of levels deep stopped the refresh of all of them | High | FIXED |
| Security | Android and web: a page or email made for it could freeze the app | High | FIXED |
| Security | Server: one account or newsletter address could store without limit | High | FIXED |
| Speed | Android: the fix for the letters made refreshing slow (found by the review, never released) | High | FIXED |
| Bugs | Search filters looked only at the first hundreds of matches (both) | Medium | FIXED |
| Bugs | An article dated in the future was the newest again at every refresh (both) | Medium | FIXED |
| Bugs | The same link was written differently on the phone and the web, so read marks didn't meet | Medium | FIXED |
| Bugs | A sign-in link was used up when signing in with it failed | Medium | FIXED |
| Bugs | YouTube playlists and unlisted Vimeo videos didn't play (both) | Medium | FIXED |
| Bugs | Feeds whose server names the wrong charset had garbled letters (both) | Medium | FIXED |
| Bugs | A redirect to http:// stopped a feed that works over https | Medium | FIXED |
| Bugs | Web: a saved link kept its address as title, without picture | Medium | FIXED |
| Security | A sender's name could look like someone else's address | Medium | FIXED |
| Security | Web: pictures inside SVG and table backgrounds loaded past the rules for pictures | Medium | FIXED |
| Security | Android: removing a site's sign-in left some of its cookies | Medium | FIXED |
| Screens | Android: with large text, buttons and numbers were cut off; highlights looked like links | Medium | FIXED |
| Screens | Web: after closing a dialog, menu or picture the keyboard started at the top again; the bar over a selection fell outside small windows | Medium | FIXED |
| Bugs | A full account couldn't sync removals sent along with something new | Low | FIXED |

**Not changed, proposals** (each changes what you see, or how the app is built):
- Mastodon embeds load from any site with a Mastodon-like address: show them after a tap.
- Show the checked address of who shared something in the inbox, next to the name.
- Let a newsletter's feed address be replaced when it leaked.
- Ask before `/?save=` saves, and before a sign-in link opened in a browser that didn't ask for one signs in.
- Pin the actions in the workflows to a commit; split the web app's code so the first load is smaller (about 1.1 MB now, before compression).

**Not changed, small:** a bare `&` in a feed; newsletters over 200,000 characters are cut; push addresses may be any
public host; relative links such as `?p=12` can come twice once after this update; a feed that moved could be added
twice (suspected); the web header is crowded at 320 px with text at 200%; unused code; feed articles show no Saved
mark on the web for links saved in the old spelling.

**Measured, web, 50 feeds with 200 articles each and 500 saved** (ms, before and after): load 4425 and 912, open an article 795 and 108,
key j 714 and 82, scroll 4072 and 664, open Saved 2038 and 163, open a saved article 1137 and 67, open Search 62 and 183, type in Search 206 and 230.

**Checked and sound:** one account can't reach another's data (every route, with two accounts); sign-in links work once and expire;
XML can't load outside files; article HTML can't run code (14 kinds of attack on the web; Android shows it as text); the feed loader reaches
only public https addresses, also after a redirect; Android's exported screens and backup rules; no secrets in the history (gitleaks: one hit, a public test key);
workflows (zizmor: 20 actions by tag, 2 cache notes, no way in found). A separate security review of all changes found nothing.

**Could not be checked here:** OSV-Scanner and Semgrep (their servers are blocked in the cloud session; `npm audit` was used:
worker 0; web 5 in libraries that aren't in the built app). The apps were tested with made-up accounts, not a real phone, Instapaper or mail provider.
Settings that exist only at the services: Cloudflare (secrets such as `ACCOUNT_KEY`, workers.dev addresses off, HSTS, what is logged, Email Routing), Resend (tracking off, sending limit),
GitHub (branch protection).

**Tests:** web 410 at the first audit, now 592; server 138, now 169; Android 750. All pass, lint is clean. 210 runs of made-up devices without a failure,
after a fault in the simulator itself was fixed (it let storage steps of two tabs run through each other, which browsers don't).

# Focused round after the full audit, 2026-12-23

Sync, accounts and lost data only, by three new reviewers (web, server, Android). **Nothing Critical or High.**

| What | Severity | Status |
| --- | --- | --- |
| Android: articles read on the web, with an accent in their link and no id of their own, would have become unread everywhere after the update (from the full audit's fix, never released) | Medium | FIXED |
| A feed removed on one device came back when another had just found its new title or icon and closed before syncing (both) | Medium | FIXED |
| A sign-in link was still used up when the account's server didn't answer at all | Medium | FIXED |
| Sharing waited for the receiver's push service; when that was slow the sender's app said offline, and trying again shared it twice | Medium | FIXED |
| Android: an article saved under the old spelling of its link could be doubled by Instapaper or by sharing it again | Low | FIXED |
| Web: what was scrolled past in the last moment before closing the tab could stay unread | Low | FIXED |
| An emoji cut in half could stop a notification | Low | FIXED |
| Delete synced data says it failed when only the answer got lost | Low | Left: saying it was deleted without knowing would be worse |
| A full account (500 MB) sends new things before removals, so a very large clean-up can stop halfway | Low | Left: removals first could lose an article that moves |

# Audit of 2026-12-21 and 22

Areas: security, bugs, missing functions (server, sync, apps), sync and account safety, and the look and use of the web
app. Every fix is on `main`; details and reasons are in `docs/decisions.md`.

| Round | What was fixed | Pull request |
| --- | --- | --- |
| 1 | Sync no longer takes a failed read, a full disk or a cut-off save for a change; nothing of one account can reach another; a sign-in link never joins accounts unasked | #483 |
| 2 | Newsletters past the first page, limits on sharing (C-3), shares arriving at once, Sign out other devices | #484 |
| 3 | Android: reading place kept when turning or folding, hidden words and Mark all as read, sites that hang, charsets and addresses, sign-in browser | #485 |
| 4 | Web: covered pictures and titles, cut-off controls, Escape, contrast (CV-4) | #486 |
| - | The web app and the feed loader had not been deployed since 5 December: Cloudflare followed the old repository. Reconnected | none (Cloudflare setting) |
| 5 | A separate second look at sync and accounts: a damaged library on Android no longer empties the account, shared articles leave the inbox only once saved in the account, the Newsletter feeds page and an account change wait for each other | #487 |
| 6 | A third separate look, by reviewers who had not seen the first two: three serious problems and nine smaller ones, below | #488 |
| 7 | A fourth and last separate look, also with made-up devices doing random things: two serious problems and about fifteen smaller ones, below | #490 |
| 8 | A look at the rebuilt sync only (#491), the day it was released: three serious problems and three smaller ones, all from the rebuild, below | #492 |
| 9 | Three separate looks at sync, accounts and data loss, with the fixes of round 8: three problems counted as serious (two older, one from the rebuild) and three smaller ones, below | #493 |
| 10 | Three new separate looks, with the fixes of round 9: one problem counted as serious (caused by the rebuild) and six smaller ones, below | #494 |
| 11 | Three new separate looks, with the fixes of round 10: one serious problem (rare, from the rebuild) and nine smaller ones, below | #495 |
| 12 | Three new separate looks, with the fixes of round 11: one serious problem (rare, from the rebuild) and seven smaller ones, below | #496 |
| 13 | Three new separate looks, with the fixes of round 12: no serious problem; three medium and four small ones, below | #497 |
| 14 | The extra round after a clean one, three new separate looks, with the fixes of round 13: no serious problem; one medium and a few small ones, below | #498 |
| 15 and 16 | Two more looks at the same parts, the second by three new reviewers: two serious problems, both older than the rebuild and rare, and sixteen smaller ones, below | #499 |

Serious problems in sync and accounts per look: 4 in the first (round 1), 1 in the second (round 5), 3 in the third
(round 6), 2 in the fourth (round 7), 3 in the fifth (round 8), 3 in the sixth (round 9), 1 in the seventh (round 10), 1 in the eighth (round 11), 1 in the ninth (round 12), none in the tenth (round 13) and the eleventh (round 14), 2 in the last (rounds 15 and 16). All are fixed. The fourth look found no way for one account's data to reach another and
none that loses a library.

**Why they kept turning up.** The apps work out what you did by comparing now with last time, so something
that is missing can mean "removed" or "not known here yet". Every device also keeps its own record of
Instapaper, while one change travels both through the account and through Instapaper, in any order.
**Solved on 22 December** (#489): what was seen at Instapaper is in the account, shared by all devices, with
each removal written down before it is sent; one device at a time syncs with Instapaper; and each device
stores its library and the last synced copy in one step. The made-up devices that failed before now pass.

Rounds 15 and 16:

| What | Severity |
| --- | --- |
| A passage highlighted here and at Instapaper, each with its own note, before the two met: Instapaper's note was lost. Now both notes stay | High, rare |
| An exported feed file (OPML) with an invisible control character in one feed's name couldn't be read back at all, by any reader | High, rare |
| Save in an open dialog undid what another device had changed meanwhile: a highlight's note, the hidden words, a newsletter sender's name, a tag's name or icon and, on Android, a feed's name or tag | Medium |
| An article left open and not scrolled put the reading place of another device back | Medium |
| With more than about 200 tags no newsletter address came in any more, also not for the tags that had one | Medium, very rare |
| The same words marked twice in one article could swap their notes when they first met Instapaper | Low |
| Imported feeds lost the names given to them in the file as soon as they loaded | Low |
| Web: feed files in another encoding than UTF-8 gave garbled names; feeds inside another feed's outline were skipped; an address starting with feed:https:// was refused | Low |
| Web: after Delete account data, notifications still showed as on after signing in again | Low |
| Web: sending an article to several people again after it failed for one sent it twice to the others | Low |
| Renaming or removing a tag stored with spaces around its name left it on the articles | Low |
| Android: a live connection the server closed stayed half open for a while | Low |

Round 14:
- Both: when a fuller text of an article went to Instapaper just after the article was removed there, its tags, like and reading progress were taken off in Content (medium, rare; round 13 fixed this for the highlights only).
- Both: of two shares of one article, taken in on two devices, the older could win.
- Android: closing the app halfway a switch to another account left this phone in the old account's list of devices.
- Left as they are: a value of an existing setting that only a newer app version knows would be undone by an older one (none exists yet; the fix has to be out before the first); two highlights of the same words in one article can change places after their links were lost.

Round 13:
- Both: when a fuller text of an article went to Instapaper just after the article was removed there, the highlights in it, notes included, were deleted in Content (medium, rare).
- Both: a device that was frozen for longer than its turn could still write its old records of Instapaper over newer ones, once its ordinary sync had read those (medium; mostly repaired itself).
- Android: storage failing halfway a switch to another account, also after a restart, and then going back to the old account could empty that account (medium, very rare).
- Both: an article two people shared turned unread again while the server hadn't heard it was taken in.
- Both: a highlight Instapaper refused on a device whose clock was far ahead waited until that date.
- Web: a failed read at the start of a sync with Instapaper kept other devices waiting for up to 90 seconds.
- Android: a damaged file of website sign-ins never worked again.
- Left as they are: the order of feeds after a save whose answer got lost while another device also reordered; more than 20 removals at once, over half of the list, still don't go to Instapaper, and hold up the highlights until they are put back.

Round 12:

| What | Severity |
| --- | --- |
| Instapaper disconnected and connected again on one device while another was still sending to it: the old list came back in the account, so articles taken out of Saved in between could be removed at Instapaper | High, rare |
| Web: a switch to another account that failed because storage was full cleared the old account's hidden words, people and Instapaper connection a moment later | Medium, rare |
| Android: closed at one exact moment of a sync, the app took a setting that came from another device for its own change, and could put it back later | Medium, rare |
| A device whose clock is more than five minutes fast made every device miss what changed at Instapaper in that time | Medium, rare |
| Undoing a change of a feed or tag whose save got no answer didn't work when another device had changed the same one | Low, very rare |
| An article here with tags or a like, not in Saved, lost them when Instapaper brought it in | Low |
| A few articles refused in one sync stopped the others, also when Instapaper was working | Low |
| Android: a broken feed with an absurdly long title or address could keep the library from opening | Low, very rare |

Round 11:

| What | Severity |
| --- | --- |
| Web: Instapaper disconnected in one tab while another tab was sending to it: the old list came back in the account, so after connecting again articles could be removed at Instapaper | High, rare |
| Android: the same when another device disconnected while the phone was syncing | Medium, rare |
| One article or highlight Instapaper always refuses kept everything after it from going, at every sync | Medium |
| An icon or name a feed gave itself on one device undid a name, folder or tag given on another at the same time | Medium |
| Web: a link saved without a title got its address as its title at Instapaper | Low |
| Web: another account signing in: the old one's hidden words and people were cleared a moment after its library, not with it | Low |
| Web: settings that couldn't be stored yet could be replaced by older ones from another tab | Low |
| Web: a text loaded with your sign-ins could go to another account that signed in meanwhile | Low, very rare |
| Web: the Newsletter feeds page and a sync could both make the same address | Low |

Round 10:

| What | Severity |
| --- | --- |
| A device that slept while Instapaper was disconnected and connected again elsewhere went on with its old list: articles taken out of Saved in between were removed at Instapaper | High, rare |
| Web: a setting changed on another device was put back everywhere after storage had been full for a moment and the page closed | Medium |
| Web: with the server too busy to say whether an old sign-in still counts, an account made again could lose this browser's feeds | Medium, very rare |
| An article highlighted here at the moment Instapaper brought it in lost its tags and like | Medium, very rare |
| Android: a sign-in file that couldn't be read for a moment counted as signed out, and a damaged one kept signing in from working | Low |
| Android: an app killed while Instapaper was being disconnected kept its old list for the next connection | Low |
| Deleting an account that was cut off at one exact moment could leave its newsletter addresses taking mail | Low |

Round 9:

| What | Severity |
| --- | --- |
| When a save arrived but the connection broke before the answer, undoing that change right after was itself undone at the next sync: a restored article was removed again, a removed feed came back | High, rare |
| Web: one new article whose page never answered used up the whole turn with Instapaper, at every sync: nothing more went to Instapaper, for up to a week | High, rare |
| A sign-in link sent by someone else signed in without asking when only Instapaper was connected here and nothing was saved: that person's account then got the Instapaper connection | High, rare |
| After the account was deleted on one device and made again, another device's saved articles could be missing from it | Medium |
| A device whose app was updated put its default over a setting that was new to it, for every device | Medium |
| Sending Instapaper a fuller text and losing the connection kept the other devices waiting for up to 90 seconds | Low |

Round 8 (all six came with #491; nothing older was found):

| What | Severity |
| --- | --- |
| With roughly 500 or more articles to write down at once, a save could hold 501 rows; the server takes 500, so the sync with Instapaper failed the same way each time | High |
| An article too large for the account, added at Instapaper from one device, counted as removed on the others: they would remove it at Instapaper, and it then left Saved | High, rare |
| A device that slept halfway a sync went on with its old list, also when another device had synced since: it could remove an article saved again meanwhile | High, rare |
| Web: when the account had signed the browser out, Instapaper stopped without a word. The page now says it waits, as on Android | Medium |
| An article with a link too long for the account was sent to Instapaper again at every sync | Low |
| Web: a sync that broke off unexpectedly kept the other devices waiting for up to 90 seconds | Low |

Made-up devices with older versions next to new ones (three devices, dropped connections) found no problem. (Corrected 2026-12-23: other
random runs, seeds 800368, 811035, 820925 and 930000, do show the known, accepted mix with app 6.18 and older: an article archived there shows as to read, or keeps a tag taken off at Instapaper.)

Round 7:

| What | Severity |
| --- | --- |
| Undo, or Remove right after saving, also deleted the note, tags and highlights another device had on that article | High |
| Two devices that told Instapaper about a change at the same time undid or doubled each other's changes | High |
| Web: after connecting another Instapaper user, a second tab could use what was synced with the first, which could take articles out of Saved (very rare in the released app) | High, found and fixed with the second one |
| A sync with Instapaper that was cut off did its work twice, or took it for a change made there | Medium |
| Signing in to an account with empty hidden words, senders or people emptied this device's | Medium |
| A tag removed or renamed elsewhere came back from an article that got it here meanwhile; two tags could get the same id | Medium |
| Saving a saved link again with a note replaced the note there was | Medium |
| An article Instapaper has twice lost its tags and like, or left Saved when one of the two was removed | Medium |
| The import question didn't come back after disconnecting; an item from a newer version was overwritten | Low |

Round 6:

| What | Severity |
| --- | --- |
| Signing in again, or saving the same article on two devices, could empty its note, like, tags and progress in the account | High |
| Changing a highlight's note with Instapaper's monthly limit reached, or offline halfway, deleted the highlight everywhere | High |
| Web: another account signing in while Instapaper was still answering got the first account's article, and could remove articles at Instapaper | High |
| An article removed in Instapaper and saved there again vanished from Content | Medium |
| An article left out of the import and saved in Content later lost its tags and like at Instapaper | Medium |
| Newsletters on a device were removed after the account was deleted and made again | Medium |
| Web: saving the tags sheet undid what another device had changed since it opened | Medium |
| Read marks of a feed removed elsewhere; a removed tag coming back; one article changed in two tabs; a change at Instapaper hidden by sending a text; a cut-off list of newsletter addresses taken for an empty one | Low |

## Still open

The small problems the fourth look left (#489) are fixed, except one limit of Instapaper itself: with a
free account's five highlights a month used up, a changed note reaches Instapaper later (the old one stays there). From before:

| What | Severity | Why |
| --- | --- | --- |
| C-7: the Android app can load a feed on your home network | Low | Your call: blocking it also stops such feeds |
| C-6: dompurify has two advisories that don't apply to how it is used | Low | Comes with a dependency update |
| Devices that were signed out by Sign out other devices still receive newsletters by their address | Low | The address belongs to the account's tags, not to a device |
| A page closed at the moment a highlight reaches Instapaper, while another device removes that highlight: it comes back once | Low | Removing it again is enough; found by the made-up devices only |
| Two devices mark the same passage at the same moment and one mark is removed at Instapaper: the wrong one can stay | Low | Very rare; found by the made-up devices only |
| Devices with version 6.18 or older next to newer ones keep their old small problems with Instapaper | Low | Update them |
| Web: signing in again leaves the key before it valid until it is signed out elsewhere; two tabs changing a setting at once keep one of the two changes | Low | Nothing is lost or mixed |
| Web: signing out while offline isn't told to the server, so that browser stays in the account's list until Sign out other devices (Android tells it later) | Low | The browser itself forgets the key |
| A tag renamed or removed elsewhere can come back when the app closes in the middle of that sync | Low | Removing it again is enough |
| Android: a damaged settings file stops sync until the app's data is cleared | Low | Starting it empty would put the defaults over the settings of every device |
| Disconnecting Instapaper right after connecting it on a bad connection can be undone once | Low | Disconnecting again is enough |
| A share removed right after it arrived can come back once when the connection breaks at that moment | Low | Removing it again is enough |
| Signing out within a second of removing something, then signing in again, can bring it back | Low | Removing it again is enough |
| An article of more than 64 KB (thousands of highlights) stays on its device | Low | The account refuses it; the rest syncs |
| More than 100 newsletters on one address before a device looks: the oldest are gone | Low | The limit keeps strangers from filling an account |
| C-4, C-5, C-8, C-9, C-10, X1, CV-3 | Low | As in the earlier audit below |

## How it was checked

Web 593 tests and feed loader 164 tests (410 and 138 at the first audit), 728 Android tests and lint, all passing. Sync was
also tried on the web app's code with thousands of random runs of made-up devices. The web app
in a browser at 320, 360, 820, 1280 and 1440 px, light and dark, in English, Dutch, German and French, with made-up feeds: list, article,
menus, search, Saved, every settings page. Not checked: the Android app on a device or emulator, and screens that need
a real account.

---

# Audit of 2026-12-04

Full audit of Content, 2026-12-04. Areas: functional bugs, visual bugs, architecture, account and data security.

# Counts

| Severity | Found | Fixed | Open or proposal |
| --- | --- | --- | --- |
| Critical | 0 | 0 | 0 |
| High | 0 | 0 | 0 |
| Medium | 2 | 1 | 1 |
| Low | 8 | 0 | 8 |

# Findings

Details of each finding (what happens, how it is reached, evidence) are in `docs/audit/findings.md`.

| Id | Title | Severity | Evidence | Status | Note |
| --- | --- | --- | --- | --- | --- |
| C-1 | Extension fetches any https URL (incl. IPs/intranet) with all of the browser's cookies, for links taken from feed items | Medium | CONFIRMED (code path) | **FIXED** | test added (web/test/extensionBackground.test.ts) |
| C-2 | Unsolicited shares: sender-controlled title/image/from-name go straight into the recipient's Saved; Android push fetches sender's image URL with no tap | Medium | CONFIRMED (code path) | **FIXED** (picture) | The notification no longer downloads the sender's picture: it is text only, and the server no longer sends the address. Sharing itself stays as it is on your word |
| C-3 | Inbox flood evicts real shares; no per-account storage cap (rows, texts) | Low | SUSPECTED | **OPEN** | Low: not fixed in this audit |
| C-4 | Device key in WebSocket URL query | Low | CONFIRMED | **OPEN** | Low: not fixed in this audit |
| C-5 | Web Push endpoint is any public https host; worker POSTs a VAPID JWT to it | Low | CONFIRMED | **OPEN** | Low: not fixed in this audit |
| C-6 | dompurify 3.4.17 has 2 advisories (SAFE_FOR_TEMPLATES only, not used) | Low | CONFIRMED | **OPEN** | Low: not fixed in this audit |
| C-7 | Android feed/page fetch has no private/IP/localhost host check, worker and extension differ too | Low | CONFIRMED | **OPEN** | Low: not fixed in this audit |
| C-8 | Proxy cache key ignores Accept / Accept-Language (cacheEverything) | Low | SUSPECTED | **OPEN** | Low: not fixed in this audit |
| C-9 | Android FeedFetcher has per-read timeout only (slow trickle never ends) | Low | SUSPECTED | **OPEN** | Low: not fixed in this audit |
| C-10 | Newsletter feed/email GET has no rate limit; mail to random codes creates DOs | Low | SUSPECTED | **OPEN** | Low: not fixed in this audit |

# Proposals

- **C-7, the Android app's own fetcher has no check on private addresses**, not approved, left as it is (the server and now the extension have it). Proposed: the same host rules in `FeedDiscovery`/`FeedFetcher`. Low, and it would stop feeds on a home network from loading, so it is your call.

# Visual pass

Web app at 360, 820 and 1440 px, light and dark, English, Dutch and German (Playwright, sample library, no backend), and the Android app (101 emulator screenshots on `main`, six languages).

| id | what | severity | status |
| --- | --- | --- | --- |
| CV-1 | Web: a long word in an article title was cut off at the card edge. | Medium | FIXED |
| CV-2 | Web, German, 360 px: the label "Ansicht" was squeezed to "Ans" by its control. The control now moves under the label. | Medium | FIXED |
| X2 | Android: in Search, the line under "Nothing found" was hidden behind the keyboard. | Medium | FIXED |
| X1 | Android, light theme: a slightly lighter band under the bottom bar (the system's scrim for the navigation bar). Left alone: it protects the three-button navigation. | Low | OPEN |
| CV-3 | Web, German: alert text squeezed beside its button. | Low | OPEN |
| CV-4 | Web: red text on the page tone is 4.38:1 (computed). | Low | SUSPECTED |

Also found while re-running the gate: the new extension test broke `npm run build` (missing Node types in that file); fixed. Not judged: screens with a real account and feeds, the sepia reader theme, widgets and notifications.

# Verified sound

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

# Residual risks

Android was not built or run here. DNS rebinding against the real feed loader could not be checked. dompurify has two advisories that do not apply to how it is used (C-6).

# Gates, baseline and final

| Gate | Baseline | Final |
| --- | --- | --- |
| Web `npm test` | 410 pass | 413 pass |
| Web lint | clean | clean |
| Worker `npm test` | 138 pass | 138 pass (untouched) |
| Android tests and lint | green on main (CI) | CI on this pull request |
