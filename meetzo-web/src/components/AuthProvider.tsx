"use client";

import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import Image from "next/image";
import { useRouter } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAppStore } from "@/lib/store";
import { type UserProfile } from "@/types/profile";
import type { Match } from "@/types";

import { getProfile, getMatches, subscribeToMatches, updateProfile as updateProfileDb, subscribeToProfile, migrateBase64Photos, decodeLegacyMessageContent, consumePendingReferral, reportClientError, setProfileCacheSession } from "@/lib/database";
import { setSessionPassword, restoreLegacyChatKey } from "@/lib/keyBackup";
import { loadPendingProfile, clearPendingProfile } from "@/lib/profileBackup";
import { registerForPushNotifications, resetPushRegistration, unregisterForPushNotifications } from "@/lib/push";
import { connectSocket, disconnectSocket, getChatSocket, resumeSocket, suspendSocket } from "@/lib/socket";
import { startChatOutboxDelivery } from "@/lib/chatOutboxDelivery";
import { playSound } from "@/lib/sound";
import { formatMessagePreview } from "@/lib/messagePreview";
import { getApiUrl } from "@/lib/api";
import { hasPendingLogout, markPendingLogout, clearPendingLogout } from "@/lib/pendingLogout";

/** Do not resume a cookie session after an offline logout. */
async function finishPendingLogout(signal?: AbortSignal): Promise<boolean> {
  if (!hasPendingLogout()) return true;
  try {
    const response = await fetch(getApiUrl("/api/auth/signout"), {
      method: "POST",
      credentials: "include",
      signal: signal ?? AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    clearPendingLogout();
    return true;
  } catch { return false; }
}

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
  emailVerified?: boolean;
  provider?: "email" | "google";
  hasPassword?: boolean;
  providerData?: Array<{ providerId: string }>;
  createdAt?: string;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

export interface PendingDeletionChallenge {
  reactivationToken: string;
  supportToken?: string;
  deletionRequestedAt?: string;
  deletionScheduledAt?: string;
  daysRemaining?: number;
  email?: string;
}

export class AccountPendingDeletionError extends Error {
  challenge: PendingDeletionChallenge;
  constructor(message: string, challenge: PendingDeletionChallenge) {
    super(message);
    this.name = "AccountPendingDeletionError";
    this.challenge = challenge;
  }
}

/** Outcome of a password sign-in. `twoFactorRequired` means the server held
 *  the session back and wants a TOTP/backup code via verifyTwoFactorLogin. */
export type PasswordSignInResult =
  | { status: "authenticated" }
  | { status: "twoFactorRequired"; challenge: string; expiresInSeconds: number }
  | ({ status: "reactivationRequired" } & PendingDeletionChallenge);

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  needsOnboarding: boolean;
  signInWithEmail: (email: string) => Promise<void>;
  verifyEmailOTP: (email: string, code: string, password?: string, fullName?: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<PasswordSignInResult>;
  verifyTwoFactorLogin: (challenge: string, code: string) => Promise<void>;
  reactivateAccount: (reactivationToken: string) => Promise<void>;
  resetPasswordWithOtp: (email: string, code: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

const AuthContext = createContext<AuthContextType | null>(null);

/** True when the cached bearer JWT is expired (or within a minute of it), or
 *  cannot be decoded at all — in which case it must not be trusted. */
function tokenExpiringSoon(token: string): boolean {
  try {
    const part = token.split(".")[1];
    if (!part) return true;
    const payload = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    const exp = Number(payload?.exp);
    return !Number.isFinite(exp) || exp * 1000 < Date.now() + 60_000;
  } catch {
    return true;
  }
}

function loadUserProfileImpl(uid: string, isMountedRef: React.MutableRefObject<boolean>, locale: string, setProfile: (p: UserProfile) => void, setMatches: (m: Match[]) => void, setNeedsOnboarding: (b: boolean) => void, setAuthenticated: (b: boolean) => void): Promise<void> {
  setProfileCacheSession(uid);
  return (async () => {
    try {
      const existing = await getProfile(uid);
      if (!existing) return;
      setProfile(existing);
      if (!isMountedRef.current) return;
      // An invite link drops a code into storage; apply it now that the
      // account exists instead of waiting for a manual tap nobody makes.
      void consumePendingReferral(uid);

      // Read legacy recovery data only; current chat messages are plaintext.
      await restoreLegacyChatKey(uid);
      if (/^[a-z]{2}$/.test(locale) && existing.locale !== locale) {
        updateProfileDb(uid, { locale }).catch(() => {});
      }
      void registerForPushNotifications(uid).catch(() => {});
      if (existing.photos && existing.photos.some((p) => typeof p === "string" && p.startsWith("data:"))) {
        void migrateBase64Photos(uid, existing.photos).then((migrated) => {
          if (migrated !== existing.photos) {
            setProfile({ ...existing, photos: migrated });
            updateProfileDb(uid, { photos: migrated }).catch(() => {});
          }
        });
      }
      const pending = loadPendingProfile(uid);
      let currentProfile = existing;
      if (pending) {
        const needsSetup = !currentProfile.fullName || !currentProfile.age || !currentProfile.gender || !currentProfile.location || (currentProfile.photos?.length ?? 0) === 0 || !currentProfile.languages || currentProfile.languages.length === 0;
        if (needsSetup) {
          currentProfile = { ...currentProfile, ...pending };
          setProfile(currentProfile);
          updateProfileDb(uid, pending).then(() => clearPendingProfile(uid)).catch(() => {});
        } else {
          clearPendingProfile(uid);
        }
      }
      const needsProfileSetup = !currentProfile.fullName || !currentProfile.age || !currentProfile.gender || !currentProfile.location || (currentProfile.photos?.length ?? 0) === 0 || !currentProfile.languages || currentProfile.languages.length === 0;
      if (isMountedRef.current) setNeedsOnboarding(needsProfileSetup);

      const initialMatches = await getMatches(uid);
      if (!isMountedRef.current) return;
      setMatches(initialMatches);

      const unsubscribeMatches = subscribeToMatches(uid, (newMatches) => {
        if (isMountedRef.current) setMatches(newMatches);
      });

      if (matchesPollRef.current) clearInterval(matchesPollRef.current);
      matchesPollRef.current = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        void getMatches(uid).then(setMatches).catch(() => {});
      }, 60_000);

      const unsubscribeProfile = subscribeToProfile(uid, (freshProfile) => {
        if (freshProfile && isMountedRef.current) {
          setProfile(freshProfile);
          setNeedsOnboarding(!freshProfile.fullName || !freshProfile.age || !freshProfile.gender || !freshProfile.location || (freshProfile.photos?.length ?? 0) === 0 || !freshProfile.languages || freshProfile.languages.length === 0);
        }
      });

      // Unsubscribe listeners from a previous bootstrap before replacing the
      // registry, so re-logins don't stack duplicate handlers. (The match
      // poll above is already replaced by the clearInterval at its own site.)
      if (typeof window !== "undefined") {
        const previous = (window as unknown as { __meetzoUnsubscribe?: { unsubscribeMatches?: () => void; unsubscribeProfile?: () => void } }).__meetzoUnsubscribe;
        try { previous?.unsubscribeMatches?.(); } catch { /* best effort */ }
        try { previous?.unsubscribeProfile?.(); } catch { /* best effort */ }
      }
      (window as unknown as { __meetzoUnsubscribe?: unknown }).__meetzoUnsubscribe = { unsubscribeMatches, unsubscribeProfile };
      setAuthenticated(true);
    } catch (err) {
      console.error("loadUserProfileImpl error:", err);
    }
  })();
}

const matchesPollRef = { current: null as ReturnType<typeof setInterval> | null };

/** Stops the match poll and every realtime subscription registered by this
 *  provider. Called on sign-out and before a re-bootstrap so a signed-out
 *  session can never keep polling /api/matches with a dead bearer, and so a
 *  re-login doesn't stack duplicate listeners. */
function clearMeetzoRealtime(): void {
  setProfileCacheSession(null);
  if (matchesPollRef.current) {
    clearInterval(matchesPollRef.current);
    matchesPollRef.current = null;
  }
  if (typeof window === "undefined") return;
  const win = window as unknown as { __meetzoUnsubscribe?: { unsubscribeMatches?: () => void; unsubscribeProfile?: () => void } };
  const unsub = win.__meetzoUnsubscribe;
  if (unsub) {
    try { unsub.unsubscribeMatches?.(); } catch { /* best effort */ }
    try { unsub.unsubscribeProfile?.(); } catch { /* best effort */ }
    win.__meetzoUnsubscribe = undefined;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const locale = useLocale();
  const tc = useTranslations("common");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [inAppToast, setInAppToast] = useState<InAppNotification | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const senderNamesRef = useRef(new Map<string, string>());
  const { profile: storeProfile, setProfile, updateProfile: updateStoreProfile, setAuthenticated, setMatches, reset } = useAppStore();
  const isMountedRef = useRef(true);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string> => {
    if (!forceRefresh) {
      const cached = useAppStore.getState().idToken;
      // Refresh when the cached bearer is expired or within a minute of it;
      // an unparseable token is treated as expired rather than trusted forever.
      if (cached && !tokenExpiringSoon(cached)) return cached;
    }
    try {
      const res = await fetch(getApiUrl("/api/auth/token"), { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        if (data.accessToken) {
          useAppStore.getState().setIdToken(data.accessToken);
          return data.accessToken;
        }
      } else if (res.status === 401) {
        // The refresh cookie was rejected: ended elsewhere or expired. Tell the
        // provider rather than letting every screen fail with a bare 401.
        window.dispatchEvent(new CustomEvent("meetzo:auth-expired"));
      }
    } catch {}
    return useAppStore.getState().idToken || "";
  }, []);

  const wrapUser = useCallback((u: { uid: string; email?: string; provider?: string; name?: string; displayName?: string; hasPassword?: boolean }): AuthUser => ({
    ...u,
    email: u.email || "",
    displayName: u.displayName || u.name || u.email?.split("@")[0] || "User",
    provider: (u.provider === "google" ? "google" : "email") as "email" | "google",
    providerData: [{ providerId: u.provider === "google" ? "google.com" : "password" }],
    emailVerified: true,
    createdAt: new Date().toISOString(),
    getIdToken,
  }), [getIdToken]);

  // Update needsOnboarding when profile changes (aligned with server isProfileSetupComplete)
  useEffect(() => {
    if (storeProfile) {
      const cleanName = (storeProfile.fullName || "").trim();
      const hasCore = Boolean(
        cleanName &&
        cleanName.toLowerCase() !== "new user" &&
        typeof storeProfile.age === "number" &&
        storeProfile.age >= 18 &&
        storeProfile.gender &&
        String(storeProfile.location || "").trim() &&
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

  // Global chat socket
  useEffect(() => {
    if (!user) {
      disconnectSocket();
      return;
    }
    const userUid = user.uid;
    const getIdToken = async () => {
      const res = await fetch(getApiUrl("/api/auth/token"), { credentials: "include" });
      if (!res.ok) return "";
      const data = await res.json();
      return data.accessToken || "";
    };
    connectSocket(userUid, getIdToken);
    const stopOutbox = startChatOutboxDelivery(userUid, (row) => {
      useAppStore.setState((state) => {
        if (state.profile && state.profile.uid !== userUid) return state;
        const timestamp = new Date().toISOString();
        const matches = state.matches.map((match) => match.id === row.matchId
          ? { ...match, lastMessage: formatMessagePreview(row.content) || "Sent a message", lastMessageAt: timestamp }
          : match);
        matches.sort((a, b) => (Date.parse(b.lastMessageAt || "") || 0) - (Date.parse(a.lastMessageAt || "") || 0));
        return { matches };
      });
    });

    const suspend = () => suspendSocket();
    const resume = () => resumeSocket(userUid, getIdToken);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    document.addEventListener("freeze", suspend);
    document.addEventListener("resume", resume);

    return () => {
      stopOutbox();
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("freeze", suspend);
      document.removeEventListener("resume", resume);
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

      const decoded = await decodeLegacyMessageContent(data.content || "", user.uid);
      const preview = formatMessagePreview(decoded.content) || "Sent a message";
      if (decoded.legacyEncrypted && decoded.recovered && data.senderUid === user.uid && data.id) {
        socket.migrateLegacyMessages(data.matchId, [{ id: data.id, content: decoded.content }]);
      }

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

  // Online heartbeat. Presence is reported by writing last_seen_at, which makes
  // this the single biggest source of API traffic: at one beat per 30 s per tab
  // it out-of-ranks every real profile edit, and /api/profile was answering
  // ~1.2k requests an hour for a user population of a handful. Three changes,
  // none visible to anyone: a backgrounded tab is not proof somebody is here,
  // so it stops beating and reports again the moment it is shown; the interval
  // stretches to 45 s, still twice inside the 90 s ONLINE_GRACE_MS window; and
  // the per-uid marker in localStorage lets one beat stand for every tab of the
  // same account instead of N.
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

  // The locale is read through a ref so switching language does not re-run the
  // session bootstrap below. Each rerun started a second match poll and
  // replaced `window.__meetzoUnsubscribe` without calling the previous
  // unsubscribers, leaking listeners for the life of the tab.
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  // Session management
  useEffect(() => {
    isMountedRef.current = true;
    setProfileCacheSession(null);
    const authController = new AbortController();
    const authTimeout = window.setTimeout(() => {
      authController.abort();
      if (isMountedRef.current) setLoading(false);
    }, 10_000);

    const initAuth = async () => {
      try {
        if (!(await finishPendingLogout(authController.signal))) return;
        const res = await fetch(getApiUrl("/api/auth/me"), {
          credentials: "include",
          signal: authController.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data.user) {
            setUser(wrapUser(data.user));
            await loadUserProfileImpl(data.user.uid, isMountedRef, localeRef.current, setProfile, setMatches, setNeedsOnboarding, setAuthenticated);
            return;
          }
        }
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          setUser(null);
          setAuthenticated(false);
        }
      } catch {
        // A missing or unreachable API must not leave every route behind the
        // auth bootstrap spinner indefinitely.
      } finally {
        window.clearTimeout(authTimeout);
        if (isMountedRef.current) setLoading(false);
      }
    };

    void initAuth();

    return () => {
      isMountedRef.current = false;
      window.clearTimeout(authTimeout);
      authController.abort();
      clearMeetzoRealtime();
    };
  }, [setAuthenticated, setMatches, setProfile, wrapUser]);

  // Auth methods
  const signInWithEmail = async (email: string) => {
    if (!(await finishPendingLogout())) throw new Error("Please reconnect to complete sign-out before signing in.");
    const res = await fetch(getApiUrl("/api/auth/email/send"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Failed to send code");
    }
  };

  const verifyEmailOTP = async (email: string, code: string, password?: string, fullName?: string) => {
    if (!(await finishPendingLogout())) throw new Error("Please reconnect to complete sign-out before signing in.");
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
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data?.requiresSupport && typeof data.supportToken === "string") {
        throw new AccountPendingDeletionError(data.error || "Support is required.", {
          reactivationToken: "", supportToken: data.supportToken, deletionScheduledAt: data.deletionScheduledAt,
        });
      }
      if (data?.requiresReactivation && typeof data.reactivationToken === "string") {
        throw new AccountPendingDeletionError(data.error || "Account is pending deletion.", {
          reactivationToken: data.reactivationToken,
          deletionRequestedAt: data.deletionRequestedAt,
          deletionScheduledAt: data.deletionScheduledAt,
          daysRemaining: typeof data.daysRemaining === "number" ? data.daysRemaining : undefined,
          email: typeof data.email === "string" ? data.email : undefined,
        });
      }
      throw new Error(data.error || "Verification failed");
    }
    // Kept in memory only for read-only recovery of old encrypted chat history.
    if (password) setSessionPassword(password);
    if (data.user) {
      setUser(wrapUser(data.user));
      setAuthenticated(true);
      await loadUserProfileImpl(data.user.uid, isMountedRef, locale, setProfile, setMatches, setNeedsOnboarding, setAuthenticated);
    }
  };

  const completeLoginSession = async (data: { user?: Record<string, unknown> }) => {
    if (data.user) {
      const user = wrapUser(data.user as { uid: string; email?: string; name?: string; picture?: string; provider?: string; emailVerified?: boolean; hasPassword?: boolean; createdAt?: string });
      setUser(user);
      setAuthenticated(true);
      await loadUserProfileImpl(user.uid, isMountedRef, locale, setProfile, setMatches, setNeedsOnboarding, setAuthenticated);
    }
  };

  const signInWithPassword = async (email: string, password: string): Promise<PasswordSignInResult> => {
    if (!(await finishPendingLogout())) throw new Error("Please reconnect to complete sign-out before signing in.");
    // Kept in memory only while attempting to restore an old chat key backup.
    // It is never stored or sent to the Meetzo API.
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
      if (data?.requiresSupport && typeof data.supportToken === "string") {
        return { status: "reactivationRequired", reactivationToken: "", supportToken: data.supportToken,
          deletionScheduledAt: data.deletionScheduledAt };
      }
      if (data?.requiresReactivation && typeof data.reactivationToken === "string") {
        return {
          status: "reactivationRequired",
          reactivationToken: data.reactivationToken,
          deletionRequestedAt: data.deletionRequestedAt,
          deletionScheduledAt: data.deletionScheduledAt,
          daysRemaining: typeof data.daysRemaining === "number" ? data.daysRemaining : undefined,
          email: typeof data.email === "string" ? data.email : undefined,
        };
      }
      throw new Error(data.error || "Invalid email or password.");
    }
    if (data?.twoFactorRequired && typeof data.challenge === "string") {
      // 2FA is enabled: keep the password in memory (it never reaches storage)
      // and return control so the UI can collect the code before a session
      // exists. No session, cookie or token is issued at this step.
      return {
        status: "twoFactorRequired",
        challenge: data.challenge,
        expiresInSeconds: typeof data.expiresInSeconds === "number" ? data.expiresInSeconds : 300,
      };
    }
    await completeLoginSession(data);
    return { status: "authenticated" };
  };

  const verifyTwoFactorLogin = async (challenge: string, code: string) => {
    if (!(await finishPendingLogout())) throw new Error("Please reconnect to complete sign-out before signing in.");
    const res = await fetch(getApiUrl("/api/auth/2fa/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challenge, code }),
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data?.requiresSupport && typeof data.supportToken === "string") {
        throw new AccountPendingDeletionError(data.error || "Support is required.", {
          reactivationToken: "", supportToken: data.supportToken, deletionScheduledAt: data.deletionScheduledAt,
        });
      }
      if (data?.requiresReactivation && typeof data.reactivationToken === "string") {
        throw new AccountPendingDeletionError(data.error || "Account is pending deletion.", {
          reactivationToken: data.reactivationToken,
          deletionRequestedAt: data.deletionRequestedAt,
          deletionScheduledAt: data.deletionScheduledAt,
          daysRemaining: typeof data.daysRemaining === "number" ? data.daysRemaining : undefined,
          email: typeof data.email === "string" ? data.email : undefined,
        });
      }
      throw new Error(data.error || "Invalid authentication code.");
    }
    await completeLoginSession(data);
  };

  const reactivateAccount = async (reactivationToken: string) => {
    if (!(await finishPendingLogout())) throw new Error("Please reconnect to complete sign-out before signing in.");
    const res = await fetch(getApiUrl("/api/account/reactivate"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reactivationToken }),
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Unable to reactivate account.");
    }
    await completeLoginSession(data);
  };

  const resetPasswordWithOtp = async (email: string, code: string, password: string) => {
    if (!(await finishPendingLogout())) throw new Error("Please reconnect to complete sign-out before signing in.");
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
    if (data.user) {
      setUser(wrapUser(data.user));
      setAuthenticated(true);
      await loadUserProfileImpl(data.user.uid, isMountedRef, locale, setProfile, setMatches, setNeedsOnboarding, setAuthenticated);
    }
  };

  const signInWithGoogle = async () => {
    if (!(await finishPendingLogout())) return;
    const authUrl = `${getApiUrl("/api/auth/google")}`;
    window.location.href = authUrl;
  };

  const signOutUser = async () => {
    markPendingLogout();
    clearMeetzoRealtime();
    if (user?.uid) {
      await unregisterForPushNotifications(user.uid).catch(() => {});
    }
    // Do not let an unreachable API keep the person signed in after they asked
    // to leave; local state is cleared either way.
    await finishPendingLogout();
    resetPushRegistration();
    // The password is only useful while the session that supplied it is alive.
    setSessionPassword(null);
    reset();
    setUser(null);
    setAuthenticated(false);
    // The next-intl router already prepends the active locale; passing
    // `/${locale}/welcome` here produced /en/en/welcome, which 404s.
    router.push("/welcome");
  };

  const resetPassword = async (email: string) => {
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
    const res = await fetch(getApiUrl("/api/auth/password/change"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; accessToken?: string | null; refreshToken?: string | null };
    if (!res.ok) {
      const err = new Error(data.error || "Couldn't change password") as Error & { code?: string };
      if (data.code === "wrong_password" || res.status === 401) err.code = "auth/wrong-password";
      throw err;
    }
    // The password change bumped the account's token version and revoked
    // every session minted before it — including the bearer cached in the
    // store. This response carries the replacement pair for this device;
    // keeping the stale token in the store would fail every Bearer call
    // until the next full page load.
    if (data.accessToken) useAppStore.getState().setIdToken(data.accessToken);
    // Kept in memory only for best-effort restoration of legacy chat history.
    setSessionPassword(newPassword);
  };

  // A rejected session must land on sign-in, not leave a signed-out-looking
  // shell where every request answers 401.
  useEffect(() => {
    const onAuthExpired = () => {
      markPendingLogout();
      clearMeetzoRealtime();
      void finishPendingLogout();
      setSessionPassword(null);
      reset();
      setUser(null);
      setAuthenticated(false);
      router.replace("/auth");
    };
    window.addEventListener("meetzo:auth-expired", onAuthExpired);
    return () => window.removeEventListener("meetzo:auth-expired", onAuthExpired);
  }, [reset, router, setAuthenticated]);

  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      const msg = event.error instanceof Error ? event.error.message : event.message;
      if (!msg) return;
      reportClientError({
        message: msg,
        stack: event.error instanceof Error ? event.error.stack : undefined,
        screen: typeof window !== "undefined" ? window.location.pathname : undefined,
        level: "error",
        context: { filename: event.filename, lineno: event.lineno, colno: event.colno },
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg = reason instanceof Error ? reason.message : String(reason || "Unhandled rejection");
      if (!msg || msg.includes("AbortError")) return;
      reportClientError({
        message: msg,
        stack: reason instanceof Error ? reason.stack : undefined,
        screen: typeof window !== "undefined" ? window.location.pathname : undefined,
        level: "error",
        context: { type: "unhandledrejection" },
      });
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        needsOnboarding,
        signInWithEmail,
        verifyEmailOTP,
        signInWithPassword,
        verifyTwoFactorLogin,
        reactivateAccount,
        resetPasswordWithOtp,
        signInWithGoogle,
        signOut: signOutUser,
        resetPassword,
        changePassword,
        getIdToken,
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
          style={{ top: "max(16px, calc(env(safe-area-inset-top, 0px) + 10px))" }}
          className="fixed left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-24px)] max-w-md bg-zinc-900/95 text-white backdrop-blur-xl shadow-[0_14px_36px_rgba(0,0,0,0.34)] ring-1 ring-white/10 rounded-2xl px-3.5 py-3 flex items-center gap-3 cursor-pointer transition-all hover:scale-[1.01] active:scale-[0.98]"
        >
          <div className="relative h-10 w-10 rounded-xl overflow-hidden bg-white shrink-0 shadow-sm">
            <Image src="/logo.png?v=2" alt="Meetzo" fill sizes="40px" unoptimized className="object-contain p-0.5" priority />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-bold text-white tracking-wide">{inAppToast.senderName || "Meetzo"}</p>
              <span className="shrink-0 text-[10px] font-medium text-white/55">{tc("justNow")}</span>
            </div>
            <p className="text-[13px] text-white/85 truncate font-medium mt-0.5">{inAppToast.preview}</p>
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
