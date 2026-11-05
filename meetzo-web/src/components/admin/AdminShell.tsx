"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Shield,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useAdmin } from "./AdminProvider";
import {
  ADMIN_NAV,
  NAV_GROUPS,
  ROLE_LABEL,
  ROLE_TONE,
  type AdminNavItem,
} from "./types";
import { Avatar, Btn, Chip, inputCls } from "./ui";

export const ADMIN_REFRESH_EVENT = "meetzo:admin-refresh";

/** Pages that hold their own data subscribe so the header refresh hits them. */
export function useAdminRefreshSignal(handler: () => void) {
  useEffect(() => {
    const listener = () => handler();
    window.addEventListener(ADMIN_REFRESH_EVENT, listener);
    return () => window.removeEventListener(ADMIN_REFRESH_EVENT, listener);
  }, [handler]);
}

function matchNav(pathname: string): AdminNavItem | null {
  const exact = ADMIN_NAV.find((item) => item.href === pathname);
  if (exact) return exact;
  const nested = ADMIN_NAV
    .filter((item) => item.href !== "/admin" && pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length);
  return nested[0] || null;
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, role, can, overview, overviewLoading, refreshOverview, prefs, updatePrefs } = useAdmin();
  const [search, setSearch] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const current = matchNav(pathname);
  const collapsed = prefs.sidebarCollapsed;

  const visible = useMemo(() => ADMIN_NAV.filter((item) => can(item.permission)), [can]);
  const groups = useMemo(
    () => NAV_GROUPS
      .map((group) => ({ group, items: visible.filter((item) => item.group === group) }))
      .filter((entry) => entry.items.length > 0),
    [visible],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setMobileNav(false);
  }, [pathname]);

  const submitSearch = () => {
    const q = search.trim();
    router.push(q ? `/admin/users?q=${encodeURIComponent(q)}` : "/admin/users");
  };

  const refreshAll = () => {
    void refreshOverview();
    window.dispatchEvent(new Event(ADMIN_REFRESH_EVENT));
  };

  const queueCount = (item: AdminNavItem): number => {
    if (!item.countKey || !overview) return 0;
    return overview.queues[item.countKey] || 0;
  };

  const roleTone = ROLE_TONE[role] || "neutral";
  const lastSync = overview?.generatedAt || null;

  const navContent = (
    <>
      <div className="flex shrink-0 items-center gap-2.5 border-b border-black/[0.06] px-4 py-3.5">
        {!collapsed && (
          <div className="min-w-0">
            <p className="font-serif text-[15px] font-bold leading-none tracking-tight text-primary">Meetzo</p>
            <p className="mt-1 text-[8.5px] font-bold uppercase tracking-[0.24em] text-primary-muted">Admin console</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => updatePrefs({ sidebarCollapsed: !collapsed })}
          className="ml-auto hidden h-7 w-7 items-center justify-center text-primary/35 transition-colors hover:bg-black/[0.04] hover:text-primary lg:flex"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label="Toggle sidebar"
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
        <button
          type="button"
          onClick={() => setMobileNav(false)}
          className="ml-auto flex h-7 w-7 items-center justify-center text-primary/45 transition-colors hover:bg-black/[0.04] hover:text-primary lg:hidden"
          aria-label="Close menu"
        >
          <X size={15} />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {groups.map(({ group, items }) => (
          <div key={group}>
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[9px] font-bold uppercase tracking-[0.22em] text-primary/35">{group}</p>
            )}
            <div className="space-y-0.5">
              {items.map((item) => {
                const active = current?.id === item.id;
                const count = queueCount(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => router.push(item.href)}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    className={`group relative flex w-full items-center gap-2.5 px-3 py-2 text-left text-[11.5px] font-semibold transition-[background-color,color,transform] duration-200 ${
                      active
                        ? "bg-primary text-white shadow-[0_6px_16px_-12px_rgba(26,26,26,0.7)]"
                        : "text-primary-muted hover:translate-x-[1px] hover:bg-black/[0.04] hover:text-primary"
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`absolute inset-y-1.5 left-0 w-[2px] bg-accent transition-opacity duration-200 ${active ? "opacity-100" : "opacity-0"}`}
                    />
                    <item.icon size={14} strokeWidth={active ? 2.3 : 1.8} className="shrink-0" />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                    {!collapsed && count > 0 && (
                      <span
                        className={`min-w-[20px] px-1 py-[1px] text-center text-[9px] font-bold tabular-nums transition-colors ${
                          active ? "bg-white/20 text-white" : "bg-black/[0.06] text-primary/60 group-hover:bg-black/[0.09]"
                        }`}
                      >
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                    {collapsed && count > 0 && (
                      <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-rose-500" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-black/[0.06] px-3 py-3">
        <div className={`flex items-center gap-2.5 ${collapsed ? "justify-center" : ""}`}>
          <span className="relative shrink-0">
            <Avatar size="sm" name={user.displayName} ring />
            <span className="absolute -bottom-[1px] -right-[1px] h-2 w-2 border-2 border-surface bg-emerald-500" />
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-primary">{ROLE_LABEL[role]}</p>
              <p className="truncate font-mono text-[9.5px] text-primary-muted">{user.uid.slice(0, 14)}…</p>
            </div>
          )}
          {!collapsed && <span className="shrink-0 text-[8px] font-bold uppercase tracking-[0.16em] text-emerald-600">Live</span>}
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-surface-muted text-primary">
      <aside
        className={`hidden h-full shrink-0 flex-col border-r border-black/[0.07] bg-surface lg:flex ${collapsed ? "w-[68px]" : "w-64"} transition-[width] duration-200`}
      >
        <div className="h-[3px] w-full shrink-0 bg-accent" />
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-[85] flex bg-black/50 backdrop-blur-sm lg:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setMobileNav(false); }}>
          <aside className="admin-fade flex h-full w-[270px] flex-col border-r border-black/[0.07] bg-surface">
            {navContent}
          </aside>
        </div>
      )}

      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <header className="relative shrink-0 border-b border-black/[0.06] bg-surface">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-accent lg:hidden" />
          <div className="flex items-center gap-2.5 px-4 pt-[calc(0.9rem+env(safe-area-inset-top))] pb-3 lg:px-8 lg:py-3.5">
            <button
              type="button"
              onClick={() => setMobileNav(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center border border-black/[0.08] text-primary-muted lg:hidden"
              aria-label="Open menu"
            >
              <Menu size={15} />
            </button>

            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[8.5px] font-bold uppercase tracking-[0.24em] text-primary/40">
                <span aria-hidden className="block h-[2px] w-3 bg-accent" />
                {current?.group || "Overview"}
              </p>
              <h1 className="mt-1 truncate font-serif text-[18px] font-bold leading-tight tracking-tight text-primary lg:text-[21px]">
                {current?.label || "Admin console"}
              </h1>
              <p className="hidden truncate pt-0.5 text-[10.5px] text-primary-muted sm:block">
                {current?.blurb || "Meetzo operations, moderation and configuration."}
              </p>
            </div>

            <div className="relative hidden w-56 shrink-0 xl:block">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-primary/35" />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") submitSearch(); }}
                placeholder="Search members  /"
                className={`${inputCls} py-1.5 pl-8 text-[10.5px]`}
              />
            </div>

            <span className="hidden shrink-0 sm:block">
              <Chip tone={roleTone} dot>{ROLE_LABEL[role]}</Chip>
            </span>

            <span className="hidden shrink-0 items-center gap-1.5 text-[10px] font-medium text-primary-muted md:flex">
              {overviewLoading ? (
                <>
                  <span className="h-1.5 w-1.5 animate-pulse bg-emerald-500" />
                  Syncing…
                </>
              ) : lastSync ? (
                <>
                  <Clock size={11} className="text-primary/35" />
                  {new Date(lastSync).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                </>
              ) : null}
            </span>

            <Btn
              size="sm"
              variant="secondary"
              onClick={refreshAll}
              disabled={overviewLoading}
              icon={<RefreshCw size={13} className={overviewLoading ? "animate-spin" : ""} />}
              title="Refresh data"
            >
              <span className="hidden sm:inline">Refresh</span>
            </Btn>
            <Btn size="sm" variant="ghost" onClick={() => router.push("/")} icon={<LogOut size={13} />} title="Exit console">
              <span className="hidden md:inline">Exit</span>
            </Btn>
          </div>

          <nav className="flex snap-x gap-1.5 overflow-x-auto px-4 pb-2.5 [-ms-overflow-style:none] [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden">
            {visible.map((item) => {
              const active = current?.id === item.id;
              const count = queueCount(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => router.push(item.href)}
                  data-active={active}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 snap-start items-center gap-1.5 border px-2.5 py-1.5 text-[11px] font-semibold transition-[background-color,border-color,color,transform] duration-200 active:translate-y-[0.5px] ${
                    active
                      ? "border-primary bg-primary text-white shadow-[0_6px_16px_-12px_rgba(26,26,26,0.7)]"
                      : "border-black/[0.08] bg-surface text-primary-muted hover:border-black/20 hover:text-primary"
                  }`}
                >
                  <item.icon size={13} />
                  {item.label}
                  {count > 0 && (
                    <span className={`px-1 text-[9px] font-bold tabular-nums ${active ? "bg-white/20 text-white" : "bg-black/[0.06] text-primary/60"}`}>
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {role === "viewer" && (
            <div className="flex items-center gap-2 border-b border-sky-500/15 bg-sky-500/[0.05] px-4 py-2.5 text-[10.5px] font-medium text-sky-700 lg:px-8">
              View-only access — moderation and configuration actions are disabled for this role.
            </div>
          )}
          <div className={`mx-auto w-full max-w-[1500px] px-3.5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-5 lg:px-8 lg:pt-6 lg:pb-10 ${prefs.density === "compact" ? "text-[0.97em]" : prefs.density === "spacious" ? "text-[1.03em]" : ""}`}>
            {current && !can(current.permission) ? (
              <div className="flex flex-col items-center justify-center gap-3 border border-dashed border-black/[0.12] bg-surface px-6 py-16 text-center">
                <span className="flex h-12 w-12 items-center justify-center border border-black/[0.06] bg-surface-muted text-primary/30">
                  <Shield size={20} />
                </span>
                <div>
                  <p className="text-xs font-semibold text-primary">This section is not available to your role</p>
                  <p className="mx-auto mt-1 max-w-sm text-[10.5px] leading-relaxed text-primary-muted">
                    {current.label} requires the <span className="font-mono">{current.permission}</span> permission. Ask an owner to adjust the permission matrix.
                  </p>
                </div>
              </div>
            ) : children}
          </div>
        </main>
      </div>
    </div>
  );
}
