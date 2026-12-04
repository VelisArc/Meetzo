"use client";

import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/i18n/navigation";
import { useDataExportManifest, formatExportSize } from "@/hooks/useDataExport";
import { requestDataExport } from "@/lib/api";
import { apiFetch } from "@/lib/database";
import { View, Text, ScrollView, Pressable, ActivityIndicator } from "react-native-web";
import { ArrowLeft, FileDown, Download, Clock, CheckCircle, AlertCircle } from "lucide-react";

export default function DataExportScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<"json" | "csv">("json");
  const [requesting, setRequesting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const { data, isLoading, error } = useDataExportManifest();

  const handleRequestExport = async () => {
    if (requesting) return;
    setRequesting(true);
    setStatusBanner(null);
    try {
      await requestDataExport(selectedFormat);
      await queryClient.invalidateQueries({ queryKey: ["data-export-manifest"] });
      setStatusBanner({ ok: true, text: "Your data export is ready to download." });
      setShowExportModal(false);
    } catch (e) {
      setStatusBanner({
        ok: false,
        text: e instanceof Error ? e.message : "Failed to request data export.",
      });
    } finally {
      setRequesting(false);
    }
  };

  const handleDownloadExport = async (exportId: string, format: "json" | "csv") => {
    if (downloadingId) return;
    setDownloadingId(exportId);
    setStatusBanner(null);
    try {
      const res = await apiFetch(`/api/me/data-export/${encodeURIComponent(exportId)}/download`);
      if (!res.ok) {
        const payload = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error || "Failed to download export.");
      }
      const blob = await res.blob();
      const filename = `meetzo-data-${exportId}.${format}`;
      const mime = format === "csv" ? "text/csv" : "application/json";
      const file = new File([blob], filename, { type: mime });
      if (
        Capacitor.isNativePlatform() &&
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file], title: filename });
      } else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setStatusBanner({ ok: true, text: "Export downloaded." });
      await queryClient.invalidateQueries({ queryKey: ["data-export-manifest"] });
    } catch (e) {
      setStatusBanner({
        ok: false,
        text: e instanceof Error ? e.message : "Failed to download export.",
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const renderExportCard = (exp: {
    id: string;
    status: "pending" | "processing" | "completed" | "failed";
    format: "json" | "csv";
    size_bytes: number | null;
    completed_at: string | null;
    expires_at: string;
    created_at: string;
  }) => {
    const statusIcons = {
      completed: <CheckCircle className="w-5 h-5 text-green-500" />,
      processing: <ActivityIndicator size="small" color="#3b82f6" />,
      failed: <AlertCircle className="w-5 h-5 text-red-500" />,
      pending: <Clock className="w-5 h-5 text-yellow-500" />
    };

    const isDownloading = downloadingId === exp.id;

    return (
      <View key={exp.id} className="bg-white dark:bg-gray-900 rounded-xl p-4 mb-3">
        <View className="flex-row items-start">
          <View className="mt-0.5">
            {statusIcons[exp.status]}
          </View>
          
          <View className="flex-1 ml-3">
            <Text className="font-semibold text-gray-900 dark:text-white text-base">
              Data Export
            </Text>
            
            <Text className="text-sm text-gray-600 dark:text-gray-400">
              {exp.status === "completed" ? "Ready to download" : getStatusDescription(exp.status)}
            </Text>
            
            <View className="flex-row items-center mt-2">
              <Text className="text-xs text-gray-500 dark:text-gray-500 mr-4">
                Format: {exp.format.toUpperCase()}
              </Text>
              
              {exp.size_bytes && (
                <Text className="text-xs text-gray-500 dark:text-gray-500">
                  Size: {formatExportSize(exp.size_bytes)}
                </Text>
              )}
            </View>
            
            {exp.status === "completed" && (
              <Pressable
                onPress={() => void handleDownloadExport(exp.id, exp.format)}
                disabled={Boolean(downloadingId)}
                className={`mt-3 flex-row items-center rounded-lg px-4 py-2 ${isDownloading ? "bg-blue-400" : "bg-blue-600"}`}
              >
                <Download className="w-4 h-4 mr-2 text-white" />
                <Text className="text-white font-medium">
                  {isDownloading ? "Downloading..." : "Download"}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  };

  if (isLoading) {
    return (
      <View className="flex-1 bg-gray-50 dark:bg-gray-900">
        <View className="bg-white dark:bg-gray-900 rounded-xl m-4 p-4">
          <ActivityIndicator size="large" color="#3b82f6" />
          <Text className="text-center text-gray-600 dark:text-gray-400 mt-2">
            Loading data export history...
          </Text>
        </View>
      </View>
    );
  }

  const exports = data?.exports || [];
  const canRequest = data?.canRequest ?? true;

  return (
    <View className="flex-1 bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <View className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
        <View className="flex-row items-center p-4">
          <Pressable onPress={() => router.back()}>
            <ArrowLeft className="w-6 h-6 text-gray-900 dark:text-white" />
          </Pressable>
          <Text className="text-xl font-bold text-gray-900 dark:text-white ml-4">
            Data Export
          </Text>
        </View>
      </View>

      <ScrollView className="flex-1 p-4">
        {statusBanner && (
          <View className={`rounded-lg border p-3 mb-4 ${statusBanner.ok ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"}`}>
            <Text className={`text-sm ${statusBanner.ok ? "text-green-700" : "text-red-700"}`}>{statusBanner.text}</Text>
          </View>
        )}
        {error && (
          <View className="rounded-lg border border-red-200 bg-red-50 p-3 mb-4">
            <Text className="text-sm text-red-700">Could not load export history. Try again later.</Text>
          </View>
        )}
        {/* Can Request Banner */}
        {!canRequest && (
          <View className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3 mb-4">
            <Text className="text-yellow-800 dark:text-yellow-200 text-sm">
              You already have an active export request. Please wait for it to complete.
            </Text>
          </View>
        )}

        {/* Export History */}
        {exports.length === 0 ? (
          <View className="bg-white dark:bg-gray-900 rounded-xl p-8 items-center">
            <FileDown className="w-12 h-12 text-gray-400 mb-4" />
            <Text className="text-lg font-medium text-gray-900 dark:text-white mb-2">
              No export requests yet
            </Text>
            <Text className="text-gray-500 dark:text-gray-400 text-center mb-4">
              Request a data export to download a copy of your account information.
            </Text>
            <Pressable
              onPress={() => setShowExportModal(true)}
              disabled={!canRequest}
              className={`px-6 py-3 rounded-lg ${
                canRequest ? "bg-blue-600" : "bg-gray-100"
              }`}
            >
              <Text className={`font-medium ${
                canRequest ? "text-white" : "text-gray-400"
              }`}>
                Request Export
              </Text>
            </Pressable>
          </View>
        ) : (
          <View className="space-y-3">
            {exports.map(renderExportCard)}
          </View>
        )}

        {/* Request New Export Button */}
        {canRequest && (
          <Pressable
            onPress={() => setShowExportModal(true)}
            className="bg-blue-600 rounded-xl p-4 flex-row items-center justify-center mt-4"
          >
            <FileDown className="w-5 h-5 mr-2" />
            <Text className="text-white font-semibold">Request New Export</Text>
          </Pressable>
        )}
      </ScrollView>

      {/* Export Modal */}
      {showExportModal && (
        <View className="absolute inset-0 bg-black/50 justify-center items-center z-50">
          <View className="bg-white dark:bg-gray-900 rounded-xl p-6 w-full max-w-sm">
            <Text className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Request Data Export
            </Text>
            
            <Text className="text-gray-600 dark:text-gray-400 mb-6">
              Export a copy of all your personal data. Includes profile, matches, preferences.
            </Text>

            <View className="space-y-3 mb-6">
              <Text className="font-medium text-gray-700 dark:text-gray-300">Choose Format</Text>
              
              <Pressable
                onPress={() => setSelectedFormat("json")}
                className={`flex-row items-center p-3 rounded-lg ${
                  selectedFormat === "json" ? "bg-blue-50 dark:bg-blue-900/20" : "bg-gray-50 dark:bg-gray-800"
                }`}
              >
                <View className="w-5 h-5 rounded-full border-2 mr-3" 
                  style={{ borderColor: selectedFormat === "json" ? "#3b82f6" : "#9ca3af" }} 
                />
                <Text className="font-medium text-gray-900 dark:text-white">JSON (Recommended)</Text>
              </Pressable>

              <Pressable
                onPress={() => setSelectedFormat("csv")}
                className={`flex-row items-center p-3 rounded-lg ${
                  selectedFormat === "csv" ? "bg-blue-50 dark:bg-blue-900/20" : "bg-gray-50 dark:bg-gray-800"
                }`}
              >
                <View className="w-5 h-5 rounded-full border-2 mr-3"
                  style={{ borderColor: selectedFormat === "csv" ? "#3b82f6" : "#9ca3af" }}
                />
                <Text className="font-medium text-gray-900 dark:text-white">CSV</Text>
              </Pressable>
            </View>

            <View className="flex-row space-x-3">
              <Pressable
                onPress={() => setShowExportModal(false)}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg"
              >
                <Text className="text-center text-gray-700 dark:text-gray-300">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleRequestExport}
                className="flex-1 bg-blue-600 rounded-lg px-4 py-2"
              >
                <Text className="text-center text-white font-semibold">Request Export</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

function getStatusDescription(status: string): string {
  switch (status) {
    case "completed": return "Export ready to download";
    case "processing": return "Preparing your data...";
    case "failed": return "Export failed. Try again.";
    case "pending": return "Export queued for processing";
    default: return "Unknown status";
  }
}

