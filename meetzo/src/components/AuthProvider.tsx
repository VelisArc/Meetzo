"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { auth, isFirebaseConfigured, signInWithEmailAndPassword, createUserWithEmailAndPassword, firebaseSignOut, signInWithPopup, googleProvider, updateProfile, type User } from "@/lib/firebase";
import { useAppStore } from "@/lib/store";
import { createDefaultProfile } from "@/types/profile";
import { generateKeyPair, storePrivateKey } from "@/lib/crypto";
import { getProfile, createProfile, getMatches, subscribeToMatches } from "@/lib/database";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { setProfile, setAuthenticated, setMatches, reset } = useAppStore();
  const pendingSignUpName = useRef<string | null>(null);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    let unsubscribeMatches: (() => void) | null = null;

    const unsubscribe = auth.onAuthStateChanged(async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthenticated(!!firebaseUser);

      if (unsubscribeMatches) {
        unsubscribeMatches();
        unsubscribeMatches = null;
      }

      if (firebaseUser) {
        try {
          let profile = await getProfile(firebaseUser.uid);
          if (!profile) {
            const keyPair = await generateKeyPair();
            const displayName = pendingSignUpName.current || firebaseUser.displayName;
            const newProfile = createDefaultProfile(
              firebaseUser.uid,
              firebaseUser.email,
              displayName
            );
            newProfile.publicKey = keyPair.publicKey;
            await createProfile(newProfile);
            storePrivateKey(keyPair.privateKey);
            pendingSignUpName.current = null;
            profile = newProfile;
          }
          setProfile(profile);

          const initialMatches = await getMatches(firebaseUser.uid);
          setMatches(initialMatches);
          unsubscribeMatches = subscribeToMatches(firebaseUser.uid, (matches) => {
            setMatches(matches);
          });
        } catch (err) {
          console.error("Auth state initialization error:", err);
          setProfile(null);
          setMatches([]);
        }
      } else {
        setProfile(null);
        setMatches([]);
      }

      setLoading(false);
    });

    return () => {
      unsubscribe();
      if (unsubscribeMatches) unsubscribeMatches();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    if (!auth) throw new Error("Auth not configured");
    await signInWithEmailAndPassword(auth, email, password);
  };

  const signUp = async (email: string, password: string, name: string) => {
    if (!auth) throw new Error("Auth not configured");
    pendingSignUpName.current = name;
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
  };

  const signInWithGoogle = async () => {
    if (!auth || !googleProvider) throw new Error("Auth not configured");
    await signInWithPopup(auth, googleProvider);
  };

  const signOutUser = async () => {
    if (!auth) return;
    await firebaseSignOut(auth);
    reset();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signIn,
        signUp,
        signInWithGoogle,
        signOut: signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
