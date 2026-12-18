"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "./OnboardingContext";
import { LogOut, AlertTriangle, ArrowLeft, X } from "lucide-react";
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
  const stepNumber = String(currentStep + 1).padStart(2, "0");
  const totalNumber = String(steps.length).padStart(2, "0");
  const canGoBack = currentStep > 0;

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
      <div className="fixed inset-0 z-[100] flex flex-col justify-end lg:items-center lg:justify-center bg-black/60 select-none">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
          role="dialog"
          aria-modal="true"
          aria-label={t(stepTitleKeys[currentStep])}
          className="relative w-full lg:max-w-[480px] h-full lg:h-auto lg:max-h-[90vh] bg-surface border border-primary/10 flex flex-col overflow-hidden"
        >
          {/* Top bar: back · step counter · sign out */}
          <div className="grid grid-cols-3 items-center px-6 pt-5 pb-4 shrink-0">
            <div>
              {canGoBack ? (
                <button
                  type="button"
                  onClick={prevStep}
                  aria-label={t("back")}
                  className="flex h-9 w-9 items-center justify-center border border-primary/10 text-primary-muted hover:text-primary hover:border-primary/30 transition-colors"
                >
                  <ArrowLeft size={16} />
                </button>
              ) : (
                <span className="block h-9 w-9" aria-hidden />
              )}
            </div>

            <p className="text-center text-[11px] font-medium tracking-[0.18em] text-primary-muted">
              {stepNumber} <span className="text-primary/25">/</span> {totalNumber}
            </p>

            <div className="flex justify-end items-center gap-1.5">
              <button
                type="button"
                onClick={closeOnboarding}
                title={tc("close")}
                aria-label={tc("close")}
                className="flex h-9 w-9 items-center justify-center border border-primary/10 text-primary-muted hover:text-primary hover:border-primary/30 transition-colors"
              >
                <X size={15} />
              </button>
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(true)}
                title={ta("signOut")}
                aria-label={ta("signOut")}
                className="flex h-9 w-9 items-center justify-center border border-primary/10 text-primary-muted hover:text-rose-600 hover:border-rose-200 transition-colors"
              >
                <LogOut size={14} />
              </button>
            </div>
          </div>

          {/* Hairline progress */}
          <div className="px-6 shrink-0">
            <div className="h-[2px] w-full bg-primary/8">
              <div
                className="h-full bg-primary transition-[width] duration-500 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Step heading */}
          <div className="px-7 pt-7 pb-5 shrink-0">
            <h2 className="font-serif text-[27px] leading-[1.15] text-primary">
              {t(stepTitleKeys[currentStep])}
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-primary-muted">
              {t(stepSubtitleKeys[currentStep])}
            </p>
          </div>

          {/* Step content */}
          <div className="px-7 pb-9 overflow-y-auto flex-1 no-scrollbar">
            <StepComponent />
          </div>

          {/* Logout confirmation */}
          <AnimatePresence>
            {showLogoutConfirm && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-50 flex items-center justify-center p-6 bg-black/50"
              >
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="w-full max-w-sm bg-surface border border-primary/10 p-6 shadow-xl space-y-5"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-rose-200 text-rose-600">
                      <AlertTriangle size={18} />
                    </div>
                    <div>
                      <h3 className="font-serif text-lg text-primary">{ta("signOut")}?</h3>
                      <p className="mt-1 text-[12px] leading-relaxed text-primary-muted">
                        Any progress in this setup will be discarded on this device.
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowLogoutConfirm(false)}
                      disabled={loggingOut}
                      className="flex-1 border border-primary/15 py-3 text-xs font-medium text-primary hover:bg-surface-muted transition-colors disabled:opacity-50"
                    >
                      {tc("cancel") || "Stay & Continue"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmedSignOut()}
                      disabled={loggingOut}
                      className="flex-1 bg-rose-600 py-3 text-xs font-medium text-white hover:bg-rose-700 transition-colors disabled:opacity-50"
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
