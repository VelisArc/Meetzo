import { parseDbTimestamp } from "../shared/common.js";
import type { ProfileStats } from "./stats.js";

/**
 * A boost is only "on" while its paid window is open. `boost_active` used to be
 * the whole truth, so a 24-hour pack kept its 1.8x multiplier and reserved
 * slots forever — the flag was never cleared once the expiry passed.
 */
export function boostIsActive(row: Record<string, unknown> | Record<string, any>, nowMs = Date.now()): boolean {
  if (Number(row.boost_active) !== 1) return false;
  const expiresAt = parseDbTimestamp(row.boost_expires_at);
  if (!Number.isFinite(expiresAt)) return true; // legacy row with no expiry
  return expiresAt > nowMs;
}

// ---------------------------------------------------------------------------
// Mutual-intent ranking for discovery.
//
// The deck used to be ordered by `boost_active DESC, last_seen_at DESC`. That
// answers "who paid" and "who refreshed last"; the question a dating deck has
// to answer is "who is likely to like me back", because a swipe on someone who
// will never swipe right is pure loss — no match, no conversation, no reason to
// come back. So every candidate is scored on
//
//     score = P(viewer likes target) x P(target likes viewer)
//
// and the product, not either factor alone, is what earns a slot. A beautiful
// profile that never matches anyone scores low; an average profile that matches
// people who look like the viewer scores high.
//
// Two deliberate design choices:
//
//  * **Assortative matching + popularity prior.** A plain like-rate model puts
//    the five most-liked profiles in front of every single user, and the other
//    90% of the pool is never seen — the most common failure in this industry
//    and the fastest way to kill supply. Band affinity and the clamped
//    popularity prior push each viewer toward people whose demonstrated
//    desirability sits near their own.
//  * **A data floor.** With a handful of swipes the statistics are noise, so
//    the model blends toward today's recency ordering instead of pretending to
//    have learned something. The blend is continuous, so nothing has to be
//    flipped on later and nothing silently degrades when the pool is small.
//
// Weights are hand-set priors, not fitted values, and they are documented per
// line below. `npm run test:match-rank` pins the behaviour that matters; the
// weekly re-fit is the point at which these numbers become estimates instead of
// opinions.
// ---------------------------------------------------------------------------

/** Haversine decay length: 200 km still counts, 1,200 km barely does. */
const DISTANCE_LAMBDA_KM = 200;
/** Recency decay: an hour-old profile is worth ~1, a month-old one ~0. */
const RECENCY_HALF_LIFE_HOURS = 72;
/** New accounts keep an exposure boost for this many days (cold start). */
const NEWNESS_HALF_LIFE_DAYS = 14;
/** Swipes per profile in the pool at which the model stops being blended down. */
const FLOOR_SWIPES_PER_PROFILE = 30;
/** Paid boost multiplier on the final score, on top of its reserved slots. */
const BOOST_MULTIPLIER = 1.8;
/** Boosted profiles get reserved slots inside the first N results. */
const BOOST_SLOT_WINDOW = 6;
const BOOST_MAX_SLOTS = 3;
/** One paid Spotlight placement is reserved in the first ten unpinned cards. */
const SPOTLIGHT_SLOT_WINDOW = 10;
const SPOTLIGHT_MAX_SLOTS = 1;
const SPOTLIGHT_MULTIPLIER = 1.35;
/** Liked-me profiles are pinned; the multiplier only breaks ties inside the pin. */
const LIKED_ME_MULTIPLIER = 2.5;
const SUPER_LIKED_ME_MULTIPLIER = 3.5;
/** Neutral value for a feature that cannot be computed (missing data). */
const NEUTRAL = 0.35;
/**
 * Diversity weight for the MMR pass: 1 keeps the pure score order, 0 would
 * ignore relevance entirely and just spread the pool out.
 */
const MMR_LAMBDA = 0.75;
/**
 * How many rows at the head of the list are re-ranked.
 *
 * MMR is quadratic in the number of rows it considers, and the deck is built on
 * every swipe-free page load, so it runs on the head of the pool only. The
 * tail keeps its score order, which also keeps pagination stable: a profile
 * that is merely far down the list is not pushed around by a row the user
 * will not reach yet.
 */
