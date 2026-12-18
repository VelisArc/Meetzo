"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Check,
  Copy,
  Crown,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import {
  createAdminApiKey,
  getAdminApiKeyUsage,
  getAdminApiKeys,
  revokeAdminApiKey,
  rotateAdminApiKey,
  updateAdminApiKey,
  type AdminApiKey,
  type AdminApiKeyCreateInput,
  type AdminApiKeyRole,
  type AdminApiKeyUpdateInput,
  type AdminApiKeyUsagePayload,
} from "@/lib/adminApi";
import {
  Btn,
  Chip,
  ConfirmButton,
  EmptyState,
  Modal,
  Notice,
  Panel,
  SkeletonList,
  fmtDateTime,
  fmtNum,
  inputCls,
  selectCls,
} from "@/components/admin/ui";

const ROLE_RANK: Record<AdminApiKeyRole, number> = { owner: 4, admin: 3, manager: 2, viewer: 1 };
const ROLE_TONE: Record<AdminApiKeyRole, "gold" | "info" | "violet" | "neutral"> = {
  owner: "gold",
  admin: "info",
  manager: "violet",
  viewer: "neutral",
};
const KEY_ROLE_LABEL: Record<AdminApiKeyRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  viewer: "Viewer",
};
const KEY_ROLE_HINT: Record<AdminApiKeyRole, string> = {
  owner: "Complete access",
  admin: "Full console except complete-access keys",
  manager: "Moderation, triage and read-only surfaces",
  viewer: "Read-only console access",
};
const ROLE_CHOICES: Array<Exclude<AdminApiKeyRole, "owner">> = ["admin", "manager", "viewer"];
const EXPIRY_CHOICES = [
  { value: "never", label: "Never expires" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "180", label: "180 days" },
  { value: "365", label: "365 days" },
];
const USAGE_DAYS: Array<7 | 30 | 90> = [7, 30, 90];

