"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Bell, Clock, Globe, Loader2, Mail, MessageSquare, Smartphone } from "lucide-react";
import { apiFetch } from "@/lib/database";
import { SettingsShell } from "@/components/settings/SettingsShell";

const CATEGORIES = ["social", "match", "message", "event", "meetup", "safety", "billing", "gamification", "system"] as const;
type Category = (typeof CATEGORIES)[number];
type Channel = "inApp" | "push" | "email";

interface Preferences {
  inApp: Record<Category, boolean>;
  push: Record<Category, boolean>;
  email: Record<Category, boolean>;
  digestFrequency: "off" | "daily" | "weekly";
  digestHour: number;
  digestTimezone: string;
  updatedAt: string | null;
}

/** Safety and billing are transactional: the server refuses to switch them
 *  off, so the UI shows them locked instead of pretending they are optional. */
const LOCKED = new Set<Category>(["safety", "billing"]);

const defaultPreferences = (): Preferences => ({
  inApp: Object.fromEntries(CATEGORIES.map((category) => [category, true])) as Record<Category, boolean>,
  push: Object.fromEntries(CATEGORIES.map((category) => [category, true])) as Record<Category, boolean>,
  email: Object.fromEntries(CATEGORIES.map((category) => [category, false])) as Record<Category, boolean>,
  digestFrequency: "off",
  digestHour: 9,
  digestTimezone: "UTC",
  updatedAt: null,
});

const CHANNEL_META: Array<{ key: Channel; icon: typeof Bell; labelKey: string; hintKey: string }> = [
  { key: "inApp", icon: MessageSquare, labelKey: "channels.inApp", hintKey: "channels.inAppHint" },
  { key: "push", icon: Smartphone, labelKey: "channels.push", hintKey: "channels.pushHint" },
  { key: "email", icon: Mail, labelKey: "channels.email", hintKey: "channels.emailHint" },
];

function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function NotificationPreferencesPage() {
  const t = useTranslations("settingsHub.notifications");
  const [prefs, setPrefs] = useState<Preferences>(defaultPreferences);
  const [baseline, setBaseline] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/api/notifications/preferences", { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as Partial<Preferences> & { error?: string };
      if (!response.ok) throw new Error(body.error || t("loadFailed"));
      const merged: Preferences = {
        ...defaultPreferences(),
        ...body,
        inApp: { ...defaultPreferences().inApp, ...(body.inApp || {}) },
        push: { ...defaultPreferences().push, ...(body.push || {}) },
        email: { ...defaultPreferences().email, ...(body.email || {}) },
        digestTimezone: body.digestTimezone || localTimezone(),
      };
      setPrefs(merged);
      setBaseline(JSON.stringify(merged));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const dirty = useMemo(() => JSON.stringify(prefs) !== baseline, [prefs, baseline]);

  function toggle(channel: Channel, category: Category) {
    if (LOCKED.has(category)) return;
    setPrefs((current) => ({ ...current, [channel]: { ...current[channel], [category]: !current[channel][category] } }));
    setNotice("");
  }

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch("/api/notifications/preferences", {
        method: "PUT",
        body: JSON.stringify({
          inApp: prefs.inApp,
          push: prefs.push,
          email: prefs.email,
          digestFrequency: prefs.digestFrequency,
          digestHour: prefs.digestHour,
          digestTimezone: prefs.digestTimezone,
        }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || t("saveFailed"));
      setNotice(t("saved"));
      setBaseline(JSON.stringify(prefs));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsShell sectionKey="notifications" title={t("title")} description={t("subtitle")}>
      {error && <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {notice && <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>}

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-slate-500">
          <Loader2 size={15} className="animate-spin" />
          {t("loading")}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">{t("tableCategory")}</th>
                  {CHANNEL_META.map((channel) => (
                    <th key={channel.key} className="px-3 py-3 text-center font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">
                      <span className="flex flex-col items-center gap-1">
                        <channel.icon size={15} />
                        {t(channel.labelKey)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((category) => {
                  const locked = LOCKED.has(category);
                  return (
                    <tr key={category} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{t(`categories.${category}`)}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{t(`categories.${category}Hint`)}</p>
                        {locked && <p className="mt-0.5 text-[11px] font-medium text-amber-700">{t("locked")}</p>}
                      </td>
                      {CHANNEL_META.map((channel) => (
                        <td key={channel.key} className="px-3 py-3 text-center">
                          <label className="inline-flex cursor-pointer items-center">
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              checked={prefs[channel.key][category]}
                              disabled={locked}
                              onChange={() => toggle(channel.key, category)}
                              aria-label={`${t(`categories.${category}`)} · ${t(channel.labelKey)}`}
                            />
                          </label>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Clock size={15} className="text-slate-500" />
              {t("digestTitle")}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">{t("digestBody")}</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">{t("digestFrequency")}</span>
                <select
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={prefs.digestFrequency}
                  onChange={(event) => setPrefs((current) => ({ ...current, digestFrequency: event.target.value as Preferences["digestFrequency"] }))}
                >
                  <option value="off">{t("digestOff")}</option>
                  <option value="daily">{t("digestDaily")}</option>
                  <option value="weekly">{t("digestWeekly")}</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">{t("digestHour")}</span>
                <select
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={prefs.digestHour}
                  onChange={(event) => setPrefs((current) => ({ ...current, digestHour: Number(event.target.value) }))}
                >
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>{`${String(hour).padStart(2, "0")}:00`}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <Globe size={12} />
                  {t("digestTimezone")}
                </span>
                <input
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={prefs.digestTimezone}
                  onChange={(event) => setPrefs((current) => ({ ...current, digestTimezone: event.target.value }))}
                  placeholder="Asia/Kolkata"
                />
              </label>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">{t("digestHint")}</p>
          </div>

          <div className="flex items-center justify-end gap-3">
            <span className="text-xs text-slate-400">{t("updatedAt", { date: prefs.updatedAt ? new Date(prefs.updatedAt).toLocaleString() : "—" })}</span>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || !dirty}
              className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              {t("save")}
            </button>
          </div>
        </div>
      )}
    </SettingsShell>
  );
}