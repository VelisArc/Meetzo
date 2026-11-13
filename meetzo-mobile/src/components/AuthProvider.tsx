"use client";

import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAppStore } from "@/lib/store";

import { getProfile, getMatches, subscribeToMatches, updateProfile as updateProfileDb, subscribeToProfile, migrateBase64Photos, ensureE2EEKeys, decryptMessageContent, consumePendingReferral } from "@/lib/database";
import { setSessionPassword, syncChatKeyBackup } from "@/lib/keyBackup";
import { loadPendingProfile, clearPendingProfile } from "@/lib/profileBackup";
import { registerForPushNotifications, resetPushRegistration } from "@/lib/push";
import { resetNativeIapUser } from "@/lib/iap";
import { connectSocket, disconnectSocket, getChatSocket, suspendSocket, resumeSocket } from "@/lib/socket";
import { playSound } from "@/lib/sound";
import { formatMessagePreview } from "@/lib/messagePreview";
import { getApiUrl } from "@/lib/api";
import { saveSession, clearSession, getValidAccessToken, refreshAccessToken, hasSession } from "@/lib/session";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

interface InAppNotification {
  matchId: string;
  senderName: string;
  preview: string;
}

export interface AuthUser {
  uid: string;
  email: string;
  name?: string;
  displayName?: string;
  picture?: string;
  photoURL?: string;
  emailVerified: boolean;
  provider: "email" | "google";
  hasPassword?: boolean;
  providerData?: Array<{ providerId: string }>;
  createdAt: string;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

type AuthUserInput = Partial<AuthUser> & {
  name?: string;
  picture?: string;
  provider?: string;
  providerData?: Array<{ providerId: string }>;
};

function formatAuthUser(u: AuthUserInput | null | undefined): AuthUser | null {
  if (!u) return null;
  return {
    uid: u.uid ?? "",
    email: u.email ?? "",
    name: u.name,
    displayName: u.displayName || u.name || u.email?.split("@")[0] || "",
    picture: u.picture,
    photoURL: u.photoURL || u.picture || "",
    emailVerified: u.emailVerified ?? true,
    provider: u.provider === "google" ? "google" : "email",
    hasPassword: u.hasPassword,
    // The API reports "email" for password accounts. Passing that through as a
    // providerId made `hasPasswordProvider` false, so the app hid the
    // current-password field and every real password change failed with
    // "Enter your current password" — mirror the web mapping.
    providerData: u.providerData || [{ providerId: u.provider === "google" ? "google.com" : "password" }],
    createdAt: u.createdAt ?? new Date().toISOString(),
    getIdToken: u.getIdToken ?? (async () => await getValidAccessToken()),
  };
}

// The native Google button fails for four quite different reasons, and telling
// them apart is the whole difference between "the app is broken" and "the
// console needs one setting". `@capacitor-firebase/authentication` rethrows the
// Firebase/PlayServices error untouched, so the code can arrive as
// `auth/api-not-enabled`, as `API_NOT_AVAILABLE`, or as a bare status number
// from GoogleApiAvailability. The plugin also does not settle on one error
// shape: a Capacitor rejection carries `code`/`message`, the Play-services OAuth
// layer fills `errorMessage` and `exception`, and some paths only set
// `localizedMessage`. Read them all, or every real cause collapses into the
// same useless fallback.
function nativeGoogleErrorText(err: unknown): string {
  const raw = err as Record<string, unknown> | null;
  return [raw?.code, raw?.message, raw?.errorMessage, raw?.exception, raw?.localizedMessage]
    .map((v) => String(v ?? ""))
    .join(" ");
}

export function nativeGoogleSignInError(err: unknown): string {
  const raw = err as Record<string, unknown> | null;
  const code = String(raw?.code ?? "").toLowerCase().replace(/^auth\//, "").replace(/-/g, "_");
  const text = nativeGoogleErrorText(err).toLowerCase();
  // `ApiException` can carry the Play-services status as the whole message
  // ("10", "10: ") instead of a named error.
  const developerErrorStatus =
    String(raw?.code ?? "").trim() === "10" || /^\s*10\s*:?\s*$/.test(String(raw?.message ?? ""));

  // The classic GoogleSignIn activity reports cancellation as status 12501,
  // while Credential Manager uses a message. Neither may include the word
  // "cancel", so match the status code too.
  if (/(cancel|dismiss|popup_closed|user_closed|\b12501\b)/.test(text)) return "Google sign-in was cancelled.";
  // `ApiException` status 10 is DEVELOPER_ERROR: the package/SHA-1 pair is not
  // registered for this OAuth client. Match `10:` rather than a bare `10` so a
  // "try again in 10 seconds" message is not mistaken for a signing-key error.
  // "development_error" is kept because older Play Services releases spelled it
  // that way.
  if (developerErrorStatus || /(not registered to use oauth|not registered|sha-1|fingerprint|developer_error|development_error|client_authentication_failed|(^|\s)10:)/.test(text))
    return "This build's signing key is not registered with Google: add its SHA-1 in Firebase → Project settings → Your apps → Add fingerprint, then re-download google-services.json and rebuild.";
  if (/(api_not_enabled|operation_not_allowed|not_configured|invalid_api_key|configuration_not_found)/.test(text))
    return "Google sign-in is switched off in this build's Firebase project. Enable it under Authentication → Sign-in method → Google.";
  if (/invalid_credential/.test(text))
    return "Google rejected this build's credentials. Check that the package name and SHA-1 match the Firebase Android app.";
  if (/(network|timeout|offline|no_connection)/.test(text))
    return "No connection to Google right now. Check the network and try again.";
  if (/(play_services|service_missing|service_version_outdated|signature_mismatch)/.test(text))
    return "Google Play services is missing or out of date on this device.";
  // `NoCredentialException`, `No credentials available` and the code
  // `NO_CREDENTIALS` all collapse to the same condition.
  if (/no[\s_-]?credentials?/.test(text))
    return "Google didn't return an account. Tap Continue with Google and pick an account again, or use email and password.";
  if (/\b12500\b/.test(text)) return "Google sign-in failed. Please try again.";
  if (/\b12502\b/.test(text)) return "Another Google sign-in is already in progress. Finish it and try again.";
  if (/too_many_requests/.test(text)) return "Too many attempts. Wait a minute and try again.";
  if (/account_exists_with_different_credential/.test(text))
    return "That Google account already has an account with a different sign-in method. Use your email and password.";
  if (/user_disabled/.test(text)) return "This Google account has been disabled.";

  // Unmapped: keep the code visible — a device-only failure is otherwise
  // impossible to diagnose from a screenshot.
  return `Google sign-in failed${code ? ` (${code})` : ""}. You can use your email and password instead.`;
}

// `@capacitor-firebase/authentication` 7.x asks Credential Manager for a Google
// ID token (`GetGoogleIdOption`). On some devices that request returns
// `NoCredentialException: No credentials available` without ever showing the
// account picker. Upstream fixed it in 8.5.1 by switching to the
// Sign-in-with-Google button flow; until this app moves to Capacitor 8, the
// classic GoogleSignIn activity is a working fallback on the same device.
export function isMissingGoogleCredentialError(err: unknown): boolean {
  return /no[\s_-]?credentials?/.test(nativeGoogleErrorText(err).toLowerCase());
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  needsOnboarding: boolean;
  signInWithEmail: (email: string, signup?: boolean) => Promise<void>;
  verifyEmailOTP: (email: string, code: string, password?: string, fullName?: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  resetPasswordWithOtp: (email: string, code: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const locale = useLocale();
  const tc = useTranslations("common");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [inAppToast, setInAppToast] = useState<InAppNotification | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const matchesPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** Stops the match poll and every realtime subscription registered by this
   *  provider — used on sign-out and on unmount so a signed-out session never
   *  keeps polling /api/matches with a dead bearer. */
  const clearMeetzoRealtime = useCallback(() => {
    if (matchesPollRef.current) {
      clearInterval(matchesPollRef.current);
      matchesPollRef.current = null;
    }
    if (typeof window === "undefined") return;
    const win = window as unknown as { __meetzoUnsubscribe?: { unsubscribeMatches?: () => void; unsubscribeProfile?: () => void } };
    const previous = win.__meetzoUnsubscribe;
    try { previous?.unsubscribeMatches?.(); } catch { /* best effort */ }
    try { previous?.unsubscribeProfile?.(); } catch { /* best effort */ }
    win.__meetzoUnsubscribe = undefined;
  }, []);
  const isMountedRef = useRef(true);
  const senderNamesRef = useRef(new Map<string, string>());
  const { profile: storeProfile, setProfile, updateProfile: updateStoreProfile, setAuthenticated, setMatches, reset } = useAppStore();

  // Update needsOnboarding when profile changes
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
        updateStoreProfile({ languages: ["english"] });
        void updateProfileDb(storeProfile.uid, { languages: ["english"] }).catch(() => {});
        setNeedsOnboarding(false);
      } else {
        setNeedsOnboarding(!hasCore);
      }
    }
  }, [storeProfile, updateStoreProfile]);

