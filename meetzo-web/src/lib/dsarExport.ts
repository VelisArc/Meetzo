import { apiFetch } from "@/lib/api";

export async function downloadDsarExport(id: string, format: string): Promise<void> {
  const response = await apiFetch(`/api/privacy/dsar/${encodeURIComponent(id)}/download`);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error || "Could not download this export.");
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `meetzo-dsar-${id}.${format === "csv" ? "csv" : "json"}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
