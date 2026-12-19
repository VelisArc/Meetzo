"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { useAppStore } from "@/lib/store";
import { useFiltersStore } from "@/lib/filters";
import { getProfile, updateProfile, uploadPhoto } from "@/lib/database";
import { savePendingProfile, clearPendingProfile } from "@/lib/profileBackup";
import { createDefaultProfile, type UserProfile } from "@/types/profile";

function dataUrlToFile(dataUrl: string, filename = "photo.jpg"): File {
  const arr = dataUrl.split(",");
  const mime = arr[0].match(/:(.*?);/)?.[1] || "image/jpeg";
  const bstr = atob(arr[1] || "");
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], filename, { type: mime });
}

export default function OnboardingTrigger() {
  const pathname = usePathname();
  const { user, needsOnboarding, loading } = useAuth();
  const { isOpen, openOnboarding, closeOnboarding, data, setCompleteHandler } = useOnboarding();
  const { setProfile } = useAppStore();
  const { startSession } = useFiltersStore();
  const dataRef = useRef(data);
  const completingRef = useRef(false);
  const promptedProfileRef = useRef(false);

  // Keep data ref updated
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // If user signs out or navigates to /auth, close onboarding immediately
  useEffect(() => {
    if (!user || pathname === "/auth") {
      promptedProfileRef.current = false;
      if (isOpen) {
        closeOnboarding();
      }
    }
  }, [user, pathname, isOpen, closeOnboarding]);

  // Browse-first dashboard access: do NOT block Discover or other tabs immediately
  // after sign-in. Open onboarding when the user navigates to Profile setup
  // or triggers an interactive setup prompt (swipe/like/setup CTA).
  useEffect(() => {
    if (pathname !== "/profile") {
      promptedProfileRef.current = false;
      return;
    }
    if (loading || !user || completingRef.current) return;
    if (needsOnboarding && !isOpen && !promptedProfileRef.current) {
      promptedProfileRef.current = true;
      openOnboarding();
    }
  }, [loading, needsOnboarding, isOpen, user, pathname, openOnboarding]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleSetupRequired = () => {
      if (!user || completingRef.current) return;
      openOnboarding();
    };
    window.addEventListener("meetzo:profile-setup-required", handleSetupRequired);
    return () => window.removeEventListener("meetzo:profile-setup-required", handleSetupRequired);
  }, [user, openOnboarding]);

  // Register completion handler immediately and on every data/user change
  useEffect(() => {
    if (!user) return;

    const handleComplete = async () => {
      completingRef.current = true;
      try {
        const currentData = dataRef.current;
        const age = currentData.age ? parseInt(currentData.age, 10) : NaN;
        const fullName = (currentData.fullName || "").trim();
        const gender = currentData.gender;
        const location = (currentData.location || "").trim();
        const photos = currentData.photos || [];
        const languages = currentData.languages || [];

        // Specific, helpful validation so user knows exactly what to fix
        if (!fullName) {
          throw new Error("Please enter your name.");
        }
        if (!Number.isFinite(age) || age < 18 || age > 60) {
          throw new Error("Please enter a valid age between 18 and 60.");
        }
        if (!gender) {
          throw new Error("Please select your gender.");
        }
        if (!location) {
          throw new Error("Please select your location / country.");
        }
        // Live GPS is a product requirement (anti-fake verification). The
        // country dropdown alone must never be enough to finish onboarding.
        if (
          typeof currentData.latitude !== "number" ||
          !Number.isFinite(currentData.latitude) ||
          typeof currentData.longitude !== "number" ||
          !Number.isFinite(currentData.longitude)
        ) {
          throw new Error("Please verify your live GPS location before continuing.");
        }
        if (photos.length === 0) {
          throw new Error("Please add at least one photo.");
        }
        if (languages.length === 0) {
          throw new Error("Please select at least one language you speak.");
        }
        // "Looking for" is a preference, not a default. It used to fall back to
        // everyone/18–50 here, so an account that never answered was matched as
        // if it had.
        if (!currentData.lookingFor) {
          throw new Error("Please choose who you are looking for.");
        }
        if (currentData.ageMin == null || currentData.ageMax == null) {
          throw new Error("Please set both the minimum and maximum age you are open to.");
        }
        if (currentData.ageMin > currentData.ageMax) {
          throw new Error("Your age range is reversed — set a minimum below the maximum.");
        }

        // Upload photos to R2 storage — NO data:URL fallback to keep payload small
        const photoUrls: string[] = [];
        for (let i = 0; i < photos.length; i++) {
          const photo = photos[i];
          if (photo.startsWith("http")) {
            photoUrls.push(photo);
          } else if (photo.startsWith("data:")) {
            try {
              const file = dataUrlToFile(photo, `photo-${Date.now()}-${i}.jpg`);
              const url = await uploadPhoto(user.uid, file);
              if (url && url.startsWith("http")) {
                photoUrls.push(url);
              }
            } catch (photoErr) {
              console.warn("Photo upload failed, skipping:", photoErr);
            }
          } else if (photo.startsWith("blob:")) {
            try {
              const blobRes = await fetch(photo);
              const blob = await blobRes.blob();
              const file = new File([blob], `photo-${Date.now()}-${i}.jpg`, { type: blob.type || "image/jpeg" });
              const url = await uploadPhoto(user.uid, file);
              if (url && url.startsWith("http")) {
                photoUrls.push(url);
              }
            } catch (blobErr) {
              console.warn("Blob photo upload failed, skipping:", blobErr);
            }
          }
        }

        const validPhotos = photoUrls.filter((p) => Boolean(p && typeof p === "string" && p.startsWith("http")));
        if (validPhotos.length === 0) {
          throw new Error("Photo upload failed. Please check your internet and try again.");
        }

        const finalPhotos = validPhotos;
        const finalLanguages = languages;
        const finalLookingFor = currentData.lookingFor as UserProfile["lookingFor"];
        const finalAgeMin = currentData.ageMin as number;
        const finalAgeMax = currentData.ageMax as number;

        // Everything written here was picked in this form. The lifestyle
        // questions the person left alone are not sent at all, so the row
        // keeps NULL and the profile keeps showing them as still open —
        // instead of storing "prefer_not_to_say"/"omnivore"/"aries" as if the
        // member had chosen them.
        const updates: Partial<UserProfile> = {
          email: user.email || undefined,
          fullName,
          age,
          gender: gender as UserProfile["gender"],
          lookingFor: finalLookingFor,
          ageMin: finalAgeMin,
          ageMax: finalAgeMax,
          location,
          city: currentData.city || "",
          latitude: currentData.latitude ?? null,
          longitude: currentData.longitude ?? null,
          photos: finalPhotos,
          bio: currentData.bio || "",
          height: currentData.height,
          occupation: currentData.occupation || "",
          education: currentData.education || "",
          interests: currentData.interests || [],
          favorites: currentData.favorites || [],
          languages: finalLanguages as UserProfile["languages"],
        };

        const choiceFields: Record<string, string> = {
          smoking: currentData.smoking,
          drinking: currentData.drinking,
          exercise: currentData.exercise,
          diet: currentData.diet,
          chronotype: currentData.chronotype,
          kids: currentData.kids,
          politics: currentData.politics,
          religion: currentData.religion,
          ethnicity: currentData.ethnicity,
          zodiac: currentData.zodiac,
        };
        for (const [field, value] of Object.entries(choiceFields)) {
          if (value) (updates as Record<string, unknown>)[field] = value;
        }

        // Construct full profile object and set it directly in Zustand store so
        // needsOnboarding becomes false SYNCHRONOUSLY before modal closes!
        const existing = useAppStore.getState().profile || createDefaultProfile(user.uid, user.email);
        const mergedProfile: UserProfile = {
          ...existing,
          ...updates,
          uid: user.uid,
          updatedAt: new Date().toISOString(),
        };

        setProfile(mergedProfile);

        // Keep local backup so popup never returns on refresh
        savePendingProfile(user.uid, updates);

        // A brand-new account starts with no session narrowing. Its "Looking
        // for" and age range live on the profile written just above, which is
        // what /api/discover reads — nothing to copy into the filter store.
        startSession(user.uid);

        // Save to Database. If DB save fails, the user can still proceed —
        // the pending profile backup will be retried on next app open.
        try {
          await updateProfile(user.uid, updates);
          const updatedProfile = await getProfile(user.uid, true);
          const serverComplete = Boolean(
            updatedProfile &&
            updatedProfile.fullName &&
            updatedProfile.age &&
            updatedProfile.gender &&
            updatedProfile.location &&
            updatedProfile.photos.length > 0 &&
            updatedProfile.languages &&
            updatedProfile.languages.length > 0
          );
          if (serverComplete) {
            setProfile(updatedProfile);
            clearPendingProfile(user.uid);
          } else {
            savePendingProfile(user.uid, updates);
          }
        } catch (dbErr) {
          console.error("DB save failed, will retry on next app open:", dbErr);
          savePendingProfile(user.uid, updates);
          // DO NOT re-throw — let the user proceed past onboarding.
        }
      } catch (err) {
        console.error("Failed to save onboarding data:", err);
        // Rethrow so completeOnboarding keeps the modal open (and the
        // filled data intact) instead of closing and re-opening.
        throw err;
      } finally {
        setTimeout(() => {
          completingRef.current = false;
        }, 1000);
      }
    };

    // Safe to pass the handler directly: the context stores it in a ref, not
    // useState, so it is never invoked as an updater.
    setCompleteHandler(handleComplete);
  }, [user, data, setCompleteHandler, setProfile, startSession]);

  return null;
}
