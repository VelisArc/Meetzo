"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, User } from "lucide-react";

export default function NameStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep } = useOnboarding();

  const handleSubmit = () => {
    if (data.fullName.trim().length >= 2) {
      nextStep();
    }
  };

  return (
    <div className="space-y-6">
      {/* Avatar Placeholder */}
      <div className="flex justify-center">
        <div className="relative">
          <div className="w-24 h-24 rounded-full bg-primary/5 border-2 border-dashed border-primary/20 flex items-center justify-center">
            <User size={32} className="text-primary/30" />
          </div>
          <div className="absolute -bottom-1 -right-1 w-8 h-8 bg-primary rounded-full flex items-center justify-center">
            <span className="text-white text-xs font-bold">1</span>
          </div>
        </div>
      </div>

      {/* Input */}
      <div>
        <label className="block text-xs font-medium text-primary-muted uppercase tracking-wider mb-2">
          {t("fullName")} <span className="text-rose-500">*</span>
        </label>
        <input
          type="text"
          value={data.fullName}
          onChange={(e) => updateData({ fullName: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          placeholder={t("enterName")}
          className="w-full px-4 py-3 bg-surface border border-primary/10 rounded-xl text-primary placeholder:text-primary-muted/50 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
          autoFocus
        />
        <p className="mt-2 text-xs text-primary-muted">
          {data.fullName.length < 2
            ? t("nameMin")
            : t("looksGood")}
        </p>
      </div>

      {/* Continue Button */}
      <button
        onClick={handleSubmit}
        disabled={data.fullName.trim().length < 2}
        className="w-full py-3.5 text-sm font-medium text-white bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
      >
        {t("continue")}
        <ArrowRight size={18} />
      </button>
    </div>
  );
}
