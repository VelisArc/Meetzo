"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Image as ImageIcon,
  RefreshCw,
  ShieldAlert,
  Video,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { Chip, Panel, SkeletonPage, StatTile, fmtNum } from "@/components/admin/ui";
import { apiFetch } from "@/lib/database";

interface MediaInventory {
  generatedAt: string;
  profiles: {
    total: number;
    withPhotos: number;
    photoReferences: number;
    malformedPhotoRecords: number;
  };
  stories: {
    total: number;
    images: number;
    videos: number;
    active: number;
    expired: number;
    hidden: number;
  };
  videoProfiles: {
    total: number;
    pending: number;
    processing: number;
    approved: number;
    rejected: number;
  };
}

function CountRow({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "ok" | "warn" | "danger";
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 border-b border-[#e5e5e5] py-2.5 last:border-0">
      <span className="text-sm text-[#333333]">{label}</span>
      <Chip tone={tone}>{fmtNum(value)}</Chip>
    </div>
  );
}

export default function MediaProcessingPage() {
  const [data, setData] = useState<MediaInventory | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const fetchData = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const response = await apiFetch("/api/admin/analytics/media-inventory", {
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({})) as MediaInventory & { error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to load media inventory");
      setData(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load media inventory");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);
  useAdminRefreshSignal(fetchData);

  if (loading && !data) return <SkeletonPage />;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-black">
            <ImageIcon className="h-6 w-6 text-emerald-700" />
            Media inventory
          </h1>
          <p className="mt-1 text-sm text-[#555555]">
            Live counts from persisted profile photos, stories, and video profiles.
          </p>
          {data && (
            <p className="mt-1 font-mono text-[10px] text-[#666666]">
              Updated {new Date(data.generatedAt).toLocaleString()}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={refreshing}
          aria-label="Refresh media inventory"
          className="inline-flex min-h-10 items-center gap-2 border border-[#888888] bg-white px-3 text-sm font-medium text-black hover:bg-[#f3f3f3] disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          Refresh
        </button>
      </header>

      {error && (
        <div role="alert" className="flex items-start gap-2 border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!data ? (
        <Panel title="Inventory unavailable" icon={AlertCircle}>
          <p className="text-sm text-[#555555]">Refresh the report to try again.</p>
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile title="Profile photo references" value={fmtNum(data.profiles.photoReferences)} icon={ImageIcon} />
            <StatTile title="Stored stories" value={fmtNum(data.stories.total)} icon={Clock3} />
            <StatTile title="Video profiles" value={fmtNum(data.videoProfiles.total)} icon={Video} />
            <StatTile title="Pending video review" value={fmtNum(data.videoProfiles.pending)} icon={ShieldAlert} />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Panel title="Profile photo records" icon={ImageIcon} hint="Aggregated from profile photo arrays">
              <CountRow label="Profiles" value={data.profiles.total} />
              <CountRow label="Profiles with photos" value={data.profiles.withPhotos} />
              <CountRow label="Photo references" value={data.profiles.photoReferences} />
              <CountRow
                label="Malformed photo records"
                value={data.profiles.malformedPhotoRecords}
                tone={data.profiles.malformedPhotoRecords > 0 ? "danger" : "ok"}
              />
            </Panel>

            <Panel title="Story media" icon={Clock3} hint="Deleted stories are excluded">
              <CountRow label="Image stories" value={data.stories.images} />
              <CountRow label="Video stories" value={data.stories.videos} />
              <CountRow label="Currently active" value={data.stories.active} tone="ok" />
              <CountRow label="Expired" value={data.stories.expired} />
              <CountRow label="Hidden" value={data.stories.hidden} />
            </Panel>

            <Panel title="Video profile review" icon={Video} hint="Current moderation state">
              <CountRow label="Pending" value={data.videoProfiles.pending} tone={data.videoProfiles.pending > 0 ? "warn" : "neutral"} />
              <CountRow label="Processing" value={data.videoProfiles.processing} />
              <CountRow label="Approved" value={data.videoProfiles.approved} tone="ok" />
              <CountRow label="Rejected" value={data.videoProfiles.rejected} />
              <CountRow label="Total video profiles" value={data.videoProfiles.total} />
            </Panel>
          </div>

          <Panel
            title="Record quality"
            icon={data.profiles.malformedPhotoRecords > 0 ? AlertCircle : CheckCircle2}
            hint="No member identifiers or media URLs are returned by this report"
          >
            <p className="text-sm text-[#333333]">
              {data.profiles.malformedPhotoRecords > 0
                ? fmtNum(data.profiles.malformedPhotoRecords) + " profile photo records need data cleanup."
                : "Profile photo records are valid JSON arrays."}
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}
