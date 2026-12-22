# Threat model

**Worth attacking:** the account (feeds, saved articles, notes, highlights, newsletters), the device key that opens it,
the Instapaper token, cookies of sites signed in to (Android, browser extension), the owner's servers and sending address.

| Who | How they get in | What stops them |
| --- | --- | --- |
| Visitor without an account | Feed loader, sign-in emails, newsletter addresses, push | Origin check, limits per address, public https hosts only, signed links that expire |
| Someone with an account | Another account's rows, texts, inbox; the server's storage | The account comes from the device key only; everything encrypted per account; limits per account, sender and address |
| Author of a feed, page or email | HTML, XML, addresses, pictures, sizes | Cleaned HTML, content rules in the browser, plain text on Android, no outside entities in XML, size limits, reading in one pass |
| Someone who shares an article | Name, title, picture in the inbox | The address is checked; a name that looks like an address is dropped |
| Another app on the phone | Exported screens, links | Only share and view; web links only |
| A harmful library or action | Build and release | Lock files, few libraries; actions pinned by tag (proposal: by commit) |

Input crosses into the apps at: feeds, pages, emails, OPML files, links from other apps, `/?save=`, shared articles, push
messages, Instapaper's answers and rows from other devices.