const MMR_WINDOW = 60;

export interface ViewerProfile {
  uid: string;
  age: number | null;
  latitude: number | null;
  longitude: number | null;
  bio: string;
  occupation: string;
  education: string;
  city: string;
  height: number | null;
  interests: string[];
  photos: unknown[];
  verified: string;
  smoking: string;
  drinking: string;
  exercise: string;
  diet: string;
  chronotype: string;
  kids: string;
  politics: string;
  religion: string;
  /** Published prompt answers are an optional cold-start fit signal. */
  profileAnswers?: Array<{ promptId: string; answer: string; weight?: number }>;
}

export interface RankCandidate {
  /** Raw `profiles` row — snake_case, exactly as the discover query returns it. */
  row: Record<string, unknown>;
  stats: ProfileStats | null;
}

export interface RankInput {
  viewer: ViewerProfile;
  viewerStats: ProfileStats | null;
  candidates: RankCandidate[];
  /** Uids that liked the viewer and have not been answered yet. */
  likedMe: Set<string>;
  superLikedMe: Set<string>;
  /** Total inbound swipe events across the pool — drives the data floor. */
  poolSwipes: number;
  /** One explicit, reversible piece of feedback per profile. It adjusts rank
   * weakly after the cold-start blend; it never changes matching eligibility. */
  feedback?: Map<string, "useful" | "not_useful">;
  nowMs?: number;
}

export interface RankedCandidate {
  uid: string;
  row: Record<string, unknown>;
  score: number;
  /** The pre-blend mutual-intent probability, kept for logging and debugging. */
  mutual: number;
  pinned: "liked-me" | "super-liked-me" | null;
  boosted: boolean;
  spotlighted?: boolean;
}

// -------------------------------------------------------------------------
// Small helpers. Every one of them has to tolerate NULL: the pool contains
// accounts that never finished onboarding, and a NaN here would silently
// reorder the whole deck.
// -------------------------------------------------------------------------

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const str = (v: unknown): string =>
  typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v);

const parseArray = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map((x) => String(x));
  const raw = str(v);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return raw.split(",").map((x) => x.trim()).filter(Boolean);
  }
};

const hoursSince = (iso: string, nowMs: number): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, (nowMs - t) / 3_600_000) : null;
};

const haversine = (aLat: number, aLon: number, bLat: number, bLon: number): number => {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Maps [0,1] onto [-1,1] so a neutral feature contributes nothing to the logit. */
const centre = (v: number) => clamp01(v) * 2 - 1;
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.min(12, Math.max(-12, z))));

/** 0 when either side is unknown: missing data must not be punished as dislike. */
const jaccard = (a: string[], b: string[]): number => {
  if (!a.length || !b.length) return 0;
  const setB = new Set(b.map((x) => x.toLowerCase()));
  const setA = new Set(a.map((x) => x.toLowerCase()));
  const union = new Set([...setA, ...setB]);
  let shared = 0;
  for (const item of setA) if (setB.has(item)) shared++;
  return union.size ? shared / union.size : 0;
};

const PROMPT_STOP_WORDS = new Set([
  "about", "after", "again", "also", "and", "are", "because", "been", "but", "can",
  "could", "did", "does", "for", "from", "have", "her", "here", "his", "how", "into",
  "just", "like", "more", "most", "not", "our", "out", "over", "she", "some", "than",
  "that", "the", "their", "them", "then", "there", "they", "this", "those", "through",
  "too", "very", "was", "were", "what", "when", "where", "which", "who", "with", "would",
  "you", "your",
]);

/**
 * Compares answers only when both members answered the same prompt. Token
 * overlap is a small, explainable fit hint; it is deliberately not presented
 * as AI or as a personality diagnosis, and missing answers stay neutral.
 */
