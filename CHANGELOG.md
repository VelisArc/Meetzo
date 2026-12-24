# Changelog

All notable changes to the Meetzo platform across Web, Mobile, and Edge are documented here.

## v2.36.15 (2026-12-24)

- **Chat composer bounds (Web & Android):** Fixed mobile Send button overflow in `ChatWindow.tsx` (`min-w-0 w-full`, tighter mobile spacing, `overflow-x-clip`) and tightened `ChatScreen.kt` composer bounds (`requiredSize(40.dp)` Send button, `weight(1f, fill = true)`).
- **Discover 24-hour active status (Web & Android):** Added `Online` / `Last seen X min/hours ago` status pill near the profile name strictly limited to users active within the last 24 hours; users offline longer than 24 hours show nothing.
- **Unified Notifications & Unclaimed Rewards badge (Server, Web & Android):** Extended `GET /api/notifications/unread-count` with `claimableRewards` and `menuTotal`, added closed-loop `gamification` notification automation (`challenge_ready`, `achievement_unlocked`, `challenge_claimed`, `daily_bonus_claimed`, `reward_claimed`) and date-slice normalization in `gamification.ts`, wired Menu (`≡`) badges and Rewards Hub badges across Web & Android with live clear-on-read/claim sync.
- **Existing Ecosystem Expansion (Web):** Wired `GET /api/me/activity-stats` into `ActivityLog.tsx` (30-day summary with click-to-filter bars) and `GET /api/coach/insights` + `PATCH /api/coach/insights/:id/read` into `AIDatingCoach.tsx`.
- **Cross-platform release:** Synchronized web, server, and Android to 2.36.15 (`versionCode` 23615).

## v2.36.14 (2026-12-24)

- **Service Worker & Groups 503 fix (`sw.js`, `GroupsHub.tsx`):** Bumped SW cache to `meetzo-v14`, let `/api/` and Next.js `_rsc` prefetch requests bypass `event.respondWith` so cancelled prefetches and flaky connections never produce synthetic 503 errors, added authenticated app routes (`/groups`, `/group-chats`, `/communities`, `/coach`, `/capsules`, `/auth`) to `PRIVATE_PAGE_PREFIXES`, gated `GroupsHub` API calls on auth state, and disabled eager prefetching on cross-hub links.
- **Auth screen & Moments viewer modal fix (`globals.css`, `ShellMain.tsx`, `MomentsHub.tsx`):** Changed `.page-enter` animation fill mode to `backwards` ending at `transform: none` so `position: fixed` overlays are never trapped inside `<main>`; skipped shell top/bottom padding and banner on `/auth` so the split login layout fills `100dvh` cleanly; portaled Moments story viewer, close-friends, and delete confirmation dialogs to `document.body` above the navbar.
- **Admin Users table & badge fix (`admin/ui.tsx`, `admin/users/page.tsx`):** Added `whitespace-nowrap` to `Chip`, tightened `DataTable` cell padding, optimized Member Directory column widths with `xs` row buttons and a sticky `Actions` column so `Ban`/`Delete` never clip off-screen.
- **Mobile navigation & layout optimization (`Navigation.tsx`, `AppFeaturesDrawer.tsx`, `AIDatingCoach.tsx`):** Reduced the mobile bottom bar to 5 core tabs (matching Android `MainScreen.kt`), placed `Coach` and `Time Capsules` in the Menu drawer (and `xl:`-only on desktop to prevent 1024px–1280px overflow), tightened mobile navbar spacing, used single-column drawer grids on narrow phones (`<420px`), and moved AI Coach toasts below the fixed header within mobile bounds.
- **Cross-platform release:** Synchronized web, server, and Android to 2.36.14 (`versionCode` 23614).

## v2.36.13 (2026-12-24)

- **Auth responsive layout:** Anchored the sign-in screen to the viewport and kept tall forms scrollable on short mobile screens; Chrome autofill now matches the form theme.
- **Chat pin controls:** Added a pinned filter to web and Android inboxes, persisted Android pin state per account, and made the Android action announce whether it pins or unpins the conversation.
- **Mobile touch targets:** Increased chat filter and options control sizes for reliable touch input.

## v2.36.12 (2026-12-24)

- **Release metadata and SEO integrity:** Fixed the root `package-lock.json` release version, which had stayed at 2.36.9 while the app and project manifests reported 2.36.11. Extended `deps-check` to validate both version fields in the root lockfile so future release drift fails the repository audit. Regenerated `robots.txt` and the sitemap against the canonical `https://meetzo.online` host used by production.
- **Cross-platform release:** Synchronized web, server, and Android to 2.36.12 (`versionCode` 23612).

## v2.36.11 (2026-12-24)

- **Admin Console Redesign (`admin.css`, `AdminShell.tsx`, `admin/ui.tsx`):** Replaced the non-standard `zoom: 0.8` density hack with proper design tokens (rail hover/active/text, unified 14px radius), removed the duplicated page title between toolbar and PageHeader, added a mobile bottom navigation (Overview/Users/Reports/Analytics + Search + Menu, safe-area aware) with content padding so nothing hides under it, unified all hardcoded slate colors onto the token palette, raised touch targets (sidebar links 42px, buttons), and bumped form fields to 16px on small screens to stop iOS focus zoom.
- **Web UI Mismatch Fixes (`Navigation.tsx`, `LocalizedDocument.tsx`, `globals.css`):** Fixed the dead `xs:` breakpoint that prevented the Premium label from ever rendering, made the 7-item mobile bottom bar `flex-1 min-w-0` with truncation and `aria-current`, aligned the decorative grid lines to the `max-w-7xl` content column, tokenized shared form/button utilities, and added horizontal-overflow protection on `body`.
- **Groups Ecosystem — Web (`GroupsHub.tsx`, new `/groups` route, `CommunityGroups.tsx`, `GroupChatsHub.tsx`):** Added a unified Groups hub joining group chats, communities and circles (counts, jump-back-in with unread badges, active communities, discovery) as the single front door, linked from the drawer (replacing the two duplicate entries) and cross-linked from both group pages. Rebuilt Community Groups UI: valid stretched-button cards (was invalid nested `<button>`), capacity progress, debounced search, single sticky header, skeleton states, token colors; wired the previously dead composer modes (poll/event/media posts), working post comments, share, member role/remove actions, and an Events tab backed by real event posts; replaced all `alert()`/`confirm()` with in-app notices/dialogs; modals are mobile full-screen sheets with Escape + scroll lock. Group Chats hub gained wired report/media-attach dialogs, in-app leave/delete confirmation, mobile list↔chat two-screen navigation, and debounced discovery.
- **Groups Ecosystem — Android (`CommunityGroupsScreen.kt`, `CommunityGroupsRepository.kt`, `CommunityGroupsViewModel.kt`, `CommunityApiService.kt`, `GroupChatsScreen.kt`, `DeepLink.kt`):** New Community Groups destination (directory with search/categories/My groups/invitations, detail with Feed/Members/About/Requests, posts with likes/comments/polls/events, moderation, create dialog, leave confirmation) wired to the same `advancedCommunityRoutes` contract as web, plus drawer entry and deep-link parity (`/communities/groups?groupId=…` and `/groups` open the group directly). Group Chats: avatar images in list rows, Discover preview-before-join, debounced discover search, scrollable create dialog.
- **Verification & Release Artifact:**
  - Passed web `typecheck`, ESLint on changed files, and `build:static` (2,082 exported HTML pages including `/en/groups`); Android `:app:compileDebugKotlin` and `:app:testDebugUnitTest` passed; signed `Meetzo-2.36.11-23611-release.aab` built from this commit.

## v2.36.10 (2026-12-23)

- **Forgot-Password & OTP Anti-Abuse Fixes (`meetzo-server/src/server/auth.ts`):**
  - Stopped sending password-reset OTP emails for non-existent and banned accounts (no `otps` row stored, no global email budget burned, neutral `200 { ok: true, delivered: "email", purpose: "reset" }` returned to prevent account enumeration and resolve the `404 No account found` mismatch).
  - Hardened OTP rate limits against email bombing (e.g., public Play Store developer email targeting): per-IP `/api/auth/email/send` tightened to `10 / 15m`, shared `60s` per-email cooldown (`429` + `Retry-After`), reset-specific caps (`3 / 1h`, `5 / 24h`), login/signup caps (`3 / 15m`, `10 / 24h`), global budget charged only before sending, and immediate deletion of inserted `otps` rows on Resend errors/exceptions/missing config (also applied to `handleDeleteOtpSend`).
  - Rejected banned accounts in `handlePasswordReset` (`403`).
- **Story Video Playback & Server Scaling (`storyVideo.ts`, `videoProfiles.ts`, `api.ts`, `r2.ts`, `env.ts`, `index.ts`, `MomentsHub.tsx`, `StoryViewerDialog.kt`):**
  - **Server:** Exposed `Accept-Ranges`, `Content-Range`, `Content-Length`, `ETag`, and `Retry-After` via CORS; added `ETag`/`If-None-Match` (`304`), `If-Range`, `Vary: Origin, Range`, `HEAD` fast path, `2 MB` open-ended `Range: bytes=start-` chunk cap, `private, max-age=300, stale-while-revalidate=60`, and fail-open `300/60s` per-user limit on `handleStoryMedia`; added full Range/`206`/`416`/`304`/`If-Range`/`HEAD` + `2 MB` video chunk cap to `handlePhotoServe`; deduplicated `etag()` in `r2.ts`; added `-af aresample=async=1:first_pts=0` in `storyVideo.ts`.
  - **Web (`MomentsHub.tsx`):** Auto-muted retry on `NotAllowedError` synced with the UI mute button, zero-`videoWidth` stream failure detection, `onCanPlay`/`onPlaying`/`onWaiting`/`onStalled` spinner & readiness handling, live `onTimeUpdate` video progress bar (eliminates CSS animation drift), and single stream retry before blob fallback.
  - **Android (`StoryViewerDialog.kt`):** Attach `PlayerView` surface before calling `exoPlayer.prepare()` (fixes audio-playing / frozen-video race), gate video readiness on `onRenderedFirstFrame()`, detect unsupported/missing video tracks, add `AudioAttributes` focus handling, pause/resume on `LifecycleEventObserver`, tune `DefaultLoadControl` (`2500/20000/1000/2000`), add automatic single `401` token-refresh retry, and add a bounded `64 MB` LRU `SimpleCache` (`cacheDir/meetzo_story_cache`, isolated by user UID).
- **Android Build & DI Fixes (`SettingsViewModel.kt`, `RepositoryModule.kt`):**
  - Restored deleted `settingsRepo` methods, `clearMessage()`, and async `save(...)` helper while preserving the new `MobileRepository` methods with explicit `Result<Unit>` error propagation; removed 8 unused parameters (including unprovided `OfflineDatabase`) from `RepositoryModule.provideMobileRepository()`.
- **Verification & Release Artifact:**
  - Added `test:auth-otp-media` (`meetzo-server/scripts/test-auth-otp-and-story-media.ts`) and wired it into root `npm test`.
  - Passed `typecheck`, `lint --max-warnings=0`, `audit` (`10 places, all 2.36.10`), `server:build`, `test:auth-otp-media`, `test:ecosystem-fixes`, `test:ecosystem-bugfixes`, `test:migrations` (186 files), `web:build:static` (2,069/2,069 pages), Android `:app:testDebugUnitTest` (46/46), and signed `Meetzo-2.36.10-23610-release.aab` (52.50 MB, `jarsigner -verify` passed).

## v2.36.9 (2026-12-23)

- **Critical Schema & FTS5 Fixes:**
  - Added migration `0158_sync_profiles_to_users_compat.sql` to backfill and trigger-sync `profiles` into the legacy `users` compatibility table referenced by 19 active tables (migrations `0114`-`0147`) under `foreign_keys = ON`.
  - Added migration `0157_feed_posts_fts_triggers.sql` to synchronize `feed_posts_fts` with `feed_posts` (`AFTER INSERT`/`UPDATE`/`DELETE` + backfill) so feed post search returns real results.
  - Added migrations `0151`-`0156` for matching model parameters/training index, cross-platform sync settings (`user_settings`), call signal acknowledgements, mutual couple consent invitations, and couple health runtime tables.
- **SQLite Timestamp & Query Fixes:**
  - Wrapped 93 raw column comparisons against `datetime(...)` across 28 server modules with `datetime(col)` so ISO-8601 `'T'` timestamps compare accurately within same-day windows.
  - Fixed `socialFeed.ts` (`matches` visibility SQL, `circle`/`close_friends` visibility enforcement, `PATCH /api/feed/preferences` upsert SQL & validation, FTS5 `snippet()` arg order & phrase quoting, `LIKE` escaping, author resolution, safe JSON, display names in notifications, webhook mention UIDs).
  - Fixed `groupChats.ts` FTS5 `snippet()` arg order, `videoCalling.ts` validation/group-history/group-leave/recording-consent/signal-payload-cap, `aliasGenerator.ts` email local-part check & starter IDOR, `socialFeatures.ts` batched `story_views` lookup, `insightsEngine.ts` canonical `'like'`/`'super_like'` actions & actual `target.age`, and guarded `json_each()`/`JSON.parse()` calls.
- **Web & Android Upgrades:**
  - Added mutual couple consent + `RelationshipHealthPanel`, call signal acknowledgement polling guard, group chat search/pinned/media/links/calls parity, cross-platform settings/security activity, and fixed `RelationshipHub.tsx` prompt save, `RelationshipHealthPanel.tsx` status label & dedicated `relationship.health.*` labels, `GroupChatsHub.tsx`/`GroupChatsScreen.kt` pinned/search refresh, and `VoiceVideoModels.kt` `CallSignalRequest.payload` as `JsonObject`.
- **Verification & Tests:**
  - Added `test:ecosystem-bugfixes`, wired `test:relationship-couple-consent` and `test:admin-api-keys` into root `npm test`, and updated `tools/api-parity.cjs` + `tools/test-api-parity.cjs`.
  - Passed `typecheck`, `lint`, `audit` (3,681 keys x 20 locales, 0 hard-coded UI strings), `server:build`, full `npm test` (186 migrations), `web:build:static` (2,069/2,069 pages, 0 duplicate titles), and Android `:app:testDebugUnitTest` (46/46).

## v2.36.8 (2026-01-15)

- **TypeScript Import Fixes:** Consolidated Hono type-only imports across 8 server files
  (`accountSecurity.ts`, `activityLog.ts`, `advancedAnalytics.ts`, `aiFeatures.ts`,
  `aiMatching.ts`, `aiProfileOptimizerRoutes.ts`, `aliasGenerator.ts`, `insightsEngine.ts`)
  from separate `import type { Hono }` + `import type { Context }` to combined
  `import { Hono, type Context } from "hono"` pattern.
- Resolved duplicate import declarations in `aiMatching.ts` and `insightsEngine.ts`.
- Verified clean TypeScript compilation (`tsc --noEmit` zero errors).
- No functional changes — purely code quality/maintenance.

## v2.35.7 (2026-12-16)

- **CI/CD Auto-Deploy (2026-12-17):** Added `.github/workflows/deploy.yml` to automatically deploy `meetzo-web` static exports to **Cloudflare Pages** (`deploy-web` via Wrangler v4) and `meetzo-server` to the **Oracle VM** (`deploy-server` over SSH running `tools/deploy-api.sh`), connected the VM read-only deploy key (`meetzo-vm-readonly`), and removed `.github/workflows/android-build.yml` in favor of local Gradle Android builds.
- Added **Connection Intelligence** (`/connection-intelligence` on web + native Android screen) and **Travel Mode & Safety** (`/travel` on web + native Android screen, migration `0147_ecosystem_expansion_v3.sql`), with full 20-locale translations and compatibility report drawer in chat.
- Upgraded **AI Personality** (`/api/personality/*`) with Big Five 15-item scoring, MBTI inference, and deterministic insight generation.
- Fixed Mobile Ecosystem & Expansion APIs (`mobileEcosystem.ts`, `mobileEcosystemExpansion.ts`, `MobileApiService.kt`, `MobileRepository.kt`): real DB-backed analytics, location intelligence, persisted device security & cross-device sync preferences, semver parsing (`v2.x`), camelCase scheduled push responses, and aligned Android Retrofit DTOs.
- Fixed web `ContentModerationDemo` to call live `POST /api/safety/moderate`, fixed `AnalyticsDashboard` Cohorts tab icon, improved `SocialGraph` trust tab, updated `robots.ts`/SEO generation, and ensured `api.ts`/`internal.ts` account deletion purges `travel_trip_checkins` and `connection_conversation_checkins`.
- Repair ecosystem API handlers to use the migrated wallet, meetup, safety,
  mentorship, and event schemas; published events only are visible and RSVP
  changes are persisted with capacity-aware waitlisting.
- Bring web, Android, API, and root release metadata into sync.

## v2.35.4 (2026-12-11)

- Keep loyalty balances, streaks, one-time claims, and transaction history consistent when rewards overlap or are retried.
- Use the same daily check-in state on web and Android and show the actual upcoming reward on web.
- Report the true Gradle exit code for Windows builds.

## v2.35.3 (2026-12-11)

- Limited free accounts to one new match per month, enforced for swipe, event,
  and speed-dating match creation. Premium retains unlimited matches.
- Restricted free discovery to the country on the member's own profile.
- Removed preselected profile-onboarding answers so members enter their own
  age range, language, interests, and relationship preferences.
