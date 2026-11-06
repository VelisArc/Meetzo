"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgePercent,
  Building2,
  Check,
  LayoutDashboard,
  Mail,
  Megaphone,
  Pencil,
  Plus,
  Save,
  Settings,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import {
  createAdminCoupon,
  createAdminTemplate,
  deleteAdminCoupon,
  deleteAdminTemplate,
  getAdminCoupons,
  getAdminTemplates,
  saveAdminSettings,
  updateAdminCoupon,
  updateAdminTemplate,
} from "@/lib/adminApi";
import type { AdminCoupon, BrandingSettings, BusinessSettings, ConsoleDefaults, EmailTemplate } from "@/components/admin/types";
import { ADMIN_NAV } from "@/components/admin/types";
import { PLANS } from "@/lib/plans";
import {
  Btn,
  Chip,
  ConfirmButton,
  EmptyState,
  Modal,
  Notice,
  Panel,
  Segmented,
  SkeletonList,
  Toggle,
  fmtDateTime,
  fmtMoney,
  inputCls,
  selectCls,
} from "@/components/admin/ui";

type Tab = "console" | "business" | "branding" | "billing" | "templates";

const EMPTY_COUPON: AdminCoupon = {
  code: "",
  discountPercent: 10,
  description: "",
  minAmountPaise: null,
  planTypes: null,
  expiresAt: null,
  active: true,
  createdAt: "",
  updatedAt: "",
};

