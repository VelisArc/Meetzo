"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Award, CalendarDays, Check, Coins, Flame, Gift, Heart, Loader2, MessageCircle, RefreshCw, ShieldCheck, ShoppingBag, Sparkles, Star, Target, Trophy, User } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { apiFetch } from "@/lib/database";
import { getApiUrl } from "@/lib/api";
import { notifyNotificationsChanged } from "@/lib/notificationEvents";
import MessageDialog from "@/components/MessageDialog";

type Challenge = {
  id: string;
  key: string;
  criteria: { count?: number };
  xp_reward: number;
  coin_reward: number;
  max_completions: number;
  progress: { progress?: number; completions?: number };
};
type Achievement = { id: string; key: string; earnedAt: string | null; xpReward: number; coinReward: number };
type RankedMember = { uid: string; full_name?: string | null; avatarUrl?: string | null; photos?: string | string[] | null; verified?: string | null; level?: number; score?: number; rank: number };

function memberAvatar(member: RankedMember): string | null {
  if (member.avatarUrl) return member.avatarUrl;
  if (Array.isArray(member.photos) && typeof member.photos[0] === "string") return member.photos[0];
  if (typeof member.photos === "string" && member.photos.trim()) {
    try {
      const parsed = JSON.parse(member.photos);
      if (Array.isArray(parsed) && typeof parsed[0] === "string") return parsed[0];
    } catch { /* plain url */ }
    return member.photos.startsWith("http") || member.photos.startsWith("/") ? member.photos : null;
  }
  return null;
}
type ShopItem = { id: string; key: string; category?: string; name: string; description: string; coinPrice: number | null; maxPerUser: number | null; purchasedQuantity: number };
type Badge = { id: string; name: string; description?: string | null; icon?: string | null; category?: string; is_selectable?: number | boolean; owned: boolean; is_displayed?: number | boolean };
type CatalogReward = { id: string; name: string; description?: string | null; type: string; cost_xp: number; cost_coins: number; claimed: boolean; claimedCount?: number; maxPerUser?: number | null; remainingStock?: number | null };
type Leaderboard = { name: string; entries: RankedMember[]; userRank: { rank: number; score: number } | null };
type WalletTransaction = { id: string; type: string; currency: string; amount: number; balance_after: number; description: string; created_at: string };
type GamificationExtras = {
  badges: Badge[];
  rewards: CatalogReward[];
  leaderboards: Leaderboard[];
};
type Dashboard = {
  wallet: { coins: number; dailyBonusStreak: number; dailyBonusClaimed: boolean; transactions: WalletTransaction[] };
  streaks: Record<string, number>;
  challenges: Challenge[];
  achievements: Achievement[];
  leaderboard: { name: string; entries: RankedMember[]; userRank: { rank: number; score: number } | null } | null;
  season: { id?: string; name: string; description?: string; progress: { tier?: number; xp?: number; has_premium_pass?: number | boolean } } | null;
  giftInventory: Array<{ gift_id: string; quantity: number; name?: string; emoji?: string }>;
  shopItems: ShopItem[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(getApiUrl(path), init);
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "request_failed");
  return body;
}

async function optionalRequest<T>(path: string, fallback: T): Promise<T> {
  try { return await request<T>(path); } catch { return fallback; }
}

function challengeText(key: string): "challengeLike" | "challengeMessage" | "challengeEvent" {
  if (key === "like_three") return "challengeLike";
  if (key === "message_three") return "challengeMessage";
  return "challengeEvent";
}

function achievementText(key: string): "achievementFirstLike" | "achievementFirstMessage" | "achievementFirstMatch" | "achievementFirstEvent" {
  if (key === "first_like") return "achievementFirstLike";
  if (key === "first_message") return "achievementFirstMessage";
  if (key === "first_match") return "achievementFirstMatch";
  return "achievementFirstEvent";
}

