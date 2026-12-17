"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, IndianRupee, RefreshCw, Search, ShieldCheck, ShieldOff, Users, Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Drawer,
  Btn,
  Chip,
  EmptyState,
  selectCls,
} from "@/components/admin/ui";
import {
  getAdminCreatorLedger,
  getAdminEcosystemCreators,
  updateAdminCreator,
} from "@/lib/adminApi";
import { useAdmin } from "@/components/admin/AdminProvider";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);
const bool = (value: unknown): boolean => value === true || value === 1 || value === "1";

const TIERS = ["none", "rising", "partner", "ambassador", "verified"] as const;

export function CreatorDashboard() {
  const { can, toast } = useAdmin();
  const canManage = can("economy.manage");
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [ledgerUid, setLedgerUid] = useState<string | null>(null);

  const { data: creators = [], isLoading, error, refetch } = useQuery<Row[], Error>({
    queryKey: ["admin-ecosystem-creators"],
    queryFn: async () => {
      const res = await getAdminEcosystemCreators();
      return res.creators || [];
    },
    staleTime: 30_000,
  });

  const { data: ledger, isLoading: ledgerLoading } = useQuery({
    queryKey: ["admin-creator-ledger", ledgerUid],
    queryFn: () => getAdminCreatorLedger(ledgerUid!),
    enabled: Boolean(ledgerUid),
  });

  const updateCreator = useMutation({
    mutationFn: ({ uid, body }: { uid: string; body: { verified?: boolean; isActive?: boolean; verificationTier?: string } }) =>
      updateAdminCreator(uid, body),
    onSuccess: async () => {
      toast("Creator profile updated", "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-creators"] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : "Could not update creator", "danger"),
  });

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return creators;
    return creators.filter((creator) =>
      [creator.displayName, creator.display_name, creator.username, creator.uid, creator.email, creator.category]
        .some((value) => str(value).toLowerCase().includes(needle)),
    );
  }, [creators, search]);

  const totalEarnings = creators.reduce((sum, creator) => sum + num(creator.totalEarnings ?? creator.total_earnings), 0);
  const verifiedCount = creators.filter((c) => bool(c.verified)).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-1"><CardDescription>Creators</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2"><Users className="h-5 w-5 text-primary/50" />{creators.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Verified</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-emerald-600" />{verifiedCount}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Total earnings</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2"><IndianRupee className="h-5 w-5 text-primary/50" />{totalEarnings.toLocaleString()}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Showing</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold">{filtered.length}</CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary/40" />
          <Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search creators by name, email, category, or UID…" />
        </div>
        <Button variant="secondary" onClick={() => void refetch()}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-primary/60">Loading creators…</p>
      ) : error ? (
        <p className="text-sm text-rose-600">{error.message}</p>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-primary/60">No creators found.</CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((creator, index) => {
            const uid = str(creator.uid);
            const verified = bool(creator.verified);
            const active = creator.isActive !== false;
            const tier = str(creator.verificationTier || "none");
            return (
              <Card key={str(creator.id) || uid || index}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">
                      {str(creator.displayName) || str(creator.display_name) || str(creator.username) || "Creator"}
                    </CardTitle>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={verified ? "success" : "secondary"}>
                        {verified ? "verified" : "unverified"}
                      </Badge>
                      {!active && <Badge variant="destructive">suspended</Badge>}
                    </div>
                  </div>
                  <CardDescription className="font-mono text-xs">
                    {uid} · {str(creator.category || "general")} · {num(creator.subscriberCount)} subscribers
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-primary/60">Earnings</span>
                    <span className="font-semibold">₹{num(creator.totalEarnings ?? creator.total_earnings).toLocaleString()}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    {canManage && (
                      <>
                        <select
                          aria-label="Verification tier"
                          className={`${selectCls} h-8 text-xs`}
                          value={tier}
                          disabled={updateCreator.isPending}
                          onChange={(e) => updateCreator.mutate({ uid, body: { verificationTier: e.target.value, verified: e.target.value !== "none" } })}
                        >
                          {TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <Btn
                          size="xs"
                          variant={verified ? "secondary" : "successSoft"}
                          icon={verified ? <ShieldOff size={12} /> : <ShieldCheck size={12} />}
                          disabled={updateCreator.isPending}
                          onClick={() => updateCreator.mutate({ uid, body: { verified: !verified } })}
                        >
                          {verified ? "Unverify" : "Verify"}
                        </Btn>
                        <Btn
                          size="xs"
                          variant={active ? "dangerSoft" : "successSoft"}
                          disabled={updateCreator.isPending}
                          onClick={() => updateCreator.mutate({ uid, body: { isActive: !active } })}
                        >
                          {active ? "Suspend" : "Activate"}
                        </Btn>
                      </>
                    )}
                    <Btn size="xs" variant="outline" icon={<Wallet size={12} />} onClick={() => setLedgerUid(uid)}>
                      Ledger
                    </Btn>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Drawer
        open={Boolean(ledgerUid)}
        onClose={() => setLedgerUid(null)}
        title="Creator Revenue & Subscription Ledger"
        subtitle={ledgerUid ? `UID: ${ledgerUid}` : undefined}
      >
        {ledgerLoading ? (
          <p className="text-sm text-primary-muted">Loading creator ledger…</p>
        ) : !ledger ? (
          <EmptyState icon={<Wallet size={18} />} label="Ledger unavailable" hint="No creator ledger records returned." />
        ) : (
          <div className="space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-primary mb-2">Subscription tiers ({ledger.tiers.length})</h3>
              {ledger.tiers.length === 0 ? (
                <p className="text-xs text-primary-muted">No subscription tiers configured.</p>
              ) : (
                <div className="space-y-2">
                  {ledger.tiers.map((tier) => (
                    <div key={str(tier.id)} className="flex items-center justify-between rounded-lg border p-2.5 text-xs">
                      <span className="font-semibold">{str(tier.name)}</span>
                      <div className="flex items-center gap-2">
                        <Chip tone={bool(tier.is_active) ? "ok" : "neutral"}>{bool(tier.is_active) ? "active" : "paused"}</Chip>
                        <span>₹{num(tier.price_monthly).toLocaleString()} / {str(tier.billing_cycle || "monthly")}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-primary mb-2">Recent revenue entries ({ledger.revenue.length})</h3>
              {ledger.revenue.length === 0 ? (
                <p className="text-xs text-primary-muted">No revenue ledger entries recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {ledger.revenue.map((rev) => (
                    <div key={str(rev.id)} className="flex items-center justify-between rounded-lg border p-2.5 text-xs">
                      <div>
                        <strong className="capitalize">{str(rev.source)}</strong>
                        <p className="text-primary-muted">{str(rev.created_at)}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">Net ₹{num(rev.net_amount).toLocaleString()}</p>
                        <p className="text-primary-muted">Gross ₹{num(rev.amount).toLocaleString()} · Fee ₹{num(rev.platform_fee).toLocaleString()}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-primary mb-2">Recent tips ({ledger.tips.length})</h3>
              {ledger.tips.length === 0 ? (
                <p className="text-xs text-primary-muted">No tips received.</p>
              ) : (
                <div className="space-y-2">
                  {ledger.tips.map((tip) => (
                    <div key={str(tip.id)} className="flex items-center justify-between rounded-lg border p-2.5 text-xs">
                      <div>
                        <strong>{bool(tip.is_anonymous) ? "Anonymous supporter" : str(tip.uid || tip.from_uid)}</strong>
                        {Boolean(tip.message) && <p className="text-primary-muted">{str(tip.message)}</p>}
                      </div>
                      <Chip tone="gold">{str(tip.currency || "₹")} {num(tip.amount ?? num(tip.amount_cents) / 100).toLocaleString()}</Chip>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
