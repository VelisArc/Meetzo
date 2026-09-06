"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { usePathname } from "@/i18n/navigation";
import { useAppStore } from "@/lib/store";

function WrapperContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const activeMatch = useAppStore((s) => s.activeMatch);
  
  const isChatWindow = pathname.includes("/chat") && !!activeMatch;
  const isAuthPage = pathname === "/auth";

  const paddingClass = isChatWindow || isAuthPage 
    ? "" 
    : "pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0";

  const overflowClass = isChatWindow ? "overflow-hidden" : "overflow-y-auto";

  return (
    <div className={`flex h-full min-h-0 flex-1 flex-col overscroll-none ${overflowClass} ${paddingClass}`}>
      {children}
    </div>
  );
}

export default function MainLayoutWrapper({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      PushNotifications.checkPermissions().then((status) => {
        // If they haven't explicitly granted/denied, or if they cancelled it before (prompt), ask again.
        if (status.receive === 'prompt') {
          PushNotifications.requestPermissions().catch(() => {});
        }
      }).catch(() => {});
    }
  }, []);

  return (
    <WrapperContent>{children}</WrapperContent>
  );
}
