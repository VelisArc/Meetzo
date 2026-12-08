"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Laptop, LogOut, Monitor, RefreshCw, Smartphone, Tablet } from "lucide-react";
import { apiFetch } from "@/lib/database";

interface DeviceSession {
  id: string;
  deviceInfo: string;
  platform: string;
  appVersion: string;
  startedAt: string | null;
  lastActiveAt: string | null;
  expiresAt: string | null;
  isCurrent: boolean;
}

function SessionIcon({ platform }: { platform: string }) {
  const value = platform.toLowerCase();
  if (value.includes("android") || value.includes("ios")) return <Smartphone className="h-5 w-5 text-slate-500" />;
  if (value.includes("ipad") || value.includes("tablet")) return <Tablet className="h-5 w-5 text-slate-500" />;
  if (value.includes("web") || value.includes("browser")) return <Monitor className="h-5 w-5 text-slate-500" />;
  return <Laptop className="h-5 w-5 text-slate-500" />;
}

export function SessionManager() {
  const t = useTranslations("settingsHub.sessions");
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/api/auth/sessions", { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as { sessions?: DeviceSession[]; error?: string };
      if (!response.ok) throw new Error(body.error || t("loadFailed"));
      setSessions(Array.isArray(body.sessions) ? body.sessions : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  async function revoke(id: string) {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(`/api/privacy/sessions/${encodeURIComponent(id)}`, { method: "DELETE", body: "{}" });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || t("revokeFailed"));
      setSessions((current) => current.filter((session) => session.id !== id));
      setNotice(t("revoked"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("revokeFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function revokeOthers() {
    setBusyId("others");
    setError("");
    setNotice("");
    try {
      const response = await apiFetch("/api/auth/sessions/revoke-others", { method: "POST", body: "{}" });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || t("revokeFailed"));
      setSessions((current) => current.filter((session) => session.isCurrent));
      setNotice(t("revokedOthers"));
      setConfirmAll(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("revokeFailed"));
    } finally {
      setBusyId(null);
    }
  }

  const otherSessions = sessions.filter((session) => !session.isCurrent);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{t("title")}</h3>
          <p className="mt-0.5 text-sm text-slate-500">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition-colors hover:bg-slate-50"
          >
            <RefreshCw size={13} />
            {t("refresh")}
          </button>
          {otherSessions.length > 0 && (
            confirmAll ? (
              <span className="flex items-center gap-2">
                <span className="text-xs text-rose-700">{t("confirmOthers")}</span>
                <button
                  type="button"
                  onClick={() => void revokeOthers()}
                  disabled={busyId === "others"}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
                >
                  {busyId === "others" ? t("working") : t("confirm")}
                </button>
                <button type="button" onClick={() => setConfirmAll(false)} className="text-sm text-slate-500 hover:underline">
                  {t("cancel")}
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAll(true)}
                className="flex items-center gap-1.5 rounded-lg border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50"
              >
                <LogOut size={13} />
                {t("revokeOthers")}
              </button>
            )
          )}
        </div>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>}

      {loading ? (
        <div className="animate-pulse space-y-3">
          {[...Array(3)].map((_, index) => (
            <div key={index} className="h-16 rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">{t("empty")}</p>
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {sessions.map((session) => (
            <div key={session.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-50">
                <SessionIcon platform={session.platform} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900">
                  {session.deviceInfo}
                  {session.isCurrent && (
                    <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">{t("thisDevice")}</span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {[session.platform, session.appVersion !== "unknown" ? session.appVersion : null].filter(Boolean).join(" · ")}
                  {session.lastActiveAt ? ` · ${t("lastActive")} ${new Date(session.lastActiveAt).toLocaleString()}` : ""}
                </p>
              </div>
              {!session.isCurrent && (
                <button
                  type="button"
                  onClick={() => void revoke(session.id)}
                  disabled={busyId === session.id}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  {busyId === session.id ? t("working") : t("revoke")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="text-xs leading-relaxed text-slate-500">{t("hint")}</p>
    </div>
  );
}