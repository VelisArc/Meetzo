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

// Nothing here is pre-chosen. Every value that used to be a default —
// "everyone", 18–50, omnivore, aries, prefer_not_to_say — made an unanswered
// question look like an answered one, so people tapped Continue and the app
// stored answers nobody had given. Empty means "not asked yet", and each step
// now requires a real pick before it moves on.
const defaultData: OnboardingData = {
  fullName: "",
  age: "",
  gender: "",
  lookingFor: "",
  ageMin: null,
  ageMax: null,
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
  smoking: "",
  drinking: "",
  exercise: "",
  diet: "",
  chronotype: "",
  kids: "",
  politics: "",
  religion: "",
  ethnicity: "",
  zodiac: "",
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
  // Location is only considered complete when the live GPS coordinates were
  // captured too — otherwise a restored step could bypass the mandatory
  // anti-fake GPS check entirely.
  const hasGps =
    typeof d.latitude === "number" && Number.isFinite(d.latitude) &&
    typeof d.longitude === "number" && Number.isFinite(d.longitude);
  let step = 0;
  if (name) step = 1;
  if (name && age) step = 2;
  if (name && age && location && hasGps) step = 3;
  if (name && age && location && hasGps && d.gender) step = 4;
  if (name && age && location && hasGps && d.gender && photos.length > 0) step = 8;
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

  // Open onboarding. The ONLY thing that may pre-fill the form is progress the
  // person saved themselves in this very form. Nothing is copied from the
  // account record: the sign-in provider's display name used to land in the
  // name field, and the profile's stored defaults (everyone / 18–50 / aries)
  // used to land in every dropdown, so the form looked answered before it was
  // touched. Those questions are asked here, once, with a real pick.
  const openOnboarding = useCallback(() => {
    const saved = loadProgress();
    const restored = saved?.data && typeof saved.data === "object" ? saved.data : {};
    const initialData: OnboardingData = {
      ...defaultData,
      ...restored,
      photos: Array.isArray(restored.photos) ? restored.photos.filter((p): p is string => typeof p === "string" && p.length > 0) : [],
      interests: Array.isArray(restored.interests) ? restored.interests : [],
      favorites: Array.isArray(restored.favorites) ? restored.favorites : [],
      languages: Array.isArray(restored.languages) ? restored.languages : [],
    };

    const restoredStep = Math.min(saved?.step || 0, maxRestorableStep(initialData));
    setCurrentStep(restoredStep);
    setData(initialData);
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