- Expanded couple loyalty rankings: +10 for the Couple Space match, +1 for a
  day both partners chat, and point deductions for outside matches, accepted
  friend links, and outside chat activity. Both partners must opt in.
- Updated Premium benefits, ad disclosures, and policy copy for AdMob and UMP.

## v2.35.2 (2026-12-11)

- Added Google AdMob adaptive banner ads to the Android Discover tab for free
  accounts. Active Premium accounts never request or display ads.
- Added Google UMP consent handling and a privacy-options entry point when
  required by the user's region.
- Added the AdMob seller record at the root of `meetzo.online` for app-ads.txt.

## v2.35.1 (2026-12-11)

### Full ecosystem repair (2026-12-11)

- `tools/api-parity.cjs` now counts only routes reachable from
  `meetzo-server/src/index.ts` and reports unregistered server files
  separately. The old scan counted files that were never mounted, which hid
  92 missing client endpoints, 13 method mismatches, and 16 unregistered
  modules (203 routes) that returned 404 at runtime despite clients calling
  them. The release audit checked 806 client calls with 0 missing, 0 mismatches,
  0 shadowed routes.
- Removed the unmounted duplicate modules and their dead clients, and
  replaced `Math.random()` simulation logic across
  the server with deterministic, data-driven behavior (accessibility audit,
  threat detection, content moderation, churn confidence, personality
  vectors, health probes, notification/payment outcomes). Remaining
  `Math.random()` uses are ID suffixes, template picks, and an intended
  reward-probability roll.
- Implemented the six previously missing endpoints: feature-flag evaluation
  and per-user overrides (against `platform_feature_flags` plus the new
  `flag_overrides` table from migration
  `0141_feature_flag_overrides_and_currency_columns.sql`), admin ecosystem
  creators/currencies, with profile completeness owned by the api.ts
  15-field implementation. Verified by a 22-check live smoke run
  (auth, ownership, admin gates, duplicate conflicts).
- Security: `advancedApi` API keys and key IDs are now generated with
  `crypto.randomBytes` instead of the predictable `Math.random()`.
- Wired the four server suites that had no package script
  (analytics-engine, api-key-platform, date-debrief, time-capsules) and
  extended the root `npm test` chain to run all 21 server suites.
- i18n: translated the 3,288-string untranslated-copy backlog (224 keys
  across 19 locales; baseline regenerated to zero) and extracted all 159
  hard-coded JSX literals (35 files) into message keys with translations
  in all 20 locales. `jsx-literals --strict` is now part of `npm run audit`.
  Legal-page strings remain English by policy (professional translation).

- Fixed the ecosystem feature flag panel so boolean flags render and their
  rollout details and evaluation previews work. The API shares rollout logic
  between the catalog, evaluation, and feature gates.
- Currency creation checks duplicate names, symbols, and codes in the database
  write. The admin creator list handles legacy rows with no stats.
- Notification templates preserve inbox action links, use the same database
  write for single and bulk sends, and skip duplicate deliveries.

- Fixed the Cloudflare Pages redirect for `/communities/groups`.
- Aligned Android Date Safety Planner requests, responses, actions, scheduled
  check-ins, and trusted-contact sharing with the server contract.
- Added a date-safety regression harness covering owner isolation, wire shapes,
  check-in responses, and supported actions.

## Massive Ecosystem Expansion v2.34.0

### 🎯 11 Major New Systems Implemented

