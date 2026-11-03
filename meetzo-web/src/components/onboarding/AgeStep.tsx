"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft } from "lucide-react";

export default function AgeStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const age = parseInt(data.age);
  const isValidAge = !isNaN(age) && age >= 18 && age <= 99;

  const handleSubmit = () => {
    if (isValidAge) nextStep();
  };

  return (
    <div className="space-y-7">
      {/* Live age display */}
      <div className="flex flex-col items-center justify-center bg-surface-muted px-5 py-8">
        <span className="font-serif text-[52px] leading-none text-primary">
          {data.age || "—"}
        </span>
        <span className="mt-2 text-[11px] tracking-[0.14em] text-primary-muted">
          {t("yearsOld")}
        </span>
      </div>

      {/* Field */}
      <div>
        <label
          htmlFor="onboarding-age"
          className="mb-2 block text-[12px] font-medium text-primary"
        >
          {t("yourAge")}
        </label>
        <input
          id="onboarding-age"
          type="number"
          value={data.age}
          onChange={(e) => updateData({ age: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          placeholder={t("enterAge")}
          min={18}
          max={99}
          inputMode="numeric"
          className="w-full border border-primary/15 bg-surface px-4 py-3.5 text-[15px] text-primary placeholder:text-primary-muted/45 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/15 transition-colors"
          autoFocus
        />
        <p
          className={`mt-2 text-[11px] ${
            data.age && !isValidAge ? "text-rose-600" : "text-primary-muted"
          }`}
          aria-live="polite"
        >
          {data.age && !isValidAge ? t("mustBe18") : t("mustBe18Sub")}
        </p>
      </div>

      {/* Navigation */}
      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={prevStep}
          className="flex items-center gap-2 border border-primary/15 px-5 py-3.5 text-[13px] font-medium text-primary hover:bg-surface-muted transition-colors"
        >
          <ArrowLeft size={16} />
          {t("back")}
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!isValidAge}
          className="flex flex-1 items-center justify-center gap-2 bg-primary py-3.5 text-[13px] font-medium tracking-wide text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-35 transition-colors"
        >
          {t("continue")}
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
