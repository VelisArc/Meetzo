"use client";

import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Coins, Gift, History, Loader2, RefreshCw, Trophy } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Link } from "@/i18n/navigation";
import { apiFetch } from "@/lib/database";

type Wallet = {
  coins_balance: number;
  transactions: { id: string; description: string; currency: string; amount: number; created_at: string; type?: string }[];
};

export default function WalletPage() {
  const t = useTranslations("wallet");
  const tc = useTranslations("common");
  const tr = useTranslations("gamification");
  const locale = useLocale();
  const { user, loading } = useAuth();
  const { data: wallet, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: ["coin-wallet", user?.uid],
    enabled: Boolean(user),
    queryFn: async ({ signal }) => {
      const response = await apiFetch("/api/gamification/wallet", { signal });
      if (!response.ok) throw new Error("wallet_unavailable");
      const data = await response.json() as { wallet?: Wallet };
      if (!data.wallet) throw new Error("wallet_unavailable");
      return data.wallet;
    },
  });
  const transactions = wallet?.transactions.filter((item) => item.currency === "coins") ?? [];
  const format = new Intl.NumberFormat(locale);
  const formatTime = (iso: string) => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
    return parsed.toLocaleString(locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-7 pb-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-primary sm:text-4xl">{t("title")}</h1>
          <p className="mt-1 text-sm text-primary-muted">{t("subtitle")}</p>
        </div>
        {user && (
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            <RefreshCw size={13} className={isFetching ? "animate-spin" : ""} aria-hidden="true" />
            {tc("retry")}
          </button>
        )}
      </div>

      {loading ? (
        <p role="status" className="inline-flex items-center gap-2 text-sm text-primary-muted"><Loader2 size={16} className="animate-spin" />{tc("loading")}</p>
      ) : !user ? (
        <div className="rounded-2xl border border-black/[0.07] bg-white p-8 text-center text-sm text-gray-700">{t("signInRequired")}</div>
      ) : isPending ? (
        <div role="status" className="space-y-4">
          <div className="h-44 animate-pulse rounded-3xl bg-gray-100" />
          <div className="h-56 animate-pulse rounded-2xl bg-gray-100" />
        </div>
      ) : isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{tc("error")}</span>
          <button type="button" onClick={() => void refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-primary shadow-sm cursor-pointer">{tc("retry")}</button>
        </div>
      ) : (
        <>
          <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary via-violet-800 to-indigo-900 p-6 text-white shadow-lg sm:p-8">
            <div className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
            <div className="relative">
              <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
                <Coins size={15} aria-hidden="true" />
                {tr("coins")}
              </p>
              <p className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
                {format.format(wallet?.coins_balance ?? 0)}
              </p>
              <p className="mt-1.5 text-xs text-white/75">{t("coinUse")}</p>
              <div className="mt-6 flex flex-wrap gap-2.5">
                <Link href="/gamification" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-semibold transition hover:bg-white/25">
                  <Trophy size={15} aria-hidden="true" />
                  {tr("title")}
                </Link>
                <Link href="/gifts" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-primary transition hover:bg-white/90">
                  <Gift size={15} aria-hidden="true" />
                  {t("sendGift")}
                </Link>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-black/[0.07] bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex items-center gap-2">
              <History size={18} className="text-primary" aria-hidden="true" />
              <h2 className="text-lg font-bold text-gray-950">{t("transactionHistory")}</h2>
            </div>
            {transactions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-200 px-4 py-10 text-center text-sm text-gray-600">
                {t("noTransactions")}
              </div>
            ) : (
              <ul className="divide-y divide-gray-100">
                {transactions.map((item) => {
                  const isCredit = item.amount > 0;
                  return (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-3.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${isCredit ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                          {item.type?.includes("gift") ? <Gift size={16} /> : isCredit ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                        </span>
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-gray-900">{item.description}</p>
                          <time dateTime={item.created_at} className="text-xs text-gray-500">{formatTime(item.created_at)}</time>
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${isCredit ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                        {isCredit ? "+" : ""}{format.format(item.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