export default function GamificationHub() {
  const t = useTranslations("gamification");
  const td = useTranslations("discover");
  const tc = useTranslations("common");
  const { needsOnboarding } = useAuth();
  const { openOnboarding } = useOnboarding();
  const [data, setData] = useState<Dashboard | null>(null);
  const [extras, setExtras] = useState<GamificationExtras>({ badges: [], rewards: [], leaderboards: [] });
  const [selectedBadgeIds, setSelectedBadgeIds] = useState<string[]>([]);
  const [leaderboardPeriod, setLeaderboardPeriod] = useState("all_time");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [actionId, setActionId] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"ok" | "error">("ok");
  const [purchaseError, setPurchaseError] = useState<{ title: string; message: string } | null>(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const selectedPeriod = useRef("all_time");

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setFailed(false);
    setRefreshFailed(false);
    try {
      const [result, badgeResult, rewardResult] = await Promise.all([
        request<Dashboard>("/api/gamification/dashboard"),
        optionalRequest<{ badges: Badge[] }>("/api/gamification/badges", { badges: [] }),
        request<{ rewards: CatalogReward[] }>("/api/gamification/rewards").catch(() => null),
      ]);
      if (!result?.wallet || !result.streaks || !Array.isArray(result.challenges) || !Array.isArray(result.achievements)) {
        throw new Error("Unexpected rewards dashboard response");
      }
      const badges = Array.isArray(badgeResult?.badges) ? badgeResult.badges : [];
      setData({
        ...result,
        shopItems: (result.shopItems ?? []).filter((item) => (item.coinPrice ?? 0) > 0),
        wallet: { ...result.wallet, transactions: (result.wallet.transactions ?? []).filter((item) => item.currency === "coins") },
        giftInventory: result.giftInventory ?? [],
      });
      setCatalogFailed(!Array.isArray(rewardResult?.rewards));
      setExtras((current) => ({
        badges,
        rewards: Array.isArray(rewardResult?.rewards) ? rewardResult.rewards : current.rewards,
        leaderboards: selectedPeriod.current === "all_time" ? (result.leaderboard ? [result.leaderboard] : []) : current.leaderboards,
      }));
      setSelectedBadgeIds(badges.filter((badge) => badge.owned && Boolean(badge.is_displayed)).map((badge) => badge.id));
    } catch {
      if (quiet) setRefreshFailed(true);
      else setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const level = Math.max(1, Number(data?.streaks.level || 1));
  const xp = Math.max(0, Number(data?.streaks.total_xp || 0));
  const spendableXp = Math.max(0, Number(data?.streaks.spendable_xp ?? xp));
  const xpNeeded = Math.max(1, Number(data?.streaks.xp_to_next_level || 1000));
  const xpPercent = Math.min(100, Math.round((xp / xpNeeded) * 100));
  const earnedCount = useMemo(() => data?.achievements.filter((item) => item.earnedAt).length || 0, [data]);

  const runAction = async (id: string, path: string, successKey: "bonusSuccess" | "challengeSuccess") => {
    if (needsOnboarding) {
      openOnboarding();
      return;
    }
    setActionId(id);
    setNotice("");
    try {
      await request(path, { method: "POST", body: "{}" });
      setNoticeTone("ok");
      setNotice(t(successKey));
      notifyNotificationsChanged();
      await load(true);
    } catch {
      setNoticeTone("error");
      setNotice(t("actionFailed"));
    } finally {
      setActionId("");
    }
  };

  const buyShopItem = async (item: ShopItem) => {
    if (needsOnboarding) {
      openOnboarding();
      return;
    }
    setActionId(`shop:${item.id}`);
    setNotice("");
    try {
      await request("/api/gamification/shop/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id, quantity: 1, currency: "coins", expectedPrice: item.coinPrice }),
      });
      setNoticeTone("ok");
      setNotice(t("rewardClaimed"));
      await load(true);
    } catch (error) {
      setPurchaseError({ title: item.name, message: error instanceof Error && error.message !== "request_failed" ? error.message : t("actionFailed") });
    } finally {
      setActionId("");
    }
  };

  const saveBadges = async () => {
    if (needsOnboarding) {
      openOnboarding();
      return;
    }
    setActionId("badges");
    setNotice("");
    try {
      await request("/api/gamification/badges/display", { method: "PUT", body: JSON.stringify({ badgeIds: selectedBadgeIds }) });
      setNoticeTone("ok");
      setNotice(t("badgesSaved"));
      await load(true);
    } catch {
      setNoticeTone("error");
      setNotice(t("actionFailed"));
    } finally {
      setActionId("");
    }
  };

  const claimCatalogReward = async (reward: CatalogReward) => {
    if (needsOnboarding) {
      openOnboarding();
      return;
    }
    setActionId(`reward:${reward.id}`);
    setNotice("");
    try {
      await request(`/api/gamification/rewards/${encodeURIComponent(reward.id)}/claim`, {
        method: "POST",
        body: JSON.stringify({ costXp: reward.cost_xp, costCoins: reward.cost_coins }),
      });
      setNoticeTone("ok");
      setNotice(t("rewardClaimed"));
      notifyNotificationsChanged();
      await load(true);
    } catch (error) {
      setPurchaseError({ title: reward.name, message: error instanceof Error && error.message !== "request_failed" ? error.message : t("claimFailed") });
    } finally {
      setActionId("");
    }
  };

  const changeLeaderboardPeriod = async (period: string) => {
    selectedPeriod.current = period;
    setLeaderboardPeriod(period);
    if (period === "all_time") {
      setExtras((current) => ({ ...current, leaderboards: data?.leaderboard ? [data.leaderboard] : [] }));
      return;
    }
    const result = await optionalRequest<{ leaderboards: Leaderboard[] }>(`/api/gamification/leaderboards?period=${encodeURIComponent(period)}`, { leaderboards: [] });
    if (selectedPeriod.current === period) {
      setExtras((current) => ({ ...current, leaderboards: result.leaderboards || [] }));
    }
  };

  const sectionClass = "rounded-3xl border border-primary/10 bg-white p-5 shadow-sm sm:p-6";

  if (loading) return <main className="mx-auto flex min-h-[60vh] max-w-5xl items-center justify-center px-4"><Loader2 className="animate-spin text-primary" size={28} /><span className="sr-only">{tc("loading")}</span></main>;

  if (failed || !data) return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <section className="rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <Trophy className="mx-auto text-primary" size={30} />
        <h1 className="mt-4 text-2xl font-semibold text-primary">{t("title")}</h1>
        <p className="mt-2 text-sm text-gray-500">{t("loadFailed")}</p>
        <button onClick={() => void load()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white"><RefreshCw size={15} />{tc("retry")}</button>
      </section>
    </main>
  );

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 pb-28 sm:py-10">
      {purchaseError && <MessageDialog {...purchaseError} closeLabel={tc("close")} onClose={() => setPurchaseError(null)} />}
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary/60">{t("subtitle")}</p>
          <h1 className="mt-1 font-serif text-3xl text-primary sm:text-4xl">{t("title")}</h1>
        </div>
        <button aria-label={tc("refresh")} onClick={() => void load(true)} disabled={refreshing} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-primary/15 bg-white text-primary disabled:opacity-50"><RefreshCw className={refreshing ? "animate-spin" : ""} size={17} /></button>
      </header>

      {needsOnboarding && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="text-xs font-semibold">{td("browseOnlyBanner")}</p>
          <button
            type="button"
            onClick={openOnboarding}
            className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary/90"
          >
            {td("completeProfileCta")}
          </button>
        </div>
      )}

      {notice && (
        <p role="status" className={`rounded-2xl px-4 py-3 text-sm font-medium ${noticeTone === "error" ? "border border-rose-200 bg-rose-50 text-rose-800" : "border border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
          {notice}
        </p>
      )}

      {refreshFailed && <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><span>{t("loadFailed")}</span><button onClick={() => void load(true)} disabled={refreshing} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-white px-3 font-semibold text-amber-900 disabled:opacity-50"><RefreshCw size={14} />{tc("retry")}</button></div>}

      <section className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
        <article className={`${sectionClass} bg-gradient-to-br from-primary to-[#744281] text-white`}>
          <div className="flex items-center justify-between gap-4">
            <div><p className="text-xs font-bold uppercase tracking-wider text-white/70">{t("level")}</p><p className="mt-1 text-4xl font-bold">{level}</p></div>
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/15"><Sparkles size={27} /></div>
          </div>
          <div className="mt-6 flex items-center justify-between text-xs font-semibold text-white/80"><span>{t("xp")}: {xp.toLocaleString()}</span><span>{t("nextLevel", { xp: Math.max(0, xpNeeded - xp).toLocaleString() })}</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-white transition-all" style={{ width: `${xpPercent}%` }} /></div>
        </article>

        <article className={sectionClass}>
          <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-amber-50 text-amber-600"><Coins size={22} /></div><div><p className="text-xs font-semibold text-gray-500">{t("coins")}</p><p className="text-2xl font-bold text-gray-900">{data.wallet.coins.toLocaleString()}</p></div></div>
          <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-4 text-sm"><span className="font-semibold text-gray-600">{t("totalXp")}</span><span className="font-bold text-violet-700">{spendableXp.toLocaleString()} XP</span></div>
        </article>
      </section>

      <section className={`${sectionClass} flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-600"><Flame size={22} /></div>
          <div><h2 className="font-bold text-gray-900">{t("dailyBonus")}</h2><p className="mt-1 text-xs leading-relaxed text-gray-500">{t("dailyBonusBody", { streak: data.wallet.dailyBonusStreak })}</p></div>
        </div>
        <button onClick={() => void runAction("daily", "/api/gamification/wallet/daily-bonus", "bonusSuccess")} disabled={needsOnboarding || data.wallet.dailyBonusClaimed || Boolean(actionId)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
          {actionId === "daily" ? <Loader2 className="animate-spin" size={16} /> : data.wallet.dailyBonusClaimed ? <Check size={16} /> : <Coins size={16} />}
          {data.wallet.dailyBonusClaimed ? t("bonusClaimed") : t("claimBonus")}
        </button>
      </section>

      {(catalogFailed || extras.rewards.length > 0) && <section className={sectionClass}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><Gift className="text-amber-600" size={19} />{t("rewardsCatalog")}</h2>
          {catalogFailed && <button onClick={() => void load(true)} disabled={refreshing} className="text-sm font-semibold text-primary">{tc("retry")}</button>}
        </div>
        {catalogFailed && <p role="status" className="mb-3 text-sm text-rose-700">{t("loadFailed")}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {extras.rewards
            .filter((reward) => reward.type !== "premium_trial" && reward.type !== "subscription")
            .map((reward) => {
            const soldOut = reward.remainingStock === 0;
            return <article key={reward.id} className="flex min-w-0 flex-col justify-between gap-4 rounded-2xl border border-gray-100 bg-gray-50/60 p-4">
              <div className="flex gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700"><Gift size={18} /></div>
                <div className="min-w-0">
                  <h3 className="break-words font-semibold text-gray-900">{reward.name}</h3>
                  {reward.description && <p className="mt-1 text-sm text-gray-600">{reward.description}</p>}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200/80 pt-3">
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-primary">
                  {reward.cost_xp > 0 && <span className="rounded-full bg-violet-100 px-2 py-1">{reward.cost_xp.toLocaleString()} XP</span>}
                  {reward.cost_coins > 0 && <span className="rounded-full bg-amber-100 px-2 py-1">{reward.cost_coins.toLocaleString()} {t("coinsShort")}</span>}
                  {reward.maxPerUser != null && <span className="rounded-full bg-white px-2 py-1">{reward.claimedCount ?? 0}/{reward.maxPerUser} {t("claimed").toLocaleLowerCase()}</span>}
                  {reward.remainingStock != null && <span className="rounded-full bg-white px-2 py-1">{reward.remainingStock} {t("remaining").toLocaleLowerCase()}</span>}
                </div>
                <button type="button" onClick={() => void claimCatalogReward(reward)} disabled={needsOnboarding || reward.claimed || soldOut || Boolean(actionId)}
                  className="min-h-10 rounded-full bg-primary px-3 text-xs font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
                  {actionId === `reward:${reward.id}` ? <Loader2 size={14} className="animate-spin" /> : reward.claimed ? t("claimed") : t("claimReward")}
                </button>
              </div>
            </article>;
          })}
        </div>
      </section>}

      {data.shopItems.some((item) => item.category !== "premium_time" && item.key !== "vip_pass_7d") && <section className={sectionClass}>
        <div className="mb-4 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-50 text-violet-700"><ShoppingBag size={19} /></div><div><h2 className="text-lg font-bold text-gray-900">{t("shop")}</h2><p className="text-xs text-gray-500">{t("shopDescription")}</p></div></div>
        <div className="grid gap-3 sm:grid-cols-2">
          {data.shopItems
            .filter((item) => item.category !== "premium_time" && item.key !== "vip_pass_7d")
            .map((item) => {
            const name = item.key === "boost_2h" ? t("boostTwoHours") : item.key === "boost_6h" ? t("boostSixHours") : item.name;
            const description = item.key === "boost_2h" ? t("boostTwoHoursDescription") : item.key === "boost_6h" ? t("boostSixHoursDescription") : item.description;
            const price = item.coinPrice;
            const limitReached = item.maxPerUser !== null && item.purchasedQuantity >= item.maxPerUser;
            const busy = actionId === `shop:${item.id}`;
            return <article key={item.id} className="flex items-center gap-3 rounded-2xl border border-gray-100 p-4">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-violet-50 text-xl text-violet-700">✨</div>
              <div className="min-w-0 flex-1"><h3 className="font-semibold text-gray-900">{name}</h3><p className="mt-1 text-xs leading-relaxed text-gray-500">{description}</p></div>
              <button onClick={() => void buyShopItem(item)} disabled={needsOnboarding || price === null || limitReached || Boolean(actionId)} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
                {limitReached ? t("purchaseLimitReached") : <>
                  {busy ? <Loader2 className="animate-spin" size={14} /> : <Coins size={14} />}{price?.toLocaleString()}
                </>}
              </button>
            </article>;
          })}
        </div>
      </section>}

      <section className="grid gap-5 lg:grid-cols-[1.3fr_0.7fr]">
        <article className={sectionClass}>
          <div className="mb-4 flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><Target className="text-primary" size={20} />{t("challenges")}</h2><span className="rounded-full bg-primary/5 px-3 py-1 text-xs font-bold text-primary">{data.challenges.length}</span></div>
          {data.challenges.length === 0 ? <p className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500">{t("noChallenges")}</p> : <div className="space-y-3">
            {data.challenges.map((challenge) => {
              const target = Math.max(1, Number(challenge.criteria.count || 1));
              const progress = Math.min(target, Math.max(0, Number(challenge.progress.progress || 0)));
              const claimed = Number(challenge.progress.completions || 0) >= challenge.max_completions;
              const percent = Math.round((progress / target) * 100);
              const icon = challenge.key === "like_three" ? <Heart size={18} /> : challenge.key === "message_three" ? <MessageCircle size={18} /> : <CalendarDays size={18} />;
              return <div key={challenge.id} className="rounded-2xl border border-gray-100 p-4">
                <div className="flex items-start gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/5 text-primary">{icon}</div><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold text-gray-900">{t(challengeText(challenge.key))}</h3><p className="mt-1 text-xs text-gray-500">{t("challengeProgress", { progress, target })}</p></div>{claimed ? <Check className="shrink-0 text-emerald-600" size={19} /> : <span className="shrink-0 text-[11px] font-bold text-primary">+{challenge.xp_reward} XP · {challenge.coin_reward} {t("coinsShort")}</span>}</div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} /></div>
                  {claimed ? <p className="mt-2 text-[11px] font-semibold text-emerald-700">{t("claimed")}</p> : progress >= target && <button onClick={() => void runAction(challenge.id, `/api/gamification/challenges/${encodeURIComponent(challenge.id)}/claim`, "challengeSuccess")} disabled={needsOnboarding || Boolean(actionId)} className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white disabled:opacity-50">{actionId === challenge.id ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />}{t("claimReward")}</button>}
                </div></div></div>
            })}
          </div>}
        </article>

        <article className={sectionClass}>
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-gray-900"><Flame className="text-orange-500" size={20} />{t("streaks")}</h2>
          <div className="space-y-3">
            {[["swipe_streak", "swipes"], ["chat_streak", "chats"], ["match_streak", "matches"], ["event_streak", "events"]].map(([field, label]) => <div key={field} className="flex items-center justify-between rounded-2xl bg-gray-50 px-4 py-3"><span className="text-sm font-medium text-gray-600">{t(label as "swipes" | "chats" | "matches" | "events")}</span><span className="font-bold text-gray-900">{Number(data.streaks[field] || 0)} <span className="text-xs font-medium text-gray-400">{t("days")}</span></span></div>)}
          </div>
        </article>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <article className={sectionClass}>
          <div className="mb-4 flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><Award className="text-amber-600" size={20} />{t("achievements")}</h2><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">{t("earnedCount", { earned: earnedCount, total: data.achievements.length })}</span></div>
          {data.achievements.length === 0 ? <p className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500">{t("noAchievements")}</p> : <div className="grid gap-2 sm:grid-cols-2">
            {data.achievements.map((item) => <div key={item.id} className={`flex items-center gap-3 rounded-2xl border p-3 ${item.earnedAt ? "border-amber-200 bg-amber-50/60" : "border-gray-100 bg-gray-50/60 opacity-65"}`}><div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-amber-600"><Star size={18} fill={item.earnedAt ? "currentColor" : "none"} /></div><div className="min-w-0"><h3 className="truncate text-sm font-semibold text-gray-900">{t(achievementText(item.key))}</h3><p className="text-[11px] text-gray-500">{item.earnedAt ? t("earned") : `+${item.xpReward} XP · ${item.coinReward} ${t("coinsShort")}`}</p></div></div>)}
          </div>}
        </article>

        <article className={sectionClass}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><Trophy className="text-primary" size={20} />{t("leaderboard")}</h2><select aria-label={t("leaderboard")} value={leaderboardPeriod} onChange={(event) => void changeLeaderboardPeriod(event.target.value)} className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="all_time">{t("allTime")}</option><option value="weekly">{t("weekly")}</option><option value="monthly">{t("monthly")}</option></select></div>
          {(() => { const board = extras.leaderboards[0] || (leaderboardPeriod === "all_time" ? data.leaderboard : null); return !board || board.entries.length === 0 ? <p className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500">{t("noLeaderboard")}</p> : <>
            <ol className="space-y-2">{board.entries.slice(0, 10).map((member) => {
              const rankBg = member.rank === 1 ? "bg-amber-400 text-amber-950" : member.rank === 2 ? "bg-slate-300 text-slate-900" : member.rank === 3 ? "bg-amber-700 text-white" : "bg-white text-primary";
              const photo = memberAvatar(member);
              return <li key={member.uid}>
                <Link
                  href={{ pathname: "/", query: { profile: member.uid } }}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-rose-50/70 ${member.rank <= 3 ? "border border-amber-200/70 bg-amber-50/40" : "bg-gray-50"}`}
                >
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${rankBg}`}>{member.rank}</span>
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-rose-200 bg-white flex items-center justify-center">
                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo} alt={member.full_name || "Member"} className="h-full w-full object-cover" />
                    ) : (
                      <User size={16} className="text-primary/50" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-gray-800">{member.full_name || tc("unknown")}</span>
                    {member.verified === "verified" && <ShieldCheck size={14} className="shrink-0 text-sky-600" />}
                  </div>
                  <span className="shrink-0 text-xs font-bold text-primary">
                    {leaderboardPeriod === "all_time" || member.score == null
                      ? `${t("level")} ${member.level ?? 1}`
                      : `${Number(member.score).toLocaleString()} pts`}
                  </span>
                </Link>
              </li>;
            })}</ol>
            {board.userRank && <p className="mt-3 border-t border-gray-100 pt-3 text-xs font-semibold text-gray-500">{t("yourRank", { rank: board.userRank.rank })}</p>}
          </>; })()}
        </article>
      </section>

      {data.season && <section className={`${sectionClass} flex flex-wrap items-center justify-between gap-4 bg-violet-50`}><div><p className="text-xs font-bold uppercase tracking-wider text-violet-700">{t("season")}</p><h2 className="mt-1 text-lg font-bold text-gray-900">{data.season.name}</h2><p className="mt-1 text-xs text-gray-600">{String(data.season.description || "")}</p></div><div className="flex items-center gap-3"><span className="rounded-full bg-white px-4 py-2 text-sm font-bold text-violet-700">{t("tier", { tier: data.season.progress.tier || 0 })}</span>{data.season.progress.has_premium_pass ? <span className="rounded-full bg-violet-100 px-4 py-2 text-xs font-semibold text-violet-800">{t("passOwned")}</span> : null}</div></section>}

      <section className={sectionClass}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-gray-900">{t("profileBadges")}</h2><p className="mt-1 text-xs text-gray-500">{t("badgesSelectHint")}</p></div><button onClick={() => void saveBadges()} disabled={needsOnboarding || Boolean(actionId) || extras.badges.filter((badge) => badge.owned && Boolean(badge.is_selectable)).length === 0} className="min-h-10 rounded-full bg-primary px-4 text-xs font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">{actionId === "badges" ? <Loader2 size={14} className="animate-spin" /> : tc("save")}</button></div>
        {extras.badges.filter((badge) => badge.owned && Boolean(badge.is_selectable)).length === 0 ? <p className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500">{t("noAchievements")}</p> : <div className="grid gap-2 sm:grid-cols-2">{extras.badges.filter((badge) => badge.owned && Boolean(badge.is_selectable)).map((badge) => <label key={badge.id} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 p-3"><input type="checkbox" checked={selectedBadgeIds.includes(badge.id)} onChange={(event) => setSelectedBadgeIds((ids) => event.target.checked ? ids.length < 6 ? [...ids, badge.id] : ids : ids.filter((id) => id !== badge.id))} className="h-4 w-4 accent-primary" /><span className="text-xl">{badge.icon || "🏅"}</span><span className="min-w-0 flex-1"><strong className="block truncate text-sm text-gray-900">{badge.name}</strong><span className="block truncate text-xs text-gray-500">{badge.description}</span></span></label>)}</div>}
      </section>

      {data.wallet.transactions.length > 0 && <section className={sectionClass}><h2 className="mb-3 text-lg font-bold text-gray-900">{t("walletHistory")}</h2><div className="divide-y divide-gray-100">{data.wallet.transactions.slice(0, 8).map((transaction) => <div key={transaction.id} className="flex items-center gap-3 py-3"><span className={`grid h-9 w-9 place-items-center rounded-full ${transaction.amount >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{transaction.amount >= 0 ? "+" : "−"}</span><span className="min-w-0 flex-1"><strong className="block truncate text-sm text-gray-900">{transaction.description}</strong><span className="text-[11px] text-gray-500">{new Date(transaction.created_at).toLocaleDateString()}</span></span><span className="text-xs font-bold text-primary">{transaction.amount} {transaction.currency}</span></div>)}</div></section>}

      {data.giftInventory.length > 0 && <section className={sectionClass}><h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-gray-900"><Sparkles className="text-pink-500" size={19} />{t("giftInventory")}</h2><div className="flex flex-wrap gap-2">{data.giftInventory.map((gift) => <span key={gift.gift_id} className="inline-flex items-center gap-2 rounded-full bg-pink-50 px-3 py-2 text-sm font-medium text-pink-800"><span>{gift.emoji || "🎁"}</span>{gift.name || gift.gift_id}<span className="font-bold">×{gift.quantity}</span></span>)}</div></section>}
    </main>
  );
}
