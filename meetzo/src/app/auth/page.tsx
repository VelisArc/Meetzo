"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { createProfile } from "@/lib/database";
import { LogIn, UserPlus, Heart, Sparkles, Flame } from "lucide-react";

export default function AuthPage() {
  const router = useRouter();
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (!auth) throw new Error("Firebase Auth is not initialized.");

      if (isLogin) {
        await signInWithEmailAndPassword(auth, email, password);
        router.push("/");
      } else {
        const { user } = await createUserWithEmailAndPassword(auth, email, password);
        await createProfile({
          uid: user.uid,
          fullName,
          email,
          photos: [],
          gender: "prefer_not_to_say",
          lookingFor: "everyone",
          bio: "",
          likes: [],
          matches: [],
          createdAt: new Date().toISOString(),
        });
        router.push("/profile");
      }
    } catch (err: any) {
      setError(err.message.replace("Firebase: ", ""));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center p-4 hero-gradient-bg relative overflow-hidden w-full">
      {/* Decorative Background Elements */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary-400/20 rounded-full blur-3xl mix-blend-multiply animate-float" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-accent-400/20 rounded-full blur-3xl mix-blend-multiply animate-float" style={{ animationDelay: "2s" }} />

      <div className="w-full max-w-md premium-glass rounded-3xl p-8 md:p-10 z-10">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-primary shadow-lg shadow-primary-500/20">
            <Heart size={32} className="text-white" fill="currentColor" />
          </div>
          <h1 className="text-3xl font-black text-gray-900 tracking-tight">Meetzo</h1>
          <p className="mt-2 text-sm text-gray-500 font-medium">Find your perfect match today</p>
        </div>

        {error && (
          <div className="mb-6 rounded-xl bg-red-50 p-4 text-sm font-medium text-red-600 border border-red-100 flex items-start gap-2">
            <Sparkles size={16} className="mt-0.5 shrink-0" />
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleAuth} className="space-y-4">
          {!isLogin && (
            <div>
              <label className="mb-1.5 block text-xs font-bold text-gray-700 uppercase tracking-wider">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl bg-white px-4 py-3 text-sm text-gray-900 border border-gray-200 transition-all"
                placeholder="John Doe"
              />
            </div>
          )}
          
          <div>
            <label className="mb-1.5 block text-xs font-bold text-gray-700 uppercase tracking-wider">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl bg-white px-4 py-3 text-sm text-gray-900 border border-gray-200 transition-all"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-gray-700 uppercase tracking-wider">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl bg-white px-4 py-3 text-sm text-gray-900 border border-gray-200 transition-all"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary py-3.5 text-sm font-bold text-white shadow-lg shadow-primary-500/25 transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-70 disabled:pointer-events-none"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <Flame size={18} className="animate-pulse" /> Processing...
              </span>
            ) : isLogin ? (
              <>
                <LogIn size={18} /> Sign In
              </>
            ) : (
              <>
                <UserPlus size={18} /> Create Account
              </>
            )}
          </button>
        </form>

        <div className="mt-8 text-center">
          <button
            type="button"
            onClick={() => setIsLogin(!isLogin)}
            className="text-sm font-semibold text-primary-600 hover:text-primary-700 transition-colors"
          >
            {isLogin ? "Don't have an account? Sign up" : "Already have an account? Sign in"}
          </button>
        </div>
      </div>
    </div>
  );
}
