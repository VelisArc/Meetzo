"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { defaultInterests } from "@/types/profile";
import ChipGroup from "./ChipGroup";

export default function InterestsStep() {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const toggleInterest = (val: string) => {
    const current = data.interests || [];
    const next = current.includes(val) ? current.filter((x) => x !== val) : [...current, val];
    updateData({ interests: next });
  };

  return (
    <div className="space-y-5">
      <ChipGroup
        label={t("interests")}
        options={defaultInterests.map((i) => ({ value: i, label: i }))}
        selected={data.interests}
        onToggle={toggleInterest}
        count={tc("selected", { count: String(data.interests.length) })}
      />

      <div className="flex gap-3 pt-1">
        <button onClick={prevStep} className="px-5 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center gap-2 transition-all">
          <ArrowLeft size={16} /> {t("back")}
        </button>
        <button onClick={nextStep}
          className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {t("continue")} <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}