# Ecosystem status

Last verified: **2026-12-23** on **`v2.36.10` (`versionCode 23610`)**. This file records what was
actually executed, not what was intended. The older `*_COMPLETE.md` /
`*_EXPANSION*.md` documents describe earlier expansion rounds; treat them as
history and this file as the current state.

## Verified green

| Check | Command | Result |
| --- | --- | --- |
| Server & web types | `npm run typecheck` | 0 errors (both `meetzo-web` and `meetzo-server`) |
| Web lint | `npm run lint` | 0 errors, 0 warnings (`--max-warnings=0`) |
| Repository audit | `npm run audit` | 960 client calls, 628 Android Retrofit, 1,214 Hono routes, 0 missing/mismatched/shadowed, 0 IDOR review items, 3,681 keys × 20 locales, 0 hard-coded UI strings, 0 env drift |
| Version & deps check | `node tools/deps-check.cjs` | `10 places, all 2.36.10`, `0 problem(s)` |
| Server build | `npm run server:build` | `dist/index.mjs` (3.9 MB) + `dist/migrate.mjs` (11.5 KB) |
| Migrations | `npm --prefix meetzo-server run test:migrations` | 186 files applied, idempotent, integrity ok |
| OTP & story media suite | `npm --prefix meetzo-server run test:auth-otp-media` | passed (non-existent/banned reset suppression, 60s cooldown, 3/hr reset cap, Resend failure cleanup, CORS `exposeHeaders`, 2 MB open Range cap, 416, ETag/304, If-Range, HEAD, privacy) |
| Ecosystem regressions | `test:ecosystem-fixes` & `test:ecosystem-bugfixes` | passed |
| Web static export | `npm run web:build:static` | `out/` produced: 2,069/2,069 static pages |
| Android unit tests | `.\gradlew.bat :app:testDebugUnitTest --no-daemon` | `BUILD SUCCESSFUL`: 46 tests, 0 failures, 0 errors |
| Android signed release AAB | `.\gradlew.bat :app:bundleRelease --no-daemon` | `Meetzo-2.36.10-23610-release.aab` (52.50 MB / 55,054,308 bytes), `jarsigner -verify`: `jar verified.` |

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
- **Production deployment pending.** `v2.36.10` (`versionCode 23610`) changes (migrations `0151`-`0158`, OTP anti-abuse/existence guards, and Range/ETag/2 MB chunked story-media streaming) are verified locally and built into `Meetzo-2.36.10-23610-release.aab`, but have not yet been pushed to `origin/main` or deployed to `api.meetzo.online` / Cloudflare Pages / Play Console.
- **Unconsumed server routes.** `npm run audit` reports 323 client-unconsumed server routes (admin/internal/ops vs. future UI) still untriaged.
- **Local CI commit.** Commit `da42d05` (`.github/workflows/web-ci.yml`) remains local only because pushing workflow files requires a GitHub token with `workflow` scope.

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


## Matching and call integration expansion (2026-12-23)

