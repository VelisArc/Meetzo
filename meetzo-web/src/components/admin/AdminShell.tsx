"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useFormatter } from "next-intl";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Eye,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Shield,
  Users,
  X,
} from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useAdmin } from "./AdminProvider";
import { ADMIN_NAV, NAV_GROUPS, ROLE_LABEL, type AdminNavItem } from "./types";
import { Avatar, Btn, Chip, EmptyState, PageHeader } from "./ui";

export const ADMIN_REFRESH_EVENT = "meetzo:admin-refresh";

export function useAdminRefreshSignal(handler: () => void) {
  useEffect(() => {
    window.addEventListener(ADMIN_REFRESH_EVENT, handler);
    return () => window.removeEventListener(ADMIN_REFRESH_EVENT, handler);
  }, [handler]);
}

type NavGroup = AdminNavItem["group"];

const GROUP_LABELS: Record<NavGroup, string> = {
  Overview: "Workspace",
  Moderation: "Trust & safety",
  Community: "Community",
  Operations: "Operations",
  Configuration: "Configuration",
};

const DEFAULT_OPEN_GROUPS = new Set<NavGroup>(["Overview", "Moderation", "Community"]);

function matchNav(pathname: string): AdminNavItem | undefined {
  return ADMIN_NAV.find((item) => item.href === pathname)
    ?? ADMIN_NAV
      .filter((item) => item.href !== "/admin" && pathname.startsWith(`${item.href}/`))
      .sort((a, b) => b.href.length - a.href.length)[0];
}

