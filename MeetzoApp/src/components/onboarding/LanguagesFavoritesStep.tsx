"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { labelKey } from "@/lib/labelKeys";
import ChipGroup from "./ChipGroup";

const favorites = ["Travel", "Music", "Movies", "Food", "Fitness", "Reading", "Gaming", "Cooking", "Photography", "Art", "Dancing", "Hiking", "Yoga", "Coffee", "Wine"];

const languageKeys = [
  "english", "hindi", "spanish", "french", "arabic", "bengali", "portuguese", "russian", "urdu", "indonesian",
  "german", "japanese", "swahili", "marathi", "telugu", "turkish", "tamil", "chinese", "italian", "korean",
  "vietnamese", "hausa", "thai", "persian", "filipino", "polish", "ukrainian", "punjabi", "kannada", "malayalam",
  "gujarati", "odia", "burmese", "sinhala", "nepali", "amharic", "finnish", "dutch", "greek", "czech",
  "swedish", "hungarian", "romanian", "bulgarian", "croatian", "slovak", "serbian", "danish", "norwegian",
];

export default function LanguagesFavoritesStep() {
  const t = useTranslations("onboarding");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  const toggleIn = (key: "languages" | "favorites", val: string) => {
    const current = (data[key] as string[]) || [];
    const next = current.includes(val) ? current.filter((x) => x !== val) : [...current, val];
    if (key === "languages") updateData({ languages: next });
    else updateData({ favorites: next });
  };

  return (
    <div className="space-y-5">
      <ChipGroup
        label={t("languages")}
        options={languageKeys.map((k) => ({ value: k, label: tl(labelKey(k)) }))}
        selected={data.languages}
        onToggle={(v) => toggleIn("languages", v)}
        count={tc("selected", { count: String(data.languages.length) })}
      />
      <ChipGroup
        label={t("favorites")}
        options={favorites.map((f) => ({ value: f, label: f }))}
        selected={data.favorites}
        onToggle={(v) => toggleIn("favorites", v)}
        count={tc("selected", { count: String(data.favorites.length) })}
      />

      <div className="flex gap-3 pt-1">
        <button onClick={prevStep} className="px-5 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center gap-2 transition-all">
          <ArrowLeft size={16} /> {t("back")}
        </button>
        <button onClick={nextStep} disabled={data.languages.length === 0}
          className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {data.languages.length === 0 ? t("selectLanguageRequired") : t("continue")} <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}