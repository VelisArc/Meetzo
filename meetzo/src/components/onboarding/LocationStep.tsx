"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft, MapPin, Loader2, CheckCircle2, AlertTriangle, RefreshCw, ShieldCheck, Lock } from "lucide-react";
import { getAccuratePosition, reverseGeocode, formatAccuracy, GpsError } from "@/lib/geo";
import { countries } from "@/lib/countries";

// Literal-tuple `countries` needs a Set for plain-string membership checks.
const COUNTRY_SET: ReadonlySet<string> = new Set(countries);

// Normalize reverse-geocoded country names to match the standard countries list
function matchCountry(detected: string): string {
  if (!detected) return "";
  const dLower = detected.trim().toLowerCase();
  
  // Exact match
  const exact = countries.find((c) => c.toLowerCase() === dLower);
  if (exact) return exact;

  // Common aliases
  if (dLower.includes("united states") || dLower === "usa" || dLower === "us") return "United States";
  if (dLower.includes("united kingdom") || dLower === "uk" || dLower === "great britain" || dLower === "england") return "United Kingdom";
  if (dLower.includes("emirates") || dLower === "uae") return "United Arab Emirates";
  if (dLower.includes("russia")) return "Russia";
  if (dLower.includes("vietnam") || dLower.includes("viet nam")) return "Vietnam";
  if (dLower.includes("korea") && !dLower.includes("north")) return "South Korea";

  // Substring match
  const partial = countries.find((c) => dLower.includes(c.toLowerCase()) || c.toLowerCase().includes(dLower));
  if (partial) return partial;

  return detected;
}

