"use client";

import { useState, Suspense } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { Mail, Lock, User, Eye, EyeOff, ArrowRight, Heart, Shield, Users, MessageCircle } from "lucide-react";

export default function AuthPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-pink-50 via-white to-purple-50">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-pink-500 border-t-transparent" />
      </div>
    }>
      <AuthForm />
    </Suspense>
  );
}

function AuthForm() {
  const router = useRouter();
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (mode === "signin") {
        await signIn(email, password);
      } else {
        await signUp(email, password, name);
      }
      router.push("/");
    } catch (err: any) {
      setError(err.message || "Authentication failed");
    }

    setLoading(false);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Left Side - Branding (Desktop only) */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-pink-500 via-rose-500 to-purple-600">
          <div className="absolute inset-0 opacity-20">
            <div className="absolute top-20 left-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
            <div className="absolute bottom-20 right-20 h-80 w-80 rounded-full bg-purple-400/20 blur-3xl" />
            <div className="absolute top-1/2 left-1/3 h-48 w-48 rounded-full bg-pink-300/20 blur-2xl" />
          </div>
        </div>

        <div className="relative z-10 flex flex-col justify-center px-12 xl:px-20 text-white">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            <div className="flex items-center gap-3 mb-8">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
                <Heart size={28} className="text-white" fill="currentColor" />
              </div>
              <span className="text-3xl font-black tracking-tight">Meetzo</span>
            </div>
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="text-4xl xl:text-5xl font-black leading-tight mb-6"
          >
            Find Your
            <br />
            Perfect Match
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="text-lg text-white/80 mb-12 max-w-md"
          >
            Join thousands of people finding meaningful connections every day.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.3 }}
            className="space-y-4"
          >
            {[
              { icon: Users, text: "10,000+ active members" },
              { icon: Shield, text: "Verified & secure profiles" },
              { icon: MessageCircle, text: "End-to-end encrypted chat" },
            ].map((item, i) => (
              <div key={i} className="flex items-center gap-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 backdrop-blur-sm">
                  <item.icon size={18} />
                </div>
                <span className="text-white/90 font-medium">{item.text}</span>
              </div>
            ))}
          </motion.div>
        </div>

        {/* Floating hearts */}
        <div className="absolute top-16 right-16 opacity-20">
          <Heart size={60} className="text-white animate-float" />
        </div>
        <div className="absolute bottom-32 left-12 opacity-15">
          <Heart size={40} className="text-white animate-float" style={{ animationDelay: "1s" }} />
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-8 bg-gradient-to-br from-pink-50 via-white to-purple-50">
        {/* Mobile Logo */}
        <div className="lg:hidden mb-8 text-center">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-purple-500 shadow-lg shadow-pink-500/30 mb-4">
            <Heart size={26} className="text-white" fill="currentColor" />
          </div>
          <h1 className="text-3xl font-black text-gray-900">Meetzo</h1>
        </div>

        <motion.div
          key={mode}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="w-full max-w-sm"
        >
          <div className="bg-white rounded-2xl shadow-xl shadow-gray-200/60 border border-gray-100 p-6 sm:p-8">
            {/* Header */}
            <div className="mb-6 text-center lg:text-left">
              <h2 className="text-2xl font-bold text-gray-900">
                {mode === "signin" ? "Welcome back" : "Create account"}
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {mode === "signin"
                  ? "Sign in to continue to Meetzo"
                  : "Join Meetzo and find your match"}
              </p>
            </div>

            {/* Tab Switcher - TOP SLOT */}
            <div className="mb-6 flex bg-gray-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => { setMode("signin"); setError(""); }}
                className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-all duration-200 ${
                  mode === "signin"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode("signup"); setError(""); }}
                className={`flex-1 py-2.5 text-sm font-semibold rounded-lg transition-all duration-200 ${
                  mode === "signup"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Sign Up
              </button>
            </div>

            {/* Error */}
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-4 p-3 rounded-lg bg-red-50 border border-red-100 text-sm text-red-600"
              >
                {error}
              </motion.div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Name field (signup only) */}
              {mode === "signup" && (
                <div style={{ position: "relative" }}>
                  <div style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#9ca3af", zIndex: 10 }}>
                    <User size={18} />
                  </div>
                  <input
                    type="text"
                    placeholder="Full Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    autoComplete="name"
                    style={{
                      width: "100%",
                      padding: "12px 16px 12px 40px",
                      fontSize: "14px",
                      backgroundColor: "#f9fafb",
                      border: "1px solid #e5e7eb",
                      borderRadius: "12px",
                      color: "#111827",
                      outline: "none"
                    }}
                  />
                </div>
              )}

              {/* Email field */}
              <div style={{ position: "relative" }}>
                <div style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#9ca3af", zIndex: 10 }}>
                  <Mail size={18} />
                </div>
                <input
                  type="email"
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  style={{
                    width: "100%",
                    padding: "12px 16px 12px 40px",
                    fontSize: "14px",
                    backgroundColor: "#f9fafb",
                    border: "1px solid #e5e7eb",
                    borderRadius: "12px",
                    color: "#111827",
                    outline: "none"
                  }}
                />
              </div>

              {/* Password field */}
              <div style={{ position: "relative" }}>
                <div style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#9ca3af", zIndex: 10 }}>
                  <Lock size={18} />
                </div>
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  style={{
                    width: "100%",
                    padding: "12px 40px 12px 40px",
                    fontSize: "14px",
                    backgroundColor: "#f9fafb",
                    border: "1px solid #e5e7eb",
                    borderRadius: "12px",
                    color: "#111827",
                    outline: "none"
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: "absolute",
                    right: "12px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "#9ca3af",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    zIndex: 10
                  }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              {/* Submit button */}
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: "100%",
                  padding: "14px",
                  fontSize: "14px",
                  fontWeight: 600,
                  color: "white",
                  background: "linear-gradient(to right, #ec4899, #8b5cf6)",
                  border: "none",
                  borderRadius: "12px",
                  cursor: loading ? "not-allowed" : "pointer",
                  opacity: loading ? 0.5 : 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  boxShadow: "0 4px 12px rgba(236, 72, 153, 0.25)"
                }}
              >
                {loading ? (
                  <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  <>
                    {mode === "signin" ? "Sign In" : "Create Account"}
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            {/* Footer */}
            <p className="mt-5 text-center text-xs text-gray-400">
              By continuing, you agree to our{" "}
              <span style={{ color: "#ec4899", fontWeight: 500, cursor: "pointer" }}>Terms</span>
              {" "}&{" "}
              <span style={{ color: "#ec4899", fontWeight: 500, cursor: "pointer" }}>Privacy Policy</span>
            </p>
          </div>

          {/* Bottom tagline */}
          <p className="mt-6 text-center text-xs text-gray-400">
            Made with love for meaningful connections
          </p>
        </motion.div>
      </div>
    </div>
  );
}
