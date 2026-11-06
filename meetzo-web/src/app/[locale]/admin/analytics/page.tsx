"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Database,
  Globe,
  Heart,
  MessageSquare,
  RefreshCw,
  Server,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  getAdminAnalytics,
  getAdminIntegrations,
} from "@/lib/adminApi";
import type { AdminAnalytics, AdminIntegrations } from "@/lib/database";
import {
  Btn,
  Chip,
  EmptyState,
  MiniBars,
  Notice,
  Panel,
  Progress,
  Segmented,
  SkeletonPage,
  StatTile,
  fmtBytes,
  fmtNum,
} from "@/components/admin/ui";

function shortDay(day: string): string {
  if (!day) return "";
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function StorageMeter({
  label, used, limit, detail, tracked,
}: {
  label: string;
  used: number | null;
  limit: number;
  detail: string;
  tracked: boolean;
}) {
  const pct = used !== null && limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const free = used !== null ? Math.max(0, limit - used) : null;
  return (
    <div className="rounded-lg border border-black/[0.06] bg-surface-muted/40 px-3.5 py-3">
      <div className="flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-primary">{label}</p>
          <p className="truncate text-[11px] text-primary-muted">{detail}</p>
        </div>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-black tabular-nums text-primary">{used !== null ? fmtBytes(used) : "—"}</span>
          <span className="block text-[10.5px] text-primary-muted">of {fmtBytes(limit)} free</span>
        </span>
      </div>
      <div className="mt-2"><Progress value={pct} /></div>
      <p className="mt-1 text-[10.5px] text-primary-muted">
        {used === null && !tracked
          ? "not tracked — Cloudflare API token needed"
          : used === null
            ? "size probe unavailable right now"
            : `${Math.round(pct * 10) / 10}% used · ${fmtBytes(free ?? 0)} still available`}
      </p>
    </div>
  );
}

export default function AnalyticsPage() {
  const { can } = useAdmin();
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [integrations, setIntegrations] = useState<AdminIntegrations | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [range, setRange] = useState<"14" | "30">("14");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [snapshot, probes] = await Promise.all([getAdminAnalytics(), getAdminIntegrations().catch(() => null)]);
      setAnalytics(snapshot);
      setIntegrations(probes);
      setUpdatedAt(new Date().toISOString());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analytics snapshot unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const daily = useMemo(() => {
    if (!analytics) return [];
    return analytics.traffic.daily.slice(range === "14" ? -14 : -30);
  }, [analytics, range]);

  if (!analytics) {
    return (
      <div className="space-y-4">
        {error ? (
          <EmptyState
            icon={<BarChart3 size={20} />}
            label="Analytics unavailable"
            hint={error}
            action={<Btn size="md" variant="primary" onClick={() => void load()}>Retry</Btn>}
          />
        ) : (
          <SkeletonPage />
        )}
      </div>
    );
  }

  const { traffic, users, engagement, storage, telegram } = analytics;
  const connections = [...analytics.connections, ...(integrations?.services ?? [])];
  const d1Size = storage.d1Bytes ?? integrations?.d1?.fileSize ?? null;
  const d1Tables = storage.d1Tables ?? integrations?.d1?.numTables ?? null;
  const fbUsers = integrations?.firebase?.users ?? null;
  const chat = integrations?.chat ?? null;
  const statusTotal = Object.values(traffic.statusClasses).reduce((sum, value) => sum + value, 0);
  const err7d = (traffic.statusClasses["4xx"] || 0) + (traffic.statusClasses["5xx"] || 0);
  const errPct = statusTotal > 0 ? Math.round((err7d / statusTotal) * 1000) / 10 : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-lg flex flex-wrap items-center gap-2 border border-black/[0.06] bg-surface px-3.5 py-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center border border-sky-500/20 bg-sky-500/10 text-sky-700">
          <Activity size={13} />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary">Live ecosystem</p>
          <p className="text-[11px] text-primary-muted">
            {updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString()}` : "Loading…"}
            {integrations?.version ? ` · api v${integrations.version}` : ""}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Chip tone={chat?.ok ? "ok" : "neutral"} dot>{chat?.ok ? `${chat.sockets ?? 0} chat sockets` : "chat idle"}</Chip>
          <Chip tone={(fbUsers ?? 0) > 0 ? "info" : "neutral"} dot>{fbUsers !== null ? `${fmtNum(fbUsers)} auth users` : "auth n/a"}</Chip>
          <Btn size="xs" variant="secondary" icon={<RefreshCw size={11} className={loading ? "animate-spin" : ""} />} onClick={() => void load()} disabled={loading}>
            Refresh
          </Btn>
        </div>
      </div>

      {error && <Notice tone="warn" title="Latest refresh failed">{error} Showing the last snapshot.</Notice>}

      <Panel
        title="Traffic · API requests"
        icon={BarChart3}
        hint="Every request that reaches the API worker"
        action={
          <Segmented
            value={range}
            onChange={setRange}
            options={[{ id: "14", label: "14d" }, { id: "30", label: "30d" }]}
          />
        }
        bodyClassName="space-y-4 p-3.5"
      >
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile label="Requests 24h" value={fmtNum(traffic.last24h)} icon={Activity} tone="info" hint={`avg ${traffic.avgMs} ms · max ${traffic.maxMs} ms`} />
          <StatTile label="Requests 7d" value={fmtNum(traffic.last7d)} icon={BarChart3} tone="violet" />
          <StatTile label="Requests 30d" value={fmtNum(traffic.last30d)} icon={BarChart3} tone="neutral" />
          <StatTile label="Errors 7d" value={`${errPct}%`} icon={AlertCircle} tone={errPct > 5 ? "danger" : errPct > 0 ? "warn" : "ok"} hint={`${fmtNum(err7d)} of ${fmtNum(statusTotal)} responses`} />
        </div>

        <div>
          <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Requests · last {range} days</p>
          <MiniBars
            values={daily.map((day) => day.total)}
            height={96}
            labels={daily.map((day) => shortDay(day.day))}
            titles={daily.map((day) => `${shortDay(day.day)} · ${day.total} requests${day.errors ? ` · ${day.errors} errors` : ""}`)}
          />
          {daily.some((day) => day.errors > 0) && (
            <p className="mt-1 text-[10.5px] text-rose-600">
              {daily.reduce((sum, day) => sum + day.errors, 0)} error responses in this window
            </p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Last 24 hours (UTC)</p>
          <MiniBars
            values={traffic.hourly.map((hour) => hour.total)}
            tone="violet"
            height={56}
            titles={traffic.hourly.map((hour) => `${hour.hour}:00 · ${hour.total} requests`)}
          />
        </div>

        <p className="text-[10.5px] leading-relaxed text-primary-muted">
          Every request that reaches the API worker (web, app, bots) is counted here. Browser/Capacitor assets and
          health pings are excluded. Logs are kept for 30 days and then auto-deleted.
        </p>

        <div className="grid gap-3 lg:grid-cols-3">
          <div>
            <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Top endpoints · 7d</p>
            <div className="space-y-1">
              {traffic.topPaths.length === 0 && <p className="text-[11.5px] text-primary-muted">No traffic recorded yet.</p>}
              {traffic.topPaths.map((path) => (
                <div key={path.path} className="flex items-center gap-2 text-[11.5px]">
                  <span className="min-w-0 flex-1 truncate font-mono text-primary/80">{path.path}</span>
                  <span className="font-semibold tabular-nums text-primary">{fmtNum(path.count)}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Responses · 7d</p>
            <div className="space-y-1.5">
              {(["2xx", "3xx", "4xx", "5xx"] as const).map((klass) => {
                const value = traffic.statusClasses[klass] || 0;
                const pct = statusTotal > 0 ? Math.round((value / statusTotal) * 100) : 0;
                const tone = klass === "2xx" ? "ok" : klass === "3xx" ? "info" : klass === "4xx" ? "warn" : "danger";
                return (
                  <div key={klass} className="flex items-center gap-2 text-[11.5px]">
                    <Chip tone={tone}>{klass}</Chip>
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-black/[0.05]">
                      <div className={`h-full rounded-full ${klass === "2xx" ? "bg-emerald-500" : klass === "3xx" ? "bg-sky-500" : klass === "4xx" ? "bg-amber-500" : "bg-rose-500"}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-14 text-right font-semibold tabular-nums text-primary">{fmtNum(value)}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Top countries · 30d</p>
            <div className="space-y-1">
              {traffic.countries.length === 0 && <p className="text-[11.5px] text-primary-muted">No geo data yet.</p>}
              {traffic.countries.map((country) => (
                <div key={country.name} className="flex items-center gap-2 text-[11.5px]">
                  <Globe size={11} className="shrink-0 text-primary/40" />
                  <span className="min-w-0 flex-1 truncate text-primary/80">{country.name}</span>
                  <span className="font-semibold tabular-nums text-primary">{fmtNum(country.count)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Community" icon={Users} bodyClassName="space-y-3 p-3.5">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile label="Total profiles" value={fmtNum(users.total)} icon={Users} tone="neutral" hint={`${users.newToday} new today`} />
          <StatTile label="New · 7d" value={fmtNum(users.new7d)} icon={UserPlus} tone="info" hint={`${fmtNum(users.new30d)} in 30 days`} />
          <StatTile label="Active · 24h" value={fmtNum(users.active24h)} icon={Activity} tone="violet" hint={`${fmtNum(users.active7d)} in 7 days`} />
          <StatTile label="Online now" value={fmtNum(users.onlineNow)} icon={Server} tone="ok" hint="seen in the last 5 minutes" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="gold">premium {fmtNum(users.premium)}</Chip>
          <Chip tone="info" dot>verified {fmtNum(users.verified)}</Chip>
          <Chip tone="danger" dot>banned {fmtNum(users.banned)}</Chip>
          {users.byGender.map((gender) => (
            <Chip key={gender.name} tone="neutral">{gender.name} {fmtNum(gender.count)}</Chip>
          ))}
        </div>
        {users.byCountry.length > 0 && (
          <div>
            <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Top countries</p>
            <div className="grid gap-1 sm:grid-cols-2">
              {users.byCountry.map((country) => (
                <div key={country.name} className="flex items-center gap-2 text-[11.5px]">
                  <Globe size={11} className="shrink-0 text-primary/40" />
                  <span className="min-w-0 flex-1 truncate text-primary/80">{country.name}</span>
                  <span className="font-semibold tabular-nums text-primary">{fmtNum(country.count)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Engagement" icon={Heart} bodyClassName="space-y-3 p-3.5">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile label="Swipes · 7d" value={fmtNum(engagement.swipes7d)} icon={Heart} tone="violet" hint={`${fmtNum(engagement.swipesTotal)} all time`} />
          <StatTile label="Matches" value={fmtNum(engagement.matchesTotal)} icon={Heart} tone="gold" hint={`${fmtNum(engagement.matches7d)} new in 7 days`} />
          <StatTile label="Profile views · 7d" value={fmtNum(engagement.profileViews7d)} icon={Activity} tone="info" hint={`${fmtNum(engagement.profileViewsTotal)} all time`} />
          <StatTile label="Revenue" value={`₹${(engagement.revenue / 100).toLocaleString("en-IN")}`} icon={Database} tone="ok" hint="captured + authorized" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="warn">super likes {fmtNum(engagement.superLikes)}</Chip>
          <Chip tone="violet">compliments {fmtNum(engagement.compliments)}</Chip>
          <Chip tone="danger">reports {fmtNum(engagement.reports)}</Chip>
          <Chip tone="neutral">messages {fmtNum(engagement.messages)}</Chip>
          <Chip tone="neutral">swipes 24h {fmtNum(engagement.swipes24h)}</Chip>
        </div>
      </Panel>

      <Panel title="Storage & data" icon={Database} bodyClassName="space-y-3 p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-2">
          <StorageMeter
            label="D1 database"
            used={d1Size}
            limit={storage.limits?.d1FreeBytes ?? 5 * 1024 ** 3}
            detail={`${d1Tables !== null ? `${d1Tables} tables` : "tables n/a"} · accounts, matches, chat metadata`}
            tracked={d1Size !== null || storage.d1Tracked === true}
          />
          <StorageMeter
            label="R2 photo storage"
            used={storage.r2Bytes}
            limit={storage.limits?.r2FreeBytes ?? 10 * 1024 ** 3}
            detail={`${fmtNum(storage.r2Objects)} photos · ${fmtBytes(storage.r2Objects > 0 ? Math.round(storage.r2Bytes / storage.r2Objects) : 0)} avg size`}
            tracked
          />
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile label="Auth accounts" value={fbUsers !== null ? fmtNum(fbUsers) : "—"} icon={ShieldCheck} tone="ok" hint="login accounts" />
          <StatTile label="Chat edge" value={chat?.ok ? `${chat.sockets ?? 0}` : "0"} icon={MessageSquare} tone={chat?.ok ? "gold" : "neutral"} hint={chat?.ok ? `${chat.onlineUsers ?? 0} users online` : "no live sockets"} />
          <StatTile label="Profiles (D1)" value={fmtNum(users.total)} icon={Users} tone="info" hint="rows in profiles table" />
          <StatTile label="Messages (D1)" value={fmtNum(engagement.messages)} icon={MessageSquare} tone="violet" hint="chat messages stored" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone={telegram.configured ? "ok" : "danger"} dot>
            telegram {telegram.botUsername ? `@${telegram.botUsername}` : telegram.configured ? "configured" : "off"}
          </Chip>
          <Chip tone="neutral">groups {fmtNum(telegram.groups)}</Chip>
          <Chip tone="neutral">linked {fmtNum(telegram.linkedUsers)}</Chip>
          <Chip tone="neutral">queued {fmtNum(telegram.queued)}</Chip>
          {telegram.undelivered > 0 && <Chip tone="warn">undelivered {fmtNum(telegram.undelivered)}</Chip>}
        </div>
      </Panel>

      <Panel title="Connected services" icon={Server} bodyClassName="grid gap-2 p-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {connections.map((connection) => (
          <div key={connection.id} className="rounded-lg flex items-center gap-2.5 border border-black/[0.06] bg-surface-muted/40 px-3 py-2.5">
            <span className={`h-2 w-2 shrink-0 rounded-full ${connection.connected ? "bg-emerald-500" : "bg-rose-400"}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-semibold text-primary">{connection.name}</p>
              <p className="truncate text-[11px] text-primary-muted">{connection.detail}</p>
            </div>
            <Chip tone={connection.connected ? "ok" : "danger"}>{connection.connected ? "live" : "off"}</Chip>
          </div>
        ))}
      </Panel>

      {!can("users.export") && (
        <p className="text-[10.5px] text-primary-muted">Export is limited to admin and owner roles.</p>
      )}
    </div>
  );
}
