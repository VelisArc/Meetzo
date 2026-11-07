"use client";

import { useMemo } from "react";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Database,
  Flag,
  Gavel,
  Gift,
  HardDrive,
  Heart,
  Inbox,
  LayoutDashboard,
  Mail,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import type { AdminOverview, Tone } from "@/components/admin/types";
import {
  Avatar,
  Btn,
  Chip,
  EmptyState,
  Notice,
  Panel,
  SkeletonPage,
  StatTile,
  TONE_CLASS,
  fmtBytes,
  fmtMoney,
  fmtNum,
  relTime,
} from "@/components/admin/ui";

type FeedItem = {
  id: string;
  icon: LucideIcon;
  tone: Tone;
  title: string;
  detail?: string;
  at: string;
  href: string;
};

function buildFeed(overview: AdminOverview): FeedItem[] {
  const items: FeedItem[] = [];
  for (const user of overview.recent.users) {
    items.push({
      id: `u-${user.uid}`,
      icon: UserPlus,
      tone: "info",
      title: `${user.fullName || "New member"} joined`,
      detail: [user.city, user.location].filter(Boolean).join(", ") || "no location set",
      at: user.createdAt,
      href: `/admin/users?q=${encodeURIComponent(user.uid)}`,
    });
  }
  for (const report of overview.recent.reports) {
    items.push({
      id: `r-${report.id}`,
      icon: Flag,
      tone: report.status === "open" ? "danger" : "neutral",
      title: `Report on ${report.reported_name || report.reported_uid?.slice(0, 8)}`,
      detail: report.reason,
      at: report.created_at,
      href: "/admin/reports",
    });
  }
  for (const payment of overview.recent.payments) {
    items.push({
      id: `p-${payment.id}`,
      icon: Wallet,
      tone: "ok",
      title: `${fmtMoney(payment.amount)} payment ${payment.status}`,
      detail: `${payment.plan_id || "plan"} · ${payment.uid.slice(0, 8)}…`,
      at: payment.paid_at || payment.created_at,
      href: "/admin/payments",
    });
  }
  for (const appeal of overview.recent.appeals) {
    items.push({
      id: `a-${appeal.id}`,
      icon: Gavel,
      tone: appeal.status === "open" ? "violet" : "neutral",
      title: `Appeal from ${appeal.full_name || appeal.uid?.slice(0, 8)}`,
      detail: appeal.reason,
      at: appeal.created_at,
      href: "/admin/appeals",
    });
  }
  for (const feedback of overview.recent.feedback) {
    items.push({
      id: `f-${feedback.id}`,
      icon: Inbox,
      tone: feedback.status === "open" ? "warn" : "neutral",
      title: feedback.subject || "Feedback sent",
      detail: feedback.message.slice(0, 90),
      at: feedback.created_at,
      href: "/admin/feedback",
    });
  }
  for (const verification of overview.recent.verifications) {
    items.push({
      id: `v-${verification.uid}`,
      icon: ShieldCheck,
      tone: "warn",
      title: `${verification.fullName || "Member"} requested verification`,
      detail: verification.email || undefined,
      at: verification.updatedAt,
      href: "/admin/verifications",
    });
  }
  return items
    .filter((item) => Number.isFinite(new Date(item.at).getTime()))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 12);
}

