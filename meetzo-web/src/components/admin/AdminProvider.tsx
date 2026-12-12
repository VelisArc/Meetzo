"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CheckCircle2, Copy, Shield, XCircle } from "lucide-react";
import { useAuth, type AuthUser } from "@/components/AuthProvider";
import { usePathname, useRouter } from "@/i18n/navigation";
import { getAdminOverview, getAdminRoleInfo, getAdminSettings } from "@/lib/adminApi";
import {
  DEFAULT_PREFS,
  FALLBACK_PERMISSIONS,
  type AdminOverview,
  type AdminRole,
  type AdminSettingsPayload,
  type AdminPrefs,
  type PermissionKey,
} from "./types";
import { ADMIN_NAV } from "./types";
import { useAdminPrefs } from "./prefs";
import { Btn, LoadingBlock, TONE_CLASS } from "./ui";

interface ToastItem {
  id: number;
  message: string;
  tone: "ok" | "danger" | "info";
}

interface AdminContextValue {
  user: AuthUser;
  role: AdminRole;
  permissions: Record<string, boolean>;
  can: (permission: PermissionKey) => boolean;
  settings: AdminSettingsPayload | null;
  overview: AdminOverview | null;
  overviewLoading: boolean;
  overviewError: string | null;
  refreshOverview: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  prefs: AdminPrefs;
  prefsReady: boolean;
  updatePrefs: (patch: Partial<AdminPrefs> | ((current: AdminPrefs) => AdminPrefs)) => void;
  saveView: (page: string, name: string, query: Record<string, string>) => void;
  deleteView: (id: string) => void;
  toast: (message: string, tone?: "ok" | "danger" | "info") => void;
}

const AdminContext = createContext<AdminContextValue | null>(null);

const ENV_ADMIN_UIDS = (process.env.NEXT_PUBLIC_ADMIN_UIDS || "")
  .split(",")
  .map((uid) => uid.trim())
  .filter(Boolean);

