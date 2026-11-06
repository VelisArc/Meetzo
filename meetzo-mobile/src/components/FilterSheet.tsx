"use client";

import { useHardwareBack } from "@/lib/hardwareBack";

import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X, Check, ChevronDown, ChevronUp, ChevronRight, ShieldCheck, Globe2, Search, Crown,
  Home, Navigation2, Heart, MapPin, Activity, Ruler, Sparkles, Wine, GraduationCap, RotateCcw,
} from "lucide-react";
import {
  FILTER_DISTANCE_MAX,
  FILTER_HEIGHT_MIN,
  FILTER_HEIGHT_MAX,
  countActiveFilters,
  defaultFilters,
  type FilterState,
} from "@/lib/filters";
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

// `labelKey` maps to a translated string (filters namespace). Tags without a
// key fall back to their literal label so the catalogue can grow without
// shipping 20 locale files at once.
interface PreferenceTag { labelKey?: string; label?: string; value: string }
interface PreferenceGroup { id: string; labelKey?: string; label?: string; captionKey?: string; caption?: string; tags: PreferenceTag[] }

const PREFERENCE_GROUPS: PreferenceGroup[] = [
  {
    id: "lifestyle",
    labelKey: "lifestyle",
    captionKey: "lifestyleCaption",
    tags: [
      { labelKey: "noKids", value: "kids:dont_want_kids" },
      { labelKey: "wantKids", value: "kids:want_kids" },
      { labelKey: "haveKids", value: "kids:have_kids" },
      { labelKey: "noDrinking", value: "drinking:no" },
      { labelKey: "socialDrinker", value: "drinking:socially" },
      { labelKey: "regularDrinker", value: "drinking:regularly" },
      { labelKey: "nonSmoker", value: "smoking:no" },
      { labelKey: "occasionalSmoker", value: "smoking:yes_occasionally" },
      { label: "Regular smoker", value: "smoking:yes_regularly" },
      { labelKey: "everydayFitness", value: "exercise:everyday" },
      { labelKey: "oftenActive", value: "exercise:often" },
      { labelKey: "sometimesActive", value: "exercise:sometimes" },
      { label: "Vegan", value: "diet:vegan" },
      { label: "Vegetarian", value: "diet:vegetarian" },
      { label: "Non-veg", value: "diet:omnivore" },
      { label: "Pescatarian", value: "diet:pescatarian" },
      { label: "Halal", value: "diet:halal" },
      { label: "Kosher", value: "diet:kosher" },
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
      { labelKey: "bachelors", value: "education:university" },
      { labelKey: "graduateDegree", value: "education:graduate" },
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
      { labelKey: "notPolitical", value: "politics:not_political" },
      { labelKey: "liberal", value: "politics:liberal" },
      { label: "Moderate", value: "politics:moderate" },
      { label: "Conservative", value: "politics:conservative" },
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

// The profile page's interests picker, so the two lists cannot drift.
const INTEREST_TAGS = [
  "Travel", "Music", "Movies", "Photography", "Cooking", "Fitness",
  "Reading", "Gaming", "Art", "Dancing", "Hiking", "Yoga",
  "Food", "Pets", "Fashion", "Technology", "Sports", "Nature",
];

function Switch({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className={`relative h-6 w-11 shrink-0 border transition-colors duration-300 ${on ? "border-accent bg-accent" : "border-primary/15 bg-surface-muted"}`}
    >
      <span className={`absolute top-0.5 left-0.5 h-[18px] w-[18px] bg-accent-foreground transition-transform duration-300 ${on ? "translate-x-5" : "bg-primary"}`} />
    </button>
  );
}

function TagChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`px-3 py-1.5 text-[11px] font-medium tracking-wide border transition-all duration-200 ${
        active
          ? "border-primary bg-primary text-accent-foreground"
          : "border-primary/20 bg-transparent text-primary-muted hover:border-primary hover:text-primary"
      }`}
    >
      {active && <Check size={10} className="mr-1 inline text-accent" strokeWidth={3} />}
      {children}
    </button>
  );
}

