"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { Check, ArrowLeft, Loader2 } from "lucide-react";

const AGE_OPTIONS = Array.from({ length: 43 }, (_, i) => i + 18);

export default function LookingForStep() {
  const t = useTranslations("onboarding");
  const tl = useTranslations("labels");
  const { data, updateData, completeOnboarding, prevStep, submitting } = useOnboarding();

  const handleComplete = () => {
    if (submitting) return;
    if (data.lookingFor && data.ageMin != null && data.ageMax != null && data.ageMin <= data.ageMax) {
      void completeOnboarding();
    }
  };

  // Keep the range valid — picking a "from" above the current "to" pulls the
  // "to" up with it, and vice versa.
  const setAgeMin = (val: number) => {
    updateData({ ageMin: val, ageMax: data.ageMax != null && data.ageMax < val ? val : data.ageMax });
  };
  const setAgeMax = (val: number) => {
    updateData({ ageMax: val, ageMin: data.ageMin != null && data.ageMin > val ? val : data.ageMin });
  };

  const rangeValid = data.ageMin != null && data.ageMax != null && data.ageMin <= data.ageMax;

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="w-20 h-20 rounded-full bg-primary/5 flex items-center justify-center">
          <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="text-primary/40">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        </div>
      </div>

      {/* Looking For Gender */}
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">
          {t("whoLookingFor")} <span className="text-rose-500">*</span>
        </label>
        <div className="flex gap-2">
          {([{ key: "everyone", labelKey: "everyone" }, { key: "woman", labelKey: "women" }, { key: "man", labelKey: "men" }] as const).map(({ key, labelKey: lk }) => (
            <button
              key={key}
              onClick={() => updateData({ lookingFor: key })}
              className={`flex-1 py-3 text-sm font-semibold rounded-xl transition-all ${data.lookingFor === key ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
            >
              {tl(lk)}
            </button>
          ))}
        </div>
      </div>

      {/* Age Range */}
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">
          {t("ageRange")} <span className="text-rose-500">*</span>
        </label>
        <div className="flex gap-4">
          <div className="flex-1">
            <label className="block text-xs text-gray-500 mb-1">{t("from")}</label>
            <select
              value={data.ageMin ?? ""}
              onChange={(e) => setAgeMin(parseInt(e.target.value))}
              className={`w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-gray-400 ${data.ageMin == null ? "text-gray-400" : "text-gray-900"}`}
            >
              <option value="" disabled>{t("selectAge")}</option>
              {AGE_OPTIONS.map((age) => (
                <option key={age} value={age}>{age}</option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label className="block text-xs text-gray-500 mb-1">{t("to")}</label>
            <select
              value={data.ageMax ?? ""}
              onChange={(e) => setAgeMax(parseInt(e.target.value))}
              className={`w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-gray-400 ${data.ageMax == null ? "text-gray-400" : "text-gray-900"}`}
            >
              <option value="" disabled>{t("selectAge")}</option>
              {AGE_OPTIONS.map((age) => (
                <option key={age} value={age}>{age}</option>
              ))}
            </select>
          </div>
        </div>
        {!rangeValid && data.ageMin != null && data.ageMax != null && (
          <p className="text-xs text-rose-500 mt-1.5">{t("ageRangeInvalid")}</p>
        )}
      </div>

      <p className="text-xs text-gray-400">{t("defaultPreference")}</p>

      <div className="flex gap-3">
        <button
          onClick={prevStep}
          disabled={submitting}
          className="px-5 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 disabled:opacity-40 rounded-xl flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={16} /> {t("back")}
        </button>
        <button
          onClick={handleComplete}
          disabled={submitting || !data.lookingFor || data.ageMin == null || data.ageMax == null || !rangeValid}
          className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {submitting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>{t("saving") || "Saving..."}</span>
            </>
          ) : (
            <>
              <span>{t("getStarted")}</span>
              <Check size={16} />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
