"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Flame, Search, Heart, MessageCircle, User } from "lucide-react";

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
      {/* Desktop Sidebar */}
      <nav className="hidden md:flex fixed left-0 top-0 bottom-0 w-20 lg:w-64 bg-gray-900 flex-col z-50">
        {/* Logo */}
        <div className="flex items-center justify-center lg:justify-start lg:gap-3 px-5 py-6 border-b border-white/10">
          <img src="/icon.png" alt="" className="h-9 w-9 object-contain shrink-0" />
          <span className="hidden lg:block text-xl font-black text-white tracking-tight">Meetzo</span>
        </div>

        {/* Nav Items - Top Aligned */}
        <div className="flex-1 flex flex-col justify-start gap-2 px-3 mt-6">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-center lg:justify-start lg:gap-4 px-4 py-3.5 rounded-xl transition-all duration-200 ${
                  isActive
                    ? "bg-white/10 text-white font-bold shadow-sm"
                    : "text-gray-400 hover:text-white hover:bg-white/5 font-medium"
                }`}
              >
                <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
                <span className="hidden lg:block text-[15px]">{item.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Bottom */}
        <div className="px-3 pb-5">
          <Link
            href="/premium"
            className="flex items-center justify-center lg:justify-start lg:gap-3 px-3 py-3 text-amber-400 hover:bg-white/5 transition-all"
          >
            <span className="text-lg">👑</span>
            <span className="hidden lg:block text-sm font-medium">Premium</span>
          </Link>
        </div>
      </nav>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-200">
        <div className="flex items-center justify-around py-2">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 px-3 py-1.5 transition-all ${
                  isActive ? "text-primary-500" : "text-gray-400"
                }`}
              >
                <Icon size={20} strokeWidth={isActive ? 2.2 : 1.6} />
                <span className="text-[10px] font-medium">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
