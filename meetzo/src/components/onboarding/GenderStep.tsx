"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft } from "lucide-react";
import type { ProfileGender } from "@/types/profile";

const genderOptions: { value: ProfileGender; labelKey: string; emoji: string }[] = [
  { value: "woman", labelKey: "woman", emoji: "♀" },
  { value: "man", labelKey: "man", emoji: "♂" },
  { value: "non_binary", labelKey: "nonBinary", emoji: "⚧" },
  { value: "prefer_not_to_say", labelKey: "preferNotToSay", emoji: "◉" },
];

export default function GenderStep() {
  const t = useTranslations("onboarding");
  const tl = useTranslations("labels");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const handleSubmit = () => {
    if (data.gender) {
      nextStep();
    }
  };

  return (
    <div className="space-y-6">
      {/* Gender Options */}
      <div className="grid grid-cols-2 gap-3">
        {genderOptions.map((option) => (
          <button
            key={option.value}
            onClick={() => updateData({ gender: option.value })}
            className={`p-4 rounded-xl border-2 text-left transition-all duration-200 ${
              data.gender === option.value
                ? "border-primary bg-primary/5"
                : "border-primary/10 bg-white hover:border-primary/30"
            }`}
          >
            <span className="text-2xl mb-2 block">{option.emoji}</span>
            <span className={`text-sm font-medium ${
              data.gender === option.value ? "text-primary" : "text-primary-muted"
            }`}>
              {tl(option.labelKey)}
            </span>
          </button>
        ))}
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
          disabled={!data.gender}
          className="flex-1 py-3.5 text-sm font-medium text-white bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {t("continue")}
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}
