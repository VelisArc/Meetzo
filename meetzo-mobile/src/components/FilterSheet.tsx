"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Check, ChevronDown, ChevronUp, ShieldCheck, Camera, Globe2, Search, Crown, Home, Navigation2 } from "lucide-react";
import { FILTER_AGE_MIN, FILTER_AGE_MAX, FILTER_DISTANCE_MAX, defaultFilters, type GenderFilter, type FilterState } from "@/lib/filters";
import { countries } from "@/lib/countries";
import { useTranslations } from "next-intl";
import { useAppStore } from "@/lib/store";
import { isPremiumActive } from "@/lib/plans";
import { formatDistance, useDistanceUnit } from "@/lib/distance";
import { useRouter } from "@/i18n/navigation";

interface FilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  filters: FilterState;
  onApply: (filters: FilterState) => void;
}

// `labelKey` maps to a translated string (messages/*.json → filters namespace).
// Tags without a translation key fall back to their literal `label` so the
// catalogue can grow without shipping 20 locale files at once.
interface PreferenceTag { labelKey?: string; label?: string; value: string }
interface PreferenceGroup { id: string; labelKey?: string; label?: string; captionKey?: string; caption?: string; tags: PreferenceTag[] }

const PREFERENCE_GROUPS: PreferenceGroup[] = [
  {
    id: "lifestyle",
    labelKey: "lifestyle",
    captionKey: "lifestyleCaption",
    tags: [
      // Family plans
      { labelKey: "noKids", value: "kids:dont_want_kids" },
      { labelKey: "wantKids", value: "kids:want_kids" },
      { labelKey: "haveKids", value: "kids:have_kids" },
      // Drinking
      { labelKey: "noDrinking", value: "drinking:no" },
      { labelKey: "socialDrinker", value: "drinking:socially" },
      { labelKey: "regularDrinker", value: "drinking:regularly" },
      // Smoking
      { labelKey: "nonSmoker", value: "smoking:no" },
      { labelKey: "occasionalSmoker", value: "smoking:yes_occasionally" },
      { label: "Regular smoker", value: "smoking:yes_regularly" },
      // Fitness
      { labelKey: "everydayFitness", value: "exercise:everyday" },
      { labelKey: "oftenActive", value: "exercise:often" },
      { labelKey: "sometimesActive", value: "exercise:sometimes" },
      // Food
      { label: "Vegan", value: "diet:vegan" },
      { label: "Vegetarian", value: "diet:vegetarian" },
      { label: "Non-veg", value: "diet:omnivore" },
      { label: "Pescatarian", value: "diet:pescatarian" },
      { label: "Halal", value: "diet:halal" },
      { label: "Kosher", value: "diet:kosher" },
      // Daily rhythm
      { label: "Early bird", value: "chronotype:lion" },
      { label: "Night owl", value: "chronotype:wolf" },
      { label: "Balanced sleeper", value: "chronotype:bear" },
      { label: "Light sleeper", value: "chronotype:dolphin" },
    ],
  },
  {
    id: "identity",
    labelKey: "identity",
    captionKey: "identityCaption",
    tags: [
      // Education
      { labelKey: "bachelors", value: "education:university" },
      { labelKey: "graduateDegree", value: "education:graduate" },
      // Faith
      { labelKey: "spiritual", value: "religion:spiritual" },
      { labelKey: "christian", value: "religion:christianity" },
      { labelKey: "hindu", value: "religion:hinduism" },
      { labelKey: "muslim", value: "religion:islam" },
      { label: "Buddhist", value: "religion:buddhism" },
      { label: "Sikh", value: "religion:sikhism" },
      { label: "Jewish", value: "religion:judaism" },
      { label: "Jain", value: "religion:jainism" },
      { label: "Agnostic", value: "religion:agnostic" },
      { label: "Atheist", value: "religion:atheist" },
      // Outlook
      { labelKey: "notPolitical", value: "politics:not_political" },
      { labelKey: "liberal", value: "politics:liberal" },
      { label: "Moderate", value: "politics:moderate" },
      { label: "Conservative", value: "politics:conservative" },
      // Roots
      { label: "Asian", value: "ethnicity:asian" },
      { label: "Black", value: "ethnicity:black" },
      { label: "Hispanic / Latino", value: "ethnicity:hispanic_latino" },
      { label: "Middle Eastern", value: "ethnicity:middle_eastern" },
      { label: "White", value: "ethnicity:white" },
      { label: "Multiracial", value: "ethnicity:multiracial" },
    ],
  },
  {
    id: "more",
    label: "More",
    caption: "Languages & astrology",
    tags: [
      // Languages
      { label: "English", value: "languages:english" },
      { label: "Hindi", value: "languages:hindi" },
      { label: "Spanish", value: "languages:spanish" },
      { label: "French", value: "languages:french" },
      { label: "Arabic", value: "languages:arabic" },
      { label: "Bengali", value: "languages:bengali" },
      { label: "Portuguese", value: "languages:portuguese" },
      { label: "Russian", value: "languages:russian" },
      { label: "Urdu", value: "languages:urdu" },
      { label: "German", value: "languages:german" },
      { label: "Japanese", value: "languages:japanese" },
      { label: "Korean", value: "languages:korean" },
      { label: "Tamil", value: "languages:tamil" },
      { label: "Telugu", value: "languages:telugu" },
      { label: "Punjabi", value: "languages:punjabi" },
      // Astrology
      { label: "Aries", value: "zodiac:aries" },
      { label: "Taurus", value: "zodiac:taurus" },
      { label: "Gemini", value: "zodiac:gemini" },
      { label: "Cancer", value: "zodiac:cancer" },
      { label: "Leo", value: "zodiac:leo" },
      { label: "Virgo", value: "zodiac:virgo" },
      { label: "Libra", value: "zodiac:libra" },
      { label: "Scorpio", value: "zodiac:scorpio" },
      { label: "Sagittarius", value: "zodiac:sagittarius" },
      { label: "Capricorn", value: "zodiac:capricorn" },
      { label: "Aquarius", value: "zodiac:aquarius" },
      { label: "Pisces", value: "zodiac:pisces" },
    ],
  },
];

