# Rules for Claude Code sessions in this repository

Content (formerly Reader), an Android app built from the `android-app` template (a private repository). The
owner is **not a developer and does not review code**. CI, tests, lint and these rules
are the safety net. Follow them every time.

## Workflow
1. **One focused change per branch and pull request.** Start a new branch from an up-to-date
   `main` (`git fetch origin main && git checkout -b <branch> origin/main`). Never reuse an old
   or merged branch for a new change.
2. **Before finishing, run and fix everything:**
   ```
   ./gradlew testDebugUnitTest lintDebug
   ```
   CI builds the debug and release APKs on every push, so don't build them here unless a step below asks for it.
   If you touched `scripts/` or the workflows, also run `python3 -m unittest discover -s scripts/tests`.
   Then push and make sure CI on the pull request is green. On a `claude/` branch CI
   only builds (no tests or lint), so **the run above is the only test and lint run before the merge**; they run
   again on `main` afterwards. A newer merge cancels the older run on `main`, so merges
   don't need to wait for each other.
   **Emulator tests** (the Android app on an Android emulator, `docs/testing.md`) run only when started.
   Start them on the branch (`gh api -X POST repos/{owner}/{repo}/actions/workflows/emulator.yml/dispatches -f ref=<branch>`)
   only when the owner asks, or when a change can't be trusted without a device: gestures,
   rotation or lifecycle, a bug that passed unit tests and still failed on the phone. Then add a
   check for it to the "App flows" in `scripts/emulator-flows.sh` and make sure the run is green.
3. **Write the pull request description in plain language** (fill in `.github/pull_request_template.md`):
   what changed and why, in words a non-developer understands, and **exactly what to tap on the
   phone to test it** (step by step, with what they should see). The owner tests by installing
   the debug APK from the pull request's CI run (Checks → CI → Artifacts). It installs as a
   separate app, "Content Dev" (`to.wim.content.debug`), next to the released one.
4. **Testing on the phone does not block merging.** The owner doesn't review code, so green CI is
   what a pull request needs to be merged. The owner tries the change afterwards with the test steps
   from the description (the debug APK stays on the pull request's CI run, and every push to
   `main` builds a new one) and always before a release. A problem found then is fixed in a new
   pull request.

## Never do these without asking first (and saying why)
- Delete, skip, `@Ignore`, or weaken tests, lint checks, CI steps or workflows to make something
  pass. Don't add a lint baseline or disable a lint check. **Never remove the release workflow.**
- Add Android permissions or network destinations beyond the ones in `PRIVACY.md` (only the feeds
  and websites the user adds, the pages of their articles, and the pictures those contain), analytics, crash reporting, ads or tracking. No background
  downloads. Keep Android's block on unencrypted (`http://`) traffic.
- Add new dependencies (libraries or Gradle plugins). Prefer what is already in
  `gradle/libs.versions.toml`. Use **DataStore** if the app needs to store data.
- Change the `applicationId` (`appId` in `app/build.gradle.kts`) or the signing setup once the
  app is released: phones would refuse to update it.

## Never commit
Secrets, keystores (`*.jks`, `*.keystore`), `keystore.properties`, passwords or API keys.

## Code rules
- Kotlin + Jetpack Compose + Material 3, single `app` module, mainstream libraries only.
- **Every logic change gets new or updated unit tests** (`app/src/test/`). Keep logic in plain
  Kotlin classes without Android types (no `Context`, `View`, Compose) so it runs on the JVM
  (`data/Library.kt`, `feed/`). Composables only display state and forward clicks. HTTP only in
  `feed/FeedFetcher.kt`, for pictures through Coil (`RssReaderApp.newImageLoader`), and for sync in
  `sync/AccountClient.kt` and `sync/LiveUpdates.kt` (the Reader account on the feed loader, see
  `docs/account.md` and `docs/sync.md`), for Instapaper in `instapaper/` (see `docs/instapaper.md`),
  and Firebase Cloud Messaging's own connection for notifications in `push/` (opt-in, #235).
