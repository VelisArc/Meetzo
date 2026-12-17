"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Coins, Loader2, Package, Plus, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Btn, Chip, selectCls } from "@/components/admin/ui";
import { useAdmin } from "@/components/admin/AdminProvider";
import {
  adjustAdminCurrencyBalance,
  createAdminEcosystemCurrency,
  createAdminShopItem,
  getAdminEconomyAnalytics,
  getAdminEcosystemCurrencies,
  getAdminShopItems,
  updateAdminEcosystemCurrency,
  updateAdminShopItem,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);
const bool = (value: unknown): boolean => value === true || value === 1 || value === "1";

export function VirtualEconomyDashboard() {
  const { can, toast } = useAdmin();
  const canManage = can("economy.manage");
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [currencyType, setCurrencyType] = useState<"earned" | "purchased" | "gift">("earned");

  // Balance adjustment state
  const [adjustCurrencyId, setAdjustCurrencyId] = useState("");
  const [adjustUid, setAdjustUid] = useState("");
  const [adjustAmount, setAdjustAmount] = useState("100");
  const [adjustReason, setAdjustReason] = useState("");

  // Shop item form
  const [shopForm, setShopForm] = useState({
    sku: "",
    name: "",
    category: "consumable",
    currencyId: "",
    price: "50",
    inventory: "-1",
  });

  const { data: currencies = [], isLoading, error, refetch } = useQuery<Row[], Error>({
    queryKey: ["admin-ecosystem-currencies"],
    queryFn: async () => {
      const res = await getAdminEcosystemCurrencies();
      return res.currencies || [];
    },
    staleTime: 30_000,
  });

  const { data: economyAnalytics } = useQuery<Row>({
    queryKey: ["admin-economy-analytics"],
    queryFn: () => getAdminEconomyAnalytics(),
    staleTime: 30_000,
  });

  const { data: shopItems = [] } = useQuery<Row[]>({
    queryKey: ["admin-ecosystem-shop-items"],
    queryFn: async () => {
      const res = await getAdminShopItems();
      return res.items || [];
    },
    staleTime: 30_000,
  });

  const createCurrency = useMutation({
    mutationFn: () => createAdminEcosystemCurrency({ name, symbol, type: currencyType }),
    onSuccess: async () => {
      setName("");
      setSymbol("");
      toast("Currency created", "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-currencies"] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : "Could not create currency", "danger"),
  });

  const toggleCurrency = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { isActive?: boolean; convertible?: boolean; transferable?: boolean } }) =>
      updateAdminEcosystemCurrency(id, body),
    onSuccess: async () => {
      toast("Currency settings updated", "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-currencies"] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : "Could not update currency", "danger"),
  });

  const adjustBalance = useMutation({
    mutationFn: () =>
      adjustAdminCurrencyBalance(adjustCurrencyId || str(currencies[0]?.id), {
        uid: adjustUid.trim(),
        amount: Math.trunc(Number(adjustAmount)),
        reason: adjustReason.trim() || "Admin adjustment",
      }),
    onSuccess: async (res) => {
      toast(`Balance adjusted (${res.balanceBefore} → ${res.balanceAfter})`, "ok");
      setAdjustUid("");
      setAdjustReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-currencies"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-economy-analytics"] }),
      ]);
    },
    onError: (err) => toast(err instanceof Error ? err.message : "Balance adjustment failed", "danger"),
  });

  const createItem = useMutation({
    mutationFn: () =>
      createAdminShopItem({
        sku: shopForm.sku.trim(),
        name: shopForm.name.trim(),
        category: shopForm.category,
        currencyId: shopForm.currencyId || str(currencies[0]?.id),
        price: Math.max(1, Math.trunc(Number(shopForm.price) || 1)),
        inventory: Math.trunc(Number(shopForm.inventory)),
      }),
    onSuccess: async () => {
      toast("Shop item created", "ok");
      setShopForm({ sku: "", name: "", category: "consumable", currencyId: "", price: "50", inventory: "-1" });
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-shop-items"] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : "Could not create shop item", "danger"),
  });

  const toggleShopItem = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateAdminShopItem(id, { isActive }),
    onSuccess: async () => {
      toast("Shop item updated", "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-shop-items"] });
    },
  });

  const totalCirculating = currencies.reduce((sum, c) => sum + num(c.circulatingSupply ?? c.circulating_supply), 0);
  const totalHolders = currencies.reduce((sum, c) => sum + num(c.holder_count), 0);

  function submitAdjust(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !adjustUid.trim()) return;
    adjustBalance.mutate();
  }

  function submitShopItem(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !shopForm.sku.trim() || !shopForm.name.trim()) return;
    createItem.mutate();
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-1"><CardDescription>Active currencies</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2"><Coins className="h-5 w-5 text-amber-600" />{currencies.filter((c) => bool(c.is_active)).length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Circulating units</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold">{totalCirculating.toLocaleString()}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Wallet holders</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold">{totalHolders.toLocaleString()}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Recorded volume</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-sky-600" />
            {num(economyAnalytics?.totalTransactions ?? (economyAnalytics?.summary as Row | undefined)?.totalTransactions).toLocaleString()} tx
          </CardContent>
        </Card>
      </div>

      {canManage && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><Coins className="h-4 w-4" /> New currency</CardTitle>
              <CardDescription>Currencies power gifts, creator payouts, and marketplace purchases.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-2">
              <Input className="max-w-[180px]" value={name} onChange={(event) => setName(event.target.value)} placeholder="Currency name" />
              <Input className="max-w-[90px]" value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="Symbol" />
              <select className={selectCls} value={currencyType} onChange={(e) => setCurrencyType(e.target.value as "earned" | "purchased" | "gift")}>
                <option value="earned">Earned</option>
                <option value="purchased">Purchased</option>
                <option value="gift">Gift</option>
              </select>
              <Button onClick={() => createCurrency.mutate()} disabled={!name.trim() || !symbol.trim() || createCurrency.isPending}>
                {createCurrency.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Create
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><SlidersHorizontal className="h-4 w-4" /> Member balance adjustment</CardTitle>
              <CardDescription>Audited credit or debit on a member wallet for support recovery or promotions.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitAdjust} className="grid gap-2 sm:grid-cols-2">
                <select className={selectCls} value={adjustCurrencyId || str(currencies[0]?.id)} onChange={(e) => setAdjustCurrencyId(e.target.value)}>
                  {currencies.map((c) => <option key={str(c.id)} value={str(c.id)}>{str(c.name)} ({str(c.symbol)})</option>)}
                </select>
                <Input required value={adjustUid} onChange={(e) => setAdjustUid(e.target.value)} placeholder="Member UID…" />
                <Input required type="number" value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} placeholder="Delta (+/-)" />
                <Input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="Audit reason…" />
                <Button type="submit" className="sm:col-span-2" disabled={adjustBalance.isPending || currencies.length === 0}>
                  Apply balance adjustment
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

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
          {currencies.map((currency, index) => {
            const id = str(currency.id);
            const isActive = bool(currency.is_active);
            const convertible = bool(currency.convertible);
            const transferable = bool(currency.transferable);
            return (
              <Card key={id || index}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{str(currency.name) || "Currency"}</CardTitle>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary">{str(currency.symbol) || "¤"}</Badge>
                      <Chip tone={isActive ? "ok" : "neutral"}>{isActive ? "active" : "paused"}</Chip>
                    </div>
                  </div>
                  <CardDescription>Total supply: {num(currency.totalSupply ?? currency.total_supply).toLocaleString()}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-primary/60">
                  <div className="flex justify-between">
                    <span>In circulation</span>
                    <strong className="text-primary">{num(currency.circulatingSupply ?? currency.circulating_supply).toLocaleString()}</strong>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-1.5 border-t pt-2.5">
                      <Btn size="xs" variant={isActive ? "dangerSoft" : "successSoft"} onClick={() => toggleCurrency.mutate({ id, body: { isActive: !isActive } })}>
                        {isActive ? "Pause" : "Activate"}
                      </Btn>
                      <Btn size="xs" variant="outline" onClick={() => toggleCurrency.mutate({ id, body: { convertible: !convertible } })}>
                        {convertible ? "Convertible" : "Locked"}
                      </Btn>
                      <Btn size="xs" variant="outline" onClick={() => toggleCurrency.mutate({ id, body: { transferable: !transferable } })}>
                        {transferable ? "Transferable" : "Non-transfer"}
                      </Btn>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Package className="h-4 w-4" /> Virtual shop catalog ({shopItems.length})</CardTitle>
          <CardDescription>Manage consumables, boosts, and gifts purchasable with virtual currencies.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManage && (
            <form onSubmit={submitShopItem} className="grid gap-2 sm:grid-cols-6">
              <Input required value={shopForm.sku} onChange={(e) => setShopForm((p) => ({ ...p, sku: e.target.value }))} placeholder="sku_key" />
              <Input required value={shopForm.name} onChange={(e) => setShopForm((p) => ({ ...p, name: e.target.value }))} placeholder="Item name" />
              <select className={selectCls} value={shopForm.category} onChange={(e) => setShopForm((p) => ({ ...p, category: e.target.value }))}>
                <option value="consumable">Consumable</option>
                <option value="boost">Boost</option>
                <option value="gift">Gift</option>
                <option value="badge">Badge</option>
                <option value="cosmetic">Cosmetic</option>
              </select>
              <select className={selectCls} value={shopForm.currencyId || str(currencies[0]?.id)} onChange={(e) => setShopForm((p) => ({ ...p, currencyId: e.target.value }))}>
                {currencies.map((c) => <option key={str(c.id)} value={str(c.id)}>{str(c.code || c.name)}</option>)}
              </select>
              <Input type="number" min={1} required value={shopForm.price} onChange={(e) => setShopForm((p) => ({ ...p, price: e.target.value }))} placeholder="Price" />
              <Button type="submit" disabled={createItem.isPending || currencies.length === 0}>Add item</Button>
            </form>
          )}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shopItems.map((item) => {
              const id = str(item.id);
              const active = bool(item.is_active);
              return (
                <div key={id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-xs">
                  <div>
                    <p className="font-semibold text-primary">{str(item.name)}</p>
                    <p className="text-primary-muted">{str(item.sku)} · {num(item.price)} {str(item.currency_symbol || item.currency_code)}</p>
                  </div>
                  {canManage && (
                    <Btn size="xs" variant={active ? "secondary" : "successSoft"} onClick={() => toggleShopItem.mutate({ id, isActive: !active })}>
                      {active ? "Active" : "Paused"}
                    </Btn>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
