"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Mail, Lock, User, Loader2, Languages, Check, X, ArrowLeft, Eye, EyeOff } from "lucide-react";
import { routing } from "@/i18n/routing";
import { getApiUrl } from "@/lib/api";
import { openPolicy } from "@/lib/external";

/** Mirrors validatePasswordStrength() in meetzo-server, so a code is never
 *  burned on a password the API is going to reject anyway. */
function passwordPolicyError(value: string): string | null {
  if (value.length < 8) return "Password must be at least 8 characters.";
  if (value.length > 128) return "Password must be at most 128 characters.";
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return "Use at least one letter and one number.";
  return null;
}

export default function AuthPage() {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations("auth");
  const tn = useTranslations("nav");
  const { user, loading: authLoading, needsOnboarding, verifyEmailOTP, signInWithPassword, resetPasswordWithOtp, signInWithGoogle, resetPassword } = useAuth();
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

  // Password reset modal — code first, then the new password, both in-app.
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetStep, setResetStep] = useState<"email" | "code">("email");
  const [resetCode, setResetCode] = useState<string[]>(["", "", "", "", "", ""]);
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [resetShowPassword, setResetShowPassword] = useState(false);
  const resetOtpRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Security / "forgot password" emails link straight into the reset modal.
  useEffect(() => {
    if (searchParams.get("reset") !== "1") return;
    setResetOpen(true);
    setResetStep("email");
    setResetError("");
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
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  // Password is the primary sign-in method; the email code stays reachable for
  // accounts that were created before passwords existed, and for anyone who
  // genuinely cannot get the password flow to work.
  const [otpLoginMode, setOtpLoginMode] = useState(false);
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

  const sendOtpCode = async (targetEmail: string, signup = false): Promise<boolean> => {
    try {
      const res = await fetch(getApiUrl("/api/auth/email/send"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: targetEmail.trim().toLowerCase(),
          ...(signup ? { signup: true } : {}),
        }),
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

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError(t("invalidEmail"));
      return;
    }

    if (isLogin) {
      // ----------------------------------------------------
      // Login — password is the primary method, an email code is
      // still available for accounts that never set a password.
      // ----------------------------------------------------
      if (otpLoginMode) {
        setLoading(true);
        try {
          const sent = await sendOtpCode(cleanEmail);
          if (sent) {
            setSignupStep("otp");
            setOtpCode(["", "", "", "", "", ""]);
            setResendTimer(60);
            setError("");
            setTimeout(() => otpInputsRef.current[0]?.focus(), 150);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : "Failed to send code.";
          setError(message);
        } finally {
          setLoading(false);
        }
        return;
      }

      if (!loginPassword) {
        setError("Please enter your password.");
        return;
      }
      setLoading(true);
      try {
        await signInWithPassword(cleanEmail, loginPassword);
        // signInWithPassword already put the session in the store; this only
        // decides where the visitor lands.
        goAfterAuth();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Invalid email or password.";
        setError(message);
      } finally {
        setLoading(false);
      }
      return;
    }

    // ----------------------------------------------------
    // Sign Up Step 1: validate inputs & Send OTP
    // ----------------------------------------------------
    const cleanName = fullName.trim();

    if (!cleanName || cleanName.length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (!agreed) {
      setError(t("agreeTermsRequired"));
      return;
    }
    const policyError = passwordPolicyError(password);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const sent = await sendOtpCode(cleanEmail, true);
      if (sent) {
        setSignupStep("otp");
        setOtpCode(["", "", "", "", "", ""]);
        setResendTimer(60);
        setError("");
        setTimeout(() => otpInputsRef.current[0]?.focus(), 150);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to initiate sign up.";
      setError(message);
    } finally {
      setLoading(false);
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
      await verifyEmailOTP(
        cleanEmail,
        code,
        isLogin ? undefined : password,
        isLogin ? undefined : fullName.trim()
      );
      // An existing account resumes wherever the visitor was headed (a shared
      // profile link); a new one has to finish onboarding first. Without this
      // the push below raced the auth effect and dropped the ?returnUrl=.
      if (isLogin) {
        goAfterAuth();
      } else {
        router.push("/profile");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Verification failed.";
      setError(message);
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendTimer > 0 || resending) return;
    setError("");
    setResending(true);
    try {
      const sent = await sendOtpCode(email.trim().toLowerCase(), !isLogin);
      if (sent) {
        setResendTimer(60);
        setOtpCode(["", "", "", "", "", ""]);
        otpInputsRef.current[0]?.focus();
      }
    } finally {
      setResending(false);
    }
  };

  // Two independent 6-digit boxes (sign-in/up and the reset modal) share one
  // implementation, including the Android behaviour where the keyboard commits
  // a whole autofilled code into the first input at once.
  const fillOtp = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    refs: React.MutableRefObject<(HTMLInputElement | null)[]>,
    index: number,
    val: string
  ) => {
    const digits = val.replace(/\D/g, "");
    if (!digits) {
      setter((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }
    if (digits.length > 1) {
      const pasted = digits.slice(0, 6).split("");
      setter((prev) => {
        const next = [...prev];
        pasted.forEach((d, i) => {
          if (index + i < 6) next[index + i] = d;
        });
        return next;
      });
      refs.current[Math.min(index + pasted.length, 5)]?.focus();
      return;
    }
    setter((prev) => {
      const next = [...prev];
      next[index] = digits[0];
      return next;
    });
    if (index < 5) refs.current[index + 1]?.focus();
  };

  const handleOtpChange = (index: number, val: string) => fillOtp(setOtpCode, otpInputsRef, index, val);
  const handleResetOtpChange = (index: number, val: string) => fillOtp(setResetCode, resetOtpRefs, index, val);

  const otpKeyDown = (
    value: string[],
    refs: React.MutableRefObject<(HTMLInputElement | null)[]>,
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === "Backspace" && !value[index] && index > 0) {
      refs.current[index - 1]?.focus();
    }
  };
  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) =>
    otpKeyDown(otpCode, otpInputsRef, index, e);
  const handleResetOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) =>
    otpKeyDown(resetCode, resetOtpRefs, index, e);

  const pasteOtp = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    refs: React.MutableRefObject<(HTMLInputElement | null)[]>,
    e: React.ClipboardEvent<HTMLInputElement>
  ) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const next = ["", "", "", "", "", ""];
    pasted.split("").forEach((d, i) => {
      if (i < 6) next[i] = d;
    });
    setter(next);
    refs.current[Math.min(pasted.length, 5)]?.focus();
  };
  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => pasteOtp(setOtpCode, otpInputsRef, e);
  const handleResetOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => pasteOtp(setResetCode, resetOtpRefs, e);

  const handleGoogle = async () => {
    setError("");
    setLoading(true);
    try {
      await signInWithGoogle();
      // Native: the Firebase plugin returns an ID token and the API's
      // /api/auth/google/native route completes the session in-app.
      // Web: signInWithGoogle navigates to the OAuth endpoint.
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("googleFailed");
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const resetModal = (open: boolean) => {
    setResetOpen(open);
    if (!open) {
      setResetStep("email");
      setResetError("");
      setResetCode(["", "", "", "", "", ""]);
      setResetNewPassword("");
      setResetConfirmPassword("");
      setResetLoading(false);
    }
  };

  const handleSendResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = resetEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setResetError(t("invalidEmail"));
      return;
    }
    setResetError("");
    setResetLoading(true);
    try {
      await resetPassword(cleanEmail);
      setResetStep("code");
      setResetCode(["", "", "", "", "", ""]);
      setTimeout(() => resetOtpRefs.current[0]?.focus(), 150);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("resetFailed");
      setResetError(message);
    } finally {
      setResetLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = resetCode.join("").trim();
    if (!/^\d{6}$/.test(code)) {
      setResetError("Enter the complete 6-digit code.");
      return;
    }
    const policyError = passwordPolicyError(resetNewPassword);
    if (policyError) {
      setResetError(policyError);
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError("Passwords do not match.");
      return;
    }
    setResetError("");
    setResetLoading(true);
    try {
      const cleanEmail = resetEmail.trim().toLowerCase();
      await resetPasswordWithOtp(cleanEmail, code, resetNewPassword);
      resetModal(false);
      setEmail(cleanEmail);
      setIsLogin(true);
      setSignupStep("form");
      setOtpLoginMode(false);
      setLoginPassword("");
      setError("");
      // The reset endpoint signs the user in; resume the app.
      goAfterAuth();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Couldn't reset your password. Try again.";
      setResetError(message);
    } finally {
      setResetLoading(false);
    }
  };

  const switchLang = (next: string) => {
    if (next === locale) return;
    router.replace(pathname, { locale: next });
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-white absolute inset-0 z-50">
      {/* Left Branding Panel */}
      <div className="hidden lg:flex flex-col lg:w-[42%] xl:w-[45%] relative overflow-hidden shrink-0">
        <div className="absolute inset-0 bg-primary" />
        <div className="absolute inset-0 opacity-20">
          <div className="absolute top-[15%] left-[10%] h-72 w-72 bg-white rounded-full blur-[100px]" />
          <div className="absolute bottom-[10%] right-[5%] h-96 w-96 bg-white rounded-full blur-[120px]" />
          <div className="absolute top-[60%] left-[40%] h-48 w-48 bg-white rounded-full blur-[80px]" />
        </div>

        <div className="relative z-10 flex flex-col h-full px-10 xl:px-14 text-white">
          {/* Logo — click to go back to welcome */}
          <div className="pt-8 pb-4">
            <Link href="/welcome" className="flex items-center gap-3 group w-fit">
              <Image src="/icon.png?v=2" alt="Meetzo" width={36} height={36} className="object-contain drop-shadow-lg group-hover:scale-105 transition-transform" />
              <span className="text-lg font-black tracking-tight group-hover:text-white/90 transition-colors">Meetzo</span>
            </Link>
          </div>

          {/* Content */}
          <div className="flex-1 flex flex-col justify-center max-w-md relative z-20">
            <h1 className="text-3xl lg:text-4xl xl:text-5xl font-black leading-tight mb-4 text-balance">
              {t("meetSomeone")}
              <br />
              <span className="text-white/80">{t("specialToday")}</span>
            </h1>
            <p className="text-sm text-white/70 mb-8 leading-relaxed">
              {t("joinThousands")}
            </p>
            <div className="space-y-3">
              {[
                { icon: User, text: t("activeMembers") },
                { icon: Lock, text: t("secureProfiles") },
                { icon: Mail, text: t("encryptedChat") },
              ].map((item, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center bg-white/10 backdrop-blur-sm rounded-lg">
                    <item.icon size={16} strokeWidth={1.8} />
                  </div>
                  <span className="text-white/80 font-medium text-sm">{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom decoration */}
          <div className="pb-8">
            <div className="flex items-center gap-2 text-white/30 text-xs">
              <div className="w-8 h-[1px] bg-white/20" />
              <span>{t("swipeRightOnLove")}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex flex-col px-5 py-8 lg:px-10 xl:px-16 overflow-y-auto">
        <div className="w-full max-w-[380px] mx-auto my-auto shrink-0">
          {/* Mobile Logo — click to go back */}
          <Link href="/welcome" className="lg:hidden mb-6 flex items-center gap-3 justify-center group">
            <Image src="/icon.png?v=2" alt="Meetzo" width={36} height={36} className="object-contain group-hover:scale-105 transition-transform" />
            <span className="text-lg font-black text-gray-900 group-hover:text-gray-700 transition-colors">Meetzo</span>
          </Link>

          {/* Back button */}
          <div className="mb-4">
            <Link
              href="/welcome"
              className="inline-flex items-center gap-2 text-xs text-gray-400 hover:text-gray-700 transition-colors"
            >
              <ArrowLeft size={14} />
              Back to home
            </Link>
          </div>

          {/* Header */}
          <div className="mb-6">
            <h2 className="text-xl font-bold text-gray-900 mb-1">
              {signupStep === "otp" ? t("verifyEmailTitle") : isLogin ? t("welcomeBack") : t("createAccount")}
            </h2>
            <p className="text-xs text-gray-500">
              {signupStep === "otp"
                ? `${t("codeSentTo")} ${email}`
                : isLogin
                  ? t("signInSub")
                  : t("signUpSub")}
            </p>
          </div>

          {/* Language Selector */}
          <div className="flex justify-end mb-3 relative" ref={langRef}>
            <button
              type="button"
              onClick={() => setLangOpen((o) => !o)}
              aria-expanded={langOpen}
              aria-label={tn("toggleLanguage")}
              className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border border-gray-200 rounded-lg text-gray-600 hover:border-gray-400 transition-all cursor-pointer"
            >
              <Languages size={12} />
              <span>{tn(`languages.${locale}`)}</span>
            </button>
            {langOpen && (
              <div className="absolute right-0 top-9 w-52 bg-white border border-gray-200 shadow-2xl rounded-xl overflow-hidden z-50 max-h-80 overflow-y-auto">
                <div className="px-4 py-2.5 text-[9px] uppercase tracking-[0.2em] text-gray-400 font-semibold border-b border-gray-100">
                  {tn("languageLabel")}
                </div>
                {routing.locales.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => { switchLang(code); setLangOpen(false); }}
                    className={`w-full flex items-center justify-between px-4 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                      code === locale ? "bg-gray-100 text-gray-900 font-semibold" : "text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <span>{tn(`languages.${code}`)}</span>
                    {code === locale && <Check size={13} className="text-primary" strokeWidth={3} />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Tab Switcher (Sign In vs Sign Up) */}
          <div className="flex bg-gray-100/80 p-1 mb-4 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setIsLogin(true);
                setSignupStep("form");
                setError("");
              }}
              className={`flex-1 py-2 text-xs font-semibold transition-all duration-200 rounded-lg cursor-pointer ${
                isLogin ? "bg-white text-primary shadow-sm" : "text-primary-muted hover:text-primary"
              }`}
            >
              {t("signInTab")}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsLogin(false);
                setSignupStep("form");
                setError("");
              }}
              className={`flex-1 py-2 text-xs font-semibold transition-all duration-200 rounded-lg cursor-pointer ${
                !isLogin ? "bg-white text-primary shadow-sm" : "text-primary-muted hover:text-primary"
              }`}
            >
              {t("signUpTab")}
            </button>
          </div>

          {/* Error Message */}
          {error && (
            <div className="mb-4 p-3 text-xs bg-red-50 text-red-600 border border-red-200 rounded-lg flex items-start gap-2" role="alert">
              <X size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Sign In Form */}
          {isLogin && signupStep === "form" && (
            <form onSubmit={handleEmailAuth} className="space-y-4" noValidate>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("emailPlaceholder")}
                  className="w-full pl-10 pr-4 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                  autoComplete="email"
                  inputMode="email"
                  required
                  disabled={loading}
                />
              </div>

              {!otpLoginMode && (
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder={t("passwordPlaceholder")}
                    className="w-full pl-10 pr-12 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                    autoComplete="current-password"
                    required
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  disabled={loading || !email || (!otpLoginMode && !loginPassword)}
                  className="flex-1 py-3 text-sm font-semibold text-white bg-primary hover:bg-primary/90 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
                >
                  {loading ? (
                    <Loader2 size={16} className="mx-auto animate-spin" />
                  ) : otpLoginMode ? (
                    t("sendCode")
                  ) : (
                    t("signIn")
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                {!otpLoginMode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(email);
                      setResetStep("email");
                      setResetError("");
                      setResetOpen(true);
                    }}
                    className="font-medium text-primary/80 hover:text-primary transition-colors"
                  >
                    {t("forgotPassword")}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOtpLoginMode((m) => !m);
                    setError("");
                  }}
                  className="font-medium text-gray-500 hover:text-gray-800 transition-colors"
                >
                  {otpLoginMode ? t("usePasswordInstead") : t("useCodeInstead")}
                </button>
              </div>
            </form>
          )}

          {/* Sign Up Form - Step 1 */}
          {!isLogin && signupStep === "form" && (
            <form onSubmit={handleEmailAuth} className="space-y-4" noValidate>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t("fullNamePlaceholder")}
                  className="w-full pl-10 pr-4 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                  autoComplete="name"
                  required
                  disabled={loading}
                />
              </div>

              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("emailPlaceholder")}
                  className="w-full pl-10 pr-4 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                  autoComplete="email"
                  required
                  disabled={loading}
                />
              </div>

              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("passwordCreatePlaceholder")}
                  className="w-full pl-10 pr-12 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t("confirmPasswordPlaceholder")}
                  className={`w-full pl-10 pr-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white ${
                    confirmPassword && confirmPassword !== password ? "border-red-300" : "border-gray-300"
                  }`}
                  autoComplete="new-password"
                  required
                  disabled={loading}
                />
              </div>

              <p className="text-[11px] text-gray-500 -mt-1 pl-10">
                {t("passwordHint")}
              </p>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                />
                <span className="text-xs text-gray-600 leading-relaxed">
                  {t("agreeTermsPart1")}
                  <button
                    type="button"
                    onClick={() => openPolicy(locale, "terms")}
                    className="text-primary underline hover:text-primary/80"
                  >
                    {t("termsOfService")}
                  </button>
                  {t("agreeTermsPart2")}
                  <button
                    type="button"
                    onClick={() => openPolicy(locale, "privacy")}
                    className="text-primary underline hover:text-primary/80"
                  >
                    {t("privacyPolicy")}
                  </button>
                  {t("agreeTermsPart3")}
                </span>
              </label>

              <button
                type="submit"
                disabled={loading || !fullName || !email || !agreed || !password || !confirmPassword}
                className="w-full py-3 text-sm font-semibold text-white bg-primary hover:bg-primary/90 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
              >
                {loading ? <Loader2 size={16} className="mx-auto animate-spin" /> : t("sendCode")}
              </button>
            </form>
          )}

          {/* Step 2: OTP Verification — used by sign-up, and by sign-in for
              accounts that still authenticate with a code. */}
          {signupStep === "otp" && (
            <form onSubmit={handleVerifyOtpAndCreateAccount} className="space-y-4" noValidate>
              <p className="text-xs text-gray-500 text-center">
                {`${t("codeSentTo")} ${email}`}
              </p>

              <div className="flex gap-2 justify-center" role="group" aria-label="6-digit verification code">
                {Array.from({ length: 6 }, (_, i) => (
                  <input
                    key={i}
                    ref={(el) => { otpInputsRef.current[i] = el; }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={1}
                    value={otpCode[i]}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    onPaste={handleOtpPaste}
                    autoComplete="one-time-code"
                    className="h-12 w-12 text-center text-xl font-bold border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                    aria-label={`Digit ${i + 1}`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  disabled={loading || otpCode.some((d) => !d)}
                  className="flex-1 py-3 text-sm font-semibold text-white bg-primary hover:bg-primary/90 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
                >
                  {loading ? <Loader2 size={16} className="mx-auto animate-spin" /> : isLogin ? t("verifyAndSignIn") : t("verifyAndContinue")}
                </button>
              </div>

              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendTimer > 0 || resending}
                className="w-full py-2 text-xs font-medium text-primary/80 hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {resendTimer > 0 ? `${t("resendIn")} ${resendTimer}s` : resending ? t("sending") : t("resendCode")}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSignupStep("form");
                  setOtpCode(["", "", "", "", "", ""]);
                  setError("");
                }}
                className="w-full py-1 text-xs text-gray-500 hover:text-gray-800 transition-colors"
              >
                {t("backToSignIn")}
              </button>
            </form>
          )}

          {/* Password Reset Modal — OTP only */}
          {resetOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
              <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl p-6 animate-scale-in">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-gray-900">
                    {resetStep === "email" ? t("forgotPassword") : t("newPasswordTitle")}
                  </h3>
                  <button
                    type="button"
                    onClick={() => resetModal(false)}
                    aria-label="Close"
                    className="p-1 text-gray-400 hover:text-gray-600 rounded-lg transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>

                {resetStep === "email" ? (
                  <form onSubmit={handleSendResetCode} className="space-y-4" noValidate>
                    <p className="text-xs text-gray-500 text-center">{t("resetSub")}</p>

                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                      <input
                        type="email"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder={t("emailPlaceholder")}
                        className="w-full pl-10 pr-4 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                        autoComplete="email"
                        inputMode="email"
                        required
                        disabled={resetLoading}
                      />
                    </div>

                    {resetError && (
                      <div className="p-2 text-xs bg-red-50 text-red-600 border border-red-200 rounded-lg flex items-center gap-2" role="alert">
                        <X size={12} className="shrink-0" />
                        <span>{resetError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={resetLoading || !resetEmail}
                      className="w-full py-3 text-sm font-semibold text-white bg-primary hover:bg-primary/90 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
                    >
                      {resetLoading ? <Loader2 size={16} className="mx-auto animate-spin" /> : t("sendResetCode")}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleCompleteReset} className="space-y-4" noValidate>
                    <p className="text-xs text-gray-500 text-center">
                      {`${t("resetCodeSentTo")} `}
                      <span className="font-medium text-gray-800">{resetEmail}</span>
                    </p>

                    <div className="flex gap-2 justify-center" role="group" aria-label="6-digit reset code">
                      {Array.from({ length: 6 }, (_, i) => (
                        <input
                          key={i}
                          ref={(el) => { resetOtpRefs.current[i] = el; }}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={1}
                          value={resetCode[i]}
                          onChange={(e) => handleResetOtpChange(i, e.target.value)}
                          onKeyDown={(e) => handleResetOtpKeyDown(i, e)}
                          onPaste={handleResetOtpPaste}
                          autoComplete="one-time-code"
                          className="h-12 w-12 text-center text-xl font-bold border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                          aria-label={`Digit ${i + 1}`}
                          disabled={resetLoading}
                        />
                      ))}
                    </div>

                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-gray-400" />
                      <input
                        type={resetShowPassword ? "text" : "password"}
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder={t("passwordCreatePlaceholder")}
                        className="w-full pl-10 pr-12 py-3 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        disabled={resetLoading}
                      />
                      <button
                        type="button"
                        onClick={() => setResetShowPassword((p) => !p)}
                        aria-label={resetShowPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                      >
                        {resetShowPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>

                    <input
                      type={resetShowPassword ? "text" : "password"}
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      placeholder={t("confirmPasswordPlaceholder")}
                      className={`w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all bg-white ${
                        resetConfirmPassword && resetConfirmPassword !== resetNewPassword
                          ? "border-red-300"
                          : "border-gray-300"
                      }`}
                      autoComplete="new-password"
                      required
                      disabled={resetLoading}
                    />

                    <p className="text-[11px] text-gray-500 -mt-1 pl-10">
                      {t("passwordHint")}
                    </p>

                    {resetError && (
                      <div className="p-2 text-xs bg-red-50 text-red-600 border border-red-200 rounded-lg flex items-center gap-2" role="alert">
                        <X size={12} className="shrink-0" />
                        <span>{resetError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={
                        resetLoading ||
                        resetCode.some((d) => !d) ||
                        !resetNewPassword ||
                        !resetConfirmPassword
                      }
                      className="w-full py-3 text-sm font-semibold text-white bg-primary hover:bg-primary/90 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
                    >
                      {resetLoading ? <Loader2 size={16} className="mx-auto animate-spin" /> : t("updatePassword")}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setResetStep("email");
                        setResetError("");
                        setResetCode(["", "", "", "", "", ""]);
                      }}
                      className="w-full py-1 text-xs text-gray-500 hover:text-gray-800 transition-colors"
                    >
                      {t("useDifferentEmail")}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* Google Sign In */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-3 bg-white text-gray-400">{t("orContinueWith")}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <Image src="/google.svg" alt="Google" width={20} height={20} className="object-contain" />
            <span>{t("continueWithGoogle")}</span>
            {loading && <Loader2 size={16} className="animate-spin" />}
          </button>

          <p className="mt-6 text-center text-xs text-gray-500">
            {t("byContinuing")}{" "}
            <button
              type="button"
              onClick={() => openPolicy(locale, "terms")}
              className="text-primary underline hover:text-primary/80"
            >
              {t("termsOfService")}
            </button>
            {t("and")}
            <button
              type="button"
              onClick={() => openPolicy(locale, "privacy")}
              className="text-primary underline hover:text-primary/80"
            >
              {t("privacyPolicy")}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}