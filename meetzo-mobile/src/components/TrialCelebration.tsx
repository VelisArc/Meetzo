"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Crown, Sparkles } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { acknowledgeReferralTrial, getReferralProgram, type ReferralProgram } from "@/lib/database";

/**
 * The congratulations card for the referral trial.
 *
 * It lives in the locale layout so the moment unlocks wherever the member is —
 * the deck, a chat, the profile — not only on the invite page. The server marks
 * the reward as seen when either button is pressed, so it appears exactly once
 * per account.
 */
export default function TrialCelebration() {
  const t = useTranslations("trial");
  const router = useRouter();
  const { user } = useAuth();
  const [program, setProgram] = useState<ReferralProgram | null>(null);
  const [open, setOpen] = useState(false);
  const dismissed = useRef(false);

  const check = useCallback(async () => {
    if (!user || dismissed.current) return;
    const data = await getReferralProgram();
    if (!data || !data.reward) return;
    setProgram(data);
    if (data.reward.granted && data.reward.active && !data.reward.seen) {
      setOpen(true);
    }
  }, [user]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (!user) return;
    const onFocus = () => { void check(); };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, check]);

  if (!open || !program?.reward?.granted) return null;

  const expiry = program.reward.expiresAt
    ? new Date(program.reward.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : "";

  const close = () => {
    dismissed.current = true;
    setOpen(false);
    void acknowledgeReferralTrial();
  };

  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center px-5">
      <button
        aria-label={t("congratsLater")}
        onClick={close}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
      />
      <div className="relative w-full max-w-[22rem] overflow-hidden rounded-[28px] bg-surface shadow-[0_24px_80px_-12px_rgba(0,0,0,0.45)] trial-pop">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-40"
          style={{ background: "radial-gradient(120% 100% at 50% 0%, rgba(212,175,55,0.28), transparent 70%)" }}
          aria-hidden
        />
        {/* Confetti: deterministic positions, no layout cost. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-44 overflow-hidden" aria-hidden>
          {Array.from({ length: 18 }).map((_, index) => {
            const left = (index * 37) % 100;
            const delay = (index % 6) * 0.18;
            const duration = 2.2 + (index % 4) * 0.35;
            const colors = ["#d4af37", "#e8c96a", "#1a1a1a", "#7c9a72", "#c0764f"];
            return (
              <span
                key={index}
                className="trial-confetti absolute top-0 block h-2 w-1 rounded-full"
                style={{
                  left: `${left}%`,
                  backgroundColor: colors[index % colors.length],
                  animationDelay: `${delay}s`,
                  animationDuration: `${duration}s`,
                  opacity: 0.55 + (index % 3) * 0.15,
                }}
              />
            );
          })}
        </div>

        <div className="relative px-6 pb-6 pt-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 shadow-lg shadow-amber-500/30 ring-4 ring-amber-100">
            <Crown size={30} className="text-white" />
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-700 ring-1 ring-amber-500/20">
            <Sparkles size={12} />
            {t("badge")}
          </div>

          <h2 className="mt-2 font-serif text-[26px] font-bold leading-tight tracking-tight text-primary">
            {t("congratsTitle")}
          </h2>
          <p className="mt-2 text-[12.5px] leading-relaxed text-primary-muted">{t("congratsBody")}</p>

          <div className="mt-4 rounded-2xl border border-amber-200/70 bg-amber-50/70 px-3 py-2.5">
            <p className="text-[11px] font-semibold text-amber-800">{t("congratsUntil", { date: expiry })}</p>
          </div>

          <button
            onClick={() => {
              close();
              router.push("/");
            }}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-primary px-4 py-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-primary/90"
          >
            {t("congratsCta")}
          </button>
          <button
            onClick={close}
            className="mt-2 w-full rounded-xl px-4 py-2.5 text-[11.5px] font-semibold text-primary-muted transition-colors hover:text-primary"
          >
            {t("congratsLater")}
          </button>
        </div>
      </div>
    </div>
  );
}