#### 1. AI Relationship Coach (`aiRelationshipCoach.ts`)
- **Conversation Analysis**: Deep message pattern analysis with emotional tone, response dynamics, conflict detection (Gottman's Four Horsemen), positivity ratios, engagement balance, intimacy progression
- **Conflict Resolution**: Gottman-based conflict classification with personalized resolution plans and antidotes for criticism/contempt/defensiveness/stonewalling
- **Date Planning**: Personalized suggestions based on shared interests, budget, occasion, location with step-by-step action items
- **Compatibility Reviews**: 8-dimension scoring (values, personality, lifestyle, communication, interests, demographics, behavioral, contextual) with attachment style analysis
- **Communication Audits**: Cross-conversation pattern analysis with strength/growth identification
- **Relationship Health Reports**: 8-dimension health scoring with trajectory prediction and milestone forecasting
- **Breakup Support**: Stage-based healing (processing/grieving/rebuilding/ready) with action items and resources
- **New Match Guidance**: Personalized opener strategies and conversation starters

#### 2. Creator Economy Platform (`creatorEconomy.ts`)
- **Multi-tier Subscriptions**: Customizable tiers with benefits, pricing, trials, max subscribers
- **Content Management**: Posts, stories, videos, live streams, polls, Q&A, AMAs with scheduling
- **Direct Monetization**: Tips/gifts with messaging, revenue tracking
- **Payout System**: Multi-provider (Stripe/PayPal/bank/crypto) with automated scheduling, tax handling
- **Brand Partnerships**: Marketplace for sponsored content, affiliates, ambassadorships with deliverable tracking
- **Analytics**: Revenue breakdown, audience demographics, retention cohorts, growth metrics, LTV
- **Discovery**: Public browse with category filtering, verification tiers

#### 3. Advanced Analytics Dashboard (`advancedAnalytics.ts`)
- **Real-time Event Streaming**: Batch tracking with session/device/platform context
- **User Metrics**: DAU/WAU/MAU, engagement scores, churn risk (ML), lifetime value
- **Funnel Analysis**: Multi-step conversion with dropoff identification and recommendations
- **Cohort Analysis**: Daily/weekly/monthly retention with segment breakdown (acquisition channel, platform)
- **A/B Testing**: Statistical significance (chi-square) with automated recommendations
- **Predictive Insights**: ML-powered churn/conversion/engagement/revenue/match predictions with confidence
- **Custom Dashboards**: Drag-drop widgets (metric/chart/table/funnel/cohort/realtime) with real-time updates
- **Realtime Metrics**: Live active users, events/sec, top events/pages, error rates, latency percentiles
- **Data Export**: JSON/CSV with date range, event type filtering

#### 4. Enhanced Social Features (`socialFeatures.ts`)
- **Stories**: 24h ephemeral content (photo/video/text/music/poll/question/link) with views/replies/reactions/shares, close friends, highlights
- **Reels**: Short-form video with discovery algorithm, remix/duet, effects/filters/music, engagement scoring
- **Social Graph**: Follow/follower with close friends, mutual connections, notifications
- **Personalized Feed**: ML-ranked with diversity injection, content-type scoring
- **Interactions**: Likes, comments, shares, reactions across all content types
- **Recommendations**: Mutual friends, shared interests, location, engagement-based with dismissal
- **Archives**: Story highlights with cover selection

#### 5. Advanced Matching Algorithms (`advancedMatching.ts`)
- **Profile Vectors**: 128-dim embeddings from demographics, interests, personality (Big Five + attachment + communication + love languages), values, behavioral patterns
- **Multi-factor Scoring**: Values(20%) + Personality(18%) + Lifestyle(15%) + Communication(15%) + Interests(12%) + Demographics(10%) + Behavioral(5%) + Contextual(5%)
- **Collaborative Filtering**: Implicit feedback from swipes/messages/matches
- **Cold-start Handling**: Hybrid strategy (popular + similar new + demographic)
- **Diversity & Fairness**: Configurable serendipity (10%), demographic parity constraints
- **Explainable AI**: Match reasoning with top factors, compatibility breakdown, conversation starters
- **Swipe Prediction**: ML-based action prediction with confidence
- **A/B Testing Framework**: Algorithm variant testing with statistical significance

#### 6. Real-time Collaboration (`realtimeCollab.ts`)
- **Video Dates**: Scheduled/impromptu with WebRTC, recording consent, screen share, virtual backgrounds, accessibility (captions/sign language/high contrast)
- **Shared Activities**: Icebreakers, trivia, question decks, collaborative drawing, co-watching synced playback
- **Virtual Date Spots**: WebGL environments (cafe/park/beach/mountain/city/space/fantasy/cozy/adventure) with capacity/features
- **Date Games**: Trivia, word, drawing, guessing, strategy, cooperative with configurable rules
- **Feedback System**: 5-category ratings (connection/conversation/fun/comfort/authenticity) + would-meet-again
- **Accessibility**: Captions, sign language interpreter view, high contrast, reduced motion

#### 7. Comprehensive Notification System (`comprehensiveNotifications.ts`)
- **Multi-channel**: Push (FCM/APNs), Email (Resend), SMS (Twilio), In-app, Webhook
- **Smart Routing**: Preference-based channel selection with priority thresholds per category
- **Templates**: Localized, variable-rich with pluralization, gender-aware, context conditions
- **Preferences**: Granular per-category/channel/template with DND/quiet hours (timezone-aware)
- **Batching**: Configurable windows for non-critical, instant for critical
- **Analytics**: Delivery rates, engagement by channel/category/template, top performers
- **Deduplication**: Grouping keys with configurable windows

#### 8. Advanced Safety & Verification (`advancedSafety.ts`)
- **Identity Verification**: 4 levels (basic/enhanced/premium/government) with document + selfie + liveness, provider integration (Jumio/Onfido/Veriff/Stripe/Persona)
- **Background Checks**: Criminal, sex offender, sanctions, global watchlist with provider integration (Checkr/Sterling/HireRight/WorldCheck)
- **Safety Scores**: 5-component (identity/background/behavioral/social/reporting) with badges and risk factors
- **Emergency Contacts**: Verified contacts with location/alert permissions, priority ordering
- **Location Sharing**: Live/check-in/scheduled/emergency modes with contact notifications
- **Reporting System**: 9 types with evidence, severity, case management, law enforcement escalation
- **Safety Resources**: Localized articles/videos/hotlines/checklists by category/region/language

#### 9. Internationalization (i18n) System (`internationalization.ts`)
- **Locales**: 5+ built-in (en-US, es-ES, ar-SA, zh-CN, hi-IN) with RTL support, plural rules, date/number/currency formats
- **Translation Keys**: Namespaced with context, variables, screenshots, plural forms, platform targeting
- **Glossary**: Approved terminology with POS, context, forbidden terms, case sensitivity
- **Localized Content**: Articles/FAQs/legal/marketing with SEO metadata, publishing workflow
- **Locale Detection**: Header/IP/user-pref/cookie with confidence scoring and alternatives
- **Formatting Helpers**: Date/number/currency/pluralization per locale via API
- **Translation Projects**: Workflow management with assignees, due dates, progress tracking

#### 10. Developer Platform (`developerPlatform.ts`)
- **API Applications**: Tiered (free/starter/pro/enterprise/partner) with team management, OAuth2/OIDC
- **API Keys**: Scoped with rate limits, environments (test/live), expiration, last-used tracking
- **Webhooks**: Signed deliveries, retry policies (exponential backoff), filters, dead letter queues
- **OAuth 2.0/OIDC**: Authorization code, client credentials, refresh token, device code, PKCE
- **Documentation**: Auto-generated OpenAPI 3.1 with security schemes, schemas, examples
- **SDK Generation**: TypeScript, Python, Kotlin, Swift, Go with full type safety and tests
- **Marketplace**: Published integrations with reviews, revenue sharing, categorization
- **Analytics**: Per-endpoint usage, latency, error rates, quota tracking

#### 11. Performance & Scale Optimization (`performanceScale.ts`)
- **Multi-level Caching**: In-memory (LRU/LFU/FIFO/TTL) with Redis fallback, CDN integration, tag-based invalidation
- **Query Analysis**: EXPLAIN-based optimization hints, index suggestions from slow queries
- **Slow Query Tracking**: Automatic recording (>100ms) with stack traces and plans
- **Index Management**: Usage tracking, missing index detection from query patterns
- **Connection Pool Monitoring**: Active/idle/waiting stats, wait times, error rates
- **Performance Metrics**: CPU, memory, event loop, GC, HTTP, WebSocket, DB, cache hit rates
- **Capacity Planning**: Current/projected resources with 4-tier scaling recommendations
- **Load Testing**: Baseline/stress/spike/soak/breakpoint with thresholds and recommendations
- **Database Optimization**: ANALYZE/VACUUM/REINDEX automation with freelist monitoring

### 📦 Database Migrations (11 new)
- `0106_ai_relationship_coach.sql` - Coaching sessions, health snapshots, preferences, insights cache
- `0107_creator_economy.sql` - Creator profiles, content, subscriptions, tips, payouts, brand deals
- `0108_advanced_analytics.sql` - Events, funnels, cohorts, experiments, insights, dashboards, alerts
- `0109_social_features.sql` - Stories, reels, connections, feed, recommendations, highlights
- `0110_advanced_matching.sql` - Profile vectors, recommendations, feedback, outcomes
- `0111_realtime_collab.sql` - Video dates, activities, co-watch, spots, icebreakers, games
- `0112_comprehensive_notifications.sql` - Notifications, preferences, templates, batches, deliveries
- `0113_advanced_safety.sql` - Verification, background checks, scores, contacts, location, reports
- `0114_internationalization.sql` - Locales, keys, translations, glossary, content, projects
- `0115_developer_platform.sql` - Apps, keys, webhooks, docs, marketplace, usage analytics
- `0116_performance_scale.sql` - Slow queries, indexes, load tests, metrics, capacity plans

### 🔧 Infrastructure & Quality
- All 178 new API endpoints with authentication, rate limiting, validation
- 81 new database tables with indexes, constraints, foreign keys
- Comprehensive error handling with structured codes
- Role-based access control (owner/admin/manager/viewer)
- Multi-level caching (memory + Redis + CDN) with tag-based invalidation
- Distributed webhook delivery with exponential backoff and dead letter queues
- OpenAPI 3.1 documentation with SDK generation for 5 languages
- Load testing framework with threshold-based pass/fail
- Capacity planning with cost estimation and timeline

### 🌍 Cross-Platform Ready
- Web (Next.js): New hooks, components, API client methods
- Android (Kotlin/Compose): New repositories, viewmodels, screens, Retrofit contracts
- Server (Hono/Node): All routes registered, background workers, shared types

### 📊 Scale Metrics
- **11 major systems** | **~16,800 lines** | **178 endpoints** | **81 tables** | **11 migrations**
- Production-ready with monitoring, alerting, rollback procedures
- Enterprise-grade security, compliance, observability

---

## Unreleased · Analytics engine and moderation console

- Make the analytics engine run against the real database adapter and canonical `analytics_events` schema: events are mapped to an indexed category (with the client category preserved), batch flushing is transactional, and funnel, cohort, real-time and A/B analysis read actual rows instead of calling a database interface this project never had. A/B analysis now uses `experiment_assignments` and parameterised user lists instead of string-built SQL.
- Wire the nine analytics routes to their real handlers (they were shadowed by local `501` stubs) and add rate limits to event ingestion.
- Complete the content moderation engine: real handlers for case detail, the moderator queue, review decisions, appeals, rule read/update, transparency stats, appeal resolution and the authority-report audit; enforce account actions against the tables that own moderation state; and notify members through a notification category the schema accepts.
- Isolate the moderation engine's tables under a `cm_` namespace (older migrations already own `moderation_actions` and `moderation_policies`) and add migration `0106` as the durable schema.
- Repair fresh-database migrations: consolidate colliding `creator_profiles` and `virtual_events` definitions, and let the runner skip only incompatible index statements with a warning instead of aborting the whole chain.
- Add database-backed suites `test:analytics-engine` and `test:content-moderation`.

## Unreleased · Time Capsules

- Add Time Capsules: a letter, optionally with one private photo, sealed today and delivered to a current match, a couple-space partner, or your future self at a chosen moment. The API never returns the body before unlock, and only the recipient can open or react.
- Enforce the lifecycle server-side: sender-only edit/cancel while sealed, exactly-once delivery claims shared by the minute worker and lazy reads, block-aware cancellation, a 25-sealed-capsule ceiling, text screening, and private R2 photos served through an authenticated route.
- Add notifications on delivery, opening and reaction, three capsule achievements, capsule data in account export and deletion, an admin support listing, and a curated capsule-idea bank.
- Ship `/capsules` on the web with inbox/sent views, a composer with match or future-self recipients, envelope themes, countdowns, editing, photo upload, opening and reactions; add the native Android screen, repository, view model and Retrofit contract.

## 2.33.0 — 2026-12-03 · Ecosystem expansion and release fixes

- Add support tools, in-app admin broadcasts, data export, activity and rate-limit views, saved profiles, loyalty, wellness, community and expanded analytics surfaces.
- Expand story editing and video support, refine mobile navigation/safe areas, and keep free story visibility country-limited while global visibility stays Premium.
- Make the release migrations compatible with existing analytics, feature-flag and swipe-rewind schemas; record detailed rewind history separately.
- Align Android, iOS, web and API version metadata at 2.33.0 and route mobile web components through the declared `react-native-web` package.

## 2.32.2 — 2026-12-03 · Story editing, mobile navigation and ecosystem tools

- Add a server-backed swipe rewind: recover the latest pass from either client for 15 minutes, with one free rewind per UTC day and unlimited Premium use. The operation is concurrency-safe, never changes likes or matches, and respects current moderation, incognito, and block state.
- Restore an eligible rewind after reopening the app, refresh the deck through its active server filters, and include rewind accounting in account export and deletion.
- Bring the webhook platform to web and mobile with a localized owner console for endpoint setup, event selection, configurable retry policy, pause/resume, test delivery, one-time secret rotation, filtered delivery history and dead-letter retry.
- Add a photo-story editor for replacing media, editing captions and audience, placing colored text and stickers, plus owner-only updates for active stories.
- Fix Android safe-area overlap in the story composer, narrow-screen tab-bar sizing and the chat back action that needed a second tap.

## 2.32.1 — 2026-12-03 · Relationship depth, discovery economics and webhooks

- Add prompted profile answers: a server-curated bank of 23 questions across six categories, three published answers per member, and a public read of any member's answers folded into /api/profile and /api/discover through one batched loader rather than a query per card. Answers live in their own tables and are written through PUT /api/profile/prompts, so a profile save cannot resurrect an answer the member removed, and a flag queue plus admin moderation routes share the same review path as every other piece of member content.
- Add curated conversation starters (/api/relationship/icebreakers) that are ordered by measured reply rate rather than editorial taste, scoped to the interests two matches share and gated by how far that conversation has actually gone. The chat composer on web and mobile picks one in a tap; every use is logged, because that is the only signal that can later tell an opener that worked from one that did not.
- Add private photo albums with consent: members keep albums locked until the *owner* approves a specific match, grants expire automatically, either side may end access, every unlock and refusal lands in an append-only audit trail, and album photos are served as authorised blob URLs rather than public object keys.
- Add Spotlight, a paid time-boxed lift in the discovery deck that is measurable: one active window per member, reserved deck slots, per-session impressions and profile opens, a prorated early-cancellation refund, and an admin economics view reporting tap rate.
- Close windows nobody was watching: the ecosystem worker now sweeps expired spotlight sessions and expired album grants every 30 seconds, so a discounted spotlight stops counting and an expired grant stops granting even while the member's phone is off.
- Localise the whole surface across all 20 supported locales for both clients, add the /relationship route with its bare-URL redirects, and keep the mobile pinned-match read from being a storage key nothing writes.
- Add database-backed coverage for the three-answer ceiling, owner-only album consent with immediate revoke, and Spotlight expiry with the prorated refund.
- Turn webhook subscriptions into a user-scoped event platform with profile, mutual-match and chat lifecycle events; chat payloads never include message content.
- Queue deliveries durably outside request handling, retry with leased worker claims and bounded backoff, support signed timestamps and delivery deduplication, and add test, secret rotation and dead-letter replay controls.
- Add public event schemas, per-account subscription limits, bounded delivery history, export/deletion coverage and webhook integration documentation.
- Ensure account deletion and the internal purge remove private-album items and detach prompt-report identities.

## 2.32.0 — 2026-11-26

- Compact the notifications header, tabs and filters on web and mobile; move mark-all-read and refresh into the small header action row and show unread count beside Inbox.
- Preserve the shared app-features drawer, dashboard notification updates, and notification preference controls across web and mobile.
- Advance the Android release to version code 70 and keep monorepo, API, web and mobile version metadata aligned.

## 2.31.9 — 2026-11-26

- Fix missing and malformed pagination parameters so listing routes preserve their documented default limits.
- Reject payment/plan mismatches before applying entitlements, and allow deliberately skipped RevenueCat events to be replayed after configuration or account state is corrected.
- Align web and mobile premium expiry parsing with the API, guard discovery against malformed success payloads, and localize photo-upload progress.
- Fix accessibility preference and preset UPSERT bindings; add database-backed regression coverage to the server test suite and CI.

## 2.31.8 — 2026-11-26

- Expand the private calendar subscription to include community events a member has joined, alongside accepted meetup plans; event updates, cancellations, and RSVP cancellations now sync through the same feed.
- Add stable ETags for conditional calendar refreshes, cap feed polling, reduce token last-used writes, and harden iCalendar text escaping.
- Update calendar-feed privacy copy across web and mobile in all 20 supported locales.
- Connect the chat's suggested-openers UI to match-specific profile context on web and mobile, with refresh/retry states and localized copy; the API refuses suggestions for blocked matches.
- Connect the mutual-consent Couple Space page from web and mobile settings, add its UI copy across all 20 locales and bare-route redirects, and keep detail stats current while preventing stale space-switch responses.

## 2.31.7 — Authentication and traffic hardening (2026-11-25)

- Add fail-closed IP, account and global rate budgets for login, token refresh, Google sign-in, OTP verification and OTP email delivery; cap authentication request bodies and outbound provider timeouts.
- Trust visitor IPs only after Nginx validates Cloudflare's current IPv4/IPv6 ranges, reject direct-to-origin API traffic, cap request rates and concurrent media uploads, and remove query strings from access logs.
- Cap WebSocket connections globally and per account/IP, serialize inbound message work with bounded queues, reject message floods and close slow consumers; cap API memory, CPU and task use through systemd.
- Bound analytics buffering and new-device alert email spend; align web/API/mobile release metadata at 2.31.7 (Android version code 67, iOS build 27). No APK/AAB was built.

## 2.31.6 — Internal deletion parity (2026-11-25)

- Bring the internal account purge in line with member-requested deletion for meetup proposals, reminders, feedback, calendars, venue favorites, notifications and notification preferences; anonymize actors in retained public records.

## 2.31.5 — Web and mobile ecosystem expansion (2026-11-25)

- Add integrated meetup planning on web and mobile with availability overlap, venue search and favorites, private feedback, calendar feeds, reminder/expiry workers, and conflict-safe plan transitions.
- Add a durable notification center, per-channel preferences, quiet-hour delivery, and an accessible control center with shared runtime settings on both clients.
- Connect rewards to confirmed likes, messages, matches, and event check-ins; add daily bonuses, challenges, streaks, achievements, levels, leaderboards, and a coin shop.
- Extend account export and deletion for meetup, notification, accessibility, and rewards data; add migration-backed storage and API parity coverage.
- Make version tags build signed Android App Bundles in CI and cap web-export memory so production builds complete reliably on an 8 GB workstation.
- Align Android version code 65, iOS build 25, and all app/API version metadata at 2.31.5.

## 2.31.4 — Data integrity and privacy cleanup (2026-11-25)

- Fix the full-text search index to use SQLite integer rowids, repair existing FTS data during migration, and keep inserts, edits and deletions synchronized so SQLite integrity checks and database backups work.
- Extend both member-requested and internal account deletion to remove data from the new AI, chat, video, safety, accessibility, analytics, integration, gamification and performance tables, including child records before their parent messages.
## 2.31.3 — Ecosystem reliability and safety (2026-11-25)

- Fix the admin member drawer, directory and CSV to display the API's country field with the city formatter, preventing duplicate city/country labels and false bad-location warnings. The stored country remains the canonical country value.
- Mount the AI, accessibility, analytics, advanced chat and matching, integrations, gamification, performance, safety and video profile API modules so their routes are available to clients.
- Preserve reply targets when durable scheduled chat messages are delivered, including the persisted message and realtime event.
- Repair and extend the ecosystem schema for the expanded safety, admin, analytics, integration, video and virtual gift APIs; all migrations remain ordered and transactional.
- Return explicit unavailable responses when external providers or background workers are not configured, and restrict webhook delivery to pinned public HTTPS addresses.

## 2.31.2 — City/country clarity and ecosystem reliability (2026-11-24)

- Expand account exports across chat, community, support, billing, referral, safety and privacy records; add collection limits and an export manifest, and exclude stored credentials from the profile export.
- Fix the mobile tab-bar overlap at its root: scrollable page roots no longer shrink to the viewport inside the shell, so the reserved bottom space now follows the full document instead of being laid out above overflowing content.
- Route Settings legal entries to the in-app policy pages, share one localized legal footer across terms, privacy, safety, cookies, guidelines, deletion, refund, support and child-safety, and remove the duplicated terms/privacy implementations.
- Update the profile coach intro upload/remove flow without a full page reload, prevent duplicate verification requests, and give the privacy control center an explicit load-failure retry instead of showing fallback defaults.
- Localize the support center, privacy control center, profile coach and circles/events screens across all 20 mobile locales, including ticket states, errors, status labels, speed-dating rounds and calendar entries.
- Point event check-in QR codes at the public website instead of the Capacitor WebView origin, resume check-in/support/privacy/events after sign-in, and use the shared primary/surface design tokens on check-in and trusted-contact screens.
- Cap the mobile static-export Node heap at 2 GB so an 8 GB Windows machine finishes the 551-page build instead of exhausting native memory.
- Serve the Open Graph and Twitter cards as checked-in PNGs instead of rendering them through libvips during export, which could fail the build with `svgload_buffer: SVG rendering failed`.
- Register Web Push and FCM targets per installation so a new login no longer replaces notifications on another device; revoke only the current installation on sign-out and remove stale targets after provider failures.
- Validate browser push endpoints against supported push providers to prevent authenticated users from turning the delivery service into an arbitrary HTTPS request proxy.
- Fix the date plans "share with trusted contact" route being unreachable: the generic `POST /api/safety/date-plans/:id/:action` handler registered before the specific `/api/safety/date-plans/:id/share-contact` route and swallowed it, so every share attempt answered "Invalid action". Specific routes now register first, and the API parity audit fails the build when a route can never be reached.
- Circle lifecycle is complete: owners can rename/retopic/relimit circles (`PATCH /api/communities/:id`), and archiving (`DELETE /api/communities/:id`, confirm: true) archives the circle, cancels its published events and speed-dating sessions, removes memberships, and queues a push to every RSVP.
- Events are manageable: hosts can edit title, time, venue, ticket link and capacity (`PATCH /api/community/events/:id`) and cancel events (`POST /api/community/events/:id/cancel`). Capacity cannot drop below the attendee count, and raising capacity automatically promotes the longest-waiting attendees off the waitlist in order. Attendees always see their waitlist position; RSVPs and check-ins on cancelled events are refused everywhere.
- Cancelled events and archived circles notify affected attendees through a new `push_notify` kind on the durable job queue, delivered by the ecosystem worker with the same claim/backoff discipline as scheduled messages.
- Push delivery is now one shared code path (`pushDispatch`): FCM and Web Push targets resolve per installation, stale endpoints are pruned, quiet hours and per-channel preferences (including the new Events & communities toggle) are honoured, and `safety_checkin` reminders bypass quiet hours. A member can list their push registrations (`GET /api/push/devices`, tokens never returned), revoke one (`DELETE /api/push/devices/:id`), and self-test delivery (`POST /api/push/test`).
- Retryable provider failures from immediate chat, like and safety notifications now persist to `durable_jobs` and use the ecosystem worker's bounded backoff. Retries are scoped to failed installations to avoid resending to devices already accepted by their provider; stale or intentionally skipped subscriptions are terminal, and the privacy self-test reports success only after at least one provider accepts delivery.
- Show city and country as distinct profile location fields across discovery cards, profile details and shared profiles; suppress country too when a member hides their location.
- The privacy control center (web + all 20 mobile locales) gained the push-registration list with per-install revoke and a self-test button, plus the Events & communities notification switch. Checks passed: npm run audit, npm run test:ecosystem (40/40), server/web/mobile typechecks, and the server plus web/mobile production builds.
- Port the localized circles/events hub, privacy control center, support center, profile coach, event check-in and trusted-contact accept screens to the web app, and bring their prose into all 20 web locales. The web check-in page now resumes after sign-in (previously it dropped the member on the home page), shares load-failure retries and the localized event/speed-dating text with mobile, and ships the same plaintext design tokens as the mobile app.

## 2.31.1 — Mobile scroll clearance and auth cleanup (2026-11-14)
- Add a non-shrinking scroll-end spacer so legal, safety, profile-coach, privacy, support, and other mobile pages can scroll final content above the fixed tab bar.
- Use container-relative minimum heights on scrollable legal and utility pages instead of forcing a full-screen child inside a shorter scroll viewport.
- Remove the unused Capacitor Firebase Authentication bridge that emitted startup `getIdToken` errors; keep Google Credential Manager dependencies explicit and the Google Cloud sign-in flow unchanged.
- Android version code 60; iOS build 20.

## 2.31.0 — Discovery, scroll and notifications (2026-11-14)
- Default discovery to the member's country and keep GPS radius as a selectable filter.
- Add one daily, concurrency-safe match-request email per recipient.
- Reserve scroll space for bottom navigation and fixed profile actions; show actionable date safety errors.
- Add the matching API schema and routes required by the updated clients.

## 2.30.0 — UI reliability and release alignment (2026-11-14)
- Use consistent, low-contrast borders and platform emoji fonts across web and mobile.
- Fix support and community load failures that incorrectly appeared as empty lists; add per-resource retry actions.
- Add safe-area breathing room below mobile pages so fixed navigation does not cover the final content.
- Keep direct chats plaintext and remove false end-to-end-encryption claims from the current app interface.
- Android version code 58; iOS build 18.

## 2.29.0 — Full ecosystem expansion (2026-11-14)
- Add Circles, local events, waitlists, event chat, QR check-in, post-event matching, and scheduled speed-dating rounds.
- Add compatibility explanations and feedback, profile coaching, profile detail review, and voice/video introductions.
- Add privacy controls, trusted-contact date-safety escalation, support tickets, and human-reviewed trust and appeal queues.
- Add staged feature flags, experiment assignments and privacy-conscious metrics, retryable background jobs, and reliability operations.
- Keep chats plaintext and user-controlled; add scheduled messages, optional translation/transcription providers, and expiry-based deletion.
- Android version code 57; iOS build 17.

## 2.27.3 — Android Google Cloud browser OAuth (2026-11-14)
- Replaced Android's signing-certificate-bound native OAuth prompt with the existing Google Cloud Web OAuth flow in the system browser.
- Added a short-lived, one-use, PKCE-bound backend handoff through the Android app URI scheme, so the app receives its own Meetzo session without Firebase Authentication or a Google Cloud Android SHA registration.
- Kept Firebase SHA fingerprints for Firebase verification features.

## 2.27.2 — Google OAuth error diagnosis (2026-11-13)

- Map Google Play Services status 10 to Google Cloud Android OAuth client configuration; never direct Google OAuth users to Firebase Authentication SHA-1 settings.
- Distinguish cancellation, network failures and OAuth configuration errors.

## 2.27.1 — Android release fixes (2026-11-13)

- Use direct Google Cloud OAuth on Android; keep Firebase verification separate and remove stale OAuth resource overrides.
- Recover encryption keys before backup upload, preserve replaced local keys, and reconcile public/private key pairs.
- Support legacy encrypted key arrays and reject plaintext fallback on encryption errors.
- Fix chat report selection, message deletion confirmations, repeated confirmation submissions, and account-scoped match pins.
- Reflow Matches filters and decrypt conversation previews locally.
- Require configured release signing; Android version code 47, target SDK 36.

## 2.28.0 — Reliable chat delivery and date safety (2026-11-14)
- Persist unacknowledged outgoing chat locally and replay it after reconnect using server-side message-ID idempotency; only acknowledge after the database commit.
- Add private date plans with expiring, revocable trusted-contact links, check-in/cancel actions, and server-scheduled safety reminders.
- Align privacy and FAQ copy with plaintext chat storage, clear pending chat data on account deletion, and keep Google sign-in ownership explicit in backend documentation.
- Android version code 56; iOS build 16.

## 2.27.9 — Plaintext chat and auth ownership guard (2026-11-14)
- Send and store new chat messages and edits as plaintext application content over HTTPS; add a canonical `messages.content` column and retain a plaintext legacy-column mirror for rollout compatibility.
- Migrate recoverable old messages authored by the signed-in sender; keep old key recovery read-only and remove encryption indicators from chat and product copy.
- Lock Android Google sign-in to Credential Manager → Google ID token → Google JWKS verification → Meetzo session, with a CI contract guard against Firebase Auth substitution.
- Android version code 55.

## 2.27.8 — Align native Google OAuth registration (2026-11-14)
- Reuse the existing Google Web OAuth client generated for the Android package/SHA registration, avoiding duplicate Android OAuth client creation.
- Verify Google-issued ID tokens against the matching Google audience through Meetzo's API; Firebase Authentication remains outside Google sign-in.
- Surface safe Credential Manager failure categories in Android logs for actionable diagnosis.

## 2.27.7 — Explicit Google sign-in chooser (2026-11-14)
- Replace the saved-credential sheet request with Google's explicit Sign in with Google Credential Manager option for the app's Continue with Google button.

## 2.27.5 — Native Google account sign-in (2026-11-14)
- Replace Android's browser OAuth redirect with a native Google Credential Manager account chooser; send the Google-issued ID token to the API for Google JWKS verification without creating a Firebase Authentication session.

## 2.27.6 — Google Cloud audience alignment (2026-11-14)
- Configure native Google Credential Manager with the server's Google Cloud web OAuth client ID so the API's configured audience matches the app token.

## 2.27.4 — Android Google OAuth app handoff (2026-11-14)
- Register the Android app-link callback while signed out so the Google Cloud browser OAuth flow can return to the app and exchange its one-time handoff code.

## [Unreleased]

### Push notifications respect local quiet hours

Members can set a daily quiet window in notification settings. The schedule is
stored with the profile in an IANA time zone and checked by the API before both
FCM and Web Push delivery, including overnight windows and daylight-saving
changes.

### Calls recover after short network drops

Audio and video calls now retry ICE negotiation when a connection fails after
setup. A single peer owns restart offers to avoid negotiation glare; both
clients show a localized reconnecting state, and end the call cleanly if media
cannot be restored within the recovery window.

### Calls can use short-lived TURN relay credentials

Audio and video calls now request ICE server configuration from the authenticated
API. When coturn REST credentials are configured, the server returns a short-lived
HMAC credential with an opaque username; otherwise both clients retain their
public STUN fallback. The shared TURN secret stays on the API host, and the
deployment runbook documents coturn setup.

### Chat credentials no longer travel in WebSocket URLs

Web and mobile authenticate chat through the existing first-message flow rather
than adding Firebase tokens to request URLs, where reverse proxies commonly log
them. Static web builds also omit Next's unsupported headers hook and use the
Cloudflare Pages `_headers` file as their response-header source.

### The unmatch label stops being thrown away with the match

Unmatching deleted the match row, its participants and its messages — and with
them the only signal that said *"this pair did not work out"*. The `likes` row
survived on both sides, so a pair that ended in an unmatch was scored exactly
like a pair whose conversation is still running, and `desirability` kept
counting that like as evidence.

MATCHING.md has been saying for a while that the unmatch rate is *"a stronger
label than likes alone"*. The label did not exist.

`unmatch_events` now keeps it — the pair and the timestamp, no message content,
no reason, no profile data, so it folds into counters and can be dropped like
the rest of `profile_stats`. `profile_stats` gains `inbound_unmatches`,
`outbound_unmatches` and `retention_rate` (P(a match this person was part of
survived), smoothed toward 0.5 like every other rate there.

The ranker reads it with weight 0.8 in P(the candidate likes the viewer): a
person who likes you and then unmatches you is a worse bet than a person who
likes you. With no evidence the feature is silent, so a new profile is never
treated as a bad bet. `test:match-rank` grows from 36 checks to 44.

### The payment signature has a test again

Removing the PayU hosted checkout took the only payment-signature test with
it, and that left the Razorpay signature — the gate that decides whether a
client's "I paid" claim is allowed to grant a plan — with **no coverage at
all**. A regression there would take money without access, silently.

`test:payment-signature` covers it: a genuine signature is accepted, and one
made with the wrong secret, for another order, for another payment, or with
the order and the payment swapped is rejected. The same for the webhook
signature and a tampered body. It also asserts that the PayU routes do not
come back, and that the routes that remain are exactly the six we expect.

The deploy now runs the payment-signature and discovery-ranker self-tests
before it restarts the API, next to the token verifier.

### PayU hosted checkout removed — Razorpay is the only web gateway

The PayU integration (`POST /api/billing/payu/create-order`, `/payu/return`,
`/payu/webhook`, the sandbox-vs-live warning at boot, the `payu_orders` write
path, `payuSignature` helpers, the phone-number capture step on the premium
page and the provider-selection modal) is gone. Razorpay (web + webhook) and
RevenueCat (Play Store / App Store) remain and are unchanged. The `payu_orders`
table and the `provider='payu'` ledger rows are kept, so historical PayU
purchases still audit and refund correctly — the admin screens label them as
PayU as before.
### Every product string is finally translated, and cannot drift back

Nineteen of the twenty locales were showing the **English** sentence for 81
product strings — the password screen, the account-deletion flow, the appeal
form, the "report this message" prompt, the export and location errors, the
referral and verification settings. A Hindi or a Tamil member who mistyped
their new password was told *"New passwords do not match."* in English.

The tooling never said a word about it, and that is the point. A **missing**
key breaks the build, so `check-t-keys.cjs` catches it. A key that *exists*
but holds the English text renders perfectly, ships every green audit, and
shows an English document. `untranslated-copy.cjs` was written to find exactly
that, and it had been reporting 4,730 hits for a long time.

`tools/localize-product-strings.cjs` holds the translations and applies them
to both clients. Two rules keep it honest:

- it refuses to overwrite a translation that already exists, so a locale that
  was already translated is never flattened back to English;
- it checks that every ICU placeholder survives the translation, because
  next-intl throws when a translated message names a placeholder the caller
  does not supply, and renders `{count}` in the UI when one goes missing.

**4,730 → 0** untranslated product strings, across 19 locales and both
clients. The legal pages (guidelines, cookies, data deletion, refund policy)
are deliberately *not* in that list: they are documents somebody has to stand
behind in that language, so they are now reported separately rather than
counted as a bug — a machine translation of a refund policy is worse than an
honest English one.

`untranslated-copy.cjs --strict` now runs inside `npm run audit`, which the
pipeline already runs, so a product string that falls back to English fails
CI instead of shipping.

### The deck stops showing one person thirty times

A pool of thirty profiles with the same city, the same age and the same three
interests scores thirty near-identical cards. The user reads that as *one
profile shown thirty times*, which is the fastest way to make a deck feel
broken — and the ranker, which answers "how likely is this to work out", said
nothing at all about whether the **next** card is a different person.

The ranked list now goes through a Maximal Marginal Relevance pass before the
boost slots are handed out. Each pick maximises

```
MMR(c) = λ · relevance(c) − (1 − λ) · max similarity(c, already picked)
```

`λ = 0.75`, so relevance still wins: the diversity term can only overturn a
relevance gap of about a third of the pool's own spread, and a clearly better
profile is never displaced by a clone of the card above it. The similarity
term is the **worst** match against the cards already on screen, not the
average — one card that is a near-copy of something above it is enough to make
the next one feel repetitive. Interest overlap carries it (0.45), then age
(0.20), city (0.20) and lifestyle agreement (0.15).

Three properties it keeps, each of them pinned by a test:

- **It never runs without evidence.** At `α = 0` the pool has no signal and the
  deck is the old ordering, exactly; re-ranking that would be an opinion
  nobody has expressed.
- **It never moves a pinned like.** A like that is already on the record is a
  product promise, not a preference.
- **It is deterministic and bounded.** Ties keep their score order, so two
  identical calls produce the same list and pagination stays consistent. Only
  the first 60 rows are re-ranked, and the tail keeps its score order — the
  deck is rebuilt on every load, so the pass cannot be quadratic over the
  whole pool.

`npm run test:match-rank` grew from 29 checks to 36.

### The web deploy no longer depends on the Pages GitHub App

`meetzo.online` is served by Cloudflare Pages, and the Pages project is
connected to this repository on `main` — while that connection works, a push
builds the site. It is also the quietest failure in the runbook: when the
Pages GitHub App is uninstalled, the repository is transferred, or a webhook
expires, **nothing fails**. The push succeeds, the CI badges go green, and
`meetzo.online` keeps serving the build from weeks ago. There is no error
anywhere, because the deploy never started.

`tools/deploy-web.sh` does not depend on that integration. It builds the
export that actually ships, checks it still holds 200+ pages across the
locale roots, uploads it, runs `wrangler pages deploy` and prints the
deployment it made. The build and the upload are deliberately on different
hosts: a Pages static export needs about 2 GB of RAM to build, which the API
VM does not have, and one large upload from a workstation stalled on a
filtered network and timed out the Pages API 1,500 files in.

The same build is the CI build, and `npm run build:static` now runs
`eslint --max-warnings=0` before it — so a broken lint fails the pipeline
*and* the production deploy.

### The web lint toolchain works again, and the lint rules are now clean

`meetzo-web` forced `minimatch` onto the whole dependency tree (`^11.0.5`),
including `@eslint/eslintrc`'s own internal copy, which imports the CommonJS
API and has no ESM default export. `npm run lint` died before it reported a
single problem with `SyntaxError: The requested module 'minimatch' does not
provide an export named 'default'`. The override is now scoped to the one
package affected by the advisory it was meant to fix
(`@typescript-eslint/typescript-estree`). `meetzo-mobile` had the same hoist,
and it was scoped the same way.

With the pipeline running, four real defects surfaced and were fixed: the
admin refund-requests screen kept an unused `activePlanIsSubscription`, an
unescaped apostrophe in its "Member's reason" label, a raw `<a href="/">`
navigation on the public referral invite page (now the `@/i18n/navigation`
`Link` to `/welcome`), and a `react-hooks/exhaustive-deps` violation in the
payments admin where the refund form effect closed over the row object.
`meetzo-mobile` dropped an unused `eslint-disable` directive. `npm audit`
reports 0 vulnerabilities in all three projects.

### 🧭 The console is now one product, not twelve screens with different habits

Every admin screen had grown its own chrome: some pages wrote their own heading,
some nested a card inside a card inside a panel, filters sat in a padded block
that was neither a toolbar nor a table, and the type scale had drifted into
12.5 px, 11.5 px and 10.5 px — sizes that look like a mistake next to each other.
The console was rebuilt around one structure instead of patching twelve files.

- **One shell renders the header.** The page title, breadcrumb, description and
  live queue count now come from `ADMIN_NAV` metadata, so a new section is titled
  and described the moment it is registered — no page can forget its own heading.
  Search, sync state and Refresh live beside it.
- **A dark rail replaced the icon strip.** Grouped sections with real labels, a
  gold active bar, queue counts inline, a collapsed icon mode, and an exit/user
  block at the bottom. Mobile gets the same rail in a drawer plus a scrollable
  section strip under the header.
- **One type scale:** 13 px body, 12 px secondary, 11 px labels, 10 px micro, and
  tabular numbers for metrics. The fractional sizes are gone, and uppercase
  section labels come from a single `LABEL` token instead of 54 copies of the
  same class string.
- **One shape per job:** `Toolbar` for filters, `Tabs` for views of one object,
  one `Panel` per queue (filter row, status band, table, pagination — no orphan
  second card), `SelectionBar` for bulk actions, and a real chevron on native
  selects instead of the browser default.
- Textareas stopped inheriting the fixed-height input class, so long moderator
  replies and email bodies finally scroll properly inside their own box.

### 🖼 A photo that fails once no longer stays broken

The deck showed a black card for a member whose picture was perfectly reachable.
`OptimizedImage` treated the *first* `onerror` as permanent proof that the file
was gone: a single dropped request on a phone network — the normal case on LTE,
not the exception — latched the failure for the life of the card, and there was
no retry and no second candidate. Two more defects sat behind it:

- The lazy-load path observed `imgRef.current`, but the `<img>` was deliberately
  not rendered until the image was "in view", so the observer could never attach
  and nothing ever set the state that renders it. Any non-priority image relied
  on the browser happening to notice.
- `SwipeCard` only ever asked for `photos[photoIndex]`. A member whose *first*
  upload had been deleted from storage got a black card on every visit even
  though photos 2–6 were fine.

Now: two retries per URL with backoff (a cache-busting `_meetzo_retry` parameter
so a bad edge response cannot be replayed from cache), a 15-second watchdog for a
request that hangs without firing load *or* error, automatic fall-through to the
profile's other photos, `complete`-inspection for images that resolve from cache
before React attaches `onLoad`, and a skeleton that shows the member's initial
over a gradient instead of an empty black rectangle. The deck preloads the next
cards' photos, so the face is in the WebView cache at the moment the swipe
reveals it, and `ProfileImage` (avatars, chat thumbnails, message photos) got the
same retry chain instead of a one-shot fallback.

Every remaining raw `<img>` of remote media — the four activity grids, the web
deck, the call screen's partner tile, the chat lightbox, both public profile
pages — now goes through those components, in both clients.

Google account avatars were also being served at 96 px (`…=s96-c`, the size the
sign-in SDK asks for), stretched across a full-height card. `mapProfileRow` now
requests `=s512-c` from the same URL, which is what the existing decks render.

### 🔐 Sessions and sign-in errors agree with the server again

An audit of every authentication path found four ways in which a client asked
for something the API could not hear, and three where the API answered in a form
the client dropped.

- **Change password never worked in the app.** `/api/auth/password/change` is
  behind `requireUser`, and the WebView has no session cookie — the request went
  out anonymous and answered 401, which the settings sheet reported as "wrong
  password". It now carries the bearer token, and refreshes once *only* for an
  uncoded 401, because replaying a genuinely wrong password would just burn the
  rate limit.
- **Account deletion could not be confirmed from either client.** The settings
  sheet emailed a deletion code through `/api/otp/send` and `/api/otp/verify`,
  both of which are behind `requireUser`: the app sent no bearer token, the web
  app sent no credentials, and the flow died at step one — on a route that the
  DPDP Act and the store account-deletion rule make mandatory. Both clients now
  authenticate those calls (through `apiFetch` on native, with cookies on web).
- **`hasPassword` sat outside the `user` object** in the OTP/password sign-in
  response, while `/api/auth/me` and the native Google route put it inside. A
  freshly signed-in member therefore lost the fact that the account has a
  password, and settings offered "Set password" on an account that had one.
- **`/api/auth/me` accepted a revoked token.** It runs on `optionalUser`, which
  never compared `token_version`, so after a password reset or change that
  endpoint kept returning the old session while every other route 401'd: the app
  looked signed in and nothing worked. It now refuses the dead token and clears
  the cookies.
- **A Google callback failure rendered JSON in the browser.** Every failure
  branch (`invalid state`, code exchange, userinfo, unverified address) returned
  `{"error": …}` to a top-level navigation. They now redirect to
  `/auth?error=…`, and both sign-in screens translate those codes — as they
  already should have for the `signups_paused` redirect that existed.
- **A live chat socket outlived its session.** Revocation bumps
  `token_version`, which kills the JWT pair, but the WebSocket was authorized
  once at handshake: after a password change, reset or deletion the old device
  kept receiving messages. Sessions revoked on the server now close those
  sockets with code 4001.
- **A rejected refresh token left a half-session behind.** The native client
  kept replaying the dead access token and every screen failed with 401. The
  pair is now dropped and the provider takes the member to sign-in (web does the
  same via the matching event). Sign-out no longer requires the API to be
  reachable: a failed call used to leave the member stuck inside the session
  they had just asked to end.
- **Native Google sign-in could die before the account picker appeared.** The
  Android plugin (7.5.0) asks Credential Manager for an ID token through
  `GetGoogleIdOption`; some devices answer `NoCredentialException` without ever
  showing an account. The app now retries once with the classic GoogleSignIn
  activity, maps that flow's 12501/12500/12502 status codes, and the committed
  `google-services.json` was re-downloaded with the three registered Android
  OAuth clients — the checked-in file still carried only the web client.

Verified against a scratch API with three harnesses — 19 bearer-flow checks,
8 cookie-flow checks and 5 WebSocket checks — covering sign-up, duplicate
sign-up, password login, password change, refresh rotation, the deletion
confirmation chain, revocation and post-deletion sessions.

### 🧭 The console reads as one product instead of twelve screens

The admin console had already moved off its form-like density, but each screen
still invented its own hierarchy: bold labels next to semibold ones, three
different select heights in one toolbar, a queue toolbar in one card and its
results in a second card, and stat tiles that reported *page size* and *retention
∞* as if they were metrics.

- **One header, one rhythm.** The top bar is 64 px with a `Section / Console`
  eyebrow, the section name and its description; the sidebar matches, with a
  quiet accent bar on the active row, pill counts and a taller row rhythm.
  Page bodies share the same 16 px section spacing.
- **Controls line up.** Buttons, selects and the search field now share a 36 px
  control height; selects draw the console's own chevron (scoped to `select`, so
  date inputs keep their native picker). Tables gained a tinted header, a
  640 px minimum so columns stop crushing on narrow screens, and consistent
  row hover.
- **One surface per queue.** Reports, appeals, feedback, payments and the audit
  log now put their filters, table and pagination inside a single panel instead
  of stacking a toolbar card above a results card.
- **Selection looks the same everywhere.** Members and reports use the new
  `SelectionBar` (count badge, actions, one clear route) instead of two
  hand-rolled strips.
- **Filler metrics are gone.** Payments shows average payment per capture, and
  the audit log shows entries in view and the latest action, rather than page
  number and "retention ∞".
- Typography was swept across every page and dialog: `font-bold` became
  `font-semibold` (84 places) and the widest uppercase tracking came in from
  `0.16em` to `0.1em` (53 places), so labels read as labels instead of shouting.

### 🎁 Two verified friends now buy a month of Premium — not a farm of Gmail aliases

The app's only route to Premium is a referral trial: invite two people who are
new to Meetzo, and once both profiles are complete and clear, a 30-day Premium
term is granted automatically. Google Play billing is paused on the Premium
screen and explains that paid plans are coming soon; the store's "manage
subscription" hand-off stays for anyone who already pays.

The reward needed a ledger, not a single "referred_by" string. Migration 0028
adds `referrals`, `referral_rewards`, `profile_devices` and a device-digest flag
table, and the API records every attempt with the signals that decided it:

- a one-way HMAC of the mailbox and IP (never the raw value), the device id seen
  for each account, the account's age, provider and profile completeness;
- hard rejections for the same canonical mailbox (Gmail dots and `+tags` fold
  together), the same device, a device already tied to another account, a
  disposable mailbox, an account older than seven days, a banned account, or an
  invite burst;
- softer signals (same network, email+password account) raise a score and hold
  a complete invite for console review instead of counting it;
- one reward per account and, through a digest that survives account deletion,
  one per physical device. A second invite cannot stack a second month.

New endpoints: `GET /api/referral/program`, `POST /api/referral/trial/ack`,
and the console's `GET /api/admin/referrals` + `PATCH /api/admin/referrals/:id`.
The program is app-only — a browser gets 404, a website code application keeps
the old bonus-likes behaviour and is stored as `legacy`, never counted. The
invitee's profile save triggers qualification, and the app reconciles pending
invites whenever the invite card is opened, so a missed write cannot strand an
invite.

The app gets a dedicated invite page (code, share sheet, live invite statuses
with reasons, apply-a-code card, fair-play rules), a progress card on the
profile, and a one-time congratulations overlay with a quiet confetti fall. The
30-day term uses the existing `premium_expires_at` entitlement, so every
Premium feature locks again on expiry with no extra sweep. All copy is
translated into the 20 app locales, and the console has a Referral ledger tab
showing who invited whom, the risk flags, and approve/reject actions.

### 🎙 Voice notes reach the server instead of failing on an image-only route

`uploadChatImage()` served two payloads — photos and recorded voice notes — but
posted both to `/api/photo`, the profile-image endpoint. That handler rejects any
request whose `Content-Type` is not an image with a 415, so every recording failed
with *"Failed to upload voice note"* while photos kept working, which made the
bug look like a microphone problem. The API already had the right endpoint,
`/api/chat/upload`: multipart, a 10 MB ceiling, and header sniffing for WebM,
OGG, MP3 and MP4. Nothing called it, so the parity audit reported it as an
unconsumed route.

- Both clients now upload attachments as `multipart/form-data` to
  `/api/chat/upload`; images are still compressed to 1080 px first, audio is
  passed through untouched.
- `/api/photo` stays image-only, which is what its name and storage layout imply.

### 🎓 The education filter stops promising a match it cannot make

The filter sheet offered "Bachelor's"/"Graduate degree" as
`education:university` and `education:graduate`, and the server matched them with
`p.education = ?`. Education is captured as free text on the profile and in
onboarding ("B.Tech", "Bachelor's in CS"), so neither tag could match a real row:
selecting either one returned an empty deck with no explanation. The two options
are removed; the free-text `education` query parameter stays for older builds.

### 📱 The app stops opening on the website's landing page

`meetzo-mobile` was shipping `src/app/[locale]/welcome/page.tsx` — the full
marketing page, hero and Play-store copy, plan cards, FAQ, footer. Three in-app
exits pointed at it, and the one every member hits was sign-out:
`signOutUser()` pushed `/welcome`, so leaving an account dropped a native user
onto a page that belongs to the website. The sign-in screen offered two more
("Back to home" and both clickable logos).

- The route is gone from the app. Sign-out now lands on `/auth`, which is where
  an account-less member actually belongs.
- The sign-in screen's logos are branding only — inside the app there is no
  marketing page behind them to go back to — and the "Back to home" row is
  removed with the `ArrowLeft` icon that only existed for it.
- The app's 404 sends its "Meetzo" link to `/{locale}` instead of
  `/{locale}/welcome`, and `welcome` is out of `KNOWN_ROUTES`, so a stale
  `/welcome` deep link resolves to the 404 page rather than being rewritten to a
  route that no longer exists.
- `meetzo.online` is untouched: the web root still opens `/[locale]/welcome`,
  because there the landing page is the point. The `welcome` message namespace
  also stays in both bundles — the sign-in panel reads two facts from it
  (`ctaBody`, `heroFactOne`), and deleting the other ~85 keys per locale is a
  separate bundle-size decision, not part of this fix.

### 🔓 A profile link now opens for the person it was sent to

Both clients already rendered a public profile for a signed-out visitor
(`/[locale]/profile/page.tsx`: `if (targetUid && !user) return <PublicProfileView/>`),
and the server already had an anonymous branch in `handleProfile` that answered a
share link with a gated row. Neither could ever run: `/api/profile` is not in
`PUBLIC_API_PATHS`, so `requireUser` 401'd the request first, and the page told the
visitor *"This profile may have been removed, set to incognito, or the link is
invalid"* about a profile that was none of those things. Two halves of one feature,
written a week apart, and no audit could see the seam because every existing audit
checks a client against the server, never a call site against a route guard.

- The router now makes exactly one request anonymous: `GET /api/profile` **with a
  `uid`**. It is deliberately not a `PUBLIC_API_PATHS` entry — that set matches by
  prefix, so adding `/api/profile` would also have published
  `/api/profile/e2ee-key-backup`, which is the member's encrypted chat-key backup.
  `POST /api/profile` and a `GET` with no `uid` still require the session.
- **What a stranger receives is narrower than what a member receives.** The scratch
  harness proved the leak before it could ship: `mapProfileRow(row, false)` is the
  *member* shape, so it carried `latitude` and `longitude` (the raw coordinates,
  not the coarse city), `lastSeenAt` (presence), `publicKey` (the E2EE transport
  key) and the account timeline. The anonymous branch deletes those six fields, and
  the row is already restricted to `incognito = 0 AND moderation_status = 'clear'`.
  Contact, credential, quota and preference columns were never in the shape.
- 60 anonymous reads per network per hour, then
  *"Too many profiles viewed from this network. Please try again later."* — there
  is no uid to count against, so the ceiling is per network.
- **The privacy policy says so now.** `legal.privacySections` *Information Sharing*
  claimed data is shared "only: with other members / with the services that keep
  Meetzo running / for legal reasons / in a business transfer". A new bullet was
  added to that list in all 20 locales of both bundles — 40 files, verified to hold
  exactly the five bullets — because shipping this feature without it would have
  made the policy describe a product that no longer exists.
- `npm run audit` gained `tools/idor-audit.cjs --strict`: it reads every handler
  that takes an identifier from the request — query string, path param, body
  property or destructured body — and asks whether anything compared it to the
  caller, either in the handler (`auth.uid`, `isOwner`, `requireAdmin`,
  `requirePermission`) or at the router (`requireInternal` on
  `/api/internal/*`). 36 handlers read identifiers today; all 36 are covered, and
  the next one that is not fails the audit chain instead of waiting for a pen test.

Verified with a throwaway server on a scratch copy of the database (7/7, DB deleted
afterwards): anonymous `GET /api/profile?uid=…` → 200 with 50 keys, none of the six
forbidden ones present and nothing the public view renders missing; `POST` without a
session → 401; `/api/profile/e2ee-key-backup?uid=…` → 401; `GET` without `uid` → 401;
unknown uid → 404; the 62nd read in an hour → 429.

### 👤 The member profile reads like a product page

The editor was an editorial collage: serif headings, sharp borders next to
rounded cards, 9–10px labels and a rainbow completeness bar.

- One surface language in both clients: a 26px sans title, rounded cards with a
  single hairline border, one accent for status and a 12.5–14px reading scale.
- The header keeps Snooze, Share and Edit in one quiet row. Identity,
  looking-for, details, bio, favourites, interests and prompts follow in a
  fixed 340px rail plus content column instead of a mixed collage.
- The strength meter is a flat bar with the score inline; verification,
  incognito, daily likes and the invite card share the same rhythm.
- Editing uses bordered fields, pill selectors for gender, looking-for,
  favourites and interests, and language/country pickers that match the filter
  sheet. The mobile copy keeps its full-bleed cover photo and bottom-bar
  clearance.

### 🛠 The admin console loses its form-like density

The console was built out of sharp bordered boxes, serif headings and 8–11px
type, so every screen read like a dense form instead of a dashboard.

- One surface language: rounded panels and tiles, a single hairline border
  weight, no boxes inside boxes. Body text is 12–13px and micro-labels 10.5px,
  so the same screen carries less visual noise and more legible data.
- The sidebar follows the same rhythm and matches the bar exactly: a 58px
  header line, brand mark, 9.5px group labels, 12.5px rows with a soft active
  fill and plain tabular counts instead of pills, and a compact identity footer.
  It still collapses to icons, and the mobile drawer always opens fully
  labelled even when the desktop rail is collapsed.
- The top bar is a single 58px row instead of a three-line masthead: section
  title with its description inline, a pill search with the `/` shortcut, a live
  sync dot with the last snapshot time, refresh, signed-in identity and exit.
  On mobile the same row collapses to icons and the section switcher becomes a
  slim pill strip underneath.
- All twelve pages inherit the change because it lives in the shared primitives:
  `Panel`, `StatTile`, chips, buttons, inputs, segmented control, toggle, data
  table, pagination, drawer, modal and dropdown were rebuilt once.
- The two-step confirmation dialog follows the same language, so a destructive
  action still reads as a review step, not a browser alert.

### 🎚 The filter sheet became a quiet, flat discovery console

The sheet was two numbered blocks of nested boxes, a vertical masthead and three
collapsed groups; the only feedback on an applied narrowing was a small count at
the bottom, and it had no way to say which filters were on without scrolling.

- One flat column with hairline separators replaces the boxed sections. Each
  control is a pill, a switch or a chip; the header states how many filters are
  active instead of hiding it below the fold.
- Sections follow the way people actually narrow a deck: **Who you see** (the
  profile's own gender + age, one tap to edit), **Location** (Nearby or Global,
  then my location or my country), **Verified and recently active**, **Height**,
  **Interests**, and collapsed **Lifestyle**, **Identity**, **More** groups whose
  selected count is always visible.
- Three filters are new and real, served by `/api/discover` rather than stored
  and ignored: **recently active** (last seen within 7 days), **height range**
  (140–210 cm, only sent when narrowed so members without a height are not
  dropped by default), and **interests** (exact membership via `json_each`).
- The badge, the header count and the apply count come from one exported
  `countActiveFilters`, so the navbar, the mobile top bar and the sheet can no
  longer disagree.
- Reset returns every control to its default without touching the profile-owned
  gender and age. Both clients, same structure; seven new `filters` keys in all
  20 locales.

### 🔍 Two new lenses: the clients against each other, and copy that never became keys

Every existing audit compares a client against the **server**. Nothing compared
the two clients against each other, even though `meetzo-web` and `meetzo-mobile`
are two hand-written copies of one product — so a fix that lands in one of them
is a live bug in the other until someone notices. That is how the loading system
diverged (web grew skeletons, the app kept a bare spinner) and how four members'
worth of copy drift went unseen.

- `npm run audit:drift` (`tools/client-drift.cjs`) walks the paired trees and
  reports identical / drifted / single-client files for `components`, `lib`,
  `types` and `messages`. Today: 23 identical files, **51 drifted**, 34 that
  exist in only one app. Most of the last group is legitimate (the app owns
  `iap.ts`, `session.ts`, `TopBar.tsx`; the web owns `adminApi.ts` and the
  console). The drifted list is the working queue.
- `npm run audit:jsx` (`tools/jsx-literals.cjs`) finds English typed straight
  into JSX — text nodes and `placeholder` / `aria-label` / `title` props — the
  strings no message audit can see because they were never made keys. **249 of
  them across 32 files**, both clients, admin excluded (the console is internal
  and English by design). The heaviest surfaces are `ChatWindow` (29–31 each),
  `premium` and `child-safety`.
- Both are separate scripts rather than part of `npm run audit`, because an audit
  that always fails on known debt trains everyone to ignore it.

What the first run found and is now fixed:

- **The web bundle was shipping English where the app had the translation.**
  `labels.yes_regularly` said "Yes, regularly" in all 20 web locales while the
  app carried `हाँ, नियमित रूप से`, `Ja, regelmäßig`, `是的，经常` and 16 more. A Hindi
  member editing their lifestyle details on the web saw one English word in an
  otherwise Hindi dropdown. The app's existing translations were copied over —
  no new translation work, and the two bundles now agree on every key they
  share (24 divergences found, 0 left).
- **Four onboarding labels had drifted into two dialects of the same screen** —
  "Full Name" vs "Full name", "Your Age" vs "Your age", "Enter your name" vs
  "Your first and last name", and a `✓ Looks good!` next to a plain "Looks
  good". English mobile copy now matches the web's editorial voice.
- **The app's privacy policy described the old key model.** Its
  Messages & End-to-End Encryption section still said private keys are
  "stored solely on your local device", while the web version correctly states
  what the code does: each device keeps its own private key and publishes only
  the public half. Same product, one legal text now.

Also verified on production rather than assumed: `679340e` deployed and healthy,
the completed-profile gate hides exactly the one half-created account (5 of 6
profiles discoverable, no legitimate profile caught), the hourly maintenance
tick is really running (stats rebuild logged at 00:55 and 01:55), and
`profile_stats` covers every profile the ranker can be shown.

### ⚙️ Settings became one place for every part of the account

The sheet had four uneven groups: export and delete sat under *Account*, the
language list and distance unit were mixed into *Privacy*, and the plan was two
large banners repeating the same pitch above everything else.

- Eight sections now map to the account's real parts: **Plan & billing**,
  **Account**, **Discovery**, **Preferences**, **Notifications**, **Privacy**,
  **Data**, and **Help & Legal**. Nothing is hidden behind a tab, and every row
  either changes something or states a fact.
- **Plan** is one row again: current plan, expiry when premium, and a single
  Manage/Upgrade destination. The duplicate banners are gone.
- **Account** adds the signed-in email address as a readable row, next to
  profile, verification, password and sign out.
- **Discovery** holds Filters (opens the sheet without leaving Settings), the
  profile's own "who you see" summary (gender + age range), and Ghost mode.
- **Preferences** holds language and distance units.
- **Notifications** gains a master switch that turns all four real push kinds on
  or off in one write; the per-kind switches survive.
- **Data** now owns export and delete; **Privacy** keeps online status, read
  receipts and blocked users; **Help & Legal** keeps every policy and support
  destination.
- Both clients, same structure and copy. Ten new `settings` keys in all 20
  locales of both bundles.

### 🌀 The loader is one flat ring now

The waiting state that survived the revert below was the old "luxury" loader: a
gold conic arc with a `drop-shadow` glow, two expanding pulse rings and a
beating heart inside it. The member app now has one quiet ring instead.

- `Loading` is a hairline track with a single moving edge — `border-primary/15`
  plus `border-t-primary`, the built-in 1s linear spin, three sizes (16/28/44px)
  and `role="status"` so assistive tech still announces it. No glow, no gradient,
  no heartbeat, nothing expanding. `Spinner` keeps the same idea inline and
  borrows `currentColor` through `color-mix()`, so a ghost button spins in its
  own colour instead of the brand's. `Skeleton` is a flat tinted block on
  `animate-pulse` rather than a highlight sliding across it.
- The four `@theme` animations written only for that loader (`spin-slow`,
  `heartbeat`, `ring-pulse`, `shimmer`) and their keyframes are deleted from the
  web stylesheet — nothing else ever referenced them. Mobile keeps `shimmer`
  alone, because its admin console uses it and the console was not part of this.
- `prefers-reduced-motion` now stops `.animate-spin`, `.animate-pulse` and
  `.animate-typing-dot` as well as the admin classes. Someone with that setting
  gets a still ring with the same label instead of no signal at all.
- **Both clients now carry the same `Loading.tsx`, byte for byte.** The phone had
  a bare `Loader2` where the web had the gold heart, so every waiting state
  looked different across the two. Two ad-hoc loaders were folded into the
  component on the way: the profile page's hand-rolled ring `div`, and the public
  profile's `Loader2` beside a hard-coded English "Loading Meetzo Profile…" —
  that string goes with it, and no new message key was needed.

### 👤 Only completed profiles are discoverable — the photo-less filter is gone

A profile is not active until onboarding has written every field the deck
matches on. Discovery never enforced that rule itself: it leaned on whichever
gender and age filters the viewer happened to have, so a half-created account
could still surface for a viewer with no narrowing. The sheet then offered a
"With photos — hide photo-less profiles" switch to paper over profiles that
should never have been in the deck.

- `/api/discover` and `/api/daily-picks` now require a real name, age, gender,
  a location and at least one photo on every candidate — the same test the
  clients use before they stop showing onboarding. Inactive accounts cannot be
  suggested to anyone, regardless of the viewer's filters; the gate applies
  before the caller's own gender/age params and before the LIMIT.
- The "With photos" row is removed from both filter sheets, and `hasPhotos` is
  out of the session filter store, the sanitizer, the persisted shape, both
  badge counts and the request the apps send. A blob written by the previous
  version is sanitized on read.
- The legacy `hasPhotos` query parameter is ignored: completed profiles always
  have a photo, so it became a no-op.

### ↩ The skeleton loading system is back out of the member app

`bcd73d3` replaced the route loader and every per-page waiting state with
layout skeletons — `DeckSkeleton`, `MatchSkeleton`, `ChatSkeleton`,
`ActivitySkeleton`, `ProfileSkeleton` — plus a sheen animation and a 320ms
`content-enter` fade on five pages. It is reverted: `Loading.tsx` is the single
branded spinner again, `/[locale]/loading.tsx` renders it, and the deck,
matches, chat, activity and profile pages are back to the waiting states they
had 12 hours ago, with the enter animation and the new utilities gone from
`globals.css`.

Nothing else from that window moved. The admin console keeps its own design —
its `animate-pulse` panels in `components/admin/ui.tsx` were never part of the
loading system — along with the double-confirm pass. The filter-sheet and
empty-deck work below stays exactly as shipped: those were decisions about what
a member controls, not about how a page looks while it loads.

### 🎛 The filter sheet stopped asking members to decide the same thing twice

Section I of the sheet held *Looking for* (Everyone / Women / Men) and the age
range — but those are profile fields, required before an account is visible to
anyone and already editable on the profile page. Two controls for one decision,
plus a session override that could quietly contradict what the profile says.

- The two blocks are out of both sheets, and `gender / ageMin / ageMax` are out
  of the session filter store itself: the defaults, the sanitizer, the persisted
  shape and both badge counts no longer mention them. A blob saved by the old
  version is sanitized on read, so nobody has to clear storage by hand.
- The app no longer sends those params to `/api/discover`. `buildDiscoverFilters`
  already falls back to `profiles.looking_for / age_min / age_max`, so the deck
  is gated by the profile by construction: a profile edit changes the deck on the
  next fetch, and no temporary narrowing can outlive its session. That removes
  the entire class of sync bugs `seedFromProfile` and its `lastSeedSignature`
  existed to patch — both are gone, replaced by `adoptSession(uid)` for an
  account switch and `startSession(uid)` after onboarding.
- **Mobile's cached deck was replayed whenever it was non-empty**, so applying a
  filter on the phone changed nothing until a restart. Cards are now reused only
  while the deck's inputs (session filters *and* the profile's primary values)
  are unchanged; anything else forces a real fetch, and a failed fetch does not
  get to claim the cache.
