/**
 * Behaviour contract for the discovery ranker: `npm run test:match-rank`.
 *
 * The ranker replaces an ORDER BY, so the tests are about the properties people
 * actually depend on: that a cold pool behaves exactly like the old query
 * instead of inventing opinions from no data, that a like already on the record
 * is never buried, that a paid boost still lands where a user expects, that no
 * single profile owns everyone's deck, and that a half-created account — which
 * exists in production — cannot produce a NaN and reorder the rest.
 *
 * The statistics half runs against an in-memory database with the real
 * aggregate SQL, because smoothing and the distinct-pair union are exactly the
 * kind of thing that is quietly wrong until a deck is built on it.
 */
import { D1DatabaseAdapter } from "../src/db/d1.js";
import { rankCandidates, dataFloorAlpha, diversifyRanked, type RankCandidate, type RankedCandidate, type ViewerProfile } from "../src/server/matchRank.js";
import { recomputeProfileStats, loadProfileStats } from "../src/server/stats.js";
import type { ProfileStats } from "../src/server/stats.js";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}

const NOW = Date.parse("2026-11-05T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

function makeRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uid: "x",
    age: 24,
    age_min: 20,
    age_max: 32,
    gender: "woman",
    latitude: 23.3,
    longitude: 85.9,
    bio: "a bio long enough to count as effort here",
    occupation: "Designer",
    education: "Bachelors",
    city: "Jharsuguda",
    location: "Jharsuguda, India",
    height: 165,
    interests: '["music","travel"]',
    photos: '["a.jpg","b.jpg"]',
    verified: "verified",
    smoking: "no",
    drinking: "no",
    exercise: "yes",
    diet: "vegetarian",
    chronotype: "morning",
    kids: "no",
    politics: "",
    religion: "",
    boost_active: 0,
    last_seen_at: hoursAgo(2),
    created_at: daysAgo(120),
    ...overrides,
  };
}

const viewer: ViewerProfile = {
  uid: "viewer",
  age: 24,
  latitude: 23.3,
  longitude: 85.9,
  bio: "a bio long enough to count as effort here",
  occupation: "Engineer",
  education: "Bachelors",
  city: "Jharsuguda",
  height: 178,
  interests: ["music", "travel"],
  photos: ["a.jpg", "b.jpg"],
  verified: "verified",
  smoking: "no",
  drinking: "no",
  exercise: "yes",
  diet: "vegetarian",
  chronotype: "morning",
  kids: "no",
  politics: "",
  religion: "",
};

const neutralStats = (uid: string, over: Partial<ProfileStats> = {}): ProfileStats => ({
  uid,
  inboundLikes: 0, inboundPasses: 0, outboundLikes: 0, outboundPasses: 0,
  superLikesReceived: 0, matches: 0, repliesSent: 0, profileViews: 0,
  unmatchesReceived: 0, unmatchesSent: 0,
  likeRate: 0.5, acceptRate: 0.5, retentionRate: 0.5, desirability: 0.5, band: 2, popularityPrior: 1,
  lastActivityAt: hoursAgo(2),
  ...over,
});

const cand = (row: Record<string, unknown>, stats: ProfileStats | null = null): RankCandidate => ({
  row, stats,
});

const manySwipes = 30 * 40; // enough signal that alpha = 1 for a 40-profile pool

// -------------------------------------------------------------------------
// 1. Cold pool = the old ordering, exactly.
// -------------------------------------------------------------------------
{
  const rows = [
    makeRow({ uid: "stale", last_seen_at: hoursAgo(300) }),
    makeRow({ uid: "fresh", last_seen_at: hoursAgo(1) }),
    makeRow({ uid: "boosted-old", last_seen_at: hoursAgo(500), boost_active: 1 }),
  ];
  const ranked = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: rows.map((r) => cand(r)),
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: 0,
    nowMs: NOW,
  });
  check(
    "a pool with no swipes keeps the old boost-first, recency-second order",
    ranked.map((r) => r.uid).join(",") === "boosted-old,fresh,stale",
    ranked.map((r) => r.uid).join(","),
  );
  check("the data floor is 0 when nothing has been swiped", dataFloorAlpha(0, 40) === 0);
  check("the data floor is 1 at 30 swipes per profile", dataFloorAlpha(30 * 40, 40) === 1);
}