const promptAnswerAlignment = (viewer: ViewerProfile, target: Record<string, unknown>): number => {
  const own = viewer.profileAnswers || [];
  const theirs = Array.isArray(target._profile_prompt_answers)
    ? target._profile_prompt_answers as Array<{ promptId?: unknown; answer?: unknown; weight?: unknown }>
    : [];
  if (!own.length || !theirs.length) return 0.5;
  const byPrompt = new Map(theirs.map((answer) => [String(answer.promptId || ""), answer]));
  const common = own.flatMap((answer) => {
    const other = byPrompt.get(answer.promptId);
    if (!other || typeof other.answer !== "string") return [];
    const tokens = (value: string) => [...new Set(value.normalize("NFKC").toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])]
      .filter((token) => !PROMPT_STOP_WORDS.has(token));
    return [{ a: tokens(answer.answer), b: tokens(other.answer), weight: Math.max(1, Math.min(10, Number(answer.weight || other.weight || 5))) }];
  });
  if (!common.length) return 0.5;
  const totalWeight = common.reduce((sum, item) => sum + item.weight, 0);
  const overlap = common.reduce((sum, item) => sum + item.weight * jaccard(item.a, item.b), 0) / totalWeight;
  return 0.35 + overlap * 0.65;
};

const LIFESTYLE_FIELDS = [
  "smoking", "drinking", "exercise", "diet", "chronotype", "kids", "politics", "religion",
] as const;

/**
 * Agreement on stated lifestyle answers, in [-1,1].
 *
 * Only fields where *both* people said something count, and "any"/"none" is
 * skipped — otherwise two empty profiles would look perfectly compatible, which
 * is the opposite of what an empty profile means.
 */
const lifestyleAlignment = (viewer: ViewerProfile, target: Record<string, unknown>): number => {
  let compared = 0;
  let agreed = 0;
  for (const field of LIFESTYLE_FIELDS) {
    const a = viewer[field].toLowerCase();
    const b = str(target[field]).toLowerCase();
    if (!a || !b) continue;
    if (a === "any" || a === "none" || b === "any" || b === "none") continue;
    compared++;
    if (a === b) agreed++;
  }
  return compared ? (agreed / compared) * 2 - 1 : 0;
};

/** Fraction of the fields that make a profile worth showing, in [0,1]. */
const completenessOfRow = (p: Record<string, unknown>): number => {
  const checks = [
    str(p.bio).length >= 20,
    !!str(p.occupation),
    !!str(p.education),
    !!str(p.city) || !!str(p.location),
    num(p.height) !== null,
    parseArray(p.interests).length >= 3,
    parseArray(p.photos).length >= 1,
    str(p.verified) === "verified",
  ];
  return checks.filter(Boolean).length / checks.length;
};

const completenessOfViewer = (v: ViewerProfile): number => {
  const checks = [
    v.bio.length >= 20,
    !!v.occupation,
    !!v.education,
    !!v.city,
    v.height !== null,
    v.interests.length >= 3,
    v.photos.length >= 1,
    v.verified === "verified",
  ];
  return checks.filter(Boolean).length / checks.length;
};

const photoCountOfRow = (p: Record<string, unknown>): number => parseArray(p.photos).length;

/** Recency in [0,1] with an exponential decay; unknown last-seen is neutral-low. */
const recency = (iso: string, nowMs: number): number => {
  const hours = hoursSince(iso, nowMs);
  return hours === null ? NEUTRAL : Math.exp(-hours / RECENCY_HALF_LIFE_HOURS);
};

/** New accounts keep a decaying exposure boost so the pool can actually grow. */
const newness = (iso: string, nowMs: number): number => {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return 0.2;
  const days = Math.max(0, (nowMs - ms) / 86_400_000);
  return Math.exp(-days / NEWNESS_HALF_LIFE_DAYS);
};

const ageFit = (viewer: ViewerProfile, target: Record<string, unknown>): number => {
  if (viewer.age === null) return NEUTRAL;
  const other = num(target.age);
  if (other === null) return NEUTRAL;
  return clamp01(1 - Math.min(Math.abs(viewer.age - other), 20) / 20);
};