- **All user-visible text goes in `app/src/main/res/values/strings.xml`**, never hard-coded. In
  Compose, read strings with `stringResource` or `LocalResources`, not `LocalContext`.
  Add the translation to **every** `values-xx/strings.xml` (currently: `nl`, `fr`, `de`, `es`, `it`),
  using the wording table below.
- Dependency versions live only in `gradle/libs.versions.toml`.
- Versions are automatic (git tags / release workflow). Don't edit `versionName`/`versionCode`.

## Web app and feed loader
- **Feature parity: the phone and the web app do the same things.** Every new feature or behaviour
  change goes into both apps in the same pull request, each in its own design system (Material 3
  on Android, shadcn/ui on the web: see "Design" below; parity is about behaviour, never looks).
  Never build something for one app only. The only exceptions are
  things one platform can't do or where they make no sense (Android's share menu, Direct Share,
  touch gestures such as pulling past the end of a list, the browser's keyboard shortcuts); name the exception in the pull request and in `docs/decisions.md`. If an existing
  feature turns out to be missing in one app, say so and add it.
- `web/` is the web app (React, TypeScript, Vite, Tailwind, shadcn-style parts in
  `src/components/ui/`), `worker/` the Cloudflare Worker that loads feeds for it. The Android
  rules above apply in spirit: logic in `web/src/lib/` with Vitest tests, all text in
  `web/src/lib/i18n.ts` in every language, no analytics or tracking, new npm packages only after
  asking. The sync file format is shared with Android (`docs/sync.md`): change both together.
- Before finishing a change there, run in that folder: `npm ci`, `npm test`, `npm run build`
  (web, also `npm run lint`) or `npm run typecheck` (worker).

## Design
- **Two design languages, never mixed.** Android is **Material 3**; the web app is **shadcn/ui**
  (Radix with Tailwind, in `web/src/components/ui/`). The apps share what they *do* and the brand
  (icon, seed blue, wording), never what they *look like*. "As on Android" in a web change means the
  same behaviour, not the same widget.
