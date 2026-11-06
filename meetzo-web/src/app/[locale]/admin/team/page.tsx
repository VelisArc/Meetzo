"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Crown, KeyRound, Save, Shield, UserPlus, Users } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import {
  getAdminPermissions,
  getAdminTeam,
  getAdminUsers,
  removeAdminTeamMember,
  saveAdminPermissions,
  saveAdminTeamMember,
  type PermissionsPayload,
} from "@/lib/adminApi";
import { ROLE_DESCRIPTION, ROLE_LABEL, type AdminTeamMember, type AdminRole } from "@/components/admin/types";
import {
  Avatar,
  Btn,
  Chip,
  ConfirmButton,
  EmptyState,
  Notice,
  Panel,
  SkeletonList,
  inputCls,
  selectCls,
} from "@/components/admin/ui";

const EDITABLE_ROLES: Array<Exclude<AdminRole, "owner">> = ["admin", "manager", "viewer"];

export default function TeamPage() {
  const { can, toast, refreshSettings, user } = useAdmin();
  const confirm = useConfirmAction();
  const [team, setTeam] = useState<{ owners: string[]; members: AdminTeamMember[] } | null>(null);
  const [matrix, setMatrix] = useState<PermissionsPayload | null>(null);
  const [draft, setDraft] = useState<Record<string, Record<string, boolean>>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "manager" | "viewer">("manager");
  const [grantError, setGrantError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [teamData, permissions] = await Promise.all([getAdminTeam(), getAdminPermissions().catch(() => null)]);
      setTeam(teamData);
      if (permissions) {
        setMatrix(permissions);
        setDraft(permissions.matrix);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the team");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const dirty = useMemo(() => {
    if (!matrix) return false;
    return EDITABLE_ROLES.some((role) =>
      Object.keys(matrix.matrix[role] || {}).some(
        (permission) => draft[role]?.[permission] !== matrix.matrix[role]?.[permission],
      ),
    );
  }, [matrix, draft]);

  const togglePermission = (role: Exclude<AdminRole, "owner">, permission: string) => {
    if (!can("permissions.manage")) return;
    setDraft((current) => ({
      ...current,
      [role]: { ...(current[role] || {}), [permission]: !current[role]?.[permission] },
    }));
  };

  const saveMatrix = async () => {
    const changed = EDITABLE_ROLES.reduce(
      (total, role) =>
        total + Object.keys(matrix?.matrix[role] || {}).filter((permission) => draft[role]?.[permission] !== matrix?.matrix[role]?.[permission]).length,
      0,
    );
    const ok = await confirm({
      title: "Save the permission matrix?",
      description: "Every role's permissions are replaced with the values currently on screen.",
      details: [
        { label: "Changed", value: `${changed} permission${changed === 1 ? "" : "s"}` },
        { label: "Roles", value: EDITABLE_ROLES.map((role) => ROLE_LABEL[role]).join(", ") },
      ],
      confirmLabel: "Yes, save matrix",
      tone: "warn",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await saveAdminPermissions({ matrix: draft });
      toast("Permission matrix saved", "ok");
      await load();
      await refreshSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the matrix", "danger");
    } finally {
      setBusy(false);
    }
  };

  const addMember = async () => {
    const query = input.trim();
    if (!query || busy) return;
    setGrantError(null);
    let uid = query;
    let email: string | undefined;
    if (query.includes("@")) {
      try {
        const found = await getAdminUsers({ q: query, limit: 5 });
        const match = found.rows.find((row) => (row.email || "").toLowerCase() === query.toLowerCase());
        if (!match) {
          setGrantError("No Meetzo account uses this email yet. The person must sign up first, or paste their UID.");
          return;
        }
        uid = match.uid;
        email = match.email || undefined;
      } catch (err) {
        setGrantError(err instanceof Error ? err.message : "Could not look up that email");
        return;
      }
    }
    const ok = await confirm({
      title: `Grant ${ROLE_LABEL[newRole]} access?`,
      description: "The account can open the console immediately after this change.",
      details: [
        { label: "Member", value: email || uid },
        { label: "Role", value: ROLE_LABEL[newRole] },
      ],
      confirmLabel: "Yes, grant access",
      tone: newRole === "admin" ? "warn" : "primary",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await saveAdminTeamMember(uid, newRole, email);
      setInput("");
      toast(`Access granted as ${newRole}`, "ok");
      await load();
    } catch (err) {
      setGrantError(err instanceof Error ? err.message : "Could not grant access");
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (uid: string, role: "admin" | "manager" | "viewer") => {
    const member = team?.members.find((entry) => entry.uid === uid);
    const ok = await confirm({
      title: "Change this member's role?",
      description: "The new permissions apply the next time the member opens the console.",
      details: [
        { label: "Member", value: member?.email || uid },
        { label: "From", value: member ? ROLE_LABEL[member.role] : "—" },
        { label: "To", value: ROLE_LABEL[role] },
      ],
      confirmLabel: "Yes, change role",
      tone: role === "admin" ? "warn" : "primary",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await saveAdminTeamMember(uid, role);
      toast("Role updated", "ok");
      await load();
      await refreshSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update the role", "danger");
    } finally {
      setBusy(false);
    }
  };

  const removeMember = async (uid: string) => {
    setBusy(true);
    try {
      await removeAdminTeamMember(uid);
      toast("Access removed", "ok");
      await load();
      await refreshSettings();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not remove access", "danger");
    } finally {
      setBusy(false);
    }
  };

  const groups = useMemo(() => {
    if (!matrix) return [];
    const byGroup = new Map<string, PermissionsPayload["definitions"]>();
    for (const definition of matrix.definitions) {
      const list = byGroup.get(definition.group) || [];
      list.push(definition);
      byGroup.set(definition.group, list);
    }
    return Array.from(byGroup.entries());
  }, [matrix]);

  const canManage = can("team.manage");
  const canEditMatrix = can("permissions.manage");

  return (
    <div className="space-y-5">
      <Panel title="Access levels" icon={Shield} hint="What each role can do by default">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {(["owner", "admin", "manager", "viewer"] as AdminRole[]).map((role) => (
            <div key={role} className="rounded-lg border border-black/[0.06] bg-surface-muted/50 p-3">
              <Chip tone={role === "owner" ? "gold" : role === "admin" ? "info" : role === "manager" ? "violet" : "neutral"}>
                {ROLE_LABEL[role]}
              </Chip>
              <p className="mt-2 text-[12px] leading-relaxed text-primary-muted">{ROLE_DESCRIPTION[role]}</p>
            </div>
          ))}
        </div>
      </Panel>

      {error && <Notice tone="danger" title="Could not load the team">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>}

      <Panel
        title={`Team members (${(team?.owners.length ?? 0) + (team?.members.length ?? 0)})`}
        icon={Users}
        hint="Owner rows come from ADMIN_UIDS and cannot be removed here"
        bodyClassName=""
        action={<Btn size="xs" variant="secondary" onClick={() => void load()}>Refresh</Btn>}
      >
        {loading && !team ? (
          <div className="p-3.5"><SkeletonList rows={3} /></div>
        ) : (
          <div className="divide-y divide-black/[0.04]">
            {(team?.owners ?? []).map((uid) => (
              <div key={uid} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                <Avatar size="sm" name="Owner" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-primary">{uid === user.uid ? "You" : "Owner"}</p>
                  <p className="truncate font-mono text-[12px] text-primary-muted">{uid}</p>
                </div>
                <Chip tone="gold" dot><Crown size={10} /> owner</Chip>
                <span className="text-[12px] text-primary/40">Environment-configured</span>
              </div>
            ))}
            {(team?.members ?? []).map((member) => (
              <div key={member.uid} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                <Avatar size="sm" name={member.email || member.uid} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-primary">
                    {member.email || member.uid}{member.uid === user.uid ? " (you)" : ""}
                  </p>
                  <p className="truncate font-mono text-[12px] text-primary-muted">{member.uid}</p>
                </div>
                <select
                  value={member.role}
                  disabled={busy || !canManage}
                  onChange={(e) => {
                    const next = e.target.value as "admin" | "manager" | "viewer";
                    e.target.value = member.role;
                    void changeRole(member.uid, next);
                  }}
                  className={selectCls}
                  aria-label={`Role for ${member.uid}`}
                >
                  <option value="admin">Admin</option>
                  <option value="manager">Manager</option>
                  <option value="viewer">Viewer</option>
                </select>
                {canManage && (
                  <ConfirmButton
                    size="xs"
                    variant="dangerSoft"
                    disabled={busy}
                    onConfirm={() => void removeMember(member.uid)}
                    confirmTitle="Remove console access?"
                    confirmDescription="The member loses access immediately. Their Meetzo account stays untouched."
                    confirmDetails={[
                      { label: "Member", value: member.email || member.uid },
                      { label: "Role", value: ROLE_LABEL[member.role] },
                    ]}
                    confirmLabel="Yes, remove access"
                  >
                    Remove
                  </ConfirmButton>
                )}
              </div>
            ))}
            {(team?.members.length ?? 0) === 0 && (
              <p className="px-3.5 py-6 text-center text-[13px] text-primary-muted">No additional team members yet.</p>
            )}
          </div>
        )}
      </Panel>

      {canManage && (
        <Panel title="Grant access" icon={UserPlus} hint="The person signs in with this account and opens /admin">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void addMember(); }}
              placeholder="User UID or account email"
              className={`${inputCls} min-w-[220px] flex-1`}
            />
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as typeof newRole)} className={selectCls} aria-label="New role">
              <option value="manager">Manager — moderation</option>
              <option value="admin">Admin — full console</option>
              <option value="viewer">Viewer — read-only</option>
            </select>
            <Btn size="md" variant="primary" icon={<UserPlus size={13} />} disabled={busy || !input.trim()} onClick={() => void addMember()}>
              Grant access
            </Btn>
          </div>
          {grantError && <Notice tone="danger" className="mt-2">{grantError}</Notice>}
        </Panel>
      )}

      <Panel
        title="Permission matrix"
        icon={KeyRound}
        hint={canEditMatrix ? "Changes apply immediately on the server" : "Only owners and admins can edit"}
        action={
          canEditMatrix ? (
            <div className="flex items-center gap-1.5">
              {dirty && <Chip tone="warn" dot>unsaved</Chip>}
              <Btn size="sm" variant="primary" icon={<Save size={12} />} disabled={!dirty || busy} onClick={() => void saveMatrix()}>
                Save matrix
              </Btn>
            </div>
          ) : undefined
        }
        bodyClassName="p-0"
      >
        {!matrix ? (
          <div className="p-3.5"><SkeletonList rows={6} /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-black/[0.07] bg-surface-muted/50">
                  <th scope="col" className="whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-muted">Permission</th>
                  {EDITABLE_ROLES.map((role) => (
                    <th key={role} scope="col" className="w-[110px] whitespace-nowrap px-4 py-2.5 text-center text-[11px] font-semibold uppercase tracking-[0.06em] text-primary-muted">{ROLE_LABEL[role]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map(([group, definitions]) => (
                  <Fragment key={group}>
                    <tr className="border-b border-black/[0.04] bg-surface-muted/40">
                      <td colSpan={EDITABLE_ROLES.length + 1} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary/45">{group}</td>
                    </tr>
                    {definitions.map((definition) => (
                      <tr key={definition.key} className="border-b border-black/[0.04] align-middle transition-colors last:border-0 hover:bg-black/[0.025]">
                        <td className="px-4 py-2.5">
                          <p className="text-[13px] font-medium text-primary">{definition.label}</p>
                          <p className="font-mono text-[11px] text-primary/35">{definition.key}</p>
                        </td>
                        {EDITABLE_ROLES.map((role) => {
                          const checked = draft[role]?.[definition.key] === true;
                          return (
                            <td key={role} className="px-4 py-2.5 text-center">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={checked}
                                disabled={!canEditMatrix}
                                aria-label={`${ROLE_LABEL[role]}: ${definition.label}`}
                                onClick={() => togglePermission(role, definition.key)}
                                className={`relative h-5 w-9 rounded-full border transition-colors disabled:opacity-50 ${checked ? "border-emerald-600 bg-emerald-600" : "border-black/15 bg-black/[0.08]"}`}
                              >
                                <span className={`absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow-sm transition-[left] ${checked ? "left-[18px]" : "left-[3px]"}`} />
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
