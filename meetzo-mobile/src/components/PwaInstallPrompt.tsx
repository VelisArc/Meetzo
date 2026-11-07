"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "framer-motion";
import { Capacitor } from "@capacitor/core";
import { X, Download, Smartphone } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Show the prompt shortly after the page loads / installability is detected,
// and automatically dismiss it after a few seconds if the user ignores it.
const PROMPT_DELAY_MS = 2500;
const AUTO_HIDE_MS = 5000;
const DISMISS_KEY = "meetzo_pwa_prompt_dismissed";

export default function PwaInstallPrompt() {
  const t = useTranslations("common");
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // The native binary is already installed — an "Install app" banner is
    // meaningless (and impossible) inside the Capacitor WebView.
    if (Capacitor.isNativePlatform()) {
      setInstalled(true);
      return;
    }

    // Already running as an installed PWA — never prompt.
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) {
      setInstalled(true);
      return;
    }

    try {
      if (sessionStorage.getItem(DISMISS_KEY)) {
        setDismissed(true);
        return;
      }
    } catch {
      // Storage blocked (private mode/WebView policy): treat as not dismissed.
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const ios = /iphone|ipad|ipod/.test(ua);
    setIsIos(ios);

    const scheduleShow = () => {
      if (showTimer.current || hideTimer.current || dismissed || installed) return;
      showTimer.current = setTimeout(() => {
        showTimer.current = null;
        setVisible(true);
        // Auto-hide after AUTO_HIDE_MS unless the user interacts first.
        hideTimer.current = setTimeout(() => {
          hideTimer.current = null;
          setVisible(false);
          try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage blocked */ }
        }, AUTO_HIDE_MS);
      }, PROMPT_DELAY_MS);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      // Suppress Chrome's native mini-infobar — we render our own UI and call
      // prompt() when the user taps Install. preventDefault keeps the event
      // deferred and reusable.
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      scheduleShow();
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setVisible(false);
      setDeferredPrompt(null);
      if (showTimer.current) clearTimeout(showTimer.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // iOS Safari never fires beforeinstallprompt — surface manual instructions.
    if (ios) scheduleShow();

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      if (showTimer.current) clearTimeout(showTimer.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancelHide = useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const handleInstall = useCallback(async () => {
    cancelHide();
    setVisible(false);
    setDismissed(true);
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage blocked */ }
    const evt = deferredPrompt;
    if (!evt) return;
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      if (outcome === "accepted") setInstalled(true);
    } catch {
      /* prompt unavailable */
    }
  }, [deferredPrompt, cancelHide]);

  const handleDismiss = useCallback(() => {
    cancelHide();
    setVisible(false);
    setDismissed(true);
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage blocked */ }
  }, [cancelHide]);

  const showIos = isIos && !deferredPrompt;

  return (
    <AnimatePresence>
      {visible && !installed && !dismissed && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: "spring", stiffness: 320, damping: 30 }}
          className="fixed inset-x-0 bottom-24 lg:bottom-8 z-[70] flex justify-center px-4 pointer-events-none"
        >
          <div className="pointer-events-auto w-full max-w-sm bg-white border border-primary/10 rounded-2xl shadow-2xl p-3.5 flex items-center gap-3">
            {/* App icon */}
            <div className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon-192.png?v=2" alt="Meetzo" className="w-11 h-11 rounded-xl object-cover" />
            </div>

            {/* Copy */}
            <div className="flex-1 min-w-0">
              <h3 className="text-xs font-bold text-primary leading-tight flex items-center gap-1.5">
                {showIos ? <Smartphone size={13} className="text-primary/60 shrink-0" /> : <Download size={13} className="text-primary/60 shrink-0" />}
                <span className="truncate">{showIos ? t("pwaIosTitle") : t("pwaTitle")}</span>
              </h3>
              <p className="text-[11px] text-primary-muted mt-0.5 leading-snug line-clamp-2">
                {showIos ? t("pwaIosDesc") : t("pwaDesc")}
              </p>
            </div>

            {/* Actions */}
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              {showIos ? (
                <button
                  onClick={handleDismiss}
                  className="px-3.5 py-2 rounded-full text-[11px] font-bold text-white bg-primary hover:bg-primary/90 transition-colors"
                >
                  {t("pwaInstall")}
                </button>
              ) : (
                <button
                  onClick={handleInstall}
                  className="px-3.5 py-2 rounded-full text-[11px] font-bold text-white bg-primary hover:bg-primary/90 transition-colors flex items-center gap-1"
                >
                  <Download size={12} />
                  {t("pwaInstall")}
                </button>
              )}
              <button
                onClick={handleDismiss}
                className="text-[10px] font-medium text-primary-muted hover:text-primary transition-colors flex items-center gap-0.5 px-1"
              >
                <X size={11} />
                {t("pwaLater")}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