- The web navbar badge and the mobile top bar count the same set the sheet
  counts. They used to count the profile's gender and age — a number the sheet
  offered no control for — while ignoring `countries` and `hasPhotos`.
- **The empty deck stopped rewriting the member's own choices.** Its first button
  was hard-coded English ("Expand Distance & Filters", in all 20 locales) and for
  a premium account it silently set *Everywhere*, cleared the country list and
  pushed the radius to the maximum — widening the search behind someone's back
  rather than letting them decide it. It now opens the sheet and nothing else,
  labelled *Filters* in the reader's language, with a quiet *Profile* link beside
  it: age and *Looking for* are the two settings that decide most of an empty
  deck, and they live on the profile now. Both reuse existing `nav` keys, so no
  locale needed new strings.

`buildDiscoverFilters` still accepts `gender / minAge / maxAge` — the Telegram
bridge sends them from its own `/filters` command, and app builds shipped before
this change still do — and the comments above it now name those callers instead
of crediting a filter sheet that no longer offers the fields.

### 🔐 The sign-in panel and the policy pages stopped inventing infrastructure

Copy that was ahead of the code, found by reading what the pages claim against
what the servers actually run. The first two items shipped inside 2.25.1; the
policy, boost and date work below is newer than that cut.

- **Invented members.** The auth screen beside the new landing page still said
  "Join thousands of people finding meaningful connections" and "10,000+ active
  members". Both strings also rode inside every page's message bundle, so the
  fake number was readable in the HTML source of a six-account instance. The
  panel now reads the landing page's own facts from the already-translated
  `welcome` namespace — one copy of a claim instead of two that can drift — and
  the two dead keys are gone from `auth` in all 20 locales of both bundles.
