"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { auth, isFirebaseConfigured, signInWithEmailAndPassword, createUserWithEmailAndPassword, firebaseSignOut, signInWithPopup, googleProvider, updateProfile, type User } from "@/lib/firebase";
import { useAppStore } from "@/lib/store";
import { createDefaultProfile } from "@/types/profile";
import { generateKeyPair, storePrivateKey } from "@/lib/crypto";
import { getProfile, createProfile } from "@/lib/database";
import { supabase } from "@/lib/supabase";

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
  const { setProfile, setAuthenticated, reset } = useAppStore();

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = auth.onAuthStateChanged(async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthenticated(!!firebaseUser);

      if (firebaseUser) {
        let profile = await getProfile(firebaseUser.uid);
        if (!profile) {
          const keyPair = await generateKeyPair();
          const newProfile = createDefaultProfile(
            firebaseUser.uid,
            firebaseUser.email,
            firebaseUser.displayName
          );
          newProfile.publicKey = keyPair.publicKey;
          await createProfile(newProfile);
          storePrivateKey(keyPair.privateKey);
          profile = newProfile;
        }
        setProfile(profile);
      } else {
        setProfile(null);
      }

      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    if (!auth) throw new Error("Auth not configured");
    await signInWithEmailAndPassword(auth, email, password);
  };

  const signUp = async (email: string, password: string, name: string) => {
    if (!auth) throw new Error("Auth not configured");
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    const keyPair = await generateKeyPair();
    storePrivateKey(keyPair.privateKey);
  };

  const signInWithGoogle = async () => {
    if (!auth) throw new Error("Auth not configured");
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
