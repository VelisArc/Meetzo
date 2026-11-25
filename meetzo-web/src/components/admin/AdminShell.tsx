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
      <div className={`flex h-16 shrink-0 items-center gap-3 border-b border-[#2b5143] bg-[#173c31] ${compact ? "justify-center px-3" : "px-5"}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#8ddbb4] text-[14px] font-bold tracking-tight text-[#14372c] shadow-sm">
          M
        </span>
        {!compact && (
          <div className="min-w-0">
            <p className="admin-display truncate text-[17px] leading-none tracking-[-0.02em] text-white">Meetzo</p>
            <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-[#b6cfc1]">Admin console</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => updatePrefs({ sidebarCollapsed: !collapsed })}
          className="ml-auto hidden h-8 w-8 items-center justify-center rounded-lg text-[#c7d8cf] hover:bg-white/10 hover:text-white lg:flex"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label="Toggle sidebar"
        >
          {compact ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
        <button
          type="button"
          onClick={() => setMobileNav(false)}
          className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-[#c7d8cf] hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close menu"
        >
          <X size={15} />
        </button>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto border-r border-[#e1e9e4] bg-[#fbfcfb] px-3 py-5">
        {groups.map(({ group, items }) => (
          <div key={group} className="mb-4 last:mb-0">
            {!compact && (
              <p className="px-3 pb-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#829188]">{group}</p>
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
                    className={`group relative flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left text-[13px] leading-5 transition-colors ${
                      active
                        ? "bg-[#e8f4ed] font-semibold text-[#173c31]"
                        : "font-medium text-[#46584f] hover:border-[#e0e9e3] hover:bg-white hover:text-[#173c31]"
                    } ${compact ? "justify-center" : ""}`}
                  >
                    {active && (
                      <span aria-hidden className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#43a779]" />
                    )}
                    <item.icon
                      size={16}
                      strokeWidth={active ? 2.1 : 1.8}
                      className={`shrink-0 ${active ? "text-[#26734f]" : "text-[#75857c] group-hover:text-[#26734f]"}`}
                    />
                    {!compact && <span className="flex-1 truncate">{item.label}</span>}
                    {!compact && count > 0 && (
                      <span className={`min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums ${
                        active ? "bg-[#c9ead7] text-[#174d38]" : "bg-[#edf2ee] text-[#53645b] group-hover:bg-[#173c31] group-hover:text-white"
                      }`}>
                        {count > 99 ? "99+" : count}
                      </span>
                    )}
                    {compact && count > 0 && (
                      <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#43a779]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-[#e1e9e4] bg-white p-3">
        <button
          type="button"
          onClick={() => router.push("/")}
          title="Exit console"
          className={`flex w-full items-center gap-2.5 rounded-lg border border-transparent px-3 py-2.5 text-left text-[12px] font-medium text-[#53645b] hover:border-[#dce7e0] hover:bg-[#f2f7f4] hover:text-[#173c31] ${compact ? "justify-center" : ""}`}
        >
          <LogOut size={15} className="shrink-0" />
          {!compact && <span className="min-w-0 flex-1 truncate">Exit console</span>}
          {!compact && <span className="hidden text-[11px] text-slate-400 lg:inline">{ROLE_LABEL[role]}</span>}
        </button>
        <div className={`mt-1 flex items-center gap-2.5 px-2 py-2 ${compact ? "justify-center" : ""}`}>
          <span className="relative shrink-0">
            <Avatar size="sm" name={user.displayName} ring />
            <span className="absolute -bottom-[1px] -right-[1px] h-2 w-2 border border-white bg-black" />
          </span>
          {!compact && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-[#1c3028]">{user.displayName || user.email}</p>
              <p className="truncate font-mono text-[9px] text-[#74847b]">{user.uid.slice(0, 14)}…</p>
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <div className="admin-ui flex h-full min-h-0 w-full overflow-hidden bg-surface-muted text-primary">
      <aside
        className={`hidden h-full shrink-0 flex-col border-r border-[#dce6e0] bg-[#fbfcfb] lg:flex ${collapsed ? "w-[72px]" : "w-[252px]"} transition-[width] duration-200 ease-out`}
      >
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-[85] flex bg-black/40 lg:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setMobileNav(false); }}>
          <aside className="admin-fade flex h-full w-[280px] flex-col border-r border-[#dce6e0] bg-[#fbfcfb]">
            {navContent}
          </aside>
        </div>
      )}

      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <PageHeader
          breadcrumb={
              <span className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium">
              <button
                type="button"
                onClick={() => setMobileNav(true)}
                className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10 hover:text-white lg:hidden"
                aria-label="Open menu"
              >
                <Menu size={15} />
              </button>
              <span className="shrink-0 text-white/65">Console</span>
              <span aria-hidden className="shrink-0 text-white/40">/</span>
              <span className="shrink-0 text-white/60">{current?.group ?? "Overview"}</span>
              <span aria-hidden className="shrink-0 text-white/40">/</span>
              <span className="truncate text-white">{current?.label || "Admin console"}</span>
            </span>
          }
          title={current?.label || "Admin console"}
          description={current?.blurb || "Meetzo operations, moderation and configuration."}
          meta={pageMeta}
          actions={
            <>
              <div className="relative hidden w-[200px] shrink-0 md:block xl:w-[240px]">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/55" />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") submitSearch(); }}
                  placeholder="Search members"
                  aria-label="Search members"
                  className="h-9 w-full rounded-lg border border-white/20 bg-white/10 pl-9 pr-10 text-[12px] text-white outline-none placeholder:text-white/55 focus:border-[#a6e3c5] focus:bg-white/15 focus:ring-1 focus:ring-[#a6e3c5]"
                />
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[9px] font-medium leading-none text-white/65">
                  /
                </kbd>
              </div>

              <button
                type="button"
                onClick={() => router.push("/admin/users")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:border-[#a6e3c5] hover:bg-white/15 md:hidden"
                aria-label="Search members"
              >
                <Search size={15} />
              </button>

              <span className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 py-2 font-mono text-[10px] font-medium text-white lg:flex">
                {overviewLoading ? (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-[#a6e3c5]" />
                    Syncing
                  </>
                ) : lastSync ? (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-[#a6e3c5]" />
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

              <span className="hidden shrink-0 items-center gap-2 text-white sm:flex" title={`${ROLE_LABEL[role]} — signed in`}>
                <Avatar size="sm" name={user.displayName} ring />
                <span className="hidden text-[12px] font-medium text-primary-muted xl:block">{ROLE_LABEL[role]}</span>
              </span>
              <span className="shrink-0 text-white sm:hidden" title={`${ROLE_LABEL[role]} — signed in`}>
                <Avatar size="xs" name={user.displayName} ring />
              </span>
            </>
          }
        />

        <nav className="flex gap-1 overflow-x-auto border-b border-[#e1e9e4] bg-white px-3 py-2 [-ms-overflow-style:none] [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden">
          {visible.map((item) => {
            const active = current?.id === item.id;
            const count = queueCount(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => router.push(item.href)}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? "bg-[#e8f4ed] text-[#173c31]"
                    : "text-[#53645b] hover:bg-[#f2f7f4] hover:text-[#173c31]"
                }`}
              >
                <item.icon size={13} />
                {item.label}
                {count > 0 && (
                    <span className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums ${active ? "bg-[#c9ead7] text-[#174d38]" : "bg-[#edf2ee] text-[#5d6c64]"}`}>
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f4f7f5]">
          {role === "viewer" && (
            <div className="flex items-center gap-2 border-b border-[#dce9e1] bg-[#edf6f0] px-4 py-2.5 text-[13px] font-medium text-[#294d3d] lg:px-8">
              View-only access — moderation and configuration actions are disabled for this role.
            </div>
          )}
          <div key={pathname} className="admin-gutter mx-auto w-full max-w-[1680px] space-y-5 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-6 lg:pb-12">
            {current && !can(current.permission) ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-50 text-slate-400">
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
