"use client";

import { AlertTriangle, CheckCircle, ShieldAlert } from "lucide-react";

type SafetyAgreementModalProps = {
  onAgree: () => void;
};

export function SafetyAgreementModal({ onAgree }: SafetyAgreementModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/62 px-4 py-12 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-lg border border-border bg-surface-1 p-6 text-foreground shadow-[0_28px_90px_rgba(20,32,38,0.24)] md:p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-md bg-accent/12 text-accent">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h2 className="text-center font-heading text-2xl font-bold text-foreground">Safety agreement</h2>
        <p className="mt-3 text-center text-sm leading-7 text-muted">
          Review these boundaries before entering a live chat session.
        </p>

        <ul className="mt-6 space-y-4 text-sm leading-6 text-muted">
          <li className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">Accounts are required:</strong> moderation and reporting stay tied to your profile. Optional verification unlocks verified matching lanes.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">No scams or harassment:</strong> phishing, abuse, threats, impersonation, and manipulation are not allowed.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">Protect privacy:</strong> do not share sensitive details, record strangers without consent, or pressure anyone to stay.
            </span>
          </li>
        </ul>

        <div className="mt-8">
          <button
            onClick={onAgree}
            className="focus-ring flex w-full items-center justify-center gap-2 rounded-md bg-primary px-6 py-3.5 font-semibold text-white transition hover:bg-[var(--primary-strong)]"
          >
            <AlertTriangle className="h-5 w-5" />
            I understand
          </button>
        </div>
      </div>
    </div>
  );
}
