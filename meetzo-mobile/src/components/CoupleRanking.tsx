"use client";

import { useCallback, useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/database";

type Period = "week" | "month" | "year";
type Ranking = { joined: string[]; entries: { rank: number; alias: string; score: number; own: boolean }[] };

export default function CoupleRanking({ spaceId, initiallyOpen = false }: { spaceId?: string; initiallyOpen?: boolean }) {
  const t = useTranslations("coupleRanking");
  const [open, setOpen] = useState(initiallyOpen);
  const [period, setPeriod] = useState<Period>("week");
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    setFailed(false);
    try {
      const response = await apiFetch("/api/couple/ranking?period=" + period, { signal });
      if (!response.ok) throw new Error("Ranking unavailable");
      const result: Ranking = await response.json();
      if (!signal?.aborted) setRanking(result);
    } catch {
      if (!signal?.aborted) setFailed(true);
    }
  }, [period]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, open]);
  const joined = Boolean(spaceId && ranking?.joined.includes(spaceId));

  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await apiFetch("/api/couple/ranking", {
        method: "POST",
        body: JSON.stringify({ spaceId, enabled: !joined }),
      });
      if (!response.ok) throw new Error("Could not update ranking consent");
      await load();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 overflow-hidden rounded-3xl border border-violet-200 bg-violet-50">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-sm font-bold text-violet-950">
        <Trophy size={19} /> {t("title")}
      </button>
      {open && <div className="space-y-3 border-t border-violet-200 p-4">
        <p className="text-sm text-violet-950">{t("description")}</p>
        {spaceId && ranking && <button type="button" disabled={busy} onClick={() => void toggle()} className="min-h-10 rounded-xl bg-violet-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{t(joined ? "leave" : "join")}</button>}
        <div className="flex flex-wrap gap-2">{(["week", "month", "year"] as const).map((value) => <button key={value} type="button" aria-pressed={period === value} onClick={() => { if (value !== period) { setRanking(null); setPeriod(value); } }} className="min-h-9 rounded-xl border border-violet-200 bg-white px-3 text-sm font-semibold text-violet-950 aria-pressed:bg-violet-200">{t(value)}</button>)}</div>
        {failed ? <p role="alert" className="text-sm text-rose-800">{t("failed")}</p> : !ranking ? <p role="status" className="text-sm">{t("loading")}</p> : ranking.entries.length === 0 ? <p className="text-sm">{t("empty")}</p> :
          <ol className="max-h-72 divide-y divide-violet-100 overflow-y-auto rounded-2xl bg-white px-3">{ranking.entries.map((entry) => <li key={entry.alias} className="flex items-center gap-3 py-2.5 text-sm"><span className="w-8 font-bold text-violet-700">#{entry.rank}</span><span className="min-w-0 flex-1">{entry.own ? t("you") : t("alias", { code: entry.alias })}</span><span className="font-bold tabular-nums">{entry.score}/100</span></li>)}</ol>}
      </div>}
    </section>
  );
}