// -------------------------------------------------------------------------
// 2. Liked-me pinning.
// -------------------------------------------------------------------------
{
  const rows = [
    makeRow({ uid: "plain", last_seen_at: hoursAgo(1) }),
    makeRow({ uid: "liked-me", last_seen_at: hoursAgo(200) }),
    makeRow({ uid: "super-liked-me", last_seen_at: hoursAgo(400) }),
  ];
  const ranked = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: rows.map((r) => cand(r, neutralStats(String(r.uid)))),
    likedMe: new Set(["liked-me"]),
    superLikedMe: new Set(["super-liked-me"]),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  check("a super like is pinned above a like", ranked[0].uid === "super-liked-me" && ranked[1].uid === "liked-me", ranked.map((r) => r.uid).join(","));
  check("someone who liked me is never buried below a fresh stranger", ranked.findIndex((r) => r.uid === "liked-me") < ranked.findIndex((r) => r.uid === "plain"));
  check("the pin is labelled for logging", ranked[0].pinned === "super-liked-me" && ranked[1].pinned === "liked-me");
}

// -------------------------------------------------------------------------
// 3. Boost slots inside the first six.
// -------------------------------------------------------------------------
{
  const rows = Array.from({ length: 12 }, (_, i) =>
    makeRow({ uid: `p${i}`, last_seen_at: hoursAgo(i + 1), boost_active: i === 11 ? 1 : 0 })
  );
  const ranked = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: rows.map((r) => cand(r, neutralStats(String(r.uid)))),
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  const boostIndex = ranked.findIndex((r) => r.uid === "p11");
  check("a boosted profile lands inside the reserved first six", boostIndex >= 0 && boostIndex < 6, `index ${boostIndex}`);
  check("boosting is reported on the ranked row", ranked[boostIndex].boosted === true);
}

// -------------------------------------------------------------------------
// 4. No profile owns everybody's deck (assortative matching).
// -------------------------------------------------------------------------
{
  // One hub at the top band, everything else mid/low.
  const rows = [makeRow({ uid: "hub", last_seen_at: hoursAgo(30) })];
  for (let i = 0; i < 20; i++) rows.push(makeRow({ uid: `m${i}`, last_seen_at: hoursAgo(i + 1) }));
  const statsFor = (uid: string): ProfileStats =>
    uid === "hub"
      ? neutralStats(uid, { band: 4, desirability: 0.95, likeRate: 0.2, popularityPrior: 0.4 })
      : neutralStats(uid, { band: 2, desirability: 0.5, likeRate: 0.5 });

  let hubTopTen = 0;
  const viewerCount = 10;
  for (let v = 0; v < viewerCount; v++) {
    const ranked = rankCandidates({
      viewer,
      viewerStats: neutralStats("viewer", { band: v < 5 ? 1 : 3, desirability: v < 5 ? 0.3 : 0.6 }),
      candidates: rows.map((r) => cand(r, statsFor(String(r.uid)))),
      likedMe: new Set(), superLikedMe: new Set(),
      poolSwipes: manySwipes,
      nowMs: NOW,
    });
    if (ranked.slice(0, 10).some((r) => r.uid === "hub")) hubTopTen++;
  }
  check(
    "the most desirable profile does not reach every viewer's top ten",
    hubTopTen < viewerCount,
    `${hubTopTen}/${viewerCount} viewers saw the hub in their top ten`,
  );
}

// -------------------------------------------------------------------------
// 5. Fit features actually move rank.
// -------------------------------------------------------------------------
{
  const near = makeRow({ uid: "near", latitude: 23.32, longitude: 85.92, age: 25 });
  const far = makeRow({ uid: "far", latitude: 40.7, longitude: -74.0, age: 25, last_seen_at: hoursAgo(1) });
  const ranked = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: [cand(far, neutralStats("far")), cand(near, neutralStats("near"))],
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  check("a nearby profile outranks an identical one across the world", ranked[0].uid === "near", ranked.map((r) => r.uid).join(","));

  const rightAge = makeRow({ uid: "right-age", age: 25 });
  const wrongAge = makeRow({ uid: "wrong-age", age: 45, last_seen_at: hoursAgo(0.5) });
  const byAge = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: [cand(wrongAge, neutralStats("wrong-age")), cand(rightAge, neutralStats("right-age"))],
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  check("an age match outranks an age mismatch even when the mismatch is fresher", byAge[0].uid === "right-age", byAge.map((r) => r.uid).join(","));
}