export default function AdminApiKeysPage() {
  const { can, toast, user, role } = useAdmin();
  const confirm = useConfirmAction();

  const [keys, setKeys] = useState<AdminApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [roleChoice, setRoleChoice] = useState<Exclude<AdminApiKeyRole, "owner">>("viewer");
  const [fullAccess, setFullAccess] = useState(false);
  const [expiry, setExpiry] = useState("never");
  const [perMinute, setPerMinute] = useState("120");
  const [perDay, setPerDay] = useState("10000");
  const [formError, setFormError] = useState<string | null>(null);

  const [secret, setSecret] = useState<{ key: AdminApiKey; rawKey: string; title: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const [usageTarget, setUsageTarget] = useState<AdminApiKey | null>(null);
  const [usageDays, setUsageDays] = useState<7 | 30 | 90>(7);
  const [usage, setUsage] = useState<AdminApiKeyUsagePayload | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<AdminApiKey | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<Exclude<AdminApiKeyRole, "owner">>("viewer");
  const [editFullAccess, setEditFullAccess] = useState(false);
  const [editExpiry, setEditExpiry] = useState("keep");
  const [editPerMinute, setEditPerMinute] = useState("120");
  const [editPerDay, setEditPerDay] = useState("10000");
  const [editError, setEditError] = useState<string | null>(null);

  const canManage = can("apiKeys.manage");
  const canFullAccess = role === "owner" && can("apiKeys.fullAccess");
  const availableRoles = useMemo(
    () => ROLE_CHOICES.filter((candidate) => ROLE_RANK[candidate] <= ROLE_RANK[role]),
    [role],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminApiKeys();
      setKeys(data.keys);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load API keys");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const openCreate = () => {
    setFormError(null);
    setName("");
    setFullAccess(false);
    const preferred: Exclude<AdminApiKeyRole, "owner"> =
      role === "owner" ? "admin" : role === "admin" ? "admin" : role === "manager" ? "manager" : "viewer";
    setRoleChoice(availableRoles.includes(preferred) ? preferred : "viewer");
    setExpiry("never");
    setPerMinute("120");
    setPerDay("10000");
    setCreateOpen(true);
  };

  const closeSecret = () => {
    setSecret(null);
    setCopied(false);
  };

  const copySecret = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.rawKey);
      setCopied(true);
      toast("API key copied", "ok");
    } catch {
      toast("Could not copy automatically — select the key and copy it manually", "danger");
    }
  };

  const submitCreate = async () => {
    const trimmed = name.trim();
    if (trimmed.length < 3 || trimmed.length > 100) {
      setFormError("Name must be between 3 and 100 characters.");
      return;
    }
    let expiresInDays: number | null = null;
    if (expiry !== "never") {
      const parsedExpiry = Number(expiry);
      if (!Number.isInteger(parsedExpiry) || parsedExpiry < 1 || parsedExpiry > 3650) {
        setFormError("Expiry must be a whole number of days between 1 and 3650.");
        return;
      }
      expiresInDays = parsedExpiry;
    }
    const minuteNum = Number(perMinute);
    const dayNum = Number(perDay);
    if (!Number.isInteger(minuteNum) || minuteNum < 1 || minuteNum > 1_000_000) {
      setFormError("Per-minute limit must be a whole number between 1 and 1000000.");
      return;
    }
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 1_000_000) {
      setFormError("Per-day limit must be a whole number between 1 and 1000000.");
      return;
    }

    const payload: AdminApiKeyCreateInput = fullAccess && canFullAccess
      ? {
          name: trimmed,
          fullAccess: true,
          role: "owner",
          expiresInDays,
          rateLimitPerMinute: minuteNum,
          rateLimitPerDay: dayNum,
        }
      : {
          name: trimmed,
          fullAccess: false,
          role: roleChoice,
          expiresInDays,
          rateLimitPerMinute: minuteNum,
          rateLimitPerDay: dayNum,
        };

    setBusy(true);
    setFormError(null);
    try {
      const created = await createAdminApiKey(payload);
      setCreateOpen(false);
      setSecret({ key: created.key, rawKey: created.rawKey, title: "Admin API key created" });
      setCopied(false);
      toast("Admin API key created", "ok");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create the API key");
    } finally {
      setBusy(false);
    }
  };

  const rotateKey = async (key: AdminApiKey) => {
    const ok = await confirm({
      title: "Rotate this API key?",
      description: "The old secret stops working immediately. The key keeps its role, limits and expiry.",
      details: [
        { label: "Key", value: key.name },
        { label: "Prefix", value: `${key.prefix}…` },
        { label: "Role", value: key.fullAccess ? "Complete access (owner)" : KEY_ROLE_LABEL[key.role] },
      ],
      confirmLabel: "Yes, rotate key",
      tone: "warn",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await rotateAdminApiKey(key.id);
      setSecret({ key: result.key, rawKey: result.rawKey, title: "Admin API key rotated" });
      setCopied(false);
      toast("Admin API key rotated", "ok");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not rotate the API key", "danger");
    } finally {
      setBusy(false);
    }
  };

  const revokeKey = async (key: AdminApiKey) => {
    setBusy(true);
    try {
      await revokeAdminApiKey(key.id);
      toast("Admin API key revoked", "ok");
      setUsageTarget((current) => (current && current.id === key.id ? { ...current, status: "revoked", isActive: false } : current));
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not revoke the API key", "danger");
    } finally {
      setBusy(false);
    }
  };

  const loadUsage = async (keyId: string, days: 7 | 30 | 90) => {
    setUsageLoading(true);
    setUsageError(null);
    try {
      setUsage(await getAdminApiKeyUsage(keyId, days));
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : "Could not load usage");
    } finally {
      setUsageLoading(false);
    }
  };

  const openUsage = (key: AdminApiKey) => {
    setUsageTarget(key);
    setUsageDays(7);
    setUsage(null);
    setUsageError(null);
    void loadUsage(key.id, 7);
  };

  const openEdit = (key: AdminApiKey) => {
    setEditTarget(key);
    setEditName(key.name);
    setEditFullAccess(key.fullAccess);
    setEditRole(key.role === "owner" ? "admin" : key.role);
    setEditExpiry("keep");
    setEditPerMinute(String(key.rateLimitPerMinute));
    setEditPerDay(String(key.rateLimitPerDay));
    setEditError(null);
  };

  const submitEdit = async () => {
    if (!editTarget) return;
    const trimmed = editName.trim();
    if (trimmed.length < 3 || trimmed.length > 100) {
      setEditError("Name must be between 3 and 100 characters.");
      return;
    }
    const minuteNum = Number(editPerMinute);
    const dayNum = Number(editPerDay);
    if (!Number.isInteger(minuteNum) || minuteNum < 1 || minuteNum > 1_000_000) {
      setEditError("Per-minute limit must be a whole number between 1 and 1000000.");
      return;
    }
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 1_000_000) {
      setEditError("Per-day limit must be a whole number between 1 and 1000000.");
      return;
    }
    const payload: AdminApiKeyUpdateInput = {
      name: trimmed,
      rateLimitPerMinute: minuteNum,
      rateLimitPerDay: dayNum,
      ...(editFullAccess && canFullAccess
        ? { fullAccess: true, role: "owner" }
        : { fullAccess: false, role: editRole }),
    };
    if (editExpiry === "never") {
      payload.expiresInDays = null;
    } else if (editExpiry !== "keep") {
      const days = Number(editExpiry);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        setEditError("Expiry must be a whole number of days between 1 and 3650.");
        return;
      }
      payload.expiresInDays = days;
    }
    setBusy(true);
    setEditError(null);
    try {
      await updateAdminApiKey(editTarget.id, payload);
      setEditTarget(null);
      toast("Admin API key updated", "ok");
      await load();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not update the API key");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Panel
        title="Admin API keys"
        icon={KeyRound}
        hint="Programmatic credentials for the admin console API"
        action={
          <div className="flex items-center gap-1.5">
            <Btn size="sm" variant="secondary" icon={<RefreshCw size={12} />} disabled={loading} onClick={() => void load()}>
              Refresh
            </Btn>
            {canManage && (
              <Btn size="sm" variant="primary" icon={<Plus size={13} />} onClick={openCreate}>
                New key
              </Btn>
            )}
          </div>
        }
      >
        <div className="space-y-2.5 text-[13px] leading-relaxed text-primary-muted">
          <p>
            Keys authenticate as the admin account that owns them and receive the lower of that account&apos;s live admin role and the key&apos;s declared role.
            Demotions, expiry and revocation apply on the very next request, and complete-access keys only work while their owner is a live owner.
          </p>
          <p>
            The full secret is shown once at creation or rotation; only a SHA-256 hash and a short prefix are stored. Usage is kept as daily counters with normalized paths — never bodies, query strings or IP addresses.
          </p>
          {!canManage && (
            <Notice tone="info">
              You have read-only access to API keys. Creating, rotating or revoking keys requires the <code className="font-mono">apiKeys.manage</code> permission.
            </Notice>
          )}
          {canManage && role !== "owner" && (
            <Notice tone="info">
              As {KEY_ROLE_LABEL[role]} you can mint keys up to your own role and manage only keys owned by your account.
            </Notice>
          )}
        </div>
      </Panel>

      {error && (
        <Notice tone="danger" title="Could not load API keys">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      <Panel
        title={`Keys (${keys.length})`}
        icon={KeyRound}
        hint="Names, prefixes, roles and status — raw secrets are never listed"
        bodyClassName=""
      >
        {loading && keys.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={4} /></div>
        ) : keys.length === 0 ? (
          <EmptyState
            icon={<KeyRound size={18} />}
            label="No admin API keys yet"
            hint={
              canManage
                ? "Create a key to call the admin API programmatically with a scoped or complete-access role."
                : "No keys have been created yet."
            }
            action={
              canManage ? (
                <Btn size="sm" variant="primary" icon={<Plus size={13} />} onClick={openCreate}>
                  Create key
                </Btn>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {keys.map((key) => {
              const canMutate = canManage && key.status !== "revoked" && (role === "owner" || key.ownerUid === user.uid);
              return (
                <div key={key.id} className="flex flex-wrap items-start gap-3 px-3.5 py-3">
                  <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--admin-accent-soft)] text-accent" aria-hidden="true">
                    <KeyRound size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[13px] font-semibold text-primary">{key.name}</p>
                      {key.fullAccess && (
                        <Chip tone="gold">
                          <Crown size={10} /> Complete access
                        </Chip>
                      )}
                      <Chip tone={ROLE_TONE[key.role]}>{KEY_ROLE_LABEL[key.role]}</Chip>
                      <Chip tone={key.status === "active" ? "ok" : key.status === "expired" ? "warn" : "neutral"} dot>
                        {key.status}
                      </Chip>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-primary-muted">
                      <span className="font-mono">{key.prefix}…</span>
                      <span>Owner: {key.ownerUid === user.uid ? "You" : key.ownerUid}</span>
                      <span>Expires: {key.expiresAt ? fmtDateTime(key.expiresAt) : "Never"}</span>
                      <span>Last used: {key.lastUsedAt ? fmtDateTime(key.lastUsedAt) : "Never"}</span>
                      <span>Limits: {fmtNum(key.rateLimitPerMinute)}/min · {fmtNum(key.rateLimitPerDay)}/day</span>
                      <span>Created: {fmtDateTime(key.createdAt)}</span>
                      {key.status === "revoked" && key.revokedAt && (
                        <span>Revoked: {fmtDateTime(key.revokedAt)}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Btn size="xs" variant="secondary" icon={<BarChart3 size={12} />} title="View usage" onClick={() => openUsage(key)}>
                      Usage
                    </Btn>
                    {canMutate && (
                      <Btn
                        size="xs"
                        variant="secondary"
                        icon={<Pencil size={12} />}
                        disabled={busy}
                        title="Edit key settings"
                        onClick={() => openEdit(key)}
                      >
                        Edit
                      </Btn>
                    )}
                    {canMutate && key.status === "active" && (
                      <Btn
                        size="xs"
                        variant="secondary"
                        icon={<RotateCcw size={12} />}
                        disabled={busy}
                        title="Rotate secret"
                        onClick={() => void rotateKey(key)}
                      >
                        Rotate
                      </Btn>
                    )}
                    {canMutate && (
                      <ConfirmButton
                        size="xs"
                        variant="dangerSoft"
                        disabled={busy}
                        icon={<Trash2 size={12} />}
                        onConfirm={() => void revokeKey(key)}
                        confirmTitle="Revoke this API key?"
                        confirmDescription="The key stops authenticating immediately. This cannot be undone."
                        confirmDetails={[
                          { label: "Key", value: key.name },
                          { label: "Prefix", value: `${key.prefix}…` },
                        ]}
                        confirmLabel="Yes, revoke key"
                      >
                        Revoke
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Modal
        open={createOpen}
        onClose={() => { if (!busy) setCreateOpen(false); }}
        title="Create admin API key"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Btn size="sm" variant="secondary" disabled={busy} onClick={() => setCreateOpen(false)}>
              Cancel
            </Btn>
            <Btn size="sm" variant="primary" icon={<Plus size={13} />} disabled={busy} onClick={() => void submitCreate()}>
              {busy ? "Creating…" : "Create key"}
            </Btn>
          </div>
        }
      >
        <div className="space-y-4">
          {formError && <Notice tone="danger">{formError}</Notice>}
          <label className="block space-y-1.5">
            <span className="text-[12px] font-semibold text-primary-muted">Key name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              placeholder="CI deploy bot"
              className={inputCls}
            />
          </label>

          {canFullAccess && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
              <input
                type="checkbox"
                checked={fullAccess}
                onChange={(e) => setFullAccess(e.target.checked)}
                className="mt-0.5 size-4 accent-amber-600"
              />
              <span>
                <span className="block text-[13px] font-semibold text-primary">Complete access (owner)</span>
                <span className="block text-[12px] leading-relaxed text-primary-muted">
                  Owner-level access to every admin surface. The key works only while you remain a live owner and is capped by your live role like any other key.
                </span>
              </span>
            </label>
          )}

          {!(fullAccess && canFullAccess) && (
            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold text-primary-muted">Role</span>
              <select
                value={roleChoice}
                onChange={(e) => setRoleChoice(e.target.value as Exclude<AdminApiKeyRole, "owner">)}
                className={selectCls}
              >
                {availableRoles.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {KEY_ROLE_LABEL[candidate]} — {KEY_ROLE_HINT[candidate]}
                  </option>
                ))}
              </select>
              <span className="block text-[11px] leading-relaxed text-primary-muted">
                Effective role is always the lower of the owner&apos;s live role and this role.
              </span>
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold text-primary-muted">Expiry</span>
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)} className={selectCls}>
                {EXPIRY_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>{choice.label}</option>
                ))}
              </select>
            </label>
            <div className="block space-y-1.5">
              <span className="text-[12px] font-semibold text-primary-muted">Rate limits</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={perMinute}
                  onChange={(e) => setPerMinute(e.target.value)}
                  aria-label="Requests per minute"
                  className={`${inputCls} min-w-0`}
                />
                <span className="text-[12px] text-primary-muted">/ min</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={perDay}
                  onChange={(e) => setPerDay(e.target.value)}
                  aria-label="Requests per day"
                  className={`${inputCls} min-w-0`}
                />
                <span className="text-[12px] text-primary-muted">/ day</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        onClose={() => { if (!busy) setEditTarget(null); }}
        title={editTarget ? `Edit key — ${editTarget.name}` : "Edit API key"}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Btn size="sm" variant="secondary" disabled={busy} onClick={() => setEditTarget(null)}>
              Cancel
            </Btn>
            <Btn size="sm" variant="primary" disabled={busy} onClick={() => void submitEdit()}>
              {busy ? "Saving…" : "Save changes"}
            </Btn>
          </div>
        }
      >
        <div className="space-y-4">
          {editError && <Notice tone="danger">{editError}</Notice>}
          <label className="block space-y-1.5">
            <span className="text-[12px] font-semibold text-primary-muted">Key name</span>
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              maxLength={100}
              className={inputCls}
            />
          </label>
          {canFullAccess && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
              <input
                type="checkbox"
                checked={editFullAccess}
                onChange={(e) => setEditFullAccess(e.target.checked)}
                className="mt-0.5 size-4 accent-amber-600"
              />
              <span>
                <span className="block text-[13px] font-semibold text-primary">Complete access (owner)</span>
                <span className="block text-[12px] leading-relaxed text-primary-muted">
                  Owner-level access across every admin surface while your account remains a live owner.
                </span>
              </span>
            </label>
          )}
          {!(editFullAccess && canFullAccess) && (
            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold text-primary-muted">Role</span>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as Exclude<AdminApiKeyRole, "owner">)}
                className={selectCls}
              >
                {availableRoles.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {KEY_ROLE_LABEL[candidate]} — {KEY_ROLE_HINT[candidate]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[12px] font-semibold text-primary-muted">Expiry</span>
              <select value={editExpiry} onChange={(e) => setEditExpiry(e.target.value)} className={selectCls}>
                <option value="keep">Keep existing expiry</option>
                {EXPIRY_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>{choice.label}</option>
                ))}
              </select>
            </label>
            <div className="block space-y-1.5">
              <span className="text-[12px] font-semibold text-primary-muted">Rate limits</span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={editPerMinute}
                  onChange={(e) => setEditPerMinute(e.target.value)}
                  aria-label="Edit requests per minute"
                  className={`${inputCls} min-w-0`}
                />
                <span className="text-[12px] text-primary-muted">/ min</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={editPerDay}
                  onChange={(e) => setEditPerDay(e.target.value)}
                  aria-label="Edit requests per day"
                  className={`${inputCls} min-w-0`}
                />
                <span className="text-[12px] text-primary-muted">/ day</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(secret)}
        onClose={closeSecret}
        title={secret?.title || "Admin API key"}
        footer={
          <div className="flex justify-end">
            <Btn size="sm" variant="primary" onClick={closeSecret}>Done</Btn>
          </div>
        }
      >
        {secret && (
          <div className="space-y-3">
            <Notice tone="warn" title="Copy this key now">
              This is the only time the full key is shown. Store it in a secure secret manager; it cannot be recovered later.
            </Notice>
            <div className="rounded-lg border border-slate-200 bg-surface-muted p-2.5">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-muted">
                {secret.key.name} · {secret.key.prefix}…
              </p>
              <div className="flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-primary">
                  {secret.rawKey}
                </code>
                <Btn
                  size="xs"
                  variant="secondary"
                  icon={copied ? <Check size={12} /> : <Copy size={12} />}
                  onClick={() => void copySecret()}
                >
                  {copied ? "Copied" : "Copy"}
                </Btn>
              </div>
            </div>
            <p className="text-[12px] leading-relaxed text-primary-muted">
              Send it as <code className="font-mono">Authorization: Bearer …</code> or in the{" "}
              <code className="font-mono">X-API-Key</code> header on any API request. Calls act as{" "}
              <span className="font-medium text-primary">{secret.key.ownerUid}</span> with the{" "}
              <span className="font-medium text-primary">
                {secret.key.fullAccess ? "owner (complete access)" : secret.key.role}
              </span>{" "}
              role.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(usageTarget)}
        onClose={() => setUsageTarget(null)}
        title={usageTarget ? `Usage — ${usageTarget.name}` : "Usage"}
      >
        {usageTarget && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-primary-muted">Window</span>
              {USAGE_DAYS.map((days) => (
                <Btn
                  key={days}
                  size="xs"
                  variant={usageDays === days ? "primary" : "secondary"}
                  onClick={() => {
                    setUsageDays(days);
                    void loadUsage(usageTarget.id, days);
                  }}
                >
                  {days} days
                </Btn>
              ))}
            </div>
            {usageError && <Notice tone="danger">{usageError}</Notice>}
            {usageLoading ? (
              <SkeletonList rows={4} />
            ) : usage ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-slate-200 bg-surface-muted/50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-muted">Requests</p>
                    <p className="mt-1 text-[20px] font-semibold text-primary">{fmtNum(usage.totals.requests)}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-surface-muted/50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-muted">Errors (4xx/5xx)</p>
                    <p className="mt-1 text-[20px] font-semibold text-primary">{fmtNum(usage.totals.errors)}</p>
                  </div>
                </div>
                <p className="text-[12px] leading-relaxed text-primary-muted">
                  Daily aggregates from {usage.fromDate} to {usage.toDate}. Only method, normalized path, status code and counts are stored.
                </p>
                {usage.usage.length === 0 ? (
                  <EmptyState
                    icon={<BarChart3 size={18} />}
                    label="No requests in this window"
                    hint="Usage appears here once this key authenticates API requests."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[520px] text-left text-[12px]">
                      <thead className="border-b border-slate-200 bg-surface-muted/50 text-[11px] uppercase tracking-[0.06em] text-primary-muted">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-semibold">Date</th>
                          <th scope="col" className="px-3 py-2 font-semibold">Request</th>
                          <th scope="col" className="px-3 py-2 font-semibold">Path</th>
                          <th scope="col" className="px-3 py-2 text-center font-semibold">Status</th>
                          <th scope="col" className="px-3 py-2 text-right font-semibold">Count</th>
                        </tr>
                      </thead>
                      <tbody>
                        {usage.usage.map((entry) => (
                          <tr key={`${entry.date}-${entry.method}-${entry.path}-${entry.statusCode}`} className="border-b border-slate-100 last:border-0">
                            <td className="whitespace-nowrap px-3 py-2 text-primary-muted">{entry.date}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-primary">{entry.method}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-primary">{entry.path}</td>
                            <td className="px-3 py-2 text-center">
                              <Chip tone={entry.statusCode >= 500 ? "danger" : entry.statusCode >= 400 ? "warn" : "ok"}>
                                {entry.statusCode}
                              </Chip>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-primary">{fmtNum(entry.requestCount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  );
}
