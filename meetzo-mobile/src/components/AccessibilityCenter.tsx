"use client";

import { useCallback, useEffect, useState } from "react";
import { Accessibility, BookOpen, Check, Contrast, Eye, Loader2, RefreshCw, Waves } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import { applyAccessibilityPreferences, type AccessibilityPreferences } from "@/components/AccessibilityRuntime";

type Preset = { key: string; name: string; description: string; icon: string; settings: AccessibilityPreferences };
type PresetResponse = { presets?: Preset[] };
type PreferencesResponse = { preferences?: AccessibilityPreferences };

function enabled(value: unknown) { return value === true || value === 1 || value === "1"; }

export default function AccessibilityCenter() {
  const t = useTranslations("accessibilityCenter");
  const tc = useTranslations("common");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [preferences, setPreferences] = useState<AccessibilityPreferences>({});
  const [presets, setPresets] = useState<Preset[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [preferenceResponse, presetResponse] = await Promise.all([
        apiFetch("/api/accessibility/preferences"),
        apiFetch("/api/accessibility/presets"),
      ]);
      if (!preferenceResponse.ok || !presetResponse.ok) throw new Error("load_failed");
      const [preferenceData, presetData] = await Promise.all([
        preferenceResponse.json() as Promise<PreferencesResponse>,
        presetResponse.json() as Promise<PresetResponse>,
      ]);
      const next = preferenceData.preferences || {};
      setPreferences(next);
      setPresets(Array.isArray(presetData.presets) ? presetData.presets : []);
      applyAccessibilityPreferences(next);
    } catch {
      setError(t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { router.replace("/auth"); return; }
    void load();
  }, [authLoading, user, router, load]);

  async function save(field: keyof AccessibilityPreferences, value: number | string) {
    if (busy) return;
    setBusy(String(field)); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/accessibility/preferences", { method: "PUT", body: JSON.stringify({ [field]: value }) });
      if (!response.ok) throw new Error("save_failed");
      const next = { ...preferences, [field]: value };
      setPreferences(next);
      applyAccessibilityPreferences(next);
      setNotice(t("saved"));
    } catch {
      setError(t("saveFailed"));
    } finally { setBusy(""); }
  }

  async function applyPreset(preset: Preset) {
    if (busy) return;
    setBusy(preset.key); setError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/accessibility/presets/${encodeURIComponent(preset.key)}/apply`, { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { appliedSettings?: AccessibilityPreferences };
      if (!response.ok) throw new Error("preset_failed");
      const next = { ...preferences, ...(data.appliedSettings || preset.settings) };
      setPreferences(next);
      applyAccessibilityPreferences(next);
      setNotice(t("presetApplied"));
    } catch {
      setError(t("presetFailed"));
    } finally { setBusy(""); }
  }

  if (authLoading || loading) return <main className="mx-auto flex min-h-[55vh] max-w-3xl items-center justify-center px-4"><Loader2 className="animate-spin text-primary" size={26} /><span className="sr-only">{tc("loading")}</span></main>;

  const toggle = (key: keyof AccessibilityPreferences, label: string, icon: typeof Contrast) => {
    const Icon = icon;
    const on = enabled(preferences[key]);
    return <div key={String(key)} className="flex items-center gap-3 rounded-2xl border border-gray-100 p-4"><Icon className="shrink-0 text-primary" size={19} /><span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{label}</span><button type="button" aria-label={label} aria-pressed={on} disabled={Boolean(busy)} onClick={() => void save(key, on ? 0 : 1)} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-primary" : "bg-gray-300"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} /></button></div>;
  };

  const presetLabel = (key: string, fallback: string) => key === "high_contrast" ? t("presetHighContrast") : key === "motion_comfort" ? t("presetMotionComfort") : key === "reading_mode" ? t("presetReadingMode") : fallback;
  const presetIcon = (key: string) => key === "high_contrast" ? Contrast : key === "motion_comfort" ? Waves : BookOpen;

  return <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 pb-28 sm:py-10">
    <header className="flex items-start gap-3"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/5 text-primary"><Accessibility size={24} /></div><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary/60">{t("eyebrow")}</p><h1 className="mt-1 text-3xl font-bold text-primary">{t("title")}</h1><p className="mt-2 text-sm leading-relaxed text-gray-600">{t("intro")}</p></div><button aria-label={tc("refresh")} onClick={() => void load()} disabled={loading} className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-white text-primary disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button></header>
    {(notice || error) && <p role={error ? "alert" : "status"} className={`rounded-2xl px-4 py-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    <section className="rounded-3xl border border-primary/10 bg-white p-5 shadow-sm"><h2 className="text-lg font-bold text-gray-900">{t("presets")}</h2><p className="mt-1 text-xs text-gray-500">{t("presetDescription")}</p><div className="mt-4 grid gap-3 sm:grid-cols-3">{presets.map((preset) => { const Icon = presetIcon(preset.key); return <button key={preset.key} type="button" onClick={() => void applyPreset(preset)} disabled={Boolean(busy)} className="flex min-h-24 items-start gap-3 rounded-2xl border border-gray-200 p-4 text-left hover:border-primary/40 disabled:opacity-60"><Icon className="mt-0.5 shrink-0 text-primary" size={18} /><span className="min-w-0 flex-1"><strong className="block text-sm text-gray-900">{presetLabel(preset.key, preset.name)}</strong><span className="mt-1 block text-xs leading-relaxed text-gray-500">{t("presetDescription")}</span></span>{busy === preset.key ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} className="text-gray-300" />}</button>; })}</div></section>
    <section className="rounded-3xl border border-primary/10 bg-white p-5 shadow-sm"><h2 className="mb-4 text-lg font-bold text-gray-900">{t("visualComfort")}</h2><div className="space-y-3">{toggle("high_contrast_mode", t("highContrast"), Contrast)}{toggle("reduced_motion", t("reducedMotion"), Waves)}{toggle("reduced_transparency", t("reducedTransparency"), Eye)}
      <label className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-100 p-4"><BookOpen className="shrink-0 text-primary" size={19} /><span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{t("readingMode")}</span><button type="button" aria-label={t("readingMode")} aria-pressed={enabled(preferences.reading_mode)} disabled={Boolean(busy)} onClick={() => void save("reading_mode", enabled(preferences.reading_mode) ? 0 : 1)} className={`relative h-7 w-12 rounded-full transition-colors disabled:opacity-50 ${enabled(preferences.reading_mode) ? "bg-primary" : "bg-gray-300"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled(preferences.reading_mode) ? "translate-x-6" : "translate-x-1"}`} /></button></label>
      <label className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-100 p-4"><Accessibility className="shrink-0 text-primary" size={19} /><span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{t("textSize")}</span><select aria-label={t("textSize")} disabled={Boolean(busy)} value={String(preferences.font_scale || 1)} onChange={(event) => void save("font_scale", Number(event.target.value))} className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="1">100%</option><option value="1.125">112%</option><option value="1.25">125%</option><option value="1.5">150%</option><option value="1.75">175%</option><option value="2">200%</option></select></label>
      <label className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-100 p-4"><Eye className="shrink-0 text-primary" size={19} /><span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{t("focusIndicator")}</span><select aria-label={t("focusIndicator")} disabled={Boolean(busy)} value={preferences.focus_indicator_style === "thick" ? "thick" : "default"} onChange={(event) => void save("focus_indicator_style", event.target.value)} className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="default">{t("focusDefault")}</option><option value="thick">{t("focusThick")}</option></select></label>
    </div><p className="mt-4 text-xs leading-relaxed text-gray-500">{busy ? <span className="inline-flex items-center gap-2"><Loader2 size={13} className="animate-spin" />{tc("saving")}</span> : t("changesSavedAutomatically")}</p></section>
    <p className="px-1 text-[11px] leading-relaxed text-gray-500">{t("nativeAssistiveTechnology")}</p>
  </main>;
}
