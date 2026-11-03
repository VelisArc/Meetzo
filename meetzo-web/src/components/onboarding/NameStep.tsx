"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, Check, User } from "lucide-react";

export default function NameStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep } = useOnboarding();

  const name = data.fullName.trim();
  const isValid = name.length >= 2;
  const initial = name ? name.charAt(0).toUpperCase() : "";

  const handleSubmit = () => {
    if (isValid) nextStep();
  };

  return (
    <div className="space-y-7">
      {/* Live profile preview — quiet, flat, no decorative chrome */}
      <div className="flex items-center gap-4 bg-surface-muted px-5 py-5">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary">
          {initial ? (
            <span className="font-serif text-[22px] leading-none text-white">{initial}</span>
          ) : (
            <User size={20} className="text-white/60" />
          )}
        </div>
        <div className="min-w-0">
          <p
            className={`truncate text-[15px] ${
              name ? "font-serif text-lg text-primary" : "text-primary-muted"
            }`}
          >
            {name || t("yourNamePreview")}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-primary-muted">
            {t("namePreviewCaption")}
          </p>
        </div>
      </div>

      {/* Field */}
      <div>
        <label
          htmlFor="onboarding-name"
          className="mb-2 block text-[12px] font-medium text-primary"
        >
          {t("fullName")}
        </label>
        <input
          id="onboarding-name"
          type="text"
          value={data.fullName}
          onChange={(e) => updateData({ fullName: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          placeholder={t("enterName")}
          autoComplete="name"
          autoCapitalize="words"
          className="w-full border border-primary/15 bg-surface px-4 py-3.5 text-[15px] text-primary placeholder:text-primary-muted/45 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/15 transition-colors"
          autoFocus
        />
        <p
          className={`mt-2 flex items-center gap-1.5 text-[11px] ${
            isValid ? "text-emerald-700" : "text-primary-muted"
          }`}
          aria-live="polite"
        >
          {isValid && <Check size={13} strokeWidth={2.5} />}
          {name && !isValid ? t("nameMin") : t("looksGood")}
        </p>
      </div>

      {/* Continue */}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={!isValid}
        className="flex w-full items-center justify-center gap-2 bg-primary py-4 text-[13px] font-medium tracking-wide text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-35 transition-colors"
      >
        {t("continue")}
        <ArrowRight size={16} />
      </button>

      <p className="text-center text-[11px] text-primary-muted/80">
        {t("nameChangeLater")}
      </p>
    </div>
  );
}
