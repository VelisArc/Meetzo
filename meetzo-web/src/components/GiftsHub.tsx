"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Gift, Loader2, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Link } from "@/i18n/navigation";
import { apiFetch } from "@/lib/database";

type Sticker = { id: string; name: string; description: string; emoji: string; price: number };
type Recipient = { uid: string; name: string | null; matchId: string | null };
type GiftHistory = { id: string; giftName: string; partnerName: string | null; direction: "sent" | "received"; message: string | null; createdAt: string; creditsSpent: number };
type Inventory = { giftId: string; quantity: number; gift: { name: string } };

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
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"catalog" | "inventory" | "history">("catalog");
  const [selected, setSelected] = useState<Sticker | null>(null);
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
    queryKey: [...key, "inventory"], enabled: Boolean(user) && tab === "inventory",
    queryFn: ({ signal }) => request<{ inventory: Inventory[] }>("/api/gifts/inventory", { signal }),
  });
  const history = useQuery({
    queryKey: [...key, "history"], enabled: Boolean(user) && tab === "history",
    queryFn: ({ signal }) => request<{ transactions: GiftHistory[] }>("/api/gifts/history", { signal }),
  });
  const active = tab === "catalog" ? catalog : tab === "inventory" ? inventory : history;
  const empty = tab === "catalog" ? !catalog.data?.gifts.length
    : tab === "inventory" ? !inventory.data?.inventory.length : !history.data?.transactions.length;
  const format = new Intl.NumberFormat(locale);

  if (loading) return <p role="status" className="p-8 text-center text-sm">{tc("loading")}</p>;
  if (!user) return <main className="mx-auto max-w-xl p-8 text-center">
    <h1 className="text-2xl font-bold">{t("title")}</h1>
    <Link href={{ pathname: "/auth", query: { returnUrl: recipientUid ? "/gifts?to=" + encodeURIComponent(recipientUid) : "/gifts" } }}
      className="mt-4 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-white">{tr("signIn")}</Link>
  </main>;

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-7 pb-24">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl border border-rose-100 bg-gradient-to-br from-white via-rose-50 to-amber-50 p-6 sm:p-8">
        <div><Gift className="mb-3 text-rose-700" aria-hidden="true" /><h1 className="font-serif text-4xl text-gray-950">{t("title")}</h1></div>
        {catalog.data && <p className="rounded-full bg-white px-4 py-2 text-sm font-bold text-rose-800">{t("balance", { amount: format.format(catalog.data.credits) })}</p>}
      </header>
      <nav aria-label={t("title")} className="flex flex-wrap gap-2">
        {(["catalog", "inventory", "history"] as const).map((view) => (
          <button key={view} type="button" onClick={() => setTab(view)} aria-pressed={view === tab}
            className="min-h-11 rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white">
            {view === "history" ? tw("transactionHistory") : t(view)}
          </button>
        ))}
      </nav>
      {sent && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">{t("sent")}</p>}
      {active.isPending ? <p role="status" className="inline-flex items-center gap-2 text-sm text-gray-600"><Loader2 className="animate-spin" size={16} />{tc("loading")}</p>
        : active.isError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm text-rose-800">
          <span>{tc("error")}</span><button type="button" onClick={() => void active.refetch()} className="inline-flex items-center gap-2 font-semibold"><RefreshCw size={14} />{tc("retry")}</button>
        </div>
        : empty ? <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-gray-600">{t("empty")}</p>
        : tab === "catalog" ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {catalog.data?.gifts.map((gift) => <article key={gift.id} className="flex flex-col rounded-2xl border border-gray-100 bg-white p-4">
            <span aria-hidden="true" className="mb-4 grid size-12 place-items-center rounded-xl bg-rose-50 text-2xl">{gift.emoji}</span>
            <h2 className="font-semibold text-gray-900">{gift.name}</h2>
            <p className="mb-4 mt-1 flex-1 text-sm text-gray-600">{gift.description}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-rose-800">{t("credits", { amount: format.format(gift.price) })}</span>
              <button type="button" onClick={() => { setSent(false); setSelected(gift); }}
                className="min-h-10 rounded-full bg-primary px-4 text-sm font-semibold text-white">{tw("sendGift")}</button>
            </div>
          </article>)}
        </div> : <div className="divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white px-4">
          {tab === "inventory" ? inventory.data?.inventory.map((item) => <div key={item.giftId} className="flex justify-between gap-3 py-3">
            <span className="font-semibold">{item.gift.name}</span><span>×{format.format(item.quantity)}</span>
          </div>) : history.data?.transactions.map((item) => <article key={item.id} className="py-3">
            <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">{item.giftName}</h2>
              <time className="text-xs text-gray-600" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString(locale)}</time>
            </div>
            <p className="mt-1 text-sm text-gray-600">{t(item.direction)}{item.partnerName ? " · " + item.partnerName : ""}</p>
            {item.message && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-800">{item.message}</p>}
          </article>)}
        </div>}
      {selected && <SendGiftDialog gift={selected} initialUid={recipientUid} memberUid={user.uid} onClose={() => setSelected(null)} onSent={() => {
        setSent(true);
        void queryClient.invalidateQueries({ queryKey: key });
      }} />}
    </main>
  );
}

