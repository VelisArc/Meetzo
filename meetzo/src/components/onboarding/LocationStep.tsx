"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft, MapPin, Loader2, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { getAccuratePosition, reverseGeocode, formatAccuracy, GpsError } from "@/lib/geo";

export default function LocationStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep, prevStep } = useOnboarding();
  const [detecting, setDetecting] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [detectedCity, setDetectedCity] = useState<string>(data.city || "");
  const [detectedCountry, setDetectedCountry] = useState<string>(data.location || "");

  const handleDetectLocation = useCallback(async () => {
    setDetecting(true);
    setGpsError(null);

    try {
      // Step 1: Capture accurate GPS fix (checks permissions & device GPS status)
      const fix = await getAccuratePosition(18000);
      setAccuracy(fix.accuracy);

      // Step 2: Reverse geocode to find exact City & Country
      let city = data.city || "";
      let country = data.location || "";
      try {
        const addr = await reverseGeocode(fix.latitude, fix.longitude);
        if (addr) {
          if (addr.city) city = addr.city;
          if (addr.country) country = addr.country;
          setDetectedCity(city);
          setDetectedCountry(country);
        }
      } catch (geocodeErr) {
        console.warn("Reverse geocode fallback:", geocodeErr);
      }

      // Step 3: Update onboarding state with confirmed GPS + location
      updateData({
        latitude: fix.latitude,
        longitude: fix.longitude,
        location: country || data.location || "India",
        city: city || data.city || "",
      });

      setGpsError(null);
    } catch (err: unknown) {
      console.error("GPS detection error:", err);
      if (err instanceof GpsError) {
        if (err.code === "gps_off") {
          setGpsError("Device GPS is turned OFF. Please turn ON Location in your phone's notification bar / Settings and try again.");
        } else if (err.code === "permission") {
          setGpsError("Location permission denied. Please allow location access in your device settings.");
        } else if (err.code === "timeout") {
          setGpsError("GPS timed out while searching for satellites. Please ensure you have GPS signal and try again.");
        } else if (err.code === "low_accuracy") {
          setGpsError(err.message || "GPS accuracy is too low. Please turn ON device GPS.");
        } else {
          setGpsError(err.message || "Unable to acquire GPS lock. Please check your settings.");
        }
      } else {
        setGpsError("Unable to get accurate GPS location. Please ensure location services are enabled.");
      }
    } finally {
      setDetecting(false);
    }
  }, [data.city, data.location, updateData]);

  const hasValidLocation = data.latitude !== null && data.longitude !== null;
  const canContinue = Boolean(hasValidLocation && data.location);

  return (
    <div className="space-y-5">
      {/* GPS Section */}
      <div className={`rounded-2xl border p-4 space-y-3 transition-all ${
        hasValidLocation ? "border-emerald-500/20 bg-emerald-500/5" : "border-primary/10 bg-surface"
      }`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MapPin size={18} className={hasValidLocation ? "text-emerald-600" : "text-primary"} />
            <h3 className="text-sm font-semibold text-primary">{t("location.liveGps")}</h3>
          </div>
          <span className="text-[11px] text-rose-500 font-semibold uppercase tracking-wider">{t("location.mandatory")}</span>
        </div>

        <p className="text-xs text-primary-muted leading-relaxed">{t("location.mandatoryHint")}</p>

        {/* GPS Action / Status */}
        {!hasValidLocation && !detecting && (
          <button
            type="button"
            onClick={handleDetectLocation}
            className="w-full py-3.5 px-4 text-sm font-semibold text-white bg-primary hover:bg-primary/90 active:scale-[0.99] rounded-xl flex items-center justify-center gap-2 shadow-sm transition-all"
          >
            <MapPin size={16} />
            {t("location.share")}
          </button>
        )}

        {detecting && (
          <div className="flex items-center justify-center gap-2.5 py-3.5 px-4 rounded-xl bg-primary/5 border border-primary/10">
            <Loader2 size={18} className="animate-spin text-primary" />
            <span className="text-sm font-medium text-primary">{t("location.detecting")}</span>
          </div>
        )}

        {hasValidLocation && !detecting && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm text-emerald-600 font-semibold">
                <CheckCircle2 size={16} />
                <span>{t("location.verified")}</span>
              </div>
              <button
                type="button"
                onClick={handleDetectLocation}
                className="text-xs text-primary hover:underline flex items-center gap-1 font-medium"
              >
                <RefreshCw size={12} />
                {t("location.retry")}
              </button>
            </div>
            {(detectedCity || detectedCountry) && (
              <p className="text-xs font-medium text-primary">
                📍 {[detectedCity, detectedCountry].filter(Boolean).join(", ")}
              </p>
            )}
            {accuracy != null && (
              <p className="text-[11px] text-primary-muted">
                GPS Accuracy: <span className="font-semibold text-emerald-600">±{formatAccuracy(accuracy)}</span> (High Precision Lock)
              </p>
            )}
          </div>
        )}

        {/* Error Alert Card */}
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
                className="underline font-semibold hover:text-rose-700 transition-colors"
              >
                {t("location.retry")}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Country Selection */}
      <div>
        <label className="block text-xs font-medium text-primary-muted uppercase tracking-wider mb-2">
          {t("country")} <span className="text-rose-500">*</span>
        </label>
        <select
          value={data.location}
          onChange={(e) => updateData({ location: e.target.value })}
          className="w-full px-4 py-3 bg-surface border border-primary/10 rounded-xl text-sm text-primary focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
        >
          <option value="">{t("selectCountry")}</option>
          <option value="India">India</option>
          <option value="United States">United States</option>
          <option value="United Kingdom">United Kingdom</option>
          <option value="Canada">Canada</option>
          <option value="Australia">Australia</option>
          <option value="Germany">Germany</option>
          <option value="France">France</option>
          <option value="Brazil">Brazil</option>
          <option value="Japan">Japan</option>
          <option value="South Korea">South Korea</option>
          <option value="Mexico">Mexico</option>
          <option value="Italy">Italy</option>
          <option value="Spain">Spain</option>
          <option value="Russia">Russia</option>
          <option value="China">China</option>
          <option value="UAE">UAE</option>
          <option value="Saudi Arabia">Saudi Arabia</option>
          <option value="Pakistan">Pakistan</option>
          <option value="Bangladesh">Bangladesh</option>
          <option value="Nigeria">Nigeria</option>
          <option value="South Africa">South Africa</option>
          <option value="Turkey">Turkey</option>
          <option value="Indonesia">Indonesia</option>
          <option value="Thailand">Thailand</option>
          <option value="Vietnam">Vietnam</option>
          <option value="Philippines">Philippines</option>
          <option value="Malaysia">Malaysia</option>
          <option value="Singapore">Singapore</option>
          <option value="Other">{t("labels.other")}</option>
        </select>
        {!data.location && (
          <p className="mt-1.5 text-xs text-rose-500">{t("location.selectCountry")}</p>
        )}
      </div>

      {/* City Input */}
      <div>
        <label className="block text-xs font-medium text-primary-muted uppercase tracking-wider mb-2">
          {t("city")} <span className="text-primary-muted font-normal">({t("optional")})</span>
        </label>
        <input
          type="text"
          value={data.city}
          onChange={(e) => updateData({ city: e.target.value })}
          placeholder={t("cityExample")}
          className="w-full px-4 py-3 bg-surface border border-primary/10 rounded-xl text-sm text-primary placeholder:text-primary-muted/50 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-all"
        />
      </div>

      {/* Navigation */}
      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={prevStep}
          className="px-5 py-3.5 text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 rounded-xl flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={18} />
          {t("back")}
        </button>
        <button
          type="button"
          onClick={nextStep}
          disabled={!canContinue}
          className="flex-1 py-3.5 text-sm font-medium text-white bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all"
        >
          {t("continue")}
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
}
