"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Coins,
  Gift,
  History,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  UserRound,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import ProfileImage from "@/components/ProfileImage";
import { Link } from "@/i18n/navigation";
import { apiFetch } from "@/lib/database";

type Sticker = {
  id: string;
  name: string;
  description: string;
  emoji: string;
  price: number;
  rarity?: string;
  availableFor?: string;
  userOwned?: number;
};

type Recipient = {
  uid: string;
  name: string | null;
  matchId: string | null;
  photo?: string | null;
};

type GiftHistoryItem = {
  id: string;
  transactionId?: string;
  fromUid?: string;
  toUid?: string;
  partnerUid?: string | null;
  partnerName: string | null;
  partnerPhoto?: string | null;
  partnerAge?: number | null;
  partnerCity?: string | null;
  partnerLocation?: string | null;
  partnerVerified?: boolean;
  direction: "sent" | "received";
  giftId?: string;
  giftName: string;
  giftEmoji?: string;
  giftRarity?: string;
  giftCategory?: string;
  matchId?: string | null;
  message: string | null;
  createdAt: string;
  creditsSpent: number;
};

type GiftHistorySummary = {
  totalTransactions: number;
  sentCount: number;
  receivedCount: number;
  creditsSpent: number;
  creditsReceived: number;
};

type Inventory = {
  giftId: string;
  quantity: number;
  value?: number;
  gift: {
    id?: string;
    name: string;
    emoji?: string;
    rarity?: string;
    description?: string;
    price?: number;
  };
};

type InventoryCollection = {
  totalGifts: number;
  collectedTypes: number;
  rarityCounts?: Record<string, number>;
};

const RARITY_STYLES: Record<string, string> = {
  common: "bg-slate-100 text-slate-700 border-slate-200",
  uncommon: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rare: "bg-sky-50 text-sky-700 border-sky-200",
  epic: "bg-violet-50 text-violet-700 border-violet-200",
  legendary: "bg-amber-50 text-amber-800 border-amber-200",
};

function rarityClass(rarity?: string): string {
  return RARITY_STYLES[(rarity || "common").toLowerCase()] || RARITY_STYLES.common;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  const body = await res.json().catch(() => ({})) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || "request_failed");
  return body;
}

