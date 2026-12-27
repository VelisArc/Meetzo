"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/database";

type Status = { enabled: boolean; backupCodesRemaining: number; lockedUntil: string | null };
type Setup = { secret: string; otpauthUrl: string };
type SecurityEvent = { id: string; type: string; at: string | null; ip?: string | null; device?: string | null };
type Action = "enable" | "disable" | "regenerate";

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const response = await apiFetch(path, body
    ? { method: "POST", body: JSON.stringify(body), cache: "no-store" }
    : { cache: "no-store" }, body ? 0 : 2);
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "");
  return data;
}

export function AccountSecurityPanel() {
  const t = useTranslations("accountSecurity");
  const locale = useLocale();
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const pageSize = 10;

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await request<Status>("/api/auth/2fa/status"));
    } catch {
      setError(t("loadFailed"));
    }
  }, [t]);

  const loadHistory = useCallback(async (start: number) => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const data = await request<{ events: SecurityEvent[]; total: number }>(
        `/api/auth/security/events?limit=${pageSize}&offset=${start}`);
      setEvents(data.events);
      setTotal(data.total);
      setOffset(start);
    } catch {
      setHistoryError(t("loadFailed"));
    } finally {
      setHistoryLoading(false);
    }
  }, [t]);

  useEffect(() => { void loadStatus(); void loadHistory(0); }, [loadStatus, loadHistory]);

  async function startSetup() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setSetup(await request<Setup>("/api/auth/2fa/setup", {}));
      setAction("enable");
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!action || !code.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const endpoint = action === "regenerate" ? "backup-codes" : action;
      const data = await request<{ backupCodes?: string[] }>(`/api/auth/2fa/${endpoint}`, { code: code.trim() });
      if (Array.isArray(data.backupCodes)) setCodes(data.backupCodes);
      setSetup(null);
      setAction(null);
      setCode("");
      setNotice(t("updated"));
      await Promise.all([loadStatus(), loadHistory(0)]);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  function selectAction(next: Action | null) {
    setAction(next);
    setSetup(null);
    setCode("");
    setError("");
    setNotice("");
  }

  const button = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
  const primary = "rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50";
  const date = (value: string | null) => {
    if (!value) return "";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleString(locale);
  };

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 text-slate-600" aria-hidden />
        <div>
          <h2 className="font-semibold text-slate-900">{t("title")}</h2>
          <p className="text-sm text-slate-500">{t("description")}</p>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {!status && error && <button className={button} disabled={busy} onClick={() => {
        setError("");
        void loadStatus();
      }}>{t("refresh")}</button>}
      {status && (
        <div className="space-y-3">
          <h3 className="font-medium text-slate-900">{t("twoFactor")}</h3>
          <p className="text-sm text-slate-600">{status.enabled
            ? `${t("enabled")} · ${t("remaining", { count: status.backupCodesRemaining })}`
            : t("disabled")}</p>
          {status.lockedUntil && <p className="text-sm text-amber-800">{date(status.lockedUntil)}</p>}
          {!action && codes.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {status.enabled ? <>
                <button className={button} disabled={busy} onClick={() => selectAction("disable")}>{t("disable")}</button>
                <button className={button} disabled={busy} onClick={() => selectAction("regenerate")}>{t("regenerate")}</button>
              </> : <button className={primary} disabled={busy} onClick={() => void startSetup()}>{t("setup")}</button>}
            </div>
          )}
        </div>
      )}
      {action && (
        <form onSubmit={submit} className="space-y-3 rounded-lg bg-slate-50 p-4">
          {setup && <div className="space-y-2">
            <p className="text-sm text-slate-700">{t("setupHelp")}</p>
            <p className="text-xs text-slate-500">{t("secret")}</p>
            <code className="block break-all rounded bg-white p-2 text-sm">{setup.secret}</code>
            {setup.otpauthUrl.startsWith("otpauth://totp/") &&
              <a className="text-sm text-blue-700 underline" href={setup.otpauthUrl}>{t("openAuthenticator")}</a>}
          </div>}
          {action === "regenerate" && <p className="text-sm text-amber-800">{t("regenerateHelp")}</p>}
          <label className="block text-sm font-medium text-slate-700">
            {t("code")}
            <input value={code} onChange={(event) => setCode(event.target.value.slice(0, 32))}
              autoComplete="one-time-code" required className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
          </label>
          <p className="text-xs text-slate-500">{action === "enable" || action === "regenerate" ? t("authenticatorCodeHelp") : t("codeHelp")}</p>
          <div className="flex gap-2">
            <button type="submit" className={primary} disabled={busy || !code.trim()}>{t(action)}</button>
            <button type="button" className={button} disabled={busy} onClick={() => selectAction(null)}>{t("cancel")}</button>
          </div>
        </form>
      )}
      {codes.length > 0 && <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
        <h3 className="font-semibold">{t("recoveryTitle")}</h3>
        <p className="text-sm">{t("recoveryHelp")}</p>
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm">{codes.map((item) => <li key={item}>{item}</li>)}</ul>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={() => {
            void navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true)).catch(() => setCopied(false));
          }}>{t(copied ? "copied" : "copy")}</button>
          <button className={primary} onClick={() => { setCodes([]); setCopied(false); }}>{t("saved")}</button>
        </div>
      </div>}
      <div className="space-y-3 border-t border-slate-200 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium text-slate-900">{t("history")}</h3>
          <button className={button} disabled={historyLoading} onClick={() => void loadHistory(0)}>{t("refresh")}</button>
        </div>
        {historyError && <p role="alert" className="text-sm text-red-700">{historyError}</p>}
        {!historyLoading && !historyError && events.length === 0 && <p className="text-sm text-slate-500">{t("historyEmpty")}</p>}
        <ul className="divide-y divide-slate-100">
          {events.map((event) => <li key={event.id} className="py-2 text-sm">
            <div className="text-slate-800">{t.has(`events.${event.type}`) ? t(`events.${event.type}`) : event.type}</div>
            <div className="text-xs text-slate-500">{[date(event.at), event.device, event.ip].filter(Boolean).join(" · ")}</div>
          </li>)}
        </ul>
        <div className="flex gap-2">
          <button className={button} disabled={historyLoading || offset === 0} onClick={() => void loadHistory(Math.max(0, offset - pageSize))}>{t("previous")}</button>
          <button className={button} disabled={historyLoading || offset + pageSize >= total} onClick={() => void loadHistory(offset + pageSize)}>{t("next")}</button>
        </div>
      </div>
    </section>
  );
}
