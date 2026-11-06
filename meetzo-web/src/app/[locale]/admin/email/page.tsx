"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Eye,
  Filter,
  Mail,
  Save,
  Send,
  Users,
  Wand2,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import {
  createAdminTemplate,
  getAdminBroadcastLog,
  getAdminTemplates,
  getAdminUsers,
  sendAdminBroadcast,
  type BroadcastLogEntry,
} from "@/lib/adminApi";
import type { EmailTemplate } from "@/components/admin/types";
import type { UserProfile } from "@/types/profile";
import {
  Avatar,
  Btn,
  Chip,
  EmptyState,
  Modal,
  Notice,
  Panel,
  SearchInput,
  Segmented,
  SkeletonList,
  fmtDateTime,
  inputCls,
  selectCls,
} from "@/components/admin/ui";

const VARIABLES = ["{{name}}", "{{email}}", "{{product}}", "{{date}}", "{{support}}", "{{footer}}"];

export default function EmailPage() {
  const { can, toast, settings } = useAdmin();
  const confirm = useConfirmAction();
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [audienceStatus, setAudienceStatus] = useState("all");
  const [audiencePlan, setAudiencePlan] = useState("all");
  const [audienceGender, setAudienceGender] = useState("all");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [customEmails, setCustomEmails] = useState("");
  const [loadingAudience, setLoadingAudience] = useState(true);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<BroadcastLogEntry[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setApplied(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const loadTemplates = useCallback(async () => {
    if (!can("email.templates")) { setTemplatesLoading(false); return; }
    setTemplatesLoading(true);
    try {
      const data = await getAdminTemplates();
      setTemplates(data.templates);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load templates");
    } finally {
      setTemplatesLoading(false);
    }
  }, [can]);

  const loadAudience = useCallback(async () => {
    setLoadingAudience(true);
    try {
      const data = await getAdminUsers({
        q: applied || undefined,
        status: audienceStatus,
        plan: audiencePlan,
        gender: audienceGender,
        limit: 100,
        offset: 0,
      });
      setUsers(data.rows);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the audience");
    } finally {
      setLoadingAudience(false);
    }
  }, [applied, audienceStatus, audiencePlan, audienceGender]);

  const loadHistory = useCallback(async () => {
    try {
      const data = await getAdminBroadcastLog(20);
      setHistory(data.emails);
    } catch {
      // history is a convenience
    }
  }, []);

  useEffect(() => { void loadTemplates(); }, [loadTemplates]);
  useEffect(() => { void loadAudience(); }, [loadAudience]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);
  useAdminRefreshSignal(() => { void loadTemplates(); void loadAudience(); void loadHistory(); });

  const parsedCustom = useMemo(
    () => customEmails.split(/[\s,;]+/).map((value) => value.trim().toLowerCase()).filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)),
    [customEmails],
  );

  const sample = useMemo(() => {
    const firstSelected = users.find((row) => selected.has(row.uid)) || users[0];
    return {
      name: firstSelected?.fullName || "Priya",
      email: firstSelected?.email || "priya@example.com",
    };
  }, [users, selected]);

  const branding = settings?.settings.branding;
  const resolve = (text: string) =>
    text
      .replace(/\{\{\s*name\s*\}\}/gi, sample.name)
      .replace(/\{\{\s*email\s*\}\}/gi, sample.email)
      .replace(/\{\{\s*product\s*\}\}/gi, branding?.productName || "Meetzo")
      .replace(/\{\{\s*date\s*\}\}/gi, new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }))
      .replace(/\{\{\s*support\s*\}\}/gi, branding?.supportEmail || "support@meetzo.online")
      .replace(/\{\{\s*footer\s*\}\}/gi, branding?.emailFooter || "— Meetzo Team");

  const selectedWithEmail = users.filter((row) => selected.has(row.uid) && row.email).length;
  const recipientCount = selectedWithEmail + parsedCustom.length;

  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const template = templates.find((entry) => entry.id === id);
    if (template) {
      setSubject(template.subject);
      setMessage(template.body);
    }
  };

  const appendVariable = (variable: string) => {
    setMessage((current) => `${current}${current.endsWith(" ") || current.length === 0 ? "" : " "}${variable}`);
  };

  const selectAllFiltered = async () => {
    try {
      const collected: string[] = [];
      let offset = 0;
      for (let page = 0; page < 20; page++) {
        const data = await getAdminUsers({
          q: applied || undefined,
          status: audienceStatus,
          plan: audiencePlan,
          gender: audienceGender,
          limit: 500,
          offset,
        });
        collected.push(...data.rows.map((row) => row.uid));
        offset += data.rows.length;
        if (offset >= data.total || data.rows.length === 0) break;
      }
      setSelected(new Set(collected));
      toast(`${collected.length} audience members selected`, "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not select the audience", "danger");
    }
  };

  const send = async () => {
    if (recipientCount === 0 || !subject.trim() || !message.trim()) return;
    const ok = await confirm({
      title: `Send this broadcast to ${recipientCount} recipients?`,
      description: "Emails are delivered privately and cannot be recalled once the send starts.",
      details: [
        { label: "Recipients", value: `${recipientCount}${selectedWithEmail ? ` · ${selectedWithEmail} app members` : ""}${parsedCustom.length ? ` · ${parsedCustom.length} custom` : ""}` },
        { label: "Subject", value: subject.trim() },
      ],
      confirmLabel: "Yes, send broadcast",
      tone: "danger",
      finalNote: "Resend starts delivering as soon as you confirm. Check the subject and audience one last time.",
    });
    if (!ok) return;
    setSending(true);
    setResult(null);
    try {
      const response = await sendAdminBroadcast({
        uids: [...selected],
        emails: parsedCustom.length > 0 ? parsedCustom : undefined,
        subject: subject.trim(),
        message: message.trim(),
      });
      setResult({ ok: true, text: `${response.sent} of ${response.total} private emails delivered${response.failed ? ` · ${response.failed} failed` : ""}` });
      toast("Broadcast sent", "ok");
      await loadHistory();
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : "The broadcast failed" });
      toast("Broadcast failed", "danger");
    } finally {
      setSending(false);
    }
  };

  const saveTemplate = async () => {
    if (!templateName.trim() || !subject.trim() || !message.trim()) return;
    const ok = await confirm({
      title: "Save this broadcast as a template?",
      description: "The template is available for the whole team in Settings and in the broadcast composer.",
      details: [
        { label: "Name", value: templateName.trim() },
        { label: "Subject", value: subject.trim() },
      ],
      confirmLabel: "Yes, save template",
      tone: "primary",
    });
    if (!ok) return;
    try {
      await createAdminTemplate({ name: templateName.trim(), category: "broadcast", subject: subject.trim(), body: message.trim() });
      toast("Template saved", "ok");
      setSaveOpen(false);
      setTemplateName("");
      await loadTemplates();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the template", "danger");
    }
  };

  if (!can("email.send")) {
    return <EmptyState icon={<Mail size={20} />} label="Broadcast access is not enabled" hint="Owners and admins can send broadcasts. Ask an owner if you need this capability." />;
  }

  return (
    <div className="space-y-4">
      {error && <Notice tone="danger" title="Something went wrong">{error}</Notice>}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <Panel
            title="Audience"
            icon={Users}
            hint={loadingAudience ? "Loading…" : `${users.length} shown · ${total} matching`}
            action={<Chip tone={recipientCount > 0 ? "ok" : "neutral"} dot>{recipientCount} recipients</Chip>}
            bodyClassName="space-y-3 p-3.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Name, email, city, country or UID…" className="min-w-[200px] flex-1" />
              <select value={audienceStatus} onChange={(e) => setAudienceStatus(e.target.value)} className={selectCls} aria-label="Audience status">
                <option value="all">All members</option>
                <option value="active">Active</option>
                <option value="dead">Dormant</option>
                <option value="incomplete">Incomplete profile</option>
                <option value="verified">Verified</option>
                <option value="unverified">Unverified</option>
                <option value="banned">Banned</option>
              </select>
              <select value={audiencePlan} onChange={(e) => setAudiencePlan(e.target.value)} className={selectCls} aria-label="Audience plan">
                <option value="all">All plans</option>
                <option value="free">Free</option>
                <option value="premium">Any premium</option>
                <option value="premium_weekly">Weekly</option>
                <option value="premium_monthly">Monthly</option>
                <option value="premium_yearly">Yearly</option>
              </select>
              <select value={audienceGender} onChange={(e) => setAudienceGender(e.target.value)} className={selectCls} aria-label="Audience gender">
                <option value="all">All genders</option>
                <option value="woman">Women</option>
                <option value="man">Men</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-black/[0.05] pt-2.5">
              <Btn size="xs" variant="secondary" icon={<Filter size={11} />} onClick={() => void selectAllFiltered()}>Select all filtered</Btn>
              {selected.size > 0 && <Btn size="xs" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Btn>}
              <span className="ml-auto text-[11px] text-primary-muted">{selected.size} selected · {selectedWithEmail} with email</span>
            </div>

            <div className="max-h-[26rem] space-y-1.5 overflow-y-auto pr-0.5">
              {loadingAudience && users.length === 0 ? (
                <SkeletonList rows={5} />
              ) : users.length === 0 ? (
                <EmptyState icon={<Users size={18} />} label="No members match" hint="Adjust the filters or search term." />
              ) : users.map((row) => {
                const checked = selected.has(row.uid);
                return (
                  <label
                    key={row.uid}
                    className={`flex cursor-pointer items-center gap-2.5 border p-2 transition-colors ${checked ? "border-primary/40 bg-primary/[0.03]" : "border-black/[0.06] bg-surface hover:border-black/20"}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelected((current) => {
                          const next = new Set(current);
                          if (next.has(row.uid)) next.delete(row.uid); else next.add(row.uid);
                          return next;
                        });
                      }}
                      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                    />
                    <Avatar size="sm" src={row.photos?.[0]} name={row.fullName} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[12px] font-semibold text-primary">{row.fullName || row.uid}</span>
                        <Chip tone={row.planTier !== "free" ? "gold" : "neutral"}>{row.planTier}</Chip>
                        {row.verified === "verified" && <Chip tone="info">verified</Chip>}
                        {row.moderationStatus === "banned" && <Chip tone="danger">banned</Chip>}
                      </div>
                      <p className={`truncate text-[11px] ${row.email ? "text-primary-muted" : "italic text-primary/40"}`}>{row.email || "No email on record"}</p>
                    </div>
                  </label>
                );
              })}
              {total > users.length && (
                <p className="px-1 pt-1 text-[11px] text-primary-muted">
                  Showing the first {users.length} of {total}. Use &ldquo;Select all filtered&rdquo; to target the whole filtered audience.
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Custom emails (optional)</label>
              <input value={customEmails} onChange={(e) => setCustomEmails(e.target.value)} placeholder="Comma or space separated" className={inputCls} />
              {parsedCustom.length > 0 && <p className="mt-1 text-[11px] text-primary-muted">{parsedCustom.length} valid custom addresses</p>}
            </div>
          </Panel>
        </div>

        <div className="xl:col-span-5">
          <Panel
            title="Compose"
            icon={Mail}
            hint={`Delivered privately via Resend · ${branding?.productName || "Meetzo"}`}
            action={
              <div className="flex gap-1.5">
                <Btn size="xs" variant="ghost" icon={<Eye size={11} />} onClick={() => setPreviewOpen(true)}>Preview</Btn>
                {can("email.templates") && <Btn size="xs" variant="ghost" icon={<Save size={11} />} onClick={() => setSaveOpen(true)}>Template</Btn>}
              </div>
            }
            bodyClassName="space-y-3 p-3.5"
          >
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Start from a template</label>
              <select value={templateId} onChange={(e) => pickTemplate(e.target.value)} className={`${selectCls} w-full`} disabled={templatesLoading}>
                <option value="">Blank message</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>{template.category} · {template.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Subject</label>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. New people joined {{product}}" className={inputCls} />
            </div>

            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Message</label>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={9} placeholder="Write the message. Use {{name}} to greet each recipient personally." className={inputCls} />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-primary/35"><Wand2 size={10} /> Variables</span>
              {VARIABLES.map((variable) => (
                <button key={variable} type="button" onClick={() => appendVariable(variable)} className="rounded-lg border border-black/[0.08] bg-surface-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] text-primary-muted hover:text-primary">
                  {variable}
                </button>
              ))}
            </div>

            <div className="rounded-lg space-y-1 border border-black/[0.08] bg-surface-muted/60 p-3 text-[11.5px]">
              <div className="flex justify-between text-primary-muted"><span>Members with email</span><strong className="tabular-nums text-primary">{selectedWithEmail}</strong></div>
              {parsedCustom.length > 0 && <div className="flex justify-between text-primary-muted"><span>Custom addresses</span><strong className="tabular-nums text-primary">{parsedCustom.length}</strong></div>}
              <div className="flex justify-between border-t border-black/[0.08] pt-1.5 font-semibold text-primary"><span>Total private deliveries</span><span className="tabular-nums">{recipientCount}</span></div>
            </div>

            <Btn
              size="md"
              variant="primary"
              full
              icon={<Send size={13} />}
              disabled={sending || recipientCount === 0 || !subject.trim() || !message.trim()}
              onClick={() => void send()}
            >
              {sending ? "Sending…" : `Send to ${recipientCount} recipients`}
            </Btn>

            {result && <Notice tone={result.ok ? "ok" : "danger"} title={result.ok ? "Delivered" : "Not delivered"}>{result.text}</Notice>}

            <div className="space-y-1.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Recent broadcasts</p>
              {history.length === 0 ? (
                <p className="border border-dashed border-black/[0.12] p-2.5 text-[11px] text-primary-muted">Nothing has been sent from this console yet.</p>
              ) : (
                <ul className="divide-y divide-black/[0.06] border border-black/[0.08] bg-surface-muted/40">
                  {history.map((entry) => (
                    <li key={entry.id} className="flex items-start justify-between gap-2 px-2.5 py-1.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-semibold text-primary">{entry.subject}</span>
                        <span className="block text-[10.5px] text-primary-muted">{fmtDateTime(entry.sentAt)} · by {entry.senderName}</span>
                      </span>
                      <Chip tone="ok">{entry.recipients}</Chip>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Email preview"
        footer={<div className="flex justify-end"><Btn size="sm" variant="secondary" onClick={() => setPreviewOpen(false)}>Close</Btn></div>}
      >
        <div className="border border-black/[0.06] bg-[#fff8f0] p-5">
          {branding?.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.logoUrl} alt="" className="mb-3 max-h-11" />
          )}
          <p className="font-sans text-lg font-semibold" style={{ color: branding?.accentColor || "#e11d48" }}>{resolve(subject) || "Subject"}</p>
          <p className="mt-3 whitespace-pre-wrap text-[12px] leading-relaxed text-[#333]">{resolve(message) || "Message body"}</p>
          <hr className="my-4 border-[#eee]" />
          <p className="text-[12px] text-[#999]">{branding?.emailFooter || "— Meetzo Team"}</p>
        </div>
        <p className="mt-2 text-[11px] text-primary-muted">
          Previewing for {sample.name} · {sample.email}. Variables are resolved per recipient at send time.
        </p>
      </Modal>

      <Modal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title="Save as template"
        footer={
          <div className="flex justify-end gap-2">
            <Btn size="sm" variant="ghost" onClick={() => setSaveOpen(false)}>Cancel</Btn>
            <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={!templateName.trim() || !subject.trim() || !message.trim()} onClick={() => void saveTemplate()}>Save</Btn>
          </div>
        }
      >
        <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Template name</label>
        <input autoFocus value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="e.g. Monthly re-engagement" className={inputCls} />
        <p className="mt-2 text-[11px] text-primary-muted">Saved templates appear in this picker and in Settings → Email templates.</p>
      </Modal>

    </div>
  );
}