- **Android UI work** (new screens, changes, reviews): use the `material-design-3-ui` skill in
  `.claude/skills/` together with `docs/design.md`; where they differ, `docs/design.md` (the
  owner's choices) wins.
- **Web UI work: no Material on the web.** Build from the parts in `web/src/components/ui/` and
  shadcn/ui's look. Never use the Material skill there, and never bring in Material's components,
  shapes, colour roles or motion: no filled tonal buttons, pill-shaped (`rounded-full`) buttons or
  fields, segmented buttons with a check, filter chips with a check, a pill behind the selected
  navigation item, a round 56 px search bar, snackbars, floating action buttons or floating
  toolbars, text buttons in `primary` for Cancel or Done, `primary` section headings, a tinted
  `accent`, 12–28 px corners, Expressive shapes or bouncy springs. Their shadcn counterparts are
  listed in `docs/design.md`, "Other platforms". A feature that needs a new kind of part on the web takes
  shadcn/ui's version of it (or its nearest look), and says so in the pull request.

## Keep docs in sync
- Behaviour change → update `docs/` and, if it touches data or permissions, `PRIVACY.md`.
- Notable decision (new library, architecture choice, minSdk change, …) → add a dated entry to
  `docs/decisions.md`.
- Structure: `docs/structure.md`. Design and flow: `docs/architecture.md`. What is tested and how:
  `docs/testing.md`. User guide: `docs/usage.md`. Building and releasing: `docs/installation.md`.
- Look and feel: follow Material 3 (the `material-design-3-ui` skill) and this app's own choices in
  `docs/design.md`.

## Shared wording

Shared settings and actions use the same words in every app and language (strings are kept in
English, Dutch, German, French, Spanish and Italian).

| Meaning | en | nl | de | fr | es | it |
| --- | --- | --- | --- | --- | --- | --- |
| Theme: follow the device | System | Systeem | System | Système | Sistema | Sistema |
| Theme: light / dark | Light / Dark | Licht / Donker | Hell / Dunkel | Clair / Sombre | Claro / Oscuro | Chiaro / Scuro |
| Settings section | Appearance | Weergave | Darstellung | Apparence | Apariencia | Aspetto |
| Wallpaper colours | Dynamic color | Dynamische kleuren | Dynamische Farben | Couleurs dynamiques | Color dinámico | Colori dinamici |
| Back | Back | Terug | Zurück | Retour | Atrás | Indietro |
| Cancel / Save | Cancel / Save | Annuleren / Opslaan | Abbrechen / Speichern | Annuler / Enregistrer | Cancelar / Guardar | Annulla / Salva |
| Clear | Clear | Wissen | Löschen | Effacer | Borrar | Cancella |
| Retry | Retry | Opnieuw proberen | Wiederholen | Réessayer | Reintentar | Riprova |
| Dynamic color, supporting text | Use colors from your wallpaper | Kleuren van je achtergrond gebruiken | Farben deines Hintergrundbilds verwenden | Utiliser les couleurs du fond d’écran | Usar los colores del fondo de pantalla | Usa i colori dello sfondo |
| Go to settings | Open settings | Naar instellingen | Zu den Einstellungen | Ouvrir les paramètres | Abrir ajustes | Apri impostazioni |
| Setup needed (Notion apps) | Connect to Notion | Verbind met Notion | Mit Notion verbinden | Connexion à Notion | Conéctate a Notion | Collegati a Notion |
| Close a dialog that only shows something | Close | Sluiten | Schließen | Fermer | Cerrar | Chiudi |
| Finish an editing mode | Done | Klaar | Fertig | OK | Listo | Fine |
| Leave an account | Sign out | Uitloggen | Abmelden | Se déconnecter | Cerrar sesión | Esci |
| Screen reader: reorder handle | Reorder | Volgorde wijzigen | Neu anordnen | Réorganiser | Reordenar | Riordina |
| Screen reader: move a row | Move up / Move down | Omhoog / Omlaag | Nach oben / Nach unten | Monter / Descendre | Subir / Bajar | Sposta su / Sposta giù |

- Prefer the shortest clear wording ("System", not "Follow device (Auto)").
- American spelling in English ("color").
- Address the user informally in Dutch, German, Spanish and Italian (je, du, tú, tu) and with
  "vous" in French.
- Labels and buttons in sentence case.
- Help text only says what the screen doesn't: a consequence ("Your SIMKL lists stay as they
  are"), where data goes, or a term people may not know. It never restates a label ("Hide
  specials" needs no "Leave out special episodes"), describes a standard control (drag handles,
  switches, tapping a row) or explains why the app was built this way. One sentence where
  possible; longer setup steps go in an `ExpandableSetting` or the user guide.
- Subtext under settings rows (this app's rule, 2026-12-05; on Android and on the web):
  1. A row that holds a value (choice, text, time) shows the current value.
  2. A row that opens another settings page shows that page's current state when it has one
     ("Connected to Instapaper", "System · Cards"). With no single state it has no subtext, and it
     never lists what is inside the page or describes it.
  3. A switch or action row gets subtext only for a consequence, where data goes, or a term people
     may not know: one short sentence, never restating the label or saying what tapping does.
  4. A longer explanation goes in footer text below the group (`SettingsExplanation` on Android, a
     small muted line under the group on the web) or on the page the row opens, never under the row.
  Warning and error lines, disabled-state status and the shared Dynamic color line stay as they are.
- Buttons name the action as briefly as the language allows; drop "mark as", "markeren als",
  "als … markieren" and the like when the screen already makes it clear ("Gezien", not
  "Markeren als gezien").

## Decisions stay in this repository
A choice made for this app (a look, a component, a rule) applies to this app only.
- Never copy it into the template (`wimvdon/android-app`) or another app's repository, and
  never write it down as a rule for "all apps" or "every app", unless the owner asks for exactly
  that in their own words.
- When a change looks useful for other apps, say so in the pull request description and let the
  owner decide.
- In the template itself, change only what the owner asks for. Apps made from the template
  later get it; existing apps don't, unless the owner asks.

## Releasing (only when the owner asks)
Actions → Release → Run workflow on `main` → choose `patch`, `minor` or `major`.
See `docs/installation.md`, "Making a release".

Start it only once CI on the newest commit of `main` is green: the release checks that once and
stops within a minute (it doesn't wait) while CI is still running.