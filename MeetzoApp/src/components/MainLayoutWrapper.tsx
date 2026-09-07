"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { usePathname } from "@/i18n/navigation";
import { useAppStore } from "@/lib/store";

function WrapperContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const activeMatch = useAppStore((s) => s.activeMatch);
  const activeMatchId = useAppStore((s) => s.activeMatchId);
  
  const isChatRoute = pathname === "/chat" || pathname.startsWith("/chat/") || pathname.endsWith("/chat");
  const isAuthPage = pathname === "/auth" || pathname.startsWith("/auth/") || pathname.endsWith("/auth");

  const paddingClass = isChatRoute || isAuthPage 
    ? "" 
    : "pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0";

  return (
    <div className={`flex-1 min-h-0 ${isChatRoute ? "overflow-hidden" : "overflow-y-auto"} flex flex-col overscroll-none ${paddingClass}`}>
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
