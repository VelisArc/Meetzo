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
    <div className="fixed inset-0 flex flex-col lg:flex-row bg-white text-gray-900 font-sans">
      {/* Left Branding Panel */}
      <div className="hidden lg:flex lg:w-[45%] xl:w-[50%] relative overflow-hidden shrink-0" style={{ background: "linear-gradient(135deg, #FF6B6B, #FF8E53)" }}>
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 h-64 w-64 bg-white blur-3xl rounded-full" />
          <div className="absolute bottom-20 right-20 h-80 w-80 bg-white blur-3xl rounded-full" />
        </div>
        <div className="relative z-10 flex flex-col h-full px-12 xl:px-16 text-white w-full">
          {/* Logo at top */}
          <div className="pt-10 pb-8 flex justify-center lg:justify-start">
            <div className="flex items-center gap-3">
              <img src="/icon.png" alt="" className="h-10 w-10 object-contain drop-shadow-md" />
              <span className="text-xl font-black tracking-tight drop-shadow-md">Meetzo</span>
            </div>
          </div>

          {/* Content centered */}
          <div className="flex-1 flex flex-col justify-center items-center lg:items-start text-center lg:text-left max-w-xl mx-auto lg:mx-0">
            <h2 className="text-4xl xl:text-5xl font-black leading-tight mb-6 drop-shadow-lg">
              Find Your<br />Perfect Match
            </h2>
            <p className="text-lg text-white/90 mb-12 drop-shadow-md font-medium">
              Join thousands of people finding meaningful connections every day.
            </p>
            <div className="space-y-6">
              {[
                { icon: Users, text: "10,000+ active members" },
                { icon: Shield, text: "Verified & secure profiles" },
                { icon: MessageCircle, text: "End-to-end encrypted chat" },
              ].map((item, i) => (
                <div key={i} className="flex items-center gap-4 bg-white/10 px-6 py-4 rounded-2xl backdrop-blur-md shadow-sm border border-white/20">
                  <div className="flex h-10 w-10 items-center justify-center bg-white rounded-full text-pink-500 shadow-sm">
                    <item.icon size={20} />
                  </div>
                  <span className="text-white font-semibold text-[15px]">{item.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 sm:px-10 lg:px-16 xl:px-24 overflow-y-auto bg-gray-50">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-[420px] bg-white p-8 sm:p-10 rounded-[2rem] shadow-xl border border-gray-100"
        >
          {/* Mobile Logo */}
          <div className="lg:hidden mb-8 text-center">
            <img src="/icon.png" alt="" className="inline-block h-14 w-14 object-contain mb-3 drop-shadow-sm" />
            <h1 className="text-3xl font-black text-gray-900 tracking-tight">Meetzo</h1>
          </div>

          {/* Header */}
          <div className="mb-8 text-center">
            <h2 className="text-3xl font-bold text-gray-900 mb-2">
              {isLogin ? "Welcome back" : "Create account"}
            </h2>
            <p className="text-sm text-gray-500 font-medium">
              {isLogin ? "Sign in to continue to Meetzo" : "Join Meetzo and find your match"}
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex bg-gray-100/80 p-1.5 rounded-2xl mb-8 border border-gray-200/50">
            <button
              type="button"
              onClick={() => { setIsLogin(true); setError(""); }}
              className={`flex-1 py-3 text-sm font-bold rounded-xl transition-all ${isLogin ? "bg-white text-gray-900 shadow-sm border border-gray-200/50" : "text-gray-500 hover:text-gray-700"}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setIsLogin(false); setError(""); }}
              className={`flex-1 py-3 text-sm font-bold rounded-xl transition-all ${!isLogin ? "bg-white text-gray-900 shadow-sm border border-gray-200/50" : "text-gray-500 hover:text-gray-700"}`}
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
                className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl text-sm font-medium text-red-600 text-center"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Form */}
          <form onSubmit={handleAuth} className="space-y-4 mb-6">
            <AnimatePresence>
              {!isLogin && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                >
                  <div className="relative">
                    <User size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-2xl py-4 pl-12 pr-4 text-sm text-gray-900 font-medium placeholder-gray-400 focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all outline-none"
                      placeholder="Full Name"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div>
              <div className="relative">
                <Mail size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-2xl py-4 pl-12 pr-4 text-sm text-gray-900 font-medium placeholder-gray-400 focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all outline-none"
                  placeholder="Email Address"
                />
              </div>
            </div>

            <div>
              <div className="relative">
                <Lock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-200 rounded-2xl py-4 pl-12 pr-12 text-sm text-gray-900 font-medium placeholder-gray-400 focus:border-pink-500 focus:ring-4 focus:ring-pink-500/10 transition-all outline-none"
                  placeholder="Password (Min 6 chars)"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors">
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {!isLogin && (
              <label className="flex items-start gap-3 cursor-pointer mt-5">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-pink-500 focus:ring-pink-500"
                />
                <span className="text-xs text-gray-500 font-medium leading-relaxed">
                  I agree to the <span className="text-pink-500 font-bold hover:text-pink-600">Terms of Service</span> & <span className="text-pink-500 font-bold hover:text-pink-600">Privacy Policy</span>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-4 mt-4 text-white font-bold text-[15px] rounded-2xl transition-all disabled:opacity-50 hover:opacity-90 active:scale-[0.98] shadow-lg shadow-pink-500/25"
              style={{ background: "linear-gradient(135deg, #FF6B6B, #FF8E53)" }}
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2">
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Processing...
                </div>
              ) : isLogin ? "Sign In" : "Create Account"}
            </button>
          </form>

          {/* Divider */}
          <div className="flex items-center gap-4 mb-6">
            <div className="h-px flex-1 bg-gray-200" />
            <span className="text-[11px] text-gray-400 font-bold uppercase tracking-widest">or continue with</span>
            <div className="h-px flex-1 bg-gray-200" />
          </div>

          {/* Google Sign In (Moved Below) */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            className="w-full flex items-center justify-center gap-3 py-4 px-4 bg-white hover:bg-gray-50 border-2 border-gray-100 rounded-2xl text-gray-700 text-[15px] font-bold transition-all"
          >
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Google
          </button>
        </motion.div>
      </div>
    </div>
  );
}
