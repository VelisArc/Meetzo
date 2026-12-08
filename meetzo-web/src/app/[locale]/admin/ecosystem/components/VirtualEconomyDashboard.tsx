"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, Loader2, Plus, RefreshCw } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

async function fetchCurrencies(): Promise<Row[]> {
  const response = await fetch("/api/admin/ecosystem/currencies", { credentials: "include" });
  if (!response.ok) throw new Error(`Could not load currencies (${response.status})`);
  const data = await response.json();
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.currencies) ? data.currencies : [];
}

export function VirtualEconomyDashboard() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");

  const { data: currencies = [], isLoading, error, refetch } = useQuery<Row[], Error>({
    queryKey: ["admin-ecosystem-currencies"],
    queryFn: fetchCurrencies,
    staleTime: 30_000,
  });

  const createCurrency = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/admin/ecosystem/currencies", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, symbol, type: "virtual" }),
      });
      if (!response.ok) throw new Error(`Could not create currency (${response.status})`);
      return response.json();
    },
    onSuccess: async () => {
      setName("");
      setSymbol("");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-currencies"] });
    },
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Coins className="h-4 w-4" /> New currency</CardTitle>
          <CardDescription>Currencies power gifts, creator payouts and marketplace purchases.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <Input className="max-w-[220px]" value={name} onChange={(event) => setName(event.target.value)} placeholder="Currency name" />
          <Input className="max-w-[120px]" value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="Symbol" />
          <Button onClick={() => createCurrency.mutate()} disabled={!name.trim() || createCurrency.isPending}>
            {createCurrency.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Create
          </Button>
          {createCurrency.error && <p className="text-sm text-rose-600">{createCurrency.error.message}</p>}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-primary/70">Currencies</h3>
        <Button variant="ghost" size="sm" onClick={() => void refetch()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-primary/60">Loading currencies…</p>
      ) : error ? (
        <p className="text-sm text-rose-600">{error.message}</p>
      ) : currencies.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-primary/60">No currencies configured yet.</CardContent></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {currencies.map((currency, index) => (
            <Card key={str(currency.id) || index}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{str(currency.name) || "Currency"}</CardTitle>
                  <Badge variant="secondary">{str(currency.symbol) || "¤"}</Badge>
                </div>
                <CardDescription>Total supply: {num(currency.totalSupply ?? currency.total_supply).toLocaleString()}</CardDescription>
              </CardHeader>
              <CardContent className="text-sm text-primary/60">
                In circulation: {num(currency.circulatingSupply ?? currency.circulating_supply).toLocaleString()}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