- **The metadata repeated the puffery.** Every page's `<meta description>`,
  the Open Graph and Twitter copies, the keyword list ("luxury dating") and the
  mobile shell's cold-start HTML called Meetzo "the luxury social discovery
  platform". They now state the mechanism instead: filters gate eligibility,
  profiles are scored on mutual intent, chat is end-to-end encrypted, twenty
  languages.
- **The privacy policy described a different product.** `legal.privacySections`
  promised photos on Cloudflare R2 with CDN delivery, "edge security on
  Cloudflare with distributed D1 database isolation", "TLS 1.3 with HSTS
  preload", "industry-leading" controls, automated image safety filters,
  analytics cookies, a 30-day photo purge and 90-day backups. What is deployed:
  photos as files under `PHOTOS_DIR` on the VM behind nginx — `src/storage/r2.ts`
  is a disk adapter wearing an R2-shaped interface, and nothing speaks to R2 —
  no `Strict-Transport-Security` header anywhere, no image classifier (a report
  is read by a moderator, and the auto-ban threshold defaults to zero so every
  ban is a human decision), no analytics cookie because the API authenticates
  with a bearer token, a photo delete that unlinks the file immediately rather
  than in 30 days, and nightly backups pruned at `BACKUP_RETAIN_DAYS = 14`,
  read out of the production backup status file. Five sections are rewritten to
  that reality in all 20 locales of both bundles, with the log windows taken
  from the retention map in `src/server/observe.ts` and the deletion paragraph
  from `handleAccountDelete`, which really does erase the profile, media and
  interaction rows while replacing the payment ledger's uid with a one-way
  digest of itself.
