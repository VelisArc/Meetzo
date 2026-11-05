"use client";

import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { labelKey } from "@/lib/labelKeys";

const SMOKING_OPTIONS = ["no", "yes_occasionally", "yes_regularly", "prefer_not_to_say"];
const DRINKING_OPTIONS = ["no", "socially", "regularly", "prefer_not_to_say"];
const EXERCISE_OPTIONS = ["everyday", "often", "sometimes", "never"];
const DIET_OPTIONS = ["vegan", "vegetarian", "pescatarian", "kosher", "halal", "carnivore", "omnivore", "other"];
const CHRONOTYPE_OPTIONS = ["lion", "bear", "wolf", "dolphin", "unsure"];
const KIDS_OPTIONS = ["have_kids", "want_kids", "dont_want_kids", "not_sure"];
const POLITICS_OPTIONS = ["liberal", "moderate", "conservative", "not_political", "other"];
const RELIGION_OPTIONS = [
  "christianity", "islam", "hinduism", "buddhism", "sikhism", "judaism", "jainism", "shinto", "taoism",
  "bahai", "zoroastrianism", "spiritual", "agnostic", "atheist", "prefer_not_to_say",
];
const ETHNICITY_OPTIONS = [
  "asian", "black", "hispanic_latino", "middle_eastern", "native_american", "pacific_islander",
  "white", "multiracial", "prefer_not_to_say",
];
const ZODIAC_OPTIONS = [
  "aries", "taurus", "gemini", "cancer", "leo", "virgo", "libra", "scorpio", "sagittarius",
  "capricorn", "aquarius", "pisces",
];

function SelectField({ label, value, options, onChange, tl, placeholder }: {
  label: string; value: string; options: string[]; onChange: (v: string) => void; tl: (key: string) => string; placeholder: string;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{label}</label>
      {/* No option is pre-selected: an unanswered question has to look
          unanswered, otherwise it gets saved as somebody's answer. */}
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className={`w-full px-3 py-2.5 bg-gray-50 border rounded-xl text-sm focus:outline-none focus:border-gray-400 ${
          value ? "border-gray-200 text-gray-900" : "border-gray-300 text-gray-400"
        }`}
      >
        <option value="" disabled>{placeholder}</option>
        {options.map((val) => <option key={val} value={val}>{tl(labelKey(val))}</option>)}
      </select>
    </div>
  );
}

export default function LifestyleStep() {
  const t = useTranslations("onboarding");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { data, updateData, nextStep, prevStep } = useOnboarding();

  return (
    <div className="space-y-5">
      {/* Bio */}
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{t("aboutMe")}</label>
        <textarea
          value={data.bio} onChange={(e) => updateData({ bio: e.target.value })} rows={3} maxLength={500}
          placeholder={t("bioPlaceholder")}
          className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-300 focus:outline-none focus:border-gray-400 resize-none"
        />
      </div>

      {/* Quick facts */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{t("heightCm")}</label>
          <input type="number" value={data.height || ""} onChange={(e) => updateData({ height: Number(e.target.value) || null })} placeholder={t("heightExample")}
            className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-300 focus:outline-none focus:border-gray-400" />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{t("occupation")}</label>
          <input type="text" value={data.occupation} onChange={(e) => updateData({ occupation: e.target.value })} placeholder={t("occupationExample")}
            className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-300 focus:outline-none focus:border-gray-400" />
        </div>
        <div className="col-span-2">
          <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{t("education")}</label>
          <input type="text" value={data.education} onChange={(e) => updateData({ education: e.target.value })} placeholder={t("educationExample")}
            className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-300 focus:outline-none focus:border-gray-400" />
        </div>
      </div>

      {/* Lifestyle */}
      <div className="grid grid-cols-2 gap-3">
        <SelectField label={t("smoking")} value={data.smoking} options={SMOKING_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ smoking: v })} />
        <SelectField label={t("drinking")} value={data.drinking} options={DRINKING_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ drinking: v })} />
        <SelectField label={t("exercise")} value={data.exercise} options={EXERCISE_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ exercise: v })} />
        <SelectField label={t("diet")} value={data.diet} options={DIET_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ diet: v })} />
        <SelectField label={t("sleepStyle")} value={data.chronotype} options={CHRONOTYPE_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ chronotype: v })} />
        <SelectField label={t("kids")} value={data.kids} options={KIDS_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ kids: v })} />
        <SelectField label={t("politics")} value={data.politics} options={POLITICS_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ politics: v })} />
        <SelectField label={t("religion")} value={data.religion} options={RELIGION_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ religion: v })} />
        <SelectField label={t("ethnicity")} value={data.ethnicity} options={ETHNICITY_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ ethnicity: v })} />
        <SelectField label={t("zodiac")} value={data.zodiac} options={ZODIAC_OPTIONS} tl={tl} placeholder={tc("select")} onChange={(v) => updateData({ zodiac: v })} />
      </div>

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