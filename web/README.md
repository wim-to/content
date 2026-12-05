# Reader on the web

The web version of Reader: the same feeds, folders and read articles as the Android app,
synced through the Reader account that signing in with Instapaper opens (see
`../docs/account.md` and `../docs/sync.md`). It is a static site (HTML, JavaScript, CSS): it runs
in the browser and keeps its data there (IndexedDB).

- Design: shadcn/ui style (Radix primitives with Tailwind), themed with the app's colours
  (`docs/design.md`, "Other platforms"). Three panes on wide screens; one at a time on phones.
- Feeds and article pages load through the feed loader in `../worker/` (browsers block most
  feeds otherwise). Pictures load directly.
- Full articles for feeds that send a summary or a teaser use Defuddle
  (https://github.com/kepano/defuddle), the same code the Android app runs; the reader switches between the feed's text and the full article, and keeps the
  last 100 full articles in the browser.
- Text settings (Aa, also in Settings › Article view): font, size, spacing, background (theme, sepia, dark) and
  Auto dark, as in the Android app. Settings › Article list › Mark as read on scroll.
- Article HTML is cleaned with DOMPurify before it is shown. Video players and other embeds
  become a card that opens them in a new tab; nothing plays inside the page.
- Keyboard: `j`/`k` next/previous article, `m` read/unread, `o` open on the website, `r` refresh. On a touch screen, swipe the list sideways for the other tab.
- Languages: English, Dutch, French, German, Spanish, Italian (the browser's language).

## Addresses it uses

Both are public (every visitor's browser sees them), so they are built in, in
`src/lib/config.ts`, and are not settings:

| Constant | What |
|---|---|
| `PROXY_URL` | The feed loader's address (`../worker/`) |
| `INSTAPAPER_CLIENT_ID`, `INSTAPAPER_REDIRECT_URI` | The Instapaper application's public client ID and its callback address (`docs/instapaper.md`) |

## Deploying (Cloudflare Workers)

It is published as a Worker with static assets (`wrangler.jsonc`), next to the feed loader:

1. Workers & Pages › Create › Import a repository › this repository, name `content-web`.
2. Root directory `web`, build command `npm run build`, deploy command `npx wrangler deploy`.
3. The feed loader's address is in `src/lib/config.ts`.
4. The site's address (`https://content.wim.to`) must be in `ALLOWED_ORIGINS` in
   `../worker/wrangler.toml`. The `workers.dev` address and preview links are off (`wrangler.jsonc`).

Every push to `main` then publishes the new version; pull requests get a build check, without a
preview link. Any
static host with https works too: upload the contents of `dist/` after `npm run build`.

`public/_headers` holds the response headers Cloudflare adds to every file, among them the
Content-Security-Policy (what the page may load). When the app needs a new address (another
server of its own), add it there; `test/headers.test.ts` fails when the feed loader's address and
the policy differ.

## Developing

```sh
npm ci
npm run dev
npm test
npm run lint
npm run build
```