function SendGiftDialog({ gift, initialUid, memberUid, onClose, onSent }: {
  gift: Sticker; initialUid: string; memberUid: string; onClose: () => void; onSent: () => void;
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
      await request("/api/gifts/send", { method: "POST", body: JSON.stringify({
        toUid, matchId, giftId: gift.id, message, requestId: submission.current.id, expectedPrice: gift.price,
      }) });
      onSent();
      dialog.current?.close();
    } catch (err) {
      setError(err instanceof Error && err.message !== "request_failed" ? err.message : tc("error"));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby={titleId} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-3xl bg-white p-6 shadow-xl backdrop:bg-slate-950/55">
    <form onSubmit={(event) => void send(event)} className="space-y-4">
      <div><h2 id={titleId} className="text-xl font-bold">{gift.emoji} {gift.name}</h2>
        <p className="mt-1 text-sm text-gray-600">{t("credits", { amount: gift.price.toLocaleString(locale) })}</p>
      </div>
      {isPending ? <p role="status" className="text-sm text-gray-600">{tc("loading")}</p> : isError ?
        <button type="button" className="text-sm font-semibold text-primary" onClick={() => void refetch()}>{tc("retry")}</button> : Boolean(data?.recipients.length) &&
        <label className="block text-sm font-semibold">{t("connections")}
          <select value={data?.recipients.some((item) => item.uid === uid) ? uid : ""} disabled={busy}
            onChange={(event) => { setUid(event.target.value); setError(""); }}
            className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3">
            <option value="">{t("choose")}</option>
            {data?.recipients.map((item) => <option key={item.uid} value={item.uid}>{item.name || item.uid}</option>)}
          </select>
        </label>}
      <label className="block text-sm font-semibold">{t("recipientUid")}
        <input value={uid} onChange={(event) => { setUid(event.target.value); setError(""); }} disabled={busy} maxLength={128} dir="ltr" autoComplete="off"
          className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 px-3 font-mono" />
      </label>
      <label className="block text-sm font-semibold">{t("note")}
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} disabled={busy} maxLength={280} rows={2}
          className="mt-1 block w-full rounded-xl border border-gray-300 p-3" />
      </label>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => dialog.current?.close()} disabled={busy} className="min-h-11 rounded-full border px-4 text-sm font-semibold">{tc("cancel")}</button>
        <button type="submit" disabled={busy || !uid.trim() || uid.trim() === memberUid}
          className="min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? tc("loading") : tw("sendGift")}</button>
      </div>
    </form>
  </dialog>;
}
