"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft, MapPin, Loader2 } from "lucide-react";

const MAX_ACCURACY = 1000;

export default function LocationStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep, prevStep } = useOnboarding();
  const [detecting, setDetecting] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);

  const handleDetectLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError(t("location.notSupported"));
      return;
    }
    setDetecting(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const acc = position.coords.accuracy;
        setAccuracy(acc);
        updateData({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        if (acc <= MAX_ACCURACY) {
          setGpsError(null);
        } else {
          setGpsError(t("locationLowAccuracy", { value: Math.round(acc) }));
        }
        setDetecting(false);
      },
      (err) => {
        setDetecting(false);
        switch (err.code) {
          case err.PERMISSION_DENIED:
            setGpsError(t("locationPermission"));
            break;
          case err.POSITION_UNAVAILABLE:
            setGpsError(t("locationUnavailable"));
            break;
          case err.TIMEOUT:
            setGpsError(t("locationTimeout"));
            break;
          default:
            setGpsError(t("locationError"));
        }
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }, [t, updateData]);

  const hasValidLocation = data.latitude !== null && data.longitude !== null;
  const canContinue = hasValidLocation && data.location;

  return (
    <div className="space-y-5">
      {/* GPS Section */}
      <div className="rounded-xl border border-primary/10 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MapPin size={18} className="text-primary" />
          <h3 className="text-sm font-semibold text-primary">{t("location.liveGps")}</h3>
          <span className="text-xs text-rose-500 font-medium">{t("location.mandatory")}</span>
        </div>

        <p className="text-xs text-primary-muted">{t("location.mandatoryHint")}</p>

        {!hasValidLocation && !detecting && (
          <button
            onClick={handleDetectLocation}
            className="w-full py-3 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-xl flex items-center justify-center gap-2 transition-all"
          >
            <MapPin size={16} />
            {t("location.share")}
          </button>
        )}

        {detecting && (
          <div className="flex items-center justify-center gap-2 py-3">
            <Loader2 size={16} className="animate-spin text-primary" />
            <span className="text-sm text-primary">{t("location.detecting")}</span>
          </div>
        )}

        {hasValidLocation && !detecting && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <span>{t("location.verified")}</span>
            </div>
            {accuracy && (
              <p className="text-xs text-primary-muted">
                {t("location.highAccuracy", { value: Math.round(accuracy) })}
              </p>
            )}
            <p className="text-xs text-emerald-600 font-medium">{t("location.confirmed")}</p>
          </div>
        )}

        {gpsError && (
          <div className="space-y-2">
            <p className="text-xs text-rose-500">{gpsError}</p>
            <button
              onClick={handleDetectLocation}
              className="text-xs text-primary underline font-medium"
            >
              {t("location.retry")}
            </button>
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
          <p className="mt-1 text-xs text-rose-500">{t("location.selectCountry")}</p>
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
      <div className="flex gap-3">
        <button
          onClick={prevStep}
          className="px-5 py-3.5 text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 rounded-xl flex items-center gap-2 transition-all"
        >
          <ArrowLeft size={18} />
          {t("back")}
        </button>
        <button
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