export function AdminProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const [role, setRole] = useState<AdminRole | null | undefined>(undefined);
  const [settings, setSettings] = useState<AdminSettingsPayload | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(0);

  const { prefs, ready: prefsReady, updatePrefs, saveView, deleteView } = useAdminPrefs(
    settings
      ? {
          density: settings.settings.console.density,
          pageSize: settings.settings.console.pageSize,
          autoRefreshSeconds: settings.settings.console.autoRefreshSeconds,
        }
      : undefined,
  );

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  // Resolve the console role once per session. The API is the only source of
  // truth; the env allowlist is a legacy fallback for owners.
  useEffect(() => {
    if (authLoading || !user || role !== undefined) return;
    let cancelled = false;
    (async () => {
      if (ENV_ADMIN_UIDS.includes(user.uid)) {
        if (!cancelled) setRole("owner");
        return;
      }
      try {
        const info = await getAdminRoleInfo();
        if (cancelled) return;
        const next = ["owner", "admin", "manager", "viewer"].includes(info.role)
          ? (info.role as AdminRole)
          : "admin";
        setRole(info.admin ? next : null);
      } catch {
        if (!cancelled) setRole(null);
      }
    })();
    return () => { cancelled = true; };
  }, [authLoading, user, role]);

  const refreshSettings = useCallback(async () => {
    try {
      const payload = await getAdminSettings();
      setSettings(payload);
    } catch {
      // Matrix fallback below keeps the console usable if the probe fails.
    }
  }, []);

  useEffect(() => {
    if (role) void refreshSettings();
  }, [role, refreshSettings]);

  // Apply the team's default landing section once per console load. Without
  // this the setting saved in Settings → Console would have no effect.
  const defaultApplied = useRef(false);
  useEffect(() => {
    if (!role || !settings || defaultApplied.current || pathname !== "/admin") return;
    defaultApplied.current = true;
    const section = settings.settings.console.defaultSection;
    if (!section || section === "overview" || section === "dashboard") return;
    const target = ADMIN_NAV.find((item) => item.id === section);
    if (target) {
      const allowed = (settings.permissions?.[target.permission] ?? FALLBACK_PERMISSIONS[role]?.[target.permission]) === true;
      if (allowed) router.replace(target.href);
    }
  }, [role, settings, pathname, router]);

  const effectiveRole: AdminRole = role || "viewer";
  const permissions = settings?.permissions || FALLBACK_PERMISSIONS[effectiveRole];
  const can = useCallback(
    (permission: PermissionKey) => permissions[permission] === true,
    [permissions],
  );

  const refreshOverview = useCallback(async () => {
    if (!can("overview.view")) return;
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await getAdminOverview();
      setOverview(data);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : "Could not load the overview");
    } finally {
      setOverviewLoading(false);
    }
  }, [can]);

  useEffect(() => {
    if (role && can("overview.view")) void refreshOverview();
  }, [role, can, refreshOverview]);

  // Optional auto-refresh, chosen per admin in Console settings.
  useEffect(() => {
    const seconds = prefs.autoRefreshSeconds;
    if (!role || seconds <= 0) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshOverview();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [role, prefs.autoRefreshSeconds, refreshOverview]);

  const toast = useCallback((message: string, tone: "ok" | "danger" | "info" = "ok") => {
    const id = ++toastSeq.current;
    setToasts((current) => [...current, { id, message, tone }].slice(-4));
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 4500);
  }, []);

  const value = useMemo<AdminContextValue | null>(() => {
    if (!user || !role) return null;
    return {
      user,
      role,
      permissions,
      can,
      settings,
      overview,
      overviewLoading,
      overviewError,
      refreshOverview,
      refreshSettings,
      prefs,
      prefsReady,
      updatePrefs,
      saveView,
      deleteView,
      toast,
    };
  }, [
    user, role, permissions, can, settings, overview, overviewLoading, overviewError,
    refreshOverview, refreshSettings, prefs, prefsReady, updatePrefs, saveView, deleteView, toast,
  ]);

  if (authLoading || role === undefined) {
    return (
      <main className="admin-ui grid min-h-0 flex-1 place-items-center bg-surface-muted px-4">
        <div className="w-full max-w-sm"><LoadingBlock label="Checking console access…" /></div>
      </main>
    );
  }
  if (!user) return null;

  if (role === null) {
    return (
      <main className="admin-ui grid min-h-0 flex-1 place-items-center bg-surface-muted p-4">
        <section className="admin-state-card flex w-full max-w-md flex-col items-center gap-4 p-6 text-center sm:p-8" aria-labelledby="admin-restricted-title">
        <span className="grid size-12 place-items-center rounded-xl bg-[var(--admin-accent-soft)] text-accent">
          <Shield size={24} aria-hidden="true" />
        </span>
        <div>
          <h1 id="admin-restricted-title" className="text-[23px] font-semibold tracking-tight text-primary">Admin access required</h1>
          <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-primary-muted">
            Share your user ID with a console owner to request access.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Btn
            size="md"
            variant="primary"
            icon={<Copy size={13} />}
            onClick={async () => {
              try { await navigator.clipboard.writeText(user.uid); } catch { /* ignore */ }
            }}
          >
            Copy user ID
          </Btn>
          <Btn size="md" variant="ghost" onClick={() => router.push("/")}>Back to app</Btn>
        </div>
        <p className="max-w-full break-all rounded-md bg-surface-muted px-2 py-1 font-mono text-[12px] text-primary-muted">{user.uid}</p>
        </section>
      </main>
    );
  }

  if (!value) return null;

  return (
    <AdminContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="admin-ui pointer-events-none fixed bottom-4 end-4 z-[120] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`admin-pop pointer-events-auto flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[13px] font-medium shadow-lg shadow-slate-900/[0.08] ${
              item.tone === "ok" ? TONE_CLASS.ok : item.tone === "danger" ? TONE_CLASS.danger : TONE_CLASS.info
            }`}
          >
            {item.tone === "danger" ? <XCircle size={13} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={13} className="mt-0.5 shrink-0" />}
            <span className="min-w-0 flex-1">{item.message}</span>
            <button
              type="button"
              onClick={() => setToasts((current) => current.filter((t) => t.id !== item.id))}
              className="shrink-0 opacity-60 hover:opacity-100"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </AdminContext.Provider>
  );
}

export function useAdmin(): AdminContextValue {
  const context = useContext(AdminContext);
  if (!context) throw new Error("useAdmin must be used inside AdminProvider");
  return context;
}

export { DEFAULT_PREFS };
