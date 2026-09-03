"use client";

import { useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { useOnboarding } from "./OnboardingContext";
import { useAuth } from "@/components/AuthProvider";
import NameStep from "./NameStep";
import AgeStep from "./AgeStep";
import LocationStep from "./LocationStep";
import GenderStep from "./GenderStep";
import PhotoStep from "./PhotoStep";
import LifestyleStep from "./LifestyleStep";
import LanguagesFavoritesStep from "./LanguagesFavoritesStep";
import InterestsStep from "./InterestsStep";
import LookingForStep from "./LookingForStep";
import { LogOut } from "lucide-react";

import { motion, AnimatePresence } from "framer-motion";

const steps = [
  NameStep, AgeStep, LocationStep, GenderStep, PhotoStep,
  LifestyleStep, LanguagesFavoritesStep, InterestsStep, LookingForStep,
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
];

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
];

export default function OnboardingModal() {
  const t = useTranslations("onboarding");
  const ta = useTranslations("auth");
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const { isOpen, currentStep, closeOnboarding } = useOnboarding();

  if (!isOpen || !user || pathname === "/auth") return null;

  const StepComponent = steps[currentStep];
  const progress = ((currentStep + 1) / steps.length) * 100;

  const handleSignOut = async () => {
    closeOnboarding();
    await signOut();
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

            <button
              onClick={() => void handleSignOut()}
              title={ta("signOut")}
              className="absolute top-8 right-6 flex items-center justify-center w-8 h-8 rounded-full bg-black/5 text-primary-muted hover:text-rose-600 hover:bg-rose-50 transition-all"
            >
              <LogOut size={14} />
            </button>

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
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
