# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

RoTaKip is a group reading-tracker web app: an Express 5 + MongoDB/Mongoose **modular monolith** with a Vanilla JS client (no framework, no bundler beyond a custom minify script). Node 22.x. User-facing text, routes, commit-adjacent docs and many test names are Turkish; code identifiers and file names are English. `docs/architecture.md` is the authoritative (Turkish) architecture/conventions doc.

## Commands

```bash
npm install            # postinstall also runs build:assets
npm run dev            # builds assets, then node --watch src/server/start.js
npm start              # production start (does NOT rebuild assets)
npm run build:assets   # regenerate public/*.min.{js,css} + public/assets-manifest.json
npm test               # node --test; auto-discovers tests/**/*.test.js
node --test tests/unit/server/reading-edit-policy.test.js   # single file
node --test --test-name-pattern="app.js" tests/unit/server/architecture.test.js  # single test
npm run lint           # eslint . (lint:fix to autofix)
```

Requires a `.env` (see `.env.example`): `MONGO_URI`, `DB_NAME`, `SESSION_SECRET` are essential; Dropbox and OneSignal keys are optional — uploads/push depend on them. `SITE_ACTIVITY_ADMIN_GROUP_ID` (default `catikati23`, must pass `isSafeGroupId`) selects the group whose `admin`-authority members can open the admin/log pages (`requireSiteActivityAdmin`). `TEFEKKUR_KURAN_RADYO_URL` / `TEFEKKUR_RISALET_RADYO_URL` are the live radio stream URLs (prefer `https://`; empty → that radio shows as unavailable).

## Language

- Always converse, explain and plan with the user in natural, fluent Turkish.
- Keep code identifiers (variables, functions, file names) in English; write user-facing UI text and error messages in Turkish, addressing the user formally with **siz** ("Bağlantınızı kontrol edip tekrar deneyin", "Kaydettiğiniz makaleler"); short button/menu labels stay in the bare imperative ("Kaydet", "Tekrar dene", "Giriş yap"). In user-facing text the çetele "fields" (`ceteleFields`) are called **alışkanlık** (habit), never "alan" (code identifiers keep `field`).

## Server architecture (`src/server/`)

- `start.js` is the process entry: connects DB, creates indexes, starts Dropbox init, schedules jobs (`jobs/schedulers.js`), listens, and handles graceful shutdown.
- `app.js` is a thin **composition root**: it builds services/middleware and spreads them all into a single `routeDependencies` object passed to every `registerXRoutes(app, deps)` function. To expose a new service to routes, add it to that object rather than `require`-ing across modules.
- `tests/unit/server/architecture.test.js` enforces: `app.js` ≤ 320 lines, no direct `app.get/post/...` in `app.js`, route files must be named `*.routes.js`, and `package.json` `main`/`start`/`dev` must stay as they are.
- Feature modules live in `modules/<feature>/` split as `*.routes.js` (HTTP), `*.service.js` (business rules), `*.models.js` (Mongoose). Modules must not call another feature's routes file. External APIs only under `integrations/` (dropbox, onesignal, geocoding). Framework-free helpers in `shared/`.
- **Personal accounts** (`modules/accounts/`): one global `accounts` doc per person; session holds only `req.session.accountId`; **a group member doc `users_<groupId>._id` equals the account `_id`**; `requireGroupAuth` sets `req.auth`; only `membershipService` changes membership. Account-free sections for guests, login gate, personal data sync (`shared/account-sync.js`), cookie consent, invitations/join requests/group links. Details and per-module notes (`activity`, `announcements`, `books`, `habit-widget`, `invitations`, `join-requests`, …): `docs/claude/accounts.md` — read before touching accounts, auth, membership or data sync.
- Other modules: `activity`, `announcements`, `auth`, `books`, `cetele`, `content`, `groups`, `habit-widget`, `inspiration`, `invitations`, `join-requests`, `pages`, `readings`, `system`, `tesbihat`, `users` (descriptions in `docs/claude/accounts.md`). Services such as `tefekkurService`/`tesbihatService`/`ceteleService` are created in `app.js` and spread into `routeDependencies`.
- **Per-group collections**: each group's users, reading statuses, çetele entries and announcements are stored in dynamically created collections `users_<groupId>` / `readingstatuses_<groupId>` / `cetele_<groupId>` / `announcements_<groupId>` via `getGroupCollections(groupId)` in `modules/groups/group.models.js`. Group metadata is in the shared `UserGroup` model. Always validate group ids with `isSafeGroupId` before using them in collection names.
- Route registration order in `app.js` matters: protected page routes are registered before static file serving.

## Client architecture

