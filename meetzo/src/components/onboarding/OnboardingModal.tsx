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

  // If user is not logged in or is on the auth page, NEVER render onboarding modal
  if (!isOpen || !user || pathname === "/auth") return null;

  const StepComponent = steps[currentStep];
  const progress = ((currentStep + 1) / steps.length) * 100;

  const handleSignOut = async () => {
    closeOnboarding();
    await signOut();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 select-none">
      <div className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col border border-primary/10 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="relative px-6 pt-6 pb-4 shrink-0">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary/10">
            <div className="h-full bg-primary transition-all duration-500 ease-out" style={{ width: `${progress}%` }} />
          </div>

          <button
            onClick={() => void handleSignOut()}
            title={ta("signOut")}
            className="absolute top-4 right-4 flex items-center gap-1.5 text-xs text-primary-muted hover:text-rose-600 px-2.5 py-1.5 rounded-xl hover:bg-rose-50 transition-all font-medium"
          >
            <LogOut size={13} />
            <span className="hidden sm:inline">{ta("signOut")}</span>
          </button>

          {/* Step Indicators */}
          <div className="flex items-center gap-1 mb-4">
            {steps.map((_, i) => (
              <div key={i} className={`h-1 rounded-full transition-all duration-300 ${
                i === currentStep ? "w-6 bg-primary" : i < currentStep ? "w-3 bg-primary/50" : "w-2.5 bg-primary/10"
              }`} />
            ))}
          </div>

          <h2 className="text-xl font-serif text-primary mb-1">{t(stepTitleKeys[currentStep])}</h2>
          <p className="text-xs text-primary-muted">{t(stepSubtitleKeys[currentStep])}</p>
        </div>

        {/* Step Content */}
        <div className="px-6 pb-6 overflow-y-auto flex-1">
          <StepComponent />
        </div>
      </div>
    </div>
  );
}
