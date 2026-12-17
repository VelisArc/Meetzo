"use client";

export const dynamic = "force-static";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Accessibility, CheckCircle2, ClipboardCheck, ExternalLink, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useAccessibilityTester } from "@/hooks/useQualityAssurance";
import type { AccessibilityAudit, AccessibilityIssue } from "@/components/admin/types";
import {
  createAdminAccessibilityAtTest,
  createAdminAccessibilityAudit,
  getAdminAccessibilityAtTests,
  getAdminAccessibilityAudits,
  getAdminAccessibilityIssues,
  getAdminAccessibilityTraining,
  recordAdminAccessibilityTraining,
  updateAdminAccessibilityIssue,
  type AccessibilityAuditDraft,
} from "@/lib/adminApi";
import { Btn, Chip, EmptyState, Notice, Panel, StatTile, inputCls, selectCls, textareaCls } from "@/components/admin/ui";

type DraftIssue = AccessibilityAuditDraft["issues"][number];
const EMPTY_ISSUE: DraftIssue = {
  wcagCriterion: "",
  wcagLevel: "A",
  severity: "moderate",
  title: "",
  description: "",
  pageUrl: "",
  componentName: "",
  platform: "web",
  recommendedFix: "",
  userImpact: "",
};

const SEVERITIES: AccessibilityIssue["severity"][] = ["critical", "serious", "moderate", "minor"];
const ISSUE_STATUSES: AccessibilityIssue["status"][] = ["open", "in_progress", "fixed", "wont_fix", "false_positive", "deferred"];

