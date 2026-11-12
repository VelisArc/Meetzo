"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Gift, ShieldCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";

export default function ReferralInvitePage() {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("code")?.trim().toUpperCase() || "";
    if (/^[A-Z0-9]{4,20}$/.test(value)) {
      setCode(value);
      // The invited member signs up later (on the web or in the app); keep
      // the code so sign-in can attribute the invite automatically.
      try { window.localStorage.setItem("meetzo.pending-referral-code", value); } catch { /* storage unavailable */ }
    }
  }, []);

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The code remains selectable when clipboard access is unavailable.
    }
  };

  return (
    <main className="min-h-screen bg-[#f7f8fa] px-4 py-12 text-slate-900 sm:py-20">
      <section className="mx-auto max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-slate-950 px-6 py-8 text-white sm:px-8">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
            <Gift size={21} />
          </span>
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">Meetzo invite</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">A friend invited you.</h1>
          <p className="mt-3 text-sm leading-6 text-white/70">
            Open Meetzo on your phone and enter this code. New members who complete a profile help their friend unlock a free month of Premium.
          </p>
        </div>

        <div className="p-6 sm:p-8">
          <label htmlFor="invite-code" className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
            Your invite code
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="invite-code"
              readOnly
              value={code}
              placeholder="Invite code unavailable"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.2em] text-slate-900 outline-none placeholder:text-sm placeholder:font-normal placeholder:tracking-normal"
            />
            <button
              type="button"
              onClick={() => void copyCode()}
              disabled={!code}
              className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          <div className="mt-5 flex gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-sm leading-6 text-emerald-900">
            <ShieldCheck size={18} className="mt-1 shrink-0 text-emerald-700" />
            <p>The Premium trial is redeemed in the Meetzo mobile app. Sign up there, finish your profile, then apply this code from Invite friends.</p>
          </div>

          <Link href="/welcome" className="mt-6 inline-flex text-sm font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-slate-950">
            Visit Meetzo
          </Link>
        </div>
      </section>
    </main>
  );
}