- Repaired AI embedding generation, recommendation, and training queries to use the live schema: indexed `match_participants` membership, `swipes.swiper_uid`, `swipes.target_uid`, and canonical `super_like` actions. Bumped embeddings to `v2.1.0` so stale vectors regenerate from current tables, corrected the factor offsets to match the 128-vector layout, and kept post-interaction dimensions out of the profile similarity score.
- Focused in-memory SQLite probes confirmed recommendation exclusion behavior, training labels for matched and passed users, and the schema-correct embedding, match, and message reads.
- Replaced fixed matching metrics with deterministic logistic training over acted AI recommendation impressions and the feature snapshots saved before each swipe. The swipe handler closes the latest matching impression; training uses an 80/20 chronological split and a seven-day post-action outcome window, then reports holdout accuracy/precision/recall/F1/AUC, persists learned parameters, and applies them to recommendation scores. Runs with fewer than 50 matured samples or without both classes in train and holdout return an explicit 422 instead of saving fabricated metrics; old fixed v2 metrics are no longer returned as current. New scores stay on the deterministic cold-start formula until enough post-deployment impressions mature. Unacted impressions expire after 30 days and acted training rows after 180 days.
- Added migration `0151_matching_model_parameters.sql` for durable parameters and `0154_matching_recommendation_training_index.sql` for the acted-impression window. Their SQL, impression action linking, and seven-day label query passed a focused SQLite probe. The repository migration harness itself could not start because Node reported `uv_os_get_passwd` `ENOMEM` before executing the harness.
- Consolidated the call quality report across legacy `video_calls` and newer `call_sessions`, with participant authorization and normalized sample fields. Updated the web client return type to match the aggregate report object.
- The route audit now normalizes dynamic parameter names and reports no mounted conflicts. The latest API parity run reports 938 client calls (615 Android declarations), no missing endpoints, method mismatches, or shadowed routes; 339 server routes still have no detected client caller and require triage.
- `npm run server:typecheck` and `npm run web:typecheck` passed after these changes. No static export, Android build, or deployment is claimed for this cycle.
- Hardened relationship health writes with couple-membership checks, bounded fields, validated enums/dates/ratings, rate limits, and caller-only assessment history. Couple creation still verifies a match on the server and has no client flow yet, so this work does not imply a mutual-consent UI.
- Exposed group-chat message search and pinned-message feeds in the web chat pane and Android chat screen; added the matching Android API, repository, and view-model paths and localized the web controls in all 20 locales. Search treats user input as a literal FTS phrase and omits deleted messages.
- Added the shared-media and shared-links tab to Android, matching existing web coverage, with a typed links route and safe HTTPS/HTTP opening. Added Android group-call list/schedule/join/leave/end controls and typed responses; join reports session and ICE readiness because the current group-call API has no media-signaling channel. API parity now reports 951 client calls (623 Android declarations), with no missing endpoints, method mismatches, or shadowed routes. Web and server typechecks passed. An Android compile attempt before the final group-call additions reached `kaptGenerateStubsDebugKotlin` and the Gradle JVM crashed on native memory allocation, so the final Android changes remain uncompiled. No static export was run in this cycle.

## Verification update (2026-12-23, current worktree)

- The complete `npm run verify` chain exited 0: web and server TypeScript, ESLint, repository API/schema/contract/security/i18n audits, and the root regression suite all passed.
- The migration harness applied all 182 migration files to a fresh temporary SQLite database; its second pass applied no migrations, `integrity_check` returned `ok`, and there were no foreign-key violations.
- Added `user_settings` to both self-service and internal account erasure. The schema-driven account-deletion suite now passes all 16 checks.
- Cross-platform sync is covered by `test:cross-platform-sync`: exact account UID isolation, settings create/upsert, malformed input handling, and registered status/conflict endpoints pass. Settings locale strings now resolve and are translated across all 20 locales; the locale audit tracks 3,629 keys and the product-copy baseline reports no untranslated product strings.
- WebRTC call inboxes now return only unacknowledged signals in delivery order. A bounded, authenticated recipient-scoped acknowledgement endpoint and web client polling guard prevent already handled offers, answers, and ICE candidates from replaying every second. `test:call-signal-ack` passes auth, recipient isolation, ordering, input bounds, and no-replay checks.
- Fixed matching-model training SQL and added `test:matching-model`; mature recommendation outcomes produce holdout metrics and persist the trained feature weights. The full suite also passed the 44-case match ranker and this training regression.
- The final `git diff --check` produced no whitespace errors.
- This pass did not produce fresh web static-export or Android build artifacts. At verification time the 8 GB host had about 2.9 GB free memory; prior Android assemble attempts on this host ended during JVM native-memory allocation. Static export and Android compilation remain unverified for the current sources. No deployment was performed.
- The broad visual and motion work is still in progress. Shared web components and the global page shell have improved focus, reduced-motion handling, transitions, and interaction states, and the welcome, settings, privacy, and group-chat surfaces have current UI updates. A fresh rendered review/build of every route and a verified Android build are still outstanding; this update does not claim the full product-wide design/performance goal is complete.

