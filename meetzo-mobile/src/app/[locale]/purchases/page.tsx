"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Crown,
  Loader2,
  Receipt,
  ShieldX,
  XCircle,
  Zap,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { PLANS_BY_ID } from "@/lib/plans";

interface RefundRequestState {
  id: string;
  status: "pending" | "approved" | "declined" | "cancelled";
  adminNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

interface PurchaseRow {
  id: string;
  planId: string | null;
  planName: string | null;
  amount: number;
  currency: string | null;
  provider: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
  refundOf: string | null;
  refundReason: string | null;
  refundedAmount: number;
  remainingRefundable: number;
  entitlementRevoked: boolean;
  refundRequest: RefundRequestState | null;
  canRequestRefund: boolean;
  needsStoreRefund: boolean;
}

function fmtMoney(paise: number | null | undefined): string {
  return `₹${((paise || 0) / 100).toLocaleString("en-IN")}`;
}

function providerLabel(provider: string): string {
  const p = (provider || "razorpay").toLowerCase();
  if (p === "payu") return "PayU";
  if (p === "razorpay") return "Razorpay";
  if (p === "revenuecat") return "Google Play / App Store";
  return provider;
}

export default function PurchasesPage() {
  const t = useTranslations("purchases");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [rows, setRows] = useState<PurchaseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);
  const [cancelArmFor, setCancelArmFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(getApiUrl("/api/billing/history"), {
        headers: { Authorization: `Bearer ${idToken}` },
        credentials: "include",
      });
      const data = (await res.json().catch(() => null)) as { purchases?: PurchaseRow[]; error?: string } | null;
      if (!res.ok) throw new Error(data?.error || t("loadFailed"));
      setRows(data?.purchases ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("loadFailed"));
    }
  }, [user, t]);

  useEffect(() => {
    if (!authLoading && !user) router.replace("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  // The two-tap cancel arm expires on its own so a stray tap later can't cancel.
  useEffect(() => {
    if (!cancelArmFor) return;
    const timer = setTimeout(() => setCancelArmFor(null), 3200);
    return () => clearTimeout(timer);
  }, [cancelArmFor]);

  const submitRefundRequest = async (paymentId: string) => {
    if (!user || busyId) return;
    const text = reason.trim();
    if (text.length < 8) {
      setFormError(t("requestFailed"));
      return;
    }
    setBusyId(paymentId);
    setFormError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(getApiUrl("/api/billing/refund-request"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        credentials: "include",
        body: JSON.stringify({ paymentId, reason: text }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || t("requestFailed"));
      setSentNote(t("requestSent"));
      setReasonFor(null);
      setReason("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("requestFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const cancelRefundRequest = async (requestId: string) => {
    if (!user || busyId) return;
    setBusyId(requestId);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(getApiUrl("/api/billing/refund-request/cancel"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        credentials: "include",
        body: JSON.stringify({ id: requestId }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || t("cancelFailed"));
      setCancelArmFor(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cancelFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const dateFmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "");

  const statusLabel = (status: string): { text: string; cls: string } => {
    const s = (status || "").toLowerCase();
    if (s === "captured") return { text: t("statusPaid"), cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    if (s === "refunded") return { text: t("statusRefunded"), cls: "bg-amber-50 text-amber-700 border-amber-200" };
    if (s === "partially_refunded") return { text: t("partiallyRefunded"), cls: "bg-sky-50 text-sky-700 border-sky-200" };
    if (s === "failed") return { text: t("statusFailed"), cls: "bg-rose-50 text-rose-700 border-rose-200" };
    return { text: t("statusCreated"), cls: "bg-gray-100 text-gray-600 border-gray-200" };
  };

  if (authLoading || !user) {
    return <div className="mx-auto flex max-w-2xl items-center justify-center px-4 py-24"><Loader2 className="h-6 w-6 animate-spin text-primary/60" /></div>;
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 pb-24">
      {/* Header */}
      <div className="mb-6 flex items-start gap-3">
        <button type="button" onClick={() => router.back()} aria-label={tc("back")} className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 transition-colors hover:bg-gray-50">
          <ArrowLeft size={16} />
        </button>
        <div>
          <h1 className="text-[22px] font-bold leading-tight tracking-tight text-gray-900">{t("title")}</h1>
          <p className="mt-0.5 text-[13px] leading-snug text-gray-500">{t("subtitle")}</p>
        </div>
      </div>

      {sentNote && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] text-emerald-800">
          <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
          <span>{sentNote}</span>
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
          <XCircle size={15} className="mt-0.5 shrink-0" />
          <span>{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>{tc("retry")}</button></span>
        </div>
      )}

      {rows === null && !error ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-primary/60" /></div>
      ) : rows !== null && rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-200 px-6 py-16 text-center">
          <Receipt size={26} className="text-gray-300" />
          <div>
            <p className="text-[15px] font-semibold text-gray-800">{t("empty")}</p>
            <p className="mx-auto mt-1 max-w-xs text-[13px] leading-snug text-gray-500">{t("emptyHint")}</p>
          </div>
        </div>
      ) : (
        <ul className="space-y-3">
          {rows?.map((row) => {
            const isRefundRow = row.amount < 0;
            const plan = row.planId ? PLANS_BY_ID[row.planId] : undefined;
            const isSubscription = plan?.type === "subscription";
            const request = row.refundRequest;
            const busy = busyId === row.id || (request ? busyId === request.id : false);
            const chip = statusLabel(row.status);
            return (
              <li key={row.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isRefundRow ? "bg-amber-50 text-amber-600" : isSubscription ? "bg-amber-50 text-amber-600" : "bg-sky-50 text-sky-600"}`}>
                      {isRefundRow ? <Receipt size={18} /> : isSubscription ? <Crown size={18} /> : <Zap size={18} />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-gray-900">{row.planName || row.planId || t("title")}</p>
                      <p className="mt-0.5 text-[11px] text-gray-500">
                        {dateFmt(row.paidAt || row.createdAt)} · {providerLabel(row.provider)}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`text-[14px] font-bold tabular-nums ${isRefundRow ? "text-amber-700" : "text-gray-900"}`}>
                      {isRefundRow ? "−" : ""}{fmtMoney(Math.abs(row.amount))}
                    </p>
                    <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${chip.cls}`}>{chip.text}</span>
                  </div>
                </div>

                {/* Refund rows */}
                {isRefundRow ? (
                  <div className="mt-2.5 border-t border-gray-100 pt-2 text-[12px] leading-snug text-gray-600">
                    {row.refundReason ? <p>{row.refundReason}</p> : null}
                  </div>
                ) : (
                  <>
                    {row.refundedAmount > 0 && (
                      <p className="mt-2.5 border-t border-gray-100 pt-2 text-[12px] font-medium text-amber-700">
                        −{fmtMoney(row.refundedAmount)} {t("statusRefunded").toLowerCase()}
                      </p>
                    )}

                    {/* Request state / CTA */}
                    <div className="mt-2.5">
                      {request?.status === "pending" ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-800"><Loader2 size={12} className="animate-spin" />{t("pending")}</span>
                          <span className="text-[11px] text-amber-700">{dateFmt(request.createdAt)}</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (cancelArmFor === request.id) void cancelRefundRequest(request.id);
                              else setCancelArmFor(request.id);
                            }}
                            className="ml-auto inline-flex h-7 shrink-0 items-center rounded-full border border-amber-300 bg-white px-2.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50"
                          >
                            {cancelArmFor === request.id ? t("cancelConfirm") : t("cancelRequest")}
                          </button>
                        </div>
                      ) : request?.status === "approved" ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-semibold text-emerald-800">
                          <CheckCircle2 size={13} />{t("approved")}
                          {request.adminNote ? <span className="w-full font-normal text-emerald-700">{request.adminNote}</span> : null}
                        </div>
                      ) : request?.status === "declined" ? (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
                          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-rose-800"><XCircle size={13} />{t("declined")}</p>
                          {request.adminNote ? <p className="mt-1 text-[12px] leading-snug text-rose-700">{request.adminNote}</p> : null}
                          {row.canRequestRefund && reasonFor !== row.id && (
                            <button type="button" onClick={() => { setReasonFor(row.id); setReason(""); setFormError(null); }} className="mt-1.5 text-[11px] font-semibold text-rose-800 underline">
                              {t("refund")}
                            </button>
                          )}
                        </div>
                      ) : row.remainingRefundable <= 0 && row.refundedAmount > 0 ? (
                        <p className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-[12px] font-medium text-gray-600"><ShieldX size={13} />{t("alreadyRefunded")}</p>
                      ) : row.canRequestRefund && reasonFor !== row.id ? (
                        <button
                          type="button"
                          onClick={() => { setReasonFor(row.id); setReason(""); setFormError(null); }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3.5 text-[12px] font-semibold text-gray-800 transition-colors hover:border-gray-400 hover:bg-gray-50"
                        >
                          {t("refund")}
                        </button>
                      ) : row.needsStoreRefund ? (
                        <p className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] leading-snug text-gray-600">{t("storeNote")}</p>
                      ) : null}
                    </div>

                    {/* Inline refund-reason form */}
                    {reasonFor === row.id && row.canRequestRefund && (
                      <div className="mt-2.5 rounded-xl border border-gray-200 bg-gray-50 p-3">
                        <label htmlFor={`reason-${row.id}`} className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{t("reasonLabel")}</label>
                        <textarea
                          id={`reason-${row.id}`}
                          value={reason}
                          maxLength={500}
                          rows={3}
                          autoFocus
                          onChange={(e) => setReason(e.target.value)}
                          placeholder={t("reasonPlaceholder")}
                          className="mt-1.5 w-full resize-none rounded-lg border border-gray-200 bg-white p-2.5 text-[13px] text-gray-900 outline-none placeholder:text-gray-400 focus:border-gray-400"
                        />
                        {formError && <p className="mt-1.5 text-[12px] font-medium text-rose-600">{formError}</p>}
                        <div className="mt-2 flex items-center justify-end gap-2">
                          <button type="button" onClick={() => setReasonFor(null)} className="h-8 rounded-full px-3 text-[12px] font-semibold text-gray-500 transition-colors hover:bg-gray-100">{tc("cancel")}</button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void submitRefundRequest(row.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-900 px-4 text-[12px] font-semibold text-white transition-colors hover:bg-gray-800 disabled:opacity-50"
                          >
                            {busyId === row.id ? <Loader2 size={12} className="animate-spin" /> : null}{t("sendRequest")}
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
