"use client";

// Data & export audit — data quality and media inventory.
//
// Previously a mock. Now it runs the real data-quality checks on demand,
// shows their recorded results, and reads the media inventory (profile
// photos, stories, video profiles) so an operator can prove what is stored.

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  FileCheck2,
  Image as ImageIcon,
  Play,
  Video,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  DataTable,
  EmptyState,
  Notice,
  Panel,
  Progress,
  SkeletonPage,
  StatTile,
  StatusChip,
  Tabs,
  fmtDateTime,
  fmtNum,
  relTime,
} from "@/components/admin/ui";
import {
  getAdminDataQualityChecks,
  getAdminDashboardWidgets,
  getAdminMediaInventory,
  runAdminDataQualityCheck,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

type MediaInventory = {
  generatedAt?: string;
  profiles?: Record<string, number>;
  stories?: Record<string, number>;
  videoProfiles?: Record<string, number>;
};

export default function DataExportPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"quality" | "media" | "widgets">("quality");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Row[]>([]);
  const [media, setMedia] = useState<MediaInventory>({});
  const [widgets, setWidgets] = useState<Row[]>([]);
  const [runningId, setRunningId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [checkPayload, mediaPayload, widgetPayload] = await Promise.all([
        getAdminDataQualityChecks(),
        getAdminMediaInventory(),
        getAdminDashboardWidgets().catch(() => ({ widgets: [] })),
      ]);
      setChecks(checkPayload.dataQualityChecks || []);
      setMedia((mediaPayload || {}) as MediaInventory);
      setWidgets(widgetPayload.widgets || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load data quality state");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  async function runCheck(id: string) {
    setRunningId(id);
    try {
      await runAdminDataQualityCheck(id);
      toast("Check executed", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Check failed", "danger");
    } finally {
      setRunningId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  const profiles = media.profiles || {};
  const stories = media.stories || {};
  const videos = media.videoProfiles || {};
  const photoCoverage = num(profiles.total) > 0 ? num(profiles.withPhotos) / num(profiles.total) : 0;
  const failingChecks = checks.filter((check) => str(check.last_status) === "fail" || str(check.last_status) === "error");

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Data quality unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Active checks" value={fmtNum(checks.length)} icon={FileCheck2}
          hint={`${failingChecks.length} currently failing`} tone={failingChecks.length > 0 ? "danger" : "ok"} />
        <StatTile label="Malformed photo rows" value={fmtNum(num(profiles.malformedPhotoRecords))} icon={AlertTriangle}
          tone={num(profiles.malformedPhotoRecords) > 0 ? "warn" : "ok"} hint="profiles whose photos column is not a JSON array" />
        <StatTile label="Photo coverage" value={`${(photoCoverage * 100).toFixed(0)}%`} icon={ImageIcon} tone="info"
          hint={`${fmtNum(num(profiles.withPhotos))} of ${fmtNum(num(profiles.total))} profiles have photos`} />
        <StatTile label="Active stories" value={fmtNum(num(stories.active))} icon={Video} tone="ok"
          hint={`${fmtNum(num(stories.expired))} expired awaiting purge`} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "quality", label: "Data quality", count: checks.length },
          { id: "media", label: "Media inventory" },
          { id: "widgets", label: "Dashboard widgets", count: widgets.length },
        ]}
      />

      {tab === "quality" && (
        <Panel title="Data quality checks" icon={FileCheck2} hint="Run a check to evaluate its SQL against the live database">
          {checks.length === 0 ? (
            <EmptyState icon={<FileCheck2 size={18} />} label="No checks configured" hint="Checks are registered by migration; none are active." />
          ) : (
            <DataTable
              rows={checks}
              rowKey={(check) => str(check.id)}
              columns={[
                { key: "name", label: "Check", render: (check) => (
                  <div>
                    <p className="font-medium text-slate-900">{str(check.name)}</p>
                    <p className="text-[11px] text-slate-500">{str(check.description)}</p>
                  </div>
                ) },
                { key: "severity", label: "Severity", render: (check) => <StatusChip status={str(check.severity)} /> },
                { key: "status", label: "Last result", render: (check) => (
                  str(check.last_status)
                    ? <StatusChip status={str(check.last_status)} />
                    : <Chip label="never run" variant="neutral" />
                ) },
                { key: "violations", label: "Violations", align: "right", render: (check) => fmtNum(num(check.last_violation_count)) },
                { key: "ran", label: "Last run", render: (check) => relTime(str(check.last_run_at) || null) },
                { key: "actions", label: "", align: "right", render: (check) => (
                  <Btn size="xs" variant="secondary" icon={<Play size={12} />} disabled={runningId === str(check.id)} onClick={() => void runCheck(str(check.id))}>
                    {runningId === str(check.id) ? "Running…" : "Run"}
                  </Btn>
                ) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "media" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="Profile photos" icon={ImageIcon} hint={media.generatedAt ? `snapshot ${relTime(media.generatedAt)}` : undefined}>
            <div className="space-y-3">
              {[
                { label: "Profiles", value: profiles.total ?? 0 },
                { label: "With photos", value: profiles.withPhotos ?? 0 },
                { label: "Photo references", value: profiles.photoReferences ?? 0 },
                { label: "Malformed rows", value: profiles.malformedPhotoRecords ?? 0 },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between border-b border-slate-100 pb-2 text-[13px] last-border-0">
                  <span className="text-slate-600">{item.label}</span>
                  <span className="font-mono text-slate-900">{fmtNum(num(item.value))}</span>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Stories" icon={Video}>
            <div className="space-y-3">
              {[
                { label: "Total", value: stories.total ?? 0 },
                { label: "Active", value: stories.active ?? 0 },
                { label: "Images", value: stories.images ?? 0 },
                { label: "Videos", value: stories.videos ?? 0 },
                { label: "Expired", value: stories.expired ?? 0 },
                { label: "Hidden", value: stories.hidden ?? 0 },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between border-b border-slate-100 pb-2 text-[13px] last-border-0">
                  <span className="text-slate-600">{item.label}</span>
                  <span className="font-mono text-slate-900">{fmtNum(num(item.value))}</span>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Video profiles" icon={Video}>
            <div className="space-y-3">
              {[
                { label: "Submitted", value: videos.total ?? 0 },
                { label: "Pending review", value: videos.pending ?? 0 },
                { label: "Processing", value: videos.processing ?? 0 },
                { label: "Approved", value: videos.approved ?? 0 },
                { label: "Rejected", value: videos.rejected ?? 0 },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between border-b border-slate-100 pb-2 text-[13px] last-border-0">
                  <span className="text-slate-600">{item.label}</span>
                  <span className="font-mono text-slate-900">{fmtNum(num(item.value))}</span>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {tab === "widgets" && (
        <Panel title="Analytics dashboard widgets" icon={DatabaseBackup} hint="Registered widgets and the permission each one needs">
          {widgets.length === 0 ? (
            <EmptyState icon={<DatabaseBackup size={18} />} label="No widgets registered" hint="Widgets appear once the analytics dashboard is configured." />
          ) : (
            <DataTable
              rows={widgets}
              rowKey={(widget) => str(widget.id)}
              columns={[
                { key: "title", label: "Widget", render: (widget) => <span className="font-medium">{str(widget.title) || str(widget.key)}</span> },
                { key: "type", label: "Type", render: (widget) => <Chip label={str(widget.widget_type)} variant="info" /> },
                { key: "permissions", label: "Permissions", render: (widget) => (
                  <span className="font-mono text-[10px] text-slate-500">
                    {Array.isArray(widget.requiredPermissions) ? widget.requiredPermissions.join(", ") : "—"}
                  </span>
                ) },
                { key: "updated", label: "Updated", render: (widget) => fmtDateTime(str(widget.updated_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}

      <Panel title="Member-facing export parity" icon={CheckCircle2}>
        <p className="text-[13px] leading-relaxed text-slate-600">
          Members request their own export from Settings → Data. This surface is the operator view: the same
          data-quality checks decide whether that export can be trusted, and the media inventory explains what the
          export will and will not contain. A malformed photo row here is a member whose export loses a photo.
        </p>
        <div className="mt-3">
          <Progress value={photoCoverage * 100} tone={photoCoverage > 0.8 ? "ok" : photoCoverage > 0.5 ? "warn" : "danger"} />
        </div>
      </Panel>
    </div>
  );
}