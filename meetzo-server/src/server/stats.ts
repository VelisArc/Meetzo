import type { D1DatabaseAdapter } from "../db/d1.js";
import { nowIso } from "../shared/common.js";

// ---------------------------------------------------------------------------
// Interaction statistics for the mutual-intent ranker (matchRank.ts).
//
// The deck used to be ordered by "who paid for a boost, who refreshed last" —
// neither of which is the question a dating deck answers. The ranker scores
// P(viewer likes target) x P(target likes viewer), and both factors need
// aggregate counts per profile, not raw event rows, because they are read on
// every discover request.
//
// Everything here is derived from swipes / likes / matches / profile_views and
// is disposable: `npm run stats:recompute` rebuilds the table from scratch.
// That is why no original content and no personal data is kept — only counters.
//
// Smoothing matters more than the model at this stage. A profile with two
// swipes would otherwise be exactly 0% or 100% desirable, and the deck would
// rank noise for months. Every rate is Laplace-smoothed with a pseudo-count of
// 3 toward 0.5, so evidence has to accumulate before it moves anything.
// ---------------------------------------------------------------------------

/** Pseudo-count: how many imaginary neutral events each real profile starts with. */
const SMOOTH_PRIOR = 3;
/** Quintile assignment needs some evidence before a profile is placed at an edge. */
const MIN_INBOUND_FOR_BAND = 1;
/** Clamp so a single enthusiastic fan cannot make a profile invisible. */
const POPULARITY_PRIOR_MIN = 0.4;
const POPULARITY_PRIOR_MAX = 2.5;

export interface ProfileStats {
  uid: string;
  inboundLikes: number;
  inboundPasses: number;
  outboundLikes: number;
  outboundPasses: number;
  superLikesReceived: number;
  matches: number;
  repliesSent: number;
  profileViews: number;
  /** Times this person was unmatched by the other side. */
  unmatchesReceived: number;
  /** Times this person ended a match themselves. */
  unmatchesSent: number;
  /** P(this person likes whoever they see) — generosity, not attractiveness. */
  likeRate: number;
  /** P(their like became a match) — how selective their picks turn out. */
  acceptRate: number;
  /** P(a match they were part of survived) — do conversations stick. */
  retentionRate: number;
  /** P(others like this person) — desirability, smoothed. */
  desirability: number;
  /** 0..4 quintile of desirability across the pool; 2 = no evidence yet. */
  band: number;
  /** Global mean / their desirability, clamped. Applied as a rank penalty. */
  popularityPrior: number;
  lastActivityAt: string | null;
}

const smooth = (hits: number, total: number): number =>
  (hits + SMOOTH_PRIOR) / (total + SMOOTH_PRIOR * 2);

/**
 * Rebuilds profile_stats from the event tables.
 *
 * One pass, four aggregates, then rates and bands in memory: the row count is
 * the number of profiles, not the number of events, so this stays cheap long
 * after the event tables become expensive to scan per request.
 */
