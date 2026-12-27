"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Clock, Eye, ShieldCheck, X } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { VerificationPhoto } from "@/components/VerificationPhoto";
import { getAdminUsers, updateAdminUser } from "@/lib/adminApi";
import type { UserProfile } from "@/types/profile";
import {
  Avatar,
  Btn,
  Chip,
  ConfirmButton,
  EmptyState,
  Notice,
  Panel,
  SkeletonList,
  StatTile,
  fmtDateTime,
} from "@/components/admin/ui";

export default function VerificationsPage() {
  const { can, toast, refreshOverview, overview } = useAdmin();
  const [pending, setPending] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [drawerUid, setDrawerUid] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminUsers({ status: "pending", limit: 100, sort: "oldest" });
      setPending(data.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load verification requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const decide = async (uid: string, status: "verified" | "rejected") => {
    setBusy(uid);
    try {
      await updateAdminUser(uid, { verified: status });
      setPending((current) => current.filter((row) => row.uid !== uid));
      toast(status === "verified" ? "Verification approved" : "Verification rejected", "ok");
      void refreshOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update verification", "danger");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Waiting" value={pending.length} icon={ShieldCheck} tone={pending.length > 0 ? "warn" : "ok"} hint="selfies to review" />
        <StatTile label="Verified members" value={overview?.stats.verified ?? "—"} icon={Check} tone="info" hint="lifetime approvals" />
        <StatTile label="Pending total" value={overview?.stats.pendingVerifications ?? pending.length} icon={Clock} tone="violet" hint="server-wide queue" />
        <StatTile label="Banned" value={overview?.stats.banned ?? "—"} icon={X} tone="danger" hint="accounts removed" />
      </div>

      {error && <Notice tone="danger" title="Queue unavailable">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>}

      <Panel
        title="Verification queue"
        icon={ShieldCheck}
        hint={loading ? "Loading…" : pending.length === 0 ? "Nothing waiting" : `${pending.length} waiting for a decision`}
        tone={pending.length > 0 ? "warn" : "ok"}
        action={<Btn size="xs" variant="secondary" onClick={() => void load()}>Refresh</Btn>}
        bodyClassName="p-0"
      >
        {loading && pending.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={4} /></div>
        ) : pending.length === 0 ? (
          <div className="p-3.5"><EmptyState icon={<ShieldCheck size={20} />} label="Every verification is handled" hint="New identity checks will land here automatically." /></div>
        ) : (
          pending.map((profile) => (
            <div key={profile.uid} className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 transition-colors last:border-0 hover:bg-slate-50 sm:flex-row sm:items-center">
              <div className="flex shrink-0 items-center gap-2.5">
                {profile.verifiedPhotoUrl ? <VerificationPhoto src={profile.verifiedPhotoUrl} className="h-12 w-12 rounded-full object-cover" /> :
                  <Avatar size="lg" src={profile.photos?.[0]} name={profile.fullName} ring />}
                <div className="sm:hidden">
                  <p className="text-[13px] font-semibold text-primary">{profile.fullName || "Unnamed"}</p>
                  <p className="text-[12px] text-primary-muted">{profile.email || profile.uid}</p>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="hidden flex-wrap items-center gap-2 sm:flex">
                  <p className="truncate text-[13px] font-semibold text-primary">{profile.fullName || "Unnamed"}</p>
                  <Chip tone="info" dot>pending</Chip>
                  {profile.age != null && <Chip tone="neutral">{profile.age} yrs</Chip>}
                  {profile.gender && <Chip tone="neutral">{profile.gender}</Chip>}
                </div>
                <p className="truncate text-[12px] text-primary-muted">{profile.email || profile.uid}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-primary-muted">
                  <Clock size={10} className="text-slate-300" />
                  Requested {fmtDateTime(profile.updatedAt)}
                  {profile.verifiedPhotoUrl && <Chip tone="warn">selfie attached</Chip>}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Btn size="sm" variant="ghost" icon={<Eye size={12} />} onClick={() => setDrawerUid(profile.uid)}>Review</Btn>
                {can("verifications.manage") && (
                  <>
                    <ConfirmButton
                      variant="successSoft"
                      icon={<Check size={12} />}
                      disabled={busy === profile.uid}
                      onConfirm={() => void decide(profile.uid, "verified")}
                      confirmTitle="Approve this verification?"
                      confirmDescription="The verified badge is granted and the member is notified by email."
                      confirmDetails={[
                        { label: "Member", value: profile.fullName || profile.uid },
                        { label: "Selfie", value: profile.verifiedPhotoUrl ? "attached and reviewed" : "not attached" },
                      ]}
                      confirmLabel="Yes, approve"
                    >
                      Approve
                    </ConfirmButton>
                    <ConfirmButton
                      variant="dangerSoft"
                      icon={<X size={12} />}
                      disabled={busy === profile.uid}
                      onConfirm={() => void decide(profile.uid, "rejected")}
                      confirmTitle="Reject this verification?"
                      confirmDescription="The member is asked to retake the selfie in better light."
                      confirmDetails={[
                        { label: "Member", value: profile.fullName || profile.uid },
                      ]}
                      confirmLabel="Yes, reject"
                    >
                      Reject
                    </ConfirmButton>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </Panel>

      <Notice tone="info" title="How the queue works">
        Requested selfies are compared against the member&apos;s profile photos. Approving adds the verified badge and unlocks the verification
        email template; rejecting asks the member to retake the photo in better light.
      </Notice>

      <UserDrawer
        uid={drawerUid}
        onClose={() => setDrawerUid(null)}
        canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")}
        onChanged={() => { void load(); void refreshOverview(); }}
      />
    </div>
  );
}