export default function GiftsHub({ recipientUid }: { recipientUid: string }) {
  const { user, loading } = useAuth();
  const t = useTranslations("giftsHub");
  const tw = useTranslations("wallet");
  const tc = useTranslations("common");
  const tr = useTranslations("gamification");
  const tm = useTranslations("meetupHub");
  const tmMatch = useTranslations("matches");
  const tmom = useTranslations("moments");
  const locale = useLocale();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"catalog" | "inventory" | "history">("catalog");
  const [historyFilter, setHistoryFilter] = useState<"all" | "received" | "sent">("all");
  const [selected, setSelected] = useState<Sticker | null>(null);
  const [preselectedUid, setPreselectedUid] = useState(recipientUid);
  const [sent, setSent] = useState(false);

  const key = ["gifts", user?.uid] as const;

  const catalog = useQuery({
    queryKey: [...key, "catalog"],
    enabled: Boolean(user),
    queryFn: async ({ signal }) => {
      const [items, balance] = await Promise.all([
        request<{ gifts: Sticker[] }>("/api/gifts/catalog", { signal }),
        request<{ credits: number }>("/api/gifts/balance", { signal }),
      ]);
      return { gifts: items.gifts, credits: balance.credits };
    },
  });

  const inventory = useQuery({
    queryKey: [...key, "inventory"],
    enabled: Boolean(user) && tab === "inventory",
    queryFn: ({ signal }) =>
      request<{ inventory: Inventory[]; collection?: InventoryCollection }>("/api/gifts/inventory", { signal }),
  });

  const history = useQuery({
    queryKey: [...key, "history"],
    enabled: Boolean(user) && tab === "history",
    queryFn: ({ signal }) =>
      request<{ transactions: GiftHistoryItem[]; summary?: GiftHistorySummary }>("/api/gifts/history?limit=100", { signal }),
  });

  const allTransactions = useMemo(() => history.data?.transactions ?? [], [history.data?.transactions]);
  const summary: GiftHistorySummary = useMemo(() => {
    if (history.data?.summary) return history.data.summary;
    return allTransactions.reduce<GiftHistorySummary>(
      (acc, item) => {
        acc.totalTransactions += 1;
        if (item.direction === "received") {
          acc.receivedCount += 1;
          acc.creditsReceived += item.creditsSpent || 0;
        } else {
          acc.sentCount += 1;
          acc.creditsSpent += item.creditsSpent || 0;
        }
        return acc;
      },
      { totalTransactions: 0, sentCount: 0, receivedCount: 0, creditsSpent: 0, creditsReceived: 0 },
    );
  }, [history.data?.summary, allTransactions]);

  const filteredTransactions = useMemo(() => {
    if (historyFilter === "all") return allTransactions;
    return allTransactions.filter((item) => item.direction === historyFilter);
  }, [allTransactions, historyFilter]);

  const active = tab === "catalog" ? catalog : tab === "inventory" ? inventory : history;
  const empty =
    tab === "catalog"
      ? !catalog.data?.gifts.length
      : tab === "inventory"
        ? !inventory.data?.inventory.length
        : !allTransactions.length;

  const format = new Intl.NumberFormat(locale);
  const formatDateTime = (iso: string) => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
    return parsed.toLocaleString(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (loading) {
    return (
      <div role="status" className="flex min-h-[40vh] items-center justify-center gap-2 p-8 text-sm text-primary-muted">
        <Loader2 className="animate-spin" size={18} />
        <span>{tc("loading")}</span>
      </div>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl p-8 text-center">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-rose-50 text-rose-600">
          <Gift size={26} />
        </div>
        <h1 className="font-serif text-3xl text-primary">{t("title")}</h1>
        <Link
          href={{
            pathname: "/auth",
            query: { returnUrl: recipientUid ? "/gifts?to=" + encodeURIComponent(recipientUid) : "/gifts" },
          }}
          className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-white transition hover:bg-primary/90"
        >
          {tr("signIn")}
        </Link>
      </main>
    );
  }

  const openSendTo = (targetUid: string) => {
    const defaultGift = catalog.data?.gifts[0] ?? null;
    if (!defaultGift) return;
    setSent(false);
    setPreselectedUid(targetUid);
    setSelected(defaultGift);
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 pb-28 sm:py-8">
      {/* Hero Header */}
      <header className="relative overflow-hidden rounded-3xl border border-rose-100/90 bg-gradient-to-br from-rose-50 via-white to-amber-50 p-6 shadow-sm sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-12 size-44 rounded-full bg-rose-200/35 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-rose-500 to-amber-500 text-white shadow-md shadow-rose-200/70">
              <Gift size={26} aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-serif text-3xl font-semibold tracking-tight text-gray-950 sm:text-4xl">
                {t("title")}
              </h1>
              <p className="mt-1 text-sm text-gray-600">{tw("sendToFriends")}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {catalog.data && (
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-200/90 bg-white px-4 py-2 text-sm font-bold text-amber-900 shadow-sm">
                <Coins size={16} className="text-amber-500" aria-hidden="true" />
                <span>{t("balance", { amount: format.format(catalog.data.credits) })}</span>
              </div>
            )}
            <Link
              href="/wallet"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-primary shadow-sm transition hover:border-black/25"
            >
              <Wallet size={14} aria-hidden="true" />
              <span>{tw("title")}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav aria-label={t("title")} className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-2 rounded-2xl border border-black/[0.07] bg-white p-1.5 shadow-sm">
          {(
            [
              { id: "catalog", label: t("catalog"), Icon: Sparkles, count: catalog.data?.gifts.length },
              { id: "inventory", label: t("inventory"), Icon: Package, count: inventory.data?.collection?.totalGifts },
              { id: "history", label: tw("transactionHistory"), Icon: History, count: history.data ? summary.totalTransactions : undefined },
            ] as const
          ).map(({ id, label, Icon, count }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={id === tab}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-gray-600 transition hover:bg-gray-50 hover:text-gray-900 aria-pressed:bg-primary aria-pressed:text-white aria-pressed:shadow-sm cursor-pointer"
            >
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
              {typeof count === "number" && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${id === tab ? "bg-white/20 text-white" : "bg-gray-100 text-gray-700"}`}>
                  {format.format(count)}
                </span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            void active.refetch();
            void catalog.refetch();
          }}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 cursor-pointer"
        >
          <RefreshCw size={13} className={active.isFetching ? "animate-spin" : ""} aria-hidden="true" />
          <span>{tc("retry")}</span>
        </button>
      </nav>

      {sent && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          <span className="inline-flex items-center gap-2">
            <Check size={16} className="text-emerald-600" />
            {t("sent")}
          </span>
          <button type="button" onClick={() => setTab("history")} className="text-xs font-bold underline underline-offset-2 cursor-pointer">
            {tw("viewHistory")}
          </button>
        </div>
      )}

      {/* Body States */}
      {active.isPending ? (
        <div role="status" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-2xl border border-gray-100 bg-white p-5">
              <div className="mb-4 size-12 rounded-2xl bg-gray-100" />
              <div className="h-4 w-2/3 rounded bg-gray-100" />
              <div className="mt-2 h-3 w-full rounded bg-gray-100" />
            </div>
          ))}
        </div>
      ) : active.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{tc("error")}</span>
          <button type="button" onClick={() => void active.refetch()} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-rose-700 shadow-sm cursor-pointer">
            <RefreshCw size={13} />
            {tc("retry")}
          </button>
        </div>
      ) : empty ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-gray-200 bg-white px-6 py-14 text-center">
          <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-gray-100 text-gray-500">
            {tab === "history" ? <History size={22} /> : tab === "inventory" ? <Package size={22} /> : <Gift size={22} />}
          </div>
          <p className="text-sm font-medium text-gray-700">{tab === "history" ? tw("noTransactions") : t("empty")}</p>
        </div>
      ) : tab === "catalog" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {catalog.data?.gifts.map((gift) => (
            <article
              key={gift.id}
              className="group flex flex-col rounded-2xl border border-black/[0.07] bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-rose-200 hover:shadow-md"
            >
              <div className="mb-4 flex items-start justify-between gap-2">
                <span
                  aria-hidden="true"
                  className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-rose-50 to-amber-50 text-3xl ring-1 ring-rose-100 transition group-hover:scale-105"
                >
                  {gift.emoji}
                </span>
                <div className="flex flex-col items-end gap-1.5">
                  {gift.rarity && (
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${rarityClass(gift.rarity)}`}>
                      {gift.rarity}
                    </span>
                  )}
                  {(gift.userOwned ?? 0) > 0 && (
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10.5px] font-semibold text-gray-700">
                      ×{format.format(gift.userOwned ?? 0)}
                    </span>
                  )}
                </div>
              </div>
              <h2 className="text-base font-bold text-gray-900">{gift.name}</h2>
              <p className="mb-5 mt-1 flex-1 text-sm leading-relaxed text-gray-600">{gift.description}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3.5">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-800">
                  <Coins size={15} className="text-amber-500" aria-hidden="true" />
                  {t("credits", { amount: format.format(gift.price) })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSent(false);
                    setPreselectedUid(recipientUid);
                    setSelected(gift);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-white transition hover:bg-primary/90 cursor-pointer"
                >
                  <Send size={13} aria-hidden="true" />
                  {tw("sendGift")}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : tab === "inventory" ? (
        <div className="space-y-4">
          {inventory.data?.collection && (
            <div className="grid grid-cols-2 gap-3 sm:max-w-md">
              <div className="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{t("inventory")}</p>
                <p className="mt-1 text-2xl font-bold text-gray-950">{format.format(inventory.data.collection.totalGifts)}</p>
              </div>
              <div className="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{t("catalog")}</p>
                <p className="mt-1 text-2xl font-bold text-gray-950">{format.format(inventory.data.collection.collectedTypes)}</p>
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {inventory.data?.inventory.map((item) => (
              <article key={item.giftId} className="flex flex-col rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-xl bg-rose-50 text-2xl ring-1 ring-rose-100">
                    {item.gift.emoji || "🎁"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="truncate font-bold text-gray-900">{item.gift.name}</h2>
                      <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                        ×{format.format(item.quantity)}
                      </span>
                    </div>
                    {item.gift.rarity && (
                      <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${rarityClass(item.gift.rarity)}`}>
                        {item.gift.rarity}
                      </span>
                    )}
                    {item.gift.description && (
                      <p className="mt-2 text-xs leading-relaxed text-gray-600">{item.gift.description}</p>
                    )}
                  </div>
                </div>
                {typeof item.value === "number" && item.value > 0 && (
                  <div className="mt-3 flex items-center justify-end gap-1 border-t border-gray-100 pt-2.5 text-xs font-semibold text-amber-800">
                    <Coins size={13} className="text-amber-500" aria-hidden="true" />
                    <span>{t("credits", { amount: format.format(item.value) })}</span>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* History Summary KPI Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                <ArrowDownLeft size={13} />
                <span>{t("received")}</span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-emerald-950">{format.format(summary.receivedCount)}</p>
            </div>
            <div className="rounded-2xl border border-rose-100 bg-rose-50/60 p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                <ArrowUpRight size={13} />
                <span>{t("sent")}</span>
              </div>
              <p className="mt-1.5 text-2xl font-bold text-rose-950">{format.format(summary.sentCount)}</p>
            </div>
            <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                <Coins size={13} className="text-emerald-600" />
                <span>{t("received")}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-emerald-700">+{format.format(summary.creditsReceived)}</p>
            </div>
            <div className="rounded-2xl border border-rose-100 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                <Coins size={13} className="text-rose-500" />
                <span>{t("sent")}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-rose-700">-{format.format(summary.creditsSpent)}</p>
            </div>
          </div>

          {/* Direction Filter Chips */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "all", label: tm("all"), count: summary.totalTransactions },
                { id: "received", label: t("received"), count: summary.receivedCount },
                { id: "sent", label: t("sent"), count: summary.sentCount },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setHistoryFilter(chip.id)}
                aria-pressed={historyFilter === chip.id}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3.5 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white cursor-pointer"
              >
                <span>{chip.label}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${historyFilter === chip.id ? "bg-white/20 text-white" : "bg-gray-100 text-gray-600"}`}>
                  {format.format(chip.count)}
                </span>
              </button>
            ))}
          </div>

          {/* Rich Transaction Cards */}
          {filteredTransactions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-600">
              {tw("noTransactions")}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTransactions.map((item) => {
                const isReceived = item.direction === "received";
                const partnerUid = item.partnerUid || (isReceived ? item.fromUid : item.toUid) || "";
                const displayName = item.partnerName?.trim() || partnerUid || t("empty");
                const place = [item.partnerCity, item.partnerLocation].filter(Boolean).join(", ");
                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md sm:p-5 ${
                      isReceived ? "border-emerald-100/90" : "border-black/[0.07]"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      {/* Sender / Recipient Identity (clickable avatar + name) */}
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {partnerUid ? (
                          <Link
                            href={{ pathname: "/", query: { profile: partnerUid } }}
                            className="relative shrink-0 rounded-full ring-2 ring-transparent transition hover:ring-primary/30"
                            aria-label={tmMatch("viewProfile")}
                          >
                            <div className="size-12 overflow-hidden rounded-full bg-gray-100">
                              <ProfileImage
                                src={item.partnerPhoto || undefined}
                                alt={displayName}
                                className="size-12 rounded-full object-cover"
                              />
                            </div>
                            {item.partnerVerified && (
                              <BadgeCheck
                                size={16}
                                className="absolute -bottom-0.5 -right-0.5 rounded-full bg-white text-sky-500"
                                aria-label={tm("verified")}
                              />
                            )}
                          </Link>
                        ) : (
                          <div className="grid size-12 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-500">
                            <UserRound size={20} />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${
                                isReceived
                                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                  : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                              }`}
                            >
                              {isReceived ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
                              {t(item.direction)}
                            </span>
                            {item.partnerVerified && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-sky-600">
                                <BadgeCheck size={13} />
                                {tm("verified")}
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                            {partnerUid ? (
                              <Link
                                href={{ pathname: "/", query: { profile: partnerUid } }}
                                className="truncate text-[15px] font-bold text-gray-950 hover:text-primary hover:underline"
                              >
                                {displayName}
                              </Link>
                            ) : (
                              <span className="truncate text-[15px] font-bold text-gray-950">{displayName}</span>
                            )}
                            {typeof item.partnerAge === "number" && (
                              <span className="text-xs font-medium text-gray-500">{item.partnerAge}</span>
                            )}
                          </div>

                          {place && (
                            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-gray-500">
                              <MapPin size={11} aria-hidden="true" />
                              <span className="truncate">{place}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Credits Delta & Timestamp */}
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold ${
                            isReceived ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          <Coins size={14} aria-hidden="true" />
                          {isReceived ? "+" : "-"}
                          {format.format(item.creditsSpent)}
                        </span>
                        <time className="text-[11px] text-gray-500" dateTime={item.createdAt}>
                          {formatDateTime(item.createdAt)}
                        </time>
                      </div>
                    </div>

                    {/* Gift Item Card Row */}
                    <div className="mt-3.5 flex flex-wrap items-center gap-3 rounded-xl border border-gray-100 bg-gray-50/75 px-3.5 py-2.5">
                      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-xl shadow-sm ring-1 ring-gray-100">
                        {item.giftEmoji || "🎁"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-gray-900">{item.giftName}</p>
                        {item.giftRarity && (
                          <span className={`mt-0.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${rarityClass(item.giftRarity)}`}>
                            {item.giftRarity}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Personal Note Quote */}
                    {item.message && (
                      <blockquote className="mt-3 rounded-xl border-l-2 border-rose-300 bg-rose-50/40 px-3.5 py-2 text-sm text-gray-800 whitespace-pre-wrap break-words">
                        {item.message}
                      </blockquote>
                    )}

                    {/* Action Bar */}
                    {partnerUid && (
                      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
                        <Link
                          href={{ pathname: "/", query: { profile: partnerUid } }}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-xs font-semibold text-gray-800 transition hover:border-black/25"
                        >
                          <UserRound size={13} aria-hidden="true" />
                          {tmMatch("viewProfile")}
                        </Link>
                        {item.matchId && (
                          <Link
                            href={{ pathname: "/chat", query: { match: item.matchId } }}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-xs font-semibold text-gray-800 transition hover:border-black/25"
                          >
                            <MessageCircle size={13} aria-hidden="true" />
                            {tmom("openChat")}
                          </Link>
                        )}
                        {catalog.data?.gifts.length ? (
                          <button
                            type="button"
                            onClick={() => openSendTo(partnerUid)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary/10 px-3.5 text-xs font-semibold text-primary transition hover:bg-primary/15 cursor-pointer"
                          >
                            <Gift size={13} aria-hidden="true" />
                            {tw("sendGift")}
                          </button>
                        ) : null}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {selected && (
        <SendGiftDialog
          gift={selected}
          initialUid={preselectedUid}
          memberUid={user.uid}
          onClose={() => setSelected(null)}
          onSent={() => {
            setSent(true);
            void queryClient.invalidateQueries({ queryKey: key });
          }}
        />
      )}
    </main>
  );
}

function SendGiftDialog({
  gift,
  initialUid,
  memberUid,
  onClose,
  onSent,
}: {
  gift: Sticker;
  initialUid: string;
  memberUid: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const t = useTranslations("giftsHub");
  const tw = useTranslations("wallet");
  const tc = useTranslations("common");
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const submission = useRef<{ key: string; id: string } | null>(null);
  const busyRef = useRef(false);

  const [uid, setUid] = useState(initialUid);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["gifts", memberUid, "recipients"],
    queryFn: ({ signal }) => request<{ recipients: Recipient[] }>("/api/gifts/recipients", { signal }),
  });

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const filteredRecipients = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.recipients ?? [];
    if (!q) return list;
    return list.filter((r) => (r.name || "").toLowerCase().includes(q) || r.uid.toLowerCase().includes(q));
  }, [data?.recipients, search]);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const toUid = uid.trim();
    if (busyRef.current || !toUid || toUid === memberUid) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    const matchId = data?.recipients.find((item) => item.uid === toUid)?.matchId ?? undefined;
    const key = JSON.stringify([toUid, gift.id, message.trim()]);
    if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
    try {
      await request("/api/gifts/send", {
        method: "POST",
        body: JSON.stringify({
          toUid,
          matchId,
          giftId: gift.id,
          message,
          requestId: submission.current.id,
          expectedPrice: gift.price,
        }),
      });
      onSent();
      dialog.current?.close();
    } catch (err) {
      setError(err instanceof Error && err.message !== "request_failed" ? err.message : tc("error"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-3xl bg-white p-6 shadow-2xl backdrop:bg-slate-950/60"
    >
      <form onSubmit={(event) => void send(event)} className="space-y-4">
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-rose-50 to-amber-50 text-3xl ring-1 ring-rose-100">
            {gift.emoji}
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-xl font-bold text-gray-950">
              {gift.name}
            </h2>
            <p className="mt-0.5 inline-flex items-center gap-1 text-sm font-semibold text-amber-800">
              <Coins size={14} className="text-amber-500" />
              {t("credits", { amount: gift.price.toLocaleString(locale) })}
            </p>
          </div>
        </div>

        {isPending ? (
          <p role="status" className="inline-flex items-center gap-2 text-sm text-gray-600">
            <Loader2 size={14} className="animate-spin" />
            {tc("loading")}
          </p>
        ) : isError ? (
          <button type="button" className="text-sm font-semibold text-primary cursor-pointer" onClick={() => void refetch()}>
            {tc("retry")}
          </button>
        ) : Boolean(data?.recipients.length) ? (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{t("connections")}</p>
            {(data?.recipients.length ?? 0) > 4 && (
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("choose")}
                  className="min-h-10 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm outline-none focus:border-primary/40"
                />
              </div>
            )}
            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {filteredRecipients.map((item) => {
                const selectedRow = uid === item.uid;
                const label = item.name?.trim() || item.uid;
                return (
                  <button
                    key={item.uid}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setUid(item.uid);
                      setError("");
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                      selectedRow
                        ? "border-primary bg-primary/[0.06] text-primary"
                        : "border-gray-200 bg-white text-gray-800 hover:bg-gray-50"
                    }`}
                  >
                    <div className="size-9 shrink-0 overflow-hidden rounded-full bg-gray-100">
                      <ProfileImage src={item.photo || undefined} alt={label} className="size-9 rounded-full object-cover" />
                    </div>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{label}</span>
                    {selectedRow && <Check size={16} className="shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
          {t("recipientUid")}
          <input
            value={uid}
            onChange={(event) => {
              setUid(event.target.value);
              setError("");
            }}
            disabled={busy}
            maxLength={128}
            dir="ltr"
            autoComplete="off"
            className="mt-1 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 font-mono text-sm font-normal text-gray-900 outline-none focus:border-primary/40"
          />
        </label>

        <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
          {t("note")}
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            disabled={busy}
            maxLength={280}
            rows={2}
            className="mt-1 block w-full rounded-xl border border-gray-200 bg-white p-3 text-sm font-normal text-gray-900 outline-none focus:border-primary/40"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            disabled={busy}
            className="min-h-11 rounded-full border border-gray-200 bg-white px-5 text-sm font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            {tc("cancel")}
          </button>
          <button
            type="submit"
            disabled={busy || !uid.trim() || uid.trim() === memberUid}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={14} />}
            <span>{busy ? tc("loading") : tw("sendGift")}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