export default function FilterSheet({ isOpen, onClose, filters, onApply }: FilterSheetProps) {
  const router = useRouter();
  const t = useTranslations("filters");
  const tc = useTranslations("common");
  const distanceUnit = useDistanceUnit();
  const { profile } = useAppStore();
  const isFreeTier = !isPremiumActive(profile);
  const [local, setLocal] = useState<FilterState>(filters);
  const [expandedGroups, setExpandedGroups] = useState<string[]>(["lifestyle"]);
  const [countrySearch, setCountrySearch] = useState("");

  useEffect(() => {
    if (isOpen) setLocal(filters);
  }, [isOpen, filters]);

  const update = useCallback((patch: Partial<FilterState>) => {
    setLocal((prev) => ({ ...prev, ...patch }));
  }, []);

  const togglePreference = (value: string) => {
    setLocal((prev) => {
      const current = prev.preferences || [];
      if (current.includes(value)) {
        return { ...prev, preferences: current.filter((v) => v !== value) };
      } else {
        return { ...prev, preferences: [...current, value] };
      }
    });
  };

  const handleApply = () => {
    onApply(local);
    onClose();
  };

  // One clear location concept: two exclusive modes — Nearby (my country or
  // my GPS location) or Global (worldwide, optionally targeting countries).
  const locationMode: "nearby" | "global" = local.anywhere ? "global" : "nearby";
  const nearbyMode: "country" | "location" = local.country ? "country" : "location";
  const userCountry = profile?.country || "India";

  const selectLocationMode = (mode: "nearby" | "global") => {
    if (mode === "global") {
      if (isFreeTier) {
        router.push("/premium");
        return;
      }
      update({ anywhere: true, country: "" });
      return;
    }
    update({ anywhere: false, country: "" });
  };

  const toggleTargetCountry = (c: string) => {
    setLocal((prev) => {
      const current = prev.countries || [];
      if (current.includes(c)) {
        return { ...prev, countries: current.filter((x) => x !== c) };
      }
      return { ...prev, countries: [...current, c] };
    });
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (local.gender !== defaultFilters.gender) count++;
    if (local.ageMin > FILTER_AGE_MIN || local.ageMax < FILTER_AGE_MAX) count++;
    if (nearbyMode === "location" && local.distance < FILTER_DISTANCE_MAX) count++;
    if ((local.countries || []).length > 0) count++;
    if (local.verifiedOnly) count++;
    if (local.hasPhotos) count++;
    if ((local.preferences || []).length > 0) count++;
    return count;
  }, [local, nearbyMode]);

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="relative w-full max-w-lg bg-surface max-h-[90vh] sm:max-h-[85vh] pb-[env(safe-area-inset-bottom)] flex flex-col overflow-hidden shadow-2xl rounded-t-3xl sm:rounded-2xl"
          >
            {/* Bottom Sheet Drag Handle (Mobile) */}
            <div className="w-full flex justify-center pt-3 pb-1 sm:hidden">
              <div className="w-12 h-1.5 bg-black/10 rounded-full" />
            </div>

            {/* HEADER — Editorial masthead */}
            <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-md">
              <div className="flex items-center justify-between px-5 pb-4 pt-2 sm:pt-4">
                <div className="flex items-baseline gap-3">
                  <span className="writing-vertical text-[9px] tracking-[0.3em] text-accent uppercase font-medium">{t("curate")}</span>
                  <div>
                    <h2 className="font-serif text-2xl text-primary leading-none tracking-tight">{t("preferences")}</h2>
                    <p className="text-[10px] text-primary-muted mt-1 uppercase tracking-[0.2em]">{t("findYourMatch")}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={onClose} className="p-2 text-primary-muted hover:text-primary hover:bg-surface-muted transition-colors">
                    <X size={18} />
                  </button>
                </div>
              </div>
            </div>

            {/* CONTENT */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">

              {/* SECTION I — The Essentials (strict) */}
              <section className="space-y-5">
                <div className="flex items-center gap-3">
                  <span className="font-serif text-sm text-accent italic">I</span>
                  <div className="flex-1 h-px bg-primary/10" />
                  <span className="text-[9px] uppercase tracking-[0.3em] text-primary-muted font-medium">{t("theEssentials")}</span>
                </div>

                {/* Gender — editorial segmented */}
                <div className="space-y-3">
                  <label className="block text-[10px] uppercase tracking-[0.25em] text-primary-muted font-semibold">{t("gender")}</label>
                  <div className="grid grid-cols-3 border border-primary/15" role="radiogroup" aria-label={t("ariaGender")}>
                    {(["Everyone", "Women", "Men"] as const).map((opt, i) => {
                      const val = opt === "Everyone" ? "everyone" : opt === "Women" ? "woman" : "man";
                      const active = local.gender === val;
                      const label = opt === "Everyone" ? t("everyone") : opt === "Women" ? t("women") : t("men");
                      return (
                        <button
                          key={opt}
                          onClick={() => update({ gender: val as GenderFilter })}
                          role="radio"
                          aria-checked={active}
                          className={`relative py-3 text-xs font-medium tracking-wide transition-colors duration-300 ${
                            i > 0 ? "border-l border-primary/15" : ""
                          } ${active ? "bg-primary text-accent-foreground" : "text-primary-muted hover:text-primary"}`}
                        >
                          {label}
                          {active && <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-accent" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Age — dual range */}
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <label className="text-[10px] uppercase tracking-[0.25em] text-primary-muted font-semibold">{t("ageRange")}</label>
                    <span className="font-serif text-lg text-primary">
                      {local.ageMin} <span className="text-accent italic">—</span> {local.ageMax}
                    </span>
                  </div>
                  <div className="relative h-8 flex items-center">
                    <div className="absolute left-0 right-0 h-px bg-primary/15" />
                    <div
                      className="absolute h-[2px] bg-accent"
                      style={{
                        left: `${Math.max(0, Math.min(100, ((local.ageMin - FILTER_AGE_MIN) / (FILTER_AGE_MAX - FILTER_AGE_MIN)) * 100))}%`,
                        right: `${Math.max(0, 100 - Math.min(100, ((local.ageMax - FILTER_AGE_MIN) / (FILTER_AGE_MAX - FILTER_AGE_MIN)) * 100))}%`,
                      }}
                    />
                    <input
                      type="range"
                      min={FILTER_AGE_MIN}
                      max={FILTER_AGE_MAX}
                      value={local.ageMin}
                      onChange={(e) => update({ ageMin: Math.max(FILTER_AGE_MIN, Math.min(Number(e.target.value), (local.ageMax ?? FILTER_AGE_MAX) - 1)) })}
                      className="absolute w-full h-8 appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent-foreground [&::-webkit-slider-thumb]:shadow-md cursor-pointer"
                      aria-label={t("ariaMinAge")}
                    />
                    <input
                      type="range"
                      min={FILTER_AGE_MIN}
                      max={FILTER_AGE_MAX}
                      value={local.ageMax}
                      onChange={(e) => update({ ageMax: Math.min(FILTER_AGE_MAX, Math.max(Number(e.target.value), (local.ageMin ?? FILTER_AGE_MIN) + 1)) })}
                      className="absolute w-full h-8 appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent-foreground [&::-webkit-slider-thumb]:shadow-md cursor-pointer"
                      aria-label={t("ariaMaxAge")}
                    />
                  </div>
                  <div className="flex justify-between text-[9px] uppercase tracking-widest text-primary-muted">
                    <span>{FILTER_AGE_MIN} {tc("yrs")}</span>
                    <span>{FILTER_AGE_MAX} {tc("yrs")}</span>
                  </div>
                </div>

                {/* Location — compact on/off framework: exactly one mode at a time */}
                <div className="space-y-2">
                  <label className="block text-[10px] uppercase tracking-[0.25em] text-primary-muted font-semibold">{t("location")}</label>

                  {/* My Country */}
                  <div className={`border border-primary/15 transition-colors ${nearbyMode === "country" ? "border-primary" : ""}`}>
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <Home size={15} className="text-accent shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-sm font-medium text-primary">{t("nearbyMyCountry")}</span>
                          {nearbyMode === "country" && <span className="block text-[10px] text-primary-muted truncate">{userCountry}</span>}
                        </div>
                      </div>
                      <button
                        onClick={() => update({ country: nearbyMode === "country" ? "" : userCountry, anywhere: false })}
                        className={`relative w-10 h-5.5 border transition-colors duration-300 shrink-0 ${nearbyMode === "country" ? "bg-primary border-primary" : "bg-surface-muted border-primary/15"}`}
                        style={{ height: 22 }}
                        role="switch"
                        aria-checked={nearbyMode === "country"}
                      >
                        <span className={`absolute top-0.5 w-[18px] h-[18px] transition-transform duration-300 ${nearbyMode === "country" ? "translate-x-[18px] bg-accent-foreground" : "left-0.5 bg-primary"}`} />
                      </button>
                    </div>
                  </div>

                  {/* My Location */}
                  <div className={`border border-primary/15 transition-colors ${nearbyMode === "location" && locationMode === "nearby" ? "border-primary" : ""}`}>
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <Navigation2 size={15} className="text-accent shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-sm font-medium text-primary">{t("nearbyMyLocation")}</span>
                          {nearbyMode === "location" && locationMode === "nearby" && (
                            <span className="block text-[10px] text-primary-muted">{formatDistance(local.distance, distanceUnit)}</span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => update({ country: "", anywhere: false })}
                        className={`relative w-10 h-5.5 border transition-colors duration-300 shrink-0 ${nearbyMode === "location" && locationMode === "nearby" ? "bg-primary border-primary" : "bg-surface-muted border-primary/15"}`}
                        style={{ height: 22 }}
                        role="switch"
                        aria-checked={nearbyMode === "location" && locationMode === "nearby"}
                      >
                        <span className={`absolute top-0.5 w-[18px] h-[18px] transition-transform duration-300 ${nearbyMode === "location" && locationMode === "nearby" ? "translate-x-[18px] bg-accent-foreground" : "left-0.5 bg-primary"}`} />
                      </button>
                    </div>
                    {nearbyMode === "location" && locationMode === "nearby" && (
                      <div className="px-4 pb-3">
                        <div className="relative h-6 flex items-center">
                          <div className="absolute left-0 right-0 h-px bg-primary/15" />
                          <div className="absolute h-[2px] bg-accent" style={{ width: `${Math.max(0, Math.min(100, (local.distance / FILTER_DISTANCE_MAX) * 100))}%` }} />
                          <input
                            type="range"
                            min={1}
                            max={FILTER_DISTANCE_MAX}
                            value={local.distance}
                            onChange={(e) => update({ distance: Number(e.target.value) })}
                            className="absolute w-full h-6 appearance-none bg-transparent cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent-foreground [&::-webkit-slider-thumb]:shadow-md"
                            aria-label={t("ariaMaxDistance")}
                          />
                        </div>
                        <div className="flex justify-between text-[9px] uppercase tracking-widest text-primary-muted">
                          <span>{tc("nearby")}</span>
                          <span>{formatDistance(FILTER_DISTANCE_MAX, distanceUnit)}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Global — worldwide */}
                  <div className={`border border-primary/15 transition-colors ${locationMode === "global" ? "border-primary" : ""}`}>
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <Globe2 size={15} className="text-accent shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-sm font-medium text-primary flex items-center gap-1.5">
                            {t("modeGlobal")}
                            {isFreeTier && <Crown size={11} className="text-amber-500" />}
                          </span>
                          {locationMode === "global" && (
                            <span className="block text-[10px] text-primary-muted truncate">
                              {(local.countries || []).length > 0
                                ? t("countriesTargeted", { count: String(local.countries.length) })
                                : t("allCountriesHint")}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => selectLocationMode(locationMode === "global" ? "nearby" : "global")}
                        className={`relative w-10 h-5.5 border transition-colors duration-300 shrink-0 ${locationMode === "global" ? "bg-primary border-primary" : "bg-surface-muted border-primary/15"} ${isFreeTier && locationMode !== "global" ? "opacity-60" : ""}`}
                        style={{ height: 22 }}
                        role="switch"
                        aria-checked={locationMode === "global"}
                      >
                        <span className={`absolute top-0.5 w-[18px] h-[18px] transition-transform duration-300 ${locationMode === "global" ? "translate-x-[18px] bg-accent-foreground" : "left-0.5 bg-primary"}`} />
                      </button>
                    </div>
                    {locationMode === "global" && (
                      <div className="px-4 pb-3">
                        <div className="relative mb-2">
                          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-muted" />
                          <input
                            type="text"
                            value={countrySearch}
                            onChange={(e) => setCountrySearch(e.target.value)}
                            placeholder={t("searchCountry")}
                            className="w-full border border-primary/15 bg-transparent pl-9 pr-3 py-2 text-sm text-primary outline-none focus:border-accent transition-colors placeholder:text-primary-muted/60"
                            aria-label={t("searchCountry")}
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto border border-primary/15">
                          {countries
                            .filter((c) => c.toLowerCase().includes(countrySearch.toLowerCase()))
                            .map((c) => {
                              const selected = (local.countries || []).includes(c);
                              return (
                                <button
                                  key={c}
                                  onClick={() => toggleTargetCountry(c)}
                                  className={`w-full flex items-center justify-between px-3 py-1.5 text-left text-sm transition-colors border-b border-primary/5 last:border-b-0 ${
                                    selected ? "bg-primary text-accent-foreground" : "text-primary-muted hover:bg-surface-muted/60 hover:text-primary"
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    {selected && <Check size={12} className="text-accent" strokeWidth={3} />}
                                    {c}
                                  </span>
                                  {selected && <span className="text-[9px] uppercase tracking-widest text-accent">{t("clear")}</span>}
                                </button>
                              );
                            })}
                        </div>
                        <button
                          onClick={() => update({ countries: [] })}
                          disabled={(local.countries || []).length === 0}
                          className="mt-2 text-[10px] uppercase tracking-widest text-accent hover:underline disabled:opacity-40 disabled:no-underline"
                        >
                          {t("clearAllCountries")}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Verified — gold toggle */}
                <div className="flex items-center justify-between border border-primary/15 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <ShieldCheck size={16} className="text-accent" />
                    <div>
                      <span className="text-sm font-medium text-primary">{t("verifiedOnly")}</span>
                      <p className="text-[10px] text-primary-muted uppercase tracking-widest">{t("authenticProfiles")}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => update({ verifiedOnly: !local.verifiedOnly })}
                    className={`relative w-11 h-6 border transition-colors duration-300 ${local.verifiedOnly ? "bg-accent border-accent" : "bg-surface-muted border-primary/15"}`}
                    role="switch"
                    aria-checked={local.verifiedOnly}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] bg-accent-foreground transition-transform duration-300 ${local.verifiedOnly ? "translate-x-5" : "bg-primary"}`} />
                  </button>
                </div>

                {/* Photos — the API applies this before LIMIT, so the deck is
                    never left short by photo-less rows. */}
                <div className="flex items-center justify-between border border-primary/15 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Camera size={16} className="text-primary-muted" />
                    <div>
                      <span className="text-sm font-medium text-primary">{t("hasPhotosOnly")}</span>
                      <p className="text-[10px] text-primary-muted uppercase tracking-widest">{t("hasPhotosHint")}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => update({ hasPhotos: !local.hasPhotos })}
                    className={`relative w-11 h-6 border transition-colors duration-300 ${local.hasPhotos ? "bg-accent border-accent" : "bg-surface-muted border-primary/15"}`}
                    role="switch"
                    aria-checked={local.hasPhotos}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] bg-accent-foreground transition-transform duration-300 ${local.hasPhotos ? "translate-x-5" : "bg-primary"}`} />
                  </button>
                </div>
              </section>

              {/* SECTION II — The Nuance (flexible) */}
              <section className="space-y-4">
                <div className="flex items-center gap-3">
                  <span className="font-serif text-sm text-accent italic">II</span>
                  <div className="flex-1 h-px bg-primary/10" />
                  <span className="text-[9px] uppercase tracking-[0.3em] text-primary-muted font-medium">{t("theNuance")}</span>
                </div>

                <div className="space-y-4">
                  {PREFERENCE_GROUPS.map((group) => {
                    const isExpanded = expandedGroups.includes(group.id);
                    const groupSelection = group.tags.filter((tag) => (local.preferences || []).includes(tag.value));
                    return (
                      <div key={group.id} className="border border-primary/15">
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.id)}
                          className="w-full flex items-center justify-between px-4 py-3 hover:bg-surface-muted/60 transition-colors"
                          aria-expanded={isExpanded}
                        >
                          <span className="flex items-baseline gap-3">
                            <span className="font-serif text-lg text-primary leading-none">{group.labelKey ? t(group.labelKey) : group.label}</span>
                            <span className="text-[10px] text-primary-muted uppercase tracking-widest hidden sm:inline">{group.captionKey ? t(group.captionKey) : group.caption}</span>
                          </span>
                          <span className="flex items-center gap-3">
                            {groupSelection.length > 0 && (
                              <span className="text-[10px] uppercase tracking-widest text-accent font-semibold">{tc("selected", { count: String(groupSelection.length) })}</span>
                            )}
                            {isExpanded ? <ChevronUp size={15} className="text-primary-muted" /> : <ChevronDown size={15} className="text-primary-muted" />}
                          </span>
                        </button>
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: isExpanded ? "auto" : 0, opacity: isExpanded ? 1 : 0 }}
                          transition={{ duration: 0.22 }}
                          className="overflow-hidden"
                        >
                          <div className="px-4 pb-4 border-t border-primary/10 pt-3 flex flex-wrap gap-2">
                            {group.tags.map((tag) => {
                              const selected = (local.preferences || []).includes(tag.value);
                              return (
                                <button
                                  key={tag.value}
                                  onClick={() => togglePreference(tag.value)}
                                  className={`px-3 py-1.5 text-[11px] font-medium tracking-wide border transition-all duration-200 ${
                                    selected
                                      ? "bg-primary text-accent-foreground border-primary"
                                      : "bg-transparent border-primary/20 text-primary-muted hover:border-primary hover:text-primary"
                                  }`}
                                >
                                  {selected && <Check size={10} className="inline mr-1 text-accent" strokeWidth={3} />}
                                  {tag.labelKey ? t(tag.labelKey) : tag.label}
                                </button>
                              );
                            })}
                          </div>
                        </motion.div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <div className="pb-2 text-center">
                <span className="text-[9px] uppercase tracking-[0.3em] text-primary-muted">
                  {activeFilterCount > 0
                    ? activeFilterCount === 1
                      ? t("filterActive", { count: String(activeFilterCount) })
                      : t("activeFilters", { count: String(activeFilterCount) })
                    : t("noActiveFilters")}
                </span>
              </div>
            </div>

            {/* FOOTER — gold overlay button */}
            <div className="px-5 py-4 border-t border-primary/10 bg-surface/95 backdrop-blur-md sticky bottom-0">
              <button
                onClick={handleApply}
                className="btn-gold-overlay w-full py-3.5 text-sm font-semibold uppercase tracking-[0.2em] text-accent-foreground bg-primary transition-all duration-300 active:scale-[0.99] flex items-center justify-center gap-2"
              >
                <span>{t("applyPreferences")}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
