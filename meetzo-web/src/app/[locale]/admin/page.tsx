"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useFormatter } from "next-intl";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Database,
  Flag,
  Gavel,
  Heart,
  Inbox,
  MessageSquare,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Link, useRouter } from "@/i18n/navigation";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { ADMIN_NAV, type AdminOverview, type Tone } from "@/components/admin/types";
import {
  Avatar, Btn, Chip, EmptyState, LoadingBlock, Notice, Panel, Segmented, SkeletonPage,
  StatTile, StatusChip, TONE_CLASS, fmtBytes, fmtMoney, relTime,
} from "@/components/admin/ui";
import {
  getAdminAnalytics,
  getAdminEcosystemOverview,
  type AdminEcosystemOverviewPayload,
} from "@/lib/adminApi";
import type { AdminAnalytics } from "@/lib/database";
import { formatProfileLocation } from "@/lib/profileLocation";

type FeedItem = {
  id: string;
  icon: LucideIcon;
  tone: Tone;
  title: string;
  detail?: string;
  at: string;
  href: string;
};

function buildFeed({ recent }: AdminOverview, allowed: Set<string>): FeedItem[] {
  const items: FeedItem[] = [];
  if (allowed.has("/admin/users")) {
    for (const member of recent.users) {
      items.push({
        id: `member-${member.uid}`,
        icon: UserPlus,
        tone: "info",
        title: `${member.fullName || "New member"} joined`,
        detail: formatProfileLocation(member),
        at: member.createdAt,
        href: `/admin/users?q=${encodeURIComponent(member.uid)}`,
      });
    }
  }
  if (allowed.has("/admin/reports")) {
    for (const report of recent.reports) {
      items.push({
        id: `report-${report.id}`,
        icon: Flag,
        tone: report.status === "open" ? "danger" : "neutral",
        title: `Report on ${report.reported_name || report.reported_uid.slice(0, 8)}`,
        detail: report.reason,
        at: report.created_at,
        href: "/admin/reports",
      });
    }
  }
  if (allowed.has("/admin/payments")) {
    for (const payment of recent.payments) {
      items.push({
        id: `payment-${payment.id}`,
        icon: Wallet,
        tone: payment.status === "captured" ? "ok" : "neutral",
        title: `${fmtMoney(payment.amount)} payment`,
        detail: payment.status.replace(/_/g, " "),
        at: payment.paid_at || payment.created_at,
        href: "/admin/payments",
      });
    }
  }
  if (allowed.has("/admin/appeals")) {
    for (const appeal of recent.appeals) {
      items.push({
        id: `appeal-${appeal.id}`,
        icon: Gavel,
        tone: "violet",
        title: `Appeal from ${appeal.full_name || appeal.uid.slice(0, 8)}`,
        detail: appeal.reason,
        at: appeal.created_at,
        href: "/admin/appeals",
      });
    }
  }
  if (allowed.has("/admin/feedback")) {
    for (const feedback of recent.feedback) {
      items.push({
        id: `feedback-${feedback.id}`,
        icon: MessageSquare,
        tone: "info",
        title: feedback.subject || "Feedback received",
        detail: feedback.message.slice(0, 90),
        at: feedback.created_at,
        href: "/admin/feedback",
      });
    }
  }
  if (allowed.has("/admin/verifications")) {
    for (const member of recent.verifications) {
      items.push({
        id: `verification-${member.uid}`,
        icon: ShieldCheck,
        tone: "warn",
        title: `${member.fullName || "Member"} requested verification`,
        detail: member.email || undefined,
        at: member.updatedAt,
        href: "/admin/verifications",
      });
    }
  }
  return items
    .filter(({ at }) => Number.isFinite(Date.parse(at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 12);
}

const RANGE_OPTIONS = [
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
] as const;
type Range = (typeof RANGE_OPTIONS)[number]["id"];

function ActivityChart() {
  const format = useFormatter();
  const fillId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [range, setRange] = useState<Range>("7");
  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setUnavailable(false);
    try {
      const data = await getAdminAnalytics();
      if (id === request.current) setAnalytics(data);
    } catch {
      if (id === request.current) setUnavailable(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefreshSignal(load);

  const periodStart = analytics ? Date.parse(analytics.generatedAt.slice(0, 10)) - (Number(range) - 1) * 86_400_000 : 0;
  const points = (analytics?.traffic.daily ?? [])
    .filter(({ day }) => Number.isFinite(Date.parse(day)) && Date.parse(day) >= periodStart)
    .sort((a, b) => a.day.localeCompare(b.day));
  const requests = points.reduce((total, point) => total + point.total, 0);
  const errors = points.reduce((total, point) => total + point.errors, 0);
  const dayLabel = (day: string) => format.dateTime(new Date(`${day}T00:00:00Z`), { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <Panel
      title="Platform activity"
      hint="API requests by day"
      icon={Activity}
      tone="violet"
      action={<Segmented value={range} onChange={setRange} options={[...RANGE_OPTIONS]} />}
      bodyClassName="space-y-4 p-4 sm:p-5"
      className="h-full"
    >
      {!analytics && !unavailable && <LoadingBlock label="Loading activity…" />}
      {unavailable && (
        <Notice tone="warn" title="Activity data could not refresh" action={<Btn onClick={() => void load()}>Retry</Btn>}>
          {analytics ? "Showing the last snapshot." : undefined}
        </Notice>
      )}
      {analytics && points.length === 0 && <EmptyState icon={<Activity size={20} />} label="No requests recorded for this period" />}
      {analytics && points.length > 0 && (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="admin-stat-value text-[26px] font-semibold leading-none tracking-tight">{format.number(requests)}</span>
              <span className="text-[12px] font-medium text-primary-muted">requests</span>
            </div>
            <Link
              href="/admin/observability"
              className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[12px] font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
            >
              {format.number(errors)} errors in this period
              <ArrowUpRight size={12} />
            </Link>
          </div>
          <div className="admin-chart-canvas" role="img" aria-label={`Daily API requests over the last ${range} days. ${format.number(requests)} requests`} dir="ltr">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={points} margin={{ top: 10, right: 8, left: 0, bottom: 1 }}>
                <defs>
                  <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.21} />
                    <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0.015} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#e6eaf2" strokeDasharray="4 4" vertical={false} />
                <XAxis dataKey="day" tickFormatter={dayLabel} axisLine={false} tickLine={false} tickMargin={9} minTickGap={22} tick={{ fill: "#59667b", fontSize: 11 }} />
                <YAxis width={40} axisLine={false} tickLine={false} tickCount={5} allowDecimals={false} tickFormatter={(value: number) => format.number(value, { notation: "compact" })} tick={{ fill: "#59667b", fontSize: 11 }} />
                <Tooltip
                  labelFormatter={(day: string) => dayLabel(day)}
                  formatter={(value: number) => [format.number(value), "Requests"]}
                  contentStyle={{ borderRadius: 10, border: "1px solid #e1e6ef", color: "#172033", fontSize: 12 }}
                  cursor={{ stroke: "#8d86e8", strokeDasharray: "3 3" }}
                />
                <Area type="monotone" dataKey="total" stroke="var(--color-accent)" strokeWidth={2.5} fill={`url(#${fillId})`} activeDot={{ r: 4 }} dot={points.length === 1} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <details className="border-t border-border pt-3 text-[12px]">
            <summary className="w-fit cursor-pointer rounded-sm font-semibold text-accent">Daily figures</summary>
            <div className="admin-table-scroll mt-2 max-h-56 overflow-y-auto">
              <table className="w-full text-start">
                <thead>
                  <tr>
                    <th scope="col" className="rounded-ss-md px-2 py-1.5">Date</th>
                    <th scope="col" className="px-2 py-1.5 text-end">Requests</th>
                    <th scope="col" className="rounded-se-md px-2 py-1.5 text-end">Errors</th>
                  </tr>
                </thead>
                <tbody>
                  {[...points].reverse().map((point) => (
                    <tr key={point.day}>
                      <td className="border-b border-border px-2 py-1.5"><time dateTime={point.day}>{dayLabel(point.day)}</time></td>
                      <td className="border-b border-border px-2 py-1.5 text-end tabular-nums">{format.number(point.total)}</td>
                      <td className="border-b border-border px-2 py-1.5 text-end tabular-nums">{format.number(point.errors)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}

const QUEUE_ORDER = ["reports", "verifications", "appeals", "refund-requests", "feedback", "referrals", "content-ops", "governance", "observability"];

function ReviewQueue({ overview }: { overview: AdminOverview }) {
  const { can } = useAdmin();
  const format = useFormatter();
  const queues = QUEUE_ORDER.flatMap((id) => {
    const item = ADMIN_NAV.find((entry) => entry.id === id);
    if (!item?.countKey || !can(item.permission)) return [];
    return [{ ...item, count: overview.queues[item.countKey] ?? 0 }];
  });
  const waiting = queues.reduce((total, item) => total + item.count, 0);

  return (
    <Panel title="Review queue" icon={Inbox} hint="Items awaiting an admin response" className="h-full"
      action={<Chip tone={waiting > 0 ? "warn" : "ok"} dot>{waiting > 0 ? `${format.number(waiting)} waiting` : "All clear"}</Chip>}
      bodyClassName="p-2.5 sm:p-3"
    >
      {queues.length > 0 ? (
        <ul className="divide-y divide-border/70">
          {queues.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="group flex min-h-12 items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-surface-muted">
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${item.count ? "bg-[var(--admin-accent-soft)] text-accent" : "bg-surface-muted text-primary-muted"}`}>
                  <item.icon size={16} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight">{item.label}</span>
                <span className={`min-w-7 shrink-0 rounded-md px-1.5 py-0.5 text-center text-[12px] font-semibold tabular-nums ${item.count ? "bg-[var(--admin-accent-soft)] text-accent" : "bg-surface-muted text-primary-muted"}`}>
                  {format.number(item.count)}
                </span>
                <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-primary-muted group-hover:text-accent rtl:rotate-180" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<CheckCircle2 size={20} />} label="No queues for your role" />
      )}
    </Panel>
  );
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const format = useFormatter();
  const { overview, overviewError, refreshOverview, can } = useAdmin();

  const [eco, setEco] = useState<AdminEcosystemOverviewPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAdminEcosystemOverview().then((data) => {
      if (!cancelled) setEco(data);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [overview?.generatedAt]);

  if (!overview && !overviewError) return <SkeletonPage />;
  if (!overview) {
    return <EmptyState icon={<Activity size={20} />} label="Overview unavailable" hint={overviewError ?? undefined}
      action={<Btn size="md" variant="primary" onClick={() => void refreshOverview()}>Retry</Btn>}
    />;
  }

  const { stats, channels, storage } = overview;
  const allowed = new Set(ADMIN_NAV.filter((item) => can(item.permission)).map((item) => item.href));
  const feed = buildFeed(overview, allowed);
  const compact = (value: number) => format.number(value, { notation: "compact", maximumFractionDigits: 1 });
  const money = (paise: number) => format.number(paise / 100, { style: "currency", currency: "INR", currencyDisplay: "narrowSymbol", notation: "compact", maximumFractionDigits: 1 });
  const latestMembers = overview.recent.users.slice(0, 5);

  return (
    <div className="space-y-4 lg:space-y-5">
      <section aria-label="Key metrics" className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
        <StatTile label="Total members" value={compact(stats.users)} tone="violet" icon={Users} hint={`${compact(stats.verified)} verified members`} onClick={allowed.has("/admin/users") ? () => router.push("/admin/users") : undefined} />
        <StatTile label="Active members" value={compact(stats.active24h)} tone="info" icon={Activity} hint={`Last 24 hours · ${compact(stats.onlineNow)} online`} onClick={allowed.has("/admin/analytics") ? () => router.push("/admin/analytics") : undefined} />
        <StatTile label="New today" value={compact(stats.newToday)} tone="ok" icon={UserPlus} hint={`${compact(stats.new7d)} joined in 7 days`} onClick={allowed.has("/admin/users") ? () => router.push("/admin/users") : undefined} />
        {allowed.has("/admin/payments") ? (
          <StatTile label="Monthly revenue" value={money(stats.revenueMonth)} tone="gold" icon={Wallet} hint={`${money(stats.revenueToday)} captured today`} onClick={() => router.push("/admin/payments")} />
        ) : (
          <StatTile label="Matches" value={compact(stats.matches)} tone="gold" icon={Heart} hint={`${compact(stats.messages)} messages overall`} />
        )}
      </section>

      {overviewError && (
        <Notice tone="warn" title="Showing the last overview snapshot" action={<Btn size="sm" onClick={() => void refreshOverview()}>Retry</Btn>}>
          {overviewError}
        </Notice>
      )}

      <div className={`grid gap-4 lg:gap-5 ${allowed.has("/admin/analytics") ? "xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]" : ""}`}>
        {allowed.has("/admin/analytics") && <ActivityChart />}
        <ReviewQueue overview={overview} />
      </div>

      <div className={`grid gap-4 lg:gap-5 ${allowed.has("/admin/users") ? "xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]" : ""}`}>
        <Panel title="Recent activity" icon={TrendingUp} bodyClassName="p-0">
          {feed.length === 0 ? (
            <p className="p-6 text-center text-[13px] text-primary-muted">No recent activity to display.</p>
          ) : (
            <ul className="divide-y divide-border">
              {feed.map((item) => (
                <li key={item.id}>
                  <Link href={item.href} className="group flex min-w-0 items-center gap-3 px-4 py-3 hover:bg-surface-muted focus-visible:-outline-offset-2 sm:px-5">
                    <span className={`grid size-8 shrink-0 place-items-center rounded-lg border ${TONE_CLASS[item.tone]}`}>
                      <item.icon size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold">{item.title}</span>
                      {item.detail && <span className="block truncate text-[12px] text-primary-muted">{item.detail}</span>}
                    </span>
                    <time className="shrink-0 text-[11px] text-primary-muted sm:text-[12px]" dateTime={item.at}>{relTime(item.at)}</time>
                    <ChevronRight size={14} aria-hidden="true" className="hidden shrink-0 text-primary-muted group-hover:text-accent sm:block rtl:rotate-180" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {allowed.has("/admin/users") && (
          <Panel title="Newest members" icon={Users}
            action={<Link href="/admin/users" className="inline-flex items-center gap-1 rounded-md text-[12px] font-semibold text-accent hover:underline">View members <ArrowUpRight size={13} aria-hidden="true" /></Link>}
            bodyClassName="p-0"
          >
            {latestMembers.length === 0 ? (
              <p className="p-6 text-center text-[13px] text-primary-muted">No member sign-ups to display.</p>
            ) : (
              <ul className="divide-y divide-border">
                {latestMembers.map((member) => (
                  <li key={member.uid}>
                    <Link className="flex min-w-0 items-center gap-2.5 px-4 py-3 hover:bg-surface-muted focus-visible:-outline-offset-2" href={`/admin/users?q=${encodeURIComponent(member.uid)}`}>
                      <Avatar size="sm" src={member.photos?.[0]} name={member.fullName} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold">{member.fullName || "Unnamed member"}</span>
                        <span className="block truncate text-[11px] text-primary-muted">{member.email || relTime(member.createdAt)}</span>
                      </span>
                      <StatusChip status={(member.planTier || "free").replace(/_/g, " ")} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>

      <Panel title="Platform details" icon={Database} bodyClassName="p-4 sm:p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["Matches", compact(stats.matches)],
            ["Messages", compact(stats.messages)],
            ["Premium members", compact(stats.premium)],
            ["Telegram accounts", compact(channels.telegramLinked)],
            ["Broadcasts sent", compact(channels.broadcasts)],
            ["Database size", storage.d1Bytes == null ? "Unavailable" : fmtBytes(storage.d1Bytes)],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[12px] font-medium text-primary-muted">{label}</dt>
              <dd className="mt-1 text-[16px] font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      {eco && (
        <Panel
          title="Ecosystem command pulse"
          hint="Live cross-subsystem posture across safety, governance, economy and workers"
          icon={ShieldCheck}
          tone="info"
          bodyClassName="p-4 sm:p-5"
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Link href="/admin/safety" className="group rounded-xl border border-border bg-surface-muted/40 p-3.5 transition-colors hover:border-accent/50 hover:bg-surface-muted">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-primary-muted">Safety &amp; Threats</span>
                <Chip tone={eco.safety.criticalIncidents > 0 || eco.safety.activeThreats > 0 ? "danger" : "ok"}>
                  {eco.safety.criticalIncidents > 0 ? `${eco.safety.criticalIncidents} critical` : "Monitored"}
                </Chip>
              </div>
              <p className="mt-2 text-[20px] font-semibold tabular-nums text-primary">{format.number(eco.safety.openIncidents)} open incidents</p>
              <p className="mt-1 text-[12px] text-primary-muted">
                {format.number(eco.safety.activeThreats)} threats · {format.number(eco.safety.openModSignals)} signals · {format.number(eco.safety.flaggedPrompts)} prompt flags
              </p>
            </Link>

            <Link href="/admin/governance" className="group rounded-xl border border-border bg-surface-muted/40 p-3.5 transition-colors hover:border-accent/50 hover:bg-surface-muted">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-primary-muted">Data Governance</span>
                <Chip tone={eco.governance.overdueDsars > 0 ? "danger" : eco.governance.openDsars > 0 ? "warn" : "ok"}>
                  {eco.governance.overdueDsars > 0 ? `${eco.governance.overdueDsars} overdue` : "Within SLA"}
                </Chip>
              </div>
              <p className="mt-2 text-[20px] font-semibold tabular-nums text-primary">{format.number(eco.governance.openDsars)} open DSARs</p>
              <p className="mt-1 text-[12px] text-primary-muted">
                {format.number(eco.governance.activeLegalHolds)} legal holds · {format.number(eco.governance.activePolicies)} retention policies
              </p>
            </Link>

            <Link href="/admin/ecosystem" className="group rounded-xl border border-border bg-surface-muted/40 p-3.5 transition-colors hover:border-accent/50 hover:bg-surface-muted">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-primary-muted">Creators &amp; Economy</span>
                <Chip tone="gold">{format.number(eco.economy.transactions24h)} tx / 24h</Chip>
              </div>
              <p className="mt-2 text-[20px] font-semibold tabular-nums text-primary">{format.number(eco.creators.total)} creators</p>
              <p className="mt-1 text-[12px] text-primary-muted">
                {format.number(eco.creators.verified)} verified · {format.number(eco.economy.activeCurrencies)} currencies · {format.number(eco.economy.activeItems)} shop items
              </p>
            </Link>

            <Link href="/admin/observability" className="group rounded-xl border border-border bg-surface-muted/40 p-3.5 transition-colors hover:border-accent/50 hover:bg-surface-muted">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-primary-muted">Reliability &amp; Community</span>
                <Chip tone={eco.platform.deadJobs > 0 ? "warn" : "ok"}>
                  {eco.platform.deadJobs > 0 ? `${eco.platform.deadJobs} dead jobs` : "Workers healthy"}
                </Chip>
              </div>
              <p className="mt-2 text-[20px] font-semibold tabular-nums text-primary">{format.number(eco.community.activeCoupleSpaces)} couple spaces</p>
              <p className="mt-1 text-[12px] text-primary-muted">
                {format.number(eco.community.activeSpotlights)} spotlights · {format.number(eco.community.pendingVenues)} pending venues · {format.number(eco.platform.runningExperiments)} experiments
              </p>
            </Link>
          </div>
        </Panel>
      )}
    </div>
  );
}
