"use client";

import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { usePathname } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function WrapperContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  
  const isChatWindow = pathname === "/chat" && searchParams?.get("match");
  const isAuthPage = pathname === "/auth";

  const paddingClass = isChatWindow || isAuthPage 
    ? "" 
    : "pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0";

  return (
    <div className={`flex-1 min-h-0 overflow-y-auto flex flex-col overscroll-none ${paddingClass}`}>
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
    <Suspense fallback={<div className="flex-1 min-h-0 overflow-y-auto flex flex-col overscroll-none pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0">{children}</div>}>
      <WrapperContent>{children}</WrapperContent>
    </Suspense>
  );
}
