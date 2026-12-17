"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, Clock3, Filter, Loader2, Plus, RefreshCw, Users } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { Btn, Chip, Modal, Panel, SkeletonPage, fmtDateTime, fmtNum, inputCls } from "@/components/admin/ui";
import { getAdminSegmentMembers, setAdminStaticSegmentMembers } from "@/lib/adminApi";
import { apiFetch } from "@/lib/database";

type FilterSchema = { field: string; operators: string[]; value: string };
type FilterDefinition = { field: string; operator: string; value: unknown };
type SegmentDefinition = { logic: "and" | "or"; filters: FilterDefinition[] };
type Segment = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  is_dynamic: number | boolean;
  estimated_size: number | null;
  last_computed_at: string | null;
  refresh_status: "idle" | "running" | "ok" | "error";
  last_refresh_error_code: string | null;
  definition: SegmentDefinition | null;
};
type DraftFilter = { id: string; field: string; operator: string; value: string; min: string; max: string };

function newFilter(field = "age", index = 0): DraftFilter {
  return { id: `${Date.now()}-${index}`, field, operator: field === "age" ? "gte" : "eq", value: field === "age" ? "18" : "", min: "18", max: "35" };
}

function filterValue(draft: DraftFilter): unknown {
  if (draft.field === "age" && draft.operator === "between") return [Number(draft.min), Number(draft.max)];
  if (draft.operator === "within_days" || draft.field === "age") return Number(draft.value);
  if (draft.operator === "in") return draft.value.split(",").map((value) => value.trim()).filter(Boolean);
  if (draft.field === "verified" || draft.field === "hasPhotos") return draft.value === "true";
  return draft.value.trim();
}

function filterSummary(filter: FilterDefinition): string {
  const value = Array.isArray(filter.value) ? filter.value.join("–") : String(filter.value);
  return `${filter.field} ${filter.operator.replaceAll("_", " ")} ${value}`;
}

function isDynamic(segment: Segment): boolean {
  return Number(segment.is_dynamic) === 1;
}

