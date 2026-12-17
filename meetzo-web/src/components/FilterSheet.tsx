"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Check, ChevronDown, ChevronRight, Search, Globe, MapPin, Compass } from "lucide-react";
import {
  FILTER_DISTANCE_MAX,
  FILTER_HEIGHT_MIN,
  FILTER_HEIGHT_MAX,
  countActiveFilters,
  defaultFilters,
  getSelectedCountries,
  type FilterState,
} from "@/lib/filters";
import { countries } from "@/lib/countries";
import { useTranslations } from "next-intl";
import { useAppStore } from "@/lib/store";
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
interface PreferenceGroup { id: string; labelKey?: string; label?: string; tags: PreferenceTag[] }

const PREFERENCE_GROUPS: PreferenceGroup[] = [
  {
    id: "lifestyle",
    labelKey: "lifestyle",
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
    tags: [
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
      className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-primary" : "bg-black/10"}`}
    >
      <span
        className={`absolute left-[2px] top-[2px] h-[22px] w-[22px] rounded-full bg-white shadow-sm transition-transform duration-200 ${on ? "translate-x-[18px]" : ""}`}
      />
    </button>
  );
}

function TagChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1.5 text-[13px] leading-none transition-colors duration-150 ${
        active
          ? "border-primary bg-primary text-accent-foreground"
          : "border-black/10 text-primary-muted hover:border-black/25 hover:text-primary"
      }`}
    >
      {children}
    </button>
  );
}

function Group({ title, count, open, onToggle, children }: {
  title: string; count: number; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between py-3.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-primary">
          {title}
          {count > 0 && (
            <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-foreground">
              {count}
            </span>
          )}
        </span>
        <ChevronDown size={16} className={`text-primary-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap gap-2 pb-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const HEADING = "mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary-muted";
const SELECT = "max-w-[132px] flex-1 appearance-none rounded-xl bg-black/[0.04] px-3 py-2.5 text-sm font-medium text-primary outline-none focus:ring-1 focus:ring-primary/20";

export default function FilterSheet({ isOpen, onClose, filters, onApply }: FilterSheetProps) {
  const router = useRouter();
  const t = useTranslations("filters");
  const ts = useTranslations("settings");
  const tc = useTranslations("common");
  const distanceUnit = useDistanceUnit();
  const { profile } = useAppStore();
  const userCountry = profile?.country?.trim() || "";

  const [local, setLocal] = useState<FilterState>(filters);
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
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
      const current = getSelectedCountries(prev);
      const next = current.includes(country)
        ? current.filter((c) => c !== country)
        : [...current, country].slice(0, 20);
      return {
        ...prev,
        anywhere: false,
        locationTarget: "country",
        countries: next,
        country: next.length === 1 ? next[0] : "",
      };
    });
  };

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));
  };

  const handleApply = () => {
    const selected = getSelectedCountries(local);
    // Keep Global (worldwide) as the clean fallback when Country mode has no selected countries.
    const next: FilterState =
      !local.anywhere && local.locationTarget === "country" && selected.length === 0
        ? { ...local, anywhere: true, country: "", countries: [] }
        : !local.anywhere && local.locationTarget === "country"
          ? { ...local, country: selected.length === 1 ? selected[0] : "", countries: selected }
          : local;
    onApply(next);
    onClose();
  };

  const reset = () => {
    setLocal({ ...defaultFilters });
    setCountrySearch("");
  };

  // Three explicit location modes with Global (worldwide) as the default:
  // Global (all countries), Specific Country (opt-in country picker), or Nearby (GPS distance).
  type LocationMode = "global" | "country" | "nearby";
  const selectedCountries = getSelectedCountries(local);
  const locationMode: LocationMode = local.anywhere
    ? "global"
    : local.locationTarget === "location"
      ? "nearby"
      : "country";
  const activeCount = countActiveFilters(local);
  const filteredCountries = countries.filter((c) =>
    c.toLowerCase().includes(countrySearch.trim().toLowerCase())
  );

  const selectLocationMode = (mode: LocationMode) => {
    if (mode === "global") {
      update({ anywhere: true, locationTarget: "country", country: "", countries: [] });
      setCountrySearch("");
      return;
    }
    if (mode === "nearby") {
      update({ anywhere: false, locationTarget: "location", country: "", countries: [] });
      return;
    }
    update({
      anywhere: false,
      locationTarget: "country",
      countries: selectedCountries,
      country: selectedCountries.length === 1 ? selectedCountries[0] : "",
    });
  };

  const lookingLabel = profile?.lookingFor === "woman" ? t("women") : profile?.lookingFor === "man" ? t("men") : t("everyone");
  const ageSummary = `${profile?.ageMin ?? 18}–${profile?.ageMax ?? 60}`;
  const minOptions = Array.from({ length: local.heightMax - FILTER_HEIGHT_MIN }, (_, i) => FILTER_HEIGHT_MIN + i);
  const maxOptions = Array.from({ length: FILTER_HEIGHT_MAX - local.heightMin }, (_, i) => local.heightMin + 1 + i);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-[#1A1A1A]/45 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
            className="relative flex max-h-[92dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-2xl sm:max-h-[85vh] sm:rounded-[24px]"
            role="dialog"
            aria-modal="true"
            aria-label={t("preferences")}
          >
            <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-black/10 sm:hidden" />

            {/* Header */}
            <div className="flex items-start justify-between px-5 pb-4 pt-3 sm:pt-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-primary">{t("preferences")}</h2>
                <p className="mt-0.5 text-xs text-primary-muted">
                  {activeCount > 0
                    ? activeCount === 1
                      ? t("filterActive", { count: String(activeCount) })
                      : t("activeFilters", { count: String(activeCount) })
                    : t("noActiveFilters")}
                </p>
              </div>
              <button
                onClick={onClose}
                className="-mr-1 rounded-full p-2 text-primary-muted transition-colors hover:bg-black/[0.04] hover:text-primary"
                aria-label={tc("close")}
              >
                <X size={18} />
              </button>
            </div>

            {/* Body — one flat column, hairlines only */}
            <div className="min-h-0 flex-1 divide-y divide-black/[0.06] overflow-y-auto overscroll-contain pb-4">
              {/* Who you see — the profile owns these two decisions */}
              <button
                type="button"
                onClick={() => { onClose(); router.push("/profile"); }}
                className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-black/[0.02]"
              >
                <span>
                  <span className="block text-sm font-medium text-primary">{ts("whoYouSee")}</span>
                  <span className="mt-0.5 block text-[13px] text-primary-muted">{lookingLabel} · {ageSummary}</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-primary-muted" />
              </button>

              {/* Location */}
              <section className="px-5 py-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-primary-muted">{t("location")}</h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/[0.06] px-2 py-0.5 text-[11px] font-medium text-primary">
                    {locationMode === "global"
                      ? t("modeGlobal")
                      : locationMode === "country"
                        ? (selectedCountries.length === 1
                            ? selectedCountries[0]
                            : selectedCountries.length > 1
                              ? t("countriesTargeted", { count: String(selectedCountries.length) })
                              : t("specificCountry"))
                        : formatDistance(local.distance, distanceUnit)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-2xl bg-black/[0.04] p-1" role="radiogroup" aria-label={t("location")}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={locationMode === "global"}
                    onClick={() => selectLocationMode("global")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12.5px] font-medium transition-all ${locationMode === "global" ? "bg-surface text-primary shadow-sm" : "text-primary-muted hover:text-primary"}`}
                  >
                    <Globe size={13.5} />
                    <span>{t("modeGlobal")}</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={locationMode === "country"}
                    onClick={() => selectLocationMode("country")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12.5px] font-medium transition-all ${locationMode === "country" ? "bg-surface text-primary shadow-sm" : "text-primary-muted hover:text-primary"}`}
                  >
                    <MapPin size={13.5} />
                    <span className="truncate">{t("country")}</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={locationMode === "nearby"}
                    onClick={() => selectLocationMode("nearby")}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12.5px] font-medium transition-all ${locationMode === "nearby" ? "bg-surface text-primary shadow-sm" : "text-primary-muted hover:text-primary"}`}
                  >
                    <Compass size={13.5} />
                    <span>{t("modeNearby")}</span>
                  </button>
                </div>

                {locationMode === "global" && (
                  <div className="mt-3 rounded-2xl border border-primary/10 bg-primary/[0.025] p-3.5">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Globe size={14} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-primary">{t("globalDefaultTitle")}</p>
                        <p className="mt-0.5 text-[12px] leading-relaxed text-primary-muted">{t("allCountriesHint")}</p>
                        <button
                          type="button"
                          onClick={() => selectLocationMode("country")}
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-surface px-3 py-1.5 text-[12px] font-medium text-primary transition-colors hover:bg-primary/5"
                        >
                          <MapPin size={12} />
                          <span>{t("chooseSpecificCountry")}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {locationMode === "country" && (
                  <div className="mt-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      {userCountry ? (
                        <button
                          type="button"
                          onClick={() => toggleTargetCountry(userCountry)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                            selectedCountries.includes(userCountry)
                              ? "border-primary bg-primary text-accent-foreground"
                              : "border-black/12 bg-surface text-primary hover:border-primary/40"
                          }`}
                        >
                          <MapPin size={11} />
                          <span>{t("nearbyMyCountry")}: {userCountry}</span>
                        </button>
                      ) : <span />}
                      <button
                        type="button"
                        onClick={() => selectLocationMode("global")}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary-muted transition-colors hover:text-primary"
                      >
                        <Globe size={11} />
                        <span>{t("switchToGlobal")}</span>
                      </button>
                    </div>

                    {selectedCountries.length > 0 && (
                      <div className="mb-2.5 flex flex-wrap gap-1.5">
                        {selectedCountries.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => toggleTargetCountry(c)}
                            className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
                          >
                            <span>{c}</span>
                            <X size={11} />
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="relative">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-muted" />
                      <input
                        type="text"
                        value={countrySearch}
                        onChange={(e) => setCountrySearch(e.target.value)}
                        placeholder={t("searchCountry")}
                        className="w-full rounded-xl bg-black/[0.04] py-2.5 pl-9 pr-8 text-sm text-primary outline-none placeholder:text-primary-muted/70 focus:ring-1 focus:ring-primary/20"
                        aria-label={t("searchCountry")}
                      />
                      {countrySearch && (
                        <button
                          type="button"
                          onClick={() => setCountrySearch("")}
                          aria-label={t("clear")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-primary-muted hover:text-primary"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-black/[0.06] bg-black/[0.015] divide-y divide-black/[0.04]">
                      {filteredCountries.length === 0 ? (
                        <p className="px-3 py-4 text-center text-[12px] text-primary-muted">{t("noCountriesMatch")}</p>
                      ) : (
                        filteredCountries.map((c) => {
                          const selected = selectedCountries.includes(c);
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => toggleTargetCountry(c)}
                              className={`flex w-full items-center justify-between px-3 py-2 text-left text-[13px] transition-colors ${
                                selected ? "bg-primary/[0.06] font-medium text-primary" : "text-primary-muted hover:bg-black/[0.025] hover:text-primary"
                              }`}
                            >
                              <span>{c}</span>
                              {selected && <Check size={14} className="text-primary" strokeWidth={2.4} />}
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[12px] text-primary-muted">
                        {selectedCountries.length > 0
                          ? t("countriesTargeted", { count: String(selectedCountries.length) })
                          : t("selectCountriesHint")}
                      </span>
                      <button
                        type="button"
                        onClick={() => update({ anywhere: false, locationTarget: "country", country: "", countries: [] })}
                        disabled={selectedCountries.length === 0}
                        className="text-[12px] font-medium text-primary underline-offset-2 hover:underline disabled:opacity-40 disabled:no-underline"
                      >
                        {t("clearAllCountries")}
                      </button>
                    </div>
                  </div>
                )}

                {locationMode === "nearby" && (
                  <div className="mt-3 rounded-2xl border border-black/[0.07] bg-black/[0.015] p-3.5">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="text-primary-muted">{t("distance")}</span>
                      <span className="font-semibold tabular-nums text-primary">{formatDistance(local.distance, distanceUnit)}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={FILTER_DISTANCE_MAX}
                      value={local.distance}
                      onChange={(e) => update({ distance: Number(e.target.value), anywhere: false, locationTarget: "location" })}
                      className="mt-2.5 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-black/10 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow"
                      aria-label={t("ariaMaxDistance")}
                    />
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {[10, 25, 50, 100, 200].map((km) => (
                        <button
                          key={km}
                          type="button"
                          onClick={() => update({ distance: km, anywhere: false, locationTarget: "location" })}
                          className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                            local.distance === km
                              ? "bg-primary text-accent-foreground"
                              : "bg-surface text-primary-muted ring-1 ring-black/10 hover:text-primary"
                          }`}
                        >
                          {formatDistance(km, distanceUnit)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Trust & activity */}
              <section className="px-5 py-4">
                <h3 className={HEADING}>{t("trustActivity")}</h3>
                <div className="flex items-center justify-between py-1.5">
                  <span>
                    <span className="block text-sm text-primary">{t("verifiedOnly")}</span>
                    <span className="block text-[12px] text-primary-muted">{t("authenticProfiles")}</span>
                  </span>
                  <Switch on={local.verifiedOnly} onChange={() => update({ verifiedOnly: !local.verifiedOnly })} label={t("verifiedOnly")} />
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span>
                    <span className="block text-sm text-primary">{t("recentlyActive")}</span>
                    <span className="block text-[12px] text-primary-muted">{t("recentlyActiveHint")}</span>
                  </span>
                  <Switch on={local.activeRecently} onChange={() => update({ activeRecently: !local.activeRecently })} label={t("recentlyActive")} />
                </div>
              </section>

              {/* Height */}
              <section className="px-5 py-5">
                <h3 className={HEADING}>{t("height")}</h3>
                <div className="flex items-center gap-2">
                  <select
                    value={local.heightMin}
                    onChange={(e) => update({ heightMin: Number(e.target.value) })}
                    className={SELECT}
                    aria-label={`${t("height")} min`}
                  >
                    {minOptions.map((v) => <option key={v} value={v}>{v} cm</option>)}
                  </select>
                  <span className="text-primary-muted">–</span>
                  <select
                    value={local.heightMax}
                    onChange={(e) => update({ heightMax: Number(e.target.value) })}
                    className={SELECT}
                    aria-label={`${t("height")} max`}
                  >
                    {maxOptions.map((v) => <option key={v} value={v}>{v} cm</option>)}
                  </select>
                </div>
                <p className="mt-2 text-[12px] text-primary-muted">{t("heightHint")}</p>
              </section>

              {/* Interests */}
              <section className="px-5 py-5">
                <h3 className={HEADING}>{t("interests")}</h3>
                <div className="flex flex-wrap gap-2">
                  {INTEREST_TAGS.map((interest) => (
                    <TagChip key={interest} active={(local.interests || []).includes(interest)} onClick={() => toggleInterest(interest)}>
                      {interest}
                    </TagChip>
                  ))}
                </div>
              </section>

              {/* Preferences */}
              <section className="px-5 py-2">
                <p className="mb-2 rounded-xl bg-primary/5 px-3 py-2 text-[11px] leading-relaxed text-primary-muted">{t("dealBreakersHint")}</p>
                {PREFERENCE_GROUPS.map((group) => {
                  const selected = group.tags.filter((tag) => (local.preferences || []).includes(tag.value));
                  return (
                    <Group
                      key={group.id}
                      title={group.labelKey ? t(group.labelKey) : group.label || group.id}
                      count={selected.length}
                      open={expandedGroups.includes(group.id)}
                      onToggle={() => toggleGroup(group.id)}
                    >
                      {group.tags.map((tag) => (
                        <TagChip key={tag.value} active={(local.preferences || []).includes(tag.value)} onClick={() => togglePreference(tag.value)}>
                          {tag.labelKey ? t(tag.labelKey) : tag.label}
                        </TagChip>
                      ))}
                    </Group>
                  );
                })}
              </section>
            </div>

            {/* Footer */}
            <div className="flex items-center gap-3 border-t border-black/[0.06] bg-surface px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                onClick={reset}
                disabled={activeCount === 0}
                className="px-1 py-3 text-sm font-medium text-primary-muted transition-colors hover:text-primary disabled:opacity-40"
              >
                {t("reset")}
              </button>
              <button
                onClick={handleApply}
                className="btn-gold-overlay flex flex-1 items-center justify-center gap-2 rounded-full bg-primary py-3 text-sm font-semibold text-accent-foreground transition-transform active:scale-[0.99]"
              >
                <span>{tc("apply")}</span>
                {activeCount > 0 && <span className="text-accent">· {activeCount}</span>}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
