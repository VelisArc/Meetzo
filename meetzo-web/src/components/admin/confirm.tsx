"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, ArrowRight, Check, ShieldQuestion, X } from "lucide-react";

export type ConfirmTone = "primary" | "danger" | "success" | "warn";

export interface ConfirmDetail {
  label: string;
  value: ReactNode;
}

export interface ConfirmRequest {
  /** Short name of the action, e.g. "Reject verification". */
  title: ReactNode;
  description?: ReactNode;
  details?: ConfirmDetail[];
  /** Final button text on step two. */
  confirmLabel?: string;
  tone?: ConfirmTone;
  /** Replaces the default "applies immediately" warning on step two. */
  finalNote?: ReactNode;
}

type ConfirmFn = (request: ConfirmRequest) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function useConfirmAction(): ConfirmFn {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error("useConfirmAction must be used inside ConfirmProvider");
  return context;
}

interface Pending {
  request: ConfirmRequest;
  resolve: (confirmed: boolean) => void;
}

const TONE_ICON: Record<ConfirmTone, string> = {
  primary: "border-slate-200 bg-slate-50 text-slate-700",
  danger: "border-rose-200 bg-rose-50 text-rose-600",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-700",
};

const TONE_FINAL: Record<ConfirmTone, string> = {
  primary: "bg-slate-900 text-white hover:bg-slate-800",
  danger: "bg-rose-600 text-white hover:bg-rose-700",
  success: "bg-emerald-600 text-white hover:bg-emerald-700",
  warn: "bg-amber-600 text-white hover:bg-amber-700",
};

const TONE_BAR: Record<ConfirmTone, string> = {
  primary: "bg-slate-900",
  danger: "bg-rose-500",
  success: "bg-emerald-500",
  warn: "bg-amber-500",
};

/**
 * A two-step confirmation dialog for every console action.
 *
 * Step one restates the action and the row it touches; step two is the only
 * place the request is sent. The promise resolves false on cancel, Escape or a
 * backdrop click, so callers can `await` it and keep the handler unchanged.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const pendingRef = useRef<Pending | null>(null);
  const stepOneRef = useRef<HTMLButtonElement | null>(null);
  const stepTwoRef = useRef<HTMLButtonElement | null>(null);

  const confirm = useCallback<ConfirmFn>((request) => {
    // A second request replaces the first: resolve the old one as cancelled so
    // its caller never hangs.
    pendingRef.current?.resolve(false);
    return new Promise<boolean>((resolve) => {
      pendingRef.current = { request, resolve };
      setStep(1);
      setPending(pendingRef.current);
    });
  }, []);

  const settle = useCallback((confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    setStep(1);
    current?.resolve(confirmed);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") settle(false);
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [pending, settle]);

  useEffect(() => {
    if (!pending) return;
    const target = step === 1 ? stepOneRef.current : stepTwoRef.current;
    target?.focus();
  }, [pending, step]);

  const request = pending?.request;
  const tone = request?.tone ?? "primary";
  const finalLabel = request?.confirmLabel || "Yes, confirm";

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <div
          className="admin-ui fixed inset-0 z-[130] flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) settle(false);
          }}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
            className="admin-pop w-full max-w-md rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl"
          >
            <div className="flex items-start gap-3 border-b border-slate-100 px-4 py-3.5">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${TONE_ICON[tone]}`}>
                {tone === "danger" || tone === "warn" ? <AlertTriangle size={16} strokeWidth={2.1} /> : <ShieldQuestion size={16} strokeWidth={2.1} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                  Step {step} of 2 · {step === 1 ? "Review" : "Confirm"}
                </p>
                <p id="admin-confirm-title" className="mt-0.5 font-sans text-[16px] font-semibold leading-tight text-slate-900">
                  {step === 1 ? request.title : "Send this action?"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => settle(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="Cancel"
              >
                <X size={16} />
              </button>
            </div>

            <div className="h-[3px] w-full bg-slate-100">
              <div className={`h-full transition-[width] duration-200 ${TONE_BAR[tone]}`} style={{ width: step === 1 ? "50%" : "100%" }} />
            </div>

            <div className="space-y-3 px-4 py-4">
              {step === 1 ? (
                <>
                  <p className="text-[13px] leading-relaxed text-slate-500">
                    {request.description || "Check the details below before continuing. Nothing has been changed yet."}
                  </p>
                  {request.details && request.details.length > 0 && (
                    <dl className="rounded-lg border border-slate-200 bg-slate-50/60">
                      {request.details.map((detail, index) => (
                        <div
                          key={index}
                          className="flex items-start justify-between gap-4 border-b border-slate-100 px-3 py-2 last:border-0"
                        >
                          <dt className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{detail.label}</dt>
                          <dd className="min-w-0 break-words text-right text-[13px] font-semibold text-slate-900">{detail.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </>
              ) : (
                <>
                  <div className={`rounded-lg border px-3.5 py-3 text-[13px] leading-relaxed ${TONE_ICON[tone]}`}>
                    <p className="font-semibold">{request.title}</p>
                    <p className="mt-1">
                      {request.finalNote || "This takes effect immediately for live members and is recorded in the audit log."}
                    </p>
                  </div>
                  <p className="text-[12px] text-slate-500">
                    Press <strong className="font-semibold text-slate-900">{finalLabel}</strong> only if the details on the previous step were correct.
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3">
              {step === 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => settle(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                  >
                    Cancel
                  </button>
                  <button
                    ref={stepOneRef}
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Continue <ArrowRight size={12} strokeWidth={2.4} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    ref={stepTwoRef}
                    type="button"
                    onClick={() => setStep(1)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => settle(true)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${TONE_FINAL[tone]}`}
                  >
                    <Check size={12} strokeWidth={2.6} /> {finalLabel}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
