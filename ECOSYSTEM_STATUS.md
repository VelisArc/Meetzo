# Ecosystem status

Last verified: **2026-12-09** on the working tree. This file records what was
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

- **Untranslated copy.** Locale key parity is now clean: all 3,181 tracked keys
  resolve in all 20 locales. `npm run audit:copy -- --strict` still reports
  3,288 English strings under non-English locales plus 765 legal-page strings
  reserved for professional translation. The runtime intentionally falls back
  to English (`src/i18n/request.ts`). The aggregate/CI audit compares exact
  locale-key and English-source hashes against a checked-in backlog baseline,
  so new or edited untranslated strings fail while known work remains visible.
  The separate strict copy audit continues to report the entire backlog; no
  English text was copied into locale files as a substitute for translation.
- **Android release artifact.** The debug unit-test report now shows 42 tests
  and 0 failures. The separate release packaging process stalled and was stopped
  without producing a fresh APK/AAB. Do not ship the older APK/AAB as verified
  for this source state; the Play Store release remains unverified.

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
- The strict copy audit still finds 3,288 English locale-strings across non-English
  locales, plus 765 legal-page strings reserved for professional translation.
- A fresh `:app:testDebugUnitTest` report, written after the Kotlin edits, shows 42
  tests and 0 failures; the debug sources therefore reached compilation. The
  separate release packaging process stalled without producing fresh artifacts and
  was stopped to free memory; the old APK/AAB are not verified for this source state.
- Production deployment and live-route verification are recorded below.

## Production deployment update (2026-12-09)

- Pushed the feature release as `d28d4dd`, fixed lazy SQLite initialization and
  added its missing-directory regression test as `aa6fa07`, then added resumable,
  checksum-verified Pages uploads as `9f69062`.
- Deployed the API at `aa6fa07` to `api.meetzo.online`. The release backed up
  the live database, applied the four pending feature migrations, passed the
  server's migration/auth/payment/ranking/referral/account-deletion/media suites,
  restarted `meetzo.service`, and reported API version `2.35.0` healthy. The
  focused `test:db-path`, server typecheck, and server build also passed locally.
- Deployed Cloudflare Pages project `meetzo-web`; Cloudflare reported deployment
  `https://dd8f45a6.meetzo-web.pages.dev` complete after all 4,064 assets were
  processed. Production smoke requests returned HTTP 200 for `/en`,
  `/en/communities/groups`, `/en/download`, `/sitemap.xml`, and `/robots.txt`.
  `https://api.meetzo.online/readyz` returned healthy version `2.35.0`.
- The pushed CI workflow runs `test:db-path`. Its regression test passes locally
  and reproduces the missing SQLite parent-directory failure. The CI copy audit
  now gates regressions against a hash-based backlog manifest while preserving
  `npm run audit:copy` as the full strict check. GitHub Actions status remains
  unverified from this workstation.
- Remaining gaps are the strict untranslated-copy backlog above, 499 server
  routes with no current client caller that still need triage, and the unverified
  Android release artifact. No Play Store release was made.
- The GitHub and Cloudflare credentials pasted into chat should be rotated. Any
  Android signing credentials that were exposed in a process invocation should
  also be replaced.

## Full ecosystem repair (2026-12-11, working tree)

Executed and verified in this pass:

- **API parity truth**: `tools/api-parity.cjs` now follows imports from
  `meetzo-server/src/index.ts` and only counts reachable routes; unregistered
  files are reported separately. That exposed 92 missing client endpoints,
  13 method mismatches, and 16 unregistered modules (203 routes) returning
  404 at runtime. After removing the unmounted duplicates (staged deletions
  in the working tree) and implementing the six remaining endpoints, parity
  is green: 810 client calls, 0 missing, 0 method mismatches, 0 shadowed.
- **Deterministic server logic**: `Math.random()` simulations (random
  accessibility failures, fake threat detections, random moderation flags,
  dice-roll verification outcomes in removed modules, random churn
  confidence, random personality jitter, simulated health checks) were
  replaced with deterministic checks over real data or explicit
  "no signal, no fabrication" behavior. A fresh survey shows remaining
  `Math.random()` uses are ID suffixes, template/variant picks, alias
  generation, and one intended reward-probability roll.
- **Missing endpoints**: `POST /api/feature-flags/evaluate`,
  `POST/DELETE /api/feature-flags/overrides` (new `flag_overrides` table,
  migration `0141_feature_flag_overrides_and_currency_columns.sql`),
  `GET /api/admin/ecosystem/creators`, and
  `POST /api/admin/ecosystem/currencies` are implemented and mounted.
  Profile completeness is owned by the api.ts 15-field implementation;
  a duplicate module was removed. A 22-check live smoke run against the
  built server passed (401/403/404/409 paths, override scoping, admin
  gates, currency creation + listing).
- **Security**: `advancedApi` API keys/key IDs now use
  `crypto.randomBytes` (previously `Math.random()`).
- **Test wiring**: `test-analytics-engine`, `test-api-key-platform`,
  `test-date-debrief`, and `test-time-capsules` gained package scripts;
  the root `npm test` chain now runs all 21 server suites plus the
  harnesses (previously 12 suites were not in the chain).
- **i18n**: the 3,288 locale-string untranslated backlog (224 keys × 19
  locales) is translated; the baseline is regenerated at zero and
  `npm run audit:copy -- --strict` is clean for product strings. All 159
  hard-coded JSX literals (35 files) were extracted to message keys with
  translations in all 20 locales (~320 new keys); `jsx-literals --strict`
  is now part of `npm run audit` and reports 0 findings. Legal pages
  (860 strings incl. child-safety, keyed under `legal.*`) remain English
  by policy for professional translation.

Verified green in this pass: `npm run audit` (exit 0), `audit:i18n`,
api-parity (exit 0), `test:migrations` (167 files), web typecheck, the
22-check endpoint smoke, and all 21 server suites individually.

Still open: a final full `npm run verify` + static-export build +
Android build pass on this 8GB host (a concurrent session's Gradle/Node
builds left under 1GB free and OOM-spawned typechecks; rerun when quiet),
306 unconsumed server routes awaiting triage (admin/internal/ops surfaces
with no client caller), and the Android release artifact (the debug APK
on disk predates the current sources).
