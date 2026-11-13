# Meetzo matching — the mutual-intent ranker

Who you see, in what order, and why. Code: `meetzo-server/src/server/matchRank.ts`
(scoring), `meetzo-server/src/server/stats.ts` (the input table), `api.ts →
buildRankedPool()` (retrieval and the two handlers). Behaviour contract:
`npm run test:match-rank`.

## What it replaced

```sql
ORDER BY p.boost_active DESC, p.last_seen_at DESC
```

That is a two-key sort on *payment* and *refresh timestamp*. It cannot answer
the only question that decides whether a swipe is worth taking — "is this person
likely to like me back" — and at any real scale it produces a deck of whoever
last opened the app, plus whoever paid. Every match rate metric was downstream
of luck.

## The model

For viewer *v* and candidate *c*:

```
mutual(v, c) = P(v swipes right on c) × P(c swipes right on v)
score        = mutual × boost × liked-me multiplier
final        = α · normalise(score) + (1 − α) · normalise(old ordering)
```

The product, not either factor, earns the slot. A profile that is admired but
never matches anyone scores low; an unremarkable profile that matches people who
look like *v* scores high. This is the shape every serious dating app ranks on,
and it is also the only shape that protects supply: the top of the pool gets
shown to the people it actually reciprocates with instead of to everyone.

### P(v → c) — will the viewer like this candidate

| Feature | Weight | Range | Notes |
|---|---|---|---|
| Age fit `1 − min(Δage,20)/20` | 1.1 | 0–1 | |
| Candidate's own stated range includes the viewer | 0.7 | 0.1–1 | two-sided intent: someone who only wants 18–22 is a poor pick for a 30-year-old viewer even if the viewer wants them |
| Distance `exp(−km / 200)` | 1.3 | 0–1 | haversine; unknown coordinates → 0.35, never 0 |
| Photo count `min(n,5)/5` | 0.9 | 0–1 | |
| Profile completeness (8 checks) | 0.8 | 0–1 | bio ≥20 chars, occupation, education, city, height, ≥3 interests, ≥1 photo, verified |
| Interest overlap (Jaccard) | 0.7 | 0–1 | |
| Lifestyle alignment | 0.5 | 0–1 | smoking, drinking, exercise, diet, chronotype, kids, politics, religion — only fields where **both** answered; `any`/`none` skipped, otherwise two empty profiles look perfectly compatible |
| Verified | 0.4 | 0/1 | |
| Recency `exp(−hours / 72)` | 0.9 | 0–1 | |
| Newness `exp(−days / 14)` | 0.5 | 0–1 | cold-start exposure: a three-day-old account gets seen before it can be judged |
| Band affinity `1 − |band_v − band_c| / 4` | 0.6 | 0–1 | assortative matching |
| Candidate desirability | 0.5 | 0–1 | deliberately weak; see the corrections |

### P(c → v) — will this candidate like the viewer