- Express serves `public/app-shell.html` for group/content routes. `public/app/` contains native ESM modules loaded directly by the browser (not bundled): `shell-router.js` resolves the URL using `route-config.js` (`ROUTES` + `ROUTE_ASSETS`), loads the view HTML from `public/fragments/`, then lazy-loads the route's bundle via `assets-manifest.json`.
- Routes: `/grup/:groupId/`, `/gruplar`, `/sayfam`, `/tesbihat`, `/videolar`, `/tefekkur`, `/kitaplik` (legacy `/makaleler` 301-redirects), legacy `/groupid=:groupId` redirects. Route details, `/gruplar` ranking, `/sayfam` page, group page sections (Ben/Grup/Yönetim, çetele fields, hero themes) and the shared sticky page header / ☰ drawer: `docs/claude/group-page.md` — read before touching those pages.
- Feature source lives in `src/client/features/<feature>/` (JS + CSS together), shared code in `src/client/shared/`, shell styles in `src/client/shell/`. These are classic (non-module) scripts concatenated into bundles sharing globals.
- `scripts/build-assets.js` defines the bundle → source file mapping (`shell`, `group-common`, `okumalar`, `statistics`, `management`, `videos`, `tefekkur`, `articles`, etc.). **Adding a new client file requires adding it to a bundle there** (and to `ROUTE_ASSETS` if it's a new route bundle). Bundles with an `html` list also get their `?v=<hash>` references rewritten in those HTML files — this is why commits touch `public/*.html` versions after CSS changes.
- Generated `public/*.min.js|css` and `assets-manifest.json` are gitignored; never edit them by hand. Edit sources in `src/client/`, then rebuild.
- `admin.html`, `access-logs.html`, `login-logs.html` are standalone entry documents (bundles from `features/site-activity-admin/` and `features/activity-logs/`); they are not part of shell routing/preloading.
- `/tefekkur`: single route, sections via `?bolum=…` (kainat-kitabi, ayet, hadis, dua, risale, esma, kuran, ilahi, kuran-radyo, risalet-radyo, asr-i-saadet, podcast, 40lar, risale-dinle, esma-izle, siyer, riyazus-salihin, kirmizi-asa, iman-sartlari, belgesel, mekke-medine, nur-penceresi, anlik-tefekkur, kaydedilenler); API `/api/tefekkur/*`; bundle file order in `build-assets.js` matters. Details: `docs/claude/tefekkur.md`.
- Tesbihat › **Araçlar** (`/tesbihat?arac=zikirmatik|kible|imsakiye|camiler|dini-gunler|kazalar|asri-serifler`): views in `tesbihat.html` (`.tesbihat-tool-page`), modules `features/tesbihat/tesbihat-{zikirmatik,kible-math,kible,imsakiye,camiler,dini-gunler-data,dini-gunler,kazalar-data,kazalar,asri-serifler}.*` (Aşr-ı Şerifler: static list in the fragment, `&asir=<key>` reader, verses in `public/asri-serifler.json` generated by `scripts/import-asri-serifler.js` — never edit by hand); they are independent of Tefekkür: `tesbihat-*` classes/ids, shared tool styles in `tesbihat-tool-page.css`, Tesbihat's helpers (`tesbihat-utils.js`: toast, confirm, `ns.openSheet` → `shared/bottom-sheet.js`) on `window.RoTaKipTesbihat`; never put `tefekkur-*` classes or Tefekkür files into Tesbihat (both tabs stay mounted, so shared class names leak across). Storage keys keep their old `rotakip:tefekkur-*` names (user data). Legacy `/tefekkur?bolum=<tool>` redirects (server 301 + `route-config.js` `legacyRedirectPath`). Camiler reads 81 provinces' mosque lists from Mongo `province_mosques` (filled once by `scripts/import-mosques.js`, no automatic refresh). Details: `docs/claude/tefekkur.md`.
- Tesbihat home header button **5te5 Namaz** (`tesbihat-namaz.*`): daily prayer marking; record and auto-mark rule in `shared/prayer-log.js` (in both `tesbihat` and `articles` bundles, key `rotakip:namaz`, private to the person). Details: `docs/architecture.md`.
- `/videolar`: single route with feed / `?izle=` watch / `?bolum=shorts` / `?ara=` search / `?bolum=hesabim` library views; data from `modules/content/video.service.js`; user state in `localStorage` synced by `account-sync.js`; comments in `video-comment.*`. Details: `docs/claude/videos.md`.
- `/kitaplik` (route `library`, bundle `articles`): book search (Tefeül in the header) (`?arama=`, `GET /api/books/search`), Son Okunanlar, collection cards, book reader (`features/articles/books.*`), Makaleler (articles, category view, in-app reader, `GET /api/articles/*`). Details: `docs/claude/library.md`.
- The group page (`/grup/:groupId/`): sections `?bolum=ben|grup|yonetim`, one daily çetele form, first active `ceteleFields` entry is the reading field. See `docs/claude/group-page.md`. Never use the browser `confirm()`; use `window.okumalarAskConfirm`.
- **Android app** (`mobile/`, own `package.json`, ignored by root eslint): Capacitor 8 wrapper of the live site (`net.rotakip.app`). Site-side adaptations live in `src/client/shared/native-app.js`; new overlays must close on Escape or a `[aria-label="Kapat"]`/`[id^="close"]` button; bottom-docked layers with inputs pad by `var(--keyboard-inset, 0px)`. Bump `LATEST_APP_VERSION` in `shared/app-update.js` only after the release is live on Play. Widgets, notifications, shortcuts, App Links, offline worker: `docs/claude/android-app.md` — read before touching `mobile/` or `native-app.js`.
- Route-specific markup belongs in its `public/fragments/<route>.html`; group login/profile overlays live in `common-overlays.html` (loaded only on group routes).

## Conventions enforced by tests/lint

- `tests/integration/client/app-shell.test.js` asserts concrete markup, CSS values, and structure of the shell/fragments (e.g. nav item count/order, unique DOM ids across fragments, specific colors). UI changes often require updating these assertions.
- CSS `@media (max-width: …)` breakpoints must be one of **1023, 768, 480** px.
- Files/folders use `kebab-case` with descriptive names (no generic `script.js`, `style.css`, `index.js`).
- ESLint: `public/app/**` is ESM with `no-undef` as error; other client code is `script` mode with `no-undef` off; server code is CommonJS. Unused args prefixed with `_` are ignored.
- Terser strips `console.log/debug/info` from client bundles; use `console.warn/error` for anything that must survive in production.
