import { useState } from "react";
import { useDataExportManifest, useRequestDataExport, getExportStatusColor } from "@/hooks/useDataExport";
import { getApiUrl } from "@/lib/api";
import { Download, AlertCircle, CheckCircle, Clock, FileDown } from "lucide-react";

interface ExportCardProps {
  export: {
    id: string;
    status: "pending" | "processing" | "completed" | "failed";
    format: "json" | "csv";
    size_bytes: number | null;
    completed_at: string | null;
    expires_at: string;
    created_at: string;
  };
  onRequestNew: () => void;
  onDownload: (exportId: string, format: "json" | "csv") => void;
  isDownloading: boolean;
  canRequest: boolean;
}

function ExportCard({ export: exp, onRequestNew, onDownload, isDownloading, canRequest }: ExportCardProps) {
  const getStatusDisplay = () => {
    switch (exp.status) {
      case "completed":
        return "Your data export is ready";
      case "processing":
        return "Preparing your data export...";
      case "failed":
        return "Export failed. Please try again.";
      case "pending":
        return "Export queued for processing";
      default:
        return "Unknown status";
    }
  };

  const renderStatusIcon = () => {
    switch (exp.status) {
      case "completed":
        return <CheckCircle className="w-5 h-5 text-green-500" />;
      case "processing":
        return <Clock className="w-5 h-5 text-blue-500 animate-spin" />;
      case "failed":
        return <AlertCircle className="w-5 h-5 text-red-500" />;
      default:
        return <Clock className="w-5 h-5 text-yellow-500" />;
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <div className="flex items-start justify-between">
        <div className="flex items-start space-x-3">
          {renderStatusIcon()}
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              Data Export
            </h3>
            <p className={`text-sm ${getExportStatusColor(exp.status)}`}>
              {getStatusDisplay()}
            </p>
            <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              <p>Format: {exp.format.toUpperCase()}</p>
              <p>Requested: {new Date(exp.created_at).toLocaleString()}</p>
              {exp.completed_at && (
                <p>Completed: {new Date(exp.completed_at).toLocaleString()}</p>
              )}
            </div>
          </div>
        </div>
        
        {exp.status === "completed" && (
          <button
            type="button"
            onClick={() => onDownload(exp.id, exp.format)}
            disabled={isDownloading}
            className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:cursor-wait disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            <span>{isDownloading ? "Downloading…" : "Download"}</span>
          </button>
        )}
        {exp.status === "failed" && (
          <button
            type="button"
            onClick={onRequestNew}
            disabled={!canRequest}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:text-gray-200"
          >
            Request again
          </button>
        )}
      </div>
    </div>
  );
}

export function DataExportDashboard() {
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
      setActionError(requestError instanceof Error ? requestError.message : "Failed to request data export.");
    }
  };

  const handleDownload = async (exportId: string, format: "json" | "csv") => {
    setActionError(null);
    setDownloadingId(exportId);
    try {
      const response = await fetch(getApiUrl(`/api/me/data-export/${encodeURIComponent(exportId)}/download`), {
        credentials: "include",
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error || "Failed to download your data export.");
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
      setActionError(downloadError instanceof Error ? downloadError.message : "Failed to download your data export.");
    } finally {
      setDownloadingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h3 className="text-xl font-bold text-gray-900 dark:text-white">Data Export</h3>
        </div>
        <div className="animate-pulse space-y-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
            <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded mb-4"></div>
            <div className="space-y-3">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="h-4 bg-gray-200 dark:bg-gray-700 rounded"></div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const exports = data?.exports || [];
  const activeExports = data?.activeCount || 0;
  const canRequest = data?.canRequest ?? true;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-xl font-bold text-gray-900 dark:text-white">Data Export</h3>
        <button
          onClick={() => setShowExportModal(true)}
          disabled={!canRequest}
          className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-colors ${
            canRequest
              ? "bg-blue-600 text-white hover:bg-blue-700"
              : "bg-gray-100 text-gray-400 cursor-not-allowed"
          }`}
        >
          <FileDown className="w-4 h-4" />
          <span>Request Export</span>
        </button>
      </div>
      {activeExports > 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-300" role="status">
          {activeExports} export{activeExports === 1 ? " is" : "s are"} being prepared.
        </p>
      )}

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-red-600 dark:text-red-400 text-sm">
            Failed to load export history. Please try again.
          </p>
        </div>
      )}

      {actionError && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4" role="alert">
          <p className="text-red-600 dark:text-red-400 text-sm">{actionError}</p>
        </div>
      )}

      {exports.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8 text-center">
          <FileDown className="w-12 h-12 text-gray-400 mx-auto mb-4" />
          <h4 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
            No export requests yet
          </h4>
          <p className="text-gray-500 dark:text-gray-400 mb-4">
            Request a data export to download a copy of your account information.
          </p>
          <button
            onClick={() => setShowExportModal(true)}
            disabled={!canRequest}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            Request Export
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {exports.map((exp) => (
            <ExportCard
              key={exp.id}
              export={exp}
              onRequestNew={() => setShowExportModal(true)}
              onDownload={handleDownload}
              isDownloading={downloadingId === exp.id}
              canRequest={canRequest}
            />
          ))}
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Request Data Export
            </h3>
            <p className="text-gray-600 dark:text-gray-400 mb-6">
              Export a copy of your personal data, including your profile, matches, chat activity, account history, and preferences.
            </p>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Format
                </label>
                <div className="space-y-2">
                  <label className="flex items-center space-x-3 cursor-pointer">
                    <input
                      type="radio"
                      name="format"
                      value="json"
                      checked={selectedFormat === "json"}
                      onChange={() => setSelectedFormat("json")}
                      className="text-blue-600"
                    />
                    <span className="text-gray-900 dark:text-white">JSON (Recommended)</span>
                  </label>
                  <label className="flex items-center space-x-3 cursor-pointer">
                    <input
                      type="radio"
                      name="format"
                      value="csv"
                      checked={selectedFormat === "csv"}
                      onChange={() => setSelectedFormat("csv")}
                      className="text-blue-600"
                    />
                    <span className="text-gray-900 dark:text-white">CSV</span>
                  </label>
                </div>
              </div>

            </div>

            {actionError && (
              <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300" role="alert">
                {actionError}
              </p>
            )}

            <div className="flex space-x-3 mt-6">
              <button
                onClick={() => setShowExportModal(false)}
                disabled={requestExport.isPending}
                className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleRequestExport}
                disabled={requestExport.isPending}
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:cursor-wait disabled:opacity-60"
              >
                {requestExport.isPending ? "Requesting…" : "Request Export"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
