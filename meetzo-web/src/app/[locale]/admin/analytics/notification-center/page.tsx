"use client";

// Notification centre — delivery analytics.
//
// Previously a mock. Now it reads the real broadcast ledger (queued, sending,
// sent, cancelled with recipient/delivered counts) and the analytics alert
// rules that decide when an operator gets told about a problem.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BellRing,
  CheckCheck,
  Clock,
  Megaphone,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  DataTable,
  EmptyState,
  Notice,
  Panel,
  SkeletonPage,
  StatTile,
  StatusChip,
  Tabs,
  fmtDateTime,
  fmtNum,
  relTime,
} from "@/components/admin/ui";
import {
  acknowledgeAdminAlert,
  getAdminAlertInstances,
  getAdminAlertRules,
  getAdminNotificationBroadcasts,
  resolveAdminAlert,
  type AdminNotificationBroadcast,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

export default function NotificationCenterPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"broadcasts" | "alerts">("broadcasts");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [broadcasts, setBroadcasts] = useState<AdminNotificationBroadcast[]>([]);
  const [rules, setRules] = useState<Row[]>([]);
  const [instances, setInstances] = useState<Row[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [broadcastPayload, rulePayload, instancePayload] = await Promise.all([
        getAdminNotificationBroadcasts(),
        getAdminAlertRules().catch(() => ({ alertRules: [] })),
        getAdminAlertInstances().catch(() => ({ alertInstances: [] })),
      ]);
      setBroadcasts(broadcastPayload.items || []);
      setRules(rulePayload.alertRules || []);
      setInstances(instancePayload.alertInstances || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load notification data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const totals = useMemo(() => {
    const sent = broadcasts.filter((item) => item.status === "sent");
    const delivered = sent.reduce((sum, item) => sum + num(item.delivered_count), 0);
    const recipients = sent.reduce((sum, item) => sum + num(item.recipient_count), 0);
    return {
      queued: broadcasts.filter((item) => item.status === "queued" || item.status === "sending").length,
      sent: sent.length,
      cancelled: broadcasts.filter((item) => item.status === "cancelled").length,
      deliveryRate: recipients > 0 ? delivered / recipients : 0,
    };
  }, [broadcasts]);

  async function alertAction(id: string, action: "acknowledge" | "resolve") {
    setBusyId(id);
    try {
      if (action === "acknowledge") await acknowledgeAdminAlert(id);
      else await resolveAdminAlert(id);
      toast(`Alert ${action}d`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Alert action failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Notification data unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="In flight" value={fmtNum(totals.queued)} icon={Clock} tone={totals.queued > 0 ? "warn" : "ok"}
          hint="queued or sending" />
        <StatTile label="Sent broadcasts" value={fmtNum(totals.sent)} icon={Send} tone="ok"
          hint={`${fmtNum(totals.cancelled)} cancelled`} />
        <StatTile label="Delivery rate" value={`${(totals.deliveryRate * 100).toFixed(1)}%`} icon={CheckCheck} tone="info"
          hint="delivered ÷ recipients across sent broadcasts" />
        <StatTile label="Alert instances" value={fmtNum(instances.length)} icon={BellRing} tone={instances.length > 0 ? "warn" : "ok"}
          hint={`${rules.length} rules configured`} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "broadcasts", label: "Broadcast ledger", count: broadcasts.length },
          { id: "alerts", label: "Alert rules & instances", count: instances.length },
        ]}
      />

      {tab === "broadcasts" && (
        <Panel title="Broadcast ledger" icon={Megaphone} hint="Every in-app broadcast, newest first">
          {broadcasts.length === 0 ? (
            <EmptyState icon={<Megaphone size={18} />} label="No broadcasts yet" hint="Broadcasts sent from App notifications appear here with delivery counts." />
          ) : (
            <DataTable
              rows={broadcasts.slice(0, 30)}
              rowKey={(item) => item.id}
              columns={[
                { key: "title", label: "Broadcast", width: "30%", render: (item) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{item.title}</p>
                    <p className="truncate text-[11px] text-slate-500">{item.body}</p>
                  </div>
                ) },
                { key: "audience", label: "Audience", render: (item) => <Chip label={item.audience} variant="neutral" /> },
                { key: "category", label: "Category", render: (item) => <Chip label={item.category} variant="info" /> },
                { key: "recipients", label: "Recipients", align: "right", render: (item) => fmtNum(item.recipient_count) },
                { key: "delivered", label: "Delivered", align: "right", render: (item) => fmtNum(item.delivered_count) },
                { key: "status", label: "Status", render: (item) => (
                  item.status === "sent" ? <StatusChip status="sent" />
                    : item.status === "cancelled" ? <StatusChip status="cancelled" />
                      : <StatusChip status={item.status} />
                ) },
                { key: "at", label: "Created", render: (item) => relTime(item.created_at) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "alerts" && (
        <div className="space-y-4">
          <Panel title="Open alert instances" icon={BellRing}>
            {instances.length === 0 ? (
              <EmptyState icon={<BellRing size={18} />} label="No open alerts" hint="No analytics alert rule has fired." />
            ) : (
              <DataTable
                rows={instances.slice(0, 25)}
                rowKey={(row) => str(row.id)}
                columns={[
                  { key: "rule", label: "Rule", render: (row) => <span className="font-mono text-[11px]">{str(row.rule_id)}</span> },
                  { key: "message", label: "Message", width: "40%", render: (row) => <span className="line-clamp-2">{str(row.message)}</span> },
                  { key: "severity", label: "Severity", render: (row) => <StatusChip status={str(row.severity)} /> },
                  { key: "status", label: "Status", render: (row) => <StatusChip status={str(row.status)} /> },
                  { key: "raised", label: "Raised", render: (row) => relTime(str(row.created_at) || null) },
                  { key: "actions", label: "", align: "right", render: (row) => (
                    <div className="flex justify-end gap-1.5">
                      <Btn size="xs" variant="secondary" icon={<CheckCheck size={12} />} disabled={busyId === str(row.id)} onClick={() => void alertAction(str(row.id), "acknowledge")}>Ack</Btn>
                      <Btn size="xs" variant="ghost" icon={<XCircle size={12} />} disabled={busyId === str(row.id)} onClick={() => void alertAction(str(row.id), "resolve")}>Resolve</Btn>
                    </div>
                  ) },
                ]}
              />
            )}
          </Panel>
          <Panel title="Alert rules" icon={ShieldCheck} hint="Conditions that raise an instance when they hold">
            {rules.length === 0 ? (
              <EmptyState icon={<ShieldCheck size={18} />} label="No alert rules" hint="Create rules in the analytics console to be told before members notice." />
            ) : (
              <DataTable
                rows={rules.slice(0, 25)}
                rowKey={(row) => str(row.id)}
                columns={[
                  { key: "name", label: "Rule", render: (row) => <span className="font-medium">{str(row.name)}</span> },
                  { key: "metric", label: "Metric", render: (row) => <span className="font-mono text-[11px]">{str(row.metric_key)}</span> },
                  { key: "condition", label: "Condition", render: (row) => {
                    const condition = row.condition as Row | undefined;
                    return <span className="font-mono text-[10px] text-slate-500">{condition ? JSON.stringify(condition) : "—"}</span>;
                  } },
                  { key: "channels", label: "Channels", render: (row) => (Array.isArray(row.notificationChannels) ? row.notificationChannels.join(", ") : "—") },
                  { key: "status", label: "Status", render: (row) => <StatusChip status={str(row.status)} /> },
                  { key: "created", label: "Created", render: (row) => fmtDateTime(str(row.created_at) || null) },
                ]}
              />
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}