function FilterGroup({
  icon: Icon, title, caption, count, open, onToggle, children,
}: {
  icon: typeof Heart; title: string; caption?: string; count: number;
  open: boolean; onToggle: () => void; children: ReactNode;
}) {
  return (
    <div className="border border-primary/12 bg-surface">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <Icon size={15} className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-primary">{title}</span>
          {caption && <span className="block text-[10px] uppercase tracking-widest text-primary-muted">{caption}</span>}
        </span>
        {count > 0 && <span className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-accent">{count}</span>}
        {open ? <ChevronUp size={15} className="shrink-0 text-primary-muted" /> : <ChevronDown size={15} className="shrink-0 text-primary-muted" />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="border-t border-primary/10 px-4 pb-4 pt-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function FilterSheet({ isOpen, onClose, filters, onApply }: FilterSheetProps) {
  const router = useRouter();
  const t = useTranslations("filters");
  const ts = useTranslations("settings");
  const tc = useTranslations("common");
  const distanceUnit = useDistanceUnit();
  const { profile } = useAppStore();
  const isFreeTier = !isPremiumActive(profile);
  useHardwareBack(isOpen, onClose);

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
      return current.includes(value)
        ? { ...prev, preferences: current.filter((v) => v !== value) }
        : { ...prev, preferences: [...current, value] };
    });
  };

  const toggleInterest = (value: string) => {
    setLocal((prev) => {
      const current = prev.interests || [];
      return current.includes(value)
        ? { ...prev, interests: current.filter((v) => v !== value) }
        : { ...prev, interests: [...current, value] };
    });
  };

  const toggleTargetCountry = (country: string) => {
    setLocal((prev) => {
      const current = prev.countries || [];
      return current.includes(country)
        ? { ...prev, countries: current.filter((c) => c !== country) }
        : { ...prev, countries: [...current, country] };
    });
  };

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));
  };

  const handleApply = () => {
    onApply(local);
    onClose();
  };

  const reset = () => {
    setLocal({ ...defaultFilters });
    setCountrySearch("");
  };

  // Two exclusive location modes: Nearby (my country or my GPS location) or
  // Global (worldwide, optionally targeting countries).
  const locationMode: "nearby" | "global" = local.anywhere ? "global" : "nearby";
  const nearbyMode: "country" | "location" = local.country ? "country" : "location";
  const userCountry = profile?.country || "India";
  const activeCount = countActiveFilters(local);
  const heightNarrowed = local.heightMin > FILTER_HEIGHT_MIN || local.heightMax < FILTER_HEIGHT_MAX;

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

  // Active narrowing, as removable chips — the same set the badge counts.
  const chips = useMemo(() => {
    const list: Array<{ key: string; label: string; clear: () => void }> = [];
    if (!local.anywhere && !local.country && local.distance < FILTER_DISTANCE_MAX) {
      list.push({ key: "distance", label: formatDistance(local.distance, distanceUnit), clear: () => update({ distance: defaultFilters.distance }) });
    }
    if (local.country) {
      list.push({ key: "country", label: local.country, clear: () => update({ country: "" }) });
    }
    if ((local.countries || []).length > 0) {
      list.push({ key: "countries", label: t("countriesTargeted", { count: String(local.countries.length) }), clear: () => update({ countries: [] }) });
    }
    if (local.verifiedOnly) {
      list.push({ key: "verified", label: t("verifiedOnly"), clear: () => update({ verifiedOnly: false }) });
    }
    if (local.activeRecently) {
      list.push({ key: "active", label: t("recentlyActive"), clear: () => update({ activeRecently: false }) });
    }
    if (heightNarrowed) {
      list.push({ key: "height", label: `${local.heightMin}–${local.heightMax} cm`, clear: () => update({ heightMin: FILTER_HEIGHT_MIN, heightMax: FILTER_HEIGHT_MAX }) });
    }
    if ((local.interests || []).length > 0) {
      list.push({ key: "interests", label: tc("selected", { count: String(local.interests.length) }), clear: () => update({ interests: [] }) });
    }
    if ((local.preferences || []).length > 0) {
      list.push({ key: "preferences", label: tc("selected", { count: String(local.preferences.length) }), clear: () => update({ preferences: [] }) });
    }
    return list;
  }, [local, distanceUnit, heightNarrowed, t, tc, update]);

  const lookingLabel = profile?.lookingFor === "woman" ? t("women") : profile?.lookingFor === "man" ? t("men") : t("everyone");
  const ageSummary = `${profile?.ageMin ?? 18}–${profile?.ageMax ?? 60}`;
  const heightPercent = (value: number) => Math.max(0, Math.min(100, ((value - FILTER_HEIGHT_MIN) / (FILTER_HEIGHT_MAX - FILTER_HEIGHT_MIN)) * 100));

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-[#1A1A1A]/50 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden bg-surface pb-[env(safe-area-inset-bottom)] shadow-2xl rounded-t-3xl sm:max-h-[88vh] sm:rounded-2xl"
            role="dialog"
            aria-modal="true"
            aria-label={t("preferences")}
          >
            {/* Header */}
            <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-md">
              <div className="flex justify-center pt-3 pb-1 sm:hidden">
                <div className="h-1.5 w-12 rounded-full bg-black/10" />
              </div>
              <div className="flex items-center justify-between px-5 pb-4 pt-2 sm:pt-4">
                <div className="flex items-baseline gap-3">
                  <span className="writing-vertical text-[9px] font-medium uppercase tracking-[0.3em] text-accent">{t("curate")}</span>
                  <div>
                    <h2 className="font-serif text-2xl leading-none tracking-tight text-primary">{t("preferences")}</h2>
                    <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-primary-muted">{t("findYourMatch")}</p>
                  </div>
                </div>
                <button onClick={onClose} className="p-2 text-primary-muted transition-colors hover:bg-surface-muted hover:text-primary" aria-label={tc("close")}>
                  <X size={18} />
                </button>
              </div>

              {/* Active narrowing, removable one by one */}
              {chips.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto px-5 pb-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {chips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.clear}
                      className="inline-flex shrink-0 items-center gap-1.5 border border-accent/40 bg-accent/[0.08] px-2.5 py-1 text-[10px] font-semibold text-primary transition-colors hover:border-accent"
                      aria-label={`${chip.label} — ${t("clear")}`}
                    >
                      {chip.label}
                      <X size={10} className="text-accent" strokeWidth={2.6} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Who you see — the profile owns these two decisions */}
              <button
                type="button"
                onClick={() => { onClose(); router.push("/profile"); }}
                className="flex w-full items-center gap-3 border border-primary/12 bg-surface px-4 py-3 text-left transition-colors hover:border-primary/30"
              >
                <Heart size={15} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-primary">{ts("whoYouSee")}</span>
                  <span className="block text-[10px] uppercase tracking-widest text-primary-muted">{lookingLabel} · {ageSummary}</span>
                </span>
                <ChevronRight size={15} className="shrink-0 text-primary-muted" />
              </button>

              {/* Location */}
              <section className="space-y-3">
                <div className="flex items-center gap-3">
                  <MapPin size={14} className="text-accent" />
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.24em] text-primary-muted">{t("location")}</h3>
                  <div className="h-px flex-1 bg-primary/10" />
                </div>

                <div className="grid grid-cols-2 border border-primary/15" role="radiogroup" aria-label={t("location")}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={locationMode === "nearby"}
                    onClick={() => selectLocationMode("nearby")}
                    className={`flex items-center justify-center gap-2 py-2.5 text-xs font-medium tracking-wide transition-colors ${locationMode === "nearby" ? "bg-primary text-accent-foreground" : "text-primary-muted hover:text-primary"}`}
                  >
                    <Navigation2 size={13} /> {t("modeNearby")}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={locationMode === "global"}
                    onClick={() => selectLocationMode("global")}
                    className={`flex items-center justify-center gap-2 border-l border-primary/15 py-2.5 text-xs font-medium tracking-wide transition-colors ${locationMode === "global" ? "bg-primary text-accent-foreground" : "text-primary-muted hover:text-primary"}`}
                  >
                    <Globe2 size={13} /> {t("modeGlobal")}
                    {isFreeTier && <Crown size={11} className="text-amber-500" />}
                  </button>
                </div>

                {locationMode === "nearby" ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => update({ country: "", anywhere: false })}
                        aria-pressed={nearbyMode === "location"}
                        className={`border px-3 py-2.5 text-left transition-colors ${nearbyMode === "location" ? "border-primary bg-primary/[0.04]" : "border-primary/15 hover:border-primary/35"}`}
                      >
                        <span className="flex items-center gap-2 text-xs font-semibold text-primary">
                          <Navigation2 size={13} className="text-accent" /> {t("nearbyMyLocation")}
                        </span>
                        <span className="mt-1 block text-[10px] text-primary-muted">{formatDistance(local.distance, distanceUnit)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => update({ country: userCountry, anywhere: false })}
                        aria-pressed={nearbyMode === "country"}
                        className={`border px-3 py-2.5 text-left transition-colors ${nearbyMode === "country" ? "border-primary bg-primary/[0.04]" : "border-primary/15 hover:border-primary/35"}`}
                      >
                        <span className="flex items-center gap-2 text-xs font-semibold text-primary">
                          <Home size={13} className="text-accent" /> {t("nearbyMyCountry")}
                        </span>
                        <span className="mt-1 block truncate text-[10px] text-primary-muted">{userCountry}</span>
                      </button>
                    </div>

                    {nearbyMode === "location" && (
                      <div className="border border-primary/12 px-4 pb-3 pt-2">
                        <div className="relative flex h-6 items-center">
                          <div className="absolute left-0 right-0 h-px bg-primary/15" />
                          <div className="absolute h-[2px] bg-accent" style={{ width: `${Math.max(0, Math.min(100, (local.distance / FILTER_DISTANCE_MAX) * 100))}%` }} />
                          <input
                            type="range"
                            min={1}
                            max={FILTER_DISTANCE_MAX}
                            value={local.distance}
                            onChange={(e) => update({ distance: Number(e.target.value) })}
                            className="absolute h-6 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent-foreground [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:shadow-md"
                            aria-label={t("ariaMaxDistance")}
                          />
                        </div>
                        <div className="flex justify-between text-[9px] uppercase tracking-widest text-primary-muted">
                          <span>{tc("nearby")}</span>
                          <span>{formatDistance(FILTER_DISTANCE_MAX, distanceUnit)}</span>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="border border-primary/12 px-4 pb-3 pt-3">
                    <div className="relative mb-2">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-muted" />
                      <input
                        type="text"
                        value={countrySearch}
                        onChange={(e) => setCountrySearch(e.target.value)}
                        placeholder={t("searchCountry")}
                        className="w-full border border-primary/15 bg-transparent py-2 pl-9 pr-3 text-sm text-primary outline-none transition-colors placeholder:text-primary-muted/60 focus:border-accent"
                        aria-label={t("searchCountry")}
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto border border-primary/15">
                      {countries
                        .filter((c) => c.toLowerCase().includes(countrySearch.toLowerCase()))
                        .map((c) => {
                          const selected = (local.countries || []).includes(c);
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => toggleTargetCountry(c)}
                              className={`flex w-full items-center justify-between border-b border-primary/5 px-3 py-1.5 text-left text-sm transition-colors last:border-b-0 ${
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
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[10px] text-primary-muted">
                        {(local.countries || []).length > 0 ? t("countriesTargeted", { count: String(local.countries.length) }) : t("allCountriesHint")}
                      </span>
                      <button
                        type="button"
                        onClick={() => update({ countries: [] })}
                        disabled={(local.countries || []).length === 0}
                        className="text-[10px] uppercase tracking-widest text-accent hover:underline disabled:no-underline disabled:opacity-40"
                      >
                        {t("clearAllCountries")}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Trust & activity */}
              <section className="space-y-3">
                <div className="flex items-center gap-3">
                  <ShieldCheck size={14} className="text-accent" />
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.24em] text-primary-muted">{t("trustActivity")}</h3>
                  <div className="h-px flex-1 bg-primary/10" />
                </div>
                <div className="border border-primary/12">
                  <div className="flex items-center justify-between border-b border-primary/8 px-4 py-3">
                    <span className="flex items-center gap-3">
                      <ShieldCheck size={15} className="text-primary-muted" />
                      <span>
                        <span className="block text-sm font-medium text-primary">{t("verifiedOnly")}</span>
                        <span className="block text-[10px] uppercase tracking-widest text-primary-muted">{t("authenticProfiles")}</span>
                      </span>
                    </span>
                    <Switch on={local.verifiedOnly} onChange={() => update({ verifiedOnly: !local.verifiedOnly })} label={t("verifiedOnly")} />
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="flex items-center gap-3">
                      <Activity size={15} className="text-primary-muted" />
                      <span>
                        <span className="block text-sm font-medium text-primary">{t("recentlyActive")}</span>
                        <span className="block text-[10px] uppercase tracking-widest text-primary-muted">{t("recentlyActiveHint")}</span>
                      </span>
                    </span>
                    <Switch on={local.activeRecently} onChange={() => update({ activeRecently: !local.activeRecently })} label={t("recentlyActive")} />
                  </div>
                </div>
              </section>

              {/* Height */}
              <section className="space-y-3">
                <div className="flex items-center gap-3">
                  <Ruler size={14} className="text-accent" />
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.24em] text-primary-muted">{t("height")}</h3>
                  <div className="h-px flex-1 bg-primary/10" />
                  <span className="text-[10px] font-semibold tabular-nums text-primary">{local.heightMin}–{local.heightMax} cm</span>
                </div>
                <div className="border border-primary/12 px-4 pb-3 pt-2">
                  <div className="relative flex h-8 items-center">
                    <div className="absolute left-0 right-0 h-px bg-primary/15" />
                    <div
                      className="absolute h-[2px] bg-accent"
                      style={{ left: `${heightPercent(local.heightMin)}%`, right: `${100 - heightPercent(local.heightMax)}%` }}
                    />
                    <input
                      type="range"
                      min={FILTER_HEIGHT_MIN}
                      max={FILTER_HEIGHT_MAX}
                      value={local.heightMin}
                      onChange={(e) => update({ heightMin: Math.min(Number(e.target.value), local.heightMax - 1) })}
                      className="pointer-events-none absolute h-8 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent-foreground [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:shadow-md"
                      aria-label={`${t("height")} min`}
                    />
                    <input
                      type="range"
                      min={FILTER_HEIGHT_MIN}
                      max={FILTER_HEIGHT_MAX}
                      value={local.heightMax}
                      onChange={(e) => update({ heightMax: Math.max(Number(e.target.value), local.heightMin + 1) })}
                      className="pointer-events-none absolute h-8 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-accent-foreground [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:shadow-md"
                      aria-label={`${t("height")} max`}
                    />
                  </div>
                  <div className="flex justify-between text-[9px] uppercase tracking-widest text-primary-muted">
                    <span>{FILTER_HEIGHT_MIN} cm</span>
                    <span>{t("heightHint")}</span>
                    <span>{FILTER_HEIGHT_MAX} cm</span>
                  </div>
                </div>
              </section>

              {/* Lifestyle, identity, interests, more */}
              {PREFERENCE_GROUPS.slice(0, 2).map((group) => {
                const selected = group.tags.filter((tag) => (local.preferences || []).includes(tag.value));
                const Icon = group.id === "lifestyle" ? Wine : GraduationCap;
                return (
                  <FilterGroup
                    key={group.id}
                    icon={Icon}
                    title={group.labelKey ? t(group.labelKey) : group.label || group.id}
                    caption={group.captionKey ? t(group.captionKey) : group.caption}
                    count={selected.length}
                    open={expandedGroups.includes(group.id)}
                    onToggle={() => toggleGroup(group.id)}
                  >
                    <div className="flex flex-wrap gap-2">
                      {group.tags.map((tag) => (
                        <TagChip key={tag.value} active={(local.preferences || []).includes(tag.value)} onClick={() => togglePreference(tag.value)}>
                          {tag.labelKey ? t(tag.labelKey) : tag.label}
                        </TagChip>
                      ))}
                    </div>
                  </FilterGroup>
                );
              })}

              <FilterGroup
                icon={Sparkles}
                title={t("interests")}
                caption={t("interestsCaption")}
                count={(local.interests || []).length}
                open={expandedGroups.includes("interests")}
                onToggle={() => toggleGroup("interests")}
              >
                <div className="flex flex-wrap gap-2">
                  {INTEREST_TAGS.map((interest) => (
                    <TagChip key={interest} active={(local.interests || []).includes(interest)} onClick={() => toggleInterest(interest)}>
                      {interest}
                    </TagChip>
                  ))}
                </div>
              </FilterGroup>

              {PREFERENCE_GROUPS.slice(2).map((group) => {
                const selected = group.tags.filter((tag) => (local.preferences || []).includes(tag.value));
                return (
                  <FilterGroup
                    key={group.id}
                    icon={Globe2}
                    title={group.labelKey ? t(group.labelKey) : group.label || group.id}
                    caption={group.captionKey ? t(group.captionKey) : group.caption}
                    count={selected.length}
                    open={expandedGroups.includes(group.id)}
                    onToggle={() => toggleGroup(group.id)}
                  >
                    <div className="flex flex-wrap gap-2">
                      {group.tags.map((tag) => (
                        <TagChip key={tag.value} active={(local.preferences || []).includes(tag.value)} onClick={() => togglePreference(tag.value)}>
                          {tag.labelKey ? t(tag.labelKey) : tag.label}
                        </TagChip>
                      ))}
                    </div>
                  </FilterGroup>
                );
              })}

              <p className="pb-1 text-center text-[9px] uppercase tracking-[0.3em] text-primary-muted">
                {activeCount > 0
                  ? activeCount === 1
                    ? t("filterActive", { count: String(activeCount) })
                    : t("activeFilters", { count: String(activeCount) })
                  : t("noActiveFilters")}
              </p>
            </div>

            {/* Footer */}
            <div className="sticky bottom-0 flex gap-2 border-t border-primary/10 bg-surface/95 px-5 py-4 backdrop-blur-md">
              <button
                type="button"
                onClick={reset}
                disabled={activeCount === 0}
                className="inline-flex items-center justify-center gap-1.5 border border-primary/15 px-4 text-xs font-semibold uppercase tracking-wider text-primary-muted transition-colors hover:border-primary/35 hover:text-primary disabled:opacity-40"
              >
                <RotateCcw size={13} /> {t("reset")}
              </button>
              <button
                onClick={handleApply}
                className="btn-gold-overlay flex flex-1 items-center justify-center gap-2 bg-primary py-3.5 text-sm font-semibold uppercase tracking-[0.2em] text-accent-foreground transition-all duration-300 active:scale-[0.99]"
              >
                <span>{t("applyPreferences")}</span>
                {activeCount > 0 && <span className="text-accent">· {activeCount}</span>}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
