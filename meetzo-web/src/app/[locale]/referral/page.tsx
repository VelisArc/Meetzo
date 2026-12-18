"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { useAppStore } from "@/lib/store";
import {
  ArrowLeft, Check, Copy, Crown, Share2, ShieldCheck, Sparkles, UserPlus,
} from "lucide-react";
import { Loading } from "@/components/Loading";
import {
  applyReferral,
  ensureReferralCode,
  getReferralProgram,
  type ReferralInvite,
  type ReferralProgram,
} from "@/lib/database";
import { PLAY_STORE_URL } from "@/lib/appLinks";

function statusTone(status: ReferralInvite["status"]): string {
  switch (status) {
    case "qualified": return "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20";
    case "pending": return "bg-amber-500/10 text-amber-700 ring-amber-500/20";
    case "review": return "bg-sky-500/10 text-sky-700 ring-sky-500/20";
    case "rejected": return "bg-rose-500/10 text-rose-600 ring-rose-500/20";
    default: return "bg-black/[0.04] text-primary-muted ring-black/10";
  }
}

function statusKey(status: ReferralInvite["status"]): string {
  switch (status) {
    case "qualified": return "statusQualified";
    case "pending": return "statusPending";
    case "review": return "statusReview";
    case "rejected": return "statusRejected";
    default: return "statusLegacy";
  }
}

function reasonKey(reason: string | null): string {
  switch (reason) {
    case "profile_incomplete": return "reasonIncomplete";
    case "same_device": return "reasonSameDevice";
    case "device_reused": return "reasonDeviceReused";
    case "same_email":
    case "duplicate_email": return "reasonSameEmail";
    case "disposable_email": return "reasonDisposable";
    case "not_new_account": return "reasonNotNew";
    case "invite_burst": return "reasonBurst";
    case "manual_review": return "reasonReview";
    case "account_restricted": return "reasonRestricted";
    default: return "reasonGeneric";
  }
}

function initials(name: string | null): string {
  if (!name) return "?";
  return name.trim().slice(0, 1).toUpperCase();
}

