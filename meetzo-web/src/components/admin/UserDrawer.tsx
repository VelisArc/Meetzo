"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Check, CheckCircle2, X } from "lucide-react";
import { getAdminUserDetail, updateAdminUser } from "@/lib/adminApi";
import type { AdminUserDetail } from "@/lib/database";
import { formatProfileLocation } from "@/lib/profileLocation";
import { genderLabels, lookingForLabels } from "@/types/profile";
import {
  Chip,
  ConfirmButton,
  CopyButton,
  Drawer,
  Field,
  Notice,
  Panel,
  SkeletonList,
  StatusChip,
  fmtDateTime,
  fmtMoney,
} from "./ui";

export function UserDrawer({
  uid,
  onClose,
  canModerate,
  canVerify,
  onChanged,
}: {
  uid: string | null;
  onClose: () => void;
  canModerate: boolean;
  canVerify?: boolean;
  onChanged?: () => void;
}) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await getAdminUserDetail(target));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this profile");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!uid) {
      setDetail(null);
      return;
    }
    void load(uid);
  }, [uid, load]);

  const profile = detail?.profile;
  const banned = profile?.moderationStatus === "banned";

  const act = async (body: { moderationStatus?: string; verified?: string }) => {
    if (!uid) return;
    setBusy(true);
    setError(null);
    try {
      await updateAdminUser(uid, body);
      await load(uid);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The action failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={Boolean(uid)}
      onClose={onClose}
      width="max-w-3xl"
      title={profile?.fullName || "Member profile"}
      subtitle={
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono">{uid}</span>
          {profile && (
            <>
              <Chip tone={profile.planTier !== "free" ? "gold" : "neutral"}>{profile.planTier}</Chip>
              <Chip tone={profile.verified === "verified" ? "info" : "neutral"} dot>{profile.verified}</Chip>
              <Chip tone={banned ? "danger" : profile.moderationStatus === "warned" ? "warn" : "ok"} dot>{profile.moderationStatus}</Chip>
            </>
          )}
        </div>
      }
      header={
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {profile && canModerate && (
            <ConfirmButton
              variant={banned ? "successSoft" : "dangerSoft"}
              icon={<Ban size={11} />}
              disabled={busy}
              onConfirm={() => void act({ moderationStatus: banned ? "clear" : "banned" })}
              confirmTitle={banned ? "Unban this account?" : "Ban this account?"}
              confirmDescription={banned ? "The member regains access immediately." : "The member is signed out and blocked until unbanned."}
              confirmDetails={[{ label: "Member", value: profile.fullName || profile.uid }]}
            >
              {banned ? "Unban account" : "Ban account"}
            </ConfirmButton>
          )}
          {profile && (canVerify ?? canModerate) && (
            <>
              <ConfirmButton
                variant="successSoft"
                icon={<Check size={11} />}
                disabled={busy}
                onConfirm={() => void act({ verified: "verified" })}
                confirmTitle="Approve this member's verification?"
                confirmDescription="The verified badge is granted immediately."
                confirmDetails={[{ label: "Member", value: profile.fullName || profile.uid }]}
                confirmLabel="Yes, approve"
              >
                Approve verification
              </ConfirmButton>
              <ConfirmButton
                variant="dangerSoft"
                icon={<X size={11} />}
                disabled={busy}
                onConfirm={() => void act({ verified: "rejected" })}
                confirmTitle="Reject this member's verification?"
                confirmDescription="The member is asked to retake the selfie."
                confirmDetails={[{ label: "Member", value: profile.fullName || profile.uid }]}
                confirmLabel="Yes, reject"
              >
                Reject verification
              </ConfirmButton>
            </>
          )}
          {uid && <CopyButton value={uid} label="Copy UID" />}
          {profile?.email && (
            <a
              href={`mailto:${profile.email}`}
              className="inline-flex items-center gap-1.5 border border-slate-200 bg-surface px-2 py-1 text-[12px] font-semibold text-primary hover:border-slate-400"
            >
              Email member
            </a>
          )}
        </div>
      }
    >
      {error && <Notice tone="danger" className="mb-3">{error}</Notice>}
      {loading && !detail ? (
        <SkeletonList rows={4} />
      ) : !profile ? (
        <p className="py-10 text-center text-[13px] text-rose-600">Profile not found.</p>
      ) : (
        <div className="space-y-5">
          {(profile.photos?.length || profile.verifiedPhotoUrl) ? (
            <div className="flex gap-2 overflow-x-auto pb-0.5">
              {(profile.photos || []).map((src, index) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={index} src={src} alt={`Photo ${index + 1}`} className="h-16 w-16 shrink-0 rounded-full border border-slate-200 bg-surface-muted object-cover" />
              ))}
              {profile.verifiedPhotoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.verifiedPhotoUrl} alt="Verification selfie" className="h-16 w-16 shrink-0 rounded-full border-2 border-sky-500/40 bg-surface-muted object-cover" />
              )}
            </div>
          ) : null}

          {detail?.stats && (
            <Panel title="Activity" bodyClassName="p-3">
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {[
                  ["Swipes", detail.stats.swipesGiven],
                  ["Likes", detail.stats.likesReceived],
                  ["Views", detail.stats.viewsReceived],
                  ["Matches", detail.stats.matches],
                  ["Messages", detail.stats.messagesSent],
                  ["Logins", detail.stats.logins],
                  ["Reports", detail.stats.reportsAgainst],
                  ["Payments", detail.stats.paymentsCount],
                  ["Appeals", detail.stats.appealsCount],
                  ["Feedback", detail.stats.feedbackCount],
                  ["Compliments", detail.stats.compliments],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg border border-slate-200/70 bg-surface-muted/60 px-1.5 py-2 text-center">
                    <p className="text-[14px] font-semibold leading-none tabular-nums text-primary">{String(value)}</p>
                    <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-primary-muted">{label}</p>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <Panel title="Profile" bodyClassName="px-3.5 py-1">
            <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
              <Field label="UID" value={<span className="font-mono text-[13px]">{profile.uid}</span>} />
              <Field label="Email" value={profile.email} />
              <Field label="Age" value={profile.age != null ? String(profile.age) : null} />
              <Field label="Gender" value={profile.gender ? genderLabels[profile.gender] : null} />
              <Field label="Looking for" value={profile.lookingFor ? lookingForLabels[profile.lookingFor] : null} />
              {/* An unanswered range must read as unanswered. This used to
                  print "18 — 60" for a member who never set either bound,
                  because the table default was invented on their behalf. */}
              <Field
                label="Age range"
                value={
                  profile.ageMin != null || profile.ageMax != null
                    ? `${profile.ageMin ?? "—"} — ${profile.ageMax ?? "—"}`
                    : null
                }
              />
              <Field label="Location" value={formatProfileLocation(profile)} />
              <Field label="Occupation" value={profile.occupation} />
              <Field label="Education" value={profile.education} />
              <Field label="Height" value={profile.height != null ? `${profile.height} cm` : null} />
              <Field label="Bio" value={profile.bio} />
              <Field label="Interests" value={(profile.interests || []).slice(0, 8).join(", ")} />
              <Field label="Languages" value={(profile.languages || []).join(", ")} />
              <Field label="Plan" value={profile.planTier} />
              <Field label="Premium expires" value={fmtDateTime(profile.premiumExpiresAt)} />
              <Field label="Verification" value={profile.verified} />
              <Field label="Moderation" value={profile.moderationStatus} />
              <Field label="Likes left" value={profile.likesRemaining != null ? String(profile.likesRemaining) : null} />
              <Field label="Boost" value={profile.boostActive ? fmtDateTime(profile.boostExpiresAt) : "off"} />
              <Field label="Incognito" value={profile.incognito ? "on" : "off"} />
              <Field label="Last seen" value={fmtDateTime(profile.lastSeenAt)} />
              <Field label="Joined" value={fmtDateTime(profile.createdAt)} />
              <Field label="Updated" value={fmtDateTime(profile.updatedAt)} />
            </div>
          </Panel>

          {detail?.recent && (
            <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
              <History title="Recent swipes" empty="No swipes">
                {detail.recent.swipes.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {row.action} → {row.target_uid?.slice(0, 8)} · {fmtDateTime(row.created_at)}
                  </p>
                ))}
              </History>
              <History title="Recent likes" empty="No likes">
                {detail.recent.likes.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {row.is_super_like ? "Super like" : "Like"} from {row.from_uid?.slice(0, 8)} · {fmtDateTime(row.created_at)}
                  </p>
                ))}
              </History>
              <History title="Payments" empty="No payments">
                {detail.recent.payments.map((row, index) => {
                  const refunded = Number((row as { refundedAmount?: number | null }).refundedAmount ?? 0);
                  const revoked = Number((row as { entitlement_revoked?: number | null }).entitlement_revoked) === 1;
                  return (
                    <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                      {row.plan_id || row.plan_name || "plan"} · {fmtMoney(row.amount)} <StatusChip status={row.status} /> · {fmtDateTime(row.paid_at || row.created_at)}
                      {(refunded > 0 || revoked) && (
                        <span className="mt-0.5 block text-[11px] leading-snug text-rose-600">
                          {refunded > 0 ? `−${fmtMoney(refunded)} refunded` : ""}{refunded > 0 && revoked ? " · " : ""}{revoked ? "purchase taken back" : ""}
                        </span>
                      )}
                    </p>
                  );
                })}
              </History>
              <History title="Reports against" empty="No reports">
                {detail.recent.reports.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {row.reason} <StatusChip status={row.status} /> · {fmtDateTime(row.created_at)}
                  </p>
                ))}
              </History>
              <History title="Appeals" empty="No appeals">
                {detail.recent.appeals.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {row.reason} <StatusChip status={row.status} /> · {fmtDateTime(row.created_at)}
                  </p>
                ))}
              </History>
              <History title="Feedback" empty="No feedback">
                {detail.recent.feedback.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {row.subject || "—"} <StatusChip status={row.status} /> · {fmtDateTime(row.created_at)}
                  </p>
                ))}
              </History>
              <History title="Matches" empty="No matches">
                {detail.recent.matches.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {row.users} · {fmtDateTime(row.created_at)}
                  </p>
                ))}
              </History>
              <History title="Messages" empty="No messages">
                {detail.recent.messages.map((row, index) => (
                  <p key={index} className="rounded-lg border border-slate-100 bg-surface-muted/50 px-2.5 py-1.5 text-[13px]">
                    {fmtDateTime(row.timestamp)}
                  </p>
                ))}
              </History>
            </div>
          )}

          {busy && (
            <p className="flex items-center gap-1.5 text-[12px] text-primary-muted">
              <CheckCircle2 size={11} className="animate-pulse" /> Applying change…
            </p>
          )}
        </div>
      )}
    </Drawer>
  );
}

function History({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{title}</p>
      {items.length > 0 ? <div className="space-y-1">{items}</div> : <p className="text-[12px] text-slate-400">{empty}</p>}
    </div>
  );
}