## Follow-up audit and parity update (2026-12-23)

- The API parity audit initially misclassified live group-chat client routes because `meetzo-web/src/lib/groupChats.ts` builds them through `chatPath(id)`. The scanner now resolves local static URL helpers and determines each call's HTTP method inside its owning client function. Current parity: 951 client calls (618 Android Retrofit declarations), no missing routes, method mismatches, or shadowed routes. The previously reported group-chat bans, calls, reports, and role endpoints are confirmed as consumed by the web client.
- Added `tools/test-api-parity.cjs` to the root test chain. It checks that the route-helper resolution does not regress for the group-chat moderation/call consumers. The focused test passed.
- After this parity change and the global not-found copy fix, `npm run audit` passed, including the JSX literal audit (0 findings), 20-locale key parity (3,629 keys), and product-copy baseline (clean). Web TypeScript passed with a 1.5 GB heap cap, and ESLint passed for `SiteNotFound.tsx` and `global-not-found.tsx`.
- A subsequent full `npm run verify` rerun stopped during web TypeScript with Node heap/native allocation failures before lint, audit, or tests ran. At that time, the existing local Next processes were active and free memory had fallen to about 2.3 GB. This is an incomplete rerun; the earlier full verify pass and the later focused checks are recorded separately.

## Mutual couple consent expansion (2026-12-23)

- Added migration `0155_relationship_couple_consent.sql` to backfill the
  legacy `couples.user_a/user_b` identities into `uid_a/uid_b` and create a
  pending invitation ledger with one pending request per member pair. The
  ledger references `profiles`, which is the authoritative member table;
  `users` is only a compatibility table in this schema.
- Couple requests now require a current match and remain pending until the
  invited member accepts. Only invitees can accept or decline; only requesters
  can cancel. The accept batch reactivates an older pair row where present,
  guards that work on the invitation still being pending, and makes repeat
  acceptance idempotent. Couple health writes require an active couple.
- Wired invitation lists, consent actions, active couple display, and current
  match selection into the existing web and Android relationship hubs. The web
  hub resolves matched profiles to names and all 20 locales now include the
  invitation status labels.
- Added `test:relationship-couple-consent` with database-backed checks for
  pending consent, member-only actions, cancellation, decline, acceptance,
  repeat acceptance, and legacy-row backfill. It passed against a fresh
  migrated SQLite database. The npm/tsx launcher hit a Node native
  `os.userInfo()` ENOMEM before loading the test; the same test passed through
  the tsx ESM API with a process-local user-info shim.
- Server and web TypeScript checks passed, all locale JSON files parsed, and
  `git diff --check` passed. API parity now reports 956 client calls, 628
  Android Retrofit declarations, and no missing routes or method mismatches.
  The Android compile remains unverified: the capped Gradle attempt could not
  connect to its single-use daemon on this host.

## Route metadata and auth loading follow-up (2026-12-23)

- A rendered export title scan found 22 localized route titles with duplicate
  `Meetzo | Meetzo` branding (440 HTML files across 20 locales). Page metadata
  now leaves branding to the root title template, and `localizedMetadata`
  removes a trailing brand before the template runs. Calls pages now use the
  localized navigation label for their page title; the previous `calls.title`
  value was the form label `Call Title` and showed up as the page heading too.
- Auth bootstrap now aborts a hung `/api/auth/me` request after 10 seconds,
  clears the timer on completion/unmount, and always releases the global auth
  loading state. This prevents an unreachable API from keeping protected
  routes behind the spinner indefinitely.
- App-wide ESLint passed after the title changes. After the final auth deadline
  adjustment, targeted `AuthProvider` ESLint, full web TypeScript, and
  `git diff --check` passed. Source metadata scan no longer finds route titles
  that append the brand twice.
- The earlier static output on disk contains 2,062 HTML files and 2,065 RSC
  text payloads. Sample welcome/settings HTML is about 296–299 KB raw and
  85 KB gzip. The last static build output was generated before the newest
  auth and metadata edits; a rebuild was deferred with only about 1.4 GB of
  free physical memory on this 8 GB host.
