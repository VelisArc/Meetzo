"use client";

import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { Coins, Gift, Trophy } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Link } from "@/i18n/navigation";
import { apiFetch } from "@/lib/database";

type Wallet = {
  coins_balance: number;
  transactions: { id: string; description: string; currency: string; amount: number; created_at: string }[];
};

export default function WalletPage() {
  const t = useTranslations("wallet");
  const tc = useTranslations("common");
  const tr = useTranslations("gamification");
  const { user, loading } = useAuth();
  const { data: wallet, isPending, isError, refetch } = useQuery({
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
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8 pb-24">
      <h1 className="font-serif text-4xl text-primary">{t("title")}</h1>
      {loading ? <p role="status">{tc("loading")}</p> : !user ? <p>{t("signInRequired")}</p> : isPending ?
        <p role="status">{tc("loading")}</p> : isError ?
        <div role="alert" className="rounded-2xl bg-rose-50 p-4">{tc("error")} <button onClick={() => void refetch()} className="font-semibold text-primary">{tc("retry")}</button></div> :
        <>
          <section className="rounded-3xl bg-gradient-to-br from-primary to-violet-800 p-6 text-white">
            <p className="flex items-center gap-2 text-sm font-semibold"><Coins size={19} />{tr("coins")}</p>
            <p className="mt-2 text-4xl font-bold">{wallet?.coins_balance.toLocaleString()}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/gamification" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-semibold"><Trophy size={15} />{tr("title")}</Link>
              <Link href="/gifts" className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-semibold"><Gift size={15} />{t("sendGift")}</Link>
            </div>
          </section>
          <section className="rounded-2xl border border-gray-100 bg-white p-5">
            <h2 className="mb-3 text-lg font-semibold">{t("transactionHistory")}</h2>
            {transactions.length === 0 ? <p className="text-sm text-gray-600">{t("noTransactions")}</p> :
              <ul className="divide-y divide-gray-100">{transactions.map((item) => <li key={item.id} className="flex justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium">{item.description}</p>
                  <time dateTime={item.created_at} className="text-xs text-gray-600">{new Date(item.created_at).toLocaleDateString()}</time>
                </div>
                <span className="shrink-0 text-sm font-semibold">{item.amount > 0 ? "+" : ""}{item.amount.toLocaleString()}</span>
              </li>)}</ul>}
          </section>
        </>}
    </main>
  );
}
