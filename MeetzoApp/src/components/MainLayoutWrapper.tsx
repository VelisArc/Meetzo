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

  const normalizedPath = pathname ? pathname.replace(/^\/[a-z]{2}(\/|$)/, "/") : "/";
  const isChatRoute = normalizedPath === "/chat" || normalizedPath.startsWith("/chat/") || normalizedPath.endsWith("/chat");
  const isAuthPage = normalizedPath === "/auth" || normalizedPath.startsWith("/auth/") || normalizedPath.endsWith("/auth");
  const isDiscoverRoute = normalizedPath === "/" || normalizedPath === "" || normalizedPath === "/en" || normalizedPath === "/en/";
  const isFullViewportRoute = isChatRoute || isAuthPage || isDiscoverRoute;
  // The admin console hides the bottom nav and handles its own safe-area
  // padding, so the shell's nav spacer must not be applied there.
  const isAdminRoute = normalizedPath === "/admin" || normalizedPath.startsWith("/admin/");

  const paddingClass = isFullViewportRoute || isAdminRoute
    ? "" 
    : "pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0";

  return (
    <div className={`flex-1 min-h-0 min-w-0 w-full max-w-full overflow-x-hidden ${isFullViewportRoute || isAdminRoute ? "overflow-hidden" : "overflow-y-auto"} flex flex-col overscroll-none ${paddingClass}`}>
      {children}
    </div>
  );
}

export default function MainLayoutWrapper({ children }: { children: React.ReactNode }) {
  return (
    <WrapperContent>{children}</WrapperContent>
  );
}
