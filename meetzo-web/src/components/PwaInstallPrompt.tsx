"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "framer-motion";
import { X, Download, Smartphone, ExternalLink } from "lucide-react";
import { PLAY_STORE_URL } from "@/lib/appLinks";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Manual install UI, opened from Settings ("Install app") via the
// "meetzo:open-pwa-install" window event.
//
// Deliberately does NOT call preventDefault() on beforeinstallprompt and has
// no auto-show timers: suppressing Chrome's native banner without ever
// calling prompt() logs "Banner not shown..." console noise. Here the banner
// only ever appears after an explicit user tap, and every Install tap calls
// prompt() — so the warning is impossible.

export const PWA_OPEN_EVENT = "meetzo:open-pwa-install";

export default function PwaInstallPrompt() {
  const t = useTranslations("common");
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Register the service worker for offline support and PWA installability.
    // Push setup registers it again on demand; doing it here means the app
    // still works offline when the user never grants notification permission.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Offline support is best-effort — never block the UI.
      });
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) {
      setInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    // Store the event WITHOUT preventDefault so Chrome keeps its native
    // banner behavior and no console warning is ever produced.
    const handleBeforeInstallPrompt = (e: Event) => {
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setVisible(false);
      setDeferredPrompt(null);
    };

    const handleOpen = () => setVisible(true);

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener(PWA_OPEN_EVENT, handleOpen);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener(PWA_OPEN_EVENT, handleOpen);
    };
  }, []);

  const handleInstall = useCallback(async () => {
    const evt = deferredPrompt;
    if (!evt) return;
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      if (outcome === "accepted") {
        setInstalled(true);
        setVisible(false);
      }
    } catch {
      /* prompt unavailable */
    }
  }, [deferredPrompt]);

  const handleDismiss = useCallback(() => {
    setVisible(false);
  }, []);

  const showIos = isIos && !deferredPrompt;

  return (
    <AnimatePresence>
      {visible && !installed && (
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
              {!showIos && deferredPrompt ? (
                <>
                  <button
                    onClick={handleInstall}
                    className="px-3.5 py-2 rounded-full text-[11px] font-bold text-white bg-primary hover:bg-primary/90 transition-colors flex items-center gap-1"
                  >
                    <Download size={12} />
                    {t("pwaInstall")}
                  </button>
                  <button
                    onClick={handleDismiss}
                    className="text-[10px] font-medium text-primary-muted hover:text-primary transition-colors flex items-center gap-0.5 px-1"
                  >
                    <X size={11} />
                    {t("pwaLater")}
                  </button>
                </>
              ) : (
                <>
                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleDismiss}
                    className="px-3.5 py-2 rounded-full text-[11px] font-bold text-white bg-primary hover:bg-primary/90 transition-colors flex items-center gap-1"
                  >
                    <ExternalLink size={12} />
                    Get Android App
                  </a>
                  <button
                    onClick={handleDismiss}
                    className="text-[10px] font-medium text-primary-muted hover:text-primary transition-colors flex items-center gap-0.5 px-1"
                  >
                    <X size={11} />
                    {t("close")}
                  </button>
                </>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
      );
}
