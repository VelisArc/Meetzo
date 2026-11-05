-- Per-profile interaction statistics for the mutual-intent ranker.
--
-- Discovery used to order the deck by `boost_active DESC, last_seen_at DESC`:
-- paid boosts first, then whoever refreshed last. That answers "who is recent"
-- and nothing about "who would like me back", which is the only question a
-- dating deck should be answering. The ranker in matchRank.ts scores every
-- candidate on P(viewer likes target) x P(target likes viewer), and those two
-- probabilities need aggregate counts per profile rather than raw event rows,
-- because the deck is built under a request-time budget.
--
-- Everything here is derived from swipes / likes / matches / profile_views and
-- can be rebuilt at any time with `npm run stats:recompute` — which is why the
-- table holds no original user content and no personal data beyond counters.
--
-- Rates are Laplace-smoothed with a pseudo-count of 3, so a profile with two
-- swipes does not become "0% or 100% desirable" on noise: the prior of 0.5
-- dominates until evidence accumulates. `band` and `popularity_prior` exist to
-- stop the failure mode where a handful of highly-liked profiles are shown to
-- every single user while the rest of the pool never appears in anyone's deck.
CREATE TABLE IF NOT EXISTS profile_stats (
  uid                     TEXT PRIMARY KEY,
  inbound_likes           INTEGER NOT NULL DEFAULT 0,
  inbound_passes          INTEGER NOT NULL DEFAULT 0,
  outbound_likes          INTEGER NOT NULL DEFAULT 0,
  outbound_passes         INTEGER NOT NULL DEFAULT 0,
  super_likes_received    INTEGER NOT NULL DEFAULT 0,
  matches                 INTEGER NOT NULL DEFAULT 0,
  replies_sent            INTEGER NOT NULL DEFAULT 0,
  profile_views           INTEGER NOT NULL DEFAULT 0,
  -- P(this person likes whoever they see) — generosity, not attractiveness.
  like_rate               REAL    NOT NULL DEFAULT 0.5,
  -- P(their like turned into a match) — how selective their picks are.
  accept_rate             REAL    NOT NULL DEFAULT 0.5,
  -- P(others like this person) — desirability, smoothed.
  desirability            REAL    NOT NULL DEFAULT 0.5,
  -- Quintile of desirability across the active pool, 0 (lowest) to 4 (highest).
  -- Profiles with no inbound evidence sit in the middle band rather than at
  -- either edge, so a brand-new account is neither buried nor over-promoted.
  band                    INTEGER NOT NULL DEFAULT 2,
  -- global mean desirability / their desirability, clamped. Multiplied into the
  -- rank so a hub cannot occupy every other viewer's deck.
  popularity_prior        REAL    NOT NULL DEFAULT 1.0,
  last_activity_at        TEXT,
  updated_at              TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_stats_band ON profile_stats(band);