export default function AccessibilityReviewsPage() {
  const { role } = useAdmin();
  const { violations: liveFindings, isChecking: isScanning, checkAccessibility } = useAccessibilityTester();
  const canCreate = role === "owner" || role === "admin";
  const [audits, setAudits] = useState<AccessibilityAudit[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [issues, setIssues] = useState<AccessibilityIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyIssue, setBusyIssue] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [scope, setScope] = useState("web_app");
  const [featureArea, setFeatureArea] = useState("");
  const [wcagVersion, setWcagVersion] = useState("2.2");
  const [targetLevel, setTargetLevel] = useState("AA");
  const [pagesTested, setPagesTested] = useState("");
  const [passedCriteria, setPassedCriteria] = useState("0");
  const [failedCriteria, setFailedCriteria] = useState("0");
  const [inapplicableCriteria, setInapplicableCriteria] = useState("0");
  const [reportUrl, setReportUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [draftIssues, setDraftIssues] = useState<DraftIssue[]>([]);
  const [atTests, setAtTests] = useState<Array<Record<string, unknown>>>([]);
  const [trainingRecords, setTrainingRecords] = useState<Array<Record<string, unknown>>>([]);
  const [atForm, setAtForm] = useState({ assistiveTechnology: "NVDA", platform: "web", totalTests: "10", passed: "10", failed: "0", criticalFailures: "0" });
  const [trainForm, setTrainForm] = useState({ courseId: "", courseName: "", provider: "Deque University", completedAt: new Date().toISOString().slice(0, 10), score: "100" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [result, atRes, trainRes] = await Promise.all([
        getAdminAccessibilityAudits(),
        getAdminAccessibilityAtTests().catch(() => ({ tests: [] })),
        getAdminAccessibilityTraining().catch(() => ({ training: [] })),
      ]);
      const next = Array.isArray(result.audits) ? result.audits : [];
      setAudits(next);
      setAtTests(Array.isArray(atRes.tests) ? atRes.tests : []);
      setTrainingRecords(Array.isArray(trainRes.training) ? trainRes.training : []);
      setSelectedId((current) => next.some((audit) => audit.id === current) ? current : next[0]?.id || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load accessibility reviews");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadIssues = useCallback(async () => {
    if (!selectedId) { setIssues([]); return; }
    setIssuesLoading(true);
    try {
      const result = await getAdminAccessibilityIssues({ auditId: selectedId, limit: 500 });
      setIssues(Array.isArray(result.issues) ? result.issues : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load findings");
    } finally {
      setIssuesLoading(false);
    }
  }, [selectedId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadIssues(); }, [loadIssues]);
  useAdminRefreshSignal(load);

  const selected = audits.find((audit) => audit.id === selectedId) || null;

  async function submitAudit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const body: AccessibilityAuditDraft = {
        scope,
        featureArea,
        wcagVersion,
        targetLevel,
        totalPagesTested: pagesTested ? Number(pagesTested) : null,
        passedCriteria: Number(passedCriteria),
        failedCriteria: Number(failedCriteria),
        inapplicableCriteria: Number(inapplicableCriteria),
        reportUrl,
        notes,
        issues: draftIssues,
      };
      const result = await createAdminAccessibilityAudit(body);
      setNotice(`Manual review saved with ${result.issueCount} finding${result.issueCount === 1 ? "" : "s"}.`);
      setDraftIssues([]);
      setFeatureArea("");
      setPagesTested("");
      setReportUrl("");
      setNotes("");
      setSelectedId(result.auditId);
      await load();
      setSelectedId(result.auditId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the manual review");
    } finally {
      setSaving(false);
    }
  }

  async function updateIssue(issue: AccessibilityIssue, update: {
    status?: AccessibilityIssue["status"];
    verificationStatus?: AccessibilityIssue["verification_status"];
  }) {
    setBusyIssue(issue.id);
    setError("");
    try {
      await updateAdminAccessibilityIssue(issue.id, update);
      await loadIssues();
      setNotice("Finding updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this finding");
    } finally {
      setBusyIssue("");
    }
  }

  const activeFindings = issues.filter((issue) => issue.status === "open" || issue.status === "in_progress").length;
  const totalFindings = audits.reduce((sum, audit) => sum + Number(audit.total_issues_found || 0), 0);

  return (
    <div className="space-y-5">
      {(error || notice) && <Notice tone={error ? "danger" : "ok"} title={error ? "Action needs attention" : "Saved"}>{error || notice}</Notice>}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Reviews recorded" value={audits.length} icon={ClipboardCheck} tone="neutral" hint="latest 50 reviews" />
        <StatTile label="Findings recorded" value={totalFindings} icon={Accessibility} tone="warn" hint="across loaded reviews" />
        <StatTile label="Open findings" value={selected ? activeFindings : "—"} icon={CheckCircle2} tone={activeFindings ? "danger" : "ok"} hint="in selected review" />
        <StatTile label="Latest review" value={audits[0]?.started_at ? new Date(audits[0].started_at).toLocaleDateString() : "—"} icon={RefreshCw} tone="info" hint="manual or imported record" />
      </div>

      <Panel title="Quick page scan" icon={Accessibility} hint="Checks the current page for missing image alternatives, control names, form labels, document language, and duplicate IDs. This browser scan is a triage aid, not a full WCAG conformance review.">
        <div className="space-y-3">
          <Btn size="md" onClick={() => void checkAccessibility()} disabled={isScanning}>
            <RefreshCw size={14} className={isScanning ? "animate-spin" : ""} /> {isScanning ? "Scanning page…" : "Scan current page"}
          </Btn>
          {liveFindings.length > 0 ? <ul className="space-y-2" aria-live="polite">{liveFindings.map((finding, index) => (
            <li key={`${finding.rule}-${finding.element}-${index}`} className="flex flex-wrap items-center justify-between gap-2 border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
              <span className="font-semibold text-primary">{finding.rule} <code className="ml-1 font-normal">{finding.element}</code></span>
              <Chip tone={finding.impact === "critical" ? "danger" : "warn"}>{finding.impact}</Chip>
            </li>
          ))}</ul> : <p className="text-sm text-primary-muted" aria-live="polite">Run a scan to find common accessibility issues on this page.</p>}
        </div>
      </Panel>

      {canCreate && (
        <Panel title="Record a completed WCAG review" icon={Accessibility} hint="Save a manual review and its findings together. Counts are validated and finding totals are calculated from the submitted records.">
          <form onSubmit={(event) => void submitAudit(event)} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-1 text-xs font-semibold text-primary">Scope
                <select value={scope} onChange={(event) => setScope(event.target.value)} className={selectCls}>
                  <option value="full_platform">Full platform</option><option value="web_app">Web app</option><option value="mobile_app">Mobile app</option><option value="api">API</option><option value="specific_feature">Specific feature</option><option value="user_flow">User flow</option>
                </select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-primary">Feature area
                <input value={featureArea} onChange={(event) => setFeatureArea(event.target.value)} maxLength={120} className={inputCls} placeholder="e.g. sign-up and profile setup" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-primary">WCAG version
                <select value={wcagVersion} onChange={(event) => setWcagVersion(event.target.value)} className={selectCls}><option>2.2</option><option>2.1</option><option>2.0</option></select>
              </label>
              <label className="space-y-1 text-xs font-semibold text-primary">Conformance target
                <select value={targetLevel} onChange={(event) => setTargetLevel(event.target.value)} className={selectCls}><option>A</option><option>AA</option><option>AAA</option></select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-1 text-xs font-semibold text-primary">Pages or screens tested
                <input type="number" min="0" max="100000" value={pagesTested} onChange={(event) => setPagesTested(event.target.value)} className={inputCls} placeholder="Optional" />
              </label>
              <label className="space-y-1 text-xs font-semibold text-primary">Criteria passed
                <input required type="number" min="0" max="100000" value={passedCriteria} onChange={(event) => setPassedCriteria(event.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1 text-xs font-semibold text-primary">Criteria failed
                <input required type="number" min="0" max="100000" value={failedCriteria} onChange={(event) => setFailedCriteria(event.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1 text-xs font-semibold text-primary">Criteria not applicable
                <input required type="number" min="0" max="100000" value={inapplicableCriteria} onChange={(event) => setInapplicableCriteria(event.target.value)} className={inputCls} />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-semibold text-primary">External report URL
              <input type="url" value={reportUrl} onChange={(event) => setReportUrl(event.target.value)} className={inputCls} placeholder="https://…" />
            </label>
            <label className="block space-y-1 text-xs font-semibold text-primary">Review notes
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} rows={3} className={textareaCls} placeholder="Method, assistive technology, browser/device versions, and review context" />
            </label>

            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-primary">Findings</h3>
                  <p className="mt-1 text-xs text-primary-muted">Add each failed criterion with its user impact and recommended fix.</p>
                </div>
                <Btn icon={<Plus size={14} />} onClick={() => setDraftIssues((items) => [...items, { ...EMPTY_ISSUE }])}>Add finding</Btn>
              </div>
              {draftIssues.length === 0 && <p className="border border-dashed border-slate-300 px-4 py-5 text-sm text-primary-muted">No findings added. Use this for a review with no recorded failures.</p>}
              {draftIssues.map((issue, index) => (
                <fieldset key={index} className="space-y-3 border border-slate-200 p-3 sm:p-4">
                  <div className="flex items-center justify-between"><legend className="text-xs font-semibold text-primary">Finding {index + 1}</legend><button type="button" aria-label={`Remove finding ${index + 1}`} onClick={() => setDraftIssues((items) => items.filter((_, itemIndex) => itemIndex !== index))} className="grid h-8 w-8 place-items-center text-rose-700 hover:bg-rose-50"><Trash2 size={15} /></button></div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <label className="space-y-1 text-xs font-semibold text-primary">WCAG criterion<input required value={issue.wcagCriterion} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, wcagCriterion: event.target.value } : item))} className={inputCls} placeholder="2.1.1" /></label>
                    <label className="space-y-1 text-xs font-semibold text-primary">Level<select value={issue.wcagLevel} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, wcagLevel: event.target.value } : item))} className={selectCls}><option>A</option><option>AA</option><option>AAA</option></select></label>
                    <label className="space-y-1 text-xs font-semibold text-primary">Severity<select value={issue.severity} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, severity: event.target.value } : item))} className={selectCls}>{SEVERITIES.map((value) => <option key={value}>{value}</option>)}</select></label>
                    <label className="space-y-1 text-xs font-semibold text-primary">Platform<select value={issue.platform || "web"} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, platform: event.target.value } : item))} className={selectCls}><option value="web">Web</option><option value="ios">iOS</option><option value="android">Android</option><option value="both">Both apps</option></select></label>
                  </div>
                  <label className="block space-y-1 text-xs font-semibold text-primary">Finding title<input required maxLength={180} value={issue.title} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} className={inputCls} /></label>
                  <label className="block space-y-1 text-xs font-semibold text-primary">What happened and how it affects people<textarea required maxLength={4000} rows={2} value={issue.description} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item))} className={textareaCls} /></label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs font-semibold text-primary">Affected page or screen<input type="url" value={issue.pageUrl || ""} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, pageUrl: event.target.value } : item))} className={inputCls} placeholder="https://…" /></label>
                    <label className="space-y-1 text-xs font-semibold text-primary">Component<input maxLength={120} value={issue.componentName || ""} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, componentName: event.target.value } : item))} className={inputCls} /></label>
                  </div>
                  <label className="block space-y-1 text-xs font-semibold text-primary">Recommended fix<textarea maxLength={4000} rows={2} value={issue.recommendedFix || ""} onChange={(event) => setDraftIssues((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, recommendedFix: event.target.value } : item))} className={textareaCls} /></label>
                </fieldset>
              ))}
            </div>
            <Btn type="submit" variant="primary" size="md" disabled={saving} icon={saving ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle2 size={15} />}>Save completed review</Btn>
          </form>
        </Panel>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.6fr)]">
        <Panel title="Review history" icon={ClipboardCheck} hint={loading ? "Loading…" : `${audits.length} latest reviews`} action={<button type="button" aria-label="Refresh reviews" onClick={() => void load()} disabled={loading} className="grid h-8 w-8 place-items-center border border-slate-300 hover:bg-slate-100 disabled:opacity-50"><RefreshCw size={13} className={loading ? "animate-spin" : ""} /></button>} bodyClassName="p-0">
          {error && !audits.length ? <div className="p-4"><Notice tone="danger" title="Could not load reviews">{error}</Notice></div> : audits.length === 0 ? <div className="p-4"><EmptyState icon={<Accessibility size={19} />} label="No reviews recorded" hint="Completed manual WCAG reviews will appear here." /></div> : (
            <ul className="divide-y divide-slate-100">
              {audits.map((audit) => (
                <li key={audit.id}>
                  <button type="button" onClick={() => setSelectedId(audit.id)} aria-current={audit.id === selectedId ? "true" : undefined} className={`w-full p-3 text-left transition-colors ${audit.id === selectedId ? "bg-slate-100 ring-1 ring-inset ring-black" : "hover:bg-slate-50"}`}>
                    <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold capitalize text-primary">{audit.scope.replaceAll("_", " ")}</span><Chip tone={audit.status === "completed" ? "ok" : "neutral"}>{audit.status}</Chip></div>
                    <p className="mt-1 truncate text-xs text-primary-muted">{audit.feature_area || `${audit.audit_type} review`} · WCAG {audit.wcag_version} {audit.target_level}</p>
                    <p className="mt-2 flex items-center justify-between text-[11px] text-primary-muted"><span>{audit.total_issues_found} finding{audit.total_issues_found === 1 ? "" : "s"}</span><span>{new Date(audit.started_at).toLocaleString()}</span></p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={selected?.feature_area || (selected ? `${selected.scope.replaceAll("_", " ")} review` : "Review details")} icon={Accessibility} hint={selected ? `WCAG ${selected.wcag_version} ${selected.target_level} · ${new Date(selected.started_at).toLocaleString()}` : "Select a review to inspect findings and fix status."}>
          {!selected ? <EmptyState icon={<ClipboardCheck size={19} />} label="Select a review" hint="Choose a record from the history list." /> : (
            <div className="space-y-4">
              {selected.summary?.notes && <p className="whitespace-pre-wrap border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-primary">{selected.summary.notes}</p>}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <MiniCount label="Passed" value={selected.passed_criteria} />
                <MiniCount label="Failed" value={selected.failed_criteria} />
                <MiniCount label="Not applicable" value={selected.inapplicable_criteria} />
                <MiniCount label="Screens" value={selected.total_pages_tested ?? "—"} />
              </div>
              {selected.report_url && <a href={selected.report_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 underline"><ExternalLink size={12} /> Open full report</a>}
              <div className="border-t border-slate-200 pt-3">
                <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold text-primary">Findings</h3><span className="text-xs text-primary-muted">{issuesLoading ? "Loading…" : `${issues.length} recorded`}</span></div>
                {issues.length === 0 ? <EmptyState icon={<CheckCircle2 size={19} />} label="No findings in this review" hint="The review has no failed criteria recorded." /> : <div className="space-y-3">
                  {issues.map((issue) => (
                    <article key={issue.id} className="border border-slate-200 p-3 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-semibold text-primary">{issue.title}</h4><Chip tone={issue.severity === "critical" || issue.severity === "serious" ? "danger" : issue.severity === "moderate" ? "warn" : "neutral"}>{issue.severity}</Chip><Chip tone="info">{issue.wcag_criterion} · {issue.wcag_level}</Chip></div><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-primary-muted">{issue.description}</p></div></div>
                      {(issue.recommended_fix || issue.page_url || issue.component_name) && <div className="mt-3 space-y-1 text-xs text-primary-muted">{issue.page_url && <p>Page: <a href={issue.page_url} target="_blank" rel="noreferrer" className="underline">{issue.page_url}</a></p>}{issue.component_name && <p>Component: {issue.component_name}</p>}{issue.recommended_fix && <p className="whitespace-pre-wrap"><strong>Recommended fix:</strong> {issue.recommended_fix}</p>}</div>}
                      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                        <label className="space-y-1 text-[11px] font-semibold text-primary">Work status<select disabled={busyIssue === issue.id} value={issue.status} onChange={(event) => void updateIssue(issue, { status: event.target.value as AccessibilityIssue["status"] })} className={`${selectCls} h-9`} aria-label={`Status for ${issue.title}`}>{ISSUE_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
                        <label className="space-y-1 text-[11px] font-semibold text-primary">Fix verification<select disabled={busyIssue === issue.id} value={issue.verification_status || "pending"} onChange={(event) => void updateIssue(issue, { verificationStatus: event.target.value as NonNullable<AccessibilityIssue["verification_status"]> })} className={`${selectCls} h-9`} aria-label={`Verification status for ${issue.title}`}><option value="pending">Pending</option><option value="verified">Verified</option><option value="failed">Failed</option></select></label>
                        {busyIssue === issue.id && <span role="status" className="text-xs text-primary-muted">Saving…</span>}
                      </div>
                    </article>
                  ))}
                </div>}
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Assistive Technology (AT) compatibility runs" icon={Accessibility} hint="Track VoiceOver, TalkBack, NVDA and JAWS verification suites.">
          {canCreate && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                  await createAdminAccessibilityAtTest({
                    assistiveTechnology: atForm.assistiveTechnology,
                    platform: atForm.platform,
                    totalTests: Number(atForm.totalTests) || 1,
                    passed: Number(atForm.passed) || 0,
                    failed: Number(atForm.failed) || 0,
                    criticalFailures: Number(atForm.criticalFailures) || 0,
                  });
                  setNotice("AT compatibility run recorded.");
                  await load();
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "Failed to save AT test");
                } finally {
                  setSaving(false);
                }
              }}
              className="mb-4 grid gap-2 sm:grid-cols-3"
            >
              <input className={inputCls} required value={atForm.assistiveTechnology} onChange={(e) => setAtForm((p) => ({ ...p, assistiveTechnology: e.target.value }))} placeholder="NVDA / VoiceOver" />
              <select className={selectCls} value={atForm.platform} onChange={(e) => setAtForm((p) => ({ ...p, platform: e.target.value }))}>
                <option value="web">Web</option>
                <option value="android">Android</option>
                <option value="ios">iOS</option>
              </select>
              <input type="number" min={1} className={inputCls} required value={atForm.totalTests} onChange={(e) => setAtForm((p) => ({ ...p, totalTests: e.target.value }))} placeholder="Total tests" />
              <input type="number" min={0} className={inputCls} required value={atForm.passed} onChange={(e) => setAtForm((p) => ({ ...p, passed: e.target.value }))} placeholder="Passed" />
              <input type="number" min={0} className={inputCls} required value={atForm.failed} onChange={(e) => setAtForm((p) => ({ ...p, failed: e.target.value }))} placeholder="Failed" />
              <Btn type="submit" variant="primary" disabled={saving}>Record AT run</Btn>
            </form>
          )}
          {atTests.length === 0 ? (
            <p className="text-xs text-primary-muted">No AT compatibility runs recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {atTests.slice(0, 10).map((t, i) => (
                <div key={String(t.id ?? i)} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                  <div>
                    <strong className="text-primary">{String(t.assistive_technology ?? t.assistiveTechnology ?? "AT")}</strong>
                    <span className="ml-2 text-primary-muted">{String(t.platform ?? "web")}</span>
                  </div>
                  <span>{Number(t.passed || 0)}/{Number(t.total_tests ?? t.totalTests ?? 0)} passed</span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Staff accessibility training" icon={ClipboardCheck} hint="Track WCAG engineering & design certifications.">
          {canCreate && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                  await recordAdminAccessibilityTraining({
                    courseId: trainForm.courseId.trim(),
                    courseName: trainForm.courseName.trim(),
                    provider: trainForm.provider.trim() || undefined,
                    completedAt: trainForm.completedAt,
                    score: Number(trainForm.score) || undefined,
                  });
                  setNotice("Training completion recorded.");
                  setTrainForm((p) => ({ ...p, courseId: "", courseName: "" }));
                  await load();
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "Failed to save training record");
                } finally {
                  setSaving(false);
                }
              }}
              className="mb-4 grid gap-2 sm:grid-cols-2"
            >
              <input className={inputCls} required value={trainForm.courseId} onChange={(e) => setTrainForm((p) => ({ ...p, courseId: e.target.value }))} placeholder="Course ID (e.g. wcag-22-aa)" />
              <input className={inputCls} required value={trainForm.courseName} onChange={(e) => setTrainForm((p) => ({ ...p, courseName: e.target.value }))} placeholder="Course title" />
              <input type="date" className={inputCls} required value={trainForm.completedAt} onChange={(e) => setTrainForm((p) => ({ ...p, completedAt: e.target.value }))} />
              <Btn type="submit" variant="primary" disabled={saving}>Record completion</Btn>
            </form>
          )}
          {trainingRecords.length === 0 ? (
            <p className="text-xs text-primary-muted">No staff training completions recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {trainingRecords.slice(0, 10).map((rec, i) => (
                <div key={`${String(rec.uid ?? "")}-${String(rec.course_id ?? i)}`} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                  <div>
                    <strong className="text-primary">{String(rec.course_name ?? rec.course_id)}</strong>
                    <p className="text-primary-muted">{String(rec.uid)} · {String(rec.provider || "Internal")}</p>
                  </div>
                  <Chip tone="ok">{String(rec.completed_at).slice(0, 10)}</Chip>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function MiniCount({ label, value }: { label: string; value: number | string }) {
  return <div className="border border-slate-200 bg-white p-3"><p className="text-[10px] font-mono uppercase tracking-wide text-primary-muted">{label}</p><p className="mt-1 text-lg font-semibold text-primary">{value}</p></div>;
}
