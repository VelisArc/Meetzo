"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Mail, Lock, User, Eye, EyeOff, Loader2, Languages, Check, X, ArrowLeft, MailCheck, RefreshCw } from "lucide-react";
import { type AuthCredential } from "@/lib/firebase";
import { routing } from "@/i18n/routing";
import { getApiUrl } from "@/lib/api";
import { openPolicy } from "@/lib/external";

export default function AuthPage() {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const tn = useTranslations("nav");
  const { user, loading: authLoading, needsOnboarding, signIn, signUp, signInWithGoogle, resetPassword, getSignInMethods, linkGoogleWithPassword } = useAuth();
  const searchParams = useSearchParams();
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);

  // Post-auth destination: honor ?returnUrl= (e.g. a shared profile deep
  // link) so signing in resumes exactly where the visitor was headed. Only
  // same-site absolute paths are accepted — never open redirects.
  const goAfterAuth = () => {
    const rv = searchParams.get("returnUrl");
    const safe = rv && rv.startsWith("/") && !rv.startsWith("//") ? rv : null;
    if (safe) {
      window.location.assign(safe);
      return;
    }
    router.push("/");
  };

  // Auto-redirect if user is already authenticated or becomes authenticated
  useEffect(() => {
    if (!authLoading && user) {
      if (needsOnboarding) {
        router.replace("/profile");
      } else {
        goAfterAuth();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, needsOnboarding, router]);

  // Account-linking state: when Google sign-in hits an email that already has
  // a password account, we ask for that password and link the two together so
  // the user never ends up with two separate accounts.
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [linkPassword, setLinkPassword] = useState("");
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState("");
  const pendingGoogleCred = useRef<AuthCredential | null>(null);

  // Password reset flow: a link opens the reset modal, which sends a reset
  // email via Firebase (delivered through the configured Resend SMTP).
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetSent, setResetSent] = useState(false);

  // Security / "forgot password" emails link straight into the reset modal.
  useEffect(() => {
    if (searchParams.get("reset") !== "1") return;
    setResetOpen(true);
    const emailParam = searchParams.get("email");
    if (emailParam) setResetEmail(emailParam);
  }, [searchParams]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (langRef.current && !langRef.current.contains(e.target as Node)) setLangOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  // ?mode=signup opens the create-account form directly (welcome page CTA).
  const [isLogin, setIsLogin] = useState(() => searchParams.get("mode") !== "signup");
  const [signupStep, setSignupStep] = useState<"form" | "otp">("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);

  // OTP Verification State
  const [otpCode, setOtpCode] = useState<string[]>(["", "", "", "", "", ""]);
  const [resendTimer, setResendTimer] = useState(0);
  const [resending, setResending] = useState(false);
  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // Resend Countdown Timer
  useEffect(() => {
    if (resendTimer <= 0) return;
    const timer = setInterval(() => {
      setResendTimer((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendTimer]);

  const sendOtpCode = async (targetEmail: string): Promise<boolean> => {
    try {
      const res = await fetch(getApiUrl("/api/otp/send"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail.trim().toLowerCase() }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Failed to send verification code. Please try again.");
        return false;
      }
      return true;
    } catch {
      setError("Network error while sending verification code. Please check connection.");
      return false;
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (isLogin) {
      // ----------------------------------------------------
      // Login Flow
      // ----------------------------------------------------
      setLoading(true);
      try {
        await signIn(email.trim(), password);
        goAfterAuth();
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code;
        if (code === "auth/email-already-in-use" || code === "auth/user-not-found" || code === "auth/wrong-password" || code === "auth/invalid-credential") {
          const methods = await getSignInMethods(email.trim());
          if (methods.includes("google.com") && !methods.includes("password")) {
            setError(t("useGoogleInstead"));
          } else {
            const message = err instanceof Error ? err.message : tc("error");
            setError(message.replace("Firebase: ", "").replace("auth/", "").replace(/-/g, " "));
          }
        } else {
          const message = err instanceof Error ? err.message : tc("error");
          setError(message.replace("Firebase: ", "").replace("auth/", "").replace(/-/g, " "));
        }
      } finally {
        setLoading(false);
      }
    } else {
      // ----------------------------------------------------
      // Sign Up Step 1: Validate inputs & Send OTP
      // ----------------------------------------------------
      const cleanName = fullName.trim();
      const cleanEmail = email.trim().toLowerCase();

      if (!cleanName || cleanName.length < 2) {
        setError("Please enter your full name.");
        return;
      }
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError(t("invalidEmail"));
        return;
      }
      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
      if (!agreed) {
        setError(t("agreeTermsRequired"));
        return;
      }

      setLoading(true);
      try {
        // Check if email is already registered
        const methods = await getSignInMethods(cleanEmail);
        if (methods.length > 0) {
          setError(methods.includes("google.com") ? t("accountExistsUseGoogle") : t("accountExists"));
          setLoading(false);
          return;
        }

        // Send 6-digit OTP code to email
        const sent = await sendOtpCode(cleanEmail);
        if (sent) {
          setSignupStep("otp");
          setOtpCode(["", "", "", "", "", ""]);
          setResendTimer(60);
          setError("");
          setTimeout(() => {
            otpInputsRef.current[0]?.focus();
          }, 150);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to initiate sign up.";
        setError(message);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleVerifyOtpAndCreateAccount = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError("");
    const code = otpCode.join("").trim();
    if (code.length !== 6 || !/^\d{6}$/.test(code)) {
      setError("Please enter the complete 6-digit verification code.");
      return;
    }

    setLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      // Verify OTP code against server
      const res = await fetch(getApiUrl("/api/otp/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, code }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Incorrect verification code. Please try again.");
        setLoading(false);
        return;
      }

      // OTP verified successfully -> create user account in Firebase & database
      await signUp(cleanEmail, password, fullName.trim());
      router.push("/profile");
    } catch (err: unknown) {
      const codeErr = (err as { code?: string })?.code;
      if (codeErr === "auth/email-already-in-use") {
        setError(t("accountExists"));
      } else {
        const message = err instanceof Error ? err.message : "Failed to create account.";
        setError(message.replace("Firebase: ", "").replace("auth/", "").replace(/-/g, " "));
      }
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendTimer > 0 || resending) return;
    setError("");
    setResending(true);
    try {
      const sent = await sendOtpCode(email.trim().toLowerCase());
      if (sent) {
        setResendTimer(60);
        setOtpCode(["", "", "", "", "", ""]);
        otpInputsRef.current[0]?.focus();
      }
    } finally {
      setResending(false);
    }
  };

  const handleOtpChange = (index: number, val: string) => {
    const digits = val.replace(/\D/g, "");
    if (!digits) {
      const updated = [...otpCode];
      updated[index] = "";
      setOtpCode(updated);
      return;
    }

    if (digits.length > 1) {
      const updated = [...otpCode];
      const pasteDigits = digits.slice(0, 6).split("");
      pasteDigits.forEach((d, i) => {
        if (index + i < 6) updated[index + i] = d;
      });
      setOtpCode(updated);
      const nextIdx = Math.min(index + pasteDigits.length, 5);
      otpInputsRef.current[nextIdx]?.focus();
      return;
    }

    const updated = [...otpCode];
    updated[index] = digits[0];
    setOtpCode(updated);
    if (index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      otpInputsRef.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const updated = ["", "", "", "", "", ""];
    pasted.split("").forEach((d, i) => {
      if (i < 6) updated[i] = d;
    });
    setOtpCode(updated);
    const nextIdx = Math.min(pasted.length, 5);
    otpInputsRef.current[nextIdx]?.focus();
  };

  const handleGoogle = async () => {
    setError("");
    setLoading(true);
    try {
      await signInWithGoogle();
      goAfterAuth();
    } catch (err: unknown) {
      const firebaseErr = err as { code?: string; customData?: { email?: string }; credential?: AuthCredential };
      if (firebaseErr.code === "auth/account-exists-with-different-credential" && firebaseErr.credential) {
        // Same email already has a password account — link Google to it.
        pendingGoogleCred.current = firebaseErr.credential;
        setLinkEmail(firebaseErr.customData?.email || email);
        setLinkPassword("");
        setLinkError("");
        setLinkOpen(true);
      } else {
        const message = err instanceof Error ? err.message : t("googleFailed");
        setError(message.replace("Firebase: ", "").replace("auth/", "").replace(/-/g, " "));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setResetError("");
    setResetLoading(true);
    try {
      await resetPassword(resetEmail);
      setResetSent(true);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      setResetError(code === "auth/user-not-found" ? t("invalidEmail") : t("resetFailed"));
    } finally {
      setResetLoading(false);
    }
  };

  const handleLinkAccounts = async () => {
    if (!pendingGoogleCred.current) return;
    setLinkError("");
    setLinkLoading(true);
    try {
      await linkGoogleWithPassword(linkEmail, linkPassword, pendingGoogleCred.current);
      pendingGoogleCred.current = null;
      setLinkOpen(false);
      goAfterAuth();
    } catch {
      setLinkError(t("linkError"));
    } finally {
      setLinkLoading(false);
    }
  };

  const switchLang = (next: string) => {
    if (next === locale) return;
    router.replace(pathname, { locale: next });
  };

  return (
    <div className="min-h-full flex flex-col bg-white absolute inset-0 z-50">
      {/* Mobile Form Panel */}
      <div className="flex-1 flex flex-col px-5 py-2 overflow-hidden relative h-full">
        <div className="w-full max-w-md mx-auto my-auto shrink-0 pb-2 transform scale-[0.97] sm:scale-100 origin-center">
          {/* Logo */}
          <div className="mb-4 text-center mt-2">
            <Image src="/icon.png?v=2" alt="Meetzo" width={48} height={48} className="inline-block object-contain mb-2 rounded-2xl" />
            <h1 className="text-[28px] font-black text-gray-900 tracking-tight">Meetzo</h1>
          </div>

          {/* Header */}
          <div className="mb-4">
            <h2 className="text-xl font-bold text-gray-900 mb-1">
              {isLogin ? t("welcomeBack") : signupStep === "otp" ? "Verify Your Email" : t("createAccount")}
            </h2>
            <p className="text-sm text-gray-500">
              {isLogin
                ? t("signInSub")
                : signupStep === "otp"
                  ? `Enter the 6-digit code sent to ${email}`
                  : t("signUpSub")}
            </p>
          </div>

          {/* Language Selector */}
          <div className="flex justify-end mb-3">
            <button
              type="button"
              onClick={() => setLangOpen(true)}
              aria-label={tn("toggleLanguage")}
              className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold border border-gray-200 rounded-lg text-gray-600 hover:border-gray-400 transition-all cursor-pointer"
            >
              <Languages size={12} />
              <span>{tn(`languages.${locale}`)}</span>
            </button>
          </div>

          {/* Material Tab Switcher */}
          <div className="flex border-b border-gray-200 mb-5 relative">
            <button
              type="button"
              onClick={() => {
                setIsLogin(true);
                setSignupStep("form");
                setError("");
              }}
              className={`flex-1 py-2.5 text-xs font-bold tracking-wider uppercase transition-colors relative cursor-pointer ${
                isLogin ? "text-primary" : "text-gray-400 hover:text-gray-600"
              }`}
            >
              {t("signIn")}
              {isLogin && (
                <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-primary rounded-t-full" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsLogin(false);
                setSignupStep("form");
                setError("");
              }}
              className={`flex-1 py-2.5 text-xs font-bold tracking-wider uppercase transition-colors relative cursor-pointer ${
                !isLogin ? "text-primary" : "text-gray-400 hover:text-gray-600"
              }`}
            >
              {t("signUp")}
              {!isLogin && (
                <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-primary rounded-t-full" />
              )}
            </button>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mb-4 p-2.5 bg-red-50 border border-red-100 rounded-xl text-sm text-red-600 flex items-start gap-2">
              <span className="mt-0.5 text-red-400 font-bold">!</span>
              <span>{error}</span>
            </div>
          )}

          {/* ---------------------------------------------------- */}
          {/* STEP 2 (SIGNUP OTP VERIFICATION VIEW)                */}
          {/* ---------------------------------------------------- */}
          {!isLogin && signupStep === "otp" ? (
            <div className="space-y-5 animate-in fade-in duration-200">
              <div className="text-center">
                <div className="w-14 h-14 bg-amber-500/10 text-amber-500 rounded-2xl flex items-center justify-center mx-auto mb-3">
                  <MailCheck size={28} />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-1">Verify Your Email</h3>
                <p className="text-xs text-gray-500 max-w-xs mx-auto leading-relaxed">
                  We&apos;ve sent a 6-digit verification code to <strong className="text-gray-800 break-all">{email}</strong>
                </p>
                <button
                  type="button"
                  onClick={() => { setSignupStep("form"); setError(""); }}
                  className="mt-1 text-[11px] text-primary font-semibold hover:underline cursor-pointer"
                >
                  Change email address
                </button>
              </div>

              {/* 6-Digit Code Inputs */}
              <div>
                <label className="mb-2 block text-xs font-semibold text-gray-600 uppercase tracking-wider text-center">
                  Enter 6-Digit Code
                </label>
                <div className="flex justify-center gap-2 sm:gap-2.5">
                  {otpCode.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => { otpInputsRef.current[idx] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleOtpChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      onPaste={handleOtpPaste}
                      className="w-11 h-13 sm:w-12 sm:h-14 text-center text-xl font-bold rounded-xl border border-gray-200 bg-gray-50/50 text-gray-900 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                      autoFocus={idx === 0}
                    />
                  ))}
                </div>
              </div>

              {/* Verify & Create Account Button */}
                <button
                  type="button"
                  onClick={() => void handleVerifyOtpAndCreateAccount()}
                  disabled={loading || otpCode.join("").length !== 6}
                  className="w-full h-14 bg-primary text-white text-[15px] font-bold shadow-md hover:shadow-lg transition-all duration-300 rounded-full flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.98] mt-2"
                >
                <span>
                  {loading ? (
                    <><Loader2 size={16} className="animate-spin inline-block" /> Creating Account...</>
                  ) : (
                    "Verify & Create Account"
                  )}
                </span>
              </button>

              {/* Resend & Back Actions */}
              <div className="flex flex-col items-center gap-2 pt-2 text-xs text-gray-500">
                <div>
                  {resendTimer > 0 ? (
                    <span>Resend code in <strong className="text-gray-700">{resendTimer}s</strong></span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleResendOtp()}
                      disabled={resending}
                      className="text-primary font-semibold hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {resending ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                      Resend Code
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => { setSignupStep("form"); setError(""); }}
                  className="text-gray-400 hover:text-gray-700 flex items-center gap-1 mt-1 cursor-pointer"
                >
                  <ArrowLeft size={13} /> Back to details
                </button>
              </div>
            </div>
          ) : (
            /* ---------------------------------------------------- */
            /* STEP 1 (LOGIN / SIGNUP FORM)                         */
            /* ---------------------------------------------------- */
            <>
              {/* Google Sign In */}
              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 py-3 px-4 bg-white border border-gray-200 text-gray-700 text-sm font-bold hover:bg-gray-50 transition-all duration-200 rounded-full shadow-sm hover:shadow-md mb-4 disabled:opacity-50 cursor-pointer active:scale-[0.98]"
              >
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
                {t("continueWithGoogle")}
              </button>

              {/* Divider */}
              <div className="flex items-center gap-3 mb-4">
                <div className="h-px flex-1 bg-gray-100" />
                <span className="text-[11px] text-gray-400 font-medium uppercase tracking-wider">{t("orContinueWithEmail")}</span>
                <div className="h-px flex-1 bg-gray-100" />
              </div>

              {/* Email/Password Form */}
              <form onSubmit={handleEmailAuth} className="space-y-3">
                {!isLogin && (
                  <div>
                    <label className="mb-1 block text-[10px] font-bold text-gray-500 uppercase tracking-wider">{t("fullName")}</label>
                    <div className="relative">
                      <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full bg-gray-50 border-b-2 border-transparent focus:bg-gray-100 focus:border-primary rounded-t-xl py-2.5 pl-10 pr-4 text-sm text-gray-900 placeholder-gray-400 transition-all duration-200 outline-none"
                        placeholder={t("namePlaceholder")}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[10px] font-bold text-gray-500 uppercase tracking-wider">{t("email")}</label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full bg-gray-50 border-b-2 border-transparent focus:bg-gray-100 focus:border-primary rounded-t-xl py-2.5 pl-10 pr-4 text-sm text-gray-900 placeholder-gray-400 transition-all duration-200 outline-none"
                      placeholder={t("emailPlaceholder")}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] font-bold text-gray-500 uppercase tracking-wider">{t("password")}</label>
                  <div className="relative">
                    <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-gray-50 border-b-2 border-transparent focus:bg-gray-100 focus:border-primary rounded-t-xl py-2.5 pl-10 pr-10 text-sm text-gray-900 placeholder-gray-400 transition-all duration-200 outline-none"
                      placeholder={t("passwordPlaceholder")}
                    />
                    <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer p-1">
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>

                  {/* Password Strength Indicator */}
                  {!isLogin && password && (() => {
                    let score = 0;
                    if (password.length >= 6) score++;
                    if (password.length >= 8) score++;
                    if (/[A-Z]/.test(password)) score++;
                    if (/[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)) score++;
                    const info = score <= 1
                      ? { width: "25%", label: "Weak", color: "bg-rose-500", text: "text-rose-500" }
                      : score <= 3
                        ? { width: "65%", label: "Good", color: "bg-amber-500", text: "text-amber-500" }
                        : { width: "100%", label: "Strong 🔥", color: "bg-emerald-500", text: "text-emerald-500" };

                    return (
                      <div className="mt-2 space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-gray-400">Password Strength:</span>
                          <span className={`font-bold ${info.text}`}>{info.label}</span>
                        </div>
                        <div className="w-full bg-gray-100 h-1.5 rounded-full overflow-hidden">
                          <div className={`h-full ${info.color} transition-all duration-300`} style={{ width: info.width }} />
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {isLogin && (
                  <div className="flex justify-end -mt-1">
                    <button
                      type="button"
                      onClick={() => { setResetEmail(email); setResetError(""); setResetSent(false); setResetOpen(true); }}
                      className="text-xs text-primary-600 font-medium hover:underline transition-colors cursor-pointer"
                    >
                      {t("forgotPassword")}
                    </button>
                  </div>
                )}

                {!isLogin && (
                  <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 border-gray-300 rounded text-primary-500 focus:ring-primary-500 cursor-pointer"
                    />
                    <span className="text-xs text-gray-500 leading-relaxed">
                      {t("agreeTerms")}{" "}
                      <button type="button" onClick={() => void openPolicy(locale, "terms")} className="text-primary-600 font-semibold hover:underline cursor-pointer">{t("terms")}</button>
                      {" "}&{" "}
                      <button type="button" onClick={() => void openPolicy(locale, "privacy")} className="text-primary-600 font-semibold hover:underline cursor-pointer">{t("privacyPolicy")}</button>
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 bg-primary text-white text-sm font-bold shadow-md hover:shadow-lg transition-all duration-300 rounded-full flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.98] mt-2"
                >
                  <span>
                    {loading ? (
                      <><Loader2 size={16} className="animate-spin inline-block" /> {tc("processing")}</>
                    ) : isLogin ? (
                      t("signIn")
                    ) : (
                      "Continue"
                    )}
                  </span>
                </button>
              </form>
            </>
          )}

          <p className="mt-4 text-center text-xs text-gray-400">
            {t("byContinuing")}{" "}
            <button type="button" onClick={() => void openPolicy(locale, "terms")} className="text-primary-600 font-medium hover:underline cursor-pointer">{t("terms")}</button>
            {" "}&{" "}
            <button type="button" onClick={() => void openPolicy(locale, "privacy")} className="text-primary-600 font-medium hover:underline cursor-pointer">{t("privacyPolicy")}</button>
          </p>
        </div>
      </div>

      {/* Password reset bottom sheet */}
      {resetOpen && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 pb-12 sm:pb-6 animate-in slide-in-from-bottom-8 sm:zoom-in-95 duration-200">
            <div className="flex items-start justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900">{t("resetTitle")}</h3>
              <button type="button" onClick={() => setResetOpen(false)} className="p-1 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer">
                <X size={18} />
              </button>
            </div>
            {resetSent ? (
              <div>
                <div className="mb-5 p-3.5 bg-emerald-50 border border-emerald-100 rounded-xl text-sm text-emerald-700 flex items-start gap-2">
                  <Check size={15} className="mt-0.5 shrink-0" />
                  {t("resetSent")}
                </div>
                <button
                  type="button"
                  onClick={() => setResetOpen(false)}
                  className="btn-gold-overlay w-full h-12 bg-primary text-white text-xs uppercase tracking-[0.2em] font-medium shadow-md hover:shadow-lg transition-shadow duration-500 rounded-none flex items-center justify-center gap-2 cursor-pointer"
                >
                  {t("resetCancel")}
                </button>
              </div>
            ) : (
              <div>
                <p className="text-sm text-gray-500 mb-4">{t("resetSub")}</p>
                <div className="relative mb-4">
                  <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") handleResetPassword(); }}
                    placeholder={t("emailPlaceholder")}
                    className="w-full bg-transparent border-b border-primary/20 focus:border-[#D4AF37] rounded-none py-3 pl-11 pr-4 text-sm text-primary placeholder-[#6C6863] placeholder:italic transition-all duration-200"
                  />
                </div>
                {resetError && <p className="text-xs text-red-500 mb-3">{resetError}</p>}
                <button
                  type="button"
                  onClick={handleResetPassword}
                  disabled={resetLoading || !resetEmail}
                  className="btn-gold-overlay w-full h-12 bg-primary text-white text-xs uppercase tracking-[0.2em] font-medium shadow-md hover:shadow-lg transition-shadow duration-500 rounded-none flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {resetLoading ? (
                    <><Loader2 size={16} className="animate-spin inline-block" /> {tc("processing")}</>
                  ) : t("resetCta")}
                </button>
                <button type="button" onClick={() => setResetOpen(false)} className="w-full text-center text-xs text-gray-400 hover:text-gray-600 transition-colors mt-3 cursor-pointer">
                  {t("resetCancel")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Account linking modal */}
      {linkOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl p-6">
            <div className="flex items-start justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900">{t("linkTitle")}</h3>
              <button type="button" onClick={() => setLinkOpen(false)} className="p-1 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-gray-500 mb-4">{t("linkSub", { email: linkEmail })}</p>
            <div className="relative mb-4">
              <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="password"
                value={linkPassword}
                onChange={(e) => setLinkPassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleLinkAccounts(); }}
                placeholder={t("linkPasswordPlaceholder")}
                className="w-full bg-transparent border-b border-primary/20 focus:border-[#D4AF37] rounded-none py-3 pl-11 pr-4 text-sm text-primary placeholder-[#6C6863] placeholder:italic transition-all duration-200"
              />
            </div>
            {linkError && <p className="text-xs text-red-500 mb-3">{linkError}</p>}
            <button
              type="button"
              onClick={handleLinkAccounts}
              disabled={linkLoading || !linkPassword}
              className="btn-gold-overlay w-full h-12 bg-primary text-white text-xs uppercase tracking-[0.2em] font-medium shadow-md hover:shadow-lg transition-shadow duration-500 rounded-none flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {linkLoading ? (
                <><Loader2 size={16} className="animate-spin inline-block" /> {tc("processing")}</>
              ) : t("linkCta")}
            </button>
            <button type="button" onClick={() => setLinkOpen(false)} className="w-full text-center text-xs text-gray-400 hover:text-gray-600 transition-colors mt-3 cursor-pointer">
              {t("linkCancel")}
            </button>
          </div>
        </div>
      )}

      {/* Native Bottom Action Sheet for Language Selector */}
      {langOpen && (
        <div className="fixed inset-0 z-[70] flex flex-col justify-end">
          <div 
            className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200" 
            onClick={() => setLangOpen(false)}
          />
          <div className="bg-white w-full rounded-t-3xl pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-bottom-full duration-300 shadow-2xl relative z-10 border-t border-black/5 max-h-[80vh] flex flex-col">
            <div className="w-12 h-1 bg-gray-200 rounded-full mx-auto mt-3 shrink-0" />
            
            <div className="px-6 py-4 flex items-center justify-between shrink-0 border-b border-gray-100">
              <h3 className="text-lg font-bold text-gray-900">{tn("languageLabel")}</h3>
              <button onClick={() => setLangOpen(false)} className="p-2 text-gray-400 hover:text-gray-700 bg-gray-50 rounded-full">
                <X size={20} />
              </button>
            </div>

            <div className="overflow-y-auto px-4 py-2">
              <div className="flex flex-col gap-1">
                {routing.locales.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => { switchLang(code); setLangOpen(false); }}
                    className={`w-full flex items-center justify-between px-4 py-4 rounded-xl text-sm font-semibold transition-colors active:scale-[0.98] ${
                      code === locale 
                        ? "bg-primary/10 text-primary border border-primary/20" 
                        : "text-gray-600 hover:bg-gray-50 active:bg-gray-100"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Languages size={18} className={code === locale ? "text-primary" : "text-gray-400"} />
                      {tn(`languages.${code}`)}
                    </span>
                    {code === locale && <Check size={18} className="text-primary" strokeWidth={3} />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