// -------------------------------------------------------------------------
// 6. Missing data cannot poison the deck.
// -------------------------------------------------------------------------
{
  const broken = makeRow({
    uid: "half-onboarded", age: null, age_min: null, age_max: null,
    latitude: null, longitude: null, bio: "", occupation: "", education: "",
    city: "", location: "", height: null, interests: null, photos: null,
    verified: null, smoking: null, last_seen_at: null, created_at: null,
  });
  const ranked = rankCandidates({
    viewer: { ...viewer, age: null, latitude: null, longitude: null, interests: [], photos: [] },
    viewerStats: null,
    candidates: [cand(broken), cand(makeRow({ uid: "whole" }), neutralStats("whole"))],
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  const scores = ranked.map((r) => r.score);
  check("a profile with no gender, age or location still scores", scores.every((s) => Number.isFinite(s)), JSON.stringify(scores));
  check("nothing is NaN or negative", scores.every((s) => s >= 0 && !Number.isNaN(s)));
  check("the complete profile still outranks the empty one", ranked[0].uid === "whole", ranked.map((r) => r.uid).join(","));
}

// -------------------------------------------------------------------------
// 7. Pagination stability.
// -------------------------------------------------------------------------
{
  const rows = Array.from({ length: 15 }, (_, i) => makeRow({ uid: `q${i}`, last_seen_at: hoursAgo(i + 1) }));
  const candidates = rows.map((r) => cand(r, neutralStats(String(r.uid))));
  const args = {
    viewer, viewerStats: neutralStats("viewer"), candidates,
    likedMe: new Set<string>(), superLikedMe: new Set<string>(),
    poolSwipes: manySwipes, nowMs: NOW,
  };
  const full = rankCandidates(args).map((r) => r.uid);
  const paged = [...rankCandidates(args).slice(0, 5).map((r) => r.uid), ...rankCandidates(args).slice(5, 10).map((r) => r.uid)];
  check("two identical calls produce the same order", full.join(",") === rankCandidates(args).map((r) => r.uid).join(","));
  check("page 1 then page 2 equals the first ten", paged.join(",") === full.slice(0, 10).join(","));
}

// -------------------------------------------------------------------------
// 8. Statistics: smoothing, bands, priors, and the distinct-pair union.
// -------------------------------------------------------------------------
{
  const db = new D1DatabaseAdapter(":memory:");
  db.raw.exec(`
    create table profiles (uid text primary key, last_seen_at text, updated_at text);
    create table swipes (id integer primary key autoincrement, swiper_uid text, target_uid text, action text, created_at text);
    create table likes (id integer primary key autoincrement, from_uid text, to_uid text, is_super_like integer default 0);
    create table matches (id text primary key, users text, created_at text);
    create table messages (id integer primary key autoincrement, match_id text, sender_uid text, timestamp text);
    create table profile_views (viewer_uid text, target_uid text, viewed_at text);
    create table unmatch_events (id integer primary key autoincrement, from_uid text, to_uid text, created_at text);
    create table profile_stats (
      uid text primary key, inbound_likes integer not null default 0,
      inbound_passes integer not null default 0, outbound_likes integer not null default 0,
      outbound_passes integer not null default 0, super_likes_received integer not null default 0,
      matches integer not null default 0, replies_sent integer not null default 0,
      profile_views integer not null default 0,
      inbound_unmatches integer not null default 0, outbound_unmatches integer not null default 0,
      like_rate real not null default 0.5,
      accept_rate real not null default 0.5,
      retention_rate real not null default 0.5,
      desirability real not null default 0.5,
      band integer not null default 2, popularity_prior real not null default 1.0,
      last_activity_at text, updated_at text not null
    );
  `);

  const insert = (sql: string, ...vals: unknown[]) => db.prepare(sql).bind(...vals).run();
  for (const uid of ["a", "b", "c", "d", "e"]) insert("insert into profiles (uid, last_seen_at, updated_at) values (?, ?, ?)", uid, hoursAgo(1), hoursAgo(1));

  // b is adored: four likes in, no passes. e is ignored: three passes, no
  // likes. c gets exactly one like, written twice — once as a swipe decision
  // and once in the Activity queue — which must still count as one.
  for (const swiper of ["a", "c", "d", "e"]) {
    insert("insert into swipes (swiper_uid, target_uid, action, created_at) values (?, ?, 'like', ?)", swiper, "b", hoursAgo(2));
  }
  for (const swiper of ["a", "c", "d"]) {
    insert("insert into swipes (swiper_uid, target_uid, action, created_at) values (?, ?, 'pass', ?)", swiper, "e", hoursAgo(3));
  }
  insert("insert into swipes (swiper_uid, target_uid, action, created_at) values ('a', 'c', 'super_like', ?)", hoursAgo(4));
  insert("insert into likes (from_uid, to_uid, is_super_like) values ('a', 'c', 1)");
  // Exactly one like for d as well, so c and d have identical evidence.
  insert("insert into swipes (swiper_uid, target_uid, action, created_at) values ('e', 'd', 'like', ?)", hoursAgo(4));

  const summary = await recomputeProfileStats(db);
  const stats = await loadProfileStats(db);
  const scoped = await loadProfileStats(db, ["c", "c", "e", "unknown"]);
  check("candidate-scoped stats preserve rows and exclude others", scoped.size === 2 && scoped.get("c")?.uid === "c" && scoped.get("e")?.uid === "e");
  check("empty candidate set requires no stats", (await loadProfileStats(db, [])).size === 0);

  check("every profile gets a row", summary.profiles === 5 && stats.size === 5, `${summary.profiles}/${stats.size}`);
  check("a like recorded in both tables counts once", stats.get("c")?.inboundLikes === 1, `got ${stats.get("c")?.inboundLikes}`);
  check("a super like is tracked separately", stats.get("c")?.superLikesReceived === 1, `got ${stats.get("c")?.superLikesReceived}`);
  check("bands order the adored above the ignored", (stats.get("b")?.band ?? 0) > (stats.get("c")?.band ?? 0) && (stats.get("c")?.band ?? 0) > (stats.get("e")?.band ?? 0),
    `b=${stats.get("b")?.band} c=${stats.get("c")?.band} e=${stats.get("e")?.band}`);
  check("the adored profile is above the neutral prior", (stats.get("b")?.desirability ?? 0) > 0.5);
  check("the ignored profile is below the neutral prior", (stats.get("e")?.desirability ?? 1) < 0.5);
  check("desirability is smoothed, never 0 or 1", (stats.get("e")?.desirability ?? 0) > 0 && (stats.get("b")?.desirability ?? 1) < 1);
  check("a profile with no inbound events keeps the neutral prior", stats.get("a")?.desirability === 0.5 && stats.get("a")?.band === 2);
  check("identical evidence gets the same band, not an arbitrary order", stats.get("c")?.band === stats.get("d")?.band && stats.get("c")?.band === 2,
    `c=${stats.get("c")?.band} d=${stats.get("d")?.band}`);
  check("the popularity prior is clamped into range", [...stats.values()].every((s) => s.popularityPrior >= 0.4 && s.popularityPrior <= 2.5));
  check("the hub gets a prior below 1 (discount, not promotion)", (stats.get("b")?.popularityPrior ?? 1) < 1, `prior ${stats.get("b")?.popularityPrior}`);
  // a liked twice and passed once: (2+3)/(3+6), i.e. shrunk toward 0.5.
  check("generosity is Laplace-smoothed toward the prior", Math.abs((stats.get("a")?.likeRate ?? 0) - 5 / 9) < 1e-9, `got ${stats.get("a")?.likeRate}`);

  // Idempotent: rebuilding must not drift.
  await recomputeProfileStats(db);
  const again = await loadProfileStats(db);
  check("recomputing twice changes nothing", again.get("b")?.desirability === stats.get("b")?.desirability);

  db.close();
}

// -------------------------------------------------------------------------
// 9. Diversity re-ranking (MMR).
// -------------------------------------------------------------------------
{
  const mk = (uid: string, score: number, over: Record<string, unknown> = {}): RankedCandidate => ({
    uid,
    row: makeRow({ uid, ...over }),
    score,
    mutual: score,
    pinned: null,
    boosted: false,
  });

  // "clone" and "other" are two readable types: same interests and city
  // inside a group, different between groups.
  const clone = (uid: string, score: number) =>
    mk(uid, score, { interests: '["music","travel","art"]', city: "Pune" });
  const other = (uid: string, score: number) =>
    mk(uid, score, { interests: '["sports","cooking"]', city: "Delhi" });

  const clones = ["c0", "c1", "c2", "c3"].map((uid) => clone(uid, 0.9));
  const others = ["o0", "o1", "o2", "o3"].map((uid) => other(uid, 0.89));

  const diversified = diversifyRanked([...clones, ...others]);
  const uids = diversified.map((r) => r.uid);
  const isOther = (uid: string) => uid.startsWith("o");

  check(
    "a deck of near clones does not open with two of the same type",
    !isOther(uids[0]) && isOther(uids[1]),
    uids.join(","),
  );
  check(
    "diversity keeps the strongest card first",
    diversified[0].uid === "c0",
    uids.join(","),
  );
  check(
    "diversity does not drop anyone from the deck",
    uids.length === clones.length + others.length &&
      clones.concat(others).every((c) => uids.includes(c.uid)),
    uids.join(","),
  );
  check(
    "diversity re-ranking is deterministic",
    diversifyRanked([...clones, ...others]).map((r) => r.uid).join(",") === uids.join(","),
  );

  // A clearly better profile must not be displaced by a clone of the card
  // above it: relevance wins whenever the gap is real.
  const strong = mk("strong", 1.0, { interests: '["music","travel","art"]', city: "Pune" });
  const strongDiversified = diversifyRanked([strong, ...clones.map((c) => clone(c.uid, 0.85))]);
  check(
    "a clearly better profile stays at the top of the deck",
    strongDiversified[0].uid === "strong",
    strongDiversified.map((r) => r.uid).join(","),
  );

  // With no evidence at all the deck is the old ordering, exactly: the
  // diversity pass must not invent preferences nobody has expressed.
  const coldRows = [
    makeRow({ uid: "cold-clone", interests: '["music","travel","art"]', city: "Pune" }),
    makeRow({ uid: "cold-other", interests: '["sports","cooking"]', city: "Delhi" }),
    makeRow({ uid: "cold-clone-2", interests: '["music","travel","art"]', city: "Pune" }),
  ];
  const cold = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: coldRows.map((r) => cand(r)),
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: 0,
    nowMs: NOW,
  });
  check(
    "a cold pool is not diversified",
    cold.map((r) => r.uid).join(",") === "cold-clone,cold-other,cold-clone-2",
    cold.map((r) => r.uid).join(","),
  );

  // A like that is already on the record is a product promise, not a
  // preference: diversity must never move it.
  const pinnedRows: Record<string, unknown>[] = [
    makeRow({ uid: "pinned-clone", interests: '["music","travel","art"]', city: "Pune" }),
    ...clones.map((c) => c.row),
    ...others.map((o) => o.row),
  ];
  const withPin = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: pinnedRows.map((r) => cand(r, neutralStats(String(r.uid)))),
    likedMe: new Set(["pinned-clone"]), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  check(
    "a pinned like is never displaced by diversity",
    withPin[0].uid === "pinned-clone",
    withPin.map((r) => r.uid).join(","),
  );
}

