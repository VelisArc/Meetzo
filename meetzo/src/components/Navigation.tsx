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
    <nav className="fixed bottom-0 left-0 right-0 z-50 md:top-0 md:bottom-0 md:w-64 md:right-auto md:border-r md:border-gray-100 md:bg-white/90 md:backdrop-blur-md">
      <div className="w-full h-full flex flex-col">
        {/* Desktop Logo */}
        <div className="hidden md:flex items-center gap-3 px-8 pt-8 pb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-bg shadow-md shadow-primary-500/30">
            <Heart size={20} className="text-white" fill="currentColor" />
          </div>
          <span className="text-2xl font-black text-gray-900 tracking-tight">Meetzo</span>
        </div>

        <div className="mx-3 mb-3 rounded-2xl glass-strong shadow-lg shadow-black/5 md:mx-0 md:mb-0 md:rounded-none md:shadow-none md:bg-transparent md:border-none md:flex-1 md:overflow-y-auto">
          <div className="flex items-center justify-around px-1 py-1.5 md:flex-col md:items-stretch md:justify-start md:gap-2 md:p-6">
            {navItems.map((item) => {
              const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`group relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-2 transition-all duration-200 md:flex-row md:gap-4 md:px-4 md:py-3 ${
                    isActive
                      ? "text-primary-500 bg-primary-50/50 md:bg-primary-50"
                      : "text-gray-400 hover:text-gray-600 md:hover:bg-gray-50"
                  }`}
                >
                  <div className={`relative rounded-xl p-2 transition-all duration-200 ${
                    isActive
                      ? "bg-primary-50 md:bg-white shadow-sm"
                      : "group-hover:bg-gray-50 md:group-hover:bg-white md:group-hover:shadow-sm"
                  }`}>
                    <Icon size={20} strokeWidth={isActive ? 2.2 : 1.6} className={isActive ? "text-primary-500" : "text-gray-500 group-hover:text-gray-700"} />
                    {isActive && (
                      <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-primary-400 animate-pulse" />
                    )}
                  </div>
                  <span className={`text-[10px] md:text-sm font-medium transition-all duration-200 ${
                    isActive ? "font-bold text-primary-600" : "md:text-gray-600"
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