export async function recomputeProfileStats(
  db: D1DatabaseAdapter,
): Promise<{ profiles: number; swipes: number; tookMs: number }> {
  const startedAt = Date.now();

  // Likes live in two places: swipes (the deck decision) and the likes table
  // (the Activity queue, which the Telegram bot and super likes also write).
  // Distinct pairs, or a like recorded twice would count twice.
  const inbound = await db.prepare(`
    with like_edges as (
      select distinct swiper_uid as a, target_uid as b, action
      from swipes where action in ('like', 'super_like')
      union
      select distinct from_uid as a, to_uid as b, case when is_super_like = 1 then 'super_like' else 'like' end
      from likes
    )
    select b as uid,
           count(*) as likes,
           sum(case when action = 'super_like' then 1 else 0 end) as super_likes
    from like_edges group by b
  `).all<{ uid: string; likes: number; super_likes: number }>();

  const outbound = await db.prepare(`
    select swiper_uid as uid,
           sum(case when action in ('like', 'super_like') then 1 else 0 end) as likes,
           sum(case when action = 'pass' then 1 else 0 end) as passes
    from swipes group by swiper_uid
  `).all<{ uid: string; likes: number; passes: number }>();

  const inboundPasses = await db.prepare(`
    select target_uid as uid, count(*) as passes
    from swipes where action = 'pass' group by target_uid
  `).all<{ uid: string; passes: number }>();

  const matched = await db.prepare(`
    select j.value as uid, count(*) as matches
    from matches m, json_each(m.users) j group by j.value
  `).all<{ uid: string; matches: number }>();

  const replied = await db.prepare(`
    select sender_uid as uid, count(*) as replies
    from messages group by sender_uid
  `).all<{ uid: string; replies: number }>();

  const viewed = await db.prepare(`
    select target_uid as uid, count(*) as views
    from profile_views group by target_uid
  `).all<{ uid: string; views: number }>();

  // Unmatches. The match row is gone by the time this runs, so this table is
  // the only place the "it did not work out" label survives.
  const unmatched = await db.prepare(`
    select to_uid as uid, count(*) as received from unmatch_events group by to_uid
  `).all<{ uid: string; received: number }>();
  const unmatchedBy = await db.prepare(`
    select from_uid as uid, count(*) as sent from unmatch_events group by from_uid
  `).all<{ uid: string; sent: number }>();

  const lastActive = await db.prepare(`
    select uid, max(when_active) as last_activity_at from (
      select swiper_uid as uid, created_at as when_active from swipes
      union all select target_uid, created_at from swipes
      union all select uid, coalesce(last_seen_at, updated_at) from profiles
    ) group by uid
  `).all<{ uid: string; last_activity_at: string | null }>();

  const people = await db.prepare("select uid from profiles").all<{ uid: string }>();

  const byUid = new Map<string, ProfileStats>();
  const blank = (uid: string): ProfileStats => ({
    uid,
    inboundLikes: 0, inboundPasses: 0, outboundLikes: 0, outboundPasses: 0,
    superLikesReceived: 0, matches: 0, repliesSent: 0, profileViews: 0,
    unmatchesReceived: 0, unmatchesSent: 0,
    likeRate: 0.5, acceptRate: 0.5, retentionRate: 0.5, desirability: 0.5,
    band: 2, popularityPrior: 1, lastActivityAt: null,
  });

  for (const row of people.results || []) {
    byUid.set(row.uid, blank(row.uid));
  }
  const touch = (uid: string): ProfileStats | null => {
    let stats = byUid.get(uid);
    if (!stats) {
      // An event against a deleted or unknown account. Kept, because the
      // ranker reads this table by uid and a missing row is a silent hole.
      stats = blank(uid);
      byUid.set(uid, stats);
    }
    return stats;
  };

  for (const r of inbound.results || []) {
    const s = touch(r.uid); if (!s) continue;
    s.inboundLikes = Number(r.likes) || 0;
    s.superLikesReceived = Number(r.super_likes) || 0;
  }
  for (const r of inboundPasses.results || []) {
    const s = touch(r.uid); if (s) s.inboundPasses = Number(r.passes) || 0;
  }
  for (const r of outbound.results || []) {
    const s = touch(r.uid); if (!s) continue;
    s.outboundLikes = Number(r.likes) || 0;
    s.outboundPasses = Number(r.passes) || 0;
  }
  for (const r of matched.results || []) {
    const s = touch(r.uid); if (s) s.matches = Number(r.matches) || 0;
  }
  for (const r of replied.results || []) {
    const s = touch(r.uid); if (s) s.repliesSent = Number(r.replies) || 0;
  }
  for (const r of viewed.results || []) {
    const s = touch(r.uid); if (s) s.profileViews = Number(r.views) || 0;
  }
  for (const r of unmatched.results || []) {
    const s = touch(r.uid); if (s) s.unmatchesReceived = Number(r.received) || 0;
  }
  for (const r of unmatchedBy.results || []) {
    const s = touch(r.uid); if (s) s.unmatchesSent = Number(r.sent) || 0;
  }
  for (const r of lastActive.results || []) {
    const s = touch(r.uid); if (s) s.lastActivityAt = r.last_activity_at ?? null;
  }

  const list = [...byUid.values()];
  for (const s of list) {
    s.likeRate = smooth(s.outboundLikes, s.outboundLikes + s.outboundPasses);
    s.acceptRate = smooth(s.matches, s.outboundLikes);
    s.desirability = smooth(s.inboundLikes, s.inboundLikes + s.inboundPasses);
    // A match they were part of survives unless somebody unmatched them. The
    // alive matches are in `matches`; the ended ones are only in
    // `unmatch_events`, because the match row was deleted with them.
    s.retentionRate = smooth(s.matches, s.matches + s.unmatchesReceived + s.unmatchesSent);
  }

  // Bands: quintiles of desirability, but only among profiles with evidence.
  // Everyone else stays in the middle band, so a new account is neither buried
  // nor over-promoted by an empty history.
  //
  // Position within a tie must not decide the band. Sorting and slicing by
  // index gave three profiles with identical evidence bands 0, 1 and 3 — the
  // tie was broken by row order, and the ranker then treated them as a real
  // hierarchy. A mid-rank percentile puts every tie in the same quintile,
  // which is the only defensible answer when the data says they are equal.
  const evidenced = list.filter((s) => s.inboundLikes + s.inboundPasses >= MIN_INBOUND_FOR_BAND)
    .sort((a, b) => a.desirability - b.desirability);
  // Equal scores occupy one contiguous group. Calculate the same mid-rank
  // percentile once per group instead of comparing every profile to all others.
  for (let first = 0; first < evidenced.length;) {
    let after = first + 1;
    while (after < evidenced.length && evidenced[after].desirability === evidenced[first].desirability) after++;
    const percentile = (first + (after - first) / 2) / evidenced.length;
    const band = Math.min(4, Math.max(0, Math.floor(percentile * 5)));
    for (let i = first; i < after; i++) evidenced[i].band = band;
    first = after;
  }

  const meanDesirability = evidenced.length
    ? evidenced.reduce((sum, s) => sum + s.desirability, 0) / evidenced.length
    : 0.5;
  for (const s of list) {
    s.popularityPrior = Math.min(
      POPULARITY_PRIOR_MAX,
      Math.max(POPULARITY_PRIOR_MIN, meanDesirability / Math.max(0.05, s.desirability)),
    );
  }

  const stamp = nowIso();
  const deleteStmt = db.prepare("delete from profile_stats");
  const insertStmt = db.prepare(`
    insert into profile_stats (
      uid, inbound_likes, inbound_passes, outbound_likes, outbound_passes,
      super_likes_received, matches, replies_sent, profile_views,
      inbound_unmatches, outbound_unmatches,
      like_rate, accept_rate, retention_rate, desirability, band, popularity_prior,
      last_activity_at, updated_at
    ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const inserts = list.map((s) =>
    insertStmt.bind(
      s.uid, s.inboundLikes, s.inboundPasses, s.outboundLikes, s.outboundPasses,
      s.superLikesReceived, s.matches, s.repliesSent, s.profileViews,
      s.unmatchesReceived, s.unmatchesSent,
      s.likeRate, s.acceptRate, s.retentionRate, s.desirability, s.band, s.popularityPrior,
      s.lastActivityAt, stamp,
    ),
  );
  // One transaction: readers never see an empty/half-filled table, and a crash
  // can't leave profile_stats silently wiped.
  await db.batch([deleteStmt, ...inserts]);

  const swipes = list.reduce((n, s) => n + s.inboundLikes + s.inboundPasses, 0);
  return { profiles: list.length, swipes, tookMs: Date.now() - startedAt };
}

/** Read only the relevant candidate rows on live discovery requests. */
export async function loadProfileStats(db: D1DatabaseAdapter, uids?: readonly string[]): Promise<Map<string, ProfileStats>> {
  const selected = uids ? [...new Set(uids.filter(Boolean))] : null;
  if (selected?.length === 0) return new Map();
  const rows = await db.prepare(`
    select uid, inbound_likes, inbound_passes, outbound_likes, outbound_passes,
           super_likes_received, matches, replies_sent, profile_views,
           inbound_unmatches, outbound_unmatches,
           like_rate, accept_rate, retention_rate, desirability, band, popularity_prior,
           last_activity_at
    from profile_stats
    ${selected ? `where uid in (${selected.map(() => "?").join(",")})` : ""}
  `).bind(...(selected ?? [])).all<Record<string, unknown>>();

  const map = new Map<string, ProfileStats>();
  for (const r of rows.results || []) {
    map.set(String(r.uid), {
      uid: String(r.uid),
      inboundLikes: Number(r.inbound_likes) || 0,
      inboundPasses: Number(r.inbound_passes) || 0,
      outboundLikes: Number(r.outbound_likes) || 0,
      outboundPasses: Number(r.outbound_passes) || 0,
      superLikesReceived: Number(r.super_likes_received) || 0,
      matches: Number(r.matches) || 0,
      repliesSent: Number(r.replies_sent) || 0,
      profileViews: Number(r.profile_views) || 0,
      unmatchesReceived: Number(r.inbound_unmatches) || 0,
      unmatchesSent: Number(r.outbound_unmatches) || 0,
      likeRate: Number(r.like_rate) || 0.5,
      acceptRate: Number(r.accept_rate) || 0.5,
      retentionRate: Number(r.retention_rate) || 0.5,
      desirability: Number(r.desirability) || 0.5,
      band: Number.isFinite(Number(r.band)) ? Number(r.band) : 2,
      popularityPrior: Number(r.popularity_prior) || 1,
      lastActivityAt: (r.last_activity_at as string | null) ?? null,
    });
  }
  return map;
}

/**
 * Boot-time refresh: never fatal, never blocking the listen callback.
 *
 * A missing or empty table would leave the ranker scoring everyone against
 * neutral priors, which is exactly the cold-start case the data floor already
 * handles — so a failure here degrades the deck, it does not break the API.
 */
export async function refreshProfileStatsQuietly(db: D1DatabaseAdapter): Promise<void> {
  try {
    const summary = await recomputeProfileStats(db);
    console.log(
      `[stats] profile_stats rebuilt: ${summary.profiles} profiles, ` +
      `${summary.swipes} inbound events, ${summary.tookMs}ms`,
    );
  } catch (err) {
    console.warn(
      "[stats] recompute failed — the deck falls back to neutral priors:",
      err instanceof Error ? err.message : err,
    );
  }
}