// -------------------------------------------------------------------------
// 10. The unmatch label — a signal the unmatch used to destroy.
// -------------------------------------------------------------------------
{
  const db = new D1DatabaseAdapter(":memory:");
  db.raw.exec(`
    create table profiles (uid text primary key, last_seen_at text, updated_at text);
    create table swipes (id integer primary key autoincrement, swiper_uid text, target_uid text, action text, created_at text);
    create table likes (id integer primary key autoincrement, from_uid text, to_uid text, is_super_like integer default 0);
    create table matches (id text primary key, users text, created_at text);
    create table messages (id integer primary key autoincrement, match_id text, sender_uid text, timestamp text);
    create table profile_views (viewer_uid text, target_uid text, viewed_at text);
    create table unmatch_events (id integer primary key autoincrement, from_uid text, to_uid text, created_at text);
    create table profile_stats (
      uid text primary key, inbound_likes integer not null default 0,
      inbound_passes integer not null default 0, outbound_likes integer not null default 0,
      outbound_passes integer not null default 0, super_likes_received integer not null default 0,
      matches integer not null default 0, replies_sent integer not null default 0,
      profile_views integer not null default 0,
      inbound_unmatches integer not null default 0, outbound_unmatches integer not null default 0,
      like_rate real not null default 0.5,
      accept_rate real not null default 0.5,
      retention_rate real not null default 0.5,
      desirability real not null default 0.5,
      band integer not null default 2, popularity_prior real not null default 1.0,
      last_activity_at text, updated_at text not null
    );
  `);

  const insert = (sql: string, ...vals: unknown[]) => db.prepare(sql).bind(...vals).run();
  for (const uid of ["a", "b", "c", "d", "e"]) insert("insert into profiles (uid, last_seen_at, updated_at) values (?, ?, ?)", uid, hoursAgo(1), hoursAgo(1));

  // a and b matched and it did not work out: a unmatched b.
  insert("insert into unmatch_events (from_uid, to_uid, created_at) values ('a', 'b', ?)", hoursAgo(5));
  // c and d matched and it is still going.
  insert("insert into matches (id, users, created_at) values ('m_cd', ?, ?)", JSON.stringify(["c", "d"]), hoursAgo(5));

  await recomputeProfileStats(db);
  const stats = await loadProfileStats(db);

  check("the person who ended it is counted", stats.get("a")?.unmatchesSent === 1, `got ${stats.get("a")?.unmatchesSent}`);
  check("the person who was ended is counted", stats.get("b")?.unmatchesReceived === 1, `got ${stats.get("b")?.unmatchesReceived}`);
  check("an untouched profile has no unmatches", stats.get("c")?.unmatchesReceived === 0 && stats.get("c")?.unmatchesSent === 0);
  check(
    "a conversation that ended lowers retention",
    (stats.get("a")?.retentionRate ?? 1) < (stats.get("c")?.retentionRate ?? 0),
    `a=${stats.get("a")?.retentionRate} c=${stats.get("c")?.retentionRate}`,
  );
  check(
    "a profile with no evidence keeps the neutral prior",
    Math.abs((stats.get("e")?.retentionRate ?? 0) - 0.5) < 1e-9,
    `got ${stats.get("e")?.retentionRate}`,
  );
  check(
    "retention is smoothed, never 0 or 1",
    (stats.get("a")?.retentionRate ?? 1) > 0 && (stats.get("c")?.retentionRate ?? 0) < 1,
    `a=${stats.get("a")?.retentionRate} c=${stats.get("c")?.retentionRate}`,
  );

  db.close();
}

