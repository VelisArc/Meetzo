"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useAuth, AccountPendingDeletionError, type PendingDeletionChallenge } from "@/components/AuthProvider";
import { Mail, Lock, User, Eye, EyeOff, Shield, Users, Loader2, Languages, Check, X, ArrowLeft } from "lucide-react";
import { routing } from "@/i18n/routing";
import { getApiUrl } from "@/lib/api";
import { safeReturnUrl } from "@/lib/safeReturnUrl";

function passwordPolicyError(value: string): string | null {
  if (value.length < 8) return "Password must be at least 8 characters.";
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return "Use at least one letter and one number.";
  return null;
}

export default function AuthPage() {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations("auth");
  const security = useTranslations("accountSecurity");
  const support = useTranslations("supportCenter");
  const tn = useTranslations("nav");
  // The three facts on the panel are the landing page's, read from the same
  // namespace — the claim a visitor sees before signing in has to be the claim
  // they were given on /welcome, not a second copy that can drift from it.
  const tw = useTranslations("welcome");
  const { verifyEmailOTP, signInWithPassword, verifyTwoFactorLogin, reactivateAccount, resetPasswordWithOtp, signInWithGoogle, resetPassword } = useAuth();
  const searchParams = useSearchParams();
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);

  // Security / "forgot password" emails link straight into the reset modal.
  useEffect(() => {
    if (searchParams.get("reset") !== "1") return;
    setResetStep("email");
    setResetError("");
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
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  // TOTP step: set when the server answers the password check with a 2FA
  // challenge instead of a session. The challenge is single-use and expires
  // after a few minutes, so closing this screen simply restarts the flow.
  const [twoFactor, setTwoFactor] = useState<{ challenge: string; expiresInSeconds: number } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [pendingDeletion, setPendingDeletion] = useState<PendingDeletionChallenge | null>(null);
  const [supportSent, setSupportSent] = useState<string | null>(null);
  const [otpLoginMode, setOtpLoginMode] = useState(false);
  const [resetStep, setResetStep] = useState<"email" | "code">("email");
  const [resetCode, setResetCode] = useState<string[]>(["", "", "", "", "", ""]);
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetConfirmPassword, setResetConfirmPassword] = useState("");
  const [resetShowPassword, setResetShowPassword] = useState(false);
  const resetOtpRefs = useRef<(HTMLInputElement | null)[]>([]);

  // OTP Verification State
  const [otpCode, setOtpCode] = useState<string[]>(["", "", "", "", "", ""]);
  const [resendTimer, setResendTimer] = useState(0);
  const [resending, setResending] = useState(false);
  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // Password reset modal
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");

  // Resend Countdown Timer
  useEffect(() => {
    if (resendTimer <= 0) return;
    const timer = setInterval(() => {
      setResendTimer((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendTimer]);

  // The Google callback redirects here with ?error=… when it cannot finish the
  // sign-in. Nothing used to read it, so the page looked like the button had
  // done nothing at all.
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const supportToken = fragment.get("supportReactivate");
    if (supportToken) {
      setPendingDeletion({ reactivationToken: "", supportToken });
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setError("");
      return;
    }
    const reactToken = searchParams.get("reactivate");
    if (reactToken) {
      const until = searchParams.get("until") || undefined;
      const emailParam = searchParams.get("email") || undefined;
      const scheduledMs = Date.parse(searchParams.get("selfUntil") || until || "");
      const daysRemaining = Number.isFinite(scheduledMs)
        ? Math.max(1, Math.ceil((scheduledMs - Date.now()) / (24 * 60 * 60 * 1000)))
        : 30;
      setPendingDeletion({
        reactivationToken: reactToken,
        deletionScheduledAt: until,
        daysRemaining,
        email: emailParam,
      });
      setError("");
      return;
    }
    const code = searchParams.get("error");
    if (!code) return;
    if (code === "signups_paused") {
      setError("New sign-ups are paused right now. Please try again later.");
    } else if (code === "account_suspended") {
      setError("This account is suspended. You can submit an appeal.");
    } else if (code === "support_reactivation_required" || code === "account_pending_deletion") {
      setError("Contact customer support to reactivate your account before permanent deletion.");
    } else if (code === "account_deleted") {
      setError(t("accountPermanentlyDeleted"));
    } else if (code === "google_unverified") {
      setError("Google has not verified this email address, so it cannot be used to sign in.");
    } else if (code === "google_state") {
      setError("That sign-in link expired. Please tap Continue with Google again.");
    } else if (code === "google_failed") {
      setError("Google sign-in could not be completed. Please try again or use email.");
    } else {
      setError("Sign-in could not be completed. Please try again.");
    }
  }, [searchParams, t]);

  // Post-auth destination: honor ?returnUrl= (set by the discover page and the
  // public profile card for a shared-profile deep link) so signing in resumes
  // exactly where the visitor was headed instead of dropping them on the deck.
  // Only a same-site absolute path is accepted — never an open redirect. A
  // plain `startsWith("/")` check is not enough: browsers normalise `/\evil.com`
  // (and tab/newline variants) into `//evil.com`, so the value is resolved
  // against the current origin and the resulting origin must match exactly.
  // The href stays locale-free because the next-intl router prepends the locale.
  const goAfterAuth = () => {
    const rv = searchParams.get("returnUrl");
    router.push(safeReturnUrl(rv) ?? "/");
  };

  const sendOtpCode = async (targetEmail: string, signup = false): Promise<boolean> => {
    try {
      const res = await fetch(getApiUrl("/api/auth/email/send"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail.trim().toLowerCase(), ...(signup ? { signup: true } : {}) }),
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
      // Password is the primary sign-in method. Email-code sign-in remains
      // available for accounts that only ever used OTP.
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
          setError(err instanceof Error ? err.message : "Failed to send code.");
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
        const result = await signInWithPassword(cleanEmail, loginPassword);
        if (result.status === "reactivationRequired") {
          setPendingDeletion({
            reactivationToken: result.reactivationToken,
            supportToken: result.supportToken,
            deletionRequestedAt: result.deletionRequestedAt,
            deletionScheduledAt: result.deletionScheduledAt,
            daysRemaining: result.daysRemaining,
            email: result.email || cleanEmail,
          });
          setError("");
          return;
        }
        if (result.status === "twoFactorRequired") {
          setTwoFactor({ challenge: result.challenge, expiresInSeconds: result.expiresInSeconds });
          setTwoFactorCode("");
          setError("");
          return;
        }
        goAfterAuth();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Invalid email or password.");
      } finally {
        setLoading(false);
      }
      return;
    }

    // Sign up: validate the profile and password before sending the code.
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
      setError(err instanceof Error ? err.message : "Failed to initiate sign up.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpAndCreateAccount = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError("");
    const code = otpCode.join("").trim();
    if (code.length !== 6 || !/^\d{6}$/.test(code)) {
      setError(t("codeIncomplete"));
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
      // A new account has to finish onboarding first; an existing one resumes
      // wherever the visitor was headed.
      if (isLogin) {
        goAfterAuth();
      } else {
        router.push("/profile");
      }
    } catch (err: unknown) {
      if (err instanceof AccountPendingDeletionError) {
        setPendingDeletion(err.challenge);
        setError("");
        setLoading(false);
        return;
      }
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

  const handleTwoFactorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactor) return;
    const code = twoFactorCode.trim();
    if (!code) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await verifyTwoFactorLogin(twoFactor.challenge, code);
      setTwoFactor(null);
      setTwoFactorCode("");
      goAfterAuth();
    } catch (err: unknown) {
      if (err instanceof AccountPendingDeletionError) {
        setTwoFactor(null);
        setTwoFactorCode("");
        setPendingDeletion(err.challenge);
        setError("");
        return;
      }
      setError(err instanceof Error ? err.message : "Invalid authentication code.");
    } finally {
      setLoading(false);
    }
  };

  const handleActivatePendingAccount = async () => {
    if (!pendingDeletion) return;
    setLoading(true);
    setError("");
    try {
      await reactivateAccount(pendingDeletion.reactivationToken);
      setPendingDeletion(null);
      goAfterAuth();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("reactivationFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReactivationSupport = async () => {
    if (!pendingDeletion?.supportToken || loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(getApiUrl("/api/account/reactivation-support"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ supportToken: pendingDeletion.supportToken }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; ticketId?: string };
      if (!response.ok) throw new Error(data.error || security("failed"));
      setSupportSent(data.ticketId || "submitted");
      setPendingDeletion(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : security("failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError("");
    setLoading(true);
    try {
      await signInWithGoogle();
      // Google OAuth redirects to callback, which redirects to app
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
      setResetError(t("resetCodeIncomplete"));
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
    <div className="auth-screen fixed inset-0 z-50 flex h-[100dvh] min-h-0 flex-col bg-white lg:flex-row">
      {/* Left Branding Panel */}
      <div className="hidden lg:flex flex-col lg:w-[42%] xl:w-[45%] relative overflow-hidden shrink-0">
        <div className="absolute inset-0 bg-primary" />
        <div className="absolute inset-0 opacity-20">
          <div className="absolute top-[15%] left-[10%] h-72 w-72 bg-white rounded-full blur-[100px]" />
          <div className="absolute bottom-[10%] right-[5%] h-96 w-96 bg-white rounded-full blur-[120px]" />
          <div className="absolute top-[60%] left-[40%] h-48 w-48 bg-white rounded-full blur-[80px]" />
        </div>

        <div className="relative z-10 flex flex-col h-full px-10 xl:px-14 text-white">
          {/* Logo — click to go back to welcome. The next-intl Link prepends the
              active locale, so the href must stay locale-free. */}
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
              {tw("ctaBody")}
            </p>
            <div className="space-y-3">
              {[
                { icon: Users, text: tw("heroFactOne") },
                { icon: Shield, text: t("secureProfiles") },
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
      <div className="min-h-0 min-w-0 flex-1 flex flex-col overscroll-contain overflow-y-auto bg-gradient-to-b from-rose-50/60 via-white to-white px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-8 lg:px-10 xl:px-16">
        <div className="mx-auto my-auto w-full max-w-[440px] shrink-0 rounded-[28px] border border-rose-100 bg-white px-5 py-6 shadow-lg shadow-rose-950/5 sm:p-8">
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
            <h2 className="mb-1 text-2xl font-black tracking-tight text-gray-900">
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
              <span>{error}{/contact customer support/i.test(error) && <> <Link href="/support" className="font-bold underline">Open support</Link></>}</span>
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
                  className="w-full pl-10 pr-4 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                  autoComplete="email"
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
                    className="w-full pl-10 pr-12 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                    autoComplete="current-password"
                    required
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !email || (!otpLoginMode && !loginPassword)}
                className="w-full py-3 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
              >
                {loading ? (
                  <Loader2 size={16} className="mx-auto animate-spin" />
                ) : otpLoginMode ? (
                  t("sendCode")
                ) : (
                  t("signIn")
                )}
              </button>

              <div className="flex items-center justify-between gap-2 text-xs">
                {!otpLoginMode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(email);
                      setResetStep("email");
                      setResetError("");
                      resetModal(true);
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
                  className="w-full pl-10 pr-4 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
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
                  className="w-full pl-10 pr-4 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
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
                  className="w-full pl-10 pr-12 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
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
                  <Link href="/terms" className="text-primary underline hover:text-primary/80" target="_blank" rel="noopener noreferrer">
                    {t("termsOfService")}
                  </Link>
                  {t("agreeTermsPart2")}
                  <Link href="/privacy" className="text-primary underline hover:text-primary/80" target="_blank" rel="noopener noreferrer">
                    {t("privacyPolicy")}
                  </Link>
                  {t("agreeTermsPart3")}
                </span>
              </label>

              <button
                type="submit"
                disabled={loading || !fullName || !email || !agreed || !password || !confirmPassword}
                className="w-full py-3 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
              >
                {loading ? <Loader2 size={16} className="mx-auto animate-spin" /> : t("sendCode")}
              </button>
            </form>
          )}

          {/* Step 2: Email OTP (sign-up verification or passwordless sign-in) */}
          {signupStep === "otp" && (
            <form onSubmit={handleVerifyOtpAndCreateAccount} className="space-y-4" noValidate>
              <p className="text-xs text-gray-500 text-center">
                {`${t("codeSentTo")} ${email}`}
              </p>

              <div className="flex gap-2 justify-center" role="group" aria-label={t("otpGroupLabel")}>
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
                    className="h-12 w-12 text-center text-xl font-bold border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                    aria-label={t("digitLabel", { index: i + 1 })}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  disabled={loading || otpCode.some((d) => !d)}
                  className="flex-1 py-3 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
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
                        className="w-full pl-10 pr-4 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                        autoComplete="email"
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
                      className="w-full py-3 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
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

                    <div className="flex gap-2 justify-center" role="group" aria-label={t("resetCodeGroupLabel")}>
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
                          className="h-12 w-12 text-center text-xl font-bold border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                          aria-label={t("digitLabel", { index: i + 1 })}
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
                        className="w-full pl-10 pr-12 py-3 text-sm border border-slate-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-rose-600 focus:border-transparent transition-all bg-white"
                        autoComplete="new-password"
                        required
                        minLength={8}
                        disabled={resetLoading}
                      />
                      <button
                        type="button"
                        onClick={() => setResetShowPassword((p) => !p)}
                        aria-label={resetShowPassword ? "Hide password" : "Show password"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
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
                      className="w-full py-3 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-gray-200 disabled:text-gray-500 disabled:cursor-not-allowed rounded-xl transition-all"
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

          {/* Two-factor step (shown after the password is accepted for 2FA accounts) */}
          {twoFactor && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("twoFactorTitle")}>
              <form onSubmit={handleTwoFactorSubmit} className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6" noValidate>
                <div className="flex items-center gap-3 mb-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                    <Shield size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">{t("twoFactorTitle")}</h3>
                    <p className="text-[11px] text-gray-500">{t("twoFactorDesc")}</p>
                  </div>
                </div>
                {error && (
                  <div className="mb-3 p-2 text-xs bg-red-50 text-red-600 border border-red-200 rounded-lg flex items-start gap-2" role="alert">
                    <X size={12} className="shrink-0 mt-0.5" />
                    <span>{error}{/contact customer support/i.test(error) && <> <Link href="/support" className="font-bold underline">Open support</Link></>}</span>
                  </div>
                )}
                <label htmlFor="2fa-code" className="mb-1 block text-xs font-semibold text-gray-700">
                  {t("twoFactorCodeLabel")}
                </label>
                <input
                  id="2fa-code"
                  type="text"
                  inputMode="text"
                  autoComplete="one-time-code"
                  autoFocus
                  value={twoFactorCode}
                  onChange={(e) => setTwoFactorCode(e.target.value)}
                  placeholder={t("twoFactorPlaceholder")}
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-lg font-semibold tracking-widest outline-none focus:ring-2 focus:ring-rose-600"
                  disabled={loading}
                />
                <button
                  type="submit"
                  disabled={loading || !twoFactorCode.trim()}
                  className="mt-4 w-full py-3 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-gray-200 disabled:text-gray-500 rounded-xl transition-all"
                >
                  {loading ? <Loader2 size={16} className="mx-auto animate-spin" /> : "Verify & sign in"}
                </button>
                <button
                  type="button"
                  onClick={() => { setTwoFactor(null); setTwoFactorCode(""); setError(""); }}
                  className="mt-2 w-full py-2 text-xs text-gray-500 hover:text-gray-800"
                >
                  Cancel and use another method
                </button>
              </form>
            </div>
          )}

          {/* Pending deletion reactivation modal */}
          {pendingDeletion && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("pendingDeletionTitle")}>
              <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-amber-200 p-6">
                <div className="flex items-start gap-3 mb-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                    <Shield size={22} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-gray-900">{pendingDeletion.supportToken ? security("supportTitle") : t("pendingDeletionTitle")}</h3>
                    {pendingDeletion.email && (
                      <p className="text-xs font-semibold text-gray-600 mt-0.5">{pendingDeletion.email}</p>
                    )}
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-gray-600 mb-3">
                  {pendingDeletion.supportToken ? security("supportHelp") : t("pendingDeletionDesc")}
                </p>
                {!pendingDeletion.supportToken && <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 mb-4">
                  {t("pendingDeletionDays", {
                    days: pendingDeletion.daysRemaining ?? 30,
                    date: pendingDeletion.deletionScheduledAt
                      ? new Date(pendingDeletion.deletionScheduledAt).toLocaleDateString()
                      : "",
                  })}
                </div>}
                {error && (
                  <div className="mb-3 p-2.5 text-xs bg-red-50 text-red-600 border border-red-200 rounded-xl flex items-start gap-2" role="alert">
                    <X size={14} className="shrink-0 mt-0.5" />
                    <span>{error}{/contact customer support/i.test(error) && <> <Link href="/support" className="font-bold underline">Open support</Link></>}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={pendingDeletion.supportToken ? handleRequestReactivationSupport : handleActivatePendingAccount}
                  disabled={loading}
                  className="w-full py-3 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-500 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : pendingDeletion.supportToken ? security("supportSubmit") : t("activateAccountBtn")}
                </button>
                <button
                  type="button"
                  onClick={() => { setPendingDeletion(null); setError(""); }}
                  className="mt-2 w-full py-2 text-xs font-medium text-gray-500 hover:text-gray-800 cursor-pointer"
                >
                  {t("cancelBackToLogin")}
                </button>
              </div>
            </div>
          )}
          {supportSent && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
              <div className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6">
                <p role="status" className="text-sm text-gray-800">{security("supportSent")}</p>
                {supportSent !== "submitted" && <p className="break-all font-mono text-xs text-gray-600">{supportSent}</p>}
                <button className="w-full rounded-xl bg-primary p-3 text-sm font-semibold text-white" onClick={() => setSupportSent(null)}>{security("confirm")}</button>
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

          {/* One agreement statement, not two: the sign-up form's checkbox
              already carries the same links right above this. */}
          <Link href="/support" className="mt-5 flex min-h-11 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 px-4 text-sm font-bold text-rose-800 hover:bg-rose-100">{support("title")}</Link>
          {!(!isLogin && signupStep === "form") && (
            <p className="mt-6 text-center text-xs text-gray-500">
              {t("byContinuing")}{" "}
              <Link href="/terms" className="text-primary underline hover:text-primary/80" target="_blank" rel="noopener noreferrer">
                {t("termsOfService")}
              </Link>
              {t("and")}
              <Link href="/privacy" className="text-primary underline hover:text-primary/80" target="_blank" rel="noopener noreferrer">
                {t("privacyPolicy")}
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
