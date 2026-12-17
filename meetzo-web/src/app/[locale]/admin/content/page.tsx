"use client";

export const dynamic = "force-static";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  EyeOff,
  Flame,
  HeartHandshake,
  HelpCircle,
  MapPin,
  MessageSquareQuote,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  ConfirmButton,
  EmptyState,
  Field,
  Modal,
  Notice,
  PageHeader,
  Panel,
  SkeletonPage,
  StatTile,
  StatusChip,
  Tabs,
  fmtDateTime,
  fmtNum,
  inputCls,
  relTime,
  selectCls,
} from "@/components/admin/ui";
import {
  endAdminCoupleSpace,
  getAdminCoupleSpaces,
  getAdminIcebreakerStats,
  getAdminMatchQuestions,
  getAdminMeetupVenues,
  getAdminPromptAnswers,
  getAdminPromptFlags,
  getAdminSpotlightStats,
  grantAdminSpotlight,
  moderateAdminPromptAnswer,
  updateAdminIcebreaker,
  updateAdminMatchQuestion,
  updateAdminMeetupVenue,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
type ContentTab = "prompts" | "questions" | "icebreakers" | "venues" | "couples" | "spotlights";

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export default function AdminContentPage() {
  const { can, toast } = useAdmin();
  const canModerate = can("content.moderate");
  const canEconomy = can("economy.manage");

  const [tab, setTab] = useState<ContentTab>("prompts");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [promptAnswers, setPromptAnswers] = useState<Row[]>([]);
  const [promptFlags, setPromptFlags] = useState<Row[]>([]);
  const [promptFilter, setPromptFilter] = useState<string>("flagged");
  const [questions, setQuestions] = useState<Row[]>([]);
  const [icebreakersData, setIcebreakersData] = useState<{
    icebreakers: Row[];
    totalUses: number;
    totalReplies: number;
    replyRate: number;
  } | null>(null);
  const [venueStatus, setVenueStatus] = useState<"pending" | "published" | "hidden">("pending");
  const [venues, setVenues] = useState<Row[]>([]);
  const [coupleSpaces, setCoupleSpaces] = useState<Row[]>([]);
  const [spotlightStats, setSpotlightStats] = useState<Awaited<ReturnType<typeof getAdminSpotlightStats>> | null>(null);

  // Grant spotlight modal
  const [grantOpen, setGrantOpen] = useState(false);
  const [grantUid, setGrantUid] = useState("");
  const [grantDuration, setGrantDuration] = useState("60");

  const load = useCallback(async () => {
    setError("");
    try {
      const [answersRes, flagsRes, qRes, iceRes, venuesRes, couplesRes, spotRes] = await Promise.allSettled([
        getAdminPromptAnswers({ status: promptFilter === "all" ? undefined : promptFilter, limit: 100 }),
        getAdminPromptFlags({ limit: 50 }),
        getAdminMatchQuestions(),
        getAdminIcebreakerStats(),
        getAdminMeetupVenues(venueStatus),
        getAdminCoupleSpaces({ limit: 100 }),
        getAdminSpotlightStats(),
      ]);
      if (answersRes.status === "fulfilled") setPromptAnswers(answersRes.value.answers || []);
      if (flagsRes.status === "fulfilled") setPromptFlags(flagsRes.value.flags || []);
      if (qRes.status === "fulfilled") setQuestions(qRes.value.questions || []);
      if (iceRes.status === "fulfilled") setIcebreakersData(iceRes.value);
      if (venuesRes.status === "fulfilled") setVenues(venuesRes.value.items || []);
      if (couplesRes.status === "fulfilled") setCoupleSpaces(couplesRes.value.spaces || []);
      if (spotRes.status === "fulfilled") setSpotlightStats(spotRes.value);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load content & relationship operations");
    } finally {
      setLoading(false);
    }
  }, [promptFilter, venueStatus]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  async function moderateAnswer(id: string, status: "published" | "hidden") {
    setBusyId(id);
    try {
      await moderateAdminPromptAnswer(id, status);
      toast(`Prompt answer marked ${status}`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Moderation failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleQuestion(q: Row, patch: { isPublic?: boolean; isPremium?: boolean }) {
    const id = str(q.id);
    setBusyId(id);
    try {
      await updateAdminMatchQuestion(id, patch);
      toast("Match question updated", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Update failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleIcebreaker(item: Row, active: boolean) {
    const id = str(item.id);
    setBusyId(id);
    try {
      await updateAdminIcebreaker(id, { active });
      toast(`Icebreaker ${active ? "enabled" : "disabled"}`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Update failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function moderateVenue(id: string, body: { status?: "pending" | "published" | "hidden"; verified?: boolean }) {
    setBusyId(id);
    try {
      await updateAdminMeetupVenue(id, body);
      toast("Venue updated", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Venue update failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function closeCoupleSpace(id: string) {
    setBusyId(id);
    try {
      await endAdminCoupleSpace(id);
      toast("Couple space ended", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not end space", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function submitGrantSpotlight() {
    if (!grantUid.trim()) return;
    setBusyId("grant-spotlight");
    try {
      await grantAdminSpotlight(grantUid.trim(), Number(grantDuration));
      toast("Spotlight granted", "ok");
      setGrantOpen(false);
      setGrantUid("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not grant spotlight", "danger");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  const activeCouples = coupleSpaces.filter((s) => str(s.status) === "active").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Content &amp; relationship operations"
        description="Moderate member prompt answers, curate compatibility questions and icebreakers, approve meetup venues, and oversee couple spaces and spotlights."
        actions={
          <Btn size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => void load()}>
            Refresh
          </Btn>
        }
      />

      {error && <Notice tone="danger" title="Content ops unavailable">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Flagged prompts" value={fmtNum(promptFlags.length)} icon={ShieldAlert} tone={promptFlags.length > 0 ? "warn" : "ok"} hint="member-reported answers" onClick={() => setTab("prompts")} />
        <StatTile label="Active couple spaces" value={fmtNum(activeCouples)} icon={HeartHandshake} tone="violet" hint={`${coupleSpaces.length} total spaces`} onClick={() => setTab("couples")} />
        <StatTile label="Venues in view" value={fmtNum(venues.length)} icon={MapPin} tone="info" hint={`filter: ${venueStatus}`} onClick={() => setTab("venues")} />
        <StatTile label="Spotlight sessions" value={fmtNum(spotlightStats?.totals.sessions ?? 0)} icon={Sparkles} tone="gold" hint={`${((spotlightStats?.totals.tapRate ?? 0) * 100).toFixed(1)}% tap rate`} onClick={() => setTab("spotlights")} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "prompts", label: "Prompts & Flags", count: promptFlags.length },
          { id: "questions", label: "Match Questions", count: questions.length },
          { id: "icebreakers", label: "Icebreakers", count: icebreakersData?.icebreakers.length ?? 0 },
          { id: "venues", label: "Meetup Venues", count: venues.length },
          { id: "couples", label: "Couple Spaces", count: activeCouples },
          { id: "spotlights", label: "Spotlights" },
        ]}
      />

      {tab === "prompts" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title="Prompt answers queue"
            icon={MessageSquareQuote}
            action={
              <select className={selectCls} value={promptFilter} onChange={(e) => setPromptFilter(e.target.value)}>
                <option value="flagged">Flagged</option>
                <option value="published">Published</option>
                <option value="hidden">Hidden</option>
                <option value="all">All</option>
              </select>
            }
            bodyClassName="space-y-2.5 p-4"
          >
            {promptAnswers.length === 0 ? (
              <EmptyState icon={<CheckCircle2 size={18} />} label="No prompt answers match this filter" />
            ) : (
              promptAnswers.map((ans) => {
                const id = str(ans.id);
                return (
                  <div key={id} className="rounded-xl border border-border bg-surface-muted/40 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-primary">{str(ans.prompt_text) || "Profile prompt"}</span>
                      <StatusChip status={str(ans.status)} />
                    </div>
                    <p className="mt-1.5 text-[13px] text-primary">{str(ans.answerText ?? ans.answer_text)}</p>
                    <p className="mt-1 font-mono text-[11px] text-primary-muted">UID: {str(ans.uid)} · {relTime(str(ans.updatedAt ?? ans.updated_at))}</p>
                    {canModerate && (
                      <div className="mt-2.5 flex gap-2">
                        <Btn size="xs" variant="primary" disabled={busyId === id} onClick={() => void moderateAnswer(id, "published")}>
                          Approve / Publish
                        </Btn>
                        <Btn size="xs" variant="danger" icon={<EyeOff size={12} />} disabled={busyId === id} onClick={() => void moderateAnswer(id, "hidden")}>
                          Hide
                        </Btn>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </Panel>

          <Panel title="Recent prompt flags" icon={ShieldAlert} bodyClassName="space-y-2.5 p-4">
            {promptFlags.length === 0 ? (
              <EmptyState icon={<CheckCircle2 size={18} />} label="No prompt flags recorded" />
            ) : (
              promptFlags.map((flag, idx) => (
                <div key={str(flag.id) || idx} className="rounded-xl border border-border bg-surface-muted/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold">{str(flag.reason)}</span>
                    <StatusChip status={str(flag.status) || "open"} />
                  </div>
                  <p className="mt-1 text-[12px] text-primary-muted">{str(flag.answer_text)}</p>
                  <p className="mt-1 font-mono text-[11px] text-primary-muted">Answer {str(flag.answer_id)} · {relTime(str(flag.created_at))}</p>
                </div>
              ))
            )}
          </Panel>
        </div>
      )}

      {tab === "questions" && (
        <Panel title="Compatibility match questions" icon={HelpCircle} bodyClassName="space-y-2.5 p-4">
          {questions.length === 0 ? (
            <EmptyState icon={<HelpCircle size={18} />} label="No match questions found" />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {questions.map((q) => {
                const id = str(q.id);
                const isPublic = Number(q.is_public ?? 1) === 1;
                const isPremium = Number(q.is_premium ?? 0) === 1;
                return (
                  <div key={id} className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-semibold text-primary">{str(q.prompt || q.question_text)}</p>
                        <p className="mt-0.5 text-[11px] text-primary-muted">{str(q.category)} · order {num(q.display_order)}</p>
                      </div>
                      <div className="flex gap-1">
                        <Chip tone={isPublic ? "ok" : "neutral"}>{isPublic ? "public" : "hidden"}</Chip>
                        {isPremium && <Chip tone="gold">premium</Chip>}
                      </div>
                    </div>
                    {canModerate && (
                      <div className="mt-2.5 flex gap-2 border-t border-border pt-2.5">
                        <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void toggleQuestion(q, { isPublic: !isPublic })}>
                          {isPublic ? "Hide question" : "Make public"}
                        </Btn>
                        <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void toggleQuestion(q, { isPremium: !isPremium })}>
                          {isPremium ? "Make free" : "Mark premium"}
                        </Btn>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "icebreakers" && (
        <Panel
          title="Icebreaker library & performance"
          hint={icebreakersData ? `${fmtNum(icebreakersData.totalUses)} uses · ${(icebreakersData.replyRate * 100).toFixed(1)}% reply rate` : undefined}
          icon={Flame}
          bodyClassName="space-y-2.5 p-4"
        >
          {!icebreakersData || icebreakersData.icebreakers.length === 0 ? (
            <EmptyState icon={<Flame size={18} />} label="No icebreakers recorded" />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {icebreakersData.icebreakers.map((item) => {
                const id = str(item.id);
                const active = Number(item.active ?? 1) === 1;
                return (
                  <div key={id} className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-medium text-primary">{str(item.template_text ?? item.text)}</p>
                      <Chip tone={active ? "ok" : "neutral"}>{active ? "active" : "paused"}</Chip>
                    </div>
                    <p className="mt-1 text-[11px] text-primary-muted">
                      {str(item.category)} · {str(item.vibe)} · weight {num(item.weight)} · {num(item.uses)} uses
                    </p>
                    {canModerate && (
                      <div className="mt-2.5 border-t border-border pt-2">
                        <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void toggleIcebreaker(item, !active)}>
                          {active ? "Pause icebreaker" : "Activate icebreaker"}
                        </Btn>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "venues" && (
        <Panel
          title="Meetup Concierge venue directory"
          icon={MapPin}
          action={
            <select className={selectCls} value={venueStatus} onChange={(e) => setVenueStatus(e.target.value as "pending" | "published" | "hidden")}>
              <option value="pending">Pending review</option>
              <option value="published">Published</option>
              <option value="hidden">Hidden</option>
            </select>
          }
          bodyClassName="space-y-3 p-4"
        >
          {venues.length === 0 ? (
            <EmptyState icon={<MapPin size={18} />} label={`No ${venueStatus} venues`} />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {venues.map((v) => {
                const id = str(v.id);
                const verified = Boolean(v.verified);
                return (
                  <div key={id} className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[14px] font-semibold text-primary">{str(v.name)}</p>
                        <p className="text-[12px] text-primary-muted">{str(v.category)} · {str(v.city)} · {str(v.address)}</p>
                      </div>
                      <Chip tone={verified ? "ok" : "neutral"}>{verified ? "verified" : str(v.status)}</Chip>
                    </div>
                    {canModerate && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-2.5">
                        {venueStatus !== "published" && (
                          <Btn size="xs" variant="primary" disabled={busyId === id} onClick={() => void moderateVenue(id, { status: "published", verified: true })}>
                            Approve &amp; publish
                          </Btn>
                        )}
                        {venueStatus !== "hidden" && (
                          <Btn size="xs" variant="danger" disabled={busyId === id} onClick={() => void moderateVenue(id, { status: "hidden" })}>
                            Hide venue
                          </Btn>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "couples" && (
        <Panel title="Couple spaces oversight" icon={HeartHandshake} bodyClassName="space-y-3 p-4">
          {coupleSpaces.length === 0 ? (
            <EmptyState icon={<HeartHandshake size={18} />} label="No couple spaces found" />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {coupleSpaces.map((space) => {
                const id = str(space.id);
                const status = str(space.status);
                return (
                  <div key={id} className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[14px] font-semibold text-primary">{str(space.title) || "Couple Space"}</p>
                      <StatusChip status={status} />
                    </div>
                    <p className="mt-1 text-[12px] text-primary-muted">
                      {num(space.memberCount)} members · {num(space.memoryCount)} memories · {num(space.goalCount)} goals
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-primary-muted">
                      ID: {id} · updated {fmtDateTime(str(space.updatedAt))}
                    </p>
                    {canModerate && status !== "ended" && (
                      <div className="mt-3 border-t border-border pt-2.5">
                        <ConfirmButton
                          variant="dangerSoft"
                          disabled={busyId === id}
                          onConfirm={() => void closeCoupleSpace(id)}
                          confirmTitle="Close this couple space?"
                          confirmDescription="Ends the active couple space and notifies both members. Existing history remains readable."
                          confirmLabel="Close space"
                        >
                          End couple space
                        </ConfirmButton>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "spotlights" && (
        <Panel
          title="Spotlight economics &amp; admin grants"
          icon={Sparkles}
          action={
            canEconomy ? (
              <Btn size="sm" variant="primary" icon={<Sparkles size={13} />} onClick={() => setGrantOpen(true)}>
                Grant Spotlight
              </Btn>
            ) : undefined
          }
          bodyClassName="space-y-4 p-4"
        >
          {!spotlightStats ? (
            <EmptyState icon={<Sparkles size={18} />} label="Spotlight telemetry unavailable" />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatTile label="Sessions" value={fmtNum(spotlightStats.totals.sessions)} icon={Sparkles} tone="gold" />
                <StatTile label="Coins spent" value={fmtNum(spotlightStats.totals.coinsSpent)} icon={Sparkles} tone="violet" />
                <StatTile label="Impressions" value={fmtNum(spotlightStats.totals.impressions)} icon={Sparkles} tone="info" />
                <StatTile label="Taps" value={fmtNum(spotlightStats.totals.taps)} icon={Sparkles} tone="ok" hint={`${(spotlightStats.totals.tapRate * 100).toFixed(1)}% CTR`} />
              </div>
              <div className="space-y-2">
                <h4 className="text-[12px] font-semibold uppercase tracking-wider text-primary-muted">Top performing spotlight members</h4>
                {spotlightStats.top.length === 0 ? (
                  <p className="text-[12px] text-primary-muted">No spotlight sessions recorded in this window.</p>
                ) : (
                  spotlightStats.top.map((row, idx) => (
                    <div key={idx} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[12px]">
                      <span className="font-mono">{str(row.uid)}</span>
                      <span className="tabular-nums">{num(row.impressions)} views · {num(row.taps)} taps</span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </Panel>
      )}

      <Modal open={grantOpen} onClose={() => setGrantOpen(false)} title="Grant admin Spotlight">
        <div className="space-y-3">
          <p className="text-[12px] text-primary-muted">Comps a live Spotlight session without deducting coins.</p>
          <Field label="Member UID" value={<input className={inputCls} value={grantUid} onChange={(e) => setGrantUid(e.target.value)} placeholder="Member UID" />} />
          <Field
            label="Duration"
            value={
              <select className={selectCls} value={grantDuration} onChange={(e) => setGrantDuration(e.target.value)}>
                {(spotlightStats?.prices || [{ durationMinutes: 30 }, { durationMinutes: 60 }, { durationMinutes: 180 }]).map((p) => (
                  <option key={p.durationMinutes} value={String(p.durationMinutes)}>{p.durationMinutes} minutes</option>
                ))}
              </select>
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setGrantOpen(false)}>Cancel</Btn>
            <Btn variant="primary" disabled={!grantUid.trim() || busyId === "grant-spotlight"} onClick={() => void submitGrantSpotlight()}>
              {busyId === "grant-spotlight" ? "Granting…" : "Grant Spotlight"}
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