  // next-intl's useRouter() changes identity on every navigation; keeping it
  // in the socket effect's dependencies would tear down and re-add the native
  // listeners (and DOM suspend/resume handlers) on every route change.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  // Global chat socket
  useEffect(() => {
    if (!user) {
      disconnectSocket();
      return;
    }
    const userUid = user.uid;
    const getIdToken = async () => {
      // Cookies do not survive the WebView→API boundary, so the socket
      // authenticates with the stored bearer token (refreshed when expired).
      return await getValidAccessToken();
    };
    connectSocket(userUid, getIdToken);

    let disposed = false;
    let cleanupAppListener: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          resumeSocket(userUid, getIdToken);
        } else {
          suspendSocket();
        }
      }).then((handle) => {
        // The effect may have been cleaned up while the bridge was answering;
        // remove the listener immediately instead of stacking a second one.
        if (disposed) { void handle.remove(); return; }
        cleanupAppListener = () => { void handle.remove(); };
      }).catch(() => { /* listener not attached; nothing to clean up */ });
    }

    // App Links: a shared profile URL arrives here, not as a fresh page load.
    // Without this listener the manifest filter would open the app on a route
    // that ignores the link.
    let cleanupUrlOpen: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      App.addListener("appUrlOpen", ({ url }) => {
        try {
          const parsed = new URL(url);
          const profile = parsed.searchParams.get("profile");
          if (profile) {
            routerRef.current.push(`/?profile=${encodeURIComponent(profile)}`);
            return;
          }
          const path = `${parsed.pathname}${parsed.search}`;
          if (path && path !== "/") routerRef.current.push(path as never);
        } catch {
          /* not a link this app can route */
        }
      }).then((handle) => {
        if (disposed) { void handle.remove(); return; }
        cleanupUrlOpen = () => { void handle.remove(); };
      }).catch(() => { /* listener not attached; nothing to clean up */ });
    }

    // Hardware back: let the top overlay close first (cancellable event), then
    // navigate within the app, and only then leave it.
    let cleanupBack: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      App.addListener("backButton", ({ canGoBack }) => {
        const event = new CustomEvent("meetzo:hardware-back", { cancelable: true });
        window.dispatchEvent(event);
        if (event.defaultPrevented) return;
        if (canGoBack) window.history.back();
        else void App.exitApp();
      }).then((handle) => {
        if (disposed) { void handle.remove(); return; }
        cleanupBack = () => { void handle.remove(); };
      }).catch(() => { /* listener not attached; nothing to clean up */ });
    }

    const suspend = () => suspendSocket();
    const resume = () => resumeSocket(userUid, getIdToken);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    document.addEventListener("freeze", suspend);
    document.addEventListener("resume", resume);

    return () => {
      disposed = true;
      cleanupUrlOpen?.();
      cleanupBack?.();
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("freeze", suspend);
      document.removeEventListener("resume", resume);
      if (cleanupAppListener) cleanupAppListener();
    };
  }, [user]);

  // Global real-time message listener
  useEffect(() => {
    if (!user) return;
    const socket = getChatSocket();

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

  // Online heartbeat. Same shape as the web provider: a backgrounded app is not
  // evidence somebody is present, so the beat pauses while the WebView is
  // hidden and reports again the moment it is shown. 45 s is still twice inside
  // the 90 s ONLINE_GRACE_MS window, and the per-uid marker keeps one beat per
  // account instead of one per surface. This endpoint is the API's busiest
  // route, so the interval is worth getting right.
  const incognito = storeProfile?.incognito ?? false;
  const profileUid = storeProfile?.uid;
  useEffect(() => {
    if (!user || !profileUid || incognito) return;
    const beatKey = `meetzo_last_presence_beat_at:${user.uid}`;
    const beat = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        if (localStorage.getItem("meetzo_online_status") === "false") return;
      } catch { /* storage unavailable */ }
      const now = Date.now();
      try {
        const last = Number(localStorage.getItem(beatKey) || 0);
        if (now - last < 20_000) return;
        localStorage.setItem(beatKey, String(now));
      } catch { /* no storage: report anyway, presence matters more than traffic */ }
      updateProfileDb(user.uid, { lastSeenAt: new Date().toISOString() }).catch(() => {});
    };
    const onVisible = () => { if (!document.hidden) beat(); };
    beat();
    const interval = setInterval(beat, 45_000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, profileUid, incognito]);

  const loadUserProfile = useCallback(async (uid: string) => {
    try {
      const existing = await getProfile(uid);
      if (existing) {
        setProfile(existing);
        if (!isMountedRef.current) return;
        // An invite link drops a code into storage; apply it now that the
        // account exists instead of waiting for a manual tap nobody makes.
        void consumePendingReferral(uid);

        // Publish E2EE public key, then reconcile the backed-up private key.
        void ensureE2EEKeys(uid, existing.publicKey)
          .then(() => syncChatKeyBackup(uid))
          .catch(() => {});

        // Sync locale
        if (/^[a-z]{2}$/.test(locale) && existing.locale !== locale) {
          updateProfileDb(uid, { locale }).catch(() => {});
        }

        // Push notification registration
        void registerForPushNotifications(uid).catch(() => {});

        // Migrate base64 photos
        if (existing.photos && existing.photos.some((p) => typeof p === "string" && p.startsWith("data:"))) {
          void migrateBase64Photos(uid, existing.photos).then((migrated) => {
            if (migrated !== existing.photos) {
              setProfile({ ...existing, photos: migrated });
              updateProfileDb(uid, { photos: migrated }).catch(() => {});
            }
          });
        }

        // Restore pending onboarding
        const pending = loadPendingProfile(uid);
        let currentProfile = existing;
        if (pending) {
          const needsSetup = !currentProfile.fullName || !currentProfile.age || !currentProfile.gender || !currentProfile.location || (currentProfile.photos?.length ?? 0) === 0 || !currentProfile.languages || currentProfile.languages.length === 0;
          if (needsSetup) {
            currentProfile = { ...currentProfile, ...pending };
            setProfile(currentProfile);
            updateProfileDb(uid, pending)
              .then(() => clearPendingProfile(uid))
              .catch(() => {});
          } else {
            clearPendingProfile(uid);
          }
        }

        const needsProfileSetup = !currentProfile.fullName || !currentProfile.age || !currentProfile.gender || !currentProfile.location || (currentProfile.photos?.length ?? 0) === 0 || !currentProfile.languages || currentProfile.languages.length === 0;
        if (isMountedRef.current) setNeedsOnboarding(needsProfileSetup);

        // Load matches
        const initialMatches = await getMatches(uid);
        if (!isMountedRef.current) return;
        setMatches(initialMatches);

        const unsubscribeMatches = subscribeToMatches(uid, (newMatches) => {
          if (isMountedRef.current) setMatches(newMatches);
        });

        // Poll for new matches
        if (matchesPollRef.current) clearInterval(matchesPollRef.current);
        matchesPollRef.current = setInterval(() => {
          if (typeof document !== "undefined" && document.hidden) return;
          void getMatches(uid).then(setMatches).catch(() => {});
        }, 60_000);

        // Profile subscription
        const unsubscribeProfile = subscribeToProfile(uid, (freshProfile) => {
          if (freshProfile && isMountedRef.current) {
            setProfile(freshProfile);
            setNeedsOnboarding(!freshProfile.fullName || !freshProfile.age || !freshProfile.gender || !freshProfile.location || (freshProfile.photos?.length ?? 0) === 0 || !freshProfile.languages || freshProfile.languages.length === 0);
          }
        });

        // Unsubscribe listeners from a previous bootstrap before replacing the registry.
        if (typeof window !== "undefined") {
          const previous = (window as unknown as { __meetzoUnsubscribe?: { unsubscribeMatches?: () => void; unsubscribeProfile?: () => void } }).__meetzoUnsubscribe;
          try { previous?.unsubscribeMatches?.(); } catch { /* best effort */ }
          try { previous?.unsubscribeProfile?.(); } catch { /* best effort */ }
        }
        // Store cleanup functions
        (window as unknown as { __meetzoUnsubscribe?: unknown }).__meetzoUnsubscribe = { unsubscribeMatches, unsubscribeProfile };
      }
    } catch (err) {
        console.error("Auth initialization error:", err);
      }
    }, [locale, setMatches, setProfile]);

  // `loadUserProfile` changes identity with the locale. Keeping it out of the
  // session bootstrap's dependencies (and reading it through a ref) stops a
  // language switch from re-running it: each rerun started another 60s match
  // poll and replaced `window.__meetzoUnsubscribe` without calling the previous
  // unsubscribers, so the old listeners leaked for the life of the WebView.
  const loadUserProfileRef = useRef(loadUserProfile);
  useEffect(() => {
    loadUserProfileRef.current = loadUserProfile;
  }, [loadUserProfile]);


  // Session management
  useEffect(() => {
    isMountedRef.current = true;

    const initAuth = async () => {
      try {
        // Web build: the session lives in the httpOnly cookie.
        const res = await fetch(getApiUrl("/api/auth/me"), { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(formatAuthUser(data.user));
            setAuthenticated(true);
            await loadUserProfileRef.current(data.user.uid);
            setLoading(false);
            return;
          }
        }

        // Native build: the WebView sends no cross-site cookie, so restore the
        // session from the JWT pair kept by the sign-in response.
        if (hasSession()) {
          const token = await getValidAccessToken();
          if (token) {
            const me = await fetch(getApiUrl("/api/auth/me"), {
              headers: { Authorization: `Bearer ${token}` },
              credentials: "include",
            });
            if (me.ok) {
              const data = await me.json();
              if (data.user) {
                setUser(formatAuthUser(data.user));
                setAuthenticated(true);
                await loadUserProfileRef.current(data.user.uid);
                setLoading(false);
                return;
              }
            }
          }
          // Tokens exist but no longer authenticate — drop them so the user
          // lands on the sign-in screen instead of an empty half-session.
          clearSession();
        }

        // No session
        setUser(null);
        setAuthenticated(false);
        setLoading(false);
      } catch {
        setLoading(false);
      }
    };

    initAuth();

    // A refresh token the server rejects means the session was ended elsewhere
    // (password reset, account deletion, expiry). Both stores must be cleared,
    // or the deck keeps polling as a ghost and every screen answers 401.
    const onAuthExpired = () => {
      clearSession();
      clearMeetzoRealtime();
      reset();
      setUser(null);
      setAuthenticated(false);
      setLoading(false);
      router.replace("/auth");
    };
    window.addEventListener("meetzo:auth-expired", onAuthExpired);

    return () => {
      isMountedRef.current = false;
      clearMeetzoRealtime();
      window.removeEventListener("meetzo:auth-expired", onAuthExpired);
    };
  }, [setAuthenticated, setMatches, setProfile, loadUserProfileRef, reset, router, clearMeetzoRealtime]);

  // Auth methods
  const signInWithEmail = async (email: string, signup = false) => {
    const res = await fetch(getApiUrl("/api/auth/email/send"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, ...(signup ? { signup: true } : {}) }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Failed to send code");
    }
  };

  const verifyEmailOTP = async (email: string, code: string, password?: string, fullName?: string) => {
    const cleanName = (fullName || "").trim();
    const res = await fetch(getApiUrl("/api/auth/email/verify"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        code,
        ...(password ? { password } : {}),
        ...(cleanName ? { fullName: cleanName } : {}),
      }),
      credentials: "include",
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Verification failed");
    }
    // Signing up with a password means we hold the secret the chat key can be
    // wrapped with — remember it for the backup that follows.
    if (password) setSessionPassword(password);
    const data = await res.json();
    // The WebView cannot hold the httpOnly cookie, so keep the JWT pair the
    // API returns and use it as a bearer token from here on.
    saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    if (data.user) {
      setUser(formatAuthUser(data.user));
      setAuthenticated(true);
      await loadUserProfile(data.user.uid);
    }
  };

  // Email + password sign-in. The WebView cannot keep the httpOnly cookie that
  // the API also sets, so the JWT pair from the response body is what makes the
  // session survive — exactly like the OTP and native-Google flows above.
  const signInWithPassword = async (email: string, password: string) => {
    setSessionPassword(password);
    const res = await fetch(getApiUrl("/api/auth/password/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSessionPassword(null);
      throw new Error(data.error || "Invalid email or password.");
    }
    saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    if (data.user) {
      setUser(formatAuthUser(data.user));
      setAuthenticated(true);
      await loadUserProfile(data.user.uid);
    }
  };

  // "Forgot password" finishes in-app: the code proves mailbox control, the new
  // password is stored, and the same response signs the user straight in.
  const resetPasswordWithOtp = async (email: string, code: string, password: string) => {
    setSessionPassword(password);
    const res = await fetch(getApiUrl("/api/auth/password/reset"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, code, password }),
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setSessionPassword(null);
      throw new Error(data.error || "Password reset failed.");
    }
    saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    if (data.user) {
      setUser(formatAuthUser(data.user));
      setAuthenticated(true);
      await loadUserProfile(data.user.uid);
    }
  };

  const signInWithGoogle = async () => {
    if (!Capacitor.isNativePlatform()) {
      window.location.href = getApiUrl("/api/auth/google");
      return;
    }

    // Native Google sign-in goes through the Firebase plugin, never through a
    // browser hand-off. The old `Browser.open(/api/auth/google)` flow finished
    // in Chrome: the API's callback redirects to the web app, so nothing ever
    // came back to the app — no deep link, no `URLOpen` listener, and
    // `saveSession()` was never reached. A WebView navigation to
    // accounts.google.com is worse (403 `disallowed_useragent`).
    //
    // The plugin fronts Google's own Credential Manager. The API's
    // `POST /api/auth/google/native` verifies the Google-issued ID token
    // against Google's certificates (audience = the web client in this
    // project, see GOOGLE_ADDITIONAL_CLIENT_IDS on the server), so sign-in
    // is anchored to the Google Cloud OAuth client, not to Firebase. A
    // Firebase-minted token is accepted only as a fallback.
    const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");

    let result: Awaited<ReturnType<typeof FirebaseAuthentication.signInWithGoogle>>;
    try {
      try {
        result = await FirebaseAuthentication.signInWithGoogle();
      } catch (err) {
        // Credential Manager can fail before showing any UI. Retry once with
        // the classic GoogleSignIn activity, which opens the account picker
        // through a different Play-services path. Only Android has the option;
        // on iOS the same error is a genuine failure.
        if (Capacitor.getPlatform() !== "android" || !isMissingGoogleCredentialError(err)) {
          throw err;
        }
        console.warn("Credential Manager returned no Google account; retrying with the classic GoogleSignIn flow.", err);
        result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
      }
    } catch (err) {
      const message = nativeGoogleSignInError(err);
      // Dismissing the account chooser is a normal user action, not a failure.
      // It was logged at E/ and shown as an error toast, which made a routine
      // "not now" look like a broken sign-in. Hand the caller a marked error so
      // the UI can stay silent; only genuine failures reach console/logcat.
      if (message === "Google sign-in was cancelled.") {
        throw Object.assign(new Error(message), { code: "google_sign_in_cancelled" });
      }
      console.error("Native Google sign-in failed:", err);
      throw new Error(message);
    }

    // Android reports a dismissed account chooser as a successful call with no
    // user rather than as an error, so check before asking for a token.
    if (!result?.user) {
      throw Object.assign(new Error("Google sign-in was cancelled."), { code: "google_sign_in_cancelled" });
    }

    // The primary credential is the Google-issued ID token Google's own
    // certificates can vouch for (aud = the web client in the app's Google
    // Cloud project); the API verifies it against Google's JWKS and never
    // needs a Firebase session to exist. Only fall back to Firebase's own
    // ID token when the plugin hands back no provider credential.
    let idToken = result.credential?.idToken ?? "";
    if (!idToken) {
      try {
        idToken = (await FirebaseAuthentication.getIdToken()).token ?? "";
      } catch {
        idToken = "";
      }
    }
    if (!idToken) throw new Error("Google did not return a credential. Please try again.");

    const res = await fetch(getApiUrl("/api/auth/google/native"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.accessToken) {
      throw new Error(data?.error || "Google sign-in failed. Please try email instead.");
    }

    saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    if (data.user) {
      setUser(formatAuthUser(data.user));
      setAuthenticated(true);
      await loadUserProfile(data.user.uid);
    }
  };

  const signOutUser = async () => {
    clearMeetzoRealtime();
    if (user?.uid) {
      await updateProfileDb(user.uid, { pushSubscription: null, fcmToken: null }).catch(() => {});
      try {
        const registration = await navigator.serviceWorker?.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        await subscription?.unsubscribe();
      } catch { /* best effort */ }
    }
    if (Capacitor.isNativePlatform()) {
      // The plugin keeps its own Firebase session; without this the next
      // "sign in with Google" silently reuses the previous account.
      try {
        const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");
        await FirebaseAuthentication.signOut();
      } catch { /* best effort */ }
    }
    // A failed call must not trap the member in a session they asked to end:
    // the local token pair is what this WebView actually authenticates with.
    try {
      await fetch(getApiUrl("/api/auth/signout"), {
        method: "POST",
        credentials: "include",
      });
    } catch {
      /* offline: local sign-out below is what matters */
    }
    resetPushRegistration();
    await resetNativeIapUser().catch(() => {});
    // The password is only useful while the session that supplied it is alive.
    setSessionPassword(null);
    clearSession();
    reset();
    setUser(null);
    setAuthenticated(false);
    // `useRouter` here comes from @/i18n/navigation and localePrefix is "always",
    // so passing the locale again produces /en/en/auth — a route that does not
    // exist in the static export, which sent sign-out to a 404.
    //
    // The destination is the sign-in screen, not the web landing page. The app
    // used to push "/welcome" here, so signing out dropped a native user onto the
    // marketing page with its Play-store copy and language switcher — visible in
    // a WebView as a page that belongs to the website, not the app.
    router.push("/auth");
  };

  const resetPassword = async (email: string) => {
    // Same as signInWithEmail - sends OTP for password reset
    const res = await fetch(getApiUrl("/api/auth/email/send"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, reset: true }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Failed to send reset code");
    }
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    // This route is behind requireUser. In the WebView the httpOnly cookie the
    // web app relies on is never attached, so the request must carry the bearer
    // token — without it every change failed with a bare 401.
    let token = await getValidAccessToken();
    const sendChange = (bearer: string) =>
      fetch(getApiUrl("/api/auth/password/change"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ currentPassword, newPassword }),
      });

    let res = await sendChange(token);
    let data = (await res.json().catch(() => ({}))) as {
      error?: string; code?: string; accessToken?: string; refreshToken?: string;
    };
    // A wrong current password also answers 401, but it carries a `code`; only
    // an uncoded 401 means the session token expired, and only that is worth a
    // refresh + replay (a replay of a wrong password would burn the rate limit).
    if (res.status === 401 && !data.code) {
      const fresh = await refreshAccessToken();
      if (fresh) {
        token = fresh;
        res = await sendChange(token);
        data = (await res.json().catch(() => ({}))) as typeof data;
      }
    }
    if (!res.ok) {
      const err = new Error(data.error || "Couldn't change password") as Error & { code?: string };
      if (data.code === "wrong_password" || res.status === 401) err.code = "auth/wrong-password";
      throw err;
    }
    // Changing the password bumps the account's token version and revokes
    // every older session; this response carries the replacement pair for the
    // device that made the change. The WebView must store it, or the next API
    // call is rejected as an old session.
    if (data.accessToken) saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken });
    // The backup is wrapped with the password, so a new password means the
    // stored blob has to be re-wrapped before the old one stops working.
    setSessionPassword(newPassword);
    if (user?.uid) void syncChatKeyBackup(user.uid);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        needsOnboarding,
        signInWithEmail,
        verifyEmailOTP,
        signInWithPassword,
        resetPasswordWithOtp,
        signInWithGoogle,
        signOut: signOutUser,
        resetPassword,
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
              <span className="text-[10px] text-white/50">{tc("justNow")}</span>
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