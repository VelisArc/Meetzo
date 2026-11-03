"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "@/i18n/navigation";
import { useLocale } from "next-intl";
import { auth, isFirebaseConfigured, signInWithEmailAndPassword, createUserWithEmailAndPassword, firebaseSignOut, signInWithPopup, googleProvider, updateProfile, sendEmailVerification, sendPasswordResetEmail, fetchSignInMethodsForEmail, signInWithCredential, linkWithCredential, EmailAuthProvider, reauthenticateWithCredential, updatePassword, GoogleAuthProvider, type User, type AuthCredential } from "@/lib/firebase";
import { useAppStore } from "@/lib/store";
import { createDefaultProfile, type UserProfile } from "@/types/profile";

import { getProfile, createProfile, getMatches, subscribeToMatches, updateProfile as updateProfileDb, subscribeToProfile, migrateBase64Photos, ensureE2EEKeys, decryptMessageContent } from "@/lib/database";
import { loadPendingProfile, clearPendingProfile } from "@/lib/profileBackup";
import { registerForPushNotifications, resetPushRegistration } from "@/lib/push";
import { configureNativeIap, resetNativeIapUser } from "@/lib/iap";
import { connectSocket, disconnectSocket, getChatSocket, suspendSocket, resumeSocket } from "@/lib/socket";
import { playSound } from "@/lib/sound";
import { formatMessagePreview } from "@/lib/messagePreview";
import { getApiUrl } from "@/lib/api";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";

interface InAppNotification {
  matchId: string;
  senderName: string;
  preview: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  needsOnboarding: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  reloadUser: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  getSignInMethods: (email: string) => Promise<string[]>;
  linkGoogleWithPassword: (email: string, password: string, googleCredential: AuthCredential) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const locale = useLocale();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [inAppToast, setInAppToast] = useState<InAppNotification | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const matchesPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const senderNamesRef = useRef(new Map<string, string>());
  const { profile: storeProfile, setProfile, setAuthenticated, setMatches, setIdToken, reset } = useAppStore();
  const pendingSignUpName = useRef<string | null>(null);

  // Update needsOnboarding when profile changes (e.g. after onboarding completes)
  useEffect(() => {
    if (storeProfile) {
      const hasCore = Boolean(
        storeProfile.fullName &&
        storeProfile.fullName !== "New User" &&
        storeProfile.age &&
        storeProfile.gender &&
        storeProfile.location &&
        storeProfile.photos &&
        storeProfile.photos.length > 0
      );
      if (hasCore && (!storeProfile.languages || storeProfile.languages.length === 0)) {
        // Legacy profiles predate the languages field. Default + persist it so
        // a background refresh cannot flip the blocking onboarding modal back on.
        setProfile({ ...storeProfile, languages: ["english"] });
        void updateProfileDb(storeProfile.uid, { languages: ["english"] }).catch(() => {});
        setNeedsOnboarding(false);
      } else {
        setNeedsOnboarding(!hasCore);
      }
    }
  }, [storeProfile, setProfile]);

  // Profile edits are written through `updateProfileDb` by the screens that
  // own them; the store mirrors the server snapshot. No duplicate sink here.

