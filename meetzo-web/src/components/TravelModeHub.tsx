"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import ProfileImage from "@/components/ProfileImage";
import {
  AlertTriangle,
  Calendar,
  Check,
  Compass,
  Globe,
  Loader2,
  MapPin,
  Plane,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

type TabId = "passport" | "trips" | "discover";

type TravelProfile = {
  uid: string;
  home_city?: string | null;
  home_country?: string | null;
  current_city?: string | null;
  current_country?: string | null;
  travel_mode: number;
  travel_start_date?: string | null;
  travel_end_date?: string | null;
  destination_cities?: string | string[];
  privacy_level: "city" | "country" | "exact" | "hidden";
  auto_expand_matches: number;
};

type TravelTrip = {
  id: string;
  title: string;
  destination_city: string;
  destination_country: string;
  start_date: string;
  end_date: string;
  purpose: string;
  status: "planned" | "ongoing" | "completed" | "cancelled";
  is_public: number;
  notes?: string | null;
};

type TravelAlert = {
  id: string;
  trip_id: string;
  alert_type: string;
  severity: string;
  title: string;
  description?: string | null;
  is_read: number;
  created_at: string;
};

type DiscoverMatch = {
  uid: string;
  fullName: string;
  age: number | null;
  city: string;
  country: string | null;
  bio: string;
  interests: string[];
  photo: string | null;
  verified: boolean;
};

type DiscoverVenue = {
  id: string;
  name: string;
  category: string;
  address: string;
  city: string;
  rating: number | null;
  verified: number;
};

type DiscoverTraveler = {
  id: string;
  uid: string;
  title: string;
  destinationCity: string;
  startDate: string;
  endDate: string;
  purpose: string;
  fullName: string;
  photo: string | null;
  verified: boolean;
};

type SummaryPayload = {
  profile: TravelProfile;
  counts: {
    total: number;
    planned: number;
    ongoing: number;
    completed: number;
    unreadAlerts: number;
  };
  activeTrip: TravelTrip | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "request_failed");
  return data;
}