/** Does the *candidate's* stated range include the viewer? Two-sided intent. */
const withinTargetAgeRange = (viewer: ViewerProfile, target: Record<string, unknown>): number => {
  const min = num(target.age_min);
  const max = num(target.age_max);
  if (min === null || max === null || viewer.age === null) return 0.5;
  return viewer.age >= min && viewer.age <= max ? 1 : 0.1;
};

const distanceFit = (viewer: ViewerProfile, target: Record<string, unknown>): number => {
  const tLat = num(target.latitude);
  const tLon = num(target.longitude);
  if (viewer.latitude === null || viewer.longitude === null || tLat === null || tLon === null) {
    return NEUTRAL;
  }
  return clamp01(Math.exp(-haversine(viewer.latitude, viewer.longitude, tLat, tLon) / DISTANCE_LAMBDA_KM));
};

/** Same-band pairs fit best; four bands apart is close to no affinity. */
const bandAffinity = (viewerBand: number, targetBand: number): number =>
  clamp01(1 - Math.abs(viewerBand - targetBand) / 4);

/**
 * The band a viewer is scored from.
 *
 * Their own demonstrated desirability when the pool has said anything about
 * them; the middle band when it has not. A brand-new account therefore gets
 * shown to middle-band people, which is what gives it real odds and keeps the
 * top of the pool from being consumed by accounts with no history.
 */
const viewerBandOf = (stats: ProfileStats | null): number => {
  const hasEvidence = Boolean(stats && stats.inboundLikes + stats.inboundPasses > 0);
  return hasEvidence ? stats!.band : 2;
};

// -------------------------------------------------------------------------
// The two probabilities.
// -------------------------------------------------------------------------

/**
 * P(the viewer swipes right on this candidate).
 *
 * Fit features dominate: age, distance, photos, and how complete the profile
 * is. `bandAffinity` and `targetDesirability` are here because people do reach
 * a little above their own demonstrated desirability — but weakly, so the model
 * cannot collapse into "show everyone the top of the list".
 */
function probabilityViewerLikesTarget(
  viewer: ViewerProfile,
  viewerBand: number,
  target: Record<string, unknown>,
  targetStats: ProfileStats | null,
  nowMs: number,
): number {
  const features: Array<[number, number]> = [
    [1.1, ageFit(viewer, target)],
    [0.7, withinTargetAgeRange(viewer, target)],
    [1.3, distanceFit(viewer, target)],
    [0.9, clamp01(Math.min(5, photoCountOfRow(target)) / 5)],
    [0.8, completenessOfRow(target)],
    [0.7, jaccard(viewer.interests, parseArray(target.interests))],
    [0.5, (lifestyleAlignment(viewer, target) + 1) / 2],
    [0.45, promptAnswerAlignment(viewer, target)],
    [0.4, str(target.verified) === "verified" ? 1 : 0],
    [0.9, recency(str(target.last_seen_at), nowMs)],
    [0.5, newness(str(target.created_at), nowMs)],
    [0.6, bandAffinity(viewerBand, targetStats?.band ?? 2)],
    [0.5, clamp01(targetStats?.desirability ?? 0.5)],
  ];

  let z = -0.2;
  for (const [weight, value] of features) z += weight * centre(value);
  return sigmoid(z);
}

/**
 * P(this candidate swipes right on the viewer).
 *
 * Their generosity (`like_rate`, how often they like anyone at all) and the
 * viewer's own demonstrated desirability carry it, then three corrections:
 *
 *  * **Band gap** — assortative matching. Someone whose likes are accepted by
 *    the top quintile is measurably less likely to like someone two bands
 *    below; without this term the ranker hands the whole deck to five profiles.
 *  * **Popularity prior** — a clamped global-mean / their-desirability factor,
 *    so an extremely popular profile is discounted for everyone rather than
 *    promoted for everyone.
 *  * **Retention** — P(a match they were part of survived). A person whose
 *    conversations keep ending in an unmatch is a worse bet even when they
 *    like you, and unmatching used to delete the match row along with the
 *    only evidence that it had ended, so this signal did not exist.
 */
