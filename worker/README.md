# Feed loader (Cloudflare Worker)

Browsers don't let a web page load most feeds and article pages (CORS). The web app in `web/`
asks this Worker instead: `GET https://<worker>/?url=<https address>`.

What it does, and doesn't:

- Fetches exactly the address it is given (https only, public host names only, at most 5
  redirects, at most 10 MB) and passes the answer back, with the final address in `X-Final-Url`.
- Passes only feeds and web pages (XML, HTML, JSON, text). Pictures load directly in the browser.
- Answers only the web app's own address(es) in `ALLOWED_ORIGINS`.
- At most 120 requests per minute per IP address (`LIMITER`), and 5 sign-in emails (`MAIL_LIMITER`).
- Stores nothing of what it loads and logs nothing (`observability` off). Cloudflare's cache keeps a
  feed for 5 minutes so many readers of one feed cost one download.
- The Android app uses it only to finish signing in to Instapaper (`POST /instapaper/token`), for the
  text of an Instapaper article without a web address (`POST /instapaper/text`) and for the Reader
  account (`/account/...`).

## Deploying

Once, in the Cloudflare dashboard (free plan):

1. Workers & Pages › Create › Import a repository › this repository.
2. Name `content-worker` (it must match `name` in `wrangler.toml`). Root directory: `worker`. Build command: none. Deploy command: `npx wrangler deploy`.
3. Give it a custom domain (Settings › Domains & Routes; here `content-worker.wim.to`) and put that
   address in the web app's settings (see `web/README.md`). `wrangler.toml` turns the `workers.dev`
   address and preview links off.
4. Put the web app's address in
   `ALLOWED_ORIGINS` in `wrangler.toml` (or under the Worker's Settings › Variables).

Every push to `main` then deploys the new version.

Check it on GitHub: the newest commit of `main` has the checks **Workers Builds: content-worker** and
**Workers Builds: content-web**. When they are missing (this happened after the repository moved to
another owner), connect the repository again for both: Cloudflare dashboard › the Worker › Settings ›
Builds. Then run a build on `main`.

## Developing

```sh
npm ci
npm test
npm run typecheck
npx wrangler dev
```

## Instapaper

`src/instapaper.ts` answers `/instapaper/...` (details in `docs/instapaper.md`):

- `POST /instapaper/token` with `{"code": "..."}` swaps the one-time sign-in code for an access token.
  It adds the client secret and the fixed redirect address, and returns only the token and user.
  Web and Android both use it (Android sends no `Origin`; the code is one-time and the redirect
  address can't be chosen by the caller).
- `/instapaper/api/...` forwards a short list of Instapaper calls for the web app (browsers can't call
  Instapaper). Only the web app's own addresses are answered; everything else is refused.
- `POST /instapaper/text` with `{"id": 123}`, the user's token and a Content account key in `X-Content-Key` (401 without one) gives the text of one of their
  Instapaper articles that has no web address (a forwarded email, a PDF): Instapaper's parser with
  Content's Instaparser key (`INSTAPARSER_API_KEY`), answered as `{"title", "html"}`. Both apps use
  it, only for such articles; 402 (the month's free credits used up) and 429 pass on as they are.

Set once: the client ID and redirect address are in `wrangler.toml`. The client secret is **not**; add
it as a Worker secret, never in the repository: Cloudflare dashboard › this Worker › Settings ›
Variables and Secrets › Add › type **Secret** › `INSTAPAPER_CLIENT_SECRET` (or
`npx wrangler secret put INSTAPAPER_CLIENT_SECRET`). The Instaparser key goes the same way, as the
**Secret** `INSTAPARSER_API_KEY`; without it, `/instapaper/text` answers 503 and emails show their
opening lines with Open in browser.

## Reader accounts

`src/account.ts` answers `/account/...` (details in `docs/account.md`): one Durable Object per
account keeps its device keys (hashed) and the sync document, compressed and encrypted with a key
derived from the `ACCOUNT_KEY` secret, and tells the open devices when it changes (WebSocket). The
Durable Objects come with the deploy (`wrangler.toml`); add the secret once: Cloudflare dashboard ›
this Worker › Settings › Variables and Secrets › Add › type **Secret** › `ACCOUNT_KEY` (a random
text of at least 32 characters; never change or lose it), or `npx wrangler secret put ACCOUNT_KEY`.

## Newsletter addresses

`src/newsletters.ts` gives each Content account email addresses that turn newsletters into feeds
(`docs/newsletters.md`). The code deploys with the Worker; the mail needs a one-time step in the
Cloudflare dashboard: Email Routing for the subdomain in `NEWSLETTER_ADDRESS` (`in.wim.to`, never the
main domain, whose own email would stop), Subaddressing on, and a rule sending `content@in.wim.to` to
this Worker. The steps are in `docs/newsletters.md`.
