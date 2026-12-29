# Privacy policy

_Last updated: 2026-12-29 (what stays after Delete synced data, and what the extension loads)_

Reader has no analytics, advertising or crash reporting. It works without an account. If you sign
in with your email address, Reader keeps your feed list,
read articles, saved articles (with their folders, notes, tags and highlights) and settings on its own
server (the owner's Cloudflare Worker), encrypted, so your devices stay the same.

## What the app sends, and to whom

- **The feeds you add.** To show new articles, the app downloads each feed you subscribed to
  from its own website: when the app starts, when you pull down to refresh, and when you add or
  import a feed. When you add a website, the app also loads that page and, if needed, a few common
  feed addresses on the same site to find its feed. These websites see your IP address and the
  app's name and version (the "user agent"), like any visit. No cookies or identifiers are sent.
- **Article pages.** When you open an article whose feed has only a summary, the app downloads
  that article's web page to show the whole article (turn this off in Settings › Article view › Load
  full articles; you can also switch it per article). Only the article text is kept; the page's
  scripts, images and trackers are not loaded. The website sees the same as for its feed.
- **Pictures.** Article pictures, list thumbnails and video previews are downloaded from where
  the feed or article says they are: usually the website itself or its image server (CDN), and
  for YouTube videos i.ytimg.com and for Dailymotion videos dailymotion.com. Those servers see your
  IP address, like any visit. Turn this off in Settings › Article view › Show images. Tracking
  pixels, including the open-tracking pixels of mail platforms in newsletters (Mailchimp, SendGrid,
  Substack, beehiiv and the like), and pictures or videos of 0 to 2 pixels are never loaded; only **Show original email** shows a newsletter as it was sent, with them.
- **Embedded players, as soon as you open the article.** An article's embedded video or audio
  (YouTube, Vimeo, Spotify, SoundCloud, Dailymotion, Apple Music, Apple Podcasts, Bandcamp, TikTok),
  and its embedded posts, maps, code and GIFs (Bluesky, Mastodon servers, Threads, Reddit, Twitch,
  Google Maps, CodePen, GIPHY), shows the service's own player in the article as soon as you open it, without playing until you
  tap (or click) play. A Mastodon post loads only after you tap it, as any website can be a Mastodon server, and so does a CodePen, which holds whatever its maker put in it. It loads from that service (YouTube's from youtube-nocookie.com), with
  its own scripts, and may set its own cookies, under that service's privacy policy; it sees your
  IP address and that Content's web app is the page showing it. A video the article's own site
  hosts plays in the app's own player, from that site, and loads only when you play it (its preview
  picture is a picture like the others). X and Instagram posts don't play inside:
  tapping one opens it in its app or your browser, as do embeds of other kinds.
- **Website icons.** Once per feed, the app loads the home page of the feed's website to find
  the site's small icon (favicon), and then downloads that icon (from the site, or wherever the
  site says it is, often its image server). If the site names none, its `/favicon.ico` is tried.
  The icon is shown next to the feed's name. These servers see the same as for the feed.
  A saved article from a website you don't follow shows that website's `/favicon.ico`, loaded from
  the same website the article itself comes from.
