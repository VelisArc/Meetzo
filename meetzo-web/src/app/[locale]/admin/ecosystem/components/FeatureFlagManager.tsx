"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Edit, Trash2, Plus, Check, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getPlatformFlagHistory, restorePlatformFlag, updateAdminEcosystemFlag } from "@/lib/adminApi";

type FeatureFlag = {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  targeting?: {
    users?: string[];
    cohorts?: string[];
  };
  startDate?: string;
  endDate?: string;
  percentage?: number;
  revision?: number;
  rules?: string;
};

type FeatureFlagManagerProps = {
  initialFlags: FeatureFlag[];
};

function FlagChangeHistory({ flag }: { flag: FeatureFlag }) {
  const client = useQueryClient();
  const [revision, setRevision] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const history = useQuery({ queryKey: ["platform-flag-history", flag.key], queryFn: () => getPlatformFlagHistory(flag.key) });
  const restore = useMutation({
    mutationFn: () => restorePlatformFlag(flag.key, revision!, flag.revision ?? 0, reason.trim()),
    onSuccess: () => {
      setRevision(null);
      setReason("");
      void client.invalidateQueries({ queryKey: ["admin-feature-flags"] });
      void client.invalidateQueries({ queryKey: ["platform-flag-history", flag.key] });
    },
    onError: () => { void client.invalidateQueries({ queryKey: ["admin-feature-flags"] }); },
  });
  return (
    <div className="space-y-3 border-t pt-3 text-sm">
      <p className="font-medium">Change history</p>
      {history.isLoading && <p>Loading history…</p>}
      {history.isError && <p role="alert">Could not load history.</p>}
      {history.data?.changes.length === 0 && <p>No recorded changes yet.</p>}
      {history.data?.changes.map((change) => (
        <div key={change.revision} className="flex flex-wrap items-center gap-2">
          <span>Revision {change.revision} · {new Date(change.created_at).toLocaleString()} · {change.actor_uid}</span>
          {change.reason && <span>{change.reason}</span>}
          {change.revision !== flag.revision && <Button size="sm" variant="outline" onClick={() => setRevision(change.revision)}>Restore</Button>}
          {change.revision === 1 && change.previous_json && <Button size="sm" variant="outline" onClick={() => setRevision(0)}>Restore initial version</Button>}
        </div>
      ))}
      {revision !== null && <div className="flex flex-wrap gap-2">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for restore" maxLength={500} />
        <Button disabled={!reason.trim() || restore.isPending} onClick={() => restore.mutate()}>Restore revision {revision}</Button>
        <Button variant="ghost" onClick={() => setRevision(null)}>Cancel</Button>
      </div>}
      {restore.isError && <p role="alert">{restore.error.message}</p>}
    </div>
  );
}