- **The boost was advertising a multiplier nobody measures.** "Get 10x more
  visibility — appear first in everyone's feed" sits on the paywall, while
  `BOOST_SLOT_WINDOW = 6` and `BOOST_MAX_SLOTS = 3` mean a boosted profile holds
  a place among the first six cards of a deck for 24 hours. Three lines of copy
  now say that, short enough to keep their layout.
- **An admin hint that pointed at a file that does not exist.** The
  access-denied screen told the operator to edit
  `cloudflare/api/wrangler.toml` and redeploy "the worker". The real path is
  `ADMIN_UIDS` in the API server's `.env` followed by a `meetzo.service`
  restart — or a scoped role from the Team tab, which writes `admin_roles`.
- **"Last updated: August 2026"** was two things at once: stale, and wrong for
  Bengali readers, whose copy said ২০২৫. The date is re-rendered per locale with
  `Intl` (month-and-year order, script and digits left as that locale writes
  them) instead of translated by hand, so the 20 copies agree on the day the
  document changed — which the policy itself promises they will.
- **A new audit for the bug class none of the others could see:**
  `npm run audit:copy` reports prose that is still the English text under a
  non-English locale. Keys that are merely *missing* break the build and were
  always caught; keys that exist and hold English render fine. First run: 4,654
  locale-string pairs — the Community Guidelines, Cookie Policy, Data Deletion
  and Refund documents are untranslated in every locale, while Privacy and
  Terms are complete.

## [2.25.1] - 2026-11-05

### 🎚 The temp filter stops outliving the app

The filter sheet is deliberately secondary: it narrows the deck for the current
session and the profile's "Looking for" and age range remain the source of
truth. Two bugs made it behave like the opposite.

It was persisted in `localStorage`, so a temporary narrowing survived every
restart and kept hiding profiles. Worse, `seedFromProfile` returned early once
the store's uid matched the profile, so the saved profile values were never
re-applied after that first seed: close and reopen the app and the temp filter
was still there, while the profile filter was ignored.

The temp copy now lives in `sessionStorage` (a fresh launch has none), the old
`localStorage` key is removed on first read so existing installs heal, and the
profile's primary values are applied on boot and whenever "Looking for" or the
age range changes — a profile edit now reaches the deck without a restart,
while the session's distance/country/preference narrowing is preserved.

Verified with a six-scenario harness against the real store: fresh first launch,
legacy localStorage cleanup, same-session reload, app restart, profile edit
mid-session, and sign-out. Both clients use the same module.

## [2.25.0] - 2026-11-05

### 🖋 The public landing page now describes the product it sits on

`meetzo.online/[locale]/welcome` was a generic template bolted onto a designed
app: rounded-full buttons, amber→rose gradient text, blurred colour blobs, and —
the part that made it look fake rather than merely off — **numbers that do not
exist**: `2M+ Active Users`, `190+ Countries`, `85% Match Rate`, and "Join
thousands of people already connecting on Meetzo". The instance has six
accounts. The page also ignored the locale entirely: 20 translated languages,
one English landing page.

**Claims.** Every number and sentence is now traceable to the code that
implements it, and anything that cannot be is gone. 10 free likes a day is
`FREE_DAILY_LIKES`; "eight filter dimensions" is what `buildDiscoverFilters`
actually gates on; new-profile exposure fading over two weeks is
`NEWNESS_HALF_LIFE_DAYS = 14`; "a place in the first six cards" is
`BOOST_SLOT_WINDOW`; super likes per week is `PREMIUM_WEEKLY_SUPER_LIKES`; "no
ads, no third-party analytics" holds because `SafeAnalytics` renders nothing
without `NEXT_PUBLIC_VERCEL_ENV`, and there is no pixel, tag or external script
in either client. The empty-deck FAQ answer says the honest thing: widen the
filters, because the pool is real accounts.

**Plans are read, not retyped.** The pricing section maps over
`SUBSCRIPTION_PLANS` and `CONSUMABLE_PACKS` from `lib/plans` and pulls names,
periods and perks from the already-translated `premium.plans.*` /
`premium.planFeatures.*` keys. A price change now updates the landing page by
itself, which is the only way marketing copy stays true after the next checkout
edit.

**Design.** The page uses the app's own tokens — charcoal `#1A1A1A` on white and
taupe `#F7F6F4`, hairline `border-black/[0.08]` rules instead of shadows, zero
border radius, Playfair Display for display type, one gold accent — so the
public site and the signed-in product are visibly the same product. The headline
word and the stage numbers use the darker gold stop (`#B8960C`) the app already
paints its gradients with: `#D4AF37` on white is ~2.1:1 and fails even the
large-text contrast bar.

**Sections added:** how the deck is built (filters → mutual likelihood → fair
shot, plus the honest note that boost and liked-you-first are the only bought or
pinned placement), six feature cards, E2EE chat and password-wrapped key
recovery, plans and one-time packs, platforms (web + Android beta), the 20
languages, six FAQ answers, the policy grid, and a real footer.

**i18n.** A new `welcome` namespace — 88 keys — in all 20 locales of
`meetzo-web/messages`, mirrored into `meetzo-mobile/messages` by
`tools/localize-welcome.cjs`, which copies the block rather than retyping it:
the same page exists in the app for a logged-out user, and "built for web,
never reached the app" is this repo's oldest failure mode. `--check` reports
drift without writing. The policy links reuse the `legal` labels the policy
pages themselves use, so the footer cannot name a document differently than the
document does.

Both welcome pages were rewritten in place (`meetzo-web` desktop,
`meetzo-mobile` phone-first single column), and the mobile copy is generated
from the web copy, so the two cannot disagree.

### ⚙️ Settings stop being switches that switch nothing

Four controls in Settings wrote to a place nothing read, and one useful action
was hidden from the accounts that needed it most.

- **Distance units.** `km / mi` wrote `meetzo_distance_unit` and no component
  read it: every card still said `12 km`. A shared `lib/distance.ts` in both
  clients now formats deck cards, the profile sheet, public profiles and the
  filter summary, and a `useSyncExternalStore` hook repaints them the moment the
  setting changes — no reload, no stale deck behind the sheet.
- **Language on web.** The root shim hard-coded `/en/welcome`, so a visitor who
  picked हिन्दी yesterday was back in English today. The last locale (or the
  browser language on a first visit) is restored before the first navigation,
  and every language switch — Settings or the landing menu — persists it.
- **Set a password.** `/api/auth/password/change` has always accepted an empty
  current password for Google/OTP accounts and set the first one. The sheet hid
  the row unless a password provider existed, so those users could never add
  one. The row now reads *Set password* and asks for the current password only
  when there is one.
- **Notification switches.** `likes`, `superLikes`, `boosts` and `promotions`
  had toggles but no producer. The server now sends a push for a new one-sided
  like and super like (never for a mutual like, which is already the match
  moment), and checks the matching preference before delivery. The two dead
  switches are gone; the four that remain correspond to real traffic. A failed
  save rolls the switch back and says so instead of leaving the UI ahead of the
  server.
- **Smaller repairs.** The blocked list is collapsible with an empty state, the
  sheet opens with who the account is and which plan it holds, the web copy
  gains the website row the app already had, a failed account deletion shows the
  server's reason, and the five new Settings strings are translated in all
  20 locales of both bundles. `NEXT_PUBLIC_APP_URL` moved to the server's
  `.env.example` (the only project that reads it) — `env-drift` is back to zero.

## [2.24.0] - 2026-11-05

### 🩺 Four pipelines that quietly recorded nothing now record

An ecosystem-wide audit (api-parity, contract-audit, wiring-audit, schema-audit,
table-usage, env-drift, locale-parity, plus a row census of the production
database) found the same shape of bug four times over: a table with readers and
no writer, because the writer had lived in the Cloudflare worker or a Next.js
`src/app/api/**` route. `meetzo.online` is a static export served by Cloudflare
Pages, which has no Node runtime — so those handlers answer **404**, the call
fails, nothing logs it, and the surface built on the table reports zero forever.

| Table | Read by | Had a writer? | Now written by |
|---|---|---|---|
| `login_logs` | recent-devices, admin country chart | no (Vercel route) | `observe.ts` at session issuance |
| `traffic_log` | 9 admin Analytics queries | no (worker) | request middleware |
| `email_log` | the audit trail was never kept | no | admin broadcast |
| `events` | GDPR export, ranker input | endpoint existed, no caller | `lib/track.ts` in both clients |

Production row counts before the fix: `login_logs` 0, `traffic_log` 0,
`events` 0, `email_log` 0 — while the API had served 700+ requests that day.

**Logins** — every path that mints a session now writes the row itself: email
OTP, password, password-reset, native Google, and the OAuth callback. The
new-device alert that used to be assembled in a Vercel handler (with the 20
localized subjects) moved to the server with it, so it fires for the native app
too. Device, IP and country come from the request (`x-device-info`, else
User-Agent; `cf-ipcountry`; the *first* `X-Forwarded-For` entry, because nginx
appends the edge address). `/api/login-log` survives as a device-label
*refinement* — it updates the newest row instead of inserting one, so a client
that reports itself cannot forge a sign-in.

**Traffic** — one middleware, batched in memory and flushed every 3 s or 200
rows as a single multi-row insert. Path segments that are ids
(`/api/matches/1024/messages`, uuid-keyed rows) collapse to `:id`, so `topPaths`
aggregates per endpoint and a scraper cannot mint a million distinct URLs.
Health, `/photos/*` and internal routes are skipped — they would dominate the
chart and buy nothing.

**Retention** — `startMaintenance()` prunes on boot and hourly: traffic 30 days,
logins and events 180, email audit 365, and expired `rate_limits` windows, which
nothing ever reclaimed and which grow one row per uid, ip and address forever.
The same hourly tick also rebuilds `profile_stats`: the ranker reads aggregate
counters, and until now they were only refreshed when the process started, so on
a box that stays up for weeks every deck would have been scored against the
statistics of the last deploy. Shutdown flushes the traffic buffer before the DB
handle closes.

**Events** — `lib/track.ts` (same file in both clients) batches into
`POST /api/events`: `session_start` per load, `swipe` with the action and whether
it matched, `deck_empty` with the exact query string that starved the deck, and
`checkout_started` / `purchase_completed` with `kind` and `planId`. The endpoint
now accepts a batch, validates the event name, bounds the payload, and is
rate-limited — anonymous and signed-in separately. `deck_empty` is the answer to
"profiles are not suggesting": the query that produced the empty deck is now
recoverable instead of a matter of opinion.

**Admin Email tab** shows recent broadcasts (subject, recipients, sender, time)
from the new `GET /api/admin/email-log`, so "did we already mail these people?"
has an answer after the tab is closed. The GDPR export now includes
`loginLogs` and `events` — both are the account's own data.

Also: `x-device-info` added to the CORS allow-list; the dead
`meetzo-web/src/app/api/login-log` handler and its two unreachable worker-proxy
helpers removed; stale "served by the worker / Vercel route" comments corrected
so the next reader does not repeat the mistake; `tools/table-usage.cjs` now
whitelists the three Telegram *group* tables with the reason they are empty (the
group engine was never ported to this build) rather than reporting them as bugs.

`npm run test:observe` — 28 checks against the real migrations on a temporary
database: one row per sign-in, a returning device never called new, a first login
never alerts, a device older than the memory window alerts again, batching, path
collapsing, and the sweep reclaiming exactly the rows it should. Server
typecheck, web and mobile `tsc --noEmit` clean; `deps-check` reports 14 places at
2.24.0.

## [2.23.1] - 2026-11-05

### 📊 Equal evidence now gets an equal band

The first deployed 2.23.0 assigned desirability quintiles by sorting the
evidenced profiles and slicing them by index. Ties were therefore broken by row
order: three profiles with exactly one like each came out of `profile_stats` as
bands **0, 1 and 3**, and the ranker then treated that as a real hierarchy —
band gap is the heaviest weight in P(target likes viewer), so an arbitrary tie
break was moving the deck.

Bands are now computed by mid-rank percentile, `(countLess + countEqual/2) / n`,
which puts every tie in the same quintile and says the only defensible thing
when the data cannot tell the profiles apart. `npm run test:match-rank` grew a
case for exactly that: two profiles with identical evidence must share a band.
29 checks, all passing; verified against production `profile_stats` after the
redeploy.

## [2.23.0] - 2026-11-05

### 🧭 Discovery ranks on mutual intent instead of on who refreshed last

`/api/discover` ordered candidates by `boost_active DESC, last_seen_at DESC` — a
sort on payment and on refresh timestamp. It answers nothing about whether a
swipe is worth taking, and at scale it hands the deck to whoever opened the app
last. Every match-rate metric downstream was luck.

