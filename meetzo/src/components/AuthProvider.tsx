"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase, type User, type Session } from "@/lib/supabase";
import { useAppStore } from "@/lib/store";
import { createDefaultProfile } from "@/types/profile";
import { generateKeyPair, storePrivateKey } from "@/lib/crypto";
import { getProfile, createProfile } from "@/lib/database";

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
    supabase.auth.getSession().then(({ data: { session } }) => {
      handleSession(session);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      handleSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleSession = async (session: Session | null) => {
    const currentUser = session?.user || null;
    setUser(currentUser);
    setAuthenticated(!!currentUser);

    if (currentUser) {
      let profile = await getProfile(currentUser.id);
      if (!profile) {
        const keyPair = await generateKeyPair();
        const newProfile = createDefaultProfile(
          currentUser.id,
          currentUser.email || null,
          currentUser.user_metadata?.full_name || currentUser.user_metadata?.name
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
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };

  const signUp = async (email: string, password: string, name: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name } },
    });
    if (error) throw error;
    const keyPair = await generateKeyPair();
    storePrivateKey(keyPair.privateKey);
  };

  const signInWithGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}` },
    });
    if (error) throw error;
  };

  const signOutUser = async () => {
    await supabase.auth.signOut();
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
