"use client";

import { Children, useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Ban,
  BadgeCheck,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  Flag,
  Heart,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { getAdminUserDetail, updateAdminUser } from "@/lib/adminApi";
import type { AdminUserDetail } from "@/lib/database";
import { formatProfileLocation } from "@/lib/profileLocation";
import { genderLabels, lookingForLabels } from "@/types/profile";
import {
  Avatar,
  Chip,
  ConfirmButton,
  CopyButton,
  Drawer,
  Field,
  Notice,
  Panel,
  SkeletonList,
  StatusChip,
  Tabs,
  fmtDateTime,
  fmtMoney,
} from "./ui";

type ProfileTab = "overview" | "activity" | "trust";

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
  const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  const load = useCallback(async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await getAdminUserDetail(target));
    } catch (err) {
      setDetail(null);
      setError(err instanceof Error ? err.message : "Could not load this profile");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setActiveTab("overview");
    setPreviewPhoto(null);
    if (!uid) {
      setDetail(null);
      setError(null);
      return;
    }
    setDetail(null);
    void load(uid);
  }, [uid, load]);

  useEffect(() => {
    if (!previewPhoto) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setPreviewPhoto(null);
      }
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [previewPhoto]);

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

  const activityCount = detail
    ? Object.values(detail.recent).reduce((sum, rows) => sum + rows.length, 0)
    : 0;
  const trustCount = detail
    ? detail.recent.reports.length + detail.recent.appeals.length + detail.recent.feedback.length + detail.recent.payments.length
    : 0;

  return (
    <>
      <Drawer
        open={Boolean(uid)}
        onClose={onClose}
        width="max-w-5xl"
        title={
          <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
            <Avatar size="xl" src={profile?.photos?.[0]} name={profile?.fullName || "Member"} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-[20px] font-bold leading-tight tracking-[-0.025em] text-[#172b24] sm:text-[23px]">
                  {profile?.fullName || "Member profile"}
                </span>
                {profile?.verified === "verified" && <BadgeCheck size={18} className="shrink-0 text-[#268158]" aria-label="Verified member" />}
              </div>
              <p className="mt-1 truncate text-[12px] font-normal text-slate-500 sm:text-[13px]">
                {profile?.email || "No email address"}
              </p>
              {profile && (
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] font-normal text-slate-600">
                  <span className="inline-flex items-center gap-1"><MapPin size={13} className="text-[#438267]" />{formatProfileLocation(profile) || "Location not set"}</span>
                  {profile.age != null && <><span aria-hidden className="text-slate-300">·</span><span>{profile.age} years</span></>}
                  {profile.gender && <><span aria-hidden className="text-slate-300">·</span><span>{genderLabels[profile.gender]}</span></>}
                </p>
              )}
            </div>
          </div>
        }
        subtitle={profile ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip tone={profile.planTier !== "free" ? "gold" : "neutral"}>{display(profile.planTier)}</Chip>
            <Chip tone={profile.verified === "verified" ? "ok" : profile.verified === "pending" ? "warn" : "neutral"} dot>{display(profile.verified)}</Chip>
            <Chip tone={banned ? "danger" : profile.moderationStatus === "warned" ? "warn" : "ok"} dot>{display(profile.moderationStatus)}</Chip>
            <span className="ml-1 hidden font-mono text-[10px] text-slate-400 sm:inline">UID {profile.uid}</span>
          </div>
        ) : uid ? <span className="font-mono text-[10px] text-slate-400">UID {uid}</span> : null}
        header={
          <div className="flex flex-wrap items-center gap-2">
            {profile && canModerate && (
              <ConfirmButton
                variant={banned ? "successSoft" : "dangerSoft"}
                icon={<Ban size={14} />}
                disabled={busy}
                onConfirm={() => void act({ moderationStatus: banned ? "clear" : "banned" })}
                confirmTitle={banned ? "Unban this account?" : "Ban this account?"}
                confirmDescription={banned ? "The member regains access immediately." : "The member is signed out and blocked until unbanned."}
                confirmDetails={[{ label: "Member", value: profile.fullName || profile.uid }]}
              >
                {banned ? "Unban account" : "Ban account"}
              </ConfirmButton>
            )}
            {profile && (canVerify ?? canModerate) && profile.verified !== "verified" && (
              <ConfirmButton
                variant="successSoft"
                icon={<Check size={14} />}
                disabled={busy}
                onConfirm={() => void act({ verified: "verified" })}
                confirmTitle="Approve this member's verification?"
                confirmDescription="The verified badge is granted immediately."
                confirmDetails={[{ label: "Member", value: profile.fullName || profile.uid }]}
                confirmLabel="Yes, approve"
              >
                Approve verification
              </ConfirmButton>
            )}
            {profile && (canVerify ?? canModerate) && profile.verified !== "rejected" && profile.verified !== "unverified" && (
              <ConfirmButton
                variant="dangerSoft"
                icon={<X size={14} />}
                disabled={busy}
                onConfirm={() => void act({ verified: "rejected" })}
                confirmTitle="Reject this member's verification?"
                confirmDescription="The member is asked to retake the selfie."
                confirmDetails={[{ label: "Member", value: profile.fullName || profile.uid }]}
                confirmLabel="Yes, reject"
              >
                Reject verification
              </ConfirmButton>
            )}
            {uid && <CopyButton value={uid} label="Copy UID" />}
            {profile?.email && (
              <a
                href={`mailto:${profile.email}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-[#173c31]"
              >
                Email member
              </a>
            )}
          </div>
        }
      >
        {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
        {loading && !detail ? (
          <SkeletonList rows={5} />
        ) : !profile ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <UserRound size={24} className="mx-auto text-slate-400" />
            <p className="mt-3 text-[14px] font-semibold text-slate-800">Profile not found</p>
            <p className="mt-1 text-[12px] text-slate-500">This member may have been removed or is temporarily unavailable.</p>
          </div>
        ) : detail ? (
          <div className="space-y-5">
            <div className="sticky top-0 z-10 -mx-4 border-b border-slate-200 bg-[#f7f9f8]/95 px-4 backdrop-blur sm:-mx-7 sm:px-7">
              <Tabs
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { id: "overview", label: "Overview" },
                  { id: "activity", label: "Activity", count: activityCount },
                  { id: "trust", label: "Trust & billing", count: trustCount },
                ]}
              />
            </div>

            {activeTab === "overview" && (
              <div className="space-y-4">
                <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,.8fr)]">
                  <Panel title="Member snapshot" icon={Activity} hint="At a glance">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <Metric label="Matches" value={detail.stats.matches} />
                      <Metric label="Messages sent" value={detail.stats.messagesSent} />
                      <Metric label="Reports" value={detail.stats.reportsAgainst} tone={detail.stats.reportsAgainst > 0 ? "warn" : "normal"} />
                      <Metric label="Profile views" value={detail.stats.viewsReceived} />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-[12px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} className="text-[#438267]" />Joined {fmtDateTime(profile.createdAt)}</span>
                      <span className="inline-flex items-center gap-1.5"><Activity size={14} className="text-[#438267]" />Last seen {fmtDateTime(profile.lastSeenAt)}</span>
                    </div>
                  </Panel>

                  <Panel title="Photos" icon={Camera} hint="Select a photo to inspect it">
                    <div className="grid grid-cols-3 gap-2">
                      {(profile.photos || []).map((src, index) => (
                        <button key={`${src}-${index}`} type="button" onClick={() => setPreviewPhoto(src)} className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-100 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600" aria-label={`Open profile photo ${index + 1}`}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={src} alt={`Profile photo ${index + 1}`} className="admin-profile-photo h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-slate-950/70 px-2 py-0.5 text-[10px] font-medium text-white">Photo {index + 1}</span>
                        </button>
                      ))}
                      {profile.verifiedPhotoUrl && (
                        <button type="button" onClick={() => setPreviewPhoto(profile.verifiedPhotoUrl!)} className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-emerald-50 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600" aria-label="Open verification photo">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={profile.verifiedPhotoUrl} alt="Verification photo" className="admin-profile-photo h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />
                          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-[#173c31]/85 px-2 py-0.5 text-[10px] font-medium text-white"><ShieldCheck size={11} />Verification</span>
                        </button>
                      )}
                      {!profile.photos?.length && !profile.verifiedPhotoUrl && (
                        <div className="col-span-3 flex min-h-28 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center">
                          <Camera size={19} className="text-slate-400" />
                          <span className="mt-2 text-[12px] text-slate-500">No photos on this profile</span>
                        </div>
                      )}
                    </div>
                  </Panel>
                </div>

                <Panel title="About this member" icon={UserRound}>
                  <p className="whitespace-pre-wrap break-words text-[13px] leading-6 text-slate-700">
                    {profile.bio?.trim() || <span className="italic text-slate-400">No bio added.</span>}
                  </p>
                  {profile.icebreakerQuestion && (
                    <div className="mt-4 rounded-xl border border-[#dcebe2] bg-[#f4faf6] p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#587465]">Icebreaker</p>
                      <p className="mt-1 text-[13px] font-semibold text-[#1b392d]">{profile.icebreakerQuestion}</p>
                      {profile.icebreakerAnswer && <p className="mt-1 text-[13px] text-slate-700">{profile.icebreakerAnswer}</p>}
                    </div>
                  )}
                </Panel>

                <div className="grid items-start gap-4 xl:grid-cols-2">
                  <Panel title="Personal details" icon={UserRound}>
                    <div className="grid gap-x-6 sm:grid-cols-2">
                      <Field label="Age" value={profile.age != null ? `${profile.age} years` : null} />
                      <Field label="Gender" value={profile.gender ? genderLabels[profile.gender] : null} />
                      <Field label="City" value={profile.city} />
                      <Field label="Country" value={profile.country} />
                      <Field label="Display location" value={formatProfileLocation(profile)} />
                      <Field label="Coordinates" value={profile.latitude != null && profile.longitude != null ? `${profile.latitude.toFixed(5)}, ${profile.longitude.toFixed(5)}` : null} />
                      <Field label="Occupation" value={profile.occupation} />
                      <Field label="Education" value={profile.education} />
                      <Field label="Height" value={profile.height != null ? `${profile.height} cm` : null} />
                      <Field label="Languages" value={(profile.languages || []).map(display).join(", ")} />
                      <Field label="Zodiac" value={profile.zodiac ? display(profile.zodiac) : null} />
                    </div>
                  </Panel>

                  <Panel title="Lifestyle" icon={Sparkles}>
                    <div className="grid gap-x-6 sm:grid-cols-2">
                      <Field label="Smoking" value={profile.smoking ? display(profile.smoking) : null} />
                      <Field label="Drinking" value={profile.drinking ? display(profile.drinking) : null} />
                      <Field label="Exercise" value={profile.exercise ? display(profile.exercise) : null} />
                      <Field label="Diet" value={profile.diet ? display(profile.diet) : null} />
                      <Field label="Sleep type" value={profile.chronotype ? display(profile.chronotype) : null} />
                      <Field label="Children" value={profile.kids ? display(profile.kids) : null} />
                      <Field label="Religion" value={profile.religion ? display(profile.religion) : null} />
                      <Field label="Politics" value={profile.politics ? display(profile.politics) : null} />
                      <Field label="Ethnicity" value={profile.ethnicity ? display(profile.ethnicity) : null} />
                    </div>
                  </Panel>
                </div>

                <Panel title="Match preferences & interests" icon={Heart}>
                  <div className="grid gap-x-8 lg:grid-cols-2">
                    <div className="grid gap-x-6 sm:grid-cols-2">
                      <Field label="Looking for" value={profile.lookingFor ? lookingForLabels[profile.lookingFor] : null} />
                      <Field label="Preferred age" value={profile.ageMin != null || profile.ageMax != null ? `${profile.ageMin ?? "—"} – ${profile.ageMax ?? "—"}` : null} />
                      <Field label="Distance preference" value={profile.distanceKm != null ? `${profile.distanceKm} km` : null} />
                      <Field label="Preferred traits" value={(profile.favorites || []).map(display).join(", ")} />
                    </div>
                    <div className="border-t border-slate-100 pt-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">Interests</p>
                      {profile.interests?.length ? (
                        <div className="flex flex-wrap gap-2">
                          {profile.interests.map((interest) => <Chip key={interest} tone="info">{display(interest)}</Chip>)}
                        </div>
                      ) : <p className="text-[12px] text-slate-400">No interests selected.</p>}
                    </div>
                  </div>
                </Panel>

                <Panel title="Account & access" icon={ShieldCheck}>
                  <div className="grid gap-x-8 lg:grid-cols-2">
                    <div className="grid gap-x-6 sm:grid-cols-2">
                      <Field label="Member UID" value={<span className="font-mono text-[11px]">{profile.uid}</span>} />
                      <Field label="Email" value={profile.email} />
                      <Field label="Joined" value={fmtDateTime(profile.createdAt)} />
                      <Field label="Last updated" value={fmtDateTime(profile.updatedAt)} />
                      <Field label="Last seen" value={fmtDateTime(profile.lastSeenAt)} />
                      <Field label="App language" value={profile.locale ? display(profile.locale) : null} />
                    </div>
                    <div className="grid gap-x-6 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                      <Field label="Plan" value={display(profile.planTier)} />
                      <Field label="Premium status" value={display(profile.premiumStatus)} />
                      <Field label="Premium expires" value={fmtDateTime(profile.premiumExpiresAt)} />
                      <Field label="Verification" value={<StatusChip status={profile.verified} />} />
                      <Field label="Moderation" value={<StatusChip status={profile.moderationStatus} />} />
                      <Field label="Likes remaining" value={profile.likesRemaining != null ? String(profile.likesRemaining) : null} />
                      <Field label="Super likes" value={profile.superLikesRemaining != null ? String(profile.superLikesRemaining) : null} />
                      <Field label="Compliments" value={profile.complimentsRemaining != null ? String(profile.complimentsRemaining) : null} />
                      <Field label="Boost" value={profile.boostActive ? `Active · ${fmtDateTime(profile.boostExpiresAt)}` : "Off"} />
                      <Field label="Incognito" value={profile.incognito ? "On" : "Off"} />
                      <Field label="Referral code" value={profile.referralCode} />
                      <Field label="Referred by" value={profile.referredBy} />
                    </div>
                  </div>
                </Panel>
              </div>
            )}

            {activeTab === "activity" && (
              <div className="space-y-4">
                <Panel title="Engagement summary" icon={Activity} hint="Lifetime totals available to this admin view">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
                    <Metric label="Swipes given" value={detail.stats.swipesGiven} />
                    <Metric label="Likes received" value={detail.stats.likesReceived} />
                    <Metric label="Profile views" value={detail.stats.viewsReceived} />
                    <Metric label="Matches" value={detail.stats.matches} />
                    <Metric label="Messages" value={detail.stats.messagesSent} />
                    <Metric label="Logins" value={detail.stats.logins} />
                    <Metric label="Compliments" value={detail.stats.compliments} />
                    <Metric label="Reports" value={detail.stats.reportsAgainst} tone={detail.stats.reportsAgainst > 0 ? "warn" : "normal"} />
                    <Metric label="Feedback" value={detail.stats.feedbackCount} />
                    <Metric label="Appeals" value={detail.stats.appealsCount} />
                    <Metric label="Payments" value={detail.stats.paymentsCount} />
                  </div>
                </Panel>

                <div className="grid items-start gap-4 xl:grid-cols-2">
                  <History title="Swipes" icon={Activity} empty="No recent swipes">
                    {detail.recent.swipes.map((row, index) => <HistoryRow key={`swipe-${index}`} title={display(row.action)} detail={`Target member · ${shortUid(row.target_uid)}`} time={row.created_at} />)}
                  </History>
                  <History title="Likes received" icon={Heart} empty="No recent likes">
                    {detail.recent.likes.map((row, index) => <HistoryRow key={`like-${index}`} title={Number(row.is_super_like) ? "Super like" : "Like"} detail={`From member · ${shortUid(row.from_uid)}`} time={row.created_at} />)}
                  </History>
                  <History title="Profile views" icon={Eye} empty="No recent profile views">
                    {detail.recent.views.map((row, index) => <HistoryRow key={`view-${index}`} title="Profile viewed" detail={`Viewer · ${shortUid(row.viewer_uid)}`} time={row.viewed_at} />)}
                  </History>
                  <History title="Matches" icon={Users} empty="No recent matches">
                    {detail.recent.matches.map((row, index) => <HistoryRow key={`match-${index}`} title="Match created" detail={row.users || "Member IDs unavailable"} time={row.created_at} />)}
                  </History>
                  <History title="Compliments" icon={Sparkles} empty="No recent compliments">
                    {detail.recent.compliments.map((row, index) => <HistoryRow key={`compliment-${index}`} title="Compliment sent" detail={row.text || `${shortUid(row.from_uid)} → ${shortUid(row.to_uid)}`} time={row.created_at} />)}
                  </History>
                  <History title="Messages" icon={MessageCircle} empty="No recent message activity">
                    {detail.recent.messages.map((row, index) => <HistoryRow key={`message-${index}`} title="Message activity" detail={`Sender · ${shortUid(row.sender_uid)}`} time={row.timestamp} />)}
                  </History>
                </div>
              </div>
            )}

            {activeTab === "trust" && (
              <div className="space-y-4">
                <Panel title="Trust & billing overview" icon={ShieldCheck}>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <Metric label="Reports against member" value={detail.stats.reportsAgainst} tone={detail.stats.reportsAgainst > 0 ? "warn" : "normal"} />
                    <Metric label="Appeals" value={detail.stats.appealsCount} />
                    <Metric label="Support feedback" value={detail.stats.feedbackCount} />
                    <Metric label="Payments" value={detail.stats.paymentsCount} />
                  </div>
                </Panel>
                <div className="grid items-start gap-4 xl:grid-cols-2">
                  <History title="Reports against this member" icon={Flag} empty="No reports against this member">
                    {detail.recent.reports.map((row, index) => <HistoryRow key={`report-${index}`} title={display(row.reason)} detail={row.details || `Reporter · ${shortUid(row.reporter_uid)}`} time={row.created_at} status={row.status} />)}
                  </History>
                  <History title="Appeals" icon={ShieldCheck} empty="No appeals">
                    {detail.recent.appeals.map((row, index) => <HistoryRow key={`appeal-${index}`} title={display(row.reason)} detail={row.admin_reply || row.details || row.action || "No appeal details"} time={row.created_at} status={row.status} />)}
                  </History>
                  <History title="Support feedback" icon={MessageCircle} empty="No feedback">
                    {detail.recent.feedback.map((row, index) => <HistoryRow key={`feedback-${index}`} title={row.subject || "Feedback"} detail={row.message || "No message"} time={row.created_at} status={row.status} />)}
                  </History>
                  <History title="Payments" icon={CreditCard} empty="No payments">
                    {detail.recent.payments.map((row, index) => <HistoryRow key={`payment-${index}`} title={row.plan_name || (row.plan_id ? display(row.plan_id) : "Plan")} detail={`${fmtMoney(row.amount)} · ${display(row.status)}`} time={row.paid_at || row.created_at} status={row.status} />)}
                  </History>
                </div>
              </div>
            )}

            {busy && (
              <p className="flex items-center gap-2 rounded-lg border border-[#dcebe2] bg-[#f2faf5] px-3 py-2 text-[12px] font-medium text-[#37634d]" role="status">
                <CheckCircle2 size={14} className="animate-pulse" /> Applying account change…
              </p>
            )}
          </div>
        ) : null}
      </Drawer>

      {previewPhoto && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Profile photo preview" onMouseDown={(event) => { if (event.target === event.currentTarget) setPreviewPhoto(null); }}>
          <button type="button" onClick={() => setPreviewPhoto(null)} className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20" aria-label="Close photo preview"><X size={18} /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewPhoto} alt="Full-size member photo" className="max-h-[88vh] max-w-[min(92vw,1100px)] rounded-xl object-contain shadow-2xl" />
        </div>
      )}
    </>
  );
}

function Metric({ label, value, tone = "normal" }: { label: string; value: number; tone?: "normal" | "warn" }) {
  return (
    <div className="admin-profile-metric">
      <p className="admin-profile-metric-label">{label}</p>
      <p className={`admin-profile-metric-value ${tone === "warn" ? "admin-profile-metric-value--warn" : ""}`}>{Number(value || 0).toLocaleString()}</p>
    </div>
  );
}

function History({ title, icon: Icon, empty, children }: { title: string; icon: LucideIcon; empty: string; children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <section className="admin-profile-section rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <header className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#edf7f1] text-[#347453]"><Icon size={15} /></span>
        <h3 className="min-w-0 flex-1 text-[13px] font-semibold text-slate-800">{title}</h3>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">{items.length}</span>
      </header>
      {items.length ? <div className="admin-history-list">{items}</div> : <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-[12px] text-slate-500">{empty}</p>}
    </section>
  );
}

function HistoryRow({ title, detail, time, status }: { title: string; detail: string; time: string | null | undefined; status?: string }) {
  return (
    <article className="admin-profile-history-row">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#54a47c]" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <p className="break-words text-[12px] font-semibold text-slate-800">{title}</p>
            {status && <StatusChip status={status} />}
          </div>
          <p className="mt-1 break-words text-[11px] leading-5 text-slate-600">{detail}</p>
          <time className="mt-1 block text-[10px] text-slate-400">{fmtDateTime(time)}</time>
        </div>
      </div>
    </article>
  );
}

function display(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function shortUid(value: string | null | undefined): string {
  return value ? `${value.slice(0, 10)}${value.length > 10 ? "…" : ""}` : "Unknown member";
}