function probabilityTargetLikesViewer(
  viewer: ViewerProfile,
  target: Record<string, unknown>,
  viewerStats: ProfileStats | null,
  viewerBand: number,
  targetStats: ProfileStats | null,
  nowMs: number,
): number {
  const bandGap = Math.abs(viewerBand - (targetStats?.band ?? 2)) / 4;

  const features: Array<[number, number]> = [
    [1.4, clamp01(targetStats?.likeRate ?? 0.5)],
    [1.2, clamp01(viewerStats?.desirability ?? 0.5)],
    [0.8, completenessOfViewer(viewer)],
    [0.3, promptAnswerAlignment(viewer, target)],
    [0.6, recency(str(targetStats?.lastActivityAt ?? ""), nowMs)],
    [0.8, clamp01(targetStats?.retentionRate ?? 0.5)],
    [-1.6, bandGap],
  ];

  let z = -0.2;
  for (const [weight, value] of features) z += weight * centre(value);
  return clamp01(sigmoid(z) * (targetStats?.popularityPrior ?? 1));
}

// -------------------------------------------------------------------------
// Diversity re-ranking (MMR).
//
// The score answers "how likely is this to work out". It says nothing about
// whether the next card is a different person: a pool of thirty profiles with
// the same city, the same age and the same three interests scores thirty
// near-identical cards, and the user reads that as one profile shown thirty
// times — the fastest way to make a deck feel broken.
//
// Maximal Marginal Relevance fixes it by trading a little relevance for
// variety: each pick maximises
//
//     MMR(c) = λ · relevance(c) − (1 − λ) · max similarity(c, already picked)
//
// The similarity term is the *worst* match against the set already on screen,
// not the average: one card that is a near-copy of something shown above is
// enough to make the next one feel repetitive.
//
// Two properties matter more than the formula:
//!
//  * **Relevance still wins.** λ = 0.75 means the diversity term can only
//    overturn a relevance gap of about a third of the pool's spread, so a
//    genuinely better profile is never displaced by a clone.
//  * **Nothing is invented on a cold pool.** With α = 0 the model has no
//    evidence and the deck is the old ordering, exactly. Re-ranking that
//    would be an opinion the data does not support, so the pass is skipped
//    entirely.
// -------------------------------------------------------------------------

/** The attributes that make two profiles read as "the same kind of person". */
interface DiversitySignature {
  interests: string[];
  age: number | null;
  city: string;
  lifestyle: Map<string, string>;
}

const signatureOf = (row: Record<string, unknown>): DiversitySignature => ({
  interests: parseArray(row.interests).map((x) => x.toLowerCase()),
  age: num(row.age),
  city: str(row.city || row.location).toLowerCase(),
  lifestyle: new Map(LIFESTYLE_FIELDS.map((field) => [field, str(row[field]).toLowerCase()])),
});

/**
 * Agreement on stated lifestyle answers, in [0,1].
 *
 * Only fields where both people answered something count, and "any"/"none" is
 * skipped — the same rule the viewer's own lifestyle fit uses, for the same
 * reason: two empty profiles are not proof of compatibility.
 */
const lifestyleAgreement = (a: Map<string, string>, b: Map<string, string>): number => {
  let compared = 0;
  let agreed = 0;
  for (const field of LIFESTYLE_FIELDS) {
    const av = a.get(field) ?? "";
    const bv = b.get(field) ?? "";
    if (!av || !bv) continue;
    if (av === "any" || av === "none" || bv === "any" || bv === "none") continue;
    compared++;
    if (av === bv) agreed++;
  }
  return compared ? agreed / compared : 0;
};

/** How alike two candidates are, in [0,1]. */
export function candidateSimilarity(a: DiversitySignature, b: DiversitySignature): number {
  const interestSim = jaccard(a.interests, b.interests);
  const ageSim =
    a.age !== null && b.age !== null ? clamp01(1 - Math.min(Math.abs(a.age - b.age), 20) / 20) : 0;
  const citySim = a.city && b.city && a.city === b.city ? 1 : 0;
  const lifestyleSim = lifestyleAgreement(a.lifestyle, b.lifestyle);
  return clamp01(0.45 * interestSim + 0.2 * ageSim + 0.2 * citySim + 0.15 * lifestyleSim);
}