// -------------------------------------------------------------------------
// 11. The ranker uses it.
// -------------------------------------------------------------------------
{
  // Two identical candidates. The only difference is that one person's
  // conversations keep ending.
  const rows = [
    makeRow({ uid: "sticks", last_seen_at: hoursAgo(1) }),
    makeRow({ uid: "ends", last_seen_at: hoursAgo(2) }),
  ];
  const ranked = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: [
      cand(rows[0], neutralStats("sticks", { retentionRate: 0.9 })),
      cand(rows[1], neutralStats("ends", { retentionRate: 0.2 })),
    ],
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  check(
    "a candidate whose matches never survive ranks below one whose do",
    ranked[0].uid === "sticks",
    ranked.map((r) => r.uid).join(","),
  );

  // Without any evidence the feature must be silent, or every new profile
  // would be treated as a bad bet.
  const neutral = rankCandidates({
    viewer,
    viewerStats: neutralStats("viewer"),
    candidates: rows.map((r) => cand(r, neutralStats(String(r.uid)))),
    likedMe: new Set(), superLikedMe: new Set(),
    poolSwipes: manySwipes,
    nowMs: NOW,
  });
  check(
    "the retention feature is silent without evidence",
    neutral[0].uid === "sticks",
    neutral.map((r) => r.uid).join(","),
  );
}

console.log(`\nmatch-rank: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
