import { useQuery } from "@tanstack/react-query";
import { getDataExportManifest } from "@/lib/api";

export interface DataExport {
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

export interface DataExportManifest {
  exports: DataExport[];
  activeCount: number;
  canRequest: boolean;
}

export function useDataExportManifest() {
  return useQuery<DataExportManifest>({
    queryKey: ["data-export-manifest"],
    queryFn: getDataExportManifest,
    staleTime: 60_000,
  });
}

export function formatExportSize(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return "--";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
