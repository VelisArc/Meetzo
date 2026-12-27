"use client";

import { PREFERENCE_GROUPS } from "@/lib/preferenceCatalog";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import ProfileImage from "@/components/ProfileImage";
import {
  createSavedSearchFilter,
  deleteSavedSearchFilter,
  getSavedSearchFilters,
  searchProfiles,
  type SavedSearchFilter,
  type SearchFilters,
  type SearchResponse,
} from "@/lib/advancedSearch";
import { Search, BookmarkPlus, Trash2, Loader2, ChevronLeft, ChevronRight, MapPin, BadgeCheck, SlidersHorizontal } from "lucide-react";

type SearchForm = {
  orderBy: "newest" | "closest" | "most_active" | "likes";
  countries: string;
  preferenceTags: string[];
  activeRecently: boolean;
  query: string;
  location: string;
  ageMin: string;
  ageMax: string;
  distance: string;
  interests: string;
  education: string;
  profession: string;
  religion: string;
  exercise: string;
  diet: string;
  politics: string;
  heightMin: string;
  heightMax: string;
  smoking: string;
  drinking: string;
  gender: string;
  verified: boolean;
};

const EMPTY_FORM: SearchForm = {
  orderBy: "newest",
  countries: "",
  preferenceTags: [],
  activeRecently: false,
  query: "",
  location: "",
  ageMin: "18",
  ageMax: "60",
  distance: "",
  interests: "",
  education: "",
  profession: "",
  religion: "",
  exercise: "",
  diet: "",
  politics: "",
  heightMin: "",
  heightMax: "",
  smoking: "",
  drinking: "",
  gender: "",
  verified: false,
};
const PAGE_SIZE = 12;
const fieldClass = "mt-1.5 h-11 w-full rounded-xl border border-primary/10 bg-white px-3 text-sm text-primary outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10";
const labelClass = "block text-xs font-semibold text-primary/75";

function formToFilters(form: SearchForm, offset = 0): SearchFilters {
  const number = (value: string): number | undefined => {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const list = (value: string): string[] | undefined => {
    const values = value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20);
    return values.length ? values : undefined;
  };
  const filters: SearchFilters = {
    countries: list(form.countries),
    preferences: form.preferenceTags.length ? form.preferenceTags : undefined,
    activeRecently: form.activeRecently || undefined,
    query: form.query.trim() || undefined,
    location: form.location.trim() || undefined,
    ageMin: number(form.ageMin),
    ageMax: number(form.ageMax),
    distance: number(form.distance),
    interests: list(form.interests),
    education: list(form.education),
    profession: list(form.profession),
    religion: list(form.religion),
    exercise: list(form.exercise),
    diet: list(form.diet),
    politics: list(form.politics),
    heightMin: number(form.heightMin),
    heightMax: number(form.heightMax),
    smoking: form.smoking ? form.smoking === "yes" : undefined,
    drinking: form.drinking ? form.drinking === "yes" : undefined,
    gender: form.gender ? [form.gender] : undefined,
    verified: form.verified || undefined,
    orderBy: form.orderBy,
    limit: PAGE_SIZE,
    offset,
  };
  return filters;
}

function filtersToForm(filters: SearchFilters): SearchForm {
  return {
    ...EMPTY_FORM,
    orderBy: filters.orderBy || "newest",
    countries: (filters.countries ?? filters.androidDiscovery?.countries ?? []).join(", "),
    preferenceTags: filters.preferences ?? filters.androidDiscovery?.preferences ?? [],
    activeRecently: filters.activeRecently ?? filters.androidDiscovery?.activeRecently ?? false,
    query: filters.query || "",
    location: filters.location || "",
    ageMin: filters.ageMin === undefined ? "" : String(filters.ageMin),
    ageMax: filters.ageMax === undefined ? "" : String(filters.ageMax),
    distance: filters.distance === undefined ? "" : String(filters.distance),
    interests: filters.interests?.join(", ") || "",
    education: filters.education?.join(", ") || "",
    profession: filters.profession?.join(", ") || "",
    religion: filters.religion?.join(", ") || "",
    exercise: filters.exercise?.join(", ") || "",
    diet: filters.diet?.join(", ") || "",
    politics: filters.politics?.join(", ") || "",
    heightMin: filters.heightMin === undefined ? "" : String(filters.heightMin),
    heightMax: filters.heightMax === undefined ? "" : String(filters.heightMax),
    smoking: filters.smoking === undefined ? "" : filters.smoking ? "yes" : "no",
    drinking: filters.drinking === undefined ? "" : filters.drinking ? "yes" : "no",
    gender: filters.gender?.[0] || "",
    verified: filters.verified === true,
  };
}

