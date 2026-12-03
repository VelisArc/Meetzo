import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/api";

interface DataExport {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  format: "json" | "csv";
  size_bytes: number | null;
  file_key: string | null;
  completed_at: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

interface DataExportManifest {
  exports: DataExport[];
  activeCount: number;
  canRequest: boolean;
}

interface RequestExportParams {
  format?: "json" | "csv";
  includeSensitive?: boolean;
}

const fetchExportManifest = async (): Promise<DataExportManifest> => {
  const response = await fetch(getApiUrl("/api/me/data-export"), { credentials: "include" });
  if (!response.ok) throw new Error("Failed to fetch export manifest");
  return response.json();
};

const requestExport = async (params?: RequestExportParams): Promise<{ ok: boolean; exportId: string; status: string }> => {
  const response = await fetch(getApiUrl("/api/me/data-export"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(params || {}),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to request data export");
  }
  return response.json();
};

export function useDataExportManifest() {
  return useQuery({
    queryKey: ["data-export-manifest"],
    queryFn: fetchExportManifest,
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useRequestDataExport() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: requestExport,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["data-export-manifest"] });
    },
  });
}

export function formatExportSize(bytes: number | null): string {
  if (bytes === null || bytes === 0) return "--";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function getExportStatusColor(status: string): string {
  switch (status) {
    case "completed":
      return "text-green-600";
    case "processing":
      return "text-blue-600";
    case "failed":
      return "text-red-600";
    case "pending":
      return "text-yellow-600";
    default:
      return "text-gray-600";
  }
}

export function getExportStatusIcon(status: string): string {
  switch (status) {
    case "completed":
      return "✅";
    case "processing":
      return "⏳";
    case "failed":
      return "❌";
    case "pending":
      return "📋";
    default:
      return "❓";
  }
}