function formatDay(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export default function ReferralPage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("trial");
  const td = useTranslations("discover");
  const tc = useTranslations("common");
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const { openOnboarding } = useOnboarding();
  const { profile, updateProfile } = useAppStore();
  const [program, setProgram] = useState<ReferralProgram | null>(null);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [applyInput, setApplyInput] = useState("");
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyMsg, setApplyMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const queryCode = typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("code")?.trim().toUpperCase() || "";
    if (/^[A-Z0-9]{4,20}$/.test(queryCode)) {
      setApplyInput(queryCode);
      try { localStorage.setItem("meetzo.pending-referral-code", queryCode); } catch { /* best effort */ }
    }
    if (!authLoading && !user) {
      const returnUrl = queryCode
        ? `/${locale}/referral?code=${encodeURIComponent(queryCode)}`
        : `/${locale}/referral`;
      router.push(`/auth?returnUrl=${encodeURIComponent(returnUrl)}`);
    }
  }, [authLoading, user, router, locale]);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const data = await getReferralProgram();
    if (!data) {
      const fallbackCode = profile?.referralCode || (await ensureReferralCode(user.uid).catch(() => ""));
      setCode(fallbackCode || "");
      setProgram(null);
      setLoading(false);
      return;
    }
    setCode(data.code || "");
    setProgram(data);
    setLoading(false);
  }, [user, profile?.referralCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const rewardActive = Boolean(program?.reward.active);
  const rewardExpired = Boolean(program?.reward.granted && !program.reward.active);
  const qualified = program?.qualified ?? 0;
  const target = program?.threshold ?? 2;
  const expiryLabel = program?.reward.expiresAt
    ? new Date(program.reward.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : "";

  const share = async () => {
    if (needsOnboarding) { openOnboarding(); return; }
    if (!code) return;
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
    const inviteUrl = new URL(`${siteUrl}/${locale}/referral`);
    inviteUrl.searchParams.set("code", code);
    const text = `${t("shareText", { code })}\nDownload app: ${PLAY_STORE_URL}\nWeb: ${inviteUrl.toString()}`;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: t("shareTitle"), text, url: PLAY_STORE_URL });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Dismissed share sheet or clipboard unavailable: nothing to report.
    }
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  const apply = async () => {
    if (needsOnboarding) { openOnboarding(); return; }
    if (!user || !applyInput.trim()) return;
    setApplyBusy(true);
    setApplyMsg(null);
    try {
      const result = await applyReferral(user.uid, applyInput.trim().toUpperCase());
      if (result.status !== "rejected") {
        updateProfile({ referredBy: applyInput.trim().toUpperCase() });
      }
      const key =
        result.status === "qualified" ? "appliedQualified"
        : result.status === "pending" ? "appliedPending"
        : result.status === "review" ? "appliedReview"
        : result.status === "rejected" ? "appliedRejected"
        : "appliedQualified";
      setApplyMsg({ ok: result.status !== "rejected", text: t(key) });
      setApplyInput("");
      try { localStorage.removeItem("meetzo.pending-referral-code"); } catch { /* best effort */ }
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setApplyMsg({
        ok: false,
        text: /already applied/i.test(message) ? t("alreadyApplied") : (message || t("invalidCode")),
      });
    } finally {
      setApplyBusy(false);
    }
  };

  if (authLoading) return null;
  if (!user) return null;

  if (loading) {
    return (
      <div className="flex min-h-full items-center justify-center bg-surface">
        <Loading size="lg" label={tc("loading")} />
      </div>
    );
  }

  return (
    <div className="min-h-full bg-surface pb-16">
      <div className="mx-auto max-w-2xl px-4 py-4">
        <button
          onClick={() => router.push("/profile")}
          className="mb-4 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-primary-muted transition-colors hover:text-primary"
        >
          <ArrowLeft size={14} />
          {t("back")}
        </button>

        {needsOnboarding && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-50 px-4 py-3 text-amber-950">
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

        {/* Hero */}
        <div className="relative overflow-hidden rounded-3xl bg-primary px-5 py-6 text-white">
          <div
            className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full opacity-50"
            style={{ background: "radial-gradient(circle, rgba(212,175,55,0.55), transparent 68%)" }}
            aria-hidden
          />
          <div className="relative">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-accent ring-1 ring-white/15">
              <Sparkles size={12} />
              {t("badge")}
            </span>
            <h1 className="mt-3 max-w-[18rem] text-2xl font-semibold leading-snug tracking-tight">
              {t("title")}
            </h1>
            <p className="mt-2 text-[12.5px] leading-relaxed text-white/70">{t("subtitle")}</p>

            <div className="mt-5 flex items-center gap-2">
              {Array.from({ length: target }).map((_, index) => (
                <div key={index} className="flex flex-1 items-center gap-2 last:flex-none">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-full border text-[12px] font-semibold ${
                      index < qualified
                        ? "border-amber-400 bg-amber-400 text-primary"
                        : "border-white/25 bg-white/5 text-white/50"
                    }`}
                  >
                    {index < qualified ? <Check size={16} strokeWidth={3} /> : index + 1}
                  </span>
                  {index < target - 1 && <span className="h-px flex-1 bg-white/15" />}
                </div>
              ))}
              <span className="ml-2 text-[12px] font-medium text-white/70">
                {t("progress", { count: qualified, target })}
              </span>
            </div>

            {rewardActive ? (
              <div className="mt-4 rounded-2xl bg-emerald-400/15 px-3.5 py-3 text-[12px] leading-relaxed text-emerald-100 ring-1 ring-emerald-300/20">
                <p className="font-semibold">{t("activeTitle")}</p>
                <p className="mt-0.5 text-emerald-100/80">{t("activeBody", { date: expiryLabel })}</p>
              </div>
            ) : rewardExpired ? (
              <div className="mt-4 rounded-2xl bg-white/[0.06] px-3.5 py-3 text-[12px] leading-relaxed text-white/70 ring-1 ring-white/10">
                <p className="font-semibold text-white/90">{t("expiredTitle")}</p>
                <p className="mt-0.5">{t("expiredBody", { date: expiryLabel })}</p>
              </div>
            ) : null}
          </div>
        </div>

        {/* Invite code — always available on web & mobile */}
        <div className="mt-4 rounded-3xl border border-black/[0.07] bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-primary-muted">
              {t("codeLabel")}
            </p>
            <button
              onClick={() => void copyCode()}
              disabled={!code}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold text-primary-muted transition-colors hover:bg-black/[0.04] hover:text-primary disabled:opacity-40"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
          <div className="mt-2 rounded-2xl border border-dashed border-primary/20 bg-black/[0.02] px-4 py-4 text-center">
            <p className="select-all text-[26px] font-bold leading-none tracking-[0.28em] text-primary">
              {code || "—"}
            </p>
          </div>
          <button
            onClick={() => void share()}
            disabled={!code || needsOnboarding}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[12.5px] font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-40"
          >
            <Share2 size={15} />
            {t("share")}
          </button>
          <a
            href={PLAY_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-black/[0.1] bg-white px-4 py-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-black/[0.03]"
          >
            <Sparkles size={14} className="text-amber-600" />
            Download Meetzo on Google Play
          </a>
        </div>

        {/* Apply a friend's code — available on both web & app */}
        {!profile?.referredBy ? (
          <div className="mt-4 rounded-3xl border border-black/[0.07] bg-surface p-4">
            <h2 className="text-[13px] font-semibold text-primary">{t("enterCodeTitle")}</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-primary-muted">{t("enterCodeBody")}</p>
            <div className="mt-3 flex items-center gap-2">
              <input
                value={applyInput}
                onChange={(event) => setApplyInput(event.target.value.toUpperCase().slice(0, 20))}
                placeholder={t("codePlaceholder")}
                autoCapitalize="characters"
                className="min-w-0 flex-1 rounded-xl border border-black/[0.09] bg-surface px-3 py-2.5 text-[13px] font-semibold tracking-[0.12em] text-primary outline-none transition-colors placeholder:font-normal placeholder:tracking-normal placeholder:text-primary/30 focus:border-primary/40"
              />
              <button
                onClick={() => void apply()}
                disabled={applyBusy || !applyInput.trim() || needsOnboarding}
                className="inline-flex shrink-0 items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-40"
              >
                {applyBusy ? tc("processing") : t("applyCode")}
              </button>
            </div>
            {applyMsg && (
              <p className={`mt-2 text-[11.5px] font-medium ${applyMsg.ok ? "text-emerald-600" : "text-rose-500"}`}>
                {applyMsg.text}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-2.5 rounded-3xl border border-emerald-200 bg-emerald-50/60 p-4">
            <ShieldCheck size={18} className="shrink-0 text-emerald-600" />
            <p className="text-[11.5px] leading-relaxed text-emerald-800">{t("alreadyApplied")}</p>
          </div>
        )}

        {program && (
          <>
            {/* How it works */}
            <div className="mt-4 rounded-3xl border border-black/[0.07] bg-surface p-4">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-primary-muted">
                {t("howTitle")}
              </h2>
              <ol className="mt-3 space-y-3">
                {[1, 2, 3].map((step) => (
                  <li key={step} className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/[0.06] text-[11px] font-bold text-primary">
                      {step}
                    </span>
                    <p className="text-[12px] leading-relaxed text-primary-muted">{t(`step${step}`)}</p>
                  </li>
                ))}
              </ol>
            </div>

            {/* Invites */}
            <div className="mt-4 rounded-3xl border border-black/[0.07] bg-surface p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-primary-muted">
                  {t("invitesTitle")}
                </h2>
                {qualified > 0 && (
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 ring-1 ring-emerald-500/20">
                    {t("qualifiedCount", { count: qualified })}
                  </span>
                )}
              </div>

              {program.invites.length === 0 ? (
                <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-black/10 px-4 py-6 text-center">
                  <UserPlus size={22} className="text-primary/30" />
                  <p className="mt-2 text-[12px] leading-relaxed text-primary-muted">{t("noInvites")}</p>
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-black/[0.05]">
                  {program.invites.map((invite) => (
                    <li key={invite.id} className="py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/[0.06] text-[12px] font-semibold text-primary">
                          {initials(invite.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12.5px] font-semibold text-primary">
                            {invite.name || t("newMember")}
                          </p>
                          <p className="text-[10.5px] text-primary-muted">{formatDay(invite.invitedAt)}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${statusTone(invite.status)}`}>
                          {t(statusKey(invite.status))}
                        </span>
                      </div>
                      {(invite.status === "rejected" || invite.status === "review") && (
                        <p className="mt-1.5 pl-11 text-[10.5px] leading-relaxed text-primary-muted/80">
                          {t(reasonKey(invite.reason))}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Fair play */}
            <div className="mt-4 rounded-3xl border border-black/[0.07] bg-surface p-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted">
                <ShieldCheck size={14} className="text-emerald-500" />
                {t("fairTitle")}
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-primary-muted">{t("fairBody")}</p>
              <ul className="mt-2.5 space-y-1.5">
                {["ruleNew", "ruleOne", "ruleDevice"].map((key) => (
                  <li key={key} className="flex items-start gap-2 text-[11px] leading-relaxed text-primary-muted">
                    <Check size={12} className="mt-0.5 shrink-0 text-emerald-500" />
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[10.5px] text-primary-muted/70">
          <Crown size={12} className="text-amber-500" />
          {t("footer")}
        </p>
      </div>
    </div>
  );
}