  // Global chat socket: stays connected while signed in so real-time chat,
  // typing indicators and online/offline presence work on every page.
  useEffect(() => {
    if (!user) {
      disconnectSocket();
      return;
    }
    const userUid = user.uid;
    connectSocket(userUid, () => user.getIdToken());

    let cancelled = false;
    let cleanupAppListener: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      // The effect can unmount before addListener resolves. Track that and
      // remove the handle as soon as it arrives, otherwise every auth change
      // leaks another appStateChange listener.
      void App.addListener("appStateChange", ({ isActive }) => {
        if (!isActive) {
          // Background: close the transport so the edge marks us offline and
          // native FCM takes over — but keep listeners on the singleton.
          suspendSocket();
        } else {
          // Foreground: reconnect the SAME instance; registered handlers
          // (global listener, open ChatWindow) stay attached.
          resumeSocket(userUid, () => user.getIdToken());
        }
      }).then((handle) => {
        if (cancelled) {
          void handle.remove();
          return;
        }
        cleanupAppListener = () => { void handle.remove(); };
      }).catch(() => {
        // Native bridge unavailable (web preview) — nothing to clean up.
      });
    }

    return () => {
      cancelled = true;
      cleanupAppListener?.();
      cleanupAppListener = null;
    };
  }, [user]);

  // Global real-time message listener: updates conversation preview, unread status, and plays chime
  useEffect(() => {
    if (!user) return;
    const socket = getChatSocket();

    // The chat wire carries no display name; resolve it from the local
    // profile cache (and the API on first sight) instead of showing a
    // generic "New Message" title for every conversation.
    const resolveSenderName = async (uid: string): Promise<string> => {
      const cached = senderNamesRef.current.get(uid);
      if (cached) return cached;
      const profile = await getProfile(uid).catch(() => null);
      const name = profile?.fullName?.trim() || "";
      if (name) {
        senderNamesRef.current.set(uid, name);
        if (senderNamesRef.current.size > 100) {
          const oldest = senderNamesRef.current.keys().next().value;
          if (oldest) senderNamesRef.current.delete(oldest);
        }
      }
      return name;
    };

    const handleGlobalNewMessage = async (payload: unknown) => {
      const data = payload as {
        id?: string;
        matchId?: string;
        senderUid?: string;
        content?: string;
        timestamp?: string;
      };
      if (!data?.matchId || !data?.senderUid) return;

      const activeMatch = useAppStore.getState().activeMatch;
      const isViewingChat = activeMatch?.id === data.matchId;

      // Structured payloads (photos, voice notes, call records) become
      // friendly preview text — raw JSON must never reach the UI. The wire
      // copy is E2EE, so decrypt locally before formatting; the server-side
      // preview stays a generic lock.
      const plaintext = await decryptMessageContent(data.content || "", user.uid).catch(() => "");
      const preview = formatMessagePreview(plaintext) || "Sent a message";

      useAppStore.setState((state) => {
        const updated = state.matches.map((m) => {
          if (m.id !== data.matchId) return m;
          const unreadSet = new Set(m.unreadBy || []);
          if (!isViewingChat && data.senderUid !== user.uid) {
            unreadSet.add(user.uid);
          }
          return {
            ...m,
            lastMessage: preview,
            lastMessageAt: data.timestamp || new Date().toISOString(),
            unreadBy: Array.from(unreadSet),
          };
        });

        // Re-sort matches by most recent message
        updated.sort((a, b) => {
          const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
          const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
          return timeB - timeA;
        });

        return { matches: updated };
      });

      const matchId = data.matchId;
      if (data.senderUid !== user.uid && !isViewingChat) {
        playSound("message_send");
        const senderName = await resolveSenderName(data.senderUid);
        const logoUrl = typeof window !== "undefined" ? `${window.location.origin}/logo.png?v=2` : "/logo.png?v=2";
        const badgeUrl = typeof window !== "undefined" ? `${window.location.origin}/badge-96x96.png` : "/badge-96x96.png";

        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted" && document.hidden) {
          navigator.serviceWorker.ready.then((reg) => {
            reg.showNotification(senderName ? `${senderName} • Meetzo` : "Meetzo", {
              body: preview,
              icon: logoUrl,
              badge: badgeUrl,
              tag: "meetzo-chat",
              data: { url: `/chat?match=${encodeURIComponent(matchId)}` }
            });
          }).catch(() => {});
        } else if (typeof document !== "undefined" && !document.hidden) {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          setInAppToast({
            matchId,
            senderName: senderName || "New Message",
            preview,
          });
          toastTimerRef.current = setTimeout(() => {
            setInAppToast(null);
          }, 4500);
        }
      }
    };

    socket.on("new_message", handleGlobalNewMessage);
    return () => {
      socket.off("new_message", handleGlobalNewMessage);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [user]);

  // Online heartbeat: keeps profiles.last_seen_at fresh every 30 s while the
  // app is open (skipped for incognito users). Backs the "Online" /
  // "Last seen …" indicators even when the realtime worker is unreachable.
  const incognito = storeProfile?.incognito ?? false;
  const profileUid = storeProfile?.uid;
  useEffect(() => {
    if (!user || !profileUid || incognito) return;
    const beat = () => {
      // "Online Status" off means no presence heartbeat: the account stops
      // refreshing last_seen_at, so other users see it as offline.
      try {
        if (localStorage.getItem("meetzo_online_status") === "false") return;
      } catch { /* storage unavailable */ }
      updateProfileDb(user.uid, { lastSeenAt: new Date().toISOString() }).catch(() => {});
    };
    beat();
    const interval = setInterval(beat, 30_000);
    return () => clearInterval(interval);
  }, [user, profileUid, incognito]);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    let unsubscribeMatches: (() => void) | null = null;
    let unsubscribeProfile: (() => void) | null = null;

    const handleAuthStateChange = async (firebaseUser: User | null) => {
      setUser(firebaseUser);
      setAuthenticated(!!firebaseUser);

      if (matchesPollRef.current) {
        clearInterval(matchesPollRef.current);
        matchesPollRef.current = null;
      }

      if (unsubscribeMatches) {
        unsubscribeMatches();
        unsubscribeMatches = null;
      }
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      if (firebaseUser) {
        // Any await below can outlive this session; never let an old account's
        // data land in the store after sign-out or a user switch.
        const isCurrentSession = () => auth?.currentUser?.uid === firebaseUser.uid;
        try {
          // Store ID token for API calls (best-effort — offline must not block)
          try {
            const token = await firebaseUser.getIdToken();
            setIdToken(token);
          } catch (tokenErr) {
            console.error("ID token fetch failed:", tokenErr);
          }

          // New-device sign-in alert (once per app session).
          try {
            if (typeof sessionStorage !== "undefined" && !sessionStorage.getItem("meetzo_login_logged")) {
              sessionStorage.setItem("meetzo_login_logged", "1");
              const device = (typeof navigator !== "undefined" ? navigator.userAgent : "").slice(0, 200) || "Unknown device";
              void firebaseUser.getIdToken().then((token) =>
                fetch(getApiUrl("/api/login-log"), {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                  body: JSON.stringify({ device }),
                }).then((res) => {
                  if (!res.ok) sessionStorage.removeItem("meetzo_login_logged");
                }).catch(() => {})
              ).catch(() => {});
            }
          } catch { /* storage unavailable — skip the alert */ }

          // Fetch the profile, or create the default record on first sign-in.
          // createProfile keeps a local copy, so this only throws when the
          // network is unreachable AND no cached profile exists yet.
          const loadOrCreateProfile = async (): Promise<UserProfile> => {
            const existing = await getProfile(firebaseUser.uid);
            if (existing) return existing;
            const pending = loadPendingProfile(firebaseUser.uid);
            const displayName = pending?.fullName || pendingSignUpName.current || firebaseUser.displayName;
            const newProfile = createDefaultProfile(
              firebaseUser.uid,
              firebaseUser.email,
              displayName
            );
            if (pending) {
              Object.assign(newProfile, pending);
            }
            await createProfile(newProfile);
            pendingSignUpName.current = null;
            return newProfile;
          };

          // A flaky network must never wipe the whole session into the
          // connection-error screen: failures here are auto-retried below and
          // the profile subscription picks up whatever arrives later.
          let profile: UserProfile | null = null;
          let profileLoadFailed = false;
          try {
            profile = await loadOrCreateProfile();
          } catch (profileErr) {
            console.error("Profile load failed (will retry):", profileErr);
            profileLoadFailed = true;
          }

          const activeProfile = profile;
          if (activeProfile) {
            setProfile(activeProfile);
            if (!isCurrentSession()) return;

            // Publish the device's E2EE public key. The private half never
            // leaves localStorage; idempotent and safe to call per login.
            void ensureE2EEKeys(firebaseUser.uid, activeProfile.publicKey).catch(() => {});

            // Attach store purchases to this account. No-op on web or until
            // the RevenueCat keys are configured.
            void configureNativeIap(firebaseUser.uid).catch(() => {});

            // Persist the Firebase email so the admin console can reach users.
            if (firebaseUser.email && activeProfile.email !== firebaseUser.email) {
              updateProfileDb(firebaseUser.uid, { email: firebaseUser.email }).catch(() => {});
            }

            // Keep the server-side locale in sync so push notifications
            // deep-link into the language the user actually reads.
            if (/^[a-z]{2}$/.test(locale) && activeProfile.locale !== locale) {
              updateProfileDb(firebaseUser.uid, { locale }).catch(() => {});
            }

            // Best-effort push notification registration (env-gated)
            void registerForPushNotifications(firebaseUser.uid).catch(() => {});

            // One-time cleanup: migrate legacy base64 photos into storage
            if (activeProfile.photos && activeProfile.photos.some((p) => typeof p === "string" && p.startsWith("data:"))) {
              void migrateBase64Photos(firebaseUser.uid, activeProfile.photos).then((migrated) => {
                if (migrated !== activeProfile.photos) {
                  setProfile({ ...activeProfile, photos: migrated });
                  updateProfileDb(firebaseUser.uid, { photos: migrated }).catch(() => {});
                }
              });
            }

            // If a completed onboarding backup exists locally (the database save
            // may have failed before), restore it so the popup never returns on
            // refresh, then retry the database save.
            const pending = loadPendingProfile(firebaseUser.uid);
            let currentProfile = activeProfile;
            if (pending) {
              const needsSetup = !currentProfile.fullName || !currentProfile.age || !currentProfile.gender || !currentProfile.location || (currentProfile.photos?.length ?? 0) === 0 || !currentProfile.languages || currentProfile.languages.length === 0;
              if (needsSetup) {
                currentProfile = { ...currentProfile, ...pending };
                setProfile(currentProfile);
                updateProfileDb(firebaseUser.uid, pending)
                  .then(() => clearPendingProfile(firebaseUser.uid))
                  .catch(() => {});
              } else {
                clearPendingProfile(firebaseUser.uid);
              }
            }

            // Check if user needs onboarding using the active currentProfile
            const needsProfileSetup = !currentProfile.fullName || !currentProfile.age || !currentProfile.gender || !currentProfile.location || (currentProfile.photos && currentProfile.photos.length > 0 ? false : true) || !currentProfile.languages || currentProfile.languages.length === 0;
            setNeedsOnboarding(needsProfileSetup);
          }

          const initialMatches = await getMatches(firebaseUser.uid);
          if (!isCurrentSession()) return;
          setMatches(initialMatches);
          unsubscribeMatches = subscribeToMatches(firebaseUser.uid, (newMatches) => {
            if (isCurrentSession()) setMatches(newMatches);
          });

          // New matches come from the other user's swipe and have no push to
          // this device — poll slowly so the list stays current.
          if (matchesPollRef.current) clearInterval(matchesPollRef.current);
          matchesPollRef.current = setInterval(() => {
            if (typeof document !== "undefined" && document.hidden) return;
            void getMatches(firebaseUser.uid).then(setMatches).catch(() => {});
          }, 60_000);

          // Keep the profile (and premium status) in sync with the database —
          // registered even when the first load failed so late data lands in
          // the UI automatically.
          unsubscribeProfile = subscribeToProfile(firebaseUser.uid, (freshProfile) => {
            if (freshProfile && isCurrentSession()) {
              setProfile(freshProfile);
              setNeedsOnboarding(!freshProfile.fullName || !freshProfile.age || !freshProfile.gender || !freshProfile.location || (freshProfile.photos?.length ?? 0) === 0 || !freshProfile.languages || freshProfile.languages.length === 0);
            }
          });

          if (profile) {
            // The cached profile painted instantly; refresh in the background
            // so the stored copy never goes stale (premium status, photos…).
            getProfile(firebaseUser.uid, true).catch(() => {});
          } else if (profileLoadFailed) {
            // Auto-retry with backoff — the connection-error screen heals
            // itself without the user tapping Retry or reloading the app.
            const retryDelays = [2000, 4000, 6000, 10000, 15000, 20000];
            const retryLoad = (attempt: number) => {
              if (attempt >= retryDelays.length) return;
              setTimeout(() => {
                void loadOrCreateProfile()
                  .then((loaded) => {
                    // Skip if the session changed while the retry was in flight.
                    if (auth?.currentUser?.uid !== firebaseUser.uid) return;
                    setProfile(loaded);
                    setNeedsOnboarding(!loaded.fullName || !loaded.age || !loaded.gender || !loaded.location || (loaded.photos?.length ?? 0) === 0 || !loaded.languages || loaded.languages.length === 0);
                  })
                  .catch(() => retryLoad(attempt + 1));
              }, retryDelays[attempt]);
            };
            retryLoad(0);
          }
        } catch (err) {
          console.error("Auth state initialization error:", err);
          // Never wipe an already-loaded session on an unexpected late error.
        }
      } else {
        setProfile(null);
        setMatches([]);
        setNeedsOnboarding(false);
      }

      setLoading(false);
    };

    const unsubscribe = auth.onAuthStateChanged(handleAuthStateChange);

    return () => {
      unsubscribe();
      if (unsubscribeMatches) unsubscribeMatches();
      if (unsubscribeProfile) unsubscribeProfile();
      if (matchesPollRef.current) {
        clearInterval(matchesPollRef.current);
        matchesPollRef.current = null;
      }
    };
  }, [setAuthenticated, setIdToken, setMatches, setProfile, locale]);

  const signIn = async (email: string, password: string) => {
    if (!auth) throw new Error("Auth not configured");
    const cred = await signInWithEmailAndPassword(auth, email, password);
    setUser(cred.user);
    setAuthenticated(true);
  };

  const signUp = async (email: string, password: string, name: string) => {
    if (!auth) throw new Error("Auth not configured");
    pendingSignUpName.current = name;
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    setUser(cred.user);
    setAuthenticated(true);
    await updateProfile(cred.user, { displayName: name });
  };

  const signInWithGoogle = async () => {
    if (!auth || !googleProvider) throw new Error("Auth not configured");
    setLoading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        let result;
        try {
          // Attempt modern Credential Manager first
          result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: true });
        } catch (credErr: unknown) {
          const msg = String(credErr instanceof Error ? credErr.message : credErr || "");
          if (msg.includes("12501") || msg.toLowerCase().includes("cancel")) {
            return;
          }
          console.warn("Credential Manager sign in failed, trying legacy GoogleSignIn:", msg);
          // Fallback to legacy GoogleSignInClient
          result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
        }

        let idToken = result?.credential?.idToken;
        if (!idToken) {
          try {
            const tokenRes = await FirebaseAuthentication.getIdToken();
            idToken = tokenRes.token;
          } catch {
            // ignore
          }
        }

        if (!idToken) {
          throw new Error("Could not retrieve Google authentication token. Please try again.");
        }

        const credential = GoogleAuthProvider.credential(idToken);
        const cred = await signInWithCredential(auth, credential);
        setUser(cred.user);
        setAuthenticated(true);
      } else {
        const cred = await signInWithPopup(auth, googleProvider);
        setUser(cred.user);
        setAuthenticated(true);
      }
    } catch (err: unknown) {
      const msg = String(err instanceof Error ? err.message : err || "");
      if (msg.includes("12501") || msg.toLowerCase().includes("cancel")) {
        return;
      }
      console.error("Native Google sign in error:", err);
      if (msg.toLowerCase().includes("no credentials available") || msg.includes("10:") || msg.toLowerCase().includes("developer_error")) {
        throw new Error("Google Sign-In requires the app SHA-1 fingerprint to be added to Firebase Console (Project Settings > Android app). Please add the release SHA-1 to enable Google login.");
      }
      throw err;
    } finally {
      // Cancellation, success and failure all restore the UI: relying on the
      // auth listener alone left a permanent spinner when the already-signed-in
      // user re-ran this flow.
      setLoading(false);
    }
  };

  const getSignInMethods = async (email: string) => {
    if (!auth) return [];
    try {
      return await fetchSignInMethodsForEmail(auth, email);
    } catch {
      return [];
    }
  };

  // Links a Google sign-in attempt to an existing password account so the
  // same email never creates two separate accounts.
  const linkGoogleWithPassword = async (email: string, password: string, googleCredential: AuthCredential) => {
    if (!auth) throw new Error("Auth not configured");
    const cred = await signInWithCredential(auth, EmailAuthProvider.credential(email, password));
    await linkWithCredential(cred.user, googleCredential);
  };

  const sendVerificationEmail = async () => {
    if (!auth?.currentUser) throw new Error("Not signed in");
    await sendEmailVerification(auth.currentUser);
  };

  const resetPassword = async (email: string) => {
    if (!auth) throw new Error("Auth not configured");
    await sendPasswordResetEmail(auth, email, {
      // Return the user to the reset modal instead of a dead Firebase page.
      url: `https://www.meetzo.online/${locale}/auth?reset=1`,
      handleCodeInApp: false,
    });
  };

  const reloadUser = async () => {
    if (!auth?.currentUser) return;
    await auth.currentUser.reload();
    setUser(auth.currentUser);
  };

  // Re-auths with the current password, then updates it. Required by
  // Firebase for sensitive operations when the token is older than ~5 min.
  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!auth?.currentUser) throw new Error("Not signed in");
    if (!auth.currentUser.email) throw new Error("No email on account");
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, currentPassword));
    await updatePassword(auth.currentUser, newPassword);
  };

  const signOutUser = async () => {
    if (!auth) return;
    const uid = auth.currentUser?.uid;
    if (uid) {
      // Clear the device push credentials so the next account on this phone
      // cannot receive the previous user's notification previews.
      await updateProfileDb(uid, { pushSubscription: null, fcmToken: null }).catch(() => {});
    }
    await firebaseSignOut(auth);
    // Clear per-account push guards/listeners so the next user on this device
    // actually registers and receives their own notifications.
    resetPushRegistration();
    // Store identity is per-account: detach it before the next user signs in.
    void resetNativeIapUser().catch(() => {});
    reset();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        needsOnboarding,
        signIn,
        signUp,
        signInWithGoogle,
        signOut: signOutUser,
        sendVerificationEmail,
        reloadUser,
        resetPassword,
        getSignInMethods,
        linkGoogleWithPassword,
        changePassword,
      }}
    >
      {inAppToast && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            router.push(`/chat?match=${encodeURIComponent(inAppToast.matchId)}`);
            setInAppToast(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              router.push(`/chat?match=${encodeURIComponent(inAppToast.matchId)}`);
              setInAppToast(null);
            }
          }}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999] w-[92%] max-w-md bg-[#1A1A1A]/95 text-white backdrop-blur-xl border border-[#D4AF37]/50 shadow-2xl rounded-2xl p-3.5 flex items-center gap-3.5 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]"
        >
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#F3E0A8] to-[#AA820A] flex items-center justify-center shrink-0 shadow-md">
            <Image src="/logo.png?v=2" alt="Meetzo" width={26} height={26} className="object-contain" priority />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#F3E0A8] tracking-wide">Meetzo • {inAppToast.senderName}</p>
              <span className="text-[10px] text-white/50">Just now</span>
            </div>
            <p className="text-sm text-white/90 truncate font-medium mt-0.5">{inAppToast.preview}</p>
          </div>
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