export default function AdvancedSearchPage() {
  const t = useTranslations("filters");
  const tc = useTranslations("common");
  const tm = useTranslations("matches");
  const tl = useTranslations("labels");
  const tpd = useTranslations("profileDetail");
  const tMarket = useTranslations("marketplace");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [form, setForm] = useState<SearchForm>(EMPTY_FORM);
  const [search, setSearch] = useState<SearchResponse | null>(null);
  const [savedSearches, setSavedSearches] = useState<SavedSearchFilter[]>([]);
  const [savedName, setSavedName] = useState("");
  const [loading, setLoading] = useState(false);
  const [savedLoading, setSavedLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busySavedId, setBusySavedId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [offset, setOffset] = useState(0);

  const loadSavedSearches = useCallback(async () => {
    setSavedLoading(true);
    try {
      setSavedSearches(await getSavedSearchFilters());
    } catch {
      setError(tc("error"));
    } finally {
      setSavedLoading(false);
    }
  }, [tc]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    void loadSavedSearches();
  }, [authLoading, user, router, loadSavedSearches]);

  const runSearch = async (event?: FormEvent<HTMLFormElement>, nextOffset = 0, nextForm = form) => {
    event?.preventDefault();
    const minAge = nextForm.ageMin.trim() ? Number(nextForm.ageMin) : undefined;
    const maxAge = nextForm.ageMax.trim() ? Number(nextForm.ageMax) : undefined;
    const maxDistance = nextForm.distance.trim() ? Number(nextForm.distance) : undefined;
    const minHeight = nextForm.heightMin.trim() ? Number(nextForm.heightMin) : undefined;
    const maxHeight = nextForm.heightMax.trim() ? Number(nextForm.heightMax) : undefined;
    if ((minAge !== undefined && (!Number.isInteger(minAge) || minAge < 18 || minAge > 60)) ||
      (maxAge !== undefined && (!Number.isInteger(maxAge) || maxAge < 18 || maxAge > 60)) ||
      (minAge !== undefined && maxAge !== undefined && minAge > maxAge) ||
      (maxDistance !== undefined && (!Number.isFinite(maxDistance) || maxDistance < 1 || maxDistance > 20_000)) ||
      (minHeight !== undefined && (!Number.isFinite(minHeight) || minHeight < 0 || minHeight > 300)) ||
      (maxHeight !== undefined && (!Number.isFinite(maxHeight) || maxHeight < 0 || maxHeight > 300)) ||
      (minHeight !== undefined && maxHeight !== undefined && minHeight > maxHeight)) {
      setError(tc("error"));
      return;
    }
    setError("");
    setNotice("");
    setLoading(true);
    setOffset(nextOffset);
    try {
      const next = await searchProfiles(formToFilters(nextForm, nextOffset));
      setSearch(next);
    } catch {
      setSearch(null);
      setError(tc("error"));
    } finally {
      setLoading(false);
    }
  };

  const saveSearch = async () => {
    const name = savedName.trim();
    const criteria = formToFilters(form, 0);
    const { limit: _pageLimit, offset: _pageOffset, ...storedCriteria } = criteria;
    if (!name || Object.values(storedCriteria).every((value) => value === undefined || value === false || value === "")) {
      setError(tc("error"));
      return;
    }
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const saved = await createSavedSearchFilter(name, storedCriteria);
      setSavedSearches((current) => [saved, ...current.filter((item) => item.id !== saved.id)].slice(0, 20));
      setSavedName("");
      setNotice(tc("done"));
    } catch {
      setError(tc("error"));
    } finally {
      setSaving(false);
    }
  };

  const applySavedSearch = async (saved: SavedSearchFilter) => {
    const nextForm = filtersToForm(saved.filters);
    setForm(nextForm);
    await runSearch(undefined, 0, nextForm);
  };

  const removeSavedSearch = async (saved: SavedSearchFilter) => {
    setBusySavedId(saved.id);
    setError("");
    setNotice("");
    try {
      await deleteSavedSearchFilter(saved.id);
      setSavedSearches((current) => current.filter((item) => item.id !== saved.id));
      setNotice(tc("done"));
    } catch {
      setError(tc("error"));
    } finally {
      setBusySavedId("");
    }
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 pb-28 pt-24 sm:px-6 lg:px-8">
      <header className="mb-6 flex items-start gap-3">
        <span className="mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/5 text-primary"><SlidersHorizontal size={19} aria-hidden="true" /></span>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/45">Meetzo</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-primary sm:text-3xl">{t("findYourMatch")}</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-primary-muted">{t("theEssentials")}</p>
        </div>
      </header>

      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="space-y-5">
          <form onSubmit={(event) => void runSearch(event)} className="rounded-3xl border border-primary/10 bg-white p-4 shadow-sm sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className={`${labelClass} sm:col-span-2 lg:col-span-3`}>
                {tc("search")}
                <input className={fieldClass} value={form.query} onChange={(event) => setForm((value) => ({ ...value, query: event.target.value }))} maxLength={120} />
              </label>
              <label className={labelClass}>
                {t("location")}
                <input className={fieldClass} value={form.location} onChange={(event) => setForm((value) => ({ ...value, location: event.target.value }))} maxLength={80} />
              </label>
              <label className={labelClass}>
                {tMarket("sortBy")}
                <select className={fieldClass} value={form.orderBy} onChange={(event) => setForm((value) => ({ ...value, orderBy: event.target.value as SearchForm["orderBy"] }))}>
                  <option value="newest">{tMarket("sort.newest")}</option>
                  <option value="closest">{t("distance")}</option>
                  <option value="most_active">{t("recentlyActive")}</option>
                  <option value="likes">{tMarket("sort.popular")}</option>
                </select>
              </label>
              <label className={labelClass}>
                {t("interests")}
                <input className={fieldClass} value={form.interests} onChange={(event) => setForm((value) => ({ ...value, interests: event.target.value }))} maxLength={240} aria-describedby="advanced-search-interests-hint" />
                <span id="advanced-search-interests-hint" className="mt-1 block text-[10px] font-normal text-primary-muted">{t("identityCaption")}</span>
              </label>
              <label className={labelClass}>
                {t("ariaGender")}
                <select className={fieldClass} value={form.gender} onChange={(event) => setForm((value) => ({ ...value, gender: event.target.value }))}>
                  <option value="">{t("everyone")}</option>
                  <option value="woman">{t("women")}</option>
                  <option value="man">{t("men")}</option>
                  <option value="non_binary">{tl("nonBinary")}</option>
                </select>
              </label>
              <div className="sm:col-span-2 lg:col-span-3">
                <span className={labelClass}>{t("ageRange")}</span>
                <div className="mt-1.5 grid grid-cols-2 gap-3">
                  <label className="sr-only" htmlFor="search-age-min">{t("ariaMinAge")}</label>
                  <input id="search-age-min" type="number" min="18" max="60" className={fieldClass.replace("mt-1.5", "mt-0")} value={form.ageMin} onChange={(event) => setForm((value) => ({ ...value, ageMin: event.target.value }))} />
                  <label className="sr-only" htmlFor="search-age-max">{t("ariaMaxAge")}</label>
                  <input id="search-age-max" type="number" min="18" max="60" className={fieldClass.replace("mt-1.5", "mt-0")} value={form.ageMax} onChange={(event) => setForm((value) => ({ ...value, ageMax: event.target.value }))} />
                </div>
              </div>
              <label className={labelClass}>
                {t("distance")} ({tc("km")})
                <input type="number" min="1" max="20000" className={fieldClass} value={form.distance} onChange={(event) => setForm((value) => ({ ...value, distance: event.target.value }))} placeholder="—" />
              </label>
              <label className="flex min-h-11 items-center gap-2 self-end rounded-xl border border-primary/10 bg-white px-3 py-2 text-xs font-semibold text-primary sm:col-span-2 lg:col-span-2">
                <input type="checkbox" checked={form.verified} onChange={(event) => setForm((value) => ({ ...value, verified: event.target.checked }))} className="h-4 w-4 accent-primary" />
                {t("verifiedOnly")}
              </label>
              <label className={labelClass}>
                {t("country")}
                <input className={fieldClass} value={form.countries} maxLength={240}
                  onChange={(event) => setForm((value) => ({ ...value, countries: event.target.value }))} />
                <span className="mt-1 block text-[10px] font-normal text-primary-muted">{t("searchCountry")}</span>
              </label>
              <label className="flex min-h-11 items-center gap-2 self-end rounded-xl border border-primary/10 bg-white px-3 py-2 text-xs font-semibold text-primary">
                <input type="checkbox" checked={form.activeRecently} onChange={(event) => setForm((value) => ({ ...value, activeRecently: event.target.checked }))} className="h-4 w-4 accent-primary" />
                {t("recentlyActive")}
              </label>
              <details className="sm:col-span-2 lg:col-span-3 rounded-xl border border-primary/10 px-3 py-2">
                <summary className="cursor-pointer text-xs font-semibold text-primary">{t("preferences")} {form.preferenceTags.length > 0 && `(${form.preferenceTags.length})`}</summary>
                {PREFERENCE_GROUPS.map((group) => <div key={group.id} className="mt-3">
                  <p className="text-xs font-medium text-primary-muted">{group.labelKey ? t(group.labelKey) : group.label}</p>
                  <div className="mt-2 flex flex-wrap gap-2">{group.tags.map((tag) => {
                    const selected = form.preferenceTags.includes(tag.value);
                    return <button key={tag.value} type="button" aria-pressed={selected}
                      disabled={!selected && form.preferenceTags.length >= 40}
                      className={`rounded-full border px-3 py-1 text-xs ${selected ? "border-primary bg-primary text-accent-foreground" : "border-primary/15 text-primary"} disabled:opacity-50`}
                      onClick={() => setForm((value) => ({ ...value, preferenceTags: selected ? value.preferenceTags.filter((item) => item !== tag.value) : [...value.preferenceTags, tag.value].slice(0, 40) }))}>
                      {tag.labelKey ? t(tag.labelKey) : tag.label}
                    </button>;
                  })}</div>
                </div>)}
              </details>
              <details className="group sm:col-span-2 lg:col-span-3">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl border border-primary/10 px-3 text-xs font-semibold text-primary marker:hidden hover:bg-primary/[0.025]">
                  <span>{t("theNuance")}</span><ChevronRight size={15} className="transition-transform group-open:rotate-90" aria-hidden="true" />
                </summary>
                <div className="mt-3 grid gap-4 rounded-2xl bg-primary/[0.025] p-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <span className={labelClass}>{t("height")}</span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <label className="sr-only" htmlFor="search-height-min">{t("heightHint")}</label>
                      <input id="search-height-min" type="number" min="0" max="300" aria-describedby="advanced-search-height-range" className={fieldClass.replace("mt-1.5", "mt-0")} value={form.heightMin} onChange={(event) => setForm((value) => ({ ...value, heightMin: event.target.value }))} />
                      <label className="sr-only" htmlFor="search-height-max">{t("heightHint")}</label>
                      <input id="search-height-max" type="number" min="0" max="300" aria-describedby="advanced-search-height-range" className={fieldClass.replace("mt-1.5", "mt-0")} value={form.heightMax} onChange={(event) => setForm((value) => ({ ...value, heightMax: event.target.value }))} />
                    </div>
                    <span id="advanced-search-height-range" className="sr-only">{t("heightHint")}</span>
                  </div>
                  {([
                    ["education", t("education")], ["profession", tpd("work")], ["religion", t("religion")],
                    ["exercise", t("exercise")], ["diet", t("diet")], ["politics", t("politics")],
                  ] as const).map(([key, label]) => (
                    <label key={key} className={labelClass}>
                      {label}
                      <input className={fieldClass} value={form[key]} onChange={(event) => setForm((value) => ({ ...value, [key]: event.target.value }))} maxLength={240} />
                    </label>
                  ))}
                  <label className={labelClass}>
                    {t("smoking")}
                    <select className={fieldClass} value={form.smoking} onChange={(event) => setForm((value) => ({ ...value, smoking: event.target.value }))}>
                      <option value="">{t("everyone")}</option><option value="no">{t("nonSmoker")}</option><option value="yes">{tl("occasionally")} / {tl("regularly")}</option>
                    </select>
                  </label>
                  <label className={labelClass}>
                    {t("drinking")}
                    <select className={fieldClass} value={form.drinking} onChange={(event) => setForm((value) => ({ ...value, drinking: event.target.value }))}>
                      <option value="">{t("everyone")}</option><option value="no">{t("noDrinking")}</option><option value="yes">{tl("socially")} / {tl("regularly")}</option>
                    </select>
                  </label>
                </div>
              </details>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-primary/8 pt-4">
              <button type="submit" disabled={loading || authLoading || !user} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-60">
                {loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}{loading ? tc("loading") : tc("search")}
              </button>
              <label className="sr-only" htmlFor="saved-search-name">{tc("save")}</label>
              <input id="saved-search-name" className="h-10 min-w-40 flex-1 rounded-xl border border-primary/10 bg-white px-3 text-sm outline-none focus:border-primary/35" value={savedName} onChange={(event) => setSavedName(event.target.value)} maxLength={60} />
              <button type="button" onClick={() => void saveSearch()} disabled={saving || !savedName.trim() || (savedSearches.length >= 20 && !savedSearches.some((item) => item.name === savedName.trim()))} className="inline-flex h-10 items-center gap-2 rounded-xl border border-primary/15 px-3 text-xs font-semibold text-primary transition hover:bg-primary/5 disabled:opacity-45">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <BookmarkPlus size={14} />}{saving ? tc("saving") : tc("save")}
              </button>
            </div>
          </form>

          {search && (
            <section aria-live="polite" aria-busy={loading}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-primary">{tm("allMatches", { count: search.total })}</h2>
                <span className="text-xs text-primary-muted">{tm("sortNewest")}</span>
              </div>
              {search.results.length === 0 ? (
                <div className="rounded-3xl border border-primary/10 bg-white px-6 py-12 text-center">
                  <Search size={22} className="mx-auto text-primary/35" aria-hidden="true" />
                  <h3 className="mt-3 text-base font-semibold text-primary">{tm("noMatchesYet")}</h3>
                  <p className="mt-1 text-sm text-primary-muted">{tm("noMatchesDesc")}</p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {search.results.map((profile) => (
                    <button key={profile.uid} type="button" onClick={() => router.push(`/?profile=${encodeURIComponent(profile.uid)}`)} className="group overflow-hidden rounded-2xl border border-primary/10 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                      <div className="relative aspect-[4/3] overflow-hidden bg-primary/5">
                        <ProfileImage src={profile.photos[0]} alt={profile.name} fill sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw" className="object-cover transition duration-300 group-hover:scale-[1.02]" fallbackText={profile.name} fallbackClassName="flex h-full w-full items-center justify-center bg-primary/5 text-4xl font-semibold text-primary/35" />
                        {profile.distance !== null && profile.distance > 0 && <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] font-medium text-white"><MapPin size={11} />{profile.distance} {tc("km")}</span>}
                      </div>
                      <div className="p-3.5">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                          <span className="truncate">{profile.name}{profile.age ? `, ${profile.age}` : ""}</span>
                          {profile.verified && <BadgeCheck size={14} className="shrink-0 text-emerald-600" aria-label={t("verifiedOnly")} />}
                        </div>
                        {profile.interests.length > 0 && <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-primary-muted">{profile.interests.slice(0, 4).join(" · ")}</p>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-4 flex items-center justify-between">
                <button type="button" disabled={loading || offset <= 0} onClick={() => void runSearch(undefined, Math.max(0, offset - PAGE_SIZE))} className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-40"><ChevronLeft size={15} />{tc("back")}</button>
                <span className="text-[11px] text-primary-muted">{Math.min(offset + 1, Math.max(search.total, 1))}–{Math.min(offset + search.results.length, search.total)} / {search.total}</span>
                <button type="button" disabled={loading || !search.hasMore} onClick={() => void runSearch(undefined, offset + PAGE_SIZE)} className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-40">{tc("next")}<ChevronRight size={15} /></button>
              </div>
            </section>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-primary/10 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-primary">{t("preferences")}</h2>
            <span className="rounded-full bg-primary/5 px-2 py-1 text-[10px] font-semibold tabular-nums text-primary/70">{savedSearches.length}/20</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-primary-muted">{t("curate")}</p>
          {savedLoading ? (
            <div className="mt-4 flex items-center gap-2 text-xs text-primary-muted"><Loader2 size={14} className="animate-spin" />{tc("loading")}</div>
          ) : savedSearches.length === 0 ? (
            <p className="mt-4 rounded-xl bg-primary/[0.035] px-3 py-4 text-xs leading-relaxed text-primary-muted">{t("noActiveFilters")}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {savedSearches.map((saved) => (
                <li key={saved.id} className="flex items-center gap-1 rounded-xl border border-primary/8 p-1">
                  <button type="button" onClick={() => void applySavedSearch(saved)} className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-primary transition hover:bg-primary/5">
                    <span className="block truncate">{saved.name}</span>
                    <span className="mt-0.5 block text-[10px] font-normal text-primary-muted">{saved.filters.location || saved.filters.countries?.join(", ") || saved.filters.androidDiscovery?.countries?.join(", ") || saved.filters.interests?.join(", ") || t("theEssentials")}</span>
                  </button>
                  <button type="button" onClick={() => void removeSavedSearch(saved)} disabled={busySavedId !== ""} aria-label={`${tc("delete")} ${saved.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-primary/45 transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50">
                    {busySavedId === saved.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </main>
  );
}