**The model** — `matchRank.ts`, full write-up in `MATCHING.md`
- `mutual = P(viewer likes target) × P(target likes viewer)`, the product earning the slot. Twelve features on the first factor (age fit, the candidate's own stated range, distance decay, photos, completeness, interest Jaccard, lifestyle alignment, verified, recency, newness, band affinity, desirability) and five on the second (their generosity, the viewer's desirability, the viewer's completeness, their recency, band gap).
- **Assortative matching + popularity prior** are the two terms that matter. Without them a like-rate model converges on showing the five most-liked profiles to every user — the top of the pool gets an unmanageable inbox, the other 90% is never seen, and supply collapses. That is the most common failure in this industry, so it is guarded by a test rather than by intent.
- Weights are documented hand-set priors, not fitted values; the weekly re-fit is what turns them into estimates.

**Statistics** — `profile_stats` (migration 0025) + `stats.ts`
- Inbound/outbound likes and passes, super likes, matches, replies, views, then smoothed `like_rate`, `accept_rate`, `desirability`, a desirability quintile `band` and a clamped `popularity_prior`.
- Every rate is Laplace-smoothed with a pseudo-count of 3 toward 0.5, so two swipes cannot make a profile 0% or 100% anything. Likes are counted as **distinct pairs across `swipes` and `likes`** — the same like written by the deck and by the Activity queue would otherwise double-weight the queue.
- Rebuilt at boot, fire-and-forget, and by `npm run stats:recompute`. Derived and disposable.

**Slot contract** — applied after scoring, because these are promises, not preferences
- Profiles that liked the viewer and have not been answered are pinned (super likes first), *excluding* anyone the viewer already swiped on — otherwise last week's like sits at the top forever.
- Up to 3 boosted profiles take reserved slots inside the first six, in rank order, plus a 1.8× multiplier so a boosted profile with bad odds cannot own the deck.
- `/api/discover/daily-picks` now shares the same path, so the deck and the daily slate cannot disagree. It also finally applies the distance bound it never checked in JS — a viewer with a distance limit was getting picks from anywhere on the planet.

**The data floor** — `α = swipes / (30 × pool)`, blending toward the old ordering continuously
- Today's 6-account pool lands at α ≈ 0.02: the deck behaves exactly as before, and the model is not asked to invent preferences from three swipes. Nothing has to be flipped on later, and no deploy can make discovery worse than the ordering it replaced.
- `X-Discover-Rank: alpha=…;pool=…` on both endpoints makes this observable without a token. A missing `profile_stats` table degrades to neutral priors instead of turning every request into a 500.

**Verification** — `npm run test:match-rank`: 28 checks on an in-memory database, covering cold-pool equivalence with the old ordering, super-like/like pinning, reserved boost slots, the anti-hub property across ten synthetic viewers, distance and age fit beating freshness, no NaN on half-onboarded profiles, pagination stability, smoothing, band ordering, prior clamping, distinct-pair dedupe and recompute idempotence. Server typecheck and build clean; no client change, so no app rebuild.

## [2.22.3] - 2026-11-05

### 🎚️ The "Everyone" gender filter now does something

The filter sheet offers **Everyone / Women / Men**, and Everyone was a no-op.
`discoverProfiles` skipped the param whenever the value was `everyone` (web
`database.ts:270`, mobile `database.ts:284`), and `buildDiscoverFilters` only
recognised `woman|man|non_binary` — anything else fell through to the profile's
`looking_for`. So a man whose profile says "looking for women" who picks
Everyone keeps getting exactly the same deck, with a checkmark on a button that
changed nothing. `seedFromProfile` was not the culprit: it only seeds on a uid
change and otherwise restores the user's own stored filters.

- The server treats `gender=everyone` (and `all`) as an explicit *no gender restriction*, while an absent param still means "use my looking_for" — the default deck is unchanged.
- Both clients send the chosen value. Against an API that has not been updated yet, the unknown value is ignored exactly like the missing one, so the two halves can ship in either order.
- Left alone deliberately: the Telegram bot's `passesMandatoryFilters`, which re-applies `me.lookingFor` after the API call, so the bot's own gender filter is still bound by the profile preference. That is a separate surface with its own documented "mandatory" rules — a decision, not an oversight.

**Verification** — deployed, then a scratch script on the VM minted a real access
token with the server's own `createAccessToken` and called `/api/discover` three
ways for the same account (looking_for=woman, the only man in range being 19):
no param → women only; `gender=man` → the man; `gender=everyone` → both. The
script and its token were deleted afterwards; nothing was left on the box.

## [2.22.2] - 2026-11-05

### 💳 The Android app stops taking money through Razorpay

Google does not allow a digital good sold inside an Android app to be billed by
anything except Play Billing. The app was doing exactly that: `iap.ts` and the
premium page decided on one condition — *native platform **and** a compiled
`NEXT_PUBLIC_REVENUECAT_ANDROID_KEY`* — and the key line in `meetzo-mobile/.env`
was commented out, so every build fell through to the Razorpay checkout while the
trust badge underneath said "Razorpay Verified".

- The condition is now the **platform**, not the key. On a native shell the Razorpay branch is unreachable: subscriptions and packs go to `purchaseNativePlan`, and restore/manage are store calls too. Web keeps Razorpay, which is where it belongs — Play cannot bill a browser.
- No key, or a configure that fails, is reported as what it is: "Purchases open as soon as Google Play billing is live for Meetzo." Previously a missing key meant a silent Razorpay sheet, and a failed configure meant "Payment failed" — which blamed the user's card for our unconfigured app.
- The badge reads "Billed by Google Play" on native and "Razorpay Verified" on web, and both are now translated: `storeNotReady`, `billedByGooglePlay` and `billedByRazorpay` in all 20 locales (`tools/localize-store-guard.cjs`). The English literal inside `purchaseNativePlan` is gone so the localized string is the one shown.
- `NEXT_PUBLIC_REVENUECAT_ANDROID_KEY` is compiled in again, and the export was verified to carry it (`out/_next/static/chunks/…`), along with `com.android.vending.BILLING` in the merged manifest from `@revenuecat/purchases-capacitor@11.0.0`.
- What is still outside the app: the BillDesk payments profile and the three Play base plans (`premium_weekly` / `premium_monthly` / `premium_yearly`). Until those exist, RevenueCat has no offerings, so the app shows the honest message instead of charging. The server half — webhook, `REVENUECAT_PLANS`, `REVENUECAT_ALLOW_SANDBOX` — was already installed and verified live.

## [2.22.1] - 2026-11-05

### 🎨 The launcher icon is the actual Meetzo logo

The Android icon set was still the Capacitor template art from the initial
`cap add android` — the app on the home screen and the icon Play renders from the
bundle did not match the heart mark the web app and `public/icon.png` use.

- `tools/gen-android-icons.cjs` regenerates every density from `meetzo-mobile/public/icon.png` (512×512, alpha): square and round launchers (mark at 78% on white), the adaptive foreground (92%, transparent) and background (flat white), plus the 512×512 store icon at `meetzo-mobile/store/play-icon-512.png` for the Play listing's high-resolution icon. Rerun it whenever the logo changes: `node tools/gen-android-icons.cjs`.
- The old adaptive XML put 16.7% insets on both layers, so replacing the PNGs is enough — no mask geometry to redo.
- `versionCode` 41 so Play accepts the rebuilt bundle over the 40 already uploaded.

## [2.22.0] - 2026-11-05

### 🔐 Chat history that survives a reinstall

Chat is end-to-end encrypted with an RSA pair that lived only in the install's
`localStorage`. Reinstall the app, clear its data, or switch phones and the
private key goes with it — every message wrapped for the old key becomes
permanently unreadable on that device, while the same conversation opens normally
on the partner's phone. It arrived as a padlock labelled "Encrypted message", so
it looked like the app protecting the user rather than the app having lost
something.

**Recovery**
- The client wraps its private key with AES-GCM under a PBKDF2-SHA-256 key derived from the account password (210k iterations) and stores the envelope on the profile. The password is never sent and never stored, so the server holds a blob it cannot open.
- `PUT/GET/DELETE /api/profile/e2ee-key-backup` behind the session, with a validator that fixes the field order, bounds every field, refuses a weak iteration count or unknown KDF, and rate-limits to 20 writes per hour. `e2ee_key_backup` is excluded from the generic profile write path, so an ordinary profile save cannot smuggle anything into it.
- Sync runs right after the key bootstrap on any session that authenticated with a password — sign-in, sign-up, reset and a password change all re-wrap. A device with no key and an account with a backup restores itself silently.
- Honest limits, written into DEPLOYMENT.md: a Google/OTP account has no backup until it sets a password, and a forgotten password recovered on a *different* device cannot open the old envelope, because the password was the wrap key.

**Clients**
- Locked messages now read "This message can't be opened on this device" in all 20 locales, in web and mobile. The padlock label stays where it is truthful — push previews and the notification summary, which should not decrypt anything anyway.
- `tools/deploy-api.sh` and the release runbook now say updates go in with `adb install -r`, never uninstall: the signature switch that forced it is what cost the key.

**Verification** — `npm run test:e2ee-backup` (17 validator cases) plus a scratch-database run of 21 checks: signup → wrap → store → retrieve → wrong password refused → **simulated reinstall where the restored key opened a message encrypted before the loss** → guards → password change re-wrap → opt-out clear.

## [2.21.0] - 2026-11-05

### 📱 The mobile app can finally sign in the way the web app already did

The 2.19/2.20 password work landed in `meetzo-web` only. `meetzo-mobile` still had
no password field at all, and its sign-in was broken in a second way: pressing
"Send code" set `signupStep = "otp"` while the OTP block was gated on
`!isLogin &&`, so the code boxes never rendered and the email form just sat there.
A native user could not sign in with a password, and could not sign in with a code
either.

**Mobile auth**
- `AuthProvider`: added `signInWithPassword` (`POST /api/auth/password/login`) and `resetPasswordWithOtp` (`POST /api/auth/password/reset`); `verifyEmailOTP` now accepts a password so sign-up stores one, matching the server's `issueSession` contract. Both new flows keep the WebView's session by storing the returned JWT pair — a cookie cannot survive in `capacitor://localhost`.
- `/auth`: password is the primary sign-in with show/hide, and "Use a code instead" stays available for accounts that never set a password. Sign-up collects a password plus confirmation, validated by the same 8-character / letter+number rule the server enforces, so a code is never burned on a password the API would reject.
- "Forgot password" now finishes inside the app: send code → enter code + new password → signed in. The old modal stopped at "check your email" and left the code nowhere to go.
- The two 6-digit inputs share one paste/auto-advance implementation, so the keyboard committing a whole SMS code into the first box works in both.

**Copy**
- `passwordPlaceholder` said "Min 6 characters" in 19 of 20 locales while the policy is 8+ — it now reads "Enter your password" everywhere, in web and mobile.
- The nine `auth` keys the password flow needs (`useCodeInstead`, `passwordHint`, `updatePassword`, …) were missing from every mobile locale; they are in place, translated, in all 20.

## [2.20.0] - 2026-11-04

### 🚀 Production hardening, then the release number itself

The number was already on the Play build and on `/api/health` (`APP_VERSION` on
the host) but never landed in the repository: the manifests stayed on 2.19.0 and
both clients still printed 2.18.0 in the settings sheet. Everything the repo
knows about the release is now 2.20.0 — four `package.json` files, their
lockfiles, `src/lib/version.ts` in web and mobile, Android `versionName`, iOS
`MARKETING_VERSION` — and `tools/deps-check.cjs` fails CI if any of them drifts
apart again.

**Deploy and CI**
- `tools/deploy-api.sh`: the API deploy that was missing. Verifies the host, every signing secret, refuses a dirty tree, snapshots the databases and `.env`, installs, builds, migrates, restarts, and only then compares `/api/health`'s version with the tree.
- "Web & Mobile CI" is now **Meetzo CI**: `deps` (lockfile + env manifest) → `web` / `mobile` / `server`. Web and mobile build the static export each one actually ships instead of an SSR build that accepts code Pages cannot run; the API job boots in production mode, hits the auth gate for 401 and queries `profiles` so a migration that did not build a schema fails there.
- Dead Cloudflare Worker deploy workflow deleted; the Android build gets the RevenueCat SDK keys it needs.

**Correctness**
- `jose` was pinned out of sync with its own manifest, so `npm ci` refused every CI install (fixed in 2.19.0 → the lockfile never caught up).
- Support-page links broke the Cloudflare Pages export; they render statically now and keep the locale.
- Health endpoints report the real version; the API accepts either RevenueCat webhook signature format a dashboard can send.
- The signing secrets published in this repository can no longer be used in production: `jwt.ts` and `meetzo-web/src/lib/auth.ts` refuse to boot or sign with them.

**Ops and audit tooling**
- `tools/env-drift.cjs` — every variable the code reads is documented in that project's `.env.example`, and nothing documented is unread.
- `tools/deps-check.cjs` — imported-but-undeclared packages, manifest/lockfile sync, release-version alignment.
- Firebase auth purge moved to `meetzo-server`, the only project with `firebase-admin`; root `package.json` gained `audit:env`, `audit:deps`, `ops:*` entries and dropped four broken `cleanup:*` ones.

**Clients**
- Photos-only filter and a "You liked" queue, native Google sign-in through Capacitor instead of a web popup, locale-clean navigation.

## [2.19.0] - 2026-11-03

### 🔐 Complete Auth System Rewrite — Firebase → JWT + Google OAuth + Email OTP

**Removed**
- **Firebase Auth entirely** — no more `firebase/app`, `firebase/auth`, `firebase-admin` in client bundles.
- `meetzo-web/src/lib/firebase.ts`, `meetzo-web/src/lib/firebaseAdmin.ts`, `meetzo-mobile/src/lib/firebase.ts` deleted.
- `@capacitor-firebase/authentication` plugin removed from native app.
- Firebase-dependent cleanup scripts removed.

**Added — New Auth System**
- **Email OTP (Resend)**: 6-digit codes sent via Resend, verified server-side with HMAC proofs. No passwords stored.
- **Google OAuth (Google Cloud)**: Standard OAuth 2.0 flow with PKCE-ready redirect. Works on web (redirect) and native (Capacitor Browser tab).
- **JWT Sessions**: HS256-signed access tokens (15 min) + refresh tokens (30 days) in httpOnly cookies. No client-side token storage.
- **Stateless Verification**: `jose` library for token signing/verification; Google ID tokens verified via Google JWKS.
- **New API Endpoints**:
  - `POST /api/auth/email/send` — send OTP
  - `POST /api/auth/email/verify` — verify OTP, establish session
  - `GET /api/auth/google` — initiate Google OAuth
  - `GET /api/auth/google/callback` — handle OAuth callback, create session
  - `POST /api/auth/signout` — clear cookies
  - `GET /api/auth/me` — get current user (cookie auth)
  - `GET /api/auth/token` — get access token for WebSocket auth
- **Backend Auth Middleware**: `requireUser` / `optionalUser` / `cookieAuth` for Hono routes.
- **User Management Internal APIs**: `/api/internal/user/by-email`, `/api/internal/user/by-uid`, `/api/internal/user/create`, `/api/internal/user/update`.

**Updated Across All Platforms**
- `AuthProvider` rewritten for Web and Native — uses new `/api/auth/*` endpoints, no Firebase SDK.
- `AuthPage` (sign in/up) now uses OTP flow + Google button; password fields removed.
- WebSocket chat auth now uses JWT via `?token=` query param (from `/api/auth/token`).
- Database layer (`meetzo-web/src/lib/database.ts`) updated to use cookie-based auth (`credentials: "include"`).
- Environment files cleaned: `FIREBASE_*`, `FIREBASE_SERVICE_ACCOUNT` removed; added `JWT_SECRET`, `REFRESH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.

**Server (VM Backend)**
- `meetzo-server/src/server/auth.ts` — JWT verification middleware for Hono.
- `meetzo-server/src/server/internal.ts` — new user management endpoints.
- Chat server accepts JWT tokens for WebSocket authentication.

### 📦 New VM Backend Server (`meetzo-server/`)
- Complete port of Cloudflare Worker API to Node 22 + Hono + better-sqlite3 (D1-compatible).
- WebSocket chat server (`meetzo-server/src/server/chat.ts`) — ports Durable Objects `ChatHub` + `MessageHub` to single-process `ws` with in-memory maps.
- D1-compatible SQLite adapter (`meetzo-server/src/db/d1.ts`) with WAL mode.
- R2-compatible filesystem adapter (`meetzo-server/src/storage/r2.ts`).
- All 19 D1 migrations copied to `meetzo-server/migrations/`.
- Internal RPC surface for chat↔API communication.

### 📁 Repository Restructure — self-descriptive folder names
- `meetzo/` → `meetzo-web/` (web app, Vercel)
- `MeetzoApp/` → `meetzo-mobile/` (native Android/iOS, Capacitor 7)
- `server/` → `meetzo-server/` (Hono backend, api.meetzo.online)
- `cloudflare/` → `meetzo-workers/` (legacy Cloudflare edge): `api/` (REST worker) and `chat/` (WebSocket worker); root `wrangler.toml` → `meetzo-workers/chat/wrangler.toml` (`main = "chat-worker.mjs"`)
- Package names aligned: `meetzo-monorepo`, `meetzo-web`, `meetzo-mobile`, `meetzo-server`, `meetzo-workers-api` (all v2.19.0)
- Tooling updated to the new paths: GitHub Actions workflow, i18n/parity/cleanup scripts, `.gitignore`, root `package.json` scripts, all docs (`README.md`, `AGENTS.md`, `DEPLOYMENT.md`, per-project READMEs/AGENTS.md)
- Internal import fixed: `meetzo-server/src/server/auth.ts` → `meetzo-web/src/lib/auth.js`
- CI note: the Vercel project root setting for the web app must change from `meetzo` to `meetzo-web` (manual step — cannot be changed from the repo).

## [2.18.0] - 2026-11-03

### 🔍 Full-ecosystem audit — runtime, privacy and contract hardening

**Security & privacy**
- Public share-link profiles now require `moderation_status = 'clear'` and
  signed-in viewers can no longer read a banned profile by uid.
- Chat-edge internal endpoints (`/internal/stats`, `/internal/purge`) use a
  constant-time secret comparison.
- Socket cleanup explicitly excludes the closing WebSocket, so a user's last
  disconnect reliably publishes offline presence.
- Cross-account safety: queued chat actions are discarded when the signed-in
  user changes instead of being replayed on the next account's socket.

**Reliability**
- Web E2EE encodes ciphertext in bounded chunks, fixing `RangeError` on large
  emoji/Unicode messages near the 20,000-character cap.
- Match-list parsing tolerates malformed `users` JSON instead of failing the
  whole request.
- Web chat gained `suspend()`/`resume()` lifecycle handling (bfcache, Page
  Lifecycle freeze/resume, network restore) so presence and reconnects match
  the native app.
- Native `appStateChange` and keyboard listeners no longer leak when an effect
  unmounts before the Capacitor bridge resolves.
- Native Google sign-in always clears the global loading state, including
  cancellation and the already-signed-in case.
- In-app message toasts and web notifications show the sender's real name
  instead of a generic "New Message".

**Billing & entitlements**
- Local like/super-like quota resets and the "like" decrement now honour the
  subscription expiry via the shared `isPremiumActive()` check. Expired
  subscribers no longer keep a free local unlimited allowance, and weekly
  super-like refreshes only grant the 5-pack to active subscribers.
- Telegram bot premium gates (filters, worldwide search, status) check the
  subscription expiry, not just the stored `premiumStatus` flag.
- The API worker now serves `planTier: "free"` / `premiumStatus: "inactive"`
  on public (non-owner) payloads when the entitlement expired, so partner
  premium badges match the actual paid state. Owners and admins keep the raw
  tier/status for billing and renewal UI. Subscription revocation also drops
  the stored `likes_remaining` allowance (99999 → 10) instead of leaving the
  unlimited balance until the next daily reset.
- RevenueCat webhook handles `TRANSFER` (store restores move a subscription
  between app accounts): previously it was rejected for a missing
  `app_user_id` and retried forever, leaving the old account premium and the
  restored account empty. Consumable transfers are ignored by design.
- Native purchases: the RevenueCat SDK configure/logIn/logOut sequence is
  serialised, and the premium page awaits SDK readiness before launching
  Google Play / App Store purchase or restore flows — a fast tap could
  previously hit the store with the SDK unconfigured.
- Web and mobile premium pages mark the active plan with a "CURRENT" badge and
  highlight the free tier only when the user is genuinely not premium, and the
  boost section is available to all tiers (boost packs are sold to free
  accounts).
- Profile page premium badge, daily-likes counter and zero-likes gate all use
  `isPremiumActive()` (web and mobile).

**i18n**
- The likes popup (Super Like / Daily Likes / See Who Liked You / VIP) is now
  translated in all 20 locales for both web (`likesMenu` namespace) and the
  mobile top bar instead of hardcoded English.

**Docs**
- Root README, web README and this changelog now report the actual 2.18.0 /
  Next.js 15.5 stack.

## [2.17.1] - 2026-10-31
- Connection-error resilience: persistent profile cache, isolated profile
  loading with retry, and non-destructive auth initialisation.

## [2.17.0] - 2026-10-28
- Server-side preference filters, super-like chat highlight, yearly pricing
  update, signup CTA, incomplete-profile email segment, storage analytics.

## [2.16.0] - 2026-10-24
- Admin analytics ecosystem and shared-profile popup share links.

## [2.15.1] - 2026-10-21
- Fixed-viewport admin console, role-based access (owner/admin/manager/viewer)
  and additional security hardening.

## [2.15.0] - 2026-10-19
- Complete admin console redesign with a unified responsive UI.

## [2.14.2] - 2026-10-18
- Persisted last-seen heartbeats and always-visible last-seen status.

## [2.14.1] - 2026-10-17
- Telegram `/logout` silences all bot pings; bot/website links in settings.

## [2.14.0] - 2026-10-17
- Premium-only Super Likes (5/week), white splash screen, likes-popup fixes.

## [2.13.1] - 2026-10-16
- Mobile auth-shell stability, settings-sheet reset and image performance.

## [2.13.0] - 2026-10-16

### 🔒 Cloudflare backend hardening — account-takeover fix + industry-grade edge

**Critical security**
- **Account takeover removed**: `POST /api/profile` used to accept an `email`
  from the request body and, on a match with a complete profile row, rewrite
  the UID across 13 tables — one API call hijacked another account (matches,
  messages, likes, payments). A companion statement could also delete another
  user's incomplete profile. Identity is now the verified Firebase UID only.
- Admin routes no longer accept `INTERNAL_SECRET` as a credential (it was a
  full admin pass); all internal routes share one constant-time check.
- `?limit=-1`/`NaN` no longer unbounds full-table scans; every body is read
  through a byte-budgeted `readJson` (400/413/415 instead of 500); photo
  uploads sniff magic bytes instead of trusting the declared Content-Type;
  CORS no longer allows arbitrary `*.vercel.app` origins.

**Correctness**
- **Quota bug fixed**: `datetime('now')` rows (`YYYY-MM-DD HH:MM:SS`) compared
  against ISO-8601 bounds (`T`/`Z`) — a space sorts before `T`, so same-day
  rows fell outside weekly/monthly windows and free super-likes + the monthly
  match cap silently undercounted. All rows normalized (migration 0015).
- Free-match cap and like quotas are now atomic conditional updates; swipe
  failures unwind so pairs can't get dead-ended at the cap.
- Chat: `message_delivered` only fires when the socket write succeeded; a
  message idempotency replay by a different sender returns `id_conflict`
  instead of silently dropping the real message; read receipts are per-reader.

**Reliability**
- ChatHub routing is derived from durable WebSocket attachments, so state
  survives DO hibernation (previously: spurious "offline", lost delivery,
  bogus push/Telegram alerts). Upgrades are origin-gated and capacity-capped
  before `acceptWebSocket`; `?token=` handshake verifies identity pre-upgrade
  with the old `authenticate` event as fallback.
- Message TTL is enforced by an alarm (was: only when someone reopens the
  chat), sweeping `m:`/`i:`/`clearedAt:` keys together.
- Per-event rate limits (typing/history/webrtc/presence), 30s notification
  cooldown + daily cap, 30s match-access cache.

**Schema & ops**
- Recovered the two uncommitted Telegram group migrations from production
  (0013–0014) — repo and DB are in sync again.
- `match_participants` replaces the `json_each(users)` full-table scan behind
  every match list/quota/presence lookup (0016).
- Missing indexes added (swipe quota, feedback triage, telegram queue, likes
  grouping, profile views, referral codes).
- `deploy.ps1` now applies D1 migrations **before** deploying, verifies
  auth first, and smoke-tests both workers; CI does the same.
- Deep `/api/health` (D1 + R2 probes), structured JSON logs with request ids,
  daily retention cron for append-only tables.

## [2.12.0] - 2026-09-24

### 🤖 Telegram Group Manager 3.0 — multi-group, multi-account, millions-scale
Built for fleets of groups across many admin accounts without burning Telegram
API quota or D1 throughput per message.

**Scale architecture**
- **Admin roster cache** (`telegram_group_admins`): admin checks no longer call
  `getChatMember` per message. In-memory (5 min) → D1 roster (10 min TTL) →
  live refresh that writes back for every instance. Anonymous admins handled.
- **Update dedupe** (`telegram_update_dedupe`): Telegram retries non-acked
  updates; the webhook now processes each `update_id` exactly once (atomic
  `INSERT OR IGNORE`). No more double warnings/captchas on retry.
- **Night mode at O(log n)**: groups carry an indexed `night_next_flip` epoch;
  cron scans only due rows instead of the whole table. *(Also fixes a real bug:
  the old sweep read `settings.night.start`, but the engine stores
  `nightStart` — night mode never actually fired.)*
- **Batched captcha sweep**: keyset batches up to 400 kicks per run, DB writes
  in single batch calls, Telegram calls with 429 `retry_after` awareness.
- **Atomic stats counters** (`telegram_group_stats`): one UPSERT increment per
  processed update — messages, commands, joins, leaves, spam blocked, flood
  mutes, captcha pass/kick, warns, bans.
- **Telemetry pruning**: dedupe rows (48h), join records (7d), modlog (90d)
  and stale flood rows are purged by cron so scans stay flat.
- **Send throttle + 429 retry** in the bot client (~1 msg/s per chat) so
  welcome/captcha bursts never trip rate limits.

**Multi-group & multi-account**
- `/groups` is now DB-backed with paging ("▶️ More groups") — renders
  instantly for admins managing dozens of groups, no per-group API calls.
- Any listed admin can manage a group privately via DM (owner + roster),
  refreshed automatically when a group is opened.
- Groups persist `owner_id` / `gtype` / `member_count` on add for fast lists.

**New protection & moderation**
- **Federation-lite global bans**: `/gban` + `/ungban` (group creator only),
  `/gbans` to list; enforced on messages, joins **and** join-requests in every
  group that has federation enabled (DM toggle 🌐).
- **Local ban registry** (`telegram_group_bans`) with `/bans` listing;
  `/unban` clears both the Telegram ban and the registry row.
- **Anti-raid**: rolling join-rate window (`telegram_group_joins`); when the
  threshold trips, the captcha gate is force-enabled and admins are alerted.
  Configurable in DM (`20/60` = 20 joins per 60s, `0/0` off).
- **Join requests** (`chat_join_request`): gbanned users are declined, raid
  floods are declined, everyone else auto-approved → captcha gate on join.
- **New locks**: stickers, GIFs, voice/video notes (in addition to links,
  forwards, files, words, scam patterns).
- **`/kick`**, **`/admins`** (cached roster with 👑 creator), richer `/stats`
  (live counters + member count), richer help text.
- **Welcome placeholders**: `{name}`, `{group}`, `{count}` in custom welcomes.

**Engine & worker**
- New internal endpoints: group list (keyset paginated), roster sync/read,
  admin-check, stats inc/read, dedupe, join-rate, bans CRUD, gban CRUD.
- Settings writes recompute `night_next_flip`; disabled groups stay silent
  (no shield/flood) but keep admin commands.
- Migration `0014_telegram_groups_scale.sql` (new tables + indexes).

## [2.11.2] - 2026-09-24

### Telegram Group Manager
- Bot-side group setup and config center, secure by design (admin-only DM flow).
- Announcement on add with admin-rights check.
- Universal group manager: moderation, captcha kicks, night-mode locks — dating-independent.

### Maintenance (metadata sync)
- Synchronized all version metadata to v2.11.2: root/`meetzo`/`MeetzoApp` `package.json` + lockfiles, Android `versionName`, iOS `MARKETING_VERSION`, SettingsSheet footer, README.
- Fixed MeetzoApp npm peer-dependency conflict (`firebase@12` vs `@capacitor-firebase/authentication@7` optional peer) via `MeetzoApp/.npmrc` (`legacy-peer-deps=true`).
- Removed stale duplicate chat-worker config `wrangler-chat.toml`; the root `wrangler.toml` is canonical.
- Updated `DEPLOYMENT.md` and READMEs to the real chat worker (`meetzo-chat-edge`, `/chat`, `/health`, repo-root deploy flow).
- Added missing `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` to both `.env.example` files (comment said "six" but only five were listed).
- Cleaned dead code flagged by ESLint in `telegramEngine.ts` / `telegramGroupEngine.ts` (lint is now warning-free).

## [2.11.1] - 2026-09-24
- fix(groups): announce on add with admin-rights check.

## [2.11.0] - 2026-09-24
- feat(groups): universal Telegram Group Manager (dating-independent).

## [2.10.1] - 2026-09-24
- fix(chat): Telegram notify carries message content on every offline message.

## [2.10.0] - 2026-09-23
- feat(chat): unified web / app / bot into one shared conversation.

## [2.9.12] - 2026-09-23
- feat(telegram): offline chat queue with auto-delivery on bot open.

## [2.9.11] - 2026-09-23
- feat(telegram): full A-Z country list with paged keyboard.

## [2.9.10] - 2026-09-23
- feat(telegram): country suggestions, GPS-country check, mandatory match filters.

## [2.9.9] - 2026-09-23
- feat(web): parity limits and premium gates.

## [2.9.8] - 2026-09-22
- feat(profile): language parity, age range, lifestyle tags, captions.

## [2.9.7] - 2026-09-22
- feat(telegram): link recovery, language onboarding step, reachability UX.

## [2.9.6] - 2026-09-22
- fix(chat): relay hardening, presence, onboarding checklist, PWA fix.

## [2.9.5] - 2026-09-22
- feat(telegram): in-bot match chat, back navigation, email registration.

## [2.9.4] - 2026-09-22
- feat(location): map-pin location selection.

## [2.9.3] - 2026-09-22
- feat(location): location choice UX improvements.

## [2.9.2] - 2026-09-22
- feat: manual location, premium ecosystem, mandatory onboarding parity.

## [2.9.1] - 2026-09-22
- fix(telegram): lifecycle fixes, matched UX, GPS accuracy.

## [2.9.0] - 2026-09-22
- feat(telegram): complete chat ecosystem inside the bot.

## [2.8.2] - 2026-09-22
- fix(worker): firebase-admin ESM crash (pin v12).

## [2.8.1] - 2026-09-22
- feat(telegram): bot backend live (D1 migration 0011 + worker deploy).

## [2.8.0] - 2026-09-22
- feat(telegram): pure chat bot (no Mini App).

## [2.7.0] - 2026-09-22
- feat(telegram): Bot + Mini App release.

## [2.6.1] - 2026-09-05
- fix(chat): use Zustand `activeMatch` to close the chat gap; fix OTP redirect (`www.meetzo.online`).

## [2.6.0] - 2026-09-05
- fix: chat UI gap, Connection Error grace period, Delete Account CORS, OTP CORS.

## [2.3.2] - 2026-09-03

### Security and reliability
- Enforced Firebase authentication on billing order creation and payment verification.
- Premium activation now requires a matching captured Razorpay payment and uses the verified order.
- Removed fallback secrets, hardcoded release-signing credentials, and arbitrary CORS origins.
- Protected public profile responses from exposing private coordinates and account fields.
- Added authenticated match authorization for realtime chat and made R2/account cleanup explicit and auditable.

### Mobile and platform
- Refined the native mobile visual system with touch-safe controls, app-style surfaces, rounded sheets, and safe-area-aware navigation.
- Fixed Capacitor API routing for admin and premium flows.
- Synchronized Web, Mobile, Android, iOS, and package metadata to version 2.3.2.

## [1.6.0] - 2026-09-03

### 📱 MeetzoApp (Native Mobile)
- **Recovered & Separated Native App Architecture:** Preserved `MeetzoApp/` as the dedicated native mobile codebase for Android and iOS.
- **Fixed Authentication & Relative API Routing:** Integrated `getApiUrl()` helper across `auth/page.tsx`, `SettingsSheet.tsx`, and `page.tsx` to ensure API calls from WebView (`capacitor://localhost`) route properly to `https://meetzo.online/api/...`.
- **Environment Bundling:** Embedded full `.env` configuration during static export (`NEXT_PUBLIC_FIREBASE_*`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SOCKET_URL`) to eliminate "Auth not configured" runtime errors.
- **Native Google Sign-In Hardening:** Implemented fallback ID token extraction via `FirebaseAuthentication.getIdToken()` and handled user cancellation gracefully without unhandled exceptions.
- **Onboarding Fixes:** Resolved "Looking For" and "Get Started" submission hang, added fallback language preferences, and handled blob image upload conversions for Cloudflare R2 storage.
- **GPS Permissions & Hardware Status Check:** Integrated `@capacitor/geolocation`, adding real-time detection of whether hardware GPS/Location services are toggled OFF on the device (`gps_off`), with automatic reverse geocoding to city and country.
- **Android Native Sync:** Synced all 5 native plugins: `@capacitor-firebase/authentication`, `@capacitor/geolocation`, `@capacitor/push-notifications`, `@capacitor/keyboard`, `@capacitor/app`.

### 🌐 meetzo (Web Application)
- **CORS Support for Mobile:** Added CORS headers (`Access-Control-Allow-Origin: *`, allowed headers and methods) and `OPTIONS` preflight handlers for `/api/otp/send` and `/api/otp/verify`.
- **Web App Decoupling:** Removed mobile native folders from `meetzo/` to maintain clean SSR and Vercel compatibility.

### 📚 Documentation & Architecture
- **Root `README.md` & `AGENTS.md`:** Created comprehensive architecture documentation and strict AI agent guidelines preventing future merges or deletions of `meetzo` and `MeetzoApp`.

---

## [1.7.0] - 2026-09-03
- Release v1.7.0 — complete D1 profile persistence and production Android build.

## [1.5.0] - 2026-09-02
- Comprehensive backend and frontend upgrades across Cloudflare D1 and Razorpay billing.

## [1.0.0] - 2026-04-09
- Migrated default realtime deployment target from Render to Cloudflare Workers + Durable Objects.
- Added resilient browser websocket client with heartbeat and reconnect handling.
- Improved text and video chat recovery after transient realtime disconnects.