- Local rendered preview requests to the production API were rejected by its
  CORS allowlist because the preview origin was `127.0.0.1`. That preview is
  not valid evidence about deployed authenticated pages. Full rendered visual
  review and a current static export remain open; no Android artifact or
  deployment was produced in this follow-up.
- A fresh `npm run audit:api` still reports 956 web calls, 628 Android Retrofit
  declarations, 1,213 Hono routes, zero missing endpoints, zero method
  mismatches, and zero shadowed routes. It also lists 327 server routes with
  no client consumer; those need product vs. admin/ops triage before any are
  treated as missing features.

## API consumer audit correction (2026-12-23)

- Added recognition for named web API wrappers ending in `Request`. This
  connects the concrete callers of `relationshipRequest` and `pulseRequest`
  to their registered server routes, which the previous scanner treated as
  unconsumed despite live Relationship and Couple Pulse UI code.
- Added regression assertions for relationship invitation, assessment, goal,
  Couple Pulse read/write, and group-chat moderation/call routes.
  `npm run test:api-parity` passes. Fresh parity reports 960 client calls,
  zero missing endpoints, zero method mismatches, and zero shadowed routes;
  the unconsumed server count fell from 327 to 323.
- Those 323 routes still require actual feature vs. compatibility vs.
  admin/operations classification. This scanner fix only removes verified
  false orphan reports; it does not claim the remaining routes are all bugs.

## Latest repository audit and static export attempt (2026-12-23)

- `npm run audit` passed after the API scanner correction. It reports 3,672
  locale keys across 20 locales, no hard-coded UI strings, clean product copy,
  clean schema/contract/auth/chat/IDOR/redirect/wiring checks, and no mounted
  route conflicts.
- The canonical `npm run web:build:static` passed prebuild ESLint and Next.js
  production compilation, then failed during static prerender after
  1,551/2,069 pages with worker exit code `3221226505`. At the same time a
  Gradle `:app:testDebugUnitTest --no-daemon` process was active and consumed
  about 2.3 GB across its JVM processes; free memory was about 1.5 GB at the
  failure. This is not a successful current export.
- The partial `.next` output had 1,545 HTML files, no duplicate `Meetzo | Meetzo`
  titles in generated pages, and no `localhost:3000` references. The older
  `out/` export remains stale for the newest edits. A completed fresh export
  and rendered review remain outstanding.

## Deep runtime bugfix and full verification pass (2026-12-23)

- **Critical foreign-key sync fix (`0158_sync_profiles_to_users_compat.sql`)**:
  `meetzo-server/src/db/d1.ts` enforces `foreign_keys = ON`, while 18
  migrations (`0114`–`0147`) declare FK references to `users(uid)` (19 tables
  in the active migrated schema) even though `profiles` is the authoritative
  member table and nothing populated `users`. Added an idempotent backfill and
  `AFTER INSERT` / `AFTER UPDATE OF uid` / `AFTER DELETE` triggers from
  `profiles` into `users`.
- **Feed FTS5 sync fix (`0157_feed_posts_fts_triggers.sql`)**:
  `0098_social_feed.sql` created `feed_posts_fts` without triggers, causing
  `GET /api/feed/search?type=posts` to return zero results. Added `ai`/`ad`/`au`
  triggers plus an idempotent backfill. All 3 FTS5 tables (`messages_fts`,
  `group_chat_messages_fts`, `feed_posts_fts`) now have complete sync triggers.
- **SQLite ISO-vs-`datetime()` comparison fixes**: wrapped 93 raw column
  comparisons against `datetime(...)` across 28 server modules with
  `datetime(col)` so ISO-8601 `'T'` timestamps from `nowIso()` evaluate
  accurately against same-day SQLite windows.
