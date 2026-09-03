"use client";

import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from "react";

interface OnboardingData {
  fullName: string;
  age: string;
  gender: string;
  lookingFor: "woman" | "man" | "everyone" | "";
  ageMin: number | null;
  ageMax: number | null;
  location: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  photos: string[];
  bio: string;
  height: number | null;
  occupation: string;
  education: string;
  interests: string[];
  favorites: string[];
  languages: string[];
  smoking: string;
  drinking: string;
  exercise: string;
  diet: string;
  chronotype: string;
  kids: string;
  politics: string;
  religion: string;
  ethnicity: string;
  zodiac: string;
}

interface OnboardingContextType {
  isOpen: boolean;
  submitting: boolean;
  currentStep: number;
  totalSteps: number;
  data: OnboardingData;
  nextStep: () => void;
  prevStep: () => void;
  updateData: (updates: Partial<OnboardingData>) => void;
  closeOnboarding: () => void;
  openOnboarding: () => void;
  goToStep: (step: number) => void;
  resetOnboarding: () => void;
  completeOnboarding: () => Promise<void>;
  setCompleteHandler: (handler: () => Promise<void>) => void;
  canGoBack: boolean;
  canGoNext: boolean;
  isLastStep: boolean;
}

// Versioned so stale progress saved by older app builds (which used a
// different shape or let users finish with empty data) is never restored.
const STORAGE_KEY = "meetzo_onboarding_progress_v2";

const defaultData: OnboardingData = {
  fullName: "",
  age: "",
  gender: "",
  lookingFor: "everyone",
  ageMin: 18,
  ageMax: 50,
  location: "",
  city: "",
  latitude: null,
  longitude: null,
  photos: [],
  bio: "",
  height: null,
  occupation: "",
  education: "",
  interests: [],
  favorites: [],
  languages: [],
  smoking: "prefer_not_to_say",
  drinking: "prefer_not_to_say",
  exercise: "sometimes",
  diet: "omnivore",
  chronotype: "unsure",
  kids: "not_sure",
  politics: "not_political",
  religion: "prefer_not_to_say",
  ethnicity: "prefer_not_to_say",
  zodiac: "aries",
};

function loadProgress(): { step: number; data: Partial<OnboardingData> } | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch {
    // ignore
  }
  return null;
}

function saveProgress(step: number, data: OnboardingData) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ step, data }));
  } catch {
    try {
      const safeData = {
        ...data,
        photos: (data.photos || []).filter((p) => typeof p === "string" && p.startsWith("http")),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ step, data: safeData }));
    } catch {
      // ignore
    }
  }
}

function clearProgress() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    // Also drop the pre-v2 key so corrupt/empty progress from old builds can
    // never resurrect the "finish onboarding with blank data" loop.
    localStorage.removeItem("meetzo_onboarding_progress");
  } catch {
    // ignore
  }
}

// A saved step is only valid if every earlier mandatory step was actually
// completed. This prevents restoring straight to the last step with an empty
// form (which previously saved default junk like "User"/18/man/India).
function maxRestorableStep(d: Partial<OnboardingData> | null | undefined): number {
  if (!d) return 0;
  const name = (d.fullName || "").trim();
  const age = (d.age || "").trim();
  const location = (d.location || "").trim();
  const photos = Array.isArray(d.photos) ? d.photos.filter(Boolean) : [];
  let step = 0;
  if (name) step = 1;
  if (name && age) step = 2;
  if (name && age && location) step = 3;
  if (name && age && location && d.gender) step = 4;
  if (name && age && location && d.gender && photos.length > 0) step = 8;
  return step;
}

const OnboardingContext = createContext<OnboardingContextType | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [data, setData] = useState<OnboardingData>(defaultData);
  const completeHandlerRef = useRef<(() => Promise<void>) | null>(null);

  const totalSteps = 9;

  // Save progress only while the modal is open.
  useEffect(() => {
    if (!isOpen) return;
    saveProgress(currentStep, data);
  }, [isOpen, currentStep, data]);

  const nextStep = useCallback(() => {
    setCurrentStep((prev) => Math.min(prev + 1, totalSteps - 1));
  }, []);

  const prevStep = useCallback(() => {
    setCurrentStep((prev) => Math.max(prev - 1, 0));
  }, []);

  const updateData = useCallback((updates: Partial<OnboardingData>) => {
    setData((prev) => ({ ...prev, ...updates }));
  }, []);

  const closeOnboarding = useCallback(() => {
    setIsOpen(false);
  }, []);

  // Open a fresh, blank onboarding form. Only the user's own in-progress
  // input (saved while the modal was open) is restored — never the database
  // profile, so no stale/default name, gender or location is pre-selected.
  const openOnboarding = useCallback(() => {
    const saved = loadProgress();
    if (saved && saved.data) {
      // Never jump ahead of the steps whose data is actually present.
      const restoredStep = Math.min(saved.step || 0, maxRestorableStep(saved.data));
      setCurrentStep(restoredStep);
      setData(() => ({
        ...defaultData,
        ...saved.data,
        photos: (saved.data.photos && saved.data.photos.length > 0) ? saved.data.photos : [],
      }));
    } else {
      setCurrentStep(0);
      setData(defaultData);
    }
    setIsOpen(true);
  }, []);

  const goToStep = useCallback((step: number) => {
    setCurrentStep(Math.max(0, Math.min(step, totalSteps - 1)));
  }, []);

  // Wipe any saved progress and go back to a clean first step. Used when the
  // completion handler detects the form is missing mandatory fields, so the
  // user is never allowed to save default/empty data.
  const resetOnboarding = useCallback(() => {
    clearProgress();
    setCurrentStep(0);
    setData(defaultData);
  }, []);

  // Stores the completion handler in a ref — NOT in useState. A function
  // value passed to a useState setter would be treated as an updater and
  // invoked immediately on every re-render, running the handler with partial
  // data and storing a Promise in state. A ref avoids that entirely.
  const setCompleteHandler = useCallback((handler: (() => Promise<void>) | null) => {
    completeHandlerRef.current = handler;
  }, []);

  const completeOnboarding = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const handler = completeHandlerRef.current;
      if (handler && typeof handler === "function") {
        await handler();
      }
      // Only reached when the handler succeeded — close, wipe progress and
      // reset the form. On error the catch keeps the modal open with all the
      // user's filled data intact.
      clearProgress();
      setIsOpen(false);
      setCurrentStep(0);
      setData(defaultData);
    } catch (err) {
      console.error("completeOnboarding handler error:", err);
      throw err;
    } finally {
      setSubmitting(false);
    }
  }, [submitting]);

  const canGoBack = currentStep > 0;
  const canGoNext = currentStep < totalSteps - 1;
  const isLastStep = currentStep === totalSteps - 1;

  return (
    <OnboardingContext.Provider
      value={{
        isOpen,
        submitting,
        currentStep,
        totalSteps,
        data,
        nextStep,
        prevStep,
        updateData,
        closeOnboarding,
        openOnboarding,
        goToStep,
        resetOnboarding,
        completeOnboarding,
        setCompleteHandler,
        canGoBack,
        canGoNext,
        isLastStep,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const context = useContext(OnboardingContext);
  if (!context) throw new Error("useOnboarding must be used within OnboardingProvider");
  return context;
}
