"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, ShieldAlert, X } from "lucide-react";

import { allPremiumReportReasons, premiumReportReasons } from "@/shared/meetzo-governance.mjs";

type ReportDialogProps = {
  open: boolean;
  mode: "text" | "video";
  reporterUid: string | null;
  targetUid: string | null;
  isPremium: boolean;
  context?: string;
  onClose: () => void;
  onSubmitted: () => void;
};

export function ReportDialog({
  open,
  mode,
  reporterUid,
  targetUid,
  isPremium,
  context,
  onClose,
  onSubmitted,
}: ReportDialogProps) {
  const [selectedReason, setSelectedReason] = useState<string>(allPremiumReportReasons[0]);
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }

    setSelectedReason(allPremiumReportReasons[0]);
    setDetails("");
    setSubmitting(false);
    setError("");
  }, [open]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!isPremium || !reporterUid || !targetUid) {
      setError("Premium reporting is only available during an active verified match.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode,
          reason: selectedReason,
          reporterUid,
          targetUid,
          details,
          context,
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || "Unable to submit your report right now.");
      }

      onSubmitted();
      onClose();
    } catch (submissionError) {
      const message =
        submissionError instanceof Error ? submissionError.message : "Unable to submit your report right now.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return null;
  }

  const specialReasonSet = new Set(premiumReportReasons);

  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-black/55 px-4 py-6">
      <div className="flex min-h-full items-center justify-center">
        <div className="w-full max-w-2xl rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-4 shadow-[0_40px_120px_rgba(15,23,42,0.16)] md:p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-brand-pink/30 bg-background px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-brand-cyan">
                <ShieldAlert className="h-4 w-4" />
                Report user
              </div>
              <h2 className="mt-4 font-heading text-[1.9rem] font-semibold text-white font-medium sm:text-[2.2rem]">
                Tell us what happened
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-7 text-muted md:text-base">
                Premium reports help moderation review harmful behavior faster. Identity-related action only triggers
                after repeated feedback from multiple premium members, not from a single report.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-glass-border bg-glass backdrop-blur-xl p-2 text-muted transition hover:text-white font-medium"
              aria-label="Close report dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-6">
            <div className="grid gap-3 md:grid-cols-2">
              {allPremiumReportReasons.map((reason) => {
                const isActive = selectedReason === reason;
                const isSpecialReason = specialReasonSet.has(reason);

                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSelectedReason(reason)}
                    className={`rounded-2xl border px-4 py-4 text-left text-sm transition ${
                      isActive
                        ? "border-[#d06242] bg-[#fff4ed] text-white font-medium"
                        : "border-glass-border bg-[#faf8f5] text-muted hover:border-black/20 hover:text-white font-medium"
                    }`}
                  >
                    <span className="block font-medium">{reason}</span>
                    <span className="mt-1 block text-xs leading-5 text-muted">
                      {isSpecialReason ? "Premium identity review signal" : "Standard safety moderation signal"}
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="block">
              <span className="mb-3 block text-sm font-medium text-white font-medium">Extra context</span>
              <textarea
                rows={5}
                value={details}
                onChange={(event) => setDetails(event.target.value)}
                placeholder="Add any detail that would help moderation review the report."
                className="w-full rounded-2xl border border-glass-border bg-[#faf8f5] px-4 py-3 text-base text-white font-medium outline-none transition focus:border-[#d7ab95] focus:ring-2 focus:ring-[#e8c7b8] sm:text-sm"
              />
            </label>

            {error ? (
              <div className="rounded-2xl border border-red-200 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>
            ) : null}

            <div className="flex flex-col gap-3 border-t border-glass-border pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm leading-6 text-muted">
                False or abusive reporting may also lead to moderation action, and free members do not get this report channel.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full border border-glass-border bg-glass backdrop-blur-xl px-5 py-3 text-sm font-medium text-white font-medium transition hover:bg-white/10/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-pink hover:bg-brand-pink/80 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-pink/80 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
                  Submit and skip
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
