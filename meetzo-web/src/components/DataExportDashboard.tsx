"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2, Clock, Download, FileDown } from "lucide-react";
import { apiFetch } from "@/lib/database";
import { getExportStatusColor, useDataExportManifest, useRequestDataExport } from "@/hooks/useDataExport";

interface ExportRecord {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  format: "json" | "csv";
  size_bytes: number | null;
  completed_at: string | null;
  expires_at: string;
  created_at: string;
}

interface ExportCardProps {
  record: ExportRecord;
  onRequestNew: () => void;
  onDownload: (exportId: string, format: "json" | "csv") => void;
  isDownloading: boolean;
  canRequest: boolean;
}

function ExportCard({ record, onRequestNew, onDownload, isDownloading, canRequest }: ExportCardProps) {
  const t = useTranslations("settingsHub.data");

  const statusText = (): string => {
    switch (record.status) {
      case "completed": return t("statusReady");
      case "processing": return t("statusProcessing");
      case "failed": return t("statusFailed");
      case "pending": return t("statusQueued");
      default: return t("statusUnknown");
    }
  };

  const StatusIcon = () => {
    switch (record.status) {
      case "completed": return <CheckCircle2 className="h-5 w-5 text-emerald-500" />;
      case "processing": return <Clock className="h-5 w-5 animate-spin text-blue-500" />;
      case "failed": return <AlertCircle className="h-5 w-5 text-rose-500" />;
      default: return <Clock className="h-5 w-5 text-amber-500" />;
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <StatusIcon />
          <div>
            <h3 className="text-base font-semibold text-slate-900">{t("title")}</h3>
            <p className={`text-sm ${getExportStatusColor(record.status)}`}>{statusText()}</p>
            <div className="mt-2 space-y-0.5 text-xs text-slate-500">
              <p>{t("format", { format: record.format.toUpperCase() })}</p>
              <p>{t("requested", { date: new Date(record.created_at).toLocaleString() })}</p>
              {record.completed_at && <p>{t("completed", { date: new Date(record.completed_at).toLocaleString() })}</p>}
            </div>
          </div>
        </div>

        {record.status === "completed" && (
          <button
            type="button"
            onClick={() => onDownload(record.id, record.format)}
            disabled={isDownloading}
            className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            <span>{isDownloading ? t("downloading") : t("download")}</span>
          </button>
        )}
        {record.status === "failed" && (
          <button
            type="button"
            onClick={onRequestNew}
            disabled={!canRequest}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("requestAgain")}
          </button>
        )}
      </div>
    </div>
  );
}

export function DataExportDashboard() {
  const t = useTranslations("settingsHub.data");
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<"json" | "csv">("json");
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const { data, isLoading, error } = useDataExportManifest();
  const requestExport = useRequestDataExport();

  const handleRequestExport = async () => {
    setActionError(null);
    try {
      await requestExport.mutateAsync({ format: selectedFormat });
      setShowExportModal(false);
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : t("requestFailed"));
    }
  };

  const handleDownload = async (exportId: string, format: "json" | "csv") => {
    setActionError(null);
    setDownloadingId(exportId);
    try {
      const response = await apiFetch(`/api/me/data-export/${encodeURIComponent(exportId)}/download`);
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error || t("downloadFailed"));
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `meetzo-data-${exportId}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch (downloadError) {
      setActionError(downloadError instanceof Error ? downloadError.message : t("downloadFailed"));
    } finally {
      setDownloadingId(null);
    }
  };

  const exports = data?.exports || [];
  const activeExports = data?.activeCount || 0;
  const canRequest = data?.canRequest ?? true;

  if (isLoading) {
    return (
      <div className="space-y-4">
        <h3 className="text-base font-semibold text-slate-900">{t("title")}</h3>
        <div className="animate-pulse space-y-3">
          {[...Array(3)].map((_, index) => (
            <div key={index} className="h-20 rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-slate-900">{t("title")}</h3>
        <button
          type="button"
          onClick={() => setShowExportModal(true)}
          disabled={!canRequest}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            canRequest ? "bg-slate-900 text-white hover:bg-slate-800" : "cursor-not-allowed bg-slate-100 text-slate-400"
          }`}
        >
          <FileDown className="h-4 w-4" />
          <span>{t("request")}</span>
        </button>
      </div>

      {activeExports > 0 && (
        <p className="text-sm text-slate-600" role="status">
          {t("preparing", { count: activeExports })}
        </p>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {t("loadFailed")}
        </div>
      )}

      {actionError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700" role="alert">
          {actionError}
        </div>
      )}

      {exports.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <FileDown className="mx-auto mb-3 h-10 w-10 text-slate-300" />
          <h4 className="mb-1 text-base font-medium text-slate-900">{t("emptyTitle")}</h4>
          <p className="mx-auto mb-4 max-w-sm text-sm text-slate-500">{t("emptyBody")}</p>
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            disabled={!canRequest}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
          >
            {t("request")}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {exports.map((record) => (
            <ExportCard
              key={record.id}
              record={record}
              onRequestNew={() => setShowExportModal(true)}
              onDownload={handleDownload}
              isDownloading={downloadingId === record.id}
              canRequest={canRequest}
            />
          ))}
        </div>
      )}

      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6">
            <h3 className="mb-2 text-base font-semibold text-slate-900">{t("modalTitle")}</h3>
            <p className="mb-5 text-sm leading-relaxed text-slate-600">{t("modalBody")}</p>

            <div className="space-y-3">
              <p className="text-sm font-medium text-slate-700">{t("formatLabel")}</p>
              <label className="flex cursor-pointer items-center gap-3">
                <input type="radio" name="format" value="json" checked={selectedFormat === "json"} onChange={() => setSelectedFormat("json")} />
                <span className="text-sm text-slate-900">{t("formatJson")}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-3">
                <input type="radio" name="format" value="csv" checked={selectedFormat === "csv"} onChange={() => setSelectedFormat("csv")} />
                <span className="text-sm text-slate-900">{t("formatCsv")}</span>
              </label>
            </div>

            {actionError && (
              <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700" role="alert">
                {actionError}
              </p>
            )}

            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                disabled={requestExport.isPending}
                className="flex-1 rounded-lg bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-200"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={handleRequestExport}
                disabled={requestExport.isPending}
                className="flex-1 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60"
              >
                {requestExport.isPending ? t("requesting") : t("request")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}