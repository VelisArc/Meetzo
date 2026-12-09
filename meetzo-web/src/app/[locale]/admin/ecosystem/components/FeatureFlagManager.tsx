"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Edit, Trash2, Plus, Check, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateAdminEcosystemFlag } from "@/lib/adminApi";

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
};

type FeatureFlagManagerProps = {
  initialFlags: FeatureFlag[];
};

export function FeatureFlagManager({ initialFlags }: FeatureFlagManagerProps) {
  const safeInitial = Array.isArray(initialFlags) ? initialFlags : [];
  const [flags, setFlags] = useState<FeatureFlag[]>(safeInitial);
  const [newFlag, setNewFlag] = useState({ name: "", key: "", enabled: true });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState("");
  const [editRollout, setEditRollout] = useState("100");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Edit flag"
                  onClick={() => {
                    setEditingKey(flag.key);
                    setEditDesc(flag.name);
                    setEditRollout(String(flag.percentage ?? 100));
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
                    onClick={() => updateMutation.mutate({
                      id: flag.id,
                      updates: { name: editDesc, percentage: Math.min(100, Math.max(0, Number(editRollout) || 0)) },
                    })}
                    disabled={updateMutation.isPending}
                  >
                    Save
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditingKey(null)}>Cancel</Button>
                </div>
              </CardContent>
            )}
            <CardContent>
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