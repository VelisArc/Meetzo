"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Loader2, RefreshCw, Send, Smartphone, XCircle } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import {
  cancelAdminNotificationBroadcast,
  createAdminNotificationBroadcast,
  getAdminNotificationBroadcasts,
  type AdminNotificationBroadcast,
} from "@/lib/adminApi";
import { Btn, Chip, EmptyState, LABEL, Notice, Panel, fmtDateTime, inputCls, selectCls, textareaCls } from "@/components/admin/ui";

const AUDIENCES = [
  ["all", "All members"], ["premium", "Premium members"], ["free", "Free members"],
  ["verified", "Verified members"], ["active_7d", "Active in 7 days"], ["inactive_30d", "Inactive for 30 days"],
] as const;
const CATEGORIES = ["system", "social", "match", "event", "meetup", "safety", "billing", "gamification"] as const;

function statusTone(status: string): "neutral" | "info" | "ok" | "warn" | "danger" {
  if (status === "sent") return "ok";
  if (status === "sending") return "info";
  if (status === "queued") return "warn";
  if (status === "cancelled") return "danger";
  return "neutral";
}

export default function NotificationsPage() {
  const { can, toast } = useAdmin();
  const confirm = useConfirmAction();
  const [items, setItems] = useState<AdminNotificationBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("/notifications");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("system");
  const [audience, setAudience] = useState<(typeof AUDIENCES)[number][0]>("all");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getAdminNotificationBroadcasts();
      setItems(result.items || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load app notifications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(() => { void load(); });

  const send = async () => {
    if (title.trim().length < 3 || !body.trim()) return;
    if (url && !/^\/[A-Za-z0-9/_-]{0,400}$/.test(url)) {
      setError("Use a local app path such as /notifications or /chat.");
      return;
    }
    const audienceLabel = AUDIENCES.find(([id]) => id === audience)?.[1] || audience;
    const approved = await confirm({
      title: "Queue this app notification?",
      description: "Members will receive an inbox card and registered mobile devices will receive a push alert. No email is sent.",
      details: [{ label: "Audience", value: audienceLabel }, { label: "Title", value: title.trim() }],
      confirmLabel: "Queue notification",
      tone: "primary",
    });
    if (!approved) return;
    setSending(true);
    setError(null);
    try {
      const result = await createAdminNotificationBroadcast({ title: title.trim(), body: body.trim(), url: url.trim(), category, audience });
      toast(`Notification queued for ${result.recipientCount} members`, "ok");
      setTitle("");
      setBody("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not queue the notification");
      toast("Notification could not be queued", "danger");
    } finally {
      setSending(false);
    }
  };

  const cancel = async (item: AdminNotificationBroadcast) => {
    const approved = await confirm({
      title: "Cancel this notification?",
      description: "The worker will stop sending to remaining members. Already delivered inbox and push notifications cannot be recalled.",
      details: [{ label: "Delivered", value: `${item.delivered_count} / ${item.recipient_count}` }],
      confirmLabel: "Cancel broadcast",
      tone: "danger",
    });
    if (!approved) return;
    try {
      await cancelAdminNotificationBroadcast(item.id);
      toast("Notification broadcast cancelled", "ok");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not cancel this broadcast", "danger");
    }
  };

  if (!can("email.send")) {
    return <div className="p-5"><Notice tone="warn" title="Access required">Your admin role does not have broadcast access.</Notice></div>;
  }

  return <div className="admin-page space-y-4 p-4 sm:p-5">
    <Panel title="Send an app update" hint="Create a durable inbox notice and queue mobile push delivery. Email is not used.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,.8fr)]">
        <div className="space-y-3">
          <label className="block"><span className={LABEL}>Title</span><input className={`${inputCls} mt-1`} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder="A short update for members" /></label>
          <label className="block"><span className={LABEL}>Message</span><textarea className={`${textareaCls} mt-1 min-h-32`} value={body} maxLength={2000} onChange={(event) => setBody(event.target.value)} placeholder="Share the update in a few clear sentences." /></label>
          <label className="block"><span className={LABEL}>In app destination</span><input className={`${inputCls} mt-1`} value={url} maxLength={400} onChange={(event) => setUrl(event.target.value)} placeholder="/notifications" /><span className="mt-1 block text-[11px] text-slate-500">Use an internal path only, for example /notifications or /chat.</span></label>
        </div>
        <div className="space-y-3">
          <label className="block"><span className={LABEL}>Audience</span><select className={`${selectCls} mt-1 w-full`} value={audience} onChange={(event) => setAudience(event.target.value as typeof audience)}>{AUDIENCES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label className="block"><span className={LABEL}>Notification category</span><select className={`${selectCls} mt-1 w-full`} value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>{CATEGORIES.map((value) => <option key={value} value={value}>{value.replace(/_/g, " ")}</option>)}</select></label>
          <div className="border border-slate-200 bg-slate-50 p-3 text-[12px] leading-relaxed text-slate-600"><p className="flex items-center gap-2 font-semibold text-slate-900"><Smartphone size={15} />Delivery</p><p className="mt-1">Every recipient gets the update in their in app inbox. A push is queued for registered phones and respects the member’s push preferences.</p></div>
          <Btn variant="primary" size="md" full disabled={sending || title.trim().length < 3 || !body.trim()} onClick={() => void send()} icon={sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}>{sending ? "Queueing…" : "Send app update"}</Btn>
        </div>
      </div>
      {error && <Notice tone="danger" title="Notification error" className="mt-4">{error}</Notice>}
    </Panel>

    <Panel title="App notification history" hint="Delivery is processed in small batches so large audiences do not block admin actions." action={<Btn onClick={() => void load()} icon={<RefreshCw size={14} />} disabled={loading}>Refresh</Btn>}>
      {loading ? <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />Loading broadcasts…</div> : items.length === 0 ? <EmptyState icon={<Bell size={18} />} label="No app updates sent yet" hint="Your in app and mobile broadcasts will show here." /> : <div className="divide-y divide-slate-200">{items.map((item) => <article key={item.id} className="grid gap-3 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-semibold text-slate-900">{item.title}</h3><Chip tone={statusTone(item.status)} dot>{item.status}</Chip><Chip>{item.category}</Chip></div><p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">{item.body}</p><p className="mt-2 text-[11px] text-slate-500">{item.audience.replace(/_/g, " ")} · {item.delivered_count} / {item.recipient_count} delivered · {fmtDateTime(item.created_at)}</p></div>{(item.status === "queued" || item.status === "sending") && <Btn variant="dangerSoft" icon={<XCircle size={14} />} onClick={() => void cancel(item)}>Cancel</Btn>}</article>)}</div>}
    </Panel>
  </div>;
}
