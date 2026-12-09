# Ecosystem status

Last verified: **2026-12-07** on the working tree. This file records what was
actually executed, not what was intended. The older `*_COMPLETE.md` /
`*_EXPANSION*.md` documents describe earlier expansion rounds; treat them as
history and this file as the current state.

## Verified green

| Check | Command | Result |
| --- | --- | --- |
| Server types | `cd meetzo-server && npm run typecheck` | 0 errors |
| Web types | `cd meetzo-web && npm run typecheck` | 0 errors |
| Server build | `cd meetzo-server && npm run build` | `dist/index.mjs` + `dist/migrate.mjs` emitted |
| Migrations | `cd meetzo-server && npm run test:migrations` | 161 files apply on an empty DB, second pass is a no-op, `integrity_check = ok`, no FK violations |
| Web static export | `cd meetzo-web && npm run build:static` | `out/` produced: 22 locale HTML roots, `/en/group-chats.html`, `robots.txt`, `sitemap.xml` (20 locales × 29 public routes) |
| Offline sync | `cd meetzo-server && npm run test:offline-sync` | ownership, cross-account isolation, batch CRUD, conflict, index, analytics |
| Server boot | `node dist/index.mjs` on a fresh `DB_PATH` | `/api/health` 200; docs hub live: `/api/docs/examples` 200 (5 examples), `/api/docs/pages` 200 (public by design), `/api/openapi.json` 401 without a session |
| Behaviour suites | see below | passing |

Behaviour suites run on 2026-12-07 (all from `meetzo-server/scripts`):
`test-match-questions`, `test-accessibility-preferences`, `test-feature-flag-migration`,
`test-account-deletion` (16/16), `test-account-media`, `test-couple-pulse`,
`test-relationship-depth`, `test-referral-platform` (11/11),
`test-payment-surface` (22/22), `test-observe` (28/28).

Repository audits (`npm run audit`) pass for: API parity, schema, contracts,
Google-auth ownership, plaintext chat delivery, env drift, dependency integrity,
event/query wiring, IDOR ownership, redirects, locale URL prefixes.

## Known red / not verified

- **Locale parity and untranslated copy.** 19 locales are missing 121 keys each,
  all `groupChats.*`-era strings added with the group-chat UI, plus a backlog of
  6k+ English strings under non-English locales (mostly legal pages). The runtime
  intentionally falls back to English (`src/i18n/request.ts`), so nothing crashes,
  but `tools/locale-parity.cjs` and `tools/untranslated-copy.cjs --strict` stay
  red until real translations land. Do not machine-fill English into the locale
  files: it hides the work from translators and trips the copy audit. Because of
  this, the aggregate `npm run audit` still exits non-zero at the locale-parity
  step even though every other audit passes.
- **Android build/tests.** `:app:testDebugUnitTest` currently fails at Kotlin
  compilation with ~550 errors across ~37 files (measured 2026-12-07). The
  dominant causes are not one broken file but an unreconciled API surface:
  duplicate repository declarations (`SettingsRepository`, `WellnessRepository`,
  `TimeCapsulesRepository`), ViewModels calling repository methods that the
  rewritten repositories no longer expose, Room entity field mismatches, and
  Compose state misuse (`MutableState<Boolean>` passed where `Boolean` is
  expected, impossible smart casts). `MobileRepository.kt` alone accounts for
  180. Treat this as a refactor of the repository/ViewModel contract, not a
  typing cleanup. CI (`.github/workflows/android-build.yml`) is the source of
  truth; do not ship an APK from an unverified local build.

## Working agreements

- Migrations are ordered by **full filename**. Duplicate numeric prefixes
  (two `0136_*`, several `0106_*`, …) are intentional parallel expansions and are
  safe: each filename is unique and `_cf_migrations` records filenames. **Never
  rename an existing migration** — production would re-run it under the new name.
- The server `getDB()` adapter is asynchronous: always
  `await getDB().prepare(sql).bind(...).first()/all()/run()`.
- `meetzo-web` is a static export: code under `src/app/api/**` never runs in
  production, and `next.config.ts` drops `.ts` pages in export mode. New
  server logic belongs in `meetzo-server`.