const EMPTY_TEMPLATE: EmailTemplate = {
  id: "",
  name: "",
  category: "broadcast",
  subject: "",
  body: "",
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

export default function SettingsPage() {
  const { settings, can, refreshSettings, prefs, updatePrefs, toast } = useAdmin();
  const confirm = useConfirmAction();
  const [tab, setTab] = useState<Tab>("console");
  const [business, setBusiness] = useState<BusinessSettings | null>(null);
  const [branding, setBranding] = useState<BrandingSettings | null>(null);
  const [consoleDefaults, setConsoleDefaults] = useState<ConsoleDefaults | null>(null);
  const [busy, setBusy] = useState(false);

  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [couponDraft, setCouponDraft] = useState<AdminCoupon | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(false);
  const [couponOriginalCode, setCouponOriginalCode] = useState("");

  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [templateDraft, setTemplateDraft] = useState<EmailTemplate | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setBusiness(settings.settings.business);
    setBranding(settings.settings.branding);
    setConsoleDefaults(settings.settings.console);
  }, [settings]);

  const loadCoupons = useCallback(async () => {
    try { setCoupons((await getAdminCoupons()).coupons); } catch { /* gated */ }
  }, []);

  const loadTemplates = useCallback(async () => {
    if (!can("email.templates")) return;
    try { setTemplates((await getAdminTemplates()).templates); } catch { /* gated */ }
  }, [can]);

  useEffect(() => { void loadCoupons(); }, [loadCoupons]);
  useEffect(() => { void loadTemplates(); }, [loadTemplates]);
  useAdminRefreshSignal(() => { void refreshSettings(); void loadCoupons(); void loadTemplates(); });

  const saveBusiness = async () => {
    if (!business) return;
    const ok = await confirm({
      title: "Save the business rules?",
      description: "These limits apply to every member as soon as the save completes.",
      details: [
        { label: "Signups", value: business.signupOpen ? "open" : "closed" },
        { label: "Auto-ban threshold", value: `${business.autoBanReportThreshold} reports` },
        { label: "Support target", value: `${business.supportSlaHours}h` },
      ],
      confirmLabel: "Yes, save rules",
      tone: "warn",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await saveAdminSettings({ section: "business", value: business });
      await refreshSettings();
      toast("Business settings saved", "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save settings", "danger");
    } finally {
      setBusy(false);
    }
  };

  const saveBranding = async () => {
    if (!branding || !business) return;
    const ok = await confirm({
      title: "Save branding and announcement?",
      description: "The product name, support address and announcement replace the live values immediately.",
      details: [
        { label: "Product", value: branding.productName || "—" },
        { label: "Support email", value: branding.supportEmail || "—" },
        { label: "Announcement", value: business.announcement.enabled ? business.announcement.text || "enabled" : "hidden" },
      ],
      confirmLabel: "Yes, save branding",
      tone: "warn",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await saveAdminSettings({ branding, business: { ...business, announcement: business.announcement } });
      await refreshSettings();
      toast("Branding and announcement saved", "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save branding", "danger");
    } finally {
      setBusy(false);
    }
  };

  const saveConsole = async () => {
    if (!consoleDefaults) return;
    const ok = await confirm({
      title: "Save the team console defaults?",
      description: "Browsers that have never saved their own console preferences pick these up on next load.",
      details: [
        { label: "Default section", value: ADMIN_NAV.find((item) => item.id === consoleDefaults.defaultSection)?.label || consoleDefaults.defaultSection },
        { label: "Rows per page", value: String(consoleDefaults.pageSize) },
      ],
      confirmLabel: "Yes, save defaults",
      tone: "primary",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await saveAdminSettings({ section: "console", value: consoleDefaults });
      await refreshSettings();
      toast("Console defaults saved", "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save console defaults", "danger");
    } finally {
      setBusy(false);
    }
  };

  const submitCoupon = async () => {
    if (!couponDraft) return;
    const ok = await confirm({
      title: editingCoupon ? `Update coupon ${couponOriginalCode || couponDraft.code}?` : `Create coupon ${couponDraft.code}?`,
      description: "Checkout picks up the new coupon immediately. Existing orders keep the discount they were charged.",
      details: [
        { label: "Code", value: couponDraft.code },
        { label: "Discount", value: `${couponDraft.discountPercent}%` },
        { label: "Status", value: couponDraft.active ? "active" : "paused" },
      ],
      confirmLabel: editingCoupon ? "Yes, update coupon" : "Yes, create coupon",
      tone: "warn",
    });
    if (!ok) return;
    try {
      if (editingCoupon) {
        await updateAdminCoupon({ ...couponDraft, originalCode: couponOriginalCode || couponDraft.code });
      } else {
        await createAdminCoupon(couponDraft);
      }
      toast(editingCoupon ? "Coupon updated" : "Coupon created", "ok");
      setCouponOpen(false);
      setCouponDraft(null);
      await loadCoupons();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the coupon", "danger");
    }
  };

  const submitTemplate = async () => {
    if (!templateDraft) return;
    const ok = await confirm({
      title: editingTemplate ? "Update this email template?" : "Create this email template?",
      description: "The template becomes available to everyone with broadcast access.",
      details: [
        { label: "Name", value: templateDraft.name },
        { label: "Subject", value: templateDraft.subject },
      ],
      confirmLabel: editingTemplate ? "Yes, update template" : "Yes, create template",
      tone: "primary",
    });
    if (!ok) return;
    try {
      if (editingTemplate) {
        await updateAdminTemplate({
          id: templateDraft.id,
          name: templateDraft.name,
          category: templateDraft.category,
          subject: templateDraft.subject,
          body: templateDraft.body,
        });
      } else {
        await createAdminTemplate({
          name: templateDraft.name,
          category: templateDraft.category,
          subject: templateDraft.subject,
          body: templateDraft.body,
        });
      }
      toast(editingTemplate ? "Template updated" : "Template created", "ok");
      setTemplateOpen(false);
      setTemplateDraft(null);
      await loadTemplates();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the template", "danger");
    }
  };

  const plans = useMemo(() => PLANS, []);

  if (!settings || !business || !branding || !consoleDefaults) {
    return <SkeletonList rows={5} />;
  }

  const canManage = can("settings.manage");
  const canBranding = can("branding.manage");
  const canCoupons = can("coupons.manage");
  const canTemplates = can("email.templates");

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-black/[0.06] bg-surface p-1.5">
        <Segmented
          value={tab}
          onChange={setTab}
          className="w-full"
          options={[
            { id: "console", label: "Console" },
            { id: "business", label: "Business rules" },
            { id: "branding", label: "Branding & announcement" },
            { id: "billing", label: "Plans & coupons" },
            { id: "templates", label: "Email templates" },
          ]}
        />
      </div>

      {tab === "console" && (
        <>
          <Panel title="My console preferences" icon={LayoutDashboard} hint="Saved in this browser only" bodyClassName="grid gap-4 p-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Table density</label>
              <select value={prefs.density} onChange={(e) => updatePrefs({ density: e.target.value as typeof prefs.density })} className={`${selectCls} w-full`}>
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="spacious">Spacious</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Rows per page</label>
              <select value={prefs.pageSize} onChange={(e) => updatePrefs({ pageSize: Number(e.target.value) })} className={`${selectCls} w-full`}>
                {[25, 50, 100, 200].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Auto-refresh overview</label>
              <select value={prefs.autoRefreshSeconds} onChange={(e) => updatePrefs({ autoRefreshSeconds: Number(e.target.value) })} className={`${selectCls} w-full`}>
                <option value={0}>Off</option>
                <option value={30}>Every 30 seconds</option>
                <option value={60}>Every minute</option>
                <option value={300}>Every 5 minutes</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Sidebar</label>
              <div className="pt-1">
                <Toggle checked={prefs.sidebarCollapsed} onChange={(checked) => updatePrefs({ sidebarCollapsed: checked })} label="Start collapsed" />
              </div>
            </div>
          </Panel>

          <Panel
            title="Team defaults"
            icon={Settings}
            hint="Seeds a browser that has never saved its own preferences"
            action={canManage ? <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={busy} onClick={() => void saveConsole()}>Save defaults</Btn> : undefined}
            bodyClassName="grid gap-4 p-3.5 sm:grid-cols-2"
          >
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Default section</label>
              <select
                value={consoleDefaults.defaultSection}
                disabled={!canManage}
                onChange={(e) => setConsoleDefaults({ ...consoleDefaults, defaultSection: e.target.value })}
                className={`${selectCls} w-full`}
              >
                {ADMIN_NAV.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Rows per page</label>
              <select
                value={consoleDefaults.pageSize}
                disabled={!canManage}
                onChange={(e) => setConsoleDefaults({ ...consoleDefaults, pageSize: Number(e.target.value) })}
                className={`${selectCls} w-full`}
              >
                {[25, 50, 100, 200].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Table density</label>
              <select
                value={consoleDefaults.density}
                disabled={!canManage}
                onChange={(e) => setConsoleDefaults({ ...consoleDefaults, density: e.target.value as ConsoleDefaults["density"] })}
                className={`${selectCls} w-full`}
              >
                <option value="compact">Compact</option>
                <option value="comfortable">Comfortable</option>
                <option value="spacious">Spacious</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Auto-refresh</label>
              <select
                value={consoleDefaults.autoRefreshSeconds}
                disabled={!canManage}
                onChange={(e) => setConsoleDefaults({ ...consoleDefaults, autoRefreshSeconds: Number(e.target.value) })}
                className={`${selectCls} w-full`}
              >
                <option value={0}>Off</option>
                <option value={30}>30 seconds</option>
                <option value={60}>1 minute</option>
                <option value={300}>5 minutes</option>
              </select>
            </div>
          </Panel>
        </>
      )}

      {tab === "business" && (
        <>
          <Panel
            title="Platform rules"
            icon={Building2}
            hint="These switches are enforced by the API, not just the console"
            action={canManage ? <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={busy} onClick={() => void saveBusiness()}>Save rules</Btn> : undefined}
            bodyClassName="grid gap-4 p-3.5 sm:grid-cols-2"
          >
            <Toggle checked={business.signupOpen} disabled={!canManage} onChange={(checked) => setBusiness({ ...business, signupOpen: checked })} label="Signups open" hint="When off, new email and Google registrations are paused." />
            <Toggle checked={business.premiumEnabled} disabled={!canManage} onChange={(checked) => setBusiness({ ...business, premiumEnabled: checked })} label="Premium purchases enabled" hint="Turns checkout and plan cards off without touching the catalogue." />
            <Toggle checked={business.verificationRequired} disabled={!canManage} onChange={(checked) => setBusiness({ ...business, verificationRequired: checked })} label="Verification required" hint="Flag for clients to require the verified badge before discovery." />
            <Toggle checked={business.maintenanceMode} disabled={!canManage} onChange={(checked) => setBusiness({ ...business, maintenanceMode: checked })} label="Maintenance notice" hint="Clients show a maintenance banner; the API stays online for admins." />
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Auto-ban after reports</label>
              <input
                type="number"
                min={0}
                max={100}
                value={business.autoBanReportThreshold}
                disabled={!canManage}
                onChange={(e) => setBusiness({ ...business, autoBanReportThreshold: Number(e.target.value) })}
                className={inputCls}
              />
              <p className="mt-1 text-[10.5px] text-primary-muted">0 disables automatic bans. Otherwise an account is banned once this many open reports exist.</p>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Support SLA (hours)</label>
              <input
                type="number"
                min={1}
                max={720}
                value={business.supportSlaHours}
                disabled={!canManage}
                onChange={(e) => setBusiness({ ...business, supportSlaHours: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Broadcasts per admin per hour</label>
              <input
                type="number"
                min={1}
                max={100}
                value={business.broadcastDailyLimit}
                disabled={!canManage}
                onChange={(e) => setBusiness({ ...business, broadcastDailyLimit: Number(e.target.value) })}
                className={inputCls}
              />
            </div>
          </Panel>
          {!canManage && <Notice tone="info">Your role can view business rules but not change them. Ask an owner or admin.</Notice>}
        </>
      )}

      {tab === "branding" && (
        <>
          <Panel
            title="Brand"
            icon={Building2}
            hint="Used by emails, the console and client announcements"
            action={canBranding ? <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={busy} onClick={() => void saveBranding()}>Save branding</Btn> : undefined}
            bodyClassName="grid gap-4 p-3.5 sm:grid-cols-2"
          >
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Product name</label>
              <input value={branding.productName} disabled={!canBranding} onChange={(e) => setBranding({ ...branding, productName: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Support email</label>
              <input value={branding.supportEmail} disabled={!canBranding} onChange={(e) => setBranding({ ...branding, supportEmail: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Accent colour</label>
              <div className="flex items-center gap-2">
                <input type="color" value={branding.accentColor} disabled={!canBranding} onChange={(e) => setBranding({ ...branding, accentColor: e.target.value })} className="h-8 w-10 border border-black/10 bg-surface" />
                <input value={branding.accentColor} disabled={!canBranding} onChange={(e) => setBranding({ ...branding, accentColor: e.target.value })} className={inputCls} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Email logo URL</label>
              <input value={branding.logoUrl} disabled={!canBranding} onChange={(e) => setBranding({ ...branding, logoUrl: e.target.value })} placeholder="https://…" className={inputCls} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Email footer</label>
              <input value={branding.emailFooter} disabled={!canBranding} onChange={(e) => setBranding({ ...branding, emailFooter: e.target.value })} className={inputCls} />
            </div>
          </Panel>

          <Panel title="Announcement banner" icon={Megaphone} hint="Shown by clients through /api/public/config" bodyClassName="space-y-3 p-3.5">
            <Toggle
              checked={business.announcement.enabled}
              disabled={!canBranding}
              onChange={(checked) => setBusiness({ ...business, announcement: { ...business.announcement, enabled: checked } })}
              label="Show announcement"
              hint="A single line across the app. Expires automatically when an expiry date is set."
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Message</label>
                <input
                  value={business.announcement.text}
                  disabled={!canBranding}
                  onChange={(e) => setBusiness({ ...business, announcement: { ...business.announcement, text: e.target.value } })}
                  placeholder="e.g. Verification is now required for new accounts"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Level</label>
                <select
                  value={business.announcement.level}
                  disabled={!canBranding}
                  onChange={(e) => setBusiness({ ...business, announcement: { ...business.announcement, level: e.target.value as BusinessSettings["announcement"]["level"] } })}
                  className={`${selectCls} w-full`}
                >
                  <option value="info">Info</option>
                  <option value="warn">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Expires at</label>
                <input
                  type="datetime-local"
                  value={business.announcement.expiresAt ? business.announcement.expiresAt.slice(0, 16) : ""}
                  disabled={!canBranding}
                  onChange={(e) => setBusiness({ ...business, announcement: { ...business.announcement, expiresAt: e.target.value } })}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Link (optional)</label>
                <input
                  value={business.announcement.link}
                  disabled={!canBranding}
                  onChange={(e) => setBusiness({ ...business, announcement: { ...business.announcement, link: e.target.value } })}
                  placeholder="https://meetzo.online/premium"
                  className={inputCls}
                />
              </div>
            </div>
            <div className={`border px-3.5 py-2.5 text-[12px] ${business.announcement.level === "critical" ? "border-rose-500/25 bg-rose-500/[0.07] text-rose-700" : business.announcement.level === "warn" ? "border-amber-500/25 bg-amber-500/[0.07] text-amber-700" : "border-sky-500/20 bg-sky-500/[0.06] text-sky-700"}`}>
              <p className="font-semibold">{branding.productName} announcement</p>
              <p className="mt-0.5">{business.announcement.text || "Your announcement text appears here."}</p>
            </div>
            {canBranding && (
              <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={busy} onClick={() => void saveBranding()}>Save branding & announcement</Btn>
            )}
          </Panel>
        </>
      )}

      {tab === "billing" && (
        <>
          <Panel title="Plan catalogue" icon={BadgePercent} hint="Prices are compiled into the billing server" bodyClassName="p-0">
            <div className="divide-y divide-black/[0.04]">
              {plans.map((plan) => (
                <div key={plan.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-semibold text-primary">{plan.label} <span className="font-mono text-[10.5px] text-primary/40">{plan.id}</span></p>
                    <p className="truncate text-[11px] text-primary-muted">{plan.features.slice(0, 2).join(" · ")}</p>
                  </div>
                  <Chip tone={plan.type === "subscription" ? "info" : "violet"}>{plan.type}</Chip>
                  <span className="text-[12px] font-semibold tabular-nums text-primary">{fmtMoney(plan.amount)}</span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel
            title="Coupons"
            icon={BadgePercent}
            hint="Effective immediately on checkout and coupon validation"
            action={canCoupons ? <Btn size="sm" variant="primary" icon={<Plus size={12} />} onClick={() => { setCouponDraft({ ...EMPTY_COUPON }); setCouponOriginalCode(""); setEditingCoupon(false); setCouponOpen(true); }}>New coupon</Btn> : undefined}
            bodyClassName="p-0"
          >
            {coupons.length === 0 ? (
              <div className="p-3.5"><EmptyState icon={<BadgePercent size={18} />} label="No coupons" hint="Create a code to run a promotion." /></div>
            ) : (
              <div className="divide-y divide-black/[0.04]">
                {coupons.map((coupon) => (
                  <div key={coupon.code} className="flex flex-wrap items-center gap-2.5 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[12.5px] font-semibold text-primary">{coupon.code}</span>
                        <Chip tone={coupon.active ? "ok" : "neutral"} dot>{coupon.active ? "active" : "paused"}</Chip>
                        <Chip tone="gold">{coupon.discountPercent}% off</Chip>
                      </div>
                      <p className="truncate text-[11px] text-primary-muted">
                        {coupon.description || "No description"}
                        {coupon.expiresAt ? ` · expires ${fmtDateTime(coupon.expiresAt)}` : ""}
                      </p>
                    </div>
                    {canCoupons && (
                      <div className="flex gap-1.5">
                        <Btn size="xs" variant="secondary" icon={<Pencil size={10} />} onClick={() => { setCouponDraft({ ...coupon }); setCouponOriginalCode(coupon.code); setEditingCoupon(true); setCouponOpen(true); }}>Edit</Btn>
                        <ConfirmButton size="xs" variant="dangerSoft" icon={<Trash2 size={10} />} onConfirm={async () => {
                          try { await deleteAdminCoupon(coupon.code); toast("Coupon deleted", "ok"); await loadCoupons(); }
                          catch (err) { toast(err instanceof Error ? err.message : "Delete failed", "danger"); }
                        }}>Delete</ConfirmButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </>
      )}

      {tab === "templates" && (
        <Panel
          title="Email templates"
          icon={Mail}
          hint="Reusable broadcasts with {{variables}}"
          action={canTemplates ? <Btn size="sm" variant="primary" icon={<Plus size={12} />} onClick={() => { setTemplateDraft({ ...EMPTY_TEMPLATE }); setEditingTemplate(false); setTemplateOpen(true); }}>New template</Btn> : undefined}
          bodyClassName="p-0"
        >
          {!canTemplates ? (
            <div className="p-3.5"><Notice tone="info">Only admins and owners can manage templates.</Notice></div>
          ) : templates.length === 0 ? (
            <div className="p-3.5"><EmptyState icon={<Mail size={18} />} label="No templates yet" hint="Create one to reuse a welcome, reminder or announcement." /></div>
          ) : (
            <div className="divide-y divide-black/[0.04]">
              {templates.map((template) => (
                <div key={template.id} className="flex flex-wrap items-center gap-2.5 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-semibold text-primary">{template.name}</span>
                      <Chip tone="neutral">{template.category}</Chip>
                    </div>
                    <p className="truncate text-[11px] text-primary-muted">{template.subject}</p>
                  </div>
                  <span className="text-[10.5px] text-primary-muted">{fmtDateTime(template.updatedAt)}</span>
                  <div className="flex gap-1.5">
                    <Btn size="xs" variant="secondary" icon={<Pencil size={10} />} onClick={() => { setTemplateDraft({ ...template }); setEditingTemplate(true); setTemplateOpen(true); }}>Edit</Btn>
                    <ConfirmButton size="xs" variant="dangerSoft" icon={<Trash2 size={10} />} onConfirm={async () => {
                      try { await deleteAdminTemplate(template.id); toast("Template deleted", "ok"); await loadTemplates(); }
                      catch (err) { toast(err instanceof Error ? err.message : "Delete failed", "danger"); }
                    }}>Delete</ConfirmButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      <Modal
        open={couponOpen}
        onClose={() => setCouponOpen(false)}
        title={editingCoupon ? "Edit coupon" : "New coupon"}
        footer={
          <div className="flex justify-end gap-2">
            <Btn size="sm" variant="ghost" onClick={() => setCouponOpen(false)}>Cancel</Btn>
            <Btn size="sm" variant="primary" icon={<Check size={12} />} disabled={!couponDraft?.code.trim() || !couponDraft?.discountPercent} onClick={() => void submitCoupon()}>
              {editingCoupon ? "Save coupon" : "Create coupon"}
            </Btn>
          </div>
        }
      >
        {couponDraft && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Code</label>
                <input value={couponDraft.code} onChange={(e) => setCouponDraft({ ...couponDraft, code: e.target.value.toUpperCase() })} placeholder="WELCOME2026" className={`${inputCls} font-mono`} />
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Discount %</label>
                <input type="number" min={1} max={100} value={couponDraft.discountPercent} onChange={(e) => setCouponDraft({ ...couponDraft, discountPercent: Number(e.target.value) })} className={inputCls} />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Description</label>
                <input value={couponDraft.description} onChange={(e) => setCouponDraft({ ...couponDraft, description: e.target.value })} placeholder="20% off all plans" className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Minimum order (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={couponDraft.minAmountPaise != null ? couponDraft.minAmountPaise / 100 : ""}
                  onChange={(e) => setCouponDraft({ ...couponDraft, minAmountPaise: e.target.value ? Number(e.target.value) * 100 : null })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Expires at</label>
                <input
                  type="datetime-local"
                  value={couponDraft.expiresAt ? couponDraft.expiresAt.slice(0, 16) : ""}
                  onChange={(e) => setCouponDraft({ ...couponDraft, expiresAt: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <p className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Applicable to</p>
                <div className="flex flex-wrap gap-3">
                  {(["subscription", "consumable"] as const).map((type) => {
                    const checked = couponDraft.planTypes?.includes(type) ?? false;
                    return (
                      <label key={type} className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-primary">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const current = couponDraft.planTypes || [];
                            const next = checked ? current.filter((value) => value !== type) : [...current, type];
                            setCouponDraft({ ...couponDraft, planTypes: next.length > 0 ? next : null });
                          }}
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        {type === "subscription" ? "Subscriptions" : "One-time packs"}
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1 text-[10.5px] text-primary-muted">Leave both unchecked to allow every plan type.</p>
              </div>
              <div className="sm:col-span-2">
                <Toggle checked={couponDraft.active} onChange={(checked) => setCouponDraft({ ...couponDraft, active: checked })} label="Active" hint="Paused coupons stay in the catalogue but are rejected at checkout." />
              </div>
            </div>
            <Notice tone="info">Codes are matched case-insensitively and take effect on the next checkout attempt.</Notice>
          </div>
        )}
      </Modal>

      <Modal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        title={editingTemplate ? "Edit template" : "New template"}
        footer={
          <div className="flex justify-end gap-2">
            <Btn size="sm" variant="ghost" onClick={() => setTemplateOpen(false)}>Cancel</Btn>
            <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={!templateDraft?.name.trim() || !templateDraft?.subject.trim() || !templateDraft?.body.trim()} onClick={() => void submitTemplate()}>
              Save template
            </Btn>
          </div>
        }
      >
        {templateDraft && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Name</label>
                <input value={templateDraft.name} onChange={(e) => setTemplateDraft({ ...templateDraft, name: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Category</label>
                <input value={templateDraft.category} onChange={(e) => setTemplateDraft({ ...templateDraft, category: e.target.value })} className={inputCls} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Subject</label>
              <input value={templateDraft.subject} onChange={(e) => setTemplateDraft({ ...templateDraft, subject: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Body</label>
              <textarea value={templateDraft.body} onChange={(e) => setTemplateDraft({ ...templateDraft, body: e.target.value })} rows={9} className={inputCls} />
              <p className="mt-1 text-[10.5px] text-primary-muted">Variables: {"{{name}} {{email}} {{product}} {{date}} {{support}} {{footer}}"}</p>
            </div>
          </div>
        )}
      </Modal>

    </div>
  );
}
