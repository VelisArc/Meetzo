"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Edit, Trash2, Plus } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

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
  const [flags, setFlags] = useState<FeatureFlag[]>(initialFlags);
  const [newFlag, setNewFlag] = useState({ name: "", key: "", enabled: true });
  const _queryClient = useQueryClient();

  const createMutation = useMutation({
    mutationFn: async (flag: Omit<FeatureFlag, "id">) => {
      const response = await fetch("/api/admin/ecosystem/feature-flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(flag),
      });
      if (!response.ok) throw new Error("Failed to create flag");
      return response.json();
    },
    onSuccess: (newFlag) => {
      setFlags(prev => [...prev, newFlag]);
      setNewFlag({ name: "", key: "", enabled: true });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<FeatureFlag> }) => {
      const response = await fetch(`/api/admin/ecosystem/feature-flags/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(updates),
      });
      if (!response.ok) throw new Error("Failed to update flag");
      return response.json();
    },
    onSuccess: (updated) => {
      setFlags(prev => prev.map(f => f.id === updated.id ? updated : f));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/admin/ecosystem/feature-flags/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to delete flag");
      return response.json();
    },
    onSuccess: (_, id) => {
      setFlags(prev => prev.filter(f => f.id !== id));
    },
  });

  const handleCreate = () => {
    if (!newFlag.name || !newFlag.key) return;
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

  const handleDelete = (id: string) => {
    if (confirm("Are you sure you want to delete this feature flag?")) {
      deleteMutation.mutate(id);
    }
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
                  {flag.enabled ? "Enabled" : "Disabled"}
                </Badge>
                <Switch
                  checked={flag.enabled}
                  onCheckedChange={() => toggleFlag(flag)}
                />
                <Button variant="ghost" size="sm">
                  <Edit className="h-4 w-4" />
                </Button>
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => handleDelete(flag.id)}
                  disabled={deleteMutation.isPending}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </CardHeader>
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