export default function TravelModeHub() {
  const t = useTranslations("travelMode");
  const tc = useTranslations("common");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<TabId>("passport");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [trips, setTrips] = useState<TravelTrip[]>([]);
  const [selectedTripId, setSelectedTripId] = useState("");
  const [alerts, setAlerts] = useState<TravelAlert[]>([]);

  const [passportDraft, setPassportDraft] = useState({
    home_city: "",
    home_country: "",
    current_city: "",
    current_country: "",
    travel_mode: false,
    travel_start_date: "",
    travel_end_date: "",
    privacy_level: "city" as "city" | "country" | "exact" | "hidden",
    auto_expand_matches: true,
  });

  const [tripDraft, setTripDraft] = useState({
    title: "",
    destination_city: "",
    destination_country: "",
    start_date: "",
    end_date: "",
    purpose: "leisure",
    is_public: false,
    notes: "",
  });

  const [discoverCity, setDiscoverCity] = useState("");
  const [discoverData, setDiscoverData] = useState<{
    city: string;
    matches: DiscoverMatch[];
    venues: DiscoverVenue[];
    travelers: DiscoverTraveler[];
  }>({ city: "", matches: [], venues: [], travelers: [] });

  const loadTripAlerts = useCallback(async (tripId: string) => {
    if (!tripId) {
      setAlerts([]);
      return;
    }
    try {
      const list = await request<TravelAlert[]>(`/api/travel/trips/${encodeURIComponent(tripId)}/alerts`);
      setAlerts(Array.isArray(list) ? list : []);
    } catch {
      setAlerts([]);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [sumRes, tripsRes, discRes] = await Promise.all([
        request<SummaryPayload>("/api/travel/summary"),
        request<TravelTrip[]>("/api/travel/trips"),
        request<{ city: string; matches: DiscoverMatch[]; venues: DiscoverVenue[]; travelers: DiscoverTraveler[] }>(
          "/api/travel/discover",
        ),
      ]);

      setSummary(sumRes);
      const p = sumRes.profile;
      setPassportDraft({
        home_city: p.home_city || "",
        home_country: p.home_country || "",
        current_city: p.current_city || "",
        current_country: p.current_country || "",
        travel_mode: p.travel_mode === 1,
        travel_start_date: p.travel_start_date || "",
        travel_end_date: p.travel_end_date || "",
        privacy_level: p.privacy_level || "city",
        auto_expand_matches: p.auto_expand_matches !== 0,
      });

      const safeTrips = Array.isArray(tripsRes) ? tripsRes : [];
      setTrips(safeTrips);
      const nextTripId = safeTrips.find((tr) => tr.id === selectedTripId)?.id || safeTrips[0]?.id || "";
      setSelectedTripId(nextTripId);
      if (nextTripId) {
        await loadTripAlerts(nextTripId);
      } else {
        setAlerts([]);
      }

      setDiscoverData(discRes);
      if (discRes.city && !discoverCity) setDiscoverCity(discRes.city);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [discoverCity, loadTripAlerts, selectedTripId, t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth?returnUrl=/travel");
      return;
    }
    void loadAll();
  }, [authLoading, user, router, loadAll]);

  const savePassport = async () => {
    setBusy("passport");
    setError("");
    setNotice("");
    try {
      await request("/api/travel/profile", {
        method: "POST",
        body: JSON.stringify({
          ...passportDraft,
          travel_mode: passportDraft.travel_mode ? 1 : 0,
          auto_expand_matches: passportDraft.auto_expand_matches ? 1 : 0,
          destination_cities: passportDraft.current_city ? [passportDraft.current_city] : [],
        }),
      });
      setNotice(t("passportSaved"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const createTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("createTrip");
    setError("");
    setNotice("");
    try {
      await request("/api/travel/trips", {
        method: "POST",
        body: JSON.stringify(tripDraft),
      });
      setTripDraft({
        title: "",
        destination_city: "",
        destination_country: "",
        start_date: "",
        end_date: "",
        purpose: "leisure",
        is_public: false,
        notes: "",
      });
      setNotice(t("tripCreated"));
      await loadAll();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const updateTripStatus = async (tripId: string, status: TravelTrip["status"]) => {
    setBusy(`status:${tripId}`);
    setError("");
    setNotice("");
    try {
      await request(`/api/travel/trips/${encodeURIComponent(tripId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setNotice(t("tripUpdated"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const deleteTrip = async (tripId: string) => {
    setBusy(`delete:${tripId}`);
    setError("");
    setNotice("");
    try {
      await request(`/api/travel/trips/${encodeURIComponent(tripId)}`, {
        method: "DELETE",
      });
      setNotice(t("tripDeleted"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const sendSafetyCheckin = async (tripId: string, status: "safe" | "delayed" | "need_help") => {
    setBusy(`checkin:${tripId}`);
    setError("");
    setNotice("");
    try {
      await request(`/api/travel/trips/${encodeURIComponent(tripId)}/checkin`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      setNotice(t("checkinRecorded"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const markAlertRead = async (alertId: string) => {
    try {
      await request(`/api/travel/alerts/${encodeURIComponent(alertId)}/read`, {
        method: "PATCH",
        body: "{}",
      });
      setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, is_read: 1 } : a)));
    } catch {
      /* ignore */
    }
  };

  const searchDestination = async () => {
    setBusy("discover");
    setError("");
    try {
      const q = discoverCity.trim() ? `?city=${encodeURIComponent(discoverCity.trim())}` : "";
      const res = await request<{
        city: string;
        matches: DiscoverMatch[];
        venues: DiscoverVenue[];
        travelers: DiscoverTraveler[];
      }>(`/api/travel/discover${q}`);
      setDiscoverData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("loadFailed"));
    } finally {
      setBusy("");
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Plane }> = [
    { id: "passport", label: t("tabs.passport"), icon: Globe },
    { id: "trips", label: t("tabs.trips"), icon: Calendar },
    { id: "discover", label: t("tabs.discover"), icon: Compass },
  ];

  if (authLoading || loading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 pb-28 pt-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary/50">{t("eyebrow")}</p>
          <h1 className="mt-1 text-2xl font-bold text-primary sm:text-3xl">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-primary-muted">{t("subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-black/10 bg-surface px-4 text-sm font-semibold text-primary hover:bg-black/5"
        >
          <RefreshCw size={15} />
          {tc("retry")}
        </button>
      </header>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
          <p className="text-xs text-primary-muted">{t("stats.mode")}</p>
          <p className="mt-1 text-lg font-bold text-primary">
            {passportDraft.travel_mode ? t("stats.active") : t("stats.off")}
          </p>
        </div>
        <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
          <p className="text-xs text-primary-muted">{t("stats.destination")}</p>
          <p className="mt-1 truncate text-lg font-bold text-primary">
            {passportDraft.current_city || summary?.activeTrip?.destination_city || t("stats.unset")}
          </p>
        </div>
        <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
          <p className="text-xs text-primary-muted">{t("stats.trips")}</p>
          <p className="mt-1 text-lg font-bold text-primary">{summary?.counts.total ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
          <p className="text-xs text-primary-muted">{t("stats.unreadAlerts")}</p>
          <p className="mt-1 text-lg font-bold text-primary">{summary?.counts.unreadAlerts ?? 0}</p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl bg-rose-50 p-3.5 text-sm text-rose-800">{error}</p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-2xl bg-emerald-50 p-3.5 text-sm text-emerald-800">{notice}</p>
      ) : null}

      <nav className="flex gap-2 overflow-x-auto pb-1" aria-label={t("title")}>
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors ${
              tab === id
                ? "bg-primary text-white shadow-xs"
                : "border border-black/10 bg-surface text-primary hover:bg-black/5"
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>

      {tab === "passport" && (
        <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
          <div>
            <h2 className="text-lg font-bold text-primary">{t("passportHeading")}</h2>
            <p className="mt-1 text-sm text-primary-muted">{t("passportDesc")}</p>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2.5 text-sm font-semibold text-primary">
              <input
                type="checkbox"
                checked={passportDraft.travel_mode}
                onChange={(e) => setPassportDraft((p) => ({ ...p, travel_mode: e.target.checked }))}
                className="h-4 w-4 accent-primary"
              />
              {t("enableTravelMode")}
            </label>
            <label className="flex items-center gap-2.5 text-sm font-semibold text-primary">
              <input
                type="checkbox"
                checked={passportDraft.auto_expand_matches}
                onChange={(e) => setPassportDraft((p) => ({ ...p, auto_expand_matches: e.target.checked }))}
                className="h-4 w-4 accent-primary"
              />
              {t("autoExpandMatches")}
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-primary">
              {t("fields.homeCity")}
              <input
                value={passportDraft.home_city}
                onChange={(e) => setPassportDraft((p) => ({ ...p, home_city: e.target.value }))}
                placeholder={t("placeholders.city")}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-primary">
              {t("fields.homeCountry")}
              <input
                value={passportDraft.home_country}
                onChange={(e) => setPassportDraft((p) => ({ ...p, home_country: e.target.value }))}
                placeholder={t("placeholders.country")}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-primary">
              {t("fields.destinationCity")}
              <input
                value={passportDraft.current_city}
                onChange={(e) => setPassportDraft((p) => ({ ...p, current_city: e.target.value }))}
                placeholder={t("placeholders.city")}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-primary">
              {t("fields.destinationCountry")}
              <input
                value={passportDraft.current_country}
                onChange={(e) => setPassportDraft((p) => ({ ...p, current_country: e.target.value }))}
                placeholder={t("placeholders.country")}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-primary">
              {t("fields.startDate")}
              <input
                type="date"
                value={passportDraft.travel_start_date}
                onChange={(e) => setPassportDraft((p) => ({ ...p, travel_start_date: e.target.value }))}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-primary">
              {t("fields.endDate")}
              <input
                type="date"
                value={passportDraft.travel_end_date}
                onChange={(e) => setPassportDraft((p) => ({ ...p, travel_end_date: e.target.value }))}
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-primary sm:col-span-2">
              {t("fields.privacyLevel")}
              <select
                value={passportDraft.privacy_level}
                onChange={(e) =>
                  setPassportDraft((p) => ({
                    ...p,
                    privacy_level: e.target.value as TravelProfile["privacy_level"],
                  }))
                }
                className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
              >
                {(["city", "country", "exact", "hidden"] as const).map((lvl) => (
                  <option key={lvl} value={lvl}>{t(`privacy.${lvl}`)}</option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            disabled={busy === "passport"}
            onClick={() => void savePassport()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === "passport" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            {t("savePassport")}
          </button>
        </section>
      )}

      {tab === "trips" && (
        <div className="space-y-5">
          <form onSubmit={(e) => void createTrip(e)} className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
            <h2 className="text-lg font-bold text-primary">{t("newTripHeading")}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-primary sm:col-span-2">
                {t("fields.tripTitle")}
                <input
                  required
                  value={tripDraft.title}
                  onChange={(e) => setTripDraft((p) => ({ ...p, title: e.target.value }))}
                  placeholder={t("placeholders.tripTitle")}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-primary">
                {t("fields.destinationCity")}
                <input
                  required
                  value={tripDraft.destination_city}
                  onChange={(e) => setTripDraft((p) => ({ ...p, destination_city: e.target.value }))}
                  placeholder={t("placeholders.city")}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-primary">
                {t("fields.destinationCountry")}
                <input
                  required
                  value={tripDraft.destination_country}
                  onChange={(e) => setTripDraft((p) => ({ ...p, destination_country: e.target.value }))}
                  placeholder={t("placeholders.country")}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-primary">
                {t("fields.startDate")}
                <input
                  required
                  type="date"
                  value={tripDraft.start_date}
                  onChange={(e) => setTripDraft((p) => ({ ...p, start_date: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-primary">
                {t("fields.endDate")}
                <input
                  required
                  type="date"
                  value={tripDraft.end_date}
                  onChange={(e) => setTripDraft((p) => ({ ...p, end_date: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-primary">
                {t("fields.purpose")}
                <select
                  value={tripDraft.purpose}
                  onChange={(e) => setTripDraft((p) => ({ ...p, purpose: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                >
                  {(["leisure", "business", "dating", "mixed"] as const).map((p) => (
                    <option key={p} value={p}>{t(`purpose.${p}`)}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 pt-5 text-xs font-semibold text-primary">
                <input
                  type="checkbox"
                  checked={tripDraft.is_public}
                  onChange={(e) => setTripDraft((p) => ({ ...p, is_public: e.target.checked }))}
                  className="h-4 w-4 accent-primary"
                />
                {t("fields.isPublic")}
              </label>
              <label className="text-xs font-semibold text-primary sm:col-span-2">
                {t("fields.notes")}
                <input
                  value={tripDraft.notes}
                  onChange={(e) => setTripDraft((p) => ({ ...p, notes: e.target.value }))}
                  placeholder={t("placeholders.notes")}
                  className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy === "createTrip"}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy === "createTrip" ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
              {t("addTrip")}
            </button>
          </form>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-primary">{t("myTripsHeading")}</h2>
            {trips.length === 0 ? (
              <p className="rounded-2xl border border-black/[0.07] bg-surface p-5 text-sm text-primary-muted">
                {t("noTrips")}
              </p>
            ) : (
              trips.map((trip) => (
                <article key={trip.id} className="space-y-3 rounded-2xl border border-black/[0.07] bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-primary">{trip.title}</h3>
                      <p className="text-xs text-primary-muted">
                        {trip.destination_city}, {trip.destination_country} · {trip.start_date} → {trip.end_date}
                      </p>
                    </div>
                    <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                      {t(`tripStatus.${trip.status}`)}
                    </span>
                  </div>
                  {trip.notes && <p className="text-xs text-primary-muted">{trip.notes}</p>}
                  <div className="flex flex-wrap gap-2">
                    {trip.status === "planned" && (
                      <button
                        type="button"
                        disabled={busy === `status:${trip.id}`}
                        onClick={() => void updateTripStatus(trip.id, "ongoing")}
                        className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        {t("actions.activate")}
                      </button>
                    )}
                    {trip.status !== "completed" && (
                      <button
                        type="button"
                        disabled={busy === `status:${trip.id}`}
                        onClick={() => void updateTripStatus(trip.id, "completed")}
                        className="rounded-full border border-black/15 px-3.5 py-1.5 text-xs font-semibold text-primary"
                      >
                        {t("actions.complete")}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy === `checkin:${trip.id}`}
                      onClick={() => void sendSafetyCheckin(trip.id, "safe")}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800"
                    >
                      <ShieldCheck size={13} />
                      {t("actions.checkInSafe")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTripId(trip.id);
                        void loadTripAlerts(trip.id);
                      }}
                      className="rounded-full border border-black/15 px-3.5 py-1.5 text-xs font-semibold text-primary"
                    >
                      {t("actions.viewAlerts")}
                    </button>
                    <button
                      type="button"
                      disabled={busy === `delete:${trip.id}`}
                      onClick={() => void deleteTrip(trip.id)}
                      aria-label={t("actions.delete")}
                      className="rounded-full border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </article>
              ))
            )}
          </section>

          {alerts.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-black/[0.07] bg-surface p-5">
              <h2 className="flex items-center gap-2 text-base font-bold text-primary">
                <AlertTriangle size={16} className="text-amber-600" />
                {t("alertsHeading")}
              </h2>
              {alerts.map((alert) => (
                <div key={alert.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-black/[0.03] p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-primary">{alert.title}</p>
                    {alert.description && <p className="mt-1 text-xs text-primary-muted">{alert.description}</p>}
                  </div>
                  {!alert.is_read && (
                    <button
                      type="button"
                      onClick={() => void markAlertRead(alert.id)}
                      className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs font-semibold text-primary"
                    >
                      {t("actions.markAlertRead")}
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {tab === "discover" && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-black/[0.07] bg-surface p-4">
            <input
              value={discoverCity}
              onChange={(e) => setDiscoverCity(e.target.value)}
              placeholder={t("placeholders.searchCity")}
              className="min-h-10 flex-1 rounded-xl border border-black/10 bg-surface px-3 text-sm"
            />
            <button
              type="button"
              disabled={busy === "discover"}
              onClick={() => void searchDestination()}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy === "discover" ? <Loader2 size={15} className="animate-spin" /> : <Compass size={15} />}
              {t("searchCity")}
            </button>
          </div>

          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-primary">
              <Users size={16} />
              {t("discoverMembersHeading", { city: discoverData.city || t("stats.unset") })}
            </h2>
            {discoverData.matches.length === 0 ? (
              <p className="rounded-2xl border border-black/[0.07] bg-surface p-4 text-sm text-primary-muted">
                {t("noDiscoverMembers")}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {discoverData.matches.map((m) => (
                  <article key={m.uid} className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                    <div className="flex items-center gap-3">
                      <ProfileImage
                        src={m.photo || undefined}
                        alt=""
                        width={48}
                        height={48}
                        fallbackText={m.fullName}
                        className="h-12 w-12 rounded-full object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-primary">
                          {m.fullName}{m.age ? `, ${m.age}` : ""}
                        </p>
                        <p className="truncate text-xs text-primary-muted">{m.city}</p>
                      </div>
                    </div>
                    {m.bio && <p className="mt-2 line-clamp-2 text-xs text-primary-muted">{m.bio}</p>}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-primary">
              <MapPin size={16} />
              {t("discoverVenuesHeading")}
            </h2>
            {discoverData.venues.length === 0 ? (
              <p className="rounded-2xl border border-black/[0.07] bg-surface p-4 text-sm text-primary-muted">
                {t("noDiscoverVenues")}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {discoverData.venues.map((v) => (
                  <article key={v.id} className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-primary">{v.name}</h3>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                        {v.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-primary-muted">{v.address}</p>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
