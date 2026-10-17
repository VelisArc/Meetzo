"use client";

import { useEffect } from "react";
import { usePathname } from "@/i18n/navigation";

function WrapperContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    window.scrollTo(0, 0);
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
  }, [pathname]);

  const isChatRoute = pathname === "/chat" || pathname.startsWith("/chat/") || pathname.endsWith("/chat");
  const isAuthPage = pathname === "/auth" || pathname.startsWith("/auth/") || pathname.endsWith("/auth");
  const isDiscoverRoute = pathname === "/" || pathname === "";
  const isFullViewportRoute = isChatRoute || isAuthPage || isDiscoverRoute;

  const paddingClass = isFullViewportRoute
    ? "" 
    : "pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0";

  return (
    <div className={`flex-1 min-h-0 min-w-0 w-full max-w-full overflow-x-hidden ${isFullViewportRoute ? "overflow-hidden" : "overflow-y-auto"} flex flex-col overscroll-none ${paddingClass}`}>
      {children}
    </div>
  );
}

export default function MainLayoutWrapper({ children }: { children: React.ReactNode }) {
  return (
    <WrapperContent>{children}</WrapperContent>
  );
}
