"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Download, Gift, ShieldCheck, Sparkles, Users, X } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { decideAdminReferral, getAdminReferrals } from "@/lib/adminApi";
import type { ReferralRow } from "@/components/admin/types";
import {
  Btn,
  Chip,
  DataTable,
  Drawer,
  EmptyState,
  Notice,
  Panel,
  SearchInput,
  Segmented,
  SkeletonList,
  StatTile,
  fmtDateTime,
  relTime,
  type Column,
} from "@/components/admin/ui";

type Status = "review" | "pending" | "qualified" | "rejected" | "all";

const STATUS_TONE: Record<string, "ok" | "warn" | "info" | "danger" | "neutral"> = {
  qualified: "ok",
  pending: "warn",
  review: "info",
  rejected: "danger",
  legacy: "neutral",
};

// The server stores the machine code; a moderator reads the sentence. Kept in
// one place so the table, the drawer and the CSV agree.
const REASON_LABEL: Record<string, string> = {
  profile_incomplete: "Invitee profile incomplete",
  same_device: "Same device as the referrer",
  device_reused: "Device already earned a trial",
  same_email: "Same email address",
  duplicate_email: "Duplicate email address",
  disposable_email: "Disposable mailbox",
  not_new_account: "Account is not new",
  invite_burst: "Too many invites in a short window",
  manual_review: "Held for manual review",
  account_restricted: "One account is restricted",
};

const RISK_REVIEW_THRESHOLD = 35; // mirrors REVIEW_SCORE in the API

