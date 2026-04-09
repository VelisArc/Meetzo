"use client";

import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from "react";

import { auth, db, isFirebaseConfigured } from "@/lib/firebase";
import { createDefaultProfile, normalizeProfile, toPersistedProfile, type UserProfile } from "@/types/profile";

type RegisterInput = {
  email: string;
  password: string;
  fullName: string;
};

type SignInInput = {
  email: string;
  password: string;
};

type AuthContextValue = {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isConfigured: boolean;
  register: (input: RegisterInput) => Promise<void>;
  signIn: (input: SignInInput) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
  updateUserProfile: (changes: Partial<UserProfile>) => Promise<UserProfile | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const profileNetworkTimeoutMs = 4500;

function createTimeoutError(label: string) {
  return new Error(`${label} timed out.`);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string) {
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => reject(createTimeoutError(label)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

async function persistProfileToServer(uid: string, profile: UserProfile) {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), profileNetworkTimeoutMs);

  let response: Response;

  try {
    response = await fetch("/api/account/profile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({
        uid,
        changes: toPersistedProfile(profile),
      }),
    });
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!response.ok) {
    throw new Error("Profile patch could not be saved.");
  }
}

async function readFirestoreProfile(currentUser: User, defaultProfile: UserProfile) {
  if (!db) {
    return defaultProfile;
  }

  try {
    const profileRef = doc(db, "users", currentUser.uid);
    const snapshot = await withTimeout(getDoc(profileRef), profileNetworkTimeoutMs, "Firestore profile read");

    if (!snapshot.exists()) {
      void withTimeout(
        setDoc(profileRef, toPersistedProfile(defaultProfile), { merge: true }),
        profileNetworkTimeoutMs,
        "Firestore profile seed",
      ).catch(() => undefined);

      return defaultProfile;
    }

    return snapshot.data() as Partial<UserProfile>;
  } catch {
    return defaultProfile;
  }
}

async function readServerProfilePatch(uid: string) {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), profileNetworkTimeoutMs);

  try {
    const response = await fetch(`/api/account/state?uid=${encodeURIComponent(uid)}`, {
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      return {};
    }

    const data = (await response.json()) as { patch?: Partial<UserProfile> };
    return data.patch ?? {};
  } catch {
    return {};
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function readProfile(currentUser: User) {
  const defaultProfile = createDefaultProfile(currentUser);
  const [profileData, serverPatch] = await Promise.all([
    readFirestoreProfile(currentUser, defaultProfile),
    readServerProfilePatch(currentUser.uid),
  ]);

  return normalizeProfile({ ...defaultProfile, ...profileData, ...serverPatch }, currentUser);
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!auth || !isFirebaseConfigured) {
      setLoading(false);
      return;
    }

    let active = true;

    setPersistence(auth, browserLocalPersistence).catch(() => null);

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) {
        return;
      }

      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      setLoading(true);

      try {
        const nextProfile = await readProfile(nextUser);
        if (active) {
          setProfile(nextProfile);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function refreshProfile() {
    if (!user) {
      setProfile(null);
      return null;
    }

    let nextProfile: UserProfile;

    try {
      nextProfile = await readProfile(user);
    } catch {
      nextProfile = createDefaultProfile(user);
    }

    setProfile(nextProfile);
    return nextProfile;
  }

  async function updateUserProfile(changes: Partial<UserProfile>) {
    if (!user) {
      return null;
    }

    const mergedProfile = normalizeProfile(
      {
        ...(profile ?? createDefaultProfile(user)),
        ...changes,
        updatedAt: new Date().toISOString(),
      },
      user,
    );

    setProfile(mergedProfile);

    void persistProfileToServer(user.uid, mergedProfile).catch(() => undefined);

    if (db) {
      const profileRef = doc(db, "users", user.uid);
      void withTimeout(
        setDoc(profileRef, toPersistedProfile(mergedProfile), { merge: true }),
        profileNetworkTimeoutMs,
        "Firestore profile write",
      ).catch(() => undefined);
    }

    return mergedProfile;
  }

  async function register(input: RegisterInput) {
    if (!auth) {
      throw new Error("Firebase auth is not configured yet.");
    }

    const credentials = await createUserWithEmailAndPassword(auth, input.email, input.password);

    if (input.fullName.trim()) {
      await updateProfile(credentials.user, { displayName: input.fullName.trim() });
    }

    const nextProfile = normalizeProfile(
      {
        ...createDefaultProfile(credentials.user),
        fullName: input.fullName.trim(),
      },
      credentials.user,
    );

    setUser(credentials.user);
    setProfile(nextProfile);

    void persistProfileToServer(credentials.user.uid, nextProfile).catch(() => undefined);

    if (db) {
      void withTimeout(
        setDoc(doc(db, "users", credentials.user.uid), toPersistedProfile(nextProfile), { merge: true }),
        profileNetworkTimeoutMs,
        "Firestore registration write",
      ).catch(() => undefined);
    }
  }

  async function signIn(input: SignInInput) {
    if (!auth) {
      throw new Error("Firebase auth is not configured yet.");
    }

    await signInWithEmailAndPassword(auth, input.email, input.password);
  }

  async function resetPassword(email: string) {
    if (!auth) {
      throw new Error("Firebase auth is not configured yet.");
    }

    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  }

  async function signOutUser() {
    if (!auth) {
      return;
    }

    await signOut(auth);
    setUser(null);
    setProfile(null);
  }

  const value: AuthContextValue = {
    user,
    profile,
    loading,
    isConfigured: isFirebaseConfigured,
    register,
    signIn,
    resetPassword,
    signOutUser,
    refreshProfile,
    updateUserProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAppAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAppAuth must be used inside AuthProvider.");
  }

  return context;
}
