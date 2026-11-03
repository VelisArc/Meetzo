"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { ArrowLeft, ShieldAlert, CheckCircle2, Loader2 } from "lucide-react";
import { submitAppeal } from "@/lib/database";

export default function AppealPage() {
  const t = useTranslations("appeal");
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async () => {
    if (!reason.trim()) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await submitAppeal({ reason: reason.trim(), details: details.trim() });
      setResult({ ok: res.ok, text: res.ok ? t("submitted") : res.error || t("failed") });
      if (res.ok) {
        setReason("");
        setDetails("");
      }
    } catch {
      setResult({ ok: false, text: t("failed") });
    }
    setBusy(false);
  };

  const REASONS = ["wrongful_ban", "moderation_error", "account_hacked", "other"];

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xl border-b border-gray-100">
        <div className="max-w-2xl mx-auto px-6 py-4 flex items-center justify-between">
          <button onClick={() => router.back()} className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors">
            <ArrowLeft size={20} />
            <span className="font-medium text-sm">{t("back")}</span>
          </button>
          <h1 className="text-xl font-bold text-gray-900">{t("title")}</h1>
          <div className="w-20" />
        </div>
      </header>

      <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-10">
        <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100 mb-8 flex items-start gap-4">
          <div className="w-10 h-10 bg-amber-50 rounded-xl flex items-center justify-center shrink-0">
            <ShieldAlert size={20} className="text-amber-500" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-gray-900 mb-1">{t("subtitle")}</h2>
            <p className="text-sm text-gray-600 leading-relaxed">{t("desc")}</p>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <label className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold mb-2 block">{t("reasonLabel")}</label>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  onClick={() => setReason(r)}
                  className={`px-4 py-2 text-xs font-semibold rounded-full border transition-all ${reason === r ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 text-gray-600 hover:border-gray-400"}`}
                >
                  {t(`reason.${r}`)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold mb-2 block">{t("detailsLabel")}</label>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              rows={6}
              maxLength={1000}
              placeholder={t("detailsPlaceholder")}
              className="w-full rounded-2xl border border-gray-200 px-4 py-3 text-sm text-gray-800 placeholder-gray-400 focus:outline-none focus:border-gray-400 resize-none"
            />
            <p className="text-[11px] text-gray-400 mt-1 text-right">{details.length}/1000</p>
          </div>

          {result && (
            <div className={`flex items-center gap-2 text-sm font-medium ${result.ok ? "text-emerald-600" : "text-rose-600"}`}>
              {result.ok ? <CheckCircle2 size={16} /> : null}
              {result.text}
            </div>
          )}

          <button
            onClick={() => void handleSubmit()}
            disabled={busy || !reason.trim()}
            className="w-full py-3.5 text-sm font-bold text-white bg-gray-900 hover:bg-gray-800 rounded-2xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : null}
            {t("submit")}
          </button>
        </div>
      </main>
    </div>
  );
}