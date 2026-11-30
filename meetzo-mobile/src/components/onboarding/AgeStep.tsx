"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft, Calendar } from "lucide-react";

export default function AgeStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const age = Number(data.age.trim());
  const isValidAge = Number.isInteger(age) && age >= 18 && age <= 99;

  const handleSubmit = () => {
    if (isValidAge) {
      nextStep();
    }
  };

  return (
    <div className="space-y-6">
      {/* Age Display */}
      <div className="flex justify-center">
        <div className="w-28 h-28 rounded-full bg-primary/5 border-2 border-primary/10 flex flex-col items-center justify-center">
          <Calendar size={24} className="text-primary/40 mb-1" />
          <span className="text-3xl font-bold text-primary">
            {data.age || "?"}
          </span>
        </div>
      </div>

      {/* Input */}
      <div>
        <label className="block text-xs font-medium text-primary-muted uppercase tracking-wider mb-2">
          {t("yourAge")} <span className="text-rose-500">*</span>
        </label>
        <input
          type="number"
          value={data.age}
          onChange={(e) => updateData({ age: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          placeholder={t("enterAge")}
          min={18}
          max={99}
          className="w-full px-4 py-3 bg-surface border border-primary/10 rounded-xl text-primary text-center text-2xl font-bold placeholder:text-primary-muted/50 placeholder:font-normal placeholder:text-base focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
          autoFocus
        />
        <p className="mt-2 text-xs text-center text-primary-muted">
          {data.age && !isValidAge
            ? t("mustBe18")
            : t("mustBe18Sub")}
        </p>
      </div>

      {/* Navigation */}
      <div className="flex gap-3">
        <button
          onClick={prevStep}
          className="px-5 py-3.5 text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 rounded-xl flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={18} />
          {t("back")}
        </button>
        <button
          onClick={handleSubmit}
          disabled={!isValidAge}
          className="flex-1 py-3.5 text-sm font-medium text-white bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {t("continue")}
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}