export default function AudienceStudioPage() {
  const { toast } = useAdmin();
  const [segments, setSegments] = useState<Segment[]>([]);
  const [schema, setSchema] = useState<FilterSchema[]>([]);
  const [logic, setLogic] = useState<"and" | "or">("and");
  const [draftFilters, setDraftFilters] = useState<DraftFilter[]>([newFilter()]);
  const [key, setKey] = useState("");
  const [editingSegmentId, setEditingSegmentId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [memberSegment, setMemberSegment] = useState<Segment | null>(null);
  const [segmentMembers, setSegmentMembers] = useState<Array<Record<string, unknown>>>([]);
  const [memberUidsInput, setMemberUidsInput] = useState("");
  const [membersBusy, setMembersBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [segmentResponse, schemaResponse] = await Promise.all([
        apiFetch("/api/admin/analytics/segments", { cache: "no-store" }),
        apiFetch("/api/admin/analytics/segments/schema", { cache: "no-store" }),
      ]);
      const [segmentBody, schemaBody] = await Promise.all([
        segmentResponse.json().catch(() => ({})) as Promise<{ segments?: Segment[]; error?: string }>,
        schemaResponse.json().catch(() => ({})) as Promise<{ filters?: FilterSchema[]; error?: string }>,
      ]);
      if (!segmentResponse.ok) throw new Error(segmentBody.error || "Could not load audience segments");
      if (!schemaResponse.ok) throw new Error(schemaBody.error || "Could not load filter definitions");
      setSegments(Array.isArray(segmentBody.segments) ? segmentBody.segments : []);
      setSchema(Array.isArray(schemaBody.filters) ? schemaBody.filters : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load audience segments");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const dynamicCount = useMemo(() => segments.filter(isDynamic).length, [segments]);
  const pendingCount = useMemo(() => segments.filter((segment) => isDynamic(segment) && ["idle", "running", "error"].includes(segment.refresh_status)).length, [segments]);

  function changeFilter(id: string, patch: Partial<DraftFilter>) {
    setDraftFilters((current) => current.map((filter) => {
      if (filter.id !== id) return filter;
      if (patch.field) {
        const definition = schema.find((item) => item.field === patch.field);
        const booleanField = patch.field === "verified" || patch.field === "hasPhotos";
        return { ...filter, ...patch, operator: definition?.operators[0] || "eq", value: booleanField ? "true" : "" };
      }
      return { ...filter, ...patch };
    }));
  }

  function editSegment(segment: Segment) {
    if (!isDynamic(segment) || !segment.definition?.filters?.length) return;
    setEditingSegmentId(segment.id);
    setKey(segment.key);
    setName(segment.name);
    setDescription(segment.description || "");
    setLogic(segment.definition.logic === "or" ? "or" : "and");
    setDraftFilters(segment.definition.filters.map((filter, index) => {
      const range = filter.field === "age" && filter.operator === "between" && Array.isArray(filter.value) ? filter.value : null;
      return {
        id: `${Date.now()}-${index}`,
        field: filter.field,
        operator: filter.operator,
        value: Array.isArray(filter.value) ? filter.value.join(", ") : String(filter.value ?? ""),
        min: range ? String(range[0]) : "18",
        max: range ? String(range[1]) : "35",
      };
    }));
    setNotice(`Editing ${segment.name}. Save to recompute its membership.`);
    document.getElementById("audience-builder")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function cancelEdit() {
    setEditingSegmentId(null); setKey(""); setName(""); setDescription(""); setLogic("and"); setDraftFilters([newFilter()]); setNotice("");
  }

  async function createSegment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const definition: SegmentDefinition = {
        logic,
        filters: draftFilters.map((filter) => ({ field: filter.field, operator: filter.operator, value: filterValue(filter) })),
      };
      const path = editingSegmentId
        ? `/api/admin/analytics/segments/${encodeURIComponent(editingSegmentId)}`
        : "/api/admin/analytics/segments";
      const response = await apiFetch(path, {
        method: editingSegmentId ? "PUT" : "POST",
        body: JSON.stringify(editingSegmentId
          ? { name: name.trim(), description: description.trim(), definition }
          : { key: key.trim(), name: name.trim(), description: description.trim(), isDynamic: true, definition }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; segment?: Segment };
      if (!response.ok) throw new Error(result.error || "Could not create the audience segment");
      const wasEditing = editingSegmentId !== null;
      setNotice(response.status === 202 ? "Segment saved; the refresh is queued." : wasEditing ? "Segment updated and membership recomputed." : "Segment created and membership computed.");
      setEditingSegmentId(null); setKey(""); setName(""); setDescription(""); setDraftFilters([newFilter()]); setLogic("and");
      await load();
      toast(wasEditing ? "Audience segment updated" : "Audience segment created", "ok");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the audience segment");
    } finally {
      setSaving(false);
    }
  }

  async function refreshSegment(segment: Segment) {
    if (!isDynamic(segment) || refreshingId) return;
    setRefreshingId(segment.id); setError("");
    try {
      const response = await apiFetch(`/api/admin/analytics/segments/${encodeURIComponent(segment.id)}/refresh`, { method: "POST", body: "{}" });
      const result = await response.json().catch(() => ({})) as { error?: string; memberCount?: number };
      if (!response.ok) throw new Error(result.error || "Could not refresh this segment");
      setNotice(`${segment.name} refreshed with ${fmtNum(Number(result.memberCount) || 0)} members.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh this segment");
    } finally {
      setRefreshingId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-black"><Users className="h-6 w-6 text-emerald-700" />Audience studio</h1>
          <p className="mt-1 max-w-3xl text-sm text-[#555555]">Create reusable, privacy-conscious audience rules for feature flags and experiments. Dynamic membership refreshes on save and every six hours.</p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 border border-[#888888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3]"><RefreshCw className="h-4 w-4" />Refresh list</button>
      </header>

      {error && <div role="alert" className="flex items-start gap-2 border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div role="status" className="border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="border border-[#d8d8d8] bg-white p-4"><p className="text-xs uppercase tracking-wide text-[#666]">All segments</p><p className="mt-2 text-2xl font-semibold text-black">{fmtNum(segments.length)}</p></div>
        <div className="border border-[#d8d8d8] bg-white p-4"><p className="text-xs uppercase tracking-wide text-[#666]">Dynamic</p><p className="mt-2 text-2xl font-semibold text-black">{fmtNum(dynamicCount)}</p></div>
        <div className="border border-[#d8d8d8] bg-white p-4"><p className="text-xs uppercase tracking-wide text-[#666]">Needs refresh or review</p><p className="mt-2 text-2xl font-semibold text-black">{fmtNum(pendingCount)}</p></div>
      </div>

      <Panel title={editingSegmentId ? "Edit dynamic segment" : "New dynamic segment"} icon={Filter} hint="Filters are validated on the server and combined using the logic you choose.">
        <div id="audience-builder" />
        <form onSubmit={(event) => void createSegment(event)} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-semibold text-[#333]">Segment key
              <input required pattern="[A-Za-z0-9][A-Za-z0-9_-]{1,63}" value={key} onChange={(event) => setKey(event.target.value)} maxLength={64} placeholder="recent-premium" disabled={editingSegmentId !== null} className="mt-1.5 min-h-11 w-full border border-[#999] bg-white px-3 text-sm text-black outline-none focus:border-emerald-700 disabled:bg-[#eee]" />
            </label>
            <label className="text-xs font-semibold text-[#333]">Display name
              <input required value={name} onChange={(event) => setName(event.target.value)} maxLength={120} className="mt-1.5 min-h-11 w-full border border-[#999] bg-white px-3 text-sm text-black outline-none focus:border-emerald-700" />
            </label>
            <label className="text-xs font-semibold text-[#333] md:col-span-2">Description
              <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} className="mt-1.5 min-h-11 w-full border border-[#999] bg-white px-3 text-sm text-black outline-none focus:border-emerald-700" />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-y border-[#e5e5e5] py-3">
            <span className="text-sm font-semibold text-black">Match</span>
            <select value={logic} onChange={(event) => setLogic(event.target.value as "and" | "or")} className="min-h-10 border border-[#999] bg-white px-3 text-sm text-black">
              <option value="and">all conditions</option><option value="or">any condition</option>
            </select>
            <span className="text-xs text-[#555]">Choose up to 20 conditions.</span>
          </div>

          <div className="space-y-2">
            {draftFilters.map((filter, index) => {
              const fieldSchema = schema.find((item) => item.field === filter.field);
              const booleanField = filter.field === "verified" || filter.field === "hasPhotos";
              const numericField = filter.field === "age" || filter.operator === "within_days";
              return (
                <div key={filter.id} className="grid gap-2 border border-[#e5e5e5] bg-[#fafafa] p-3 sm:grid-cols-[minmax(140px,1fr)_minmax(130px,1fr)_minmax(180px,1.5fr)_auto] sm:items-end">
                  <label className="text-[11px] font-semibold text-[#555]">Condition {index + 1}
                    <select value={filter.field} onChange={(event) => changeFilter(filter.id, { field: event.target.value })} className="mt-1 block min-h-10 w-full border border-[#999] bg-white px-2 text-sm text-black">
                      {schema.map((item) => <option key={item.field} value={item.field}>{item.field}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] font-semibold text-[#555]">Operator
                    <select value={filter.operator} onChange={(event) => changeFilter(filter.id, { operator: event.target.value })} className="mt-1 block min-h-10 w-full border border-[#999] bg-white px-2 text-sm text-black">
                      {(fieldSchema?.operators || []).map((operator) => <option key={operator} value={operator}>{operator.replaceAll("_", " ")}</option>)}
                    </select>
                  </label>
                  {filter.field === "age" && filter.operator === "between" ? (
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] font-semibold text-[#555]">Minimum<input type="number" min={18} max={100} required value={filter.min} onChange={(event) => changeFilter(filter.id, { min: event.target.value })} className="mt-1 block min-h-10 w-full border border-[#999] bg-white px-2 text-sm text-black" /></label>
                      <label className="text-[11px] font-semibold text-[#555]">Maximum<input type="number" min={18} max={100} required value={filter.max} onChange={(event) => changeFilter(filter.id, { max: event.target.value })} className="mt-1 block min-h-10 w-full border border-[#999] bg-white px-2 text-sm text-black" /></label>
                    </div>
                  ) : booleanField ? (
                    <label className="text-[11px] font-semibold text-[#555]">Value
                      <select value={filter.value || "true"} onChange={(event) => changeFilter(filter.id, { value: event.target.value })} className="mt-1 block min-h-10 w-full border border-[#999] bg-white px-2 text-sm text-black"><option value="true">Yes</option><option value="false">No</option></select>
                    </label>
                  ) : (
                    <label className="text-[11px] font-semibold text-[#555]">Value
                      <input required type={numericField ? "number" : "text"} min={filter.field === "age" ? 18 : filter.operator === "within_days" ? 1 : undefined} max={filter.field === "age" ? 100 : filter.operator === "within_days" ? 3650 : undefined} value={filter.value} onChange={(event) => changeFilter(filter.id, { value: event.target.value })} placeholder={filter.operator === "in" ? "Comma-separated values" : fieldSchema?.value} className="mt-1 block min-h-10 w-full border border-[#999] bg-white px-2 text-sm text-black" />
                    </label>
                  )}
                  <button type="button" onClick={() => setDraftFilters((current) => current.filter((item) => item.id !== filter.id))} disabled={draftFilters.length === 1} className="min-h-10 border border-[#aaa] px-3 text-xs text-[#333] hover:bg-white disabled:opacity-40">Remove</button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setDraftFilters((current) => current.length < 20 ? [...current, newFilter("city", current.length)] : current)} disabled={draftFilters.length >= 20 || schema.length === 0} className="inline-flex min-h-10 items-center gap-2 border border-[#888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3] disabled:opacity-50"><Plus className="h-4 w-4" />Add condition</button>
            <Btn type="submit" variant="primary" size="md" disabled={saving || schema.length === 0}
              icon={saving ? <Loader2 size={16} className="animate-spin" /> : editingSegmentId ? <RefreshCw size={16} /> : <Plus size={16} />}
            >
              {editingSegmentId ? "Save and recompute" : "Create and compute"}
            </Btn>
            {editingSegmentId && <button type="button" onClick={cancelEdit} disabled={saving} className="min-h-10 border border-[#888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3]">Cancel edit</button>}
          </div>
        </form>
      </Panel>

      <Panel title="Saved segments" icon={Users} hint="Dynamic segments refresh every six hours and whenever their definition changes.">
        {segments.length === 0 ? <p className="py-5 text-sm text-[#555]">No audience segments yet. Create one above to use it in feature flags or experiment targeting.</p> : (
          <div className="space-y-3">
            {segments.map((segment) => {
              const dynamic = isDynamic(segment);
              const statusTone = segment.refresh_status === "ok" ? "ok" : segment.refresh_status === "error" ? "danger" : segment.refresh_status === "running" ? "info" : "neutral";
              return (
                <article key={segment.id} className="border border-[#d8d8d8] bg-white p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold text-black">{segment.name}</h3><code className="border border-[#ddd] bg-[#f7f7f7] px-1.5 py-0.5 text-[11px] text-[#333]">{segment.key}</code><Chip tone={dynamic ? statusTone : "neutral"}>{dynamic ? segment.refresh_status || "idle" : "static"}</Chip></div>
                      {segment.description && <p className="mt-1 text-sm text-[#555]">{segment.description}</p>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={async () => {
                        setMemberSegment(segment);
                        setMembersBusy(true);
                        try {
                          const res = await getAdminSegmentMembers(segment.id, { limit: 100 });
                          setSegmentMembers(res.members || []);
                        } catch { setSegmentMembers([]); }
                        finally { setMembersBusy(false); }
                      }} className="min-h-10 border border-[#888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3]">Members</button>
                      {dynamic && <><button type="button" onClick={() => editSegment(segment)} className="min-h-10 border border-[#888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3]">Edit</button><button type="button" onClick={() => void refreshSegment(segment)} disabled={refreshingId !== null} className="inline-flex min-h-10 items-center gap-2 border border-[#888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3] disabled:opacity-50"><RefreshCw className={refreshingId === segment.id ? "h-4 w-4 animate-spin" : "h-4 w-4"} />Refresh</button></>}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#555]">
                    <span className="inline-flex items-center gap-1"><Users size={14} />{fmtNum(Number(segment.estimated_size) || 0)} members</span>
                    <span className="inline-flex items-center gap-1"><Clock3 size={14} />Last computed {fmtDateTime(segment.last_computed_at)}</span>
                  </div>
                  {dynamic && segment.refresh_status === "error" && <p role="alert" className="mt-3 text-xs text-rose-700">Refresh failed{segment.last_refresh_error_code ? ` (${segment.last_refresh_error_code})` : ""}. Check the filter values or request another refresh.</p>}
                  {segment.definition?.filters?.length ? <div className="mt-3 flex flex-wrap gap-1.5">{segment.definition.filters.map((filter, index) => <span key={`${segment.id}-${index}`} className="border border-[#e5e5e5] bg-[#fafafa] px-2 py-1 text-[11px] text-[#333]">{filterSummary(filter)}</span>)}</div> : null}
                </article>
              );
            })}
          </div>
        )}
      </Panel>

      <Modal open={Boolean(memberSegment)} onClose={() => setMemberSegment(null)} title={memberSegment ? `Members: ${memberSegment.name}` : "Segment members"}>
        <div className="space-y-4">
          {memberSegment && !isDynamic(memberSegment) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const uids = memberUidsInput.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
                if (!uids.length) return;
                setMembersBusy(true);
                try {
                  await setAdminStaticSegmentMembers(memberSegment.id, uids, false);
                  setMemberUidsInput("");
                  const res = await getAdminSegmentMembers(memberSegment.id, { limit: 100 });
                  setSegmentMembers(res.members || []);
                  await load();
                  toast("Static segment members updated", "ok");
                } catch (cause) {
                  toast(cause instanceof Error ? cause.message : "Failed to add members", "danger");
                } finally {
                  setMembersBusy(false);
                }
              }}
              className="flex gap-2"
            >
              <input className={inputCls} value={memberUidsInput} onChange={(e) => setMemberUidsInput(e.target.value)} placeholder="Add member UIDs (comma-separated)…" />
              <Btn type="submit" variant="primary" disabled={membersBusy}>Add</Btn>
            </form>
          )}
          {membersBusy ? (
            <p className="text-xs text-primary-muted">Loading members…</p>
          ) : segmentMembers.length === 0 ? (
            <p className="text-xs text-primary-muted">No members currently in this segment.</p>
          ) : (
            <div className="space-y-1.5">
              {segmentMembers.map((m) => (
                <div key={String(m.uid)} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                  <div>
                    <strong className="text-primary">{String(m.full_name || m.uid)}</strong>
                    <p className="font-mono text-[11px] text-primary-muted">{String(m.uid)}</p>
                  </div>
                  <span className="text-primary-muted">{fmtDateTime(String(m.added_at || ""))}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