function reasonLabel(code: string | null): string {
  if (!code) return "—";
  return REASON_LABEL[code] || code.replace(/_/g, " ");
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function ReferralsPage() {
  const { can, overview, refreshOverview, toast } = useAdmin();
  const confirm = useConfirmAction();
  const [status, setStatus] = useState<Status>("review");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [rows, setRows] = useState<ReferralRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [rewards, setRewards] = useState<{ granted: number; active: number }>({ granted: 0, active: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [active, setActive] = useState<ReferralRow | null>(null);
  const [reason, setReason] = useState("");
  const [userUid, setUserUid] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setApplied(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminReferrals({
        status: status === "all" ? undefined : status,
        q: applied || undefined,
        limit: 200,
      });
      setRows(data.items || []);
      setTotal(data.total || 0);
      setCounts(data.counts || {});
      setRewards(data.rewards || { granted: 0, active: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the referral ledger");
    } finally {
      setLoading(false);
    }
  }, [status, applied]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const actionable = (row: ReferralRow) => row.status === "review" || row.status === "pending";

  const decide = async (row: ReferralRow, decision: "qualified" | "rejected") => {
    setBusy(row.id);
    try {
      const result = await decideAdminReferral(row.id, decision, reason.trim() || undefined);
      toast(
        decision === "qualified"
          ? result.rewardGranted
            ? "Invite counted — the trial was granted"
            : "Invite counted"
          : "Invite rejected",
        "ok",
      );
      setReason("");
      if (active?.id === row.id) setActive(null);
      await load();
      await refreshOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not record the decision", "danger");
    } finally {
      setBusy(null);
    }
  };

  const ask = (row: ReferralRow, decision: "qualified" | "rejected") => confirm({
    title: decision === "qualified" ? "Count this invite?" : "Reject this invite?",
    description: decision === "qualified"
      ? "The invite counts toward the referrer's two, and the trial is granted immediately if this is the second qualified invite."
      : "The invite stops counting. The referral ledger keeps the row and the reason for the audit trail.",
    details: [
      { label: "Referrer", value: row.referrer_name || row.referrer_uid.slice(0, 8) },
      { label: "Invitee", value: row.invitee_name || row.referred_uid.slice(0, 8) },
      { label: "Current status", value: row.status },
      ...(row.risk_score != null ? [{ label: "Risk score", value: String(row.risk_score) }] : []),
    ],
    confirmLabel: decision === "qualified" ? "Yes, count it" : "Yes, reject",
    tone: decision === "qualified" ? "success" : "warn",
    finalNote: "Every decision is written to the audit log with your account.",
  });

  const exportCsv = () => {
    if (rows.length === 0) return;
    const header = [
      "id", "code", "status", "reason", "risk_score", "risk_flags", "platform",
      "referrer_uid", "referrer_name", "referrer_email",
      "invitee_uid", "invitee_name", "invitee_email",
      "created_at", "qualified_at", "rejected_at", "reward_expires_at",
    ];
    const lines = [header.join(",")];
    for (const row of rows) {
      lines.push([
        row.id, row.code, row.status, row.reason, row.risk_score, (row.risk_flags || []).join("|"),
        row.platform, row.referrer_uid, row.referrer_name, row.referrer_email,
        row.referred_uid, row.invitee_name, row.invitee_email,
        row.created_at, row.qualified_at, row.rejected_at, row.reward_expires_at,
      ].map(csvCell).join(","));
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `meetzo-referrals-${status}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast(`${rows.length} invite(s) exported`, "ok");
  };

  const columns: Column<ReferralRow>[] = useMemo(() => [
    {
      key: "referrer",
      label: "Referrer",
      width: "24%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-primary">
            {row.referrer_name || row.referrer_uid.slice(0, 8)}
          </p>
          <p className="truncate text-[11px] text-primary-muted">{row.referrer_email || row.referrer_uid.slice(0, 12)}</p>
        </div>
      ),
    },
    {
      key: "invitee",
      label: "Invitee",
      width: "22%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-medium text-primary">
            {row.invitee_name || row.referred_uid.slice(0, 8)}
          </p>
          <p className="truncate text-[11px] text-primary-muted">{row.invitee_email || "no email on file"}</p>
        </div>
      ),
    },
    {
      key: "code",
      label: "Code",
      width: "104px",
      render: (row) => (
        <span className="font-mono text-[11.5px] text-primary-muted">{row.code || "—"}</span>
      ),
    },
    {
      key: "status",
      label: "Status",
      width: "150px",
      render: (row) => (
        <div className="min-w-0">
          <Chip tone={STATUS_TONE[row.status] || "neutral"} dot>{row.status}</Chip>
          {row.reason && (
            <p className="mt-1 truncate text-[10.5px] text-primary-muted" title={reasonLabel(row.reason)}>
              {reasonLabel(row.reason)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: "risk",
      label: "Signals",
      width: "108px",
      render: (row) => {
        const score = row.risk_score ?? 0;
        const flags = row.risk_flags?.length ?? 0;
        if (score === 0 && flags === 0) return <span className="text-[11px] text-primary-muted">clean</span>;
        return (
          <div className="flex flex-wrap items-center gap-1">
            <Chip tone={score >= RISK_REVIEW_THRESHOLD ? "warn" : "neutral"} title={`risk score ${score}`}>
              {score}
            </Chip>
            {flags > 0 && <Chip tone="info" title={row.risk_flags.join(", ")}>{flags} flag{flags === 1 ? "" : "s"}</Chip>}
          </div>
        );
      },
    },
    {
      key: "created",
      label: "Invited",
      width: "92px",
      render: (row) => <span className="whitespace-nowrap text-[11px] text-primary-muted">{relTime(row.created_at)}</span>,
    },
    {
      key: "actions",
      label: "",
      align: "right",
      render: (row) => (
        <div className="flex justify-end gap-1.5" onClick={(event) => event.stopPropagation()}>
          {can("users.moderate") && actionable(row) && (
            <>
              <Btn
                size="xs"
                variant="successSoft"
                icon={<Check size={10} />}
                disabled={busy === row.id}
                onClick={async () => { if (await ask(row, "qualified")) void decide(row, "qualified"); }}
              >
                Count
              </Btn>
              <Btn
                size="xs"
                variant="dangerSoft"
                icon={<X size={10} />}
                disabled={busy === row.id}
                onClick={async () => { if (await ask(row, "rejected")) void decide(row, "rejected"); }}
              >
                Reject
              </Btn>
            </>
          )}
          <Btn size="xs" variant="ghost" onClick={() => setActive(row)}>Open</Btn>
        </div>
      ),
    },
  ], [busy, can, confirm]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <StatTile label="Qualified" value={counts.qualified ?? 0} icon={ShieldCheck} tone="ok" hint="invites that counted" />
        <StatTile label="In review" value={counts.review ?? 0} icon={AlertTriangle} tone="warn" hint="a decision is waiting" />
        <StatTile label="Trials granted" value={rewards.granted} icon={Gift} tone="gold" hint="once per account and device" />
        <StatTile label="Active trials" value={rewards.active} icon={Sparkles} tone="violet" hint="Premium months running now" />
      </div>

      <Panel
        title="Referral ledger"
        icon={Gift}
        hint={loading ? "Loading…" : `${rows.length} of ${total} invite${total === 1 ? "" : "s"} in this view`}
        action={
          <div className="flex items-center gap-1.5">
            <Btn size="xs" variant="ghost" icon={<Download size={11} />} onClick={exportCsv} disabled={rows.length === 0}>
              CSV
            </Btn>
          </div>
        }
        bodyClassName="space-y-3 p-3.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Code, referrer or invitee name or email…"
            className="min-w-[240px] flex-1"
          />
          <span className="text-[11px] text-primary-muted">
            {overview?.stats.totalReferrals != null ? `${overview.stats.totalReferrals} invites all-time` : ""}
          </span>
        </div>
        <Segmented
          value={status}
          onChange={(next) => setStatus(next)}
          options={[
            { id: "review", label: `Review${counts.review ? ` (${counts.review})` : ""}` },
            { id: "pending", label: "Pending" },
            { id: "qualified", label: "Qualified" },
            { id: "rejected", label: "Rejected" },
            { id: "all", label: "All" },
          ]}
        />
        {error && (
          <Notice tone="danger" title="Could not load the ledger">
            {error}{" "}
            <button type="button" className="font-bold underline" onClick={() => void load()}>Retry</button>
          </Notice>
        )}
      </Panel>

      <Panel title="Invites" icon={Users} bodyClassName="p-0">
        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={5} /></div>
        ) : rows.length === 0 ? (
          <div className="p-3.5">
            <EmptyState
              icon={<Gift size={20} />}
              label={applied ? "No invite matches that search" : "Nothing in this queue"}
              hint={applied ? "Try the code, or the name on either account." : "Invites appear the moment someone enters a code."}
            />
          </div>
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} onRowClick={setActive} />
        )}
        <div className="border-t border-black/[0.05] px-3.5 py-2 text-[11px] text-primary-muted">
          Showing up to 200 invites per view. A held invite stays in Review until someone decides.
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => { setActive(null); setReason(""); }}
        width="max-w-xl"
        title={`Invite ${active?.code || `#${active?.id?.slice(0, 8) || ""}`}`}
        subtitle={
          <div className="flex flex-wrap items-center gap-1.5">
            {active && <Chip tone={STATUS_TONE[active.status] || "neutral"} dot>{active.status}</Chip>}
            <span>{fmtDateTime(active?.created_at)}</span>
          </div>
        }
        header={
          active && can("users.moderate") && actionable(active) ? (
            <div className="mt-2.5 space-y-2">
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value.slice(0, 200))}
                placeholder="Optional note for the audit log…"
                className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2 text-[12px] text-primary outline-none focus:border-primary/40"
              />
              <div className="flex flex-wrap gap-1.5">
                <Btn size="xs" variant="successSoft" icon={<Check size={11} />} disabled={busy === active.id}
                  onClick={async () => { if (await ask(active, "qualified")) void decide(active, "qualified"); }}>
                  Count this invite
                </Btn>
                <Btn size="xs" variant="dangerSoft" icon={<X size={11} />} disabled={busy === active.id}
                  onClick={async () => { if (await ask(active, "rejected")) void decide(active, "rejected"); }}>
                  Reject
                </Btn>
              </div>
            </div>
          ) : undefined
        }
      >
        {active && (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setUserUid(active.referrer_uid)} className="rounded-lg border border-black/[0.06] bg-surface p-3 text-left hover:border-black/20">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Referrer</p>
                <p className="mt-1 truncate text-[12px] font-semibold text-primary">{active.referrer_name || active.referrer_uid}</p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-primary-muted">{active.referrer_email || active.referrer_uid}</p>
              </button>
              <button type="button" onClick={() => setUserUid(active.referred_uid)} className="rounded-lg border border-black/[0.06] bg-surface p-3 text-left hover:border-black/20">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Invitee</p>
                <p className="mt-1 truncate text-[12px] font-semibold text-primary">{active.invitee_name || active.referred_uid}</p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-primary-muted">{active.invitee_email || active.referred_uid}</p>
              </button>
            </div>

            <div className="rounded-lg border border-black/[0.06] bg-surface p-3.5">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Why it did not qualify</p>
              <p className="mt-1 text-[12px] font-semibold text-primary">{reasonLabel(active.reason)}</p>
              {(active.risk_flags || []).length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {active.risk_flags.map((flag) => (
                    <Chip key={flag} tone="info">{flag.replace(/_/g, " ")}</Chip>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Chip tone={(active.risk_score ?? 0) >= RISK_REVIEW_THRESHOLD ? "warn" : "neutral"}>risk {active.risk_score ?? 0}</Chip>
              {active.platform && <Chip tone="neutral">{active.platform}</Chip>}
              <Chip tone="neutral">code {active.code || "—"}</Chip>
              {active.qualified_at && <Chip tone="ok">counted {fmtDateTime(active.qualified_at)}</Chip>}
              {active.rejected_at && <Chip tone="danger">rejected {fmtDateTime(active.rejected_at)}</Chip>}
              {active.reward_expires_at && <Chip tone="violet">trial until {fmtDateTime(active.reward_expires_at)}</Chip>}
              {active.reward_seen_at && <Chip tone="neutral">celebrated {fmtDateTime(active.reward_seen_at)}</Chip>}
            </div>

            <p className="text-[11px] leading-relaxed text-primary-muted">
              A trial is granted once per account and once per physical device. Two qualified invites unlock
              30 days of Premium; a paid plan keeps its own expiry.
            </p>
          </div>
        )}
      </Drawer>

      <UserDrawer
        uid={userUid}
        onClose={() => setUserUid(null)}
        canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")}
        onChanged={() => { void load(); void refreshOverview(); }}
      />
    </div>
  );
}
