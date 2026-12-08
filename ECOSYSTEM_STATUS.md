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