export default function LocationStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep, prevStep } = useOnboarding();
  const [detecting, setDetecting] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [isGpsLocked, setIsGpsLocked] = useState<boolean>(Boolean(data.latitude && data.longitude));

  const handleDetectLocation = useCallback(async () => {
    setDetecting(true);
    setGpsError(null);

    try {
      // Step 1: Capture high-precision GPS fix (checks permissions & hardware GPS status)
      const fix = await getAccuratePosition(20000);
      setAccuracy(fix.accuracy);

      // Step 2: Reverse geocode to find exact City & Country
      let city = data.city || "";
      let country = data.location || "";
      try {
        const addr = await reverseGeocode(fix.latitude, fix.longitude);
        if (addr) {
          if (addr.city) city = addr.city;
          if (addr.country) {
            country = matchCountry(addr.country);
          }
        }
      } catch (geocodeErr) {
        console.warn("Reverse geocode fallback:", geocodeErr);
      }

      // `location` is a COUNTRY field — never let a city/state/default value
      // land in it, or discovery filters and the admin country lists break.
      const confirmedCountry = COUNTRY_SET.has(country) ? country : "";

      if (confirmedCountry) {
        // Step 3: Lock location to verified GPS coordinates and country
        updateData({
          latitude: fix.latitude,
          longitude: fix.longitude,
          location: confirmedCountry,
          city: city || data.city || "",
        });
        setIsGpsLocked(true);
        setGpsError(null);
      } else {
        // GPS worked but the country could not be resolved (geocoder gap,
        // disputed territory, missing countryName): keep the coordinates and
        // let the user pick the country manually instead of saving garbage.
        setIsGpsLocked(false);
        setGpsError("GPS location captured, but we couldn't verify your country. Please select it manually below.");
      }
    } catch (err: unknown) {
      console.error("GPS detection error:", err);
      if (err instanceof GpsError) {
        if (err.code === "gps_off") {
          setGpsError("Device GPS is turned OFF. Please turn ON Location in your phone's notification bar / Settings and try again.");
        } else if (err.code === "permission") {
          setGpsError("Location permission denied. Please allow location access in your device settings.");
        } else if (err.code === "timeout") {
          setGpsError("GPS timed out while acquiring satellites. Please step near a window or outdoors and try again.");
        } else if (err.code === "low_accuracy") {
          setGpsError(err.message || "GPS accuracy is too low. Please turn ON high-accuracy location.");
        } else {
          setGpsError(err.message || "Unable to acquire GPS lock. Please check your location settings.");
        }
      } else {
        setGpsError("Unable to get accurate GPS location. Please ensure location services are enabled.");
      }
    } finally {
      setDetecting(false);
    }
  }, [data.city, data.location, updateData]);

  const hasValidGps = data.latitude !== null && data.longitude !== null;
  // The location field must hold a real country — anything else (a city or
  // state name) breaks discovery filters and the admin country lists.
  const canContinue = Boolean(hasValidGps && COUNTRY_SET.has(data.location));

  return (
    <div className="space-y-5">
      {/* ── 1. GPS Verification Section (Mandatory Anti-Fake Check) ── */}
      <div className={`rounded-2xl border p-4 space-y-3 transition-all ${
        hasValidGps ? "border-emerald-500/25 bg-emerald-500/5 shadow-xs" : "border-primary/10 bg-surface"
      }`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center ${hasValidGps ? "bg-emerald-500/10 text-emerald-600" : "bg-primary/10 text-primary"}`}>
              <MapPin size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-primary">{t("gpsRequired") || "Verify Live GPS"}</h3>
              <p className="text-[11px] text-primary-muted">100% Real profiles verification</p>
            </div>
          </div>
          <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full uppercase tracking-wider">
            REQUIRED
          </span>
        </div>

        <p className="text-xs text-primary-muted leading-relaxed">
          {t("gpsRequiredHint") || "Live GPS verification is required to ensure authentic profiles and prevent fake accounts."}
        </p>

        {/* GPS Action Button */}
        {!hasValidGps && !detecting && (
          <button
            type="button"
            onClick={handleDetectLocation}
            className="w-full py-3.5 px-4 text-sm font-semibold text-white bg-primary hover:bg-primary/90 active:scale-[0.99] rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all"
          >
            <MapPin size={16} />
            {t("useCurrentLocation") || "Share Live GPS"}
          </button>
        )}

        {/* Detecting State */}
        {detecting && (
          <div className="flex items-center justify-center gap-2.5 py-3.5 px-4 rounded-xl bg-primary/5 border border-primary/10">
            <Loader2 size={18} className="animate-spin text-primary" />
            <span className="text-sm font-medium text-primary">{t("locating") || "Detecting GPS location..."}</span>
          </div>
        )}

        {/* GPS Verified Status Badge */}
        {hasValidGps && !detecting && (
          <div className="space-y-2 pt-1 border-t border-emerald-500/15">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs text-emerald-600 font-bold">
                <CheckCircle2 size={15} />
                <span>{t("locationCaptured") || "GPS Verified"} (Anti-Fake Protected)</span>
              </div>
              <button
                type="button"
                onClick={handleDetectLocation}
                className="text-xs text-primary hover:underline flex items-center gap-1 font-semibold"
              >
                <RefreshCw size={11} />
                {t("locationRetryHint") || "Retry"}
              </button>
            </div>
            
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-950 font-medium flex items-center gap-2">
              <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
              <span className="truncate">
                📍 {[data.city, data.location].filter(Boolean).join(", ")}
              </span>
            </div>

            {accuracy != null && (
              <p className="text-[11px] text-primary-muted">
                GPS Accuracy: <span className="font-semibold text-emerald-600">±{formatAccuracy(accuracy)}</span> (Satellite Lock Confirmed)
              </p>
            )}
          </div>
        )}

        {/* GPS Error Card */}
        {gpsError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 space-y-2 text-xs">
            <div className="flex items-start gap-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium">{gpsError}</p>
            </div>
            <div className="pl-6">
              <button
                type="button"
                onClick={handleDetectLocation}
                className="underline font-bold hover:text-rose-700 transition-colors"
              >
                {t("location.retry")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── 2. Country Selection (Full List & Anti-Fake Lock) ── */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="block text-xs font-semibold text-primary uppercase tracking-wider">
            {t("country")} <span className="text-rose-500">*</span>
          </label>
          {isGpsLocked && (
            <span className="text-[10px] font-bold text-emerald-600 flex items-center gap-1">
              <Lock size={10} /> Locked to GPS
            </span>
          )}
        </div>

        {isGpsLocked ? (
          /* Locked Country Badge based on verified GPS */
          <div className="w-full max-w-full box-border px-4 py-3 bg-emerald-500/5 border border-emerald-500/30 rounded-xl flex items-center justify-between">
            <span className="text-sm font-semibold text-primary truncate">
              {data.location || "Country Verified"}
            </span>
            <div className="flex items-center gap-1 text-emerald-600 text-xs font-bold shrink-0">
              <CheckCircle2 size={15} />
              <span>Verified</span>
            </div>
          </div>
        ) : (
          /* Searchable / Full Country Select without border overflow */
          <div className="relative w-full max-w-full box-border">
            <select
              value={data.location}
              onChange={(e) => updateData({ location: e.target.value })}
              className="w-full max-w-full box-border truncate px-4 py-3 bg-surface border border-primary/10 rounded-xl text-sm text-primary focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all appearance-none cursor-pointer"
            >
              <option value="">{t("selectCountry")}</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-primary-muted">
              <svg className="w-4 h-4 fill-current" viewBox="0 0 20 20">
                <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
              </svg>
            </div>
          </div>
        )}

        {isGpsLocked ? (
          <p className="text-[11px] text-emerald-600/90 font-medium">
            🛡️ Your country is verified by GPS to protect community safety and prevent fake accounts.
          </p>
        ) : (
          <p className="text-[11px] text-primary-muted">
            All 195+ countries supported. Tap &quot;Verify Live GPS&quot; above to automatically lock your authentic location.
          </p>
        )}
      </div>

      {/* ── 3. City Input ── */}
      <div className="space-y-1.5">
        <label className="block text-xs font-semibold text-primary uppercase tracking-wider">
          {t("city")} <span className="text-primary-muted font-normal text-xs lowercase">({(t("optional") || "optional").replace(/[()]/g, "")})</span>
        </label>
        <input
          type="text"
          value={data.city}
          onChange={(e) => updateData({ city: e.target.value })}
          placeholder="e.g. Mumbai, New York, London"
          maxLength={60}
          className="w-full max-w-full box-border px-4 py-3 bg-surface border border-primary/10 rounded-xl text-sm text-primary placeholder:text-primary-muted/50 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
        />
      </div>

      {/* ── 4. Navigation Buttons ── */}
      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={prevStep}
          className="py-3 px-4 rounded-xl border border-primary/10 text-primary hover:bg-primary/5 transition-all flex items-center justify-center gap-1.5 text-sm font-semibold"
        >
          <ArrowLeft size={16} />
          {t("back")}
        </button>
        <button
          type="button"
          onClick={nextStep}
          disabled={!canContinue}
          className="flex-1 py-3 px-6 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary/90 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 shadow-sm"
        >
          <span>{t("continue")}</span>
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
