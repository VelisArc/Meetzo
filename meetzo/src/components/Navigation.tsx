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
    <nav className="fixed bottom-0 left-0 right-0 z-50 md:top-0 md:bottom-auto">
      <div className="mx-auto max-w-lg md:max-w-2xl">
        <div className="mx-3 mb-3 rounded-2xl glass-strong shadow-lg shadow-black/30 md:mx-0 md:mb-0 md:rounded-none md:shadow-none md:border-b md:border-white/5">
          <div className="flex items-center justify-around px-1 py-1.5 md:justify-center md:gap-2 md:py-2">
            {navItems.map((item) => {
              const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`group relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-2 transition-all duration-200 md:flex-row md:gap-2.5 md:px-4 ${
                    isActive
                      ? "text-primary-400"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                >
                  <div className={`relative rounded-xl p-2 transition-all duration-200 ${
                    isActive
                      ? "bg-gradient-to-br from-primary-500/20 to-accent-500/20 shadow-sm"
                      : "group-hover:bg-white/5"
                  }`}>
                    <Icon size={20} strokeWidth={isActive ? 2.2 : 1.6} />
                    {isActive && (
                      <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-primary-400 animate-pulse" />
                    )}
                  </div>
                  <span className={`text-[10px] font-medium transition-all duration-200 ${
                    isActive ? "font-semibold" : ""
                  }`}>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
