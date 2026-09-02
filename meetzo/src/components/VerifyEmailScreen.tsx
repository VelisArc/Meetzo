"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { MailCheck, RefreshCw, Loader2, LogOut } from "lucide-react";

export default function VerifyEmailScreen() {
  const t = useTranslations("verify");
  const { user, signOut, sendVerificationEmail, reloadUser } = useAuth();
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSend = async () => {
    setSending(true);
    setMessage(null);
    setError(null);
    try {
      await sendVerificationEmail();
      setMessage(t("sent"));
    } catch {
      setError(t("sendFailed"));
    }
    setSending(false);
  };

  const handleCheck = async () => {
    setChecking(true);
    setError(null);
    try {
      await reloadUser();
      if (user?.emailVerified) return;
      setMessage(t("stillNotVerified"));
    } catch {
      setError(t("checkFailed"));
    }
    setChecking(false);
  };

  const [signOutConfirm, setSignOutConfirm] = useState(false);

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-8 text-center relative">
        <div className="inline-flex items-center justify-center w-16 h-16 bg-primary/5 rounded-2xl mb-5">
          <MailCheck size={30} className="text-primary" />
        </div>
        <h1 className="text-xl font-bold text-primary mb-2">{t("title")}</h1>
        <p className="text-sm text-primary-muted mb-6">
          {t("desc", { email: user?.email ?? "" })}
        </p>

        {message && <p className="text-xs text-emerald-600 bg-emerald-50 rounded-lg px-3 py-2 mb-4">{message}</p>}
        {error && <p className="text-xs text-rose-500 bg-rose-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

        <button
          onClick={handleSend}
          disabled={sending}
          className="w-full py-3 text-sm font-semibold text-white bg-primary hover:bg-primary/90 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {sending ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {sending ? t("sending") : t("resend")}
        </button>

        <button
          onClick={handleCheck}
          disabled={checking}
          className="w-full mt-3 py-3 text-sm font-semibold text-primary border border-primary/20 hover:border-primary/50 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {checking ? <Loader2 size={16} className="animate-spin" /> : <MailCheck size={16} />}
          {checking ? t("checking") : t("continueVerified")}
        </button>

        <button
          onClick={() => setSignOutConfirm(true)}
          className="w-full mt-3 py-2 text-xs text-primary-muted hover:text-primary transition-all flex items-center justify-center gap-1.5"
        >
          <LogOut size={13} /> {t("signOut")}
        </button>

        {/* 2-Step Sign Out Confirmation Modal */}
        {signOutConfirm && (
          <div className="absolute inset-0 z-20 bg-white/95 backdrop-blur-sm rounded-2xl p-6 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-3">
              <LogOut size={20} />
            </div>
            <h3 className="text-sm font-bold text-primary mb-1">{t("signOut")}?</h3>
            <p className="text-xs text-primary-muted mb-5">
              Are you sure you want to sign out?
            </p>
            <div className="flex gap-2 w-full">
              <button
                onClick={() => setSignOutConfirm(false)}
                className="flex-1 py-2 text-xs font-semibold text-primary border border-primary/20 hover:bg-primary/5 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setSignOutConfirm(false);
                  void signOut();
                }}
                className="flex-1 py-2 text-xs font-semibold text-white bg-primary hover:bg-primary/90 rounded-lg shadow-sm transition-colors"
              >
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