- Offline-first sync (API, ownership model, endpoints) is documented in
  `meetzo-server/OFFLINE_SYNC.md`.
- The documentation hub is wired in `src/index.ts` (`registerDocumentationHubRoutes`,
  19 routes under `/api/docs/*` plus `/api/openapi.json`); `/api/docs` is public by
  design and every mutation handler re-checks admin in its own body.
- `meetzo-mobile/` is retired; the Android app is `meetzo-kotlin-android/`.

## Focused check update (2026-12-09)

- `meetzo-server`: `npm run typecheck` passed after the date-safety reminder
  worker change.
- Android `:app:compileDebugKotlin` did not complete. The build reached
  `kaptGenerateStubsDebugKotlin`, then the Gradle JVM failed to reserve native
  memory for metaspace on this 7 GB host. No Kotlin compiler result was
  produced, so the Android deep-link change remains unverified here.
- Migration `0138_date_safety_checkin_prompt.sql` was added but not applied in
  this focused pass.

## Expansion cycle update (2026-12-09)

- Added a scheduled-date check-in prompt window with durable claim/retry state,
  an Android deep link to the existing safety-plan flow, and a separate
  community-group membership store so group-chat constraints cannot break
  community memberships.
- Completed the web join-request workflow with owner/admin review, durable
  notifications, paginated requests, invite acceptance, and approval-capacity
  enforcement. Private and secret groups are now limited to active members in
  discovery and post interactions.
- `meetzo-server` and `meetzo-web`: `npm run typecheck` passed after these
  changes.
- Migrations `0138_date_safety_checkin_prompt.sql` and
  `0139_community_group_membership_workflow.sql` were not applied. The local
  Android Kotlin compile did not reach the Kotlin compiler because Gradle ran
  out of native metaspace; its deep-link change remains unverified.

## Focused upgrade update (2026-12-09, current cycle)
- Fixed the missing Cloudflare Pages redirect for `/communities/groups`.
  `npm run audit:redirects` now verifies all 94 locale routes and redirect targets.
- Repaired the Android Date Safety Planner API contract: it now loads the actual
  array response, selects a current match, sends the server's `matchId` / `venueLabel`
  request shape, uses the supported `check-in` and `cancel` actions, and exposes
  scheduled arrival check-ins plus accepted trusted-contact sharing. The API keeps
  the web client's per-match list behavior and adds an owner-scoped all-plans query
  for Android.
- Verified web/server TypeScript, server bundling, `npm run audit:i18n` (3,181 keys
  across 20 locales), and `meetzo-server`'s migration harness (165 migrations,
  idempotent rerun, SQLite integrity clean). The migration harness used a temporary
  database; no production database was changed.
- Added `meetzo-server`'s `test:date-safety` regression harness to the default test
  chain. It passes owner isolation, direct-array and DTO shapes, check-in response,
  and supported action-name checks against the migrated temporary database.
- Fixed the quota harness's fixed-port collision: it now reserves an ephemeral
  loopback port and fails if its own server exits before readiness. The full root
  `npm test` chain passes, including 55 quota assertions and 76 ecosystem checks.
- `npm run web:build:static` passed after generating 1,909 routes; `meetzo-web/out`
  contains 1,902 HTML files and the required locale pages. Web and server typechecks
  pass, as do schema, auth, chat, contract, wiring, IDOR, redirect, URL, locale-key,
  dependency, and environment audits.
- API parity maps 768 client calls to 1,279 Hono routes with no missing client
  endpoints or shadowed routes; 499 server routes have no client caller and remain
  to be triaged as internal/admin routes versus product gaps.
- The strict copy audit still finds 4,005 English locale-strings across non-English
  locales, plus 765 legal-page strings reserved for professional translation.
- A fresh `:app:testDebugUnitTest` report, written after the Kotlin edits, shows 42
  tests and 0 failures; the debug sources therefore reached compilation. The
  separate release packaging process stalled without producing fresh artifacts and
  was stopped to free memory; the old APK/AAB are not verified for this source state.
- Production deployment is pending the committed release revision.