/**
 * Re-ranks the head of a scored list so the deck does not show one type of
 * person over and over.
 *
 * Deterministic: ties keep their score order, so two identical calls produce
 * the same list and pagination stays consistent.
 */
export function diversifyRanked(
  list: RankedCandidate[],
  lambda = MMR_LAMBDA,
  window = MMR_WINDOW,
): RankedCandidate[] {
  // Fewer than three cards cannot be a pattern, and a pure-relevance lambda
  // means "do not re-rank at all".
  if (list.length < 3 || lambda >= 1) return list;

  const head = list.slice(0, window);
  const tail = list.slice(window);

  // Relevance is normalised against the best row in the window, so the
  // diversity penalty is always measured against the pool's own spread: a
  // tight pool can be diversified aggressively, a pool with one clear winner
  // cannot.
  const maxScore = head.reduce((best, item) => Math.max(best, item.score), 0);
  if (!(maxScore > 0)) return list;
  const relevance = new Map(head.map((item) => [item.uid, item.score / maxScore]));

  const signatures = new Map(head.map((item) => [item.uid, signatureOf(item.row)]));

  const selected: RankedCandidate[] = [];
  const remaining = [...head];
  // Worst similarity against the rows already on screen.
  const worstSimilarity = new Map<string, number>();

  while (remaining.length) {
    let bestIndex = 0;
    let bestValue = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const value =
        lambda * (relevance.get(candidate.uid) ?? 0) -
        (1 - lambda) * (worstSimilarity.get(candidate.uid) ?? 0);
      // Strictly greater: a tie keeps the earlier (higher-scoring) row.
      if (value > bestValue) {
        bestValue = value;
        bestIndex = i;
      }
    }

    const chosen = remaining.splice(bestIndex, 1)[0];
    selected.push(chosen);

    const chosenSignature = signatures.get(chosen.uid);
    if (!chosenSignature) continue;
    for (const candidate of remaining) {
      const signature = signatures.get(candidate.uid);
      if (!signature) continue;
      const similarity = candidateSimilarity(chosenSignature, signature);
      const current = worstSimilarity.get(candidate.uid) ?? 0;
      if (similarity > current) worstSimilarity.set(candidate.uid, similarity);
    }
  }

  return [...selected, ...tail];
}

// -------------------------------------------------------------------------
// Public entry point.
// -------------------------------------------------------------------------

/**
 * Scores, blends, pins and reserves slots. Returns the full ranked list; the
 * caller slices it for pagination.
 */