export function FeatureFlagManager({ initialFlags }: FeatureFlagManagerProps) {
  const safeInitial = Array.isArray(initialFlags) ? initialFlags : [];
  const [flags, setFlags] = useState<FeatureFlag[]>(safeInitial);
  const [newFlag, setNewFlag] = useState({ name: "", key: "", enabled: true });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editRollout, setEditRollout] = useState("100");
  const [editRules, setEditRules] = useState("{}");
  const [editError, setEditError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (Array.isArray(initialFlags)) setFlags(initialFlags);
  }, [initialFlags]);

  const createMutation = useMutation({
    mutationFn: async (flag: Omit<FeatureFlag, "id">) => {
      const res = await updateAdminEcosystemFlag({
        key: flag.key.trim(),
        description: flag.name.trim(),
        enabled: flag.enabled,
        rolloutPercent: flag.percentage ?? 100,
        createOnly: true,
      });
      return { id: res.key, name: flag.name.trim(), key: res.key, enabled: res.enabled, percentage: res.rolloutPercent };
    },
    onSuccess: (created) => {
      setFlags(prev => [...prev.filter(f => f.key !== created.key), created]);
      setNewFlag({ name: "", key: "", enabled: true });
      void queryClient.invalidateQueries({ queryKey: ["admin-feature-flags"] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<FeatureFlag> }) => {
      const target = flags.find((f) => f.id === id || f.key === id);
      const res = await updateAdminEcosystemFlag({
        key: target?.key || id,
        description: updates.name ?? target?.name,
        enabled: updates.enabled ?? target?.enabled ?? true,
        rolloutPercent: updates.percentage ?? target?.percentage ?? 100,
        expectedRevision: target?.revision,
        rules: updates.rules === undefined ? undefined : JSON.parse(updates.rules) as Record<string, unknown>,
      });
      return { ...(target || { id, name: id, key: id }), ...updates, enabled: res.enabled, percentage: res.rolloutPercent };
    },
    onSuccess: (updated) => {
      setFlags(prev => prev.map(f => f.id === updated.id || f.key === updated.key ? updated : f));
      setEditingKey(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-feature-flags"] });
    },
  });

  const disableMutation = useMutation({
    mutationFn: async (flag: FeatureFlag) => {
      await updateAdminEcosystemFlag({
        key: flag.key,
        description: flag.name,
        enabled: false,
        rolloutPercent: 0,
        expectedRevision: flag.revision,
      });
      return flag.id;
    },
    onSuccess: (id) => {
      setFlags(prev => prev.map(f => f.id === id ? { ...f, enabled: false, percentage: 0 } : f));
      setConfirmDeleteId(null);
    },
  });

  const handleCreate = () => {
    if (!newFlag.name.trim() || !newFlag.key.trim()) return;
    createMutation.mutate({
      name: newFlag.name,
      key: newFlag.key,
      enabled: newFlag.enabled,
    });
  };

  const toggleFlag = (flag: FeatureFlag) => {
    updateMutation.mutate({
      id: flag.id,
      updates: { enabled: !flag.enabled },
    });
  };

  return (
    <div className="space-y-4">
      {(createMutation.isError || updateMutation.isError || disableMutation.isError) && (
        <p role="alert" className="text-sm text-rose-600">
          {(createMutation.error || updateMutation.error || disableMutation.error)?.message}
          {" "}<Button size="sm" variant="outline" onClick={() => void queryClient.invalidateQueries({ queryKey: ["admin-feature-flags"] })}>Refresh flags</Button>
        </p>
      )}
      {/* Create New Flag */}
      <Card>
        <CardHeader>
          <CardTitle>Create Feature Flag</CardTitle>
          <CardDescription>Add a new feature flag to the system</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-4">
            <Input
              placeholder="Flag Name"
              value={newFlag.name}
              onChange={e => setNewFlag({ ...newFlag, name: e.target.value })}
            />
            <Input
              placeholder="flag_key"
              value={newFlag.key}
              onChange={e => setNewFlag({ ...newFlag, key: e.target.value })}
            />
            <div className="flex items-center space-x-2">
              <Switch
                checked={newFlag.enabled}
                onCheckedChange={checked => setNewFlag({ ...newFlag, enabled: checked })}
              />
              <label className="text-sm">Enabled</label>
            </div>
            <Button onClick={handleCreate} disabled={createMutation.isPending}>
              <Plus className="h-4 w-4 mr-2" />
              Create
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Existing Flags */}
      <div className="grid gap-4">
        {flags.map((flag) => (
          <Card key={flag.id}>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">{flag.name}</CardTitle>
                <CardDescription className="font-mono text-xs">{flag.key}</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={flag.enabled ? "default" : "secondary"}>
                  {flag.enabled ? `Enabled · ${flag.percentage ?? 100}%` : "Disabled"}
                </Badge>
                <Switch
                  checked={flag.enabled}
                  onCheckedChange={() => toggleFlag(flag)}
                />
                <Button size="sm" variant="outline" onClick={() => setHistoryKey(historyKey === flag.key ? null : flag.key)}>History</Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Edit flag"
                  onClick={() => {
                    setEditingKey(flag.key);
                    setEditDesc(flag.name);
                    setEditRollout(String(flag.percentage ?? 100));
                    setEditRules(flag.rules || "{}");
                    setEditError("");
                  }}
                >
                  <Edit className="h-4 w-4" />
                </Button>
                {confirmDeleteId === flag.id ? (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => disableMutation.mutate(flag)} disabled={disableMutation.isPending}>
                      <Check className="h-4 w-4 text-rose-600" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                      <X className="h-4 w-4" />
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Disable flag"
                    onClick={() => setConfirmDeleteId(flag.id)}
                  >
                    <Trash2 className="h-4 w-4 text-rose-600" />
                  </Button>
                )}
              </div>
            </CardHeader>
            {editingKey === flag.key && (
              <CardContent className="border-t pt-3">
                <label className="mb-2 block text-sm">
                  Rules JSON
                  <textarea className="mt-1 block w-full rounded border p-2 font-mono" value={editRules}
                    onChange={(e) => setEditRules(e.target.value)} maxLength={2000} />
                </label>
                {editError && <p role="alert" className="text-sm text-rose-600">{editError}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="max-w-xs"
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    placeholder="Description"
                  />
                  <Input
                    className="w-28"
                    type="number"
                    min={0}
                    max={100}
                    value={editRollout}
                    onChange={(e) => setEditRollout(e.target.value)}
                    placeholder="Rollout %"
                  />
                  <Button
                    size="sm"
                    onClick={() => {
                      try {
                        const rules: unknown = JSON.parse(editRules);
                        if (!rules || typeof rules !== "object" || Array.isArray(rules)) throw new Error();
                        if (!/^\d+$/.test(editRollout) || Number(editRollout) > 100) {
                          setEditError("Enter a whole rollout percentage from 0 to 100.");
                          return;
                        }
                        setEditError("");
                        updateMutation.mutate({ id: flag.id, updates: { name: editDesc, percentage: Number(editRollout), rules: editRules } });
                      } catch { setEditError("Enter a valid JSON object."); }
                    }}
                    disabled={updateMutation.isPending}
                  >
                    Save
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditingKey(null)}>Cancel</Button>
                </div>
              </CardContent>
            )}
            <CardContent>
              {historyKey === flag.key && <FlagChangeHistory flag={flag} />}
              {flag.targeting && (
                <div className="text-sm text-muted-foreground">
                  <p><strong>Targeting:</strong></p>
                  <ul className="list-disc list-inside text-xs">
                    {flag.targeting.users && (
                      <li>Users: {flag.targeting.users.join(", ")}</li>
                    )}
                    {flag.targeting.cohorts && (
                      <li>Cohorts: {flag.targeting.cohorts.join(", ")}</li>
                    )}
                  </ul>
                </div>
              )}
              {flag.startDate && (
                <p className="text-xs text-muted-foreground">
                  Starts: {new Date(flag.startDate).toLocaleDateString()}
                </p>
              )}
              {flag.endDate && (
                <p className="text-xs text-muted-foreground">
                  Ends: {new Date(flag.endDate).toLocaleDateString()}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