export default function AdminOverviewPage() {
  const router = useRouter();
  const { overview, overviewLoading, overviewError, refreshOverview, can, role } = useAdmin();
  useAdminRefreshSignal(refreshOverview);

  const feed = useMemo(() => (overview ? buildFeed(overview) : []), [overview]);

  if (!overview && overviewLoading) return <SkeletonPage />;
  if (!overview) {
    return (
      <EmptyState
        icon={<Activity size={20} />}
        label="Overview unavailable"
        hint={overviewError || "The API did not answer. Check the server status and retry."}
        action={<Btn size="md" variant="primary" onClick={() => void refreshOverview()}>Retry</Btn>}
      />
    );
  }

  const { stats, queues, channels, storage } = overview;
  const openTotal = queues.verifications + queues.reports + queues.appeals + queues.feedback + queues.referrals;

  const cards: Array<{ label: string; value: number | string; icon: LucideIcon; tone: Tone; hint?: string; href?: string }> = [
    { label: "Members", value: fmtNum(stats.users), icon: Users, tone: "neutral", hint: `${stats.premium} premium · ${stats.verified} verified`, href: "/admin/users" },
    { label: "New today", value: fmtNum(stats.newToday), icon: UserPlus, tone: "info", hint: `${fmtNum(stats.new7d)} in 7 days`, href: "/admin/users" },
    { label: "Active 24h", value: fmtNum(stats.active24h), icon: Activity, tone: "violet", hint: `${fmtNum(stats.onlineNow)} online now` },
    { label: "Matches", value: fmtNum(stats.matches), icon: Heart, tone: "gold", hint: `${fmtNum(stats.messages)} messages` },
    { label: "Open reports", value: fmtNum(stats.openReports), icon: Flag, tone: stats.openReports > 0 ? "danger" : "ok", hint: `${fmtNum(stats.totalReports)} filed all-time`, href: "/admin/reports" },
    { label: "Pending checks", value: fmtNum(stats.pendingVerifications), icon: ShieldCheck, tone: stats.pendingVerifications > 0 ? "warn" : "ok", hint: "photo verification queue", href: "/admin/verifications" },
    { label: "Revenue today", value: fmtMoney(stats.revenueToday), icon: TrendingUp, tone: "ok", hint: `${fmtMoney(stats.revenueMonth)} this month`, href: "/admin/payments" },
    { label: "Feedback", value: fmtNum(stats.openFeedback), icon: Inbox, tone: stats.openFeedback > 0 ? "warn" : "ok", hint: `${fmtNum(stats.totalFeedback)} all-time`, href: "/admin/feedback" },
    { label: "Invites in review", value: fmtNum(stats.openReferrals), icon: Gift, tone: stats.openReferrals > 0 ? "violet" : "ok", hint: `${fmtNum(stats.totalReferrals)} invites all-time`, href: "/admin/referrals" },
  ];

  const queuesList: Array<{ label: string; count: number; icon: LucideIcon; tone: Tone; href: string }> = [
    { label: "Verifications", count: queues.verifications, icon: ShieldCheck, tone: "warn", href: "/admin/verifications" },
    { label: "Reports", count: queues.reports, icon: Flag, tone: "danger", href: "/admin/reports" },
    { label: "Appeals", count: queues.appeals, icon: Gavel, tone: "violet", href: "/admin/appeals" },
    { label: "Feedback", count: queues.feedback, icon: MessageSquare, tone: "ok", href: "/admin/feedback" },
    { label: "Referrals", count: queues.referrals, icon: Gift, tone: "violet", href: "/admin/referrals" },
  ];

  // The annotation has to sit on the array literal, not on the filtered result:
  // otherwise the permission strings widen to `string` before `can()` sees them.
  const quickActions = ([
    { label: "Review verifications", hint: "Approve or reject selfies", icon: ShieldCheck, href: "/admin/verifications", permission: "verifications.view" },
    { label: "Triage reports", hint: "Resolve the safety queue", icon: Flag, href: "/admin/reports", permission: "reports.view" },
    { label: "Send a broadcast", hint: "Email a selected audience", icon: Mail, href: "/admin/email", permission: "email.send" },
    { label: "Console settings", hint: "Rules, branding and coupons", icon: LayoutDashboard, href: "/admin/settings", permission: "settings.view" },
  ] as Array<{ label: string; hint: string; icon: LucideIcon; href: string; permission: Parameters<typeof can>[0] }>)
    .filter((action) => can(action.permission));

  return (
    <div className="space-y-5 lg:space-y-6">
      <section className="relative isolate overflow-hidden rounded-[24px] bg-[#14251d] px-5 py-6 text-white shadow-[0_22px_46px_-30px_rgba(20,37,29,0.75)] sm:px-7 sm:py-7">
        <div aria-hidden className="absolute -right-10 -top-24 -z-10 h-64 w-64 rounded-full bg-[#c8e873]/15 blur-3xl" />
        <div aria-hidden className="absolute bottom-0 right-0 -z-10 h-px w-2/3 bg-gradient-to-l from-[#d7f27b]/60 to-transparent" />
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-[#d7f27b]"><span className="h-1.5 w-1.5 rounded-full bg-[#d7f27b] shadow-[0_0_12px_#d7f27b]" />Meetzo operations studio</p>
            <h2 className="mt-3 text-[27px] font-semibold leading-tight tracking-[-0.045em] text-white sm:text-[32px]">Community overview</h2>
            <p className="mt-2 max-w-lg text-[13px] leading-relaxed text-[#bdcbbf]">A live view of member growth, platform activity and the decisions waiting for your team.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:min-w-[330px]">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur-sm">
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#9fb2a4]">Active in 24h</p>
              <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.04em] text-white tabular-nums">{fmtNum(stats.active24h)}</p>
            </div>
            <div className="rounded-2xl border border-[#d7f27b]/20 bg-[#d7f27b]/10 px-4 py-3">
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#d7f27b]">Needs attention</p>
              <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.04em] text-white tabular-nums">{fmtNum(openTotal)}</p>
            </div>
          </div>
        </div>
      </section>

      {openTotal > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-[#fffaf0] px-4 py-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <ShieldAlert size={15} strokeWidth={2.1} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-slate-900">{openTotal} {openTotal === 1 ? "item is" : "items are"} waiting for a decision</p>
            <p className="mt-0.5 truncate text-[12px] text-slate-600">
              {queuesList.filter((q) => q.count > 0).map((q) => `${q.count} ${q.label.toLowerCase()}`).join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {queuesList.filter((q) => q.count > 0).slice(0, 3).map((q) => (
              <Btn key={q.href} size="xs" variant="secondary" icon={<q.icon size={11} />} onClick={() => router.push(q.href)}>
                {q.label}
              </Btn>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#cfe3c6] bg-[#f5faef] px-4 py-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 size={15} strokeWidth={2.1} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-slate-900">Every queue is clear</p>
            <p className="mt-0.5 text-[12px] text-slate-600">No verifications, reports, appeals or feedback need a decision.</p>
          </div>
          <span className="shrink-0 text-[12px] font-medium text-slate-500">{stats.newToday} {stats.newToday === 1 ? "signup" : "signups"} today</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {cards.map((card) => (
          <StatTile
            key={card.label}
            label={card.label}
            value={card.value}
            icon={card.icon}
            tone={card.tone}
            hint={card.hint}
            onClick={card.href ? () => router.push(card.href as string) : undefined}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 lg:gap-5">
        <div className="xl:col-span-2">
          <Panel
            title="Recent activity"
            icon={Activity}
            hint="Signups, reports, payments, appeals & feedback"
            action={<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">{feed.length}</span>}
            bodyClassName="p-0"
          >
            {feed.length === 0 ? (
              <p className="px-4 py-12 text-center text-[13px] text-primary-muted">Nothing has happened yet — the timeline fills up as members join.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {feed.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => router.push(item.href)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-900 sm:px-5"
                    >
                      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${TONE_CLASS[item.tone]}`}>
                        <item.icon size={12.5} strokeWidth={2.2} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-slate-900">{item.title}</span>
                        {item.detail && <span className="mt-0.5 block truncate text-[12px] text-slate-500">{item.detail}</span>}
                      </span>
                      <span className="shrink-0 pt-0.5 text-right">
                        <span className="block text-[12px] font-medium tabular-nums text-slate-500">{relTime(item.at)}</span>
                        <span className="mt-0.5 hidden text-[11px] uppercase tracking-[0.1em] text-slate-400 sm:block">{new Date(item.at).toLocaleDateString()}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-3 lg:space-y-4">
          <Panel
            title="Queues"
            icon={ShieldCheck}
            hint={openTotal > 0 ? `${openTotal} awaiting review` : "nothing awaiting review"}
            tone={openTotal > 0 ? "warn" : "ok"}
            bodyClassName="space-y-1.5 p-3"
          >
            {queuesList.map((queue) => (
              <button
                key={queue.href}
                type="button"
                onClick={() => router.push(queue.href)}
                className="group relative flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-slate-50"
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${TONE_CLASS[queue.tone]}`}>
                  <queue.icon size={14} strokeWidth={2.1} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-primary">{queue.label}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-primary-muted">{queue.count > 0 ? `${queue.count} waiting` : "All clear"}</span>
                </span>
                <span className={`text-[18px] font-semibold leading-none tabular-nums ${queue.count > 0 ? "text-primary" : "text-slate-300"}`}>{queue.count}</span>
                <ChevronRight size={13} className="text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-600" />
              </button>
            ))}
          </Panel>

          <Panel title="Newest members" icon={UserCheck} hint="Latest signups" action={<Btn size="xs" variant="ghost" icon={<ArrowUpRight size={11} />} onClick={() => router.push("/admin/users")}>All</Btn>} bodyClassName="p-2">
            {overview.recent.users.length === 0 ? (
              <p className="px-2 py-8 text-center text-[13px] text-primary-muted">No member rows yet.</p>
            ) : (
              <div className="space-y-0.5">
                {overview.recent.users.slice(0, 6).map((user) => (
                  <button
                    key={user.uid}
                    type="button"
                    onClick={() => router.push(`/admin/users?q=${encodeURIComponent(user.uid)}`)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-50"
                  >
                    <Avatar size="sm" src={user.photos?.[0]} name={user.fullName} ring />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-primary">{user.fullName || "Unnamed"}</span>
                      <span className="block truncate text-[11px] text-primary-muted">{user.email || user.uid}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <Chip tone={user.planTier !== "free" ? "gold" : "neutral"}>{user.planTier.replace(/_/g, " ")}</Chip>
                      <span className="text-[11px] tabular-nums text-primary-muted">{relTime(user.createdAt)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-5">
        <Panel title="Revenue" icon={Wallet} hint="Captured payments" bodyClassName="space-y-2 p-3.5">
          <div className="flex items-end justify-between gap-3 border-b border-slate-100 pb-2.5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary-muted">This month</p>
              <p className="mt-1 text-[24px] font-semibold tabular-nums text-primary">{fmtMoney(stats.revenueMonth)}</p>
            </div>
            <Chip tone="ok" dot>live</Chip>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-primary-muted">Today</span>
            <strong className="tabular-nums text-primary">{fmtMoney(stats.revenueToday)}</strong>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-primary-muted">Premium members</span>
            <strong className="tabular-nums text-primary">{fmtNum(stats.premium)}</strong>
          </div>
          <Btn size="sm" variant="secondary" className="mt-1 w-full" icon={<ArrowUpRight size={12} />} onClick={() => router.push("/admin/payments")}>
            Open payments
          </Btn>
        </Panel>

        <Panel title="System health" icon={Database} hint="Storage, database and channels" bodyClassName="space-y-2 p-3.5">
          <div className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-1.5 text-primary-muted"><Database size={11} /> Database</span>
            <strong className="tabular-nums text-primary">{fmtBytes(storage.d1Bytes)} · {storage.d1Tables ?? "—"} tables</strong>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-1.5 text-primary-muted"><HardDrive size={11} /> Verification</span>
            <strong className="tabular-nums text-primary">{fmtNum(stats.pendingVerifications)} pending checks</strong>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-1.5 text-primary-muted"><Users size={11} /> Telegram</span>
            <strong className="tabular-nums text-primary">{fmtNum(channels.telegramLinked)} linked · {fmtNum(channels.telegramGroups)} groups</strong>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-1.5 text-primary-muted"><Mail size={11} /> Broadcasts</span>
            <strong className="tabular-nums text-primary">{fmtNum(channels.broadcasts)} sent</strong>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="flex items-center gap-1.5 text-primary-muted"><Clock size={11} /> Snapshot</span>
            <strong className="tabular-nums text-primary">{relTime(overview.generatedAt)}</strong>
          </div>
        </Panel>

        <Panel title="Quick actions" icon={LayoutDashboard} hint={`Signed in as ${role}`} bodyClassName="space-y-1.5 p-3">
          {quickActions.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-primary-muted">Your role has no quick actions.</p>
          ) : quickActions.map((action) => (
            <button
              key={action.href}
              type="button"
              onClick={() => router.push(action.href)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-50"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500">
                <action.icon size={14} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-primary">{action.label}</span>
                <span className="block truncate text-[11px] text-primary-muted">{action.hint}</span>
              </span>
              <ChevronRight size={12} className="shrink-0 text-slate-300" />
            </button>
          ))}
        </Panel>
      </div>

      {overviewError && (
        <Notice tone="warn" title="Latest refresh failed">
          {overviewError} Showing the last snapshot. <button type="button" className="font-semibold underline" onClick={() => void refreshOverview()}>Retry</button>
        </Notice>
      )}
    </div>
  );
}
