"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { Check, ArrowLeft, Loader2, AlertCircle, Sparkles } from "lucide-react";

const AGE_OPTIONS = Array.from({ length: 43 }, (_, i) => i + 18);

export default function LookingForStep() {
  const t = useTranslations("onboarding");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { data, updateData, completeOnboarding, prevStep, goToStep, submitting } = useOnboarding();
  const [completeError, setCompleteError] = useState<string | null>(null);

  // Nothing is pre-selected here. This step used to seed itself with
  // everyone/18–50 "so the user is never stuck", which meant the answer was
  // already filled before anyone read the question — and the app stored it as
  // a real preference. The three picks below are the member's, or they are
  // empty and the button waits for them.
  const missing: string[] = [];
  if (!data.lookingFor) missing.push(t("whoLookingFor"));
  if (data.ageMin == null) missing.push(t("from"));
  if (data.ageMax == null) missing.push(t("to"));
  const isComplete = missing.length === 0;

  const handleComplete = async () => {
    if (submitting || !isComplete) return;
    setCompleteError(null);
    try {
      await completeOnboarding();
    } catch (err: unknown) {
      console.error("completeOnboarding error:", err);
      const msg = err instanceof Error ? err.message : "Failed to create account. Please check your details.";
      setCompleteError(msg);
    }
  };

  const setAgeMin = (val: number) => {
    updateData({
      ageMin: val,
      // Keep the top of the range only if it still makes sense.
      ageMax: data.ageMax != null && data.ageMax < val ? val : data.ageMax,
    });
  };

  const setAgeMax = (val: number) => {
    updateData({
      ageMax: val,
      ageMin: data.ageMin != null && data.ageMin > val ? val : data.ageMin,
    });
  };

  const rangeValid = data.ageMin == null || data.ageMax == null || data.ageMin <= data.ageMax;

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary">
          <Sparkles size={28} />
        </div>
      </div>

      {/* Looking For Gender */}
      <div>
        <label className="block text-[11px] font-semibold text-primary/70 uppercase tracking-wider mb-2">
          {t("whoLookingFor")} <span className="text-rose-500">*</span>
        </label>
        <div className="flex gap-2">
          {([
            { key: "everyone", labelKey: "everyone" },
            { key: "woman", labelKey: "women" },
            { key: "man", labelKey: "men" },
          ] as const).map(({ key, labelKey: lk }) => {
            const isSelected = data.lookingFor === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => updateData({ lookingFor: key })}
                className={`flex-1 py-3 text-sm font-semibold rounded-xl transition-all shadow-sm ${
                  isSelected
                    ? "bg-primary text-white scale-[1.02]"
                    : "bg-surface border border-primary/10 text-primary hover:bg-primary/5"
                }`}
              >
                {tl(lk)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Age Range */}
      <div>
        <label className="block text-[11px] font-semibold text-primary/70 uppercase tracking-wider mb-2">
          {t("ageRange")} <span className="text-rose-500">*</span>
        </label>
        <div className="flex gap-4">
          <div className="flex-1">
            <label className="block text-xs text-primary-muted mb-1">{t("from")}</label>
            <select
              value={data.ageMin ?? ""}
              onChange={(e) => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v)) setAgeMin(v); }}
              className={`w-full px-4 py-3 bg-surface border rounded-xl text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all ${data.ageMin == null ? "border-primary/25 text-primary-muted" : "border-primary/10 text-primary"}`}
            >
              <option value="" disabled>{tc("select")}</option>
              {AGE_OPTIONS.map((age) => (
                <option key={age} value={age}>{age}</option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label className="block text-xs text-primary-muted mb-1">{t("to")}</label>
            <select
              value={data.ageMax ?? ""}
              onChange={(e) => { const v = parseInt(e.target.value, 10); if (Number.isFinite(v)) setAgeMax(v); }}
              className={`w-full px-4 py-3 bg-surface border rounded-xl text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all ${data.ageMax == null ? "border-primary/25 text-primary-muted" : "border-primary/10 text-primary"}`}
            >
              <option value="" disabled>{tc("select")}</option>
              {AGE_OPTIONS.map((age) => (
                <option key={age} value={age}>{age}</option>
              ))}
            </select>
          </div>
        </div>
        {!rangeValid && (
          <p className="text-xs text-rose-500 mt-1.5">{t("ageRangeInvalid")}</p>
        )}
      </div>

      <p className="text-xs text-primary-muted text-center">{t("defaultPreference")}</p>

      {/* Error display if submission fails */}
      {completeError && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <p className="font-medium">{completeError}</p>
          </div>
          {completeError.toLowerCase().includes("location") && (
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="underline font-semibold hover:text-rose-700 pl-6"
            >
              Fix Location Step →
            </button>
          )}
          {completeError.toLowerCase().includes("photo") && (
            <button
              type="button"
              onClick={() => goToStep(4)}
              className="underline font-semibold hover:text-rose-700 pl-6"
            >
              Add Photos Step →
            </button>
          )}
        </div>
      )}

      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={prevStep}
          disabled={submitting}
          className="px-5 py-3.5 text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 disabled:opacity-40 rounded-xl flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={16} /> {t("back")}
        </button>
        <button
          type="button"
          onClick={handleComplete}
          disabled={submitting || !rangeValid || !isComplete}
          className="flex-1 py-3.5 text-sm font-semibold text-white bg-primary hover:bg-primary/90 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 shadow-md transition-all"
        >
          {submitting ? (
            <>
              <Loader2 size={18} className="animate-spin" />
              <span>{t("saving") || "Saving..."}</span>
            </>
          ) : (
            <>
              <span>{isComplete ? t("getStarted") : tc("select")}</span>
              {isComplete && <Check size={18} />}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
