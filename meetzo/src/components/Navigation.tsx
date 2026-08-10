"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Heart, Search, MessageCircle, User, Flame } from "lucide-react";

const navItems = [
  { href: "/", icon: Flame, label: "Discover" },
  { href: "/browse", icon: Search, label: "Browse" },
  { href: "/matches", icon: Heart, label: "Matches" },
  { href: "/chat", icon: MessageCircle, label: "Chat" },
  { href: "/profile", icon: User, label: "Profile" },
];

export default function Navigation() {
  const pathname = usePathname();

  if (pathname === "/auth") return null;

  return (
    <>
      {/* Desktop Sidebar (Hidden on Mobile) */}
      <nav className="hidden md:flex flex-col w-64 h-full border-r border-gray-200 bg-white shadow-sm flex-none z-50">
        <div className="flex items-center gap-3 px-8 pt-8 pb-8 shrink-0">
          <img src="/icon.png" alt="Meetzo" className="h-10 w-10 rounded-xl shadow-md" />
          <span className="text-2xl font-black tracking-tight text-gray-900">Meetzo</span>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col gap-2">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group flex items-center gap-4 px-4 py-3.5 rounded-2xl transition-all duration-200 ${
                  isActive
                    ? "bg-primary-50 text-primary-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_1px_2px_rgba(0,0,0,0.05)] ring-1 ring-primary-100/50"
                    : "text-gray-500 hover:bg-gray-50 hover:text-gray-900"
                }`}
              >
                <div className={`flex items-center justify-center p-2 rounded-xl transition-colors ${isActive ? "bg-white shadow-sm" : "group-hover:bg-white group-hover:shadow-sm"}`}>
                  <Icon size={22} strokeWidth={isActive ? 2.5 : 2} className={isActive ? "text-primary-500" : "text-gray-400 group-hover:text-gray-600"} />
                </div>
                <span className={`text-[15px] font-semibold ${isActive ? "text-primary-700" : ""}`}>{item.label}</span>
                {isActive && (
                  <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary-500 animate-pulse" />
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile Bottom Bar (Hidden on Desktop) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 h-16 premium-glass border-t border-gray-200 z-50 flex items-center justify-around px-2">
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center w-16 h-full gap-1 transition-colors ${
                isActive ? "text-primary-600" : "text-gray-400"
              }`}
            >
              <div className={`relative flex items-center justify-center w-8 h-8 rounded-full transition-all ${isActive ? "bg-primary-50" : ""}`}>
                <Icon size={20} strokeWidth={isActive ? 2.5 : 2} className={isActive ? "text-primary-500" : ""} />
                {isActive && <span className="absolute top-0 right-0 w-1.5 h-1.5 rounded-full bg-primary-500 border border-white" />}
              </div>
              <span className={`text-[10px] font-medium ${isActive ? "font-bold" : ""}`}>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
