"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Mail, Lock, User, Eye, EyeOff, Shield, Users, MessageCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function AuthPage() {
  const router = useRouter();
  const { signIn, signUp, signInWithGoogle } = useAuth();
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
      if (isLogin) {
        await signIn(email, password);
        router.push("/");
      } else {
        if (!agreed) {
          setError("Please agree to Terms & Conditions");
          setLoading(false);
          return;
        }
        await signUp(email, password, fullName);
        router.push("/profile");
      }
    } catch (err: any) {
      setError(err.message.replace("Firebase: ", ""));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      setError("");
      setLoading(true);
      await signInWithGoogle();
      router.push("/");
    } catch (err: any) {
      setError(err.message.replace("Firebase: ", ""));
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 flex flex-col lg:flex-row bg-slate-900 text-white font-sans">
      {/* Left Branding Panel */}
      <div className="hidden lg:flex lg:w-[45%] xl:w-[50%] relative overflow-hidden shrink-0" style={{ background: "linear-gradient(135deg, #FF6B6B, #FF8E53)" }}>
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 h-64 w-64 bg-white blur-3xl" />
          <div className="absolute bottom-20 right-20 h-80 w-80 bg-white blur-3xl" />
        </div>
        <div className="relative z-10 flex flex-col h-full px-12 xl:px-16 text-white">
          {/* Logo at top */}
          <div className="pt-10 pb-8">
            <div className="flex items-center gap-3">
              <img src="/icon.png" alt="" className="h-10 w-10 object-contain" />
              <span className="text-xl font-black tracking-tight">Meetzo</span>
            </div>
          </div>

          {/* Content centered */}
          <div className="flex-1 flex flex-col justify-center">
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
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-12 xl:px-20 overflow-y-auto bg-slate-900">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-[400px]"
        >
          {/* Mobile Logo */}
          <div className="lg:hidden mb-8 text-center">
            <img src="/icon.png" alt="" className="inline-block h-12 w-12 object-contain mb-3 drop-shadow-lg" />
            <h1 className="text-3xl font-black text-white tracking-tight">Meetzo</h1>
          </div>

          {/* Header */}
          <div className="mb-8 text-center">
            <h2 className="text-3xl font-bold text-white mb-2">
              {isLogin ? "Welcome back" : "Create account"}
            </h2>
            <p className="text-sm text-slate-400">
              {isLogin ? "Sign in to continue to Meetzo" : "Join Meetzo and find your match"}
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex bg-slate-800/50 backdrop-blur-md rounded-2xl p-1 mb-8">
            <button
              type="button"
              onClick={() => { setIsLogin(true); setError(""); }}
              className={`flex-1 py-3 text-sm font-semibold rounded-xl transition-all ${isLogin ? "bg-white text-slate-900 shadow-lg" : "text-slate-400 hover:text-white"}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setIsLogin(false); setError(""); }}
              className={`flex-1 py-3 text-sm font-semibold rounded-xl transition-all ${!isLogin ? "bg-white text-slate-900 shadow-lg" : "text-slate-400 hover:text-white"}`}
            >
              Sign Up
            </button>
          </div>

          {/* Error */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-6 p-4 bg-red-500/10 border border-red-500/20 rounded-2xl text-sm text-red-400 text-center"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Google Sign In */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full flex items-center justify-center gap-3 py-4 px-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl text-white text-sm font-semibold transition-all mb-6"
          >
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Continue with Google
          </button>

          {/* Divider */}
          <div className="flex items-center gap-4 mb-6">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider">or email</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          {/* Form */}
          <form onSubmit={handleAuth} className="space-y-4">
            <AnimatePresence>
              {!isLogin && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                >
                  <div className="relative">
                    <User size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-12 pr-4 text-sm text-white placeholder-slate-500 focus:border-pink-500 focus:bg-white/10 transition-all outline-none"
                      placeholder="Full Name"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div>
              <div className="relative">
                <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-12 pr-4 text-sm text-white placeholder-slate-500 focus:border-pink-500 focus:bg-white/10 transition-all outline-none"
                  placeholder="Email Address"
                />
              </div>
            </div>

            <div>
              <div className="relative">
                <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-12 pr-12 text-sm text-white placeholder-slate-500 focus:border-pink-500 focus:bg-white/10 transition-all outline-none"
                  placeholder="Password (Min 6 chars)"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors">
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {!isLogin && (
              <label className="flex items-start gap-3 cursor-pointer mt-4">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-white/20 bg-white/5 text-pink-500 focus:ring-pink-500 focus:ring-offset-slate-900"
                />
                <span className="text-xs text-slate-400 leading-relaxed">
                  I agree to the <span className="text-pink-400 font-semibold hover:text-pink-300">Terms of Service</span> & <span className="text-pink-400 font-semibold hover:text-pink-300">Privacy Policy</span>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 mt-2 text-white font-bold text-sm rounded-2xl transition-all disabled:opacity-50 hover:opacity-90 active:scale-[0.98] shadow-lg shadow-pink-500/25"
              style={{ background: "linear-gradient(135deg, #FF6B6B, #FF8E53)" }}
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Processing...
                </div>
              ) : isLogin ? "Sign In" : "Create Account"}
            </button>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