export function rankCandidates(input: RankInput): RankedCandidate[] {
  const nowMs = input.nowMs ?? Date.now();
  const { viewer, viewerStats } = input;
  const viewerBand = viewerBandOf(viewerStats);
  const alpha = dataFloorAlpha(input.poolSwipes, input.candidates.length);

  const scored = input.candidates.map((candidate) => {
    const { row: target, stats } = candidate;
    const pViewerLikes = probabilityViewerLikesTarget(viewer, viewerBand, target, stats, nowMs);
    const pTargetLikes = probabilityTargetLikesViewer(viewer, target, viewerStats, viewerBand, stats, nowMs);
    const mutual = clamp01(pViewerLikes * pTargetLikes);

    const uid = String(target.uid ?? "");
    const boosted = boostIsActive(target, nowMs);
    const spotlighted = Number(target.spotlight_active ?? target._spotlighted) === 1 || target.spotlight_active === true || target._spotlighted === true;
    const pinned: RankedCandidate["pinned"] = input.superLikedMe.has(uid)
      ? "super-liked-me"
      : input.likedMe.has(uid) ? "liked-me" : null;

    let score = mutual;
    if (boosted) score *= BOOST_MULTIPLIER;
    if (spotlighted) score *= SPOTLIGHT_MULTIPLIER;
    if (pinned === "liked-me") score *= LIKED_ME_MULTIPLIER;
    if (pinned === "super-liked-me") score *= SUPER_LIKED_ME_MULTIPLIER;

    return { uid, row: target, mutual, score, pinned, boosted, spotlighted };
  });

  // Baseline = the ordering the deck had before this existed, normalised by
  // position so it can be blended with a probability on the same scale.
  const baselineOrdered = [...scored].sort((a, b) => {
    const boostDiff = (boostIsActive(b.row, nowMs) ? 1 : 0) - (boostIsActive(a.row, nowMs) ? 1 : 0);
    if (boostDiff !== 0) return boostDiff;
    return String(b.row.last_seen_at ?? "").localeCompare(String(a.row.last_seen_at ?? ""));
  });
  const baselineScore = new Map<string, number>();
  baselineOrdered.forEach((item, index) => {
    baselineScore.set(item.uid, 1 - index / Math.max(1, baselineOrdered.length - 1));
  });

  const byScore = scored
    .map((item) => ({
      ...item,
      score: (alpha * item.score + (1 - alpha) * (baselineScore.get(item.uid) ?? 0))
        * (input.feedback?.get(item.uid) === "useful" ? 1.1 : input.feedback?.get(item.uid) === "not_useful" ? 0.72 : 1),
    }))
    .sort((a, b) => (b.score - a.score) || (a.uid < b.uid ? -1 : 1));

  // Liked-me first: a swipe that is already answered is the only guaranteed
  // match in the deck, and hiding it behind a ranking score wastes the one
  // signal the user actually cares about.
  const pinnedList = byScore.filter((c) => c.pinned !== null);
  const rest = byScore.filter((c) => c.pinned === null);

  // Diversity re-ranking, but only once the model actually has evidence. With
  // α = 0 the deck is the old ordering, exactly, and rearranging it would be
  // an opinion no swipe has ever supported.
  const diversified = alpha > 0 ? diversifyRanked(rest) : rest;

  // A Spotlight gets one disclosed placement, then profile boosts use their
  // existing three reserved placements. A member cannot buy multiple cards in
  // one deck from a single paid window.
  const spotlightPool = diversified.filter((c) => c.spotlighted).slice(0, SPOTLIGHT_MAX_SLOTS);
  const spotlightUids = new Set(spotlightPool.map((c) => c.uid));
  const boostedPool = diversified.filter((c) => c.boosted && !spotlightUids.has(c.uid)).slice(0, BOOST_MAX_SLOTS);
  const boostedUids = new Set(boostedPool.map((c) => c.uid));
  const ordinary = diversified.filter((c) => !boostedUids.has(c.uid) && !spotlightUids.has(c.uid));

  const out: RankedCandidate[] = [...pinnedList];
  let spotlightIndex = 0;
  let boostIndex = 0;
  let ordinaryIndex = 0;
  while (spotlightIndex < spotlightPool.length || boostIndex < boostedPool.length || ordinaryIndex < ordinary.length) {
    const spotlightSlot = out.length < SPOTLIGHT_SLOT_WINDOW && spotlightIndex < spotlightPool.length;
    const boostSlot = out.length < BOOST_SLOT_WINDOW && boostIndex < boostedPool.length;
    if (spotlightSlot) out.push(spotlightPool[spotlightIndex++]);
    else if (boostSlot) out.push(boostedPool[boostIndex++]);
    else if (ordinaryIndex < ordinary.length) out.push(ordinary[ordinaryIndex++]);
    else if (boostIndex < boostedPool.length) out.push(boostedPool[boostIndex++]);
    else out.push(spotlightPool[spotlightIndex++]);
  }

  return out;
}

/** Exposed for the spec and the tests: the blend factor a pool currently gets. */
export function dataFloorAlpha(poolSwipes: number, poolSize: number): number {
  return clamp01(poolSwipes / (FLOOR_SWIPES_PER_PROFILE * Math.max(1, poolSize)));
}
