"use client";

import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { useAppStore } from "@/lib/store";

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

  // Open onboarding form with saved progress and pre-fill from user profile
  const openOnboarding = useCallback(() => {
    const saved = loadProgress();
    const storeProfile = useAppStore.getState().profile;

    const initialData: OnboardingData = {
      ...defaultData,
      fullName: saved?.data?.fullName || (storeProfile?.fullName && storeProfile.fullName !== "New User" ? storeProfile.fullName : "") || "",
      age: saved?.data?.age || (storeProfile?.age ? String(storeProfile.age) : "") || "",
      gender: (saved?.data?.gender || storeProfile?.gender || "") as OnboardingData["gender"],
      lookingFor: (saved?.data?.lookingFor || storeProfile?.lookingFor || "everyone") as OnboardingData["lookingFor"],
      ageMin: saved?.data?.ageMin ?? storeProfile?.ageMin ?? 18,
      ageMax: saved?.data?.ageMax ?? storeProfile?.ageMax ?? 50,
      location: saved?.data?.location || storeProfile?.location || "",
      city: saved?.data?.city || storeProfile?.city || "",
      latitude: saved?.data?.latitude ?? storeProfile?.latitude ?? null,
      longitude: saved?.data?.longitude ?? storeProfile?.longitude ?? null,
      photos: (saved?.data?.photos && saved.data.photos.length > 0) ? saved.data.photos : (storeProfile?.photos && storeProfile.photos.length > 0 ? storeProfile.photos : []),
      bio: saved?.data?.bio || storeProfile?.bio || "",
      height: saved?.data?.height ?? storeProfile?.height ?? null,
      occupation: saved?.data?.occupation || storeProfile?.occupation || "",
      education: saved?.data?.education || storeProfile?.education || "",
      interests: saved?.data?.interests || storeProfile?.interests || [],
      favorites: saved?.data?.favorites || storeProfile?.favorites || [],
      languages: saved?.data?.languages || storeProfile?.languages || [],
      smoking: (saved?.data?.smoking || storeProfile?.smoking || "prefer_not_to_say") as OnboardingData["smoking"],
      drinking: (saved?.data?.drinking || storeProfile?.drinking || "prefer_not_to_say") as OnboardingData["drinking"],
      exercise: (saved?.data?.exercise || storeProfile?.exercise || "sometimes") as OnboardingData["exercise"],
      diet: (saved?.data?.diet || storeProfile?.diet || "omnivore") as OnboardingData["diet"],
      chronotype: (saved?.data?.chronotype || storeProfile?.chronotype || "unsure") as OnboardingData["chronotype"],
      kids: (saved?.data?.kids || storeProfile?.kids || "not_sure") as OnboardingData["kids"],
      politics: (saved?.data?.politics || storeProfile?.politics || "not_political") as OnboardingData["politics"],
      religion: (saved?.data?.religion || storeProfile?.religion || "prefer_not_to_say") as OnboardingData["religion"],
      ethnicity: (saved?.data?.ethnicity || storeProfile?.ethnicity || "prefer_not_to_say") as OnboardingData["ethnicity"],
      zodiac: (saved?.data?.zodiac || storeProfile?.zodiac || "aries") as OnboardingData["zodiac"],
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
