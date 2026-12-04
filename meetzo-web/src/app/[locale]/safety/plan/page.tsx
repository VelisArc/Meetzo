"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck, Clock3, Loader2, MapPin, ShieldCheck } from "lucide-react";
import { getApiUrl } from "@/lib/api";

interface SharedDatePlan {
  kind?: "date_safety" | "wellness";
  scheduledAt?: string;
  venueLabel?: string;
  title?: string;
  description?: string | null;
  venueUrl?: string | null;
  customSafetyItems?: string[];
  status: "planned" | "overdue" | "checked_in";
  checkedInAt?: string | null;
  expiresAt: string;
}

export default function SharedDatePlanPage() {
  const t = useTranslations("dateSafety");
  const locale = useLocale();
  const [plan, setPlan] = useState<SharedDatePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setInvalid(true);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void fetch(getApiUrl(`/api/safety/date-plan-share?token=${encodeURIComponent(token)}`), {
      method: "GET",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("share link unavailable");
      setPlan(await response.json() as SharedDatePlan);
    }).catch(() => {
      if (!controller.signal.aborted) setInvalid(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  const formatDate = (value: string) => new Intl.DateTimeFormat(locale, {
    dateStyle: "full", timeStyle: "short",
  }).format(new Date(value));

  return (
    <main className="min-h-[100dvh] bg-[#faf9f7] px-4 py-12 text-gray-900">
      <section className="mx-auto w-full max-w-lg rounded-3xl border border-black/5 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><CalendarCheck size={23} /></span>
          <div>
            <h1 className="text-xl font-bold">{t("publicTitle")}</h1>
            <p className="mt-1 text-sm text-gray-500">{t("publicSubtitle")}</p>
          </div>
        </div>
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 size={24} className="animate-spin text-emerald-700" /></div>
        ) : invalid || !plan ? (
          <p role="alert" className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-600">{t("publicExpired")}</p>
        ) : (
          <>
            {plan.kind === "wellness" ? (
              <div className="space-y-4 rounded-2xl bg-gray-50 p-4">
                {plan.title && <h2 className="font-semibold">{plan.title}</h2>}
                {plan.description && <p className="text-sm text-gray-700">{plan.description}</p>}
                {plan.venueUrl && <a className="break-all text-sm text-primary underline" href={plan.venueUrl} target="_blank" rel="noreferrer">{plan.venueUrl}</a>}
                {!!plan.customSafetyItems?.length && <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">{plan.customSafetyItems.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>}
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl bg-gray-50 p-4">
                {plan.scheduledAt && <p className="flex items-start gap-3 text-sm"><Clock3 size={18} className="mt-0.5 shrink-0 text-primary" /><span><strong className="block text-xs text-gray-500">{t("dateTime")}</strong><span className="mt-1 block">{formatDate(plan.scheduledAt)}</span></span></p>}
                {plan.venueLabel && <p className="flex items-start gap-3 text-sm"><MapPin size={18} className="mt-0.5 shrink-0 text-primary" /><span><strong className="block text-xs text-gray-500">{t("venue")}</strong><span className="mt-1 block">{plan.venueLabel}</span></span></p>}
              </div>
            )}
            <div className={`mt-4 flex items-center gap-2 rounded-2xl p-4 text-sm font-semibold ${plan.status === "checked_in" ? "bg-emerald-50 text-emerald-800" : plan.status === "overdue" ? "bg-amber-50 text-amber-900" : "bg-blue-50 text-blue-900"}`}>
              <ShieldCheck size={18} />
              {t(plan.status === "checked_in" ? "checkedIn" : plan.status === "overdue" ? "overdue" : "planned")}
            </div>
            <p className="mt-5 text-xs leading-relaxed text-gray-500">{t("emergencyNote")}</p>
          </>
        )}
      </section>
    </main>
  );
}
