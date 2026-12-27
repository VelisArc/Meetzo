"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/database";
import { useAdmin } from "@/components/admin/AdminProvider";
import { UserDrawer } from "@/components/admin/UserDrawer";

export function TicketActions({ id, busy, onSubmit }: { id: string; busy: boolean; onSubmit: (message: string, status: string) => Promise<void> }) {
  const t = useTranslations("ecosystemAdmin");
  const { can } = useAdmin();
  const [drawerUid, setDrawerUid] = useState<string | null>(null);
  const [message, setMessage] = useState(""); const [status, setStatus] = useState("waiting_user");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [uid, setUid] = useState("");
  const [messages, setMessages] = useState<Array<{ id: string; author_role: string; message: string; created_at: string }>>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  async function load(offset = 0) {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch(`/api/admin/ecosystem/trust?ticketId=${encodeURIComponent(id)}&offset=${offset}`, { cache: "no-store" });
      const data = await response.json() as { ticket?: { uid: string }; messages?: typeof messages; nextOffset?: number | null; error?: string };
      if (!response.ok || !data.ticket || !Array.isArray(data.messages)) throw new Error(data.error || "Could not load ticket.");
      setUid(data.ticket.uid);
      setMessages((previous) => offset ? [...previous, ...data.messages!] : data.messages!);
      setNextOffset(data.nextOffset ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load ticket.");
    } finally {
      setLoading(false);
    }
  }
  return <div className="mt-2 space-y-2">
    <button disabled={loading} className="rounded-lg border bg-white px-3 py-2 text-xs" onClick={() => {
      setOpen(!open);
      if (!open) void load();
    }}>{open ? "Close conversation" : "Read conversation"}</button>
    {open && <div className="space-y-2 rounded-lg bg-white p-3 text-xs">
      {uid && <button className="break-all text-left font-mono text-gray-600 underline" onClick={() => setDrawerUid(uid)}>Review member {uid}</button>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {messages.map((item) => <div key={item.id} className="border-b pb-2">
        <p className="font-semibold text-gray-600">{item.author_role} · {item.created_at}</p>
        <p className="whitespace-pre-wrap break-words text-gray-900">{item.message}</p>
      </div>)}
      {nextOffset !== null && <button disabled={loading} onClick={() => void load(nextOffset)} className="underline">Load more</button>}
    </div>}
    <div className="flex flex-wrap gap-2"><input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={8000} placeholder={t("replyPlaceholder")} className="min-h-9 min-w-36 flex-1 rounded-lg border bg-white px-3 text-xs" /><select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border bg-white px-2 text-xs"><option value="waiting_user">{t("waitingOnUser")}</option><option value="waiting_support">Open</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select><button disabled={busy} onClick={() => {
      void onSubmit(message, status).then(() => { setMessage(""); if (open) void load(); }).catch(() => {});
    }} className="rounded-full bg-gray-900 px-3 py-2 text-xs font-semibold text-white">Update ticket</button></div>
    {drawerUid && <UserDrawer uid={drawerUid} onClose={() => setDrawerUid(null)} canModerate={can("users.moderate")} canVerify={can("verifications.manage")} />}
  </div>;
}
