"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical, Loader2, Plus, RefreshCw } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));

async function fetchExperiments(): Promise<Row[]> {
  const response = await fetch("/api/admin/ecosystem/experiments", { credentials: "include" });
  if (!response.ok) throw new Error(`Could not load experiments (${response.status})`);
  const data = await response.json();
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.experiments) ? data.experiments : [];
}

export function ExperimentsManager({ initialExperiments = [] }: { initialExperiments?: Row[] }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [featureKey, setFeatureKey] = useState("");
  const [variants, setVariants] = useState("control:50,treatment:50");

  const { data: experiments = initialExperiments, isLoading, error, refetch } = useQuery<Row[], Error>({
    queryKey: ["admin-ecosystem-experiments"],
    queryFn: fetchExperiments,
    initialData: initialExperiments,
    staleTime: 30_000,
  });

  const createExperiment = useMutation({
    mutationFn: async () => {
      const parsedVariants = variants
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
          const [variantName, weight] = entry.split(":");
          return { name: variantName?.trim() || "variant", weight: Number(weight) || 50 };
        });
      const response = await fetch("/api/admin/ecosystem/experiments", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, featureKey, variants: parsedVariants }),
      });
      if (!response.ok) throw new Error(`Could not create experiment (${response.status})`);
      return response.json();
    },
    onSuccess: async () => {
      setName("");
      setFeatureKey("");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-experiments"] });
    },
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FlaskConical className="h-4 w-4" /> New experiment</CardTitle>
          <CardDescription>Split traffic between variants and measure the outcome against a primary metric.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Experiment name" />
            <Input value={featureKey} onChange={(event) => setFeatureKey(event.target.value)} placeholder="Feature key" />
            <Input value={variants} onChange={(event) => setVariants(event.target.value)} placeholder="control:50,treatment:50" />
          </div>
          <Button
            onClick={() => createExperiment.mutate()}
            disabled={!name.trim() || !featureKey.trim() || createExperiment.isPending}
          >
            {createExperiment.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Create experiment
          </Button>
          {createExperiment.error && (
            <p className="text-sm text-rose-600">{createExperiment.error.message}</p>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-primary/70">All experiments</h3>
        <Button variant="ghost" size="sm" onClick={() => void refetch()}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-primary/60">Loading experiments…</p>
      ) : error ? (
        <p className="text-sm text-rose-600">{error.message}</p>
      ) : experiments.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-primary/60">No experiments yet.</CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {experiments.map((experiment, index) => (
            <Card key={str(experiment.id) || index}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{str(experiment.name) || "Untitled experiment"}</CardTitle>
                  <Badge variant={str(experiment.status) === "running" ? "success" : "secondary"}>
                    {str(experiment.status) || "draft"}
                  </Badge>
                </div>
                <CardDescription className="font-mono text-xs">{str(experiment.featureKey) || str(experiment.feature_key)}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">
                {(Array.isArray(experiment.variants) ? experiment.variants : []).map((variant, variantIndex) => {
                  const row = variant as Row;
                  return (
                    <Badge key={variantIndex} variant="outline">
                      {str(row.name) || `variant ${variantIndex + 1}`} · {str(row.weight) || "50"}%
                    </Badge>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
