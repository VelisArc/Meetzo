"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "./OnboardingContext";
import { LogOut, AlertTriangle, ArrowLeft } from "lucide-react";
import NameStep from "./NameStep";
import AgeStep from "./AgeStep";
import LocationStep from "./LocationStep";
import GenderStep from "./GenderStep";
import PhotoStep from "./PhotoStep";
import LifestyleStep from "./LifestyleStep";
import LanguagesFavoritesStep from "./LanguagesFavoritesStep";
import InterestsStep from "./InterestsStep";
import LookingForStep from "./LookingForStep";

const steps = [
  NameStep,
  AgeStep,
  LocationStep,
  GenderStep,
  PhotoStep,
  LifestyleStep,
  LanguagesFavoritesStep,
  InterestsStep,
  LookingForStep,
];

const stepTitleKeys = [
  "stepTitleName",
  "stepTitleAge",
  "stepTitleLocation",
  "stepTitleGender",
  "stepTitlePhoto",
  "stepTitleLifestyle",
  "stepTitleLanguages",
  "stepTitleInterests",
  "stepTitleLookingFor",
] as const;

const stepSubtitleKeys = [
  "stepSubName",
  "stepSubAge",
  "stepSubLocation",
  "stepSubGender",
  "stepSubPhoto",
  "stepSubLifestyle",
  "stepSubLanguages",
  "stepSubInterests",
  "stepSubLookingFor",
] as const;

export default function OnboardingModal() {
  const t = useTranslations("onboarding");
  const ta = useTranslations("auth");
  const tc = useTranslations("common");
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const { isOpen, currentStep, prevStep, closeOnboarding } = useOnboarding();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  if (!isOpen || !user || pathname === "/auth") return null;

  const StepComponent = steps[currentStep];
  const progress = ((currentStep + 1) / steps.length) * 100;

  const handleConfirmedSignOut = async () => {
    setLoggingOut(true);
    try {
      closeOnboarding();
      await signOut();
    } finally {
      setLoggingOut(false);
      setShowLogoutConfirm(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex flex-col justify-end lg:items-center lg:justify-center bg-black/80 backdrop-blur-sm select-none">
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 25, stiffness: 200 }}
          className="relative w-full lg:max-w-md h-full lg:h-auto lg:max-h-[90vh] bg-surface lg:rounded-[2rem] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="relative px-6 pt-10 pb-4 shrink-0 bg-surface">
            {/* Native Sheet Pull Tab (Mobile Only) */}
            <div className="absolute top-3 left-1/2 -translate-x-1/2 w-12 h-1.5 bg-black/10 rounded-full lg:hidden" />

            <div className="absolute top-0 left-0 right-0 h-1 bg-black/5">
              <div className="h-full bg-primary transition-all duration-500 ease-out rounded-r-full" style={{ width: `${progress}%` }} />
            </div>

            {/* Logout Button with 2-Step Confirmation */}
            <button
              type="button"
              onClick={() => setShowLogoutConfirm(true)}
              title={ta("signOut")}
              className="absolute top-8 right-6 flex items-center justify-center w-8 h-8 rounded-full bg-black/5 text-primary-muted hover:text-rose-600 hover:bg-rose-50 transition-all"
            >
              <LogOut size={14} />
            </button>

            {/* Back — the web flow has always had it; the app could only move
                forward, so a mistyped age or wrong photo meant restarting. */}
            {currentStep > 0 && (
              <button
                type="button"
                onClick={prevStep}
                aria-label={t("back")}
                className="mb-4 flex h-8 w-8 items-center justify-center rounded-full bg-black/5 text-primary-muted transition-all hover:bg-black/10 hover:text-primary"
              >
                <ArrowLeft size={14} />
              </button>
            )}

            {/* Step Indicators */}
            <div className="flex items-center gap-1.5 mb-6">
              {steps.map((_, i) => (
                <div key={i} className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === currentStep ? "w-8 bg-primary" : i < currentStep ? "w-3 bg-primary/40" : "w-3 bg-primary/10"
                }`} />
              ))}
            </div>

            <h2 className="text-2xl font-serif font-bold text-primary mb-1.5 tracking-tight">{t(stepTitleKeys[currentStep])}</h2>
            <p className="text-[13px] text-primary-muted">{t(stepSubtitleKeys[currentStep])}</p>
          </div>

          {/* Step Content */}
          <div className="px-6 pb-8 overflow-y-auto flex-1 no-scrollbar">
            <StepComponent />
          </div>

          {/* 2-Step Logout Confirmation Dialog */}
          <AnimatePresence>
            {showLogoutConfirm && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-50 flex items-center justify-center p-6 bg-black/60 backdrop-blur-xs"
              >
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="w-full max-w-sm rounded-2xl bg-surface border border-primary/10 p-5 shadow-2xl space-y-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0">
                      <AlertTriangle size={20} />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-primary">{ta("signOut")}?</h3>
                      <p className="text-xs text-primary-muted mt-0.5">
                        Are you sure you want to log out? Any details entered in setup will be discarded.
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowLogoutConfirm(false)}
                      disabled={loggingOut}
                      className="flex-1 py-2.5 px-4 text-xs font-semibold rounded-xl border border-primary/10 bg-primary/5 text-primary hover:bg-primary/10 transition-all"
                    >
                      {tc("cancel") || "Stay & Continue"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmedSignOut()}
                      disabled={loggingOut}
                      className="flex-1 py-2.5 px-4 text-xs font-semibold rounded-xl bg-rose-600 text-white hover:bg-rose-700 transition-all shadow-sm"
                    >
                      {loggingOut ? "Logging out..." : ta("signOut")}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
