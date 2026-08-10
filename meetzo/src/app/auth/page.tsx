"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { createProfile } from "@/lib/database";
import { Mail, Lock, User, Eye, EyeOff, Heart, Shield, Users, MessageCircle } from "lucide-react";

export default function AuthPage() {
  const router = useRouter();
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);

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
        if (!agreed) {
          setError("Please agree to Terms & Conditions");
          setLoading(false);
          return;
        }
        const { user } = await createUserWithEmailAndPassword(auth, email, password);
        await createProfile({
          uid: user.uid,
          fullName,
          email,
          photos: [],
          gender: "prefer_not_to_say",
          lookingFor: "everyone",
          bio: "",
          createdAt: new Date().toISOString(),
        } as any);
        router.push("/profile");
      }
    } catch (err: any) {
      setError(err.message.replace("Firebase: ", ""));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 flex flex-col lg:flex-row">
      {/* Left Branding Panel */}
      <div className="hidden lg:flex lg:w-[45%] xl:w-[50%] relative overflow-hidden shrink-0" style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}>
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 h-64 w-64 bg-white blur-3xl" />
          <div className="absolute bottom-20 right-20 h-80 w-80 bg-white blur-3xl" />
        </div>
        <div className="relative z-10 flex flex-col justify-center items-center h-full px-12 xl:px-16 text-white text-center">
          <img src="/icon.png" alt="" className="h-16 w-16 mb-6" />
          <h2 className="text-3xl xl:text-4xl font-black leading-tight mb-4">
            Find Your<br />Perfect Match
          </h2>
          <p className="text-base text-white/80 mb-10 max-w-sm">
            Join thousands of people finding meaningful connections every day.
          </p>
          <div className="space-y-3">
            {[
              { icon: Users, text: "10,000+ active members" },
              { icon: Shield, text: "Verified & secure profiles" },
              { icon: MessageCircle, text: "End-to-end encrypted chat" },
            ].map((item, i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center bg-white/15">
                  <item.icon size={16} />
                </div>
                <span className="text-white/90 font-medium text-sm">{item.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-12 xl:px-20 overflow-y-auto bg-white">
        <div className="w-full max-w-[400px]">
          {/* Mobile Logo */}
          <div className="lg:hidden mb-8 text-center">
            <img src="/icon.png" alt="" className="inline-block h-14 w-14 mb-3" />
            <h1 className="text-2xl font-black text-gray-900">Meetzo</h1>
          </div>

          {/* Header */}
          <div className="mb-6 text-center">
            <h2 className="text-xl font-bold text-gray-900">
              {isLogin ? "Welcome back" : "Create account"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isLogin ? "Sign in to continue to Meetzo" : "Join Meetzo and find your match"}
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex bg-gray-100 mb-6">
            <button
              type="button"
              onClick={() => { setIsLogin(true); setError(""); }}
              className={`flex-1 py-2.5 text-sm font-semibold transition-all ${isLogin ? "bg-white text-gray-900" : "text-gray-500"}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setIsLogin(false); setError(""); }}
              className={`flex-1 py-2.5 text-sm font-semibold transition-all ${!isLogin ? "bg-white text-gray-900" : "text-gray-500"}`}
            >
              Sign Up
            </button>
          </div>

          {/* Error */}
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 text-sm text-red-600">
              {error}
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleAuth} className="space-y-4">
            {!isLogin && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wider">Full Name</label>
                <div className="relative">
                  <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 py-3 pl-10 pr-4 text-sm text-gray-900 placeholder-gray-400"
                    placeholder="John Doe"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wider">Email</label>
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 py-3 pl-10 pr-4 text-sm text-gray-900 placeholder-gray-400"
                  placeholder="you@example.com"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wider">Password</label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 py-3 pl-10 pr-10 text-sm text-gray-900 placeholder-gray-400"
                  placeholder="••••••••"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {!isLogin && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="h-4 w-4 border-gray-300 text-primary-500"
                />
                <span className="text-xs text-gray-500">
                  I agree to the <span className="text-primary-600 font-medium">Terms</span> & <span className="text-primary-600 font-medium">Privacy Policy</span>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 text-white font-semibold text-sm transition-all disabled:opacity-50"
              style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}
            >
              {loading ? "Processing..." : isLogin ? "Sign In" : "Create Account"}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-gray-400">
            By continuing, you agree to our{" "}
            <span className="text-primary-600 font-medium cursor-pointer">Terms</span>
            {" "}&{" "}
            <span className="text-primary-600 font-medium cursor-pointer">Privacy Policy</span>
          </p>
        </div>
      </div>
    </div>
  );
}
