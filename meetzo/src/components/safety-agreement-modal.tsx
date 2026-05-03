"use client";

import { AlertTriangle, CheckCircle, ShieldAlert } from "lucide-react";

type SafetyAgreementModalProps = {
  onAgree: () => void;
};

export function SafetyAgreementModal({ onAgree }: SafetyAgreementModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-12 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-3xl border border-red-500/30 bg-slate-900 p-6 shadow-2xl md:p-8">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/20 text-red-500">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <h2 className="text-center font-heading text-2xl font-bold text-white">Strict Safety Agreement</h2>
        <p className="mt-3 text-center text-sm text-slate-300">
          Meetzo is a safe platform with a strict 0-tolerance policy. You must agree to these terms before entering.
        </p>

        <ul className="mt-6 space-y-4 text-sm text-slate-300">
          <li className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <span>
              <strong>Identity Verification is Mandatory:</strong> You must verify your identity. Fake profiles, impersonation, and catfishing result in an instant ban.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <span>
              <strong>No Scams or Harassment:</strong> Any attempts at scams, phishing, abuse, or harassment will be immediately blocked and reported.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <span>
              <strong>No Adult Content or Recording:</strong> Nudity, sexual content, and recording without permission are strictly prohibited.
            </span>
          </li>
        </ul>

        <div className="mt-8">
          <button
            onClick={onAgree}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-red-600 px-6 py-3.5 font-semibold text-white transition hover:bg-red-700"
          >
            <AlertTriangle className="h-5 w-5" />
            I Agree and Understand
          </button>
        </div>
      </div>
    </div>
  );
}