- **Signing in with your email address (#166).** Settings › Account › Email me a sign-in link
  sends the address you type to the owner's feed loader, which emails you a link through Resend
  (resend.com, from hey@wim.to), under Resend's privacy policy: Resend sees the address
  and the email. The link works once, for 30 minutes. The feed loader doesn't store the address:
  it keeps only a scrambled code of it (HMAC, with a secret only the feed loader has) to find your
  account, the ids of used links, and the times it emailed that code in the last hour, until the next time someone asks (so nobody can
  have a stream of emails sent to you). The app keeps the address on your device, to show it and
  your picture: signed in with an address, the app loads your picture from Gravatar
  (gravatar.com/avatar/ followed by a scrambled form, SHA-256, of the address), under Gravatar's
  privacy policy; there is none when the address has no Gravatar. Turn pictures off in Settings ›
  Reader › Show images to skip it. Your name comes from your public Gravatar profile too (#234): the
  app asks the owner's feed loader, which asks Gravatar (api.gravatar.com) with the same scrambled
  form of the address, so Gravatar sees the feed loader, not you. When you share with another Content
  user, the feed loader looks up your Gravatar name the same way, so they see who it is from.
  **People you shared with** (#235): the app remembers the last twelve addresses you sent something
  to and keeps them with your synced settings (encrypted, see Sync below), so every device offers
  them. To show them, it loads their Gravatar picture (as for yours, unless pictures are off) and asks
  the feed loader for their Gravatar name, which asks Gravatar with the scrambled form of the address.
- **Sync with your Reader account (off unless you sign in).** While the app is
  on screen (when it opens, a second after a change, on refresh, on Sync now, and at once when
  another of your devices changed something; never in the background) it reads and saves your data
  in your account on the owner's feed loader (a Cloudflare Worker, built from `worker/`, at
  content-worker.wim.to): one document with your feed list (addresses, names,
  folders, website and icon addresses), your folders and your settings (such as theme, text settings,
  pictures, list view, the words that hide articles, names you gave newsletter senders and the people you
  shared with; not the Unread filter, which stays on each device); and one record per item:
  which articles you read (feed address, article id and date; a mark goes when you make the article unread
  or delete the account, and has no other end date), and each article
  you saved (its address, title, picture address, the feed it came
  from, when you added it, whether you archived or liked it, its collection, tags, your note, your
  highlights with the highlighted passage and a few words around it, and how far you read it).
  For each article you saved it also keeps one copy of its text as the reader shows it (the
  article cleaned up from its web page, with picture addresses but not the pictures), stored by
  the first of your devices that opens it, so every device shows the same text and your
  highlights line up. That copy stays when you remove the article from Saved, so it is there when you save
  the article again; **Delete synced data** deletes it. If you connected Instapaper, it also holds your Instapaper access token and
  user name (with your settings), so your other devices are connected too without signing in to
  Instapaper again; disconnecting on any device removes it. While Instapaper is connected it also keeps, for each of
  those articles, what was last seen of it at Instapaper (its number, address, title, tags, like, archive, progress and
  the numbers of its highlights and their notes), so your devices don't undo each other's changes there; disconnecting removes that too. It never holds the text of articles you
  only read in a feed or your Instapaper password. Your settings are kept per app: the web app's
  and the Android app's, each the same on every device of that kind; the Android app's include the
  words you hide feed articles with (Settings › Feed), if you typed any. While the app
  is on screen it also keeps a connection open to the feed loader that only says when the document
  changed. The document and each record are stored encrypted (AES-256-GCM, with a key for your
  account derived from a secret that only the feed loader has) in Cloudflare's storage (Durable
  Objects), the records under scrambled names that don't show their addresses. The feed loader can
  decrypt them to send them to your devices; the owner could too, but doesn't look at them. Your account is found by a code derived from your email address; each device gets
  its own key, of which only a scrambled form (hash) is stored, with when it was made and last used. Nothing is logged. Cloudflare sees
  your IP address, under Cloudflare's privacy policy. **Sign out** (Settings › Account) forgets this
  device's key, **Sign out other devices** forgets every other device's key; **Delete synced data** deletes the document, the records, the stored article texts and every device's key from the server
  at once (your devices keep their own copy of the library, and the one you do it on the text of your saved newsletters); under the scrambled code of your
  email address only a random account code, used sign-in links and when emails were sent stay. After signing out, the web app and the Android app keep
  on the device (in the browser; on the phone in a file that is never backed up) which account was signed in last (its code and your address), only to tell whether the
  next sign-in is the same account: another account starts empty, so nothing of yours goes along.
- **Instapaper (off unless you sign in).** Settings › Saved › Instapaper › Sign in opens Instapaper's own
  page in your browser, where you approve Reader; Reader never sees your Instapaper password.
  Instapaper then sends back a one-time code, which the app gives to the owner's feed loader (a
  Cloudflare Worker, built from `worker/`). The loader adds Reader's client secret, swaps the code
  for an access token at Instapaper and hands the token back without keeping it. Nothing is logged, and Cloudflare sees your IP address, under
  Cloudflare's privacy policy. With the token the
  app talks to www.instapaper.com (the Android app directly, the web app through the feed loader,
  because browsers aren't allowed to call Instapaper), under Instapaper's privacy policy. The
  Android app keeps your reading list and your Instapaper account the same while it is open: it
  reads everything in your account and what changed since its last look, and sends the title, link,
  tags, like, archive and reading progress of the articles on your reading list, and removes from
  Instapaper what you take off the reading list. An article you saved in the last week also goes
  with the text Content shows for it (the article as Content took it from its website, #247), so
  Instapaper shows the same text; the web app does the same. On the app owner's own account it also asks
  Instapaper for its text of an article you open, which is kept on your device only. An Instapaper
  article without a web address (an email you forwarded to Instapaper, a PDF) comes into Saved with
  Instapaper's own page as its address; when you open it, the app asks the owner's feed loader for its
  text, which asks Instapaper's parser for it with your Instapaper token and the app's Instaparser key
  and passes the text back without keeping or logging it. That text is then stored in your Content
  account like the text of any saved article, so it is asked for only once. The web app
  reads and changes your saved list (archive, like, delete, move to a folder, tags, folders).
  **Sync highlights with Instapaper** (off unless you turn it on, per device): the passage you
  highlighted and its note go to that article in Instapaper, and the app reads the article's
  highlights there (when you open it, and before sending), so ones made in Instapaper come into
  Content and none is made twice. Signing out of Instapaper deletes the token from your device
  and, signed in to a Content account, from the account and so from your other devices; the token
  stays valid at Instapaper until you revoke it there.
- **Raindrop.io is no longer supported** (#179). The app no longer talks to raindrop.io. Updating
  the app deletes a Raindrop sign-in it still kept; revoke the app in Raindrop's settings to end
  it there too.
- **Sites you sign in to (Android, #180).** ⋮ › Sign in to this site opens that site's own page
  in a small browser inside the app, where you sign in as on any website (the site sees what it
  always sees, and its page loads its own scripts there). Done keeps the cookies that site set, on
  this phone only, in a file of their own that Android's backup and phone transfer leave out; they
  are never synced and never sent to the owner's feed loader. From then on the app sends them only
  to that site (and its subdomains), over https, when it loads that site's feeds and articles, so
  articles you pay for load in full. Those cookies are the sign-in browser's own (Android's
  WebView cookie store, which only that small browser, these requests and the players in articles use; each site only gets its own), so a sign-in the
  site renews stays valid, as in a browser; what the site sends back with its pages is kept
  there too. A copy taken at Done, in the file above, is used only when that store has none. When
  signing in goes through the site's sign-in service on another host (such as the Mediahuis
  account for De Standaard), the app notes where the sign-in starts and that service's hosts; when
  an article stops loading because the site's sign-in ran out, it opens that start page again and
  follows it through the service back to the site, sending each only its own cookies from that
  store, so the site gets a new sign-in without you signing in again. Settings › Article view › Sites you're signed in to › Remove forgets them.
- **Sharing with another Content user (#167).** Only when you send something: Share › Send
  with Content or a person shown with it (one article, #246). The app first asks
  the owner's feed loader whether the address you typed has a Content account. What you send (each
  article's address, title, picture address and short description), your own email address and the name on your
  Gravatar profile, if it has one, go to that person's account, so their inbox shows it came from you. It waits there,
  encrypted like everything in an account, until one of their devices takes it in, and is then
  deleted from the server; the article keeps who sent it and when, in that person's own account. Nothing is shared unless you share it, and nobody can send something from
  your address: the feed loader checks the address is yours. The name beside it is what the sender chose.
- **Newsletter addresses (only with a Content account).** Signed in to a Content account, every
  tag gets an email address, and so does No tag (content+<a random code>@in.wim.to). The feed loader
  knows a tag only by a hash of its id, never by its name. Newsletters sent to it are received by the owner's feed loader (a Cloudflare
  Worker, through Cloudflare Email Routing) and kept in your account, encrypted like everything in
  it: the sender's name (or their address when they give no name), the sender's website (the domain of their address, such as example.com,
  not the address itself), the subject and the email's HTML, without attachments. At most the newest
  100 per address, and none older than 90 days. They reach your devices as a feed, at an address
  only your account knows. Each newsletter's own link (for Open in browser, Share or Save) opens
  only that newsletter, never the others. Anyone who knows the email address can send to it, as with any address;
  only you can read what arrives. Pictures in a newsletter load from where the sender put them,
  like pictures in any feed, and senders often use them to see that an email was opened (Show
  images off prevents that). Each newsletter shows its sender with the icon of the sender's website
  (its `/favicon.ico`, loaded from that website, as for a saved article from a website you don't
  follow); that website sees your IP address, like any visit. Removing the address, or deleting your account, deletes it and its
  emails at once. The text of a newsletter you saved is kept in your account like that of any saved article, until you delete the account. Nothing is sent from these addresses. **Get a new address** (2026-11-15) gives a
  tag a new random code; the feed loader keeps the old code, linked to the same tag's emails, for
  14 days so mail to it still arrives, and then refuses mail to it; the code itself goes with the next mail to it, the next new address or your account.
- **Unsubscribing from a newsletter (2026-11-15, only when you tap Unsubscribe).** The feed loader
  keeps the unsubscribe address a newsletter names in its List-Unsubscribe header, with the email.
  When you tap **Unsubscribe** on a sender's page or in the reader, the app sends the feed loader
  the id of that sender's newest newsletter (no sign-in: the feed's address is the key). If the
  sender offers one-step unsubscribing, the feed loader sends that one request to the sender's
  https unsubscribe address, from the feed loader, not from your device: the sender sees
  Cloudflare's address, and learns that this address unsubscribed, nothing more. It goes only to a
  public https address, follows no redirects and is never repeated on its own. This is a network
  destination beyond your feeds and websites, approved by the owner. Otherwise the app opens the
  sender's unsubscribe page in your browser, or starts an email to its unsubscribe address in your
  email app, which you send yourself; the sender then sees you as with any visit or email.
- **Notifications (#235, off unless you turn them on).** In the web app, Settings › Account › Notify
  me when something is shared with me asks your browser's permission and gives the owner's feed
  loader this browser's push address (made by your browser's push service: Google's for Chrome and
  Edge, Mozilla's for Firefox, Apple's for Safari). It is kept encrypted in your account and forgotten
  when you turn notifications off or sign out, or when the same browser registers with another account
  (the feed loader keeps, under a scrambled form of the address, which account and device has it or had it last, also after you turn notifications off). When someone shares with you, the feed loader sends an
  empty message to that address; the push service sees that a message went to your browser, not what
  was shared or by whom, and your browser shows "Something was shared with you".
  On Android, Settings › Account › Notify me when something is shared with me asks Android's
  permission to show notifications (see Permissions below) and turns on
  Google's Firebase Cloud Messaging (firebase.google.com, under Google's privacy policy): the phone
  registers with Firebase, which gives it a token, and the token goes to the feed loader, kept like a
  browser's push address. When someone shares with you, the feed loader asks Firebase to deliver a
  message to that token with a preview, so the notification can show it: the first shared article's
  title, its intro (or the sender's message), the sender's name (or address) and how many articles were shared. **Google's Firebase sees that preview**, as well as
  the token, your IP address and that a message came; it doesn't see the article's link. The phone
  shows the notification silently, as text only: it downloads nothing for it. Turning it off or signing out deletes the token. Until you turn it on, Firebase
  isn't contacted at all. Firebase Analytics is not in the app.
- **Reporting a badly cleaned-up article** (⋮ › Report a problem with this article, #181): Send
  opens a pre-filled "new issue" page on github.com in your browser, with the article's link, what
  you picked, your comment, the app's name and version, and the article's text as Content shows it
  (#251), so it can be compared with the website. A text too long for the page's address is cut
  short there and put on your clipboard whole, for you to paste. Nothing is sent until you submit it
  there with your GitHub account, and the issue is then public, under GitHub's privacy policy.
- **Links you open** (Read on website, links in articles) open in your browser, under the
  website's own privacy policy.
- **Links you add or share to Reader.** A link put on the reading list without a title (Add link,
  or shared from another app) is loaded once from its website to read the page's title, description
  and picture, like opening the article. The website sees the same as for an article page.
- **Save and Share.** By default Save keeps the article's title and link on the app's own reading
  list on your phone (synced as described above when you are signed in). When you set Save or Share to an app in Settings, or pick one in
  Content's share sheet or Android's share menu, the title and link go to that app, under its
  privacy policy. Content's share sheet (#251) counts which apps you pick in it, on your phone only
  (never synced or sent), to show those first. Signed in to Instapaper (see above), the reading list
  is also kept in your Instapaper account. Nothing is sent otherwise.
- **Selected text.** In the reader, the menu over selected text offers Copy, Share and the apps
  that act on text (such as Translate), as Android's own menu does; the text goes to the app you
  tap, under its privacy policy, and nowhere else.

## What the app stores on your device

- Your feed list (with each feed's icon address) and folders, the downloaded articles and which ones you read.
- If you are signed in: a copy of the synced document and records as last synced, to merge changes, and read marks of articles another device read that this one hasn't downloaded yet.
- Your settings (theme, text settings, full articles, pictures, Save and Share targets, the Unread filter, mark as read on scroll), and how often you picked each app in Content's share sheet.
- Your reading list: each article's address, title, description, picture address, when you added
  it, whether you liked or archived it, its tags and how far you read it (in the app's database; on
  the web, the browser's storage). Without an account it is not sent anywhere; signed in, see above.
- The text of full articles you opened, and recently shown pictures, in the app's cache (Android
  may clear it).
- If you signed in: this device's Reader account key and your email address, in a file of their
  own (`datastore/account`); if you connected Instapaper: the access token and your Instapaper user
  name (`datastore/instapaper`). Android's backup and phone-to-phone transfer leave both out.

Android's own backup (to your Google account, if you turned that on) and phone-to-phone transfer
include the feed list, articles, read state, settings and Saved (in a large library without the texts of
older articles, as Android backs up at most 25 MB), not the cache, the account key or the Instapaper sign-in. With them goes a code of the account they
belong to (it opens nothing), so a restored library is never added to someone else's account. After
signing out offline, the app keeps the old account key until the server has heard of it. Removing a feed deletes its articles; uninstalling the app deletes everything.

The long-press menu of Content's icon on the home screen offers your first four feed folders
(#251), and other apps' share menus offer the people you shared with (#235). Android keeps these
shortcuts on the phone; they go nowhere else.

## Background activity

The app only downloads feeds and articles, and syncs, while you use it. A notification you turned
on downloads nothing: it shows the shared article's title, intro and sender as text, without its
picture, so the picture's website learns nothing until you open the app.

## Permissions

- **Internet:** to download feeds and articles, and to sync.
- **Notifications:** to tell you when something is shared with you. Android asks you only when you turn that on.
- **Network state, keeping the phone awake for a moment, and receiving Google's messages:** come with
  Firebase Cloud Messaging, which delivers those notifications, and are used only for that.

The app also declares that it looks for apps that accept shared links, so Settings › Save and
share and Content's share sheet can list them, and for apps that act on selected text (#251), so
the reader's selection menu can offer them. This is not a permission and reveals nothing to those
apps. Content itself accepts links shared from other apps; it saves them to Saved exactly like its
Save button, and only when you pick Content in the share menu.

## The web app

The web version (built from `web/`, published by the owner on Cloudflare at
`https://content.wim.to`) runs in your browser and keeps your feed list, articles, read state and settings in the
browser's storage on that device (IndexedDB). There are no analytics; the only account is the
Content account you sign in to with your email address.

- **Feeds and article pages** go through the owner's feed loader (a Cloudflare Worker, built
  from `worker/`), because browsers don't let a web page load most feeds directly. It loads
  only the address the web app asks for and passes it back; it stores none of it and logs
  nothing, and only the web app loads feeds through it. Cloudflare runs it, so Cloudflare sees which feed or page is
  loaded and your IP address, under Cloudflare's privacy policy. It keeps a copy of a feed or page for at
  most five minutes in Cloudflare's cache, shared by everyone reading the same one. For an article
  page it passes on your browser's preferred languages (as your browser would), so the site
  answers in your language; the site never sees your IP address, only Cloudflare's. The Android app
  loads feeds and pages itself, and uses the feed loader only for what is described above (your account and
  sync, sharing, names from Gravatar, notifications, newsletters and Instapaper).
- **Pictures and website icons** load directly from the websites, without telling them which
  page you came from.
- **Embedded players** (the services named above) show inside the article as soon as you open
  it, as on the phone: the service sees your IP address and that Content's web app shows it. X and
  Instagram posts and other embeds are cards; clicking one opens it on its own website in a new tab.
- **Sync** works as described above, through the same feed loader: the web app reads and saves
  the same document in your Reader account and keeps the same live connection while the page is
  visible. Whether a sidebar section is folded shut is remembered in the browser's local storage.
- **Instapaper** (off unless you sign in, in Settings › Saved): the page's sign-in leaves for
  Instapaper's own website and returns to the web app, which swaps the one-time code for an access
  token through the feed loader. It is kept in the browser's storage (IndexedDB) and, when you are signed in
  to your Content account, in that account (see Sync above). While the page is open, Saved is kept the same as your
  Instapaper account through the feed loader to www.instapaper.com: it reads what changed there and
  sends the title, link, tags, like, archive, folder and reading progress of your saved articles,
  and removes there what you remove from Saved. The loader passes
  the token on, and keeps and logs nothing.
- Removing the site's data in your browser deletes everything the web app stored.

If this changes, this file will be updated **before** the change is released.

Questions: open an issue in this repository.

## The browser extension (optional, #168)

The Content browser extension (`extension/`) only works with the Content web app: it runs on the web
app's own address and nowhere else. When the web app opens or saves an article, loads a feed that refuses the feed loader, or looks up the feed or icon of a site that does, it asks the extension to load
that page from your browser, with your browser's cookies for that site (so sites you're signed in to
load as you see them); that request goes from your computer straight to the site, not through the
owner's feed loader. **Save to Content** (the toolbar button, or right-click on a page or a link)
opens the web app with that address and title; the right-click menu only appears, it reads nothing. The
extension keeps nothing, sends nothing anywhere else, and doesn't look at the sites you visit. It
asks for access to all sites only because articles can be on any site.
