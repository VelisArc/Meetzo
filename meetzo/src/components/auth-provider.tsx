"use client";

import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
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
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
  updateUserProfile: (changes: Partial<UserProfile>) => Promise<UserProfile | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function persistProfileToServer(uid: string, profile: UserProfile) {
  await fetch("/api/account/profile", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      uid,
      changes: toPersistedProfile(profile),
    }),
  });
}

async function readProfile(currentUser: User) {
  const defaultProfile = createDefaultProfile(currentUser);
  let profileData: Partial<UserProfile> = defaultProfile;

  if (db) {
    try {
      const profileRef = doc(db, "users", currentUser.uid);
      const snapshot = await getDoc(profileRef);

      if (!snapshot.exists()) {
        await setDoc(profileRef, toPersistedProfile(defaultProfile), { merge: true });
      } else {
        profileData = snapshot.data() as Partial<UserProfile>;
      }
    } catch {
      profileData = defaultProfile;
    }
  }

  let serverPatch: Partial<UserProfile> = {};

  try {
    const response = await fetch(`/api/account/state?uid=${encodeURIComponent(currentUser.uid)}`);

    if (response.ok) {
      const data = (await response.json()) as { patch?: Partial<UserProfile> };
      serverPatch = data.patch ?? {};
    }
  } catch {
    serverPatch = {};
  }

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

    try {
      await persistProfileToServer(user.uid, mergedProfile);
    } catch {
      // Keep the current session usable even if the server patch write fails.
    }

    if (db) {
      try {
        const profileRef = doc(db, "users", user.uid);
        await setDoc(profileRef, toPersistedProfile(mergedProfile), { merge: true });
      } catch {
        // Keep the signed-in session usable even if Firestore is not ready yet.
      }
    }

    setProfile(mergedProfile);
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

    try {
      await persistProfileToServer(credentials.user.uid, nextProfile);
    } catch {
      // Authentication should still succeed even if the server patch write is temporarily unavailable.
    }

    if (db) {
      try {
        await setDoc(doc(db, "users", credentials.user.uid), toPersistedProfile(nextProfile), { merge: true });
      } catch {
        // Authentication should still succeed even if profile persistence is temporarily unavailable.
      }
    }

    setUser(credentials.user);
    setProfile(nextProfile);
  }

  async function signIn(input: SignInInput) {
    if (!auth) {
      throw new Error("Firebase auth is not configured yet.");
    }

    await signInWithEmailAndPassword(auth, input.email, input.password);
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
