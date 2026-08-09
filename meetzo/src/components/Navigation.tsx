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

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-surface-border bg-surface/95 backdrop-blur-xl md:top-0 md:bottom-auto md:border-t-0 md:border-b">
      <div className="mx-auto flex max-w-lg items-center justify-around px-2 py-1.5 md:max-w-2xl md:justify-center md:gap-6">
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`group relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-2 transition-all md:flex-row md:gap-2 ${
                isActive
                  ? "text-primary-400"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              {isActive && (
                <span className="absolute -top-1 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full bg-primary-500 md:-bottom-1.5 md:top-auto" />
              )}
              <div className={`rounded-xl p-2 transition-all ${isActive ? "bg-primary-500/15" : "group-hover:bg-white/5"}`}>
                <Icon size={20} strokeWidth={isActive ? 2.5 : 1.8} />
              </div>
              <span className={`text-[10px] font-medium ${isActive ? "font-semibold" : ""}`}>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