| Feature | Weight | Notes |
|---|---|---|
| Their generosity (`like_rate`: how often they like *anyone*) | 1.4 | the strongest single predictor |
| The viewer's demonstrated desirability | 1.2 | |
| The viewer's completeness | 0.8 | people do not like empty profiles |
| Their activity recency | 0.6 | |
| **Retention** (`retention_rate`: P(a match they were part of survived) | 0.8 | a person whose conversations keep ending in an unmatch is a worse bet even when they like you |
| **Band gap** | **−1.6** | the correction: four bands apart is a heavy penalty |
| **Popularity prior** | multiplier, clamped 0.4–2.5 | global mean desirability ÷ their desirability |

Weights are hand-set priors, not fitted values. They are chosen so that no
single feature can dominate and so the logit stays inside a sane range
(`sigmoid` is clamped at ±12). The weekly re-fit is what turns them into
estimates; until then `test:match-rank` is what keeps them honest.

## The two corrections that matter most

**Assortative matching (band gap).** Without it, a like-rate model converges on
"show the five most-liked profiles to every user". Those five get an
unmanageable inbox, the other 90% of the pool is never seen, swipes feel
pointless, and supply collapses — the most common failure mode in this industry
and the one that kills small apps fastest. Each profile is placed in a
desirability quintile from its own *received* likes, and pairs several bands
apart are penalised in P(c → v).

**Popularity prior.** A hub's score is multiplied by `mean / their
desirability`, clamped. Popular profiles are discounted for everyone rather
than promoted for everyone. The clamp is what stops one enthusiastic fan from
making a profile invisible.

## The data floor (α)

```
α = clamp(totalSwipes / (30 × candidatesInPool), 0, 1)
```

Thirty swipes per profile in the pool is the point at which the smoothed
statistics stop being noise. Below it the score is blended toward the old
boost+recency ordering, continuously. Consequences:

- Today's 6-account pool sits at α ≈ 0.02: the deck behaves as it did before, and the model is not asked to invent preferences from three swipes.
- Nothing has to be flipped on later, and no deploy can silently make the deck worse than the ordering it replaced.
- `X-Discover-Rank: alpha=0.017;pool=6` is returned on `/api/discover` and `/api/discover/daily-picks`, so this is observable from outside without a token.

## Slot contract

Applied after scoring, in this order, because these are product promises rather
than preferences:

1. **Pinned:** profiles that liked the viewer and have not been answered. Super
   likes first, then likes. A like already on the record is the only guaranteed
   match available, and burying it behind a score wastes the signal the user
   actually cares about. Likes the viewer has already swiped on are excluded —
   otherwise last week's like sits at the top of the deck forever.
2. **Reserved boost slots:** up to 3 boosted profiles take positions inside the
   first six, taken in rank order so the multiplier still decides which boost
   wins. Boost also carries a 1.8× score multiplier, so a boosted profile with
   genuinely bad odds does not own the deck.
3. **Everything else** by final score.

`/api/discover` and `/api/discover/daily-picks` share this code path, so the
deck and the daily slate can no longer disagree about who should be first.
Daily picks also gained the distance bound it never applied: it built its SQL
from the same filters but skipped the `maxDistanceKm` check in JS, so a viewer
with a distance limit got picks from anywhere on the planet.

## Diversity re-ranking (MMR)

The score answers "how likely is this to work out". It says nothing about
whether the *next* card is a different person: a pool of thirty profiles with
the same city, the same age and the same three interests scores thirty
near-identical cards, and the user reads that as one profile shown thirty
times — the fastest way to make a deck feel broken.

So the ranked list goes through a Maximal Marginal Relevance pass before the
boost slots are handed out. Each pick maximises

```
MMR(c) = λ · relevance(c) − (1 − λ) · max similarity(c, already picked)
```

`λ = 0.75` (`MMR_LAMBDA`), so relevance still wins: the diversity term can only
overturn a relevance gap of about a third of the pool's own spread. A clearly
better profile is never displaced by a clone of the card above it.

| Similarity component | Weight | Notes |
|---|---|---|
| Interest overlap (Jaccard) | 0.45 | the strongest "same kind of person" signal |
| Age closeness | 0.20 | `1 − min(Δage,20)/20` |
| Same city / location | 0.20 | |
| Lifestyle agreement | 0.15 | only fields where **both** answered; `any`/`none` skipped, as everywhere else |

The similarity term is the **worst** match against the set already on screen,
not the average: one card that is a near-copy of something above it is enough
to make the next one feel repetitive.

Three properties the pass keeps:

- **It never runs without evidence.** With `α = 0` the pool has no signal and
  the deck is the old ordering, exactly; re-ranking that would be an opinion
  nobody has expressed. The pass is skipped entirely at `α = 0`.
- **It never moves a pinned like.** The pinned block is product, not
  preference, and is taken out before the pass runs.
- **It is deterministic and bounded.** Ties keep their score order, so two
  identical calls produce the same list and pagination stays consistent. The
  pass only considers the first `MMR_WINDOW` (60) rows and is quadratic in
  that, because the deck is rebuilt on every load; the tail keeps its score
  order.

`npm run test:match-rank` covers it: a pool of near clones does not open with
two of the same type, the strongest card stays on top, nobody is dropped from
the deck, a cold pool is not diversified, and a pinned like is never displaced.

## profile_stats

Derived, disposable, rebuildable: `npm run stats:recompute`, and the API also runs
it on its own — once at boot, then hourly, from the maintenance tick in
`observe.ts`. Fire-and-forget in both cases: a failed rebuild degrades the deck to
neutral priors, it does not take the API down. The hourly refresh is what keeps the
scores honest on a box that is never restarted; with a boot-only rebuild, a
long-lived deployment ranks against the statistics of its last deploy.

| Column | Meaning |
|---|---|
| `inbound_likes` / `inbound_passes` | decisions made *about* this profile |
| `outbound_likes` / `outbound_passes` | decisions this profile made |
| `super_likes_received`, `matches`, `replies_sent`, `profile_views` | secondary signals for the re-fit |
| `inbound_unmatches` / `outbound_unmatches` | matches that ended, from either side |
| `like_rate` | P(likes whoever they see) — generosity, smoothed |
| `accept_rate` | P(their like became a match) — selectivity, smoothed |
| `retention_rate` | P(a match they were part of survived) — do conversations stick, smoothed |
| `desirability` | P(others like them) — smoothed |
| `band` | desirability quintile among profiles with evidence, by mid-rank percentile so ties share a band; **2** when there is none |
| `popularity_prior` | clamped `mean / desirability` |

All rates are Laplace-smoothed with a pseudo-count of 3 toward 0.5. A profile
with two swipes is therefore never 0% or 100% anything; evidence has to
accumulate before it moves a rank. Likes are counted as **distinct pairs**
across `swipes` and `likes` — the same like written by the deck and by the
Activity queue must count once, or the queue would double-weight itself.

Profiles with no gender, age or coordinates — accounts that finished Google
sign-in and never completed onboarding — are scored, not skipped, and every
missing feature falls back to a neutral value. A NaN in this code path would
silently reorder the whole deck, which is why `test:match-rank` asserts it.

## Metrics that decide whether this worked

| Metric | Why it is the one |
|---|---|
| **Time to first match** | the real retention driver; a new user who never matches churns inside 48 hours regardless of how good the deck looks |
| **Match rate per swipe** | direct measure of whether P(c → v) is estimating anything |
| **Deck share of the top decile** | the anti-hub check; if one profile is in everyone's top ten, the corrections are not holding |
| **Conversations with ≥1 reply within 24h** | matches that are not opened are a false success |
| **Day-1 and day-7 retention of new accounts** | whether the newness exposure is doing its job |

## Deliberately not built yet

- **Weekly re-fit of the weights.** The numbers above are priors. Once a few
  thousand swipes exist, fit them by logistic regression on `(v, c) → like`
  pairs and store the weights in a table so they can be rolled back.
- **Bandit exploration** (Thompson sampling over uncertain profiles). The
  newness decay is a blunt version; a real exposure budget is the next step and
  matters most at launch scale, not at six accounts.
- **Implicit feedback.** Partly built. The unmatch rate now scores: it is a
  stronger label than a like, and unmatching used to delete the match row and
  with it the only evidence that the pair had ended, so the label did not
  exist. `unmatch_events` keeps it (the pair and the timestamp — no content,
  no reason), `profile_stats` folds it into `retention_rate`, and the ranker
  reads that with weight 0.8 in P(the candidate likes the viewer). Still
  unused: `profile_views` and reply latency. As of 2.24.0 `events` is collected
  too — `swipe` (with the outcome), `deck_empty` with the query that starved the
  deck, checkout steps — from both clients, so the table now fills; nothing
  scores on it yet.
- **Diversity re-ranking (MMR).** Built — see "Diversity re-ranking" above.
- **Stable matching for the daily slate.** Gale–Shapley over the same scores
  would make the slate mutually consistent instead of independently ranked.

## On "addictive" mechanics

The mechanisms that actually create compulsion are variable-ratio reward
(unpredictable "someone liked you" hits), manufactured scarcity (offers that
expire), streaks, and push-triggered return loops. They work, and they are
standard practice. They are also where Play and App Store policy scrutiny,
regulator attention, and user trust all land — and this app's own copy promises
straight answers about billing and notifications.

The aggressive lever this ranker pulls instead is **reciprocity speed**: real
likes surfaced immediately, matched conversations opened within a day, and a
deck that stops wasting swipes. That is compulsion earned by results rather
than engineered by fake scarcity, and it is the version that survives a review.