- **Social feed, group chat search, calling, alias, and insights fixes**:
  - `socialFeed.ts`: fixed `matches` visibility SQL (`match_participants`
    instead of non-existent `matches.uid`), enforced `circle`/`close_friends`
    and visibility gates across detail/comments/comment-create (returning 404
    for missing posts), reactions, shares, and bookmarks; fixed broken
    `PATCH /api/feed/preferences` upsert SQL and `sortOrder` validation; fixed
    FTS5 `snippet()` arg order, FTS5 phrase quoting, `LIKE` wildcard escaping,
    `author` resolution, `COALESCE(author_uid, uid)` on stories, safe JSON
    parsing, `scheduledAt` validation, actor display names in notifications,
    and webhook mention UIDs.
  - `groupChats.ts`: fixed FTS5 `snippet()` argument order (column index `3`).
  - `videoCalling.ts`: deduped/capped `calls/start` participants, included group
    participants in `calls/history`, normalized schedule `invitee`/ISO dates,
    replaced `LIKE` recording consent check with exact JSON membership,
    validated call status (matching the `video_calls` CHECK constraint, mapping
    `'ended'` → `'completed'`) and metrics without stamping `ended_at` on
    non-terminal states, kept group calls active in `leave` while other
    participants remain, used call `matchId` and active-only checks for
    recordings, made participant IDs deterministic, reused
    `verifySessionAccess` for signals, and capped signal payloads at 64 KB.
  - `aliasGenerator.ts`: fixed email local-part matching with `ESCAPE '\\'`,
    blocked conversation-starter IDOR, used safe JSON parsing, and clamped
    `count`.
  - `socialFeatures.ts`, `insightsEngine.ts`, `comprehensiveNotifications.ts`,
    `ecosystem.ts`, `ecosystemExpansion.ts`: replaced the `hasViewedStory()`
    stub with a batched `story_views` query; fixed `insightsEngine.ts` to use
    canonical `'like'`/`'super_like'` actions and actual `target.age`; guarded
    raw `json_each()` and `JSON.parse()` calls; added `'super_like'` to
    `ecosystemExpansion.ts`.
- **Web and Android fixes**:
  - `RelationshipHub.tsx`: prevented `undefined.trim()` when saving an
    unchanged existing prompt.
  - `RelationshipHealthPanel.tsx`: fixed the status select `aria-label` and
    wired dedicated `relationship.health.*` labels across the form.
  - `GroupChatsHub.tsx` and `GroupChatsScreen.kt`: kept pinned and search views
    synced on react/pin/delete (and web edit); hardened Android link-scheme
    parsing (`Locale.US` lowercase + `runCatching`).
  - `VoiceVideoModels.kt`: changed `CallSignalRequest.payload` from
    `Map<String, String>` to `JsonObject` for nested WebRTC SDP/ICE payloads,
    with a new serialization test in `ApiSerializationTest.kt`.
- **Test wiring**: added `test:relationship-couple-consent`,
  `test:admin-api-keys`, and the new `test:ecosystem-bugfixes` suite to the root
  `npm test` chain.
- **Verified green in this pass**:
  - `npm run typecheck` (`exit 0`)
  - `npm run lint` (`--max-warnings=0`, `exit 0`)
  - `npm run audit` (`exit 0`: 960 client calls, 628 Android Retrofit declarations, 1,214 Hono routes, 0 missing/mismatched/shadowed, 3,681 keys across 20 locales, 0 hard-coded UI strings, 0 IDOR review items)
  - `npm run server:build` (`exit 0`)
  - `npm test` (`exit 0`: 186 migrations applied/idempotent/integrity ok, 16/16 account deletion, quota, ecosystem, ecosystem-v3, relationship-couple-consent, admin-api-keys, ecosystem-bugfixes, and all remaining suites)
  - `npm run web:build:static` (`exit 0`: 2,069/2,069 pages, 2,062 HTML files, 0 duplicate `Meetzo | Meetzo` titles)
  - `npm run mobile:test` (`:app:testDebugUnitTest --no-daemon`, `BUILD SUCCESSFUL`: 46 unit tests, 0 failures, 0 errors)
  - Still open: Android signed release APK/AAB packaging and live deployment (not performed in this pass), plus triage of the 323 client-unconsumed server routes (admin/internal/ops vs. future UI).
