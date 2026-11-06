"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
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
  type AdminNavItem,
} from "./types";
import { Avatar, Btn, Chip, PageHeader, relTime } from "./ui";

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

  const lastSync = overview?.generatedAt || null;

  // Every screen opens the same way: what it is, what it is for, and the two
  // facts that change how the data should be read — how many items are waiting
  // and how old the snapshot is. Pages inherit this instead of restating it.
  const pageMeta = overview
    ? [
        current?.countKey
          ? (
              <Chip key="queue" tone={overview.queues[current.countKey] > 0 ? "warn" : "ok"} dot>
                {overview.queues[current.countKey]} waiting
              </Chip>
            )
          : null,
        <Chip key="snapshot" tone="neutral">{relTime(overview.generatedAt)}</Chip>,
      ].filter(Boolean)
    : undefined;

  // The mobile drawer always renders the full navigation, even when the
  // desktop rail is collapsed to icons.
  const compact = collapsed && !mobileNav;

  const navContent = (
    <>
      <div className={`flex h-14 shrink-0 items-center gap-2.5 border-b border-white/[0.07] ${compact ? "justify-center px-3" : "px-3.5"}`}>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-[12px] font-bold tracking-tight text-[#1A1A1A]">
          M
        </span>
        {!compact && (
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-none tracking-tight text-white">Meetzo</p>
            <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.12em] text-white/35">Console</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => updatePrefs({ sidebarCollapsed: !collapsed })}
          className="ml-auto hidden h-7 w-7 items-center justify-center rounded-md text-white/35 transition-colors hover:bg-white/[0.06] hover:text-white lg:flex"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label="Toggle sidebar"
        >
          {compact ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
        <button
          type="button"
          onClick={() => setMobileNav(false)}
          className="ml-auto flex h-7 w-7 items-center justify-center rounded-md text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white lg:hidden"
          aria-label="Close menu"
        >
          <X size={15} />
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
        {groups.map(({ group, items }) => (
          <div key={group} className="mb-5 last:mb-0">
            {!compact && (
              <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-white/30">{group}</p>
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
                    title={compact ? item.label : undefined}
                    className={`group relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                      active
                        ? "bg-white/[0.09] font-semibold text-white"
                        : "font-medium text-white/55 hover:bg-white/[0.05] hover:text-white"
                    } ${compact ? "justify-center" : ""}`}
                  >
                    {active && (
                      <span aria-hidden className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-accent" />
                    )}
                    <item.icon size={16} strokeWidth={active ? 2 : 1.8} className="shrink-0" />
                    {!compact && <span className="flex-1 truncate">{item.label}</span>}
                    {!compact && count > 0 && (
                      <span className={`min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums ${
                        active ? "bg-white/15 text-white" : "bg-white/[0.07] text-white/50 group-hover:bg-white/10 group-hover:text-white/70"
                      }`}>
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                    {compact && count > 0 && (
                      <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-white/[0.07] p-2.5">
        <button
          type="button"
          onClick={() => router.push("/")}
          title="Exit console"
          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] font-medium text-white/50 transition-colors hover:bg-white/[0.05] hover:text-white ${compact ? "justify-center" : ""}`}
        >
          <LogOut size={15} className="shrink-0" />
          {!compact && <span className="min-w-0 flex-1 truncate">Exit console</span>}
          {!compact && <span className="hidden text-[11px] text-white/30 lg:inline">{ROLE_LABEL[role]}</span>}
        </button>
        <div className={`mt-1 flex items-center gap-2.5 rounded-lg px-2 py-2 ${compact ? "justify-center" : ""}`}>
          <span className="relative shrink-0">
            <Avatar size="sm" name={user.displayName} ring />
            <span className="absolute -bottom-[1px] -right-[1px] h-2 w-2 rounded-full border-2 border-[#1A1A1A] bg-emerald-500" />
          </span>
          {!compact && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-white/85">{user.displayName || user.email}</p>
              <p className="truncate font-mono text-[10px] text-white/35">{user.uid.slice(0, 14)}…</p>
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-surface-muted text-primary">
      <aside
        className={`hidden h-full shrink-0 flex-col border-r border-black bg-primary lg:flex ${collapsed ? "w-[72px]" : "w-[248px]"} transition-[width] duration-200`}
      >
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-[85] flex bg-black/50 backdrop-blur-sm lg:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setMobileNav(false); }}>
          <aside className="admin-fade flex h-full w-[264px] flex-col border-r border-black bg-primary">
            {navContent}
          </aside>
        </div>
      )}

      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <PageHeader
          breadcrumb={
            <span className="flex min-w-0 items-center gap-1.5 text-[12px]">
              <button
                type="button"
                onClick={() => setMobileNav(true)}
                className="-ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-primary-muted transition-colors hover:bg-black/[0.04] hover:text-primary lg:hidden"
                aria-label="Open menu"
              >
                <Menu size={15} />
              </button>
              <span className="shrink-0 text-primary-muted">Console</span>
              <span aria-hidden className="shrink-0 text-primary/25">/</span>
              <span className="shrink-0 text-primary-muted">{current?.group ?? "Overview"}</span>
              <span aria-hidden className="shrink-0 text-primary/25">/</span>
              <span className="truncate font-semibold text-primary">{current?.label || "Admin console"}</span>
            </span>
          }
          title={current?.label || "Admin console"}
          description={current?.blurb || "Meetzo operations, moderation and configuration."}
          meta={pageMeta}
          actions={
            <>
              <div className="relative hidden w-[220px] shrink-0 md:block xl:w-[260px]">
                <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary/35" />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") submitSearch(); }}
                  placeholder="Search members"
                  aria-label="Search members"
                  className="h-9 w-full rounded-full border border-transparent bg-black/[0.04] pl-9 pr-10 text-[13px] text-primary outline-none transition-[border-color,background-color] placeholder:text-primary/35 focus:border-black/[0.1] focus:bg-surface"
                />
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-black/[0.08] bg-surface px-1.5 py-0.5 text-[10px] font-medium leading-none text-primary/40">
                  /
                </kbd>
              </div>

              <button
                type="button"
                onClick={() => router.push("/admin/users")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-black/[0.09] bg-surface text-primary-muted transition-colors hover:border-black/20 hover:text-primary md:hidden"
                aria-label="Search members"
              >
                <Search size={15} />
              </button>

              <span className="hidden shrink-0 items-center gap-1.5 text-[12px] font-medium text-primary-muted lg:flex">
                {overviewLoading ? (
                  <>
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
                    Syncing
                  </>
                ) : lastSync ? (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {new Date(lastSync).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </>
                ) : null}
              </span>

              <Btn
                size="sm"
                variant="secondary"
                icon={<RefreshCw size={13} className={overviewLoading ? "animate-spin" : ""} />}
                disabled={overviewLoading}
                onClick={refreshAll}
                title="Refresh data"
              >
                Refresh
              </Btn>

              <span className="hidden shrink-0 items-center gap-2 sm:flex" title={`${ROLE_LABEL[role]} — signed in`}>
                <Avatar size="sm" name={user.displayName} ring />
                <span className="hidden text-[12px] font-medium text-primary-muted xl:block">{ROLE_LABEL[role]}</span>
              </span>
              <span className="shrink-0 sm:hidden" title={`${ROLE_LABEL[role]} — signed in`}>
                <Avatar size="xs" name={user.displayName} ring />
              </span>
            </>
          }
        />

        <nav className="flex gap-1 overflow-x-auto border-b border-black/[0.06] bg-surface px-3 py-2 [-ms-overflow-style:none] [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden">
          {visible.map((item) => {
            const active = current?.id === item.id;
            const count = queueCount(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => router.push(item.href)}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? "bg-primary text-white"
                    : "text-primary-muted hover:bg-black/[0.04] hover:text-primary"
                }`}
              >
                <item.icon size={13} />
                {item.label}
                {count > 0 && (
                  <span className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${active ? "bg-white/20 text-white" : "bg-black/[0.06] text-primary/60"}`}>
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface-muted">
          {role === "viewer" && (
            <div className="flex items-center gap-2 border-b border-sky-500/15 bg-sky-500/[0.05] px-4 py-2.5 text-[13px] font-medium text-sky-700 lg:px-8">
              View-only access — moderation and configuration actions are disabled for this role.
            </div>
          )}
          <div key={pathname} className="admin-rise mx-auto w-full max-w-[1360px] space-y-5 px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:pb-12">
            {current && !can(current.permission) ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-black/[0.12] bg-surface px-6 py-16 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/[0.035] text-primary/30">
                  <Shield size={20} />
                </span>
                <div>
                  <p className="text-[14px] font-semibold text-primary">This section is not available to your role</p>
                  <p className="mx-auto mt-1.5 max-w-sm text-[12px] leading-relaxed text-primary-muted">
                    {current.label} requires the <span className="font-mono">{current.permission}</span> permission. Ask an owner to adjust the permission matrix.
                  </p>
                </div>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