function AdminSidebar({
  items, current, compact = false, onToggle, onNavigate, onClose,
}: {
  items: AdminNavItem[];
  current?: AdminNavItem;
  compact?: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
  onClose?: () => void;
}) {
  const { user, role, overview } = useAdmin();
  const number = useFormatter().number;
  const [expanded, setExpanded] = useState<Partial<Record<NavGroup, boolean>>>({});
  const name = user.displayName || user.email || ROLE_LABEL[role];
  const ToggleIcon = compact ? PanelLeftOpen : PanelLeftClose;

  return (
    <>
      <div className={`admin-nav-divider flex shrink-0 border-b ${compact ? "flex-col items-center gap-2 px-2 py-3" : "min-h-16 items-center gap-2 px-4"}`}>
        <Link href={items.find((item) => item.id === "overview")?.href ?? items[0]?.href ?? "/"} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg" aria-label="Meetzo admin console">
          <Image src="/favicon-96x96.png" width={34} height={34} alt="" className="shrink-0 rounded-lg ring-1 ring-white/20" />
          {!compact && (
            <span className="min-w-0">
              <span className="block truncate text-[17px] font-bold leading-tight tracking-[-0.025em] text-white">Meetzo</span>
              <span className="block text-[11px] font-medium text-slate-300">Admin console</span>
            </span>
          )}
        </Link>
        {onToggle && (
          <button type="button" onClick={onToggle} title={compact ? "Expand sidebar" : "Collapse sidebar"} aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white">
            <ToggleIcon size={17} className="rtl:scale-x-[-1]" />
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close navigation" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white">
            <X size={19} />
          </button>
        )}
      </div>

      <nav aria-label="Admin navigation" className={`admin-sidebar-nav min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 ${compact ? "px-2" : "px-3"}`}>
        {NAV_GROUPS.map((group) => {
          const groupItems = items.filter((item) => item.group === group);
          if (groupItems.length === 0) return null;
          const open = expanded[group] ?? (DEFAULT_OPEN_GROUPS.has(group) || current?.group === group);
          return (
            <div key={group} className={`mb-2 last:mb-0 ${compact ? "admin-nav-divider border-b pb-2 last:border-b-0" : ""}`}>
              {!compact && (
                <button type="button" className="admin-sidebar-group flex min-h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-start text-[11px] font-semibold tracking-wide hover:bg-white/5 hover:text-white" aria-expanded={open} onClick={() => setExpanded((previous) => ({ ...previous, [group]: !open }))}>
                  {GROUP_LABELS[group]}
                  <ChevronDown size={13} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90 rtl:rotate-90"}`} />
                </button>
              )}
              {(open || compact) && (
                <ul className="space-y-0.5">
                  {groupItems.map((item) => {
                    const active = current?.id === item.id;
                    const count = item.countKey ? overview?.queues[item.countKey] ?? 0 : 0;
                    return (
                      <li key={item.id}>
                        <Link href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined} title={compact ? item.label : undefined} className={`admin-sidebar-link relative ${compact ? "justify-center" : "px-2.5"}`}>
                          <item.icon size={17} strokeWidth={1.8} aria-hidden="true" className="shrink-0 text-slate-300" />
                          <span className={compact ? "sr-only" : "min-w-0 flex-1 truncate"}>{item.label}</span>
                          {count > 0 && (
                            <span className={compact ? "sr-only" : `shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${active ? "bg-white/15 text-white" : "bg-[#293851] text-[#e2e9f8]"}`}>
                              {count > 99 ? "99+" : number(count)}<span className="sr-only"> awaiting review</span>
                            </span>
                          )}
                          {compact && count > 0 && <span aria-hidden="true" className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-amber-300" />}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      <div className={`admin-nav-divider shrink-0 border-t ${compact ? "px-2 py-3" : "p-3"}`}>
        <Link href="/" onClick={onNavigate} className={`admin-sidebar-link ${compact ? "justify-center" : "px-2.5"}`} title="Back to Meetzo">
          <LogOut size={16} aria-hidden="true" className="shrink-0 text-slate-300 rtl:scale-x-[-1]" />
          <span className={compact ? "sr-only" : ""}>Back to Meetzo</span>
        </Link>
        <div className={`mt-2 flex min-w-0 items-center gap-2.5 rounded-lg bg-white/5 py-2 ${compact ? "justify-center" : "px-2.5"}`} title={name}>
          <Avatar name={name} size="sm" />
          {!compact && (
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-white">{name}</p>
              <p className="truncate text-[11px] text-slate-300">{ROLE_LABEL[role]}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const format = useFormatter();
  const { role, can, overview, overviewLoading, overviewError, refreshOverview, prefs, updatePrefs } = useAdmin();
  const searchDialog = useRef<HTMLDialogElement>(null);
  const navigationDialog = useRef<HTMLDialogElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const firstResult = useRef<HTMLAnchorElement>(null);
  const [query, setQuery] = useState("");

  const current = matchNav(pathname);
  const visible = ADMIN_NAV.filter((item) => can(item.permission));
  const matching = query.trim().toLowerCase();
  const results = (matching
    ? visible.filter((item) => `${item.label} ${GROUP_LABELS[item.group]} ${item.blurb}`.toLowerCase().includes(matching))
    : visible).slice(0, 8);
  const canSearchMembers = can("users.view");
  const memberHref = matching && canSearchMembers ? `/admin/users?q=${encodeURIComponent(query.trim())}` : null;

  const showSearch = () => {
    const dialog = searchDialog.current;
    if (!dialog || dialog.open) return;
    setQuery("");
    dialog.showModal();
    searchField.current?.focus();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const typing = target?.closest("input, textarea, select, [contenteditable]");
      const shortcut = ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")
        || (event.key === "/" && !typing);
      const dialog = searchDialog.current;
      if (!shortcut || event.defaultPrevented || !dialog || dialog.open || navigationDialog.current?.open) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      setQuery("");
      dialog.showModal();
      searchField.current?.focus();
    };
    const breakpoint = window.matchMedia("(min-width: 64rem)");
    const syncNavigation = () => {
      if (breakpoint.matches) navigationDialog.current?.close();
    };
    window.addEventListener("keydown", onKey);
    breakpoint.addEventListener("change", syncNavigation);
    return () => {
      window.removeEventListener("keydown", onKey);
      breakpoint.removeEventListener("change", syncNavigation);
    };
  }, []);

  useEffect(() => {
    searchDialog.current?.close();
    navigationDialog.current?.close();
  }, [pathname]);

  const count = current?.countKey ? overview?.queues[current.countKey] : undefined;
  const reducedAccess = current && !can(current.permission);
  const showAnalytics = pathname === "/admin" && can("analytics.view");
  const updatedAt = overview ? new Date(overview.generatedAt) : null;
  const updatedLabel = updatedAt && Number.isFinite(updatedAt.getTime())
    ? format.dateTime(updatedAt, { hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <div className="admin-ui admin-shell flex min-h-0 flex-1 overflow-hidden bg-surface-muted">
      <a href="#admin-content" className="sr-only z-50 rounded-md bg-white px-3 py-2 font-semibold text-accent focus:not-sr-only focus:absolute focus:start-2 focus:top-2">Skip to content</a>

      <aside className={`admin-sidebar hidden shrink-0 flex-col lg:flex ${prefs.sidebarCollapsed ? "w-[68px]" : "w-[240px] xl:w-[248px]"}`}>
        <AdminSidebar items={visible} current={current} compact={prefs.sidebarCollapsed} onToggle={() => updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })} />
      </aside>

      <dialog ref={navigationDialog} aria-label="Admin navigation" className="admin-navigation-dialog admin-sidebar" onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
        <div className="flex h-full flex-col">
          <AdminSidebar items={visible} current={current} onClose={() => navigationDialog.current?.close()} onNavigate={() => navigationDialog.current?.close()} />
        </div>
      </dialog>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-border bg-surface">
          <div className="admin-gutter flex min-h-16 items-center gap-2 sm:gap-4">
            <button type="button" className="grid size-10 shrink-0 place-items-center rounded-lg text-primary hover:bg-surface-muted lg:hidden" aria-label="Open navigation" onClick={() => navigationDialog.current?.showModal()}>
              <Menu size={21} />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap text-[13px]">
              {/* The PageHeader below already states the page title as the H1;
                  repeating it here made every screen show the same heading
                  twice. The toolbar keeps only the workspace group. */}
              <span className="truncate font-semibold text-primary-muted">{GROUP_LABELS[current?.group ?? "Overview"]}</span>
              <span className="sr-only" aria-current="page">{current?.label ?? "Admin console"}</span>
            </nav>

            <button type="button" onClick={showSearch} aria-haspopup="dialog" aria-label={canSearchMembers ? "Search pages and members" : "Search pages"} className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface px-2.5 text-[13px] text-primary-muted hover:border-accent/40 sm:w-52 sm:justify-start sm:px-3">
              <Search size={17} />
              <span className="hidden min-w-0 flex-1 truncate text-start sm:block">Search console</span>
              <kbd className="hidden rounded border border-border bg-surface-muted px-1.5 text-[11px] sm:block">/</kbd>
            </button>

            <button type="button" onClick={() => {
              void refreshOverview();
              window.dispatchEvent(new Event(ADMIN_REFRESH_EVENT));
            }} disabled={overviewLoading} title="Refresh data" aria-label="Refresh data" className="grid size-10 shrink-0 place-items-center rounded-lg border border-border text-primary-muted hover:bg-surface-muted disabled:cursor-wait disabled:opacity-60">
              <RefreshCw size={16} className={overviewLoading ? "animate-spin" : ""} />
            </button>
          </div>
        </header>

        <main id="admin-content" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-surface-muted focus:outline-none">
          <div className="admin-gutter space-y-5 pb-[calc(4.75rem+env(safe-area-inset-bottom))] pt-5 sm:pt-7 lg:space-y-6 lg:pb-12">
            <PageHeader
              title={current?.label ?? "Admin console"}
              description={current?.blurb}
              meta={
                <>
                  {typeof count === "number" && <Chip tone={count ? "warn" : "ok"} dot>{format.number(count)} waiting</Chip>}
                  {can("overview.view") && (overviewLoading || overviewError || updatedLabel) && (
                    <span role="status" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary-muted">
                      <span aria-hidden className={`size-1.5 rounded-full ${overviewError ? "bg-amber-600" : overviewLoading ? "bg-slate-400" : "bg-emerald-600"}`} />
                      {overviewLoading ? "Refreshing…" : overviewError ? "Latest refresh failed" : `Updated ${updatedLabel}`}
                    </span>
                  )}
                </>
              }
              actions={showAnalytics && (
                <Link href="/admin/analytics" className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--admin-accent-hover)]">
                  View analytics <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              )}
            />

            {role === "viewer" && (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-white px-3.5 py-2.5 text-[13px] font-medium text-primary-muted">
                <Eye size={16} aria-hidden="true" className="shrink-0" /> View-only access
              </div>
            )}

            <div key={pathname} className="min-w-0 space-y-5">
              {reducedAccess ? (
                <EmptyState icon={<Shield size={22} />} label="Access required" hint={`Ask a console owner for access to ${current.label}.`} />
              ) : children}
            </div>
          </div>
        </main>
      </div>

      {/* Mobile bottom navigation — the drawer alone made the busiest queues
          three taps away on phones. Four destinations admins actually open,
          plus search and the full menu, all inside the safe area. */}
      <nav aria-label="Admin quick navigation" className="admin-mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur lg:hidden">
        <div className="flex items-stretch">
          {["overview", "users", "reports", "analytics"]
            .flatMap((id) => {
              const item = ADMIN_NAV.find((entry) => entry.id === id);
              return item && can(item.permission) ? [item] : [];
            })
            .map((item) => {
              const active = current?.id === item.id;
              const count = item.countKey ? overview?.queues[item.countKey] ?? 0 : 0;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold ${active ? "text-accent" : "text-primary-muted hover:text-primary"}`}
                >
                  <item.icon size={19} strokeWidth={active ? 2 : 1.8} aria-hidden="true" />
                  <span className="max-w-full truncate">{item.label}</span>
                  {count > 0 && (
                    <span className="absolute end-1/2 top-1 translate-x-3 rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-4 text-white rtl:-translate-x-3">
                      {count > 99 ? "99+" : format.number(count)}
                    </span>
                  )}
                </Link>
              );
            })}
          <button
            type="button"
            onClick={showSearch}
            aria-label={canSearchMembers ? "Search pages and members" : "Search pages"}
            className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold text-primary-muted hover:text-primary"
          >
            <Search size={19} strokeWidth={1.8} aria-hidden="true" />
            <span className="max-w-full truncate">Search</span>
          </button>
          <button
            type="button"
            onClick={() => navigationDialog.current?.showModal()}
            aria-label="Open full navigation"
            className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold text-primary-muted hover:text-primary"
          >
            <Menu size={19} strokeWidth={1.8} aria-hidden="true" />
            <span className="max-w-full truncate">Menu</span>
          </button>
        </div>
      </nav>

      <dialog ref={searchDialog} className="admin-search-dialog" aria-labelledby="admin-search-title" onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
        <div>
          <h2 id="admin-search-title" className="sr-only">{canSearchMembers ? "Search pages and members" : "Search pages"}</h2>
          <form className="flex items-center gap-3 border-b border-border px-4 py-2" onSubmit={(event) => {
            event.preventDefault();
            const href = results[0]?.href ?? memberHref;
            if (href) {
              searchDialog.current?.close();
              router.push(href);
            }
          }}>
            <Search size={19} aria-hidden="true" className="shrink-0 text-primary-muted" />
            <input ref={searchField} value={query} type="search" autoComplete="off" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                firstResult.current?.focus();
              }
            }} placeholder={canSearchMembers ? "Find a page or member…" : "Find a page…"} aria-label="Search admin console" className="h-11 min-w-0 flex-1 rounded-md px-1 text-base text-primary placeholder:text-primary-muted" />
            <Btn size="sm" variant="ghost" onClick={() => searchDialog.current?.close()} title="Close search" icon={<X size={17} />} />
          </form>

          {results.length > 0 ? (
            <ul className="space-y-0.5 p-2.5">
              {results.map((item, index) => (
                <li key={item.id}>
                  <Link ref={index === 0 ? firstResult : undefined} href={item.href} onClick={() => searchDialog.current?.close()} className="flex items-center gap-3 rounded-lg p-2.5 hover:bg-surface-muted focus-visible:bg-surface-muted">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--admin-accent-soft)] text-accent"><item.icon size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{item.label}</span>
                      <span className="block truncate text-[12px] text-primary-muted">{GROUP_LABELS[item.group]}</span>
                    </span>
                    <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-primary-muted rtl:rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-5 py-4 text-[13px] text-primary-muted">No pages match this search.</p>
          )}
          {memberHref && (
            <div className="border-t border-border p-2.5">
              <Link ref={results.length === 0 ? firstResult : undefined} href={memberHref} onClick={() => searchDialog.current?.close()} className="flex items-center gap-3 rounded-lg p-2.5 text-[13px] font-semibold text-accent hover:bg-[var(--admin-accent-soft)]">
                <Users size={17} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">Search members for “{query.trim()}”</span>
                <ArrowUpRight size={15} aria-hidden="true" className="shrink-0" />
              </Link>
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}
