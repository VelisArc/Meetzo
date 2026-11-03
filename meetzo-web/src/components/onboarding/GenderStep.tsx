"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft } from "lucide-react";
import type { ProfileGender } from "@/types/profile";

const genderOptions: { value: ProfileGender; labelKey: string; symbol: string }[] = [
  { value: "woman", labelKey: "woman", symbol: "♀" },
  { value: "man", labelKey: "man", symbol: "♂" },
  { value: "non_binary", labelKey: "nonBinary", symbol: "⚧" },
  { value: "prefer_not_to_say", labelKey: "preferNotToSay", symbol: "◉" },
];

export default function GenderStep() {
  const t = useTranslations("onboarding");
  const tl = useTranslations("labels");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const handleSubmit = () => {
    if (data.gender) nextStep();
  };

  return (
    <div className="space-y-7">
      {/* Options */}
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label={t("genderOptions")}>
        {genderOptions.map((option) => {
          const selected = data.gender === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => updateData({ gender: option.value })}
              className={`flex flex-col items-start gap-3 border p-4 text-left transition-colors ${
                selected
                  ? "border-primary bg-primary text-white"
                  : "border-primary/15 bg-surface text-primary hover:border-primary/40"
              }`}
            >
              <span
                className={`text-lg leading-none ${
                  selected ? "text-white/80" : "text-primary-muted"
                }`}
                aria-hidden
              >
                {option.symbol}
              </span>
              <span className="text-[13px] font-medium">{tl(option.labelKey)}</span>
            </button>
          );
        })}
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
          disabled={!data.gender}
          className="flex flex-1 items-center justify-center gap-2 bg-primary py-3.5 text-[13px] font-medium tracking-wide text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-35 transition-colors"
        >
          {t("continue")}
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
