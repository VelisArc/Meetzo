"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useOnboarding } from "./OnboardingContext";
import { ArrowRight, ArrowLeft, MapPin, Search, Navigation, CheckCircle, AlertCircle, Loader2 } from "lucide-react";
import { countries } from "@/lib/countries";
import { getAccuratePosition, gpsSupported, GpsError, formatAccuracy, reverseGeocode } from "@/lib/geo";

export default function LocationStep() {
  const t = useTranslations("onboarding");
  const { data, updateData, nextStep, prevStep } = useOnboarding();
  const [country, setCountry] = useState(data.location?.split(", ").pop() || "");
  const [city, setCity] = useState(data.location?.split(", ").slice(0, -1).join(", ") || "");
  const [search, setSearch] = useState("");
  const [showCountries, setShowCountries] = useState(true);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [locateHint, setLocateHint] = useState<string | null>(null);
  const [located, setLocated] = useState(Boolean(data.latitude && data.longitude));
  const [accuracy, setAccuracy] = useState<number | null>(null);

  const filtered = countries.filter((c) => c.toLowerCase().includes(search.toLowerCase()));

  const handleSelect = (c: string) => {
    setCountry(c);
    setShowCountries(false);
    setSearch("");
    updateData({
      location: city ? `${city}, ${c}` : c,
      city: city,
    });
  };

  const handleCityChange = (val: string) => {
    setCity(val);
    updateData({ location: country ? `${val}, ${country}` : val, city: val });
  };

  const handleLocate = async () => {
    setLocateError(null);
    setLocateHint(null);
    if (!gpsSupported()) {
      setLocateError("Geolocation is not supported on this device/browser.");
      return;
    }
    setLocating(true);
    setLocateHint("Locking onto accurate GPS position (max 1km accuracy)...");
    try {
      const fix = await getAccuratePosition(25000);
      setAccuracy(fix.accuracy);
      setLocated(true);
      setLocateError(null);

      // Auto-resolve exact City and Country using reverse geocoding for maximum accuracy
      const geo = await reverseGeocode(fix.latitude, fix.longitude).catch(() => null);
      if (geo) {
        const detectedCity = geo.city || city;
        const detectedCountry = geo.country || country;
        if (detectedCity) setCity(detectedCity);
        if (detectedCountry) setCountry(detectedCountry);
        if (detectedCountry) setShowCountries(false);
        updateData({
          latitude: fix.latitude,
          longitude: fix.longitude,
          city: detectedCity,
          location: detectedCity && detectedCountry ? `${detectedCity}, ${detectedCountry}` : detectedCountry || detectedCity || data.location,
        });
      } else {
        updateData({ latitude: fix.latitude, longitude: fix.longitude });
      }
    } catch (err) {
      setLocated(false);
      setAccuracy(null);
      updateData({ latitude: null, longitude: null });
      if (err instanceof GpsError && err.code === "permission") {
        setLocateError("Location permission denied. Accurate GPS location is mandatory to use Meetzo. Please allow location permission in your device/browser settings.");
      } else if (err instanceof GpsError && err.code === "low_accuracy") {
        setLocateError(`GPS is unable to fetch your accurate location (${formatAccuracy(err.accuracy ?? 0)}). Max 1km accuracy is mandatory. Please turn on device GPS/High Accuracy Location and try again.`);
      } else if (err instanceof GpsError && err.code === "timeout") {
        setLocateError("GPS location timed out. Accurate live GPS location is mandatory. Please ensure GPS is enabled and tap retry.");
      } else if (err instanceof GpsError && err.code === "unavailable") {
        setLocateError("GPS location is unavailable on this device. Live location is mandatory.");
      } else {
        setLocateError("GPS is unable to fetch your correct location. Live accurate location is mandatory to continue.");
      }
    } finally {
      setLocating(false);
      setLocateHint(null);
    }
  };

  // User CANNOT continue unless accurate GPS coordinates AND country are present
  const canContinue = Boolean(located && data.latitude != null && data.longitude != null && country);

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="w-20 h-20 rounded-full bg-primary/5 flex items-center justify-center">
          <MapPin size={28} className="text-primary/40" />
        </div>
      </div>

      {/* GPS detect — mandatory */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 uppercase tracking-wider">
            <span>Live GPS Location</span>
            <span className="text-rose-500 font-bold">* (Mandatory)</span>
          </label>
          {accuracy != null && located && (
            <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
              ±{formatAccuracy(accuracy)}
            </span>
          )}
        </div>

        <button
          onClick={handleLocate}
          disabled={locating}
          className="w-full flex items-center justify-center gap-2 px-4 py-3.5 border text-sm font-semibold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
          style={located ? { borderColor: "#10b981", background: "#ecfdf5", color: "#065f46" } : { borderColor: "#1a1a1a", background: "#1a1a1a", color: "white" }}
        >
          {locating ? <Loader2 size={16} className="animate-spin" /> : located ? <CheckCircle size={16} /> : <Navigation size={16} />}
          {locating ? (locateHint ?? "Detecting GPS Location...") : located ? "Location Verified (Accurate)" : "Share Current Location (Mandatory)"}
        </button>

        {located && !locating && !locateError && accuracy != null && (
          <p className="text-xs text-emerald-600 mt-2 flex items-center gap-1.5 font-medium">
            <CheckCircle size={13} className="shrink-0" />
            <span>High-accuracy location locked ({formatAccuracy(accuracy)} precision).</span>
          </p>
        )}

        {locateError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl mt-2.5 space-y-1">
            <p className="text-xs text-rose-600 flex items-start gap-1.5 font-semibold leading-relaxed">
              <AlertCircle size={14} className="mt-0.5 shrink-0 text-rose-500" />
              <span>{locateError}</span>
            </p>
            <p className="text-[11px] text-rose-500 pl-5">
              Live accurate location (within 1km) is mandatory to find nearby matches.
            </p>
          </div>
        )}

        {locating && locateHint && (
          <p className="text-xs text-amber-600 mt-2 flex items-center gap-1.5">
            <Loader2 size={13} className="animate-spin shrink-0" />
            <span>{locateHint}</span>
          </p>
        )}

        {locateError && !locating && (
          <button onClick={handleLocate} className="text-xs text-primary font-semibold underline mt-2 block cursor-pointer">
            Tap here to retry GPS detection
          </button>
        )}
      </div>

      {/* Country Selector */}
      <div>
        <label className="block text-[11px] font-semibold text-gray-700 uppercase tracking-wider mb-2">
          {t("country")} <span className="text-rose-500 font-bold">*</span>
        </label>
        <button
          onClick={() => setShowCountries(!showCountries)}
          className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm text-left transition-all hover:border-gray-300 cursor-pointer"
        >
          <span className={country ? "text-gray-900 font-medium" : "text-gray-400"}>{country || t("selectCountry")}</span>
          <span className="text-gray-400 text-xs">{showCountries ? "▲" : "▼"}</span>
        </button>
        {showCountries && (
          <div className="mt-2 bg-white border border-gray-200 rounded-xl overflow-hidden shadow-lg max-h-60">
            <div className="sticky top-0 bg-white p-2 border-b border-gray-100">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("searchCountries")}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:border-gray-400"
                  autoFocus
                />
              </div>
            </div>
            <div className="overflow-y-auto max-h-48">
              {filtered.map((c) => (
                <button
                  key={c}
                  onClick={() => handleSelect(c)}
                  className={`w-full text-left px-4 py-2.5 text-sm transition-colors cursor-pointer border-b border-gray-50 ${country === c ? "bg-gray-900 text-white font-semibold" : "text-gray-700 hover:bg-gray-50"}`}
                >
                  {c}
                </button>
              ))}
              {filtered.length === 0 && <p className="px-4 py-3 text-sm text-gray-400">{t("noCountries")}</p>}
            </div>
          </div>
        )}
      </div>

      {/* City Input */}
      {country && (
        <div>
          <label className="block text-[11px] font-semibold text-gray-700 uppercase tracking-wider mb-2">
            {t("city")} <span className="text-gray-400 normal-case">({t("optional")})</span>
          </label>
          <input
            type="text"
            value={city}
            onChange={(e) => handleCityChange(e.target.value)}
            placeholder={t("cityExample")}
            className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-400 transition-all"
          />
        </div>
      )}

      {/* Status / Mandatory Alert Message */}
      {!located || !data.latitude || !data.longitude ? (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2">
          <AlertCircle size={14} className="mt-0.5 shrink-0 text-amber-600" />
          <p className="text-xs text-amber-800 leading-snug">
            <strong>GPS Location is mandatory:</strong> You cannot continue until your current location is accurately verified (max 1km accuracy).
          </p>
        </div>
      ) : !country ? (
        <p className="text-xs text-rose-500 font-medium">Please select your country to continue.</p>
      ) : (
        <p className="text-xs text-emerald-600 font-medium flex items-center gap-1.5">
          <CheckCircle size={13} className="shrink-0" />
          <span>Location confirmed with accurate GPS. Ready to continue!</span>
        </p>
      )}

      <div className="flex gap-3 pt-2">
        <button onClick={prevStep} className="px-5 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl flex items-center gap-2 transition-all cursor-pointer">
          <ArrowLeft size={16} /> {t("back")}
        </button>
        <button
          onClick={nextStep}
          disabled={!canContinue}
          className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer"
        >
          {t("continue")} <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
