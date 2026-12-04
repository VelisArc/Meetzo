"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, ImagePlus, LifeBuoy, Loader2, MessageCircle, Plus, Send, ShieldAlert, X } from "lucide-react";
import { apiFetch, uploadPhoto } from "@/lib/database";
import { describeApiFailure } from "@/lib/apiErrors";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";

type Ticket = { id: string; category: string; subject: string; status: string; priority: string; created_at: string; updated_at: string; resolved_at?: string | null };
type Message = { author_role: string; message: string; created_at: string; attachments?: string[] };

const MAX_SUPPORT_PHOTOS = 4;

export default function SupportCenter() {
  const { user } = useAuth();
  const locale = useLocale();
  const t = useTranslations("supportCenter");
  const tc = useTranslations("common");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<{ ticket: Ticket; messages: Message[] } | null>(null);
  const [category, setCategory] = useState("other");
  const [subject, setSubject] = useState("");
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [newAttachments, setNewAttachments] = useState<string[]>([]);
  const [replyAttachments, setReplyAttachments] = useState<string[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState<"new" | "reply" | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const newPhotoInputRef = useRef<HTMLInputElement>(null);
  const replyPhotoInputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ticketLoadError, setTicketLoadError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setTicketLoadError("");
    try {
      const response = await apiFetch("/api/support/tickets");
      if (!response.ok) throw new Error(describeApiFailure(response.status, t("loadFailed")));
      const rows = await response.json() as Ticket[]; setTickets(Array.isArray(rows) ? rows : []);
    } catch (e) { setTicketLoadError(e instanceof Error ? e.message : t("loadFailed")); }
    finally { setLoading(false); }
  }, [t]);

  useEffect(() => { if (user) void load(); else setLoading(false); }, [user, load]);

  async function attachPhotos(files: FileList | null, target: "new" | "reply") {
    if (!user || !files?.length || uploadingPhotos) return;
    const existing = target === "new" ? newAttachments : replyAttachments;
    const remaining = MAX_SUPPORT_PHOTOS - existing.length;
    if (remaining <= 0) return;
    const candidates = Array.from(files).filter((file) => file.type.startsWith("image/")).slice(0, remaining);
    if (!candidates.length) {
      setError(t("photoUploadFailed"));
      return;
    }
    setUploadingPhotos(target);
    setError("");
    try {
      const uploaded: string[] = [];
      for (const file of candidates) {
        const url = await uploadPhoto(user.uid, file);
        if (!url) throw new Error("upload_failed");
        uploaded.push(url);
      }
      if (target === "new") setNewAttachments((prev) => [...prev, ...uploaded].slice(0, MAX_SUPPORT_PHOTOS));
      else setReplyAttachments((prev) => [...prev, ...uploaded].slice(0, MAX_SUPPORT_PHOTOS));
    } catch {
      setError(t("photoUploadFailed"));
    } finally {
      setUploadingPhotos(null);
    }
  }

  async function openTicket(ticket: Ticket) {
    setBusy(true); setError(""); setSelected(null); setReplyAttachments([]);
    try {
      const response = await apiFetch(`/api/support/tickets/${encodeURIComponent(ticket.id)}`);
      const data = await response.json().catch(() => ({})) as { ticket?: Ticket; messages?: Message[]; error?: string };
      if (!response.ok || !data.ticket) throw new Error(data.error || t("detailsFailed"));
      setSelected({ ticket: data.ticket, messages: data.messages || [] }); setCreating(false);
    } catch (e) { setError(e instanceof Error ? e.message : t("detailsFailed")); }
    finally { setBusy(false); }
  }

  async function createTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || uploadingPhotos) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/support/tickets", {
        method: "POST",
        body: JSON.stringify({ category, subject, message: draft, attachments: newAttachments }),
      });
      const data = await response.json().catch(() => ({})) as Ticket & { error?: string };
      if (!response.ok || !data.id) throw new Error(data.error || t("createFailed"));
      setSubject(""); setDraft(""); setNewAttachments([]); setCreating(false); setNotice(t("created")); await load();
      await openTicket(data);
    } catch (e) { setError(e instanceof Error ? e.message : t("createFailed")); }
    finally { setBusy(false); }
  }

  async function createGuestRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/feedback", { method: "POST", body: JSON.stringify({ category, subject: `Support: ${subject.trim()}`, email: guestEmail.trim(), message: draft.trim() }) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("createFailed"));
      setSubject(""); setDraft(""); setNotice(t("guestSuccess"));
    } catch (e) { setError(e instanceof Error ? e.message : t("createFailed")); }
    finally { setBusy(false); }
  }

  async function sendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || busy || uploadingPhotos || !reply.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await apiFetch(`/api/support/tickets/${encodeURIComponent(selected.ticket.id)}`, {
        method: "POST",
        body: JSON.stringify({ message: reply, attachments: replyAttachments }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("replyFailed"));
      setReply(""); setReplyAttachments([]); await openTicket(selected.ticket); await load();
    } catch (e) { setError(e instanceof Error ? e.message : t("replyFailed")); }
    finally { setBusy(false); }
  }

  async function closeTicket() {
    if (!selected || busy) return;
    setBusy(true); setError("");
    try {
      const response = await apiFetch(`/api/support/tickets/${encodeURIComponent(selected.ticket.id)}`, { method: "POST", body: JSON.stringify({ action: "close" }) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("closeFailed"));
      setNotice(t("closedNotice")); await openTicket(selected.ticket); await load();
    } catch (e) { setError(e instanceof Error ? e.message : t("closeFailed")); }
    finally { setBusy(false); }
  }

  const categoryLabel = (value: string) => ({
    account: t("categoryAccount"),
    billing: t("categoryBilling"),
    safety: t("categorySafety"),
    bug: t("categoryBug"),
    other: t("categoryOther"),
  } as Record<string, string>)[value] || value;
  const statusLabel = (value: string) => ({
    open: t("statusOpen"),
    waiting_support: t("statusWaiting"),
    resolved: t("statusResolved"),
    closed: t("statusClosed"),
  } as Record<string, string>)[value] || value.replaceAll("_", " ");

  if (!user) return (
    <main className="mx-auto max-w-2xl px-5 py-10 sm:py-16">
      <div className="rounded-3xl border bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/5 text-primary"><LifeBuoy size={21} /></span>
          <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-primary-muted">{t("eyebrow")}</p><h1 className="text-2xl font-black">{t("title")}</h1></div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">{t("guestPrompt")}</p>
        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">{t("emergency")}</div>
        {(error || notice) && <p role={error ? "alert" : "status"} className={`mt-4 rounded-xl p-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
        <form onSubmit={(event) => void createGuestRequest(event)} className="mt-5 space-y-3">
          <label className="block text-xs font-semibold">{t("topic")}<select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm"><option value="account">{t("categoryAccount")}</option><option value="billing">{t("categoryBilling")}</option><option value="safety">{t("categorySafety")}</option><option value="bug">{t("categoryBug")}</option><option value="other">{t("categoryOther")}</option></select></label>
          <label className="block text-xs font-semibold">{t("guestEmail")}<input type="email" required maxLength={254} autoComplete="email" value={guestEmail} onChange={(event) => setGuestEmail(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm" /></label>
          <label className="block text-xs font-semibold">{t("subject")}<input required minLength={3} maxLength={160} value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm" /></label>
          <label className="block text-xs font-semibold">{t("happened")}<textarea required maxLength={5000} rows={6} value={draft} onChange={(event) => setDraft(event.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm" /></label>
          <button disabled={busy} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}{t("guestSubmit")}</button>
        </form>
        <p className="mt-4 text-center text-xs text-gray-500">{t("signedOutBody")} <Link href={`/auth?returnUrl=${encodeURIComponent(`/${locale}/support`)}`} className="font-semibold text-primary underline underline-offset-2">{t("signIn")}</Link></p>
      </div>
    </main>
  );

  return (
    <main className="min-h-full bg-surface-muted px-4 pt-6 pb-8 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/5 text-primary"><LifeBuoy /></span>
          <div><p className="text-xs font-bold uppercase tracking-[.18em] text-primary">{t("eyebrow")}</p><h1 className="text-2xl font-black">{t("title")}</h1></div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-gray-600">{t("intro")}</p>
        <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950"><ShieldAlert size={16} className="mt-0.5 shrink-0" /><span>{t("emergency")}</span></div>
        {(error || notice) && <p role={error ? "alert" : "status"} className={`mt-4 rounded-xl p-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}

        <div className="mt-5 grid gap-4 md:grid-cols-[.85fr_1.15fr]">
          <section className="rounded-3xl border bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold">{t("requests")}</h2>
              <button onClick={() => { setSelected(null); setCreating(true); setNewAttachments([]); setError(""); }} className="inline-flex min-h-10 items-center gap-1 rounded-full bg-gray-900 px-3 text-xs font-bold text-white"><Plus size={14} />{t("newTicket")}</button>
            </div>
            {loading ? (
              <div className="flex justify-center py-8" role="status" aria-label={t("loading")}><Loader2 className="animate-spin" /></div>
            ) : ticketLoadError ? (
              <div role="alert" className="mt-3 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                <p>{ticketLoadError}</p>
                <button type="button" onClick={() => void load()} className="mt-3 min-h-9 rounded-full border border-rose-300 bg-white px-4 text-xs font-semibold text-rose-800">{tc("retry")}</button>
              </div>
            ) : tickets.length ? (
              <div className="mt-3 space-y-2">
                {tickets.map((ticket) => (
                  <button key={ticket.id} onClick={() => void openTicket(ticket)} className={`w-full rounded-2xl border p-3 text-left ${selected?.ticket.id === ticket.id ? "border-primary/40 bg-primary/5" : "border-gray-100 bg-gray-50"}`}>
                    <span className="flex items-center justify-between gap-2">
                      <strong className="truncate text-sm">{ticket.subject}</strong>
                      <span className="rounded-full bg-white px-2 py-1 text-[10px] font-semibold">{statusLabel(ticket.status)}</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-gray-500">{categoryLabel(ticket.category)} · {t("updated", { date: new Date(ticket.updated_at).toLocaleDateString() })}</span>
                  </button>
                ))}
              </div>
            ) : <p className="mt-4 rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("empty")}</p>}
          </section>

          <section className="min-h-80 rounded-3xl border bg-white p-4">
            {creating ? (
              <form onSubmit={(e) => void createTicket(e)} className="space-y-3">
                <button type="button" onClick={() => setCreating(false)} className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-gray-500"><ArrowLeft size={14} />{t("backToTickets")}</button>
                <h2 className="text-lg font-bold">{t("createTitle")}</h2>
                <label className="block text-xs font-semibold">{t("topic")}<select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm"><option value="account">{t("categoryAccount")}</option><option value="billing">{t("categoryBilling")}</option><option value="safety">{t("categorySafety")}</option><option value="bug">{t("categoryBug")}</option><option value="other">{t("categoryOther")}</option></select></label>
                <label className="block text-xs font-semibold">{t("subject")}<input required minLength={3} maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm" /></label>
                <label className="block text-xs font-semibold">{t("happened")}<textarea required maxLength={8000} rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm" /></label>

                <div className="space-y-2 rounded-2xl border border-dashed border-gray-200 bg-gray-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      ref={newPhotoInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(event) => {
                        const files = event.currentTarget.files;
                        event.currentTarget.value = "";
                        void attachPhotos(files, "new");
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy || uploadingPhotos !== null || newAttachments.length >= MAX_SUPPORT_PHOTOS}
                      onClick={() => newPhotoInputRef.current?.click()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      {uploadingPhotos === "new" ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                      {uploadingPhotos === "new" ? t("uploadingPhoto") : t("attachPhotos")}
                    </button>
                    <span className="text-[11px] text-gray-500">{t("maxPhotosHint")}</span>
                  </div>
                  {newAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {newAttachments.map((url, idx) => (
                        <div key={`${url}:${idx}`} className="relative h-16 w-16 overflow-hidden rounded-xl border bg-white">
                          <Image src={url} alt={`${t("attachments")} ${idx + 1}`} fill unoptimized className="object-cover" />
                          <button
                            type="button"
                            onClick={() => setNewAttachments((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))}
                            aria-label={t("removePhoto")}
                            className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button disabled={busy || uploadingPhotos !== null} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-white disabled:opacity-50">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}{t("submit")}
                </button>
              </form>
            ) : selected ? (
              <>
                <div className="border-b pb-3">
                  <h2 className="font-bold">{selected.ticket.subject}</h2>
                  <p className="mt-1 text-xs text-gray-500">{categoryLabel(selected.ticket.category)} · {statusLabel(selected.ticket.status)} · {new Date(selected.ticket.created_at).toLocaleString()}</p>
                </div>
                <div className="max-h-[28rem] space-y-3 overflow-y-auto py-4">
                  {selected.messages.map((item, index) => (
                    <article key={`${item.created_at}:${index}`} className={`rounded-2xl p-3 ${item.author_role === "support" ? "mr-6 bg-primary/5" : "ml-6 bg-gray-100"}`}>
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-gray-500">{item.author_role === "support" ? t("supportAuthor") : t("you")} · {new Date(item.created_at).toLocaleString()}</p>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">{item.message}</p>
                      {item.attachments && item.attachments.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {item.attachments.map((url, photoIdx) => (
                            <button
                              key={`${url}:${photoIdx}`}
                              type="button"
                              onClick={() => setPreviewPhoto(url)}
                              className="relative h-20 w-20 overflow-hidden rounded-xl border border-black/10 bg-white shadow-xs transition hover:brightness-95"
                            >
                              <Image src={url} alt={`${t("attachments")} ${photoIdx + 1}`} fill unoptimized className="object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>

                {["closed", "resolved"].includes(selected.ticket.status) ? (
                  <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("closed")}</p>
                ) : (
                  <div className="space-y-2 border-t pt-3">
                    {replyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {replyAttachments.map((url, idx) => (
                          <div key={`${url}:${idx}`} className="relative h-14 w-14 overflow-hidden rounded-xl border bg-gray-50">
                            <Image src={url} alt={`${t("attachments")} ${idx + 1}`} fill unoptimized className="object-cover" />
                            <button
                              type="button"
                              onClick={() => setReplyAttachments((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))}
                              aria-label={t("removePhoto")}
                              className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white"
                            >
                              <X size={10} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        ref={replyPhotoInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        hidden
                        onChange={(event) => {
                          const files = event.currentTarget.files;
                          event.currentTarget.value = "";
                          void attachPhotos(files, "reply");
                        }}
                      />
                      <button
                        type="button"
                        disabled={busy || uploadingPhotos !== null || replyAttachments.length >= MAX_SUPPORT_PHOTOS}
                        onClick={() => replyPhotoInputRef.current?.click()}
                        aria-label={t("attachPhotos")}
                        title={t("attachPhotos")}
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                      >
                        {uploadingPhotos === "reply" ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={17} />}
                      </button>
                      <form onSubmit={(e) => void sendReply(e)} className="flex min-w-0 flex-1 gap-2">
                        <input value={reply} onChange={(e) => setReply(e.target.value)} maxLength={8000} required placeholder={t("replyPlaceholder")} className="min-h-11 min-w-0 flex-1 rounded-full border px-4 text-sm" />
                        <button disabled={busy || uploadingPhotos !== null} aria-label={t("sendReply")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary text-white disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}</button>
                      </form>
                      <button type="button" onClick={() => void closeTicket()} disabled={busy} className="min-h-11 shrink-0 rounded-full border border-gray-200 px-3 text-[11px] font-semibold text-gray-500 disabled:opacity-50">{t("closeTicket")}</button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex h-full min-h-72 flex-col items-center justify-center text-center text-gray-500">
                <MessageCircle size={28} />
                <h2 className="mt-3 font-bold text-gray-800">{t("updatesStay")}</h2>
                <p className="mt-1 max-w-xs text-xs leading-relaxed">{t("chooseRequest")}</p>
              </div>
            )}
          </section>
        </div>
      </div>

      {previewPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/90 p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewPhoto(null)}
            aria-label={tc("close")}
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X size={20} />
          </button>
          <div className="relative h-[80dvh] w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <Image src={previewPhoto} alt={t("attachments")} fill unoptimized className="object-contain" />
          </div>
        </div>
      )}
    </main>
  );
}
