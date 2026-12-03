"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDataExportManifest, formatExportSize } from "@/hooks/useDataExport";
import { requestDataExport } from "@/lib/api";
import { View, Text, ScrollView, Pressable, ActivityIndicator } from "react-native-web";
import { ArrowLeft, FileDown, Download, Clock, CheckCircle, AlertCircle } from "lucide-react";

export default function DataExportScreen() {
  const router = useRouter();
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<"json" | "csv">("json");

  const { data, isLoading, error } = useDataExportManifest();

  const handleRequestExport = async () => {
    try {
      await requestDataExport(selectedFormat);
      window.alert("Your data export will be ready shortly.");
      setShowExportModal(false);
    } catch {
      window.alert("Failed to request data export.");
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

    return (
      <View key={exp.id} className="bg-white dark:bg-gray-900 rounded-xl p-4 mb-3">
        <View className="flex-row items-start">
          <View className="mt-0.5">
            {statusIcons[exp.status] as JSX.Element}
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
              <Pressable className="mt-3 flex-row items-center bg-blue-600 rounded-lg px-4 py-2">
                <Download className="w-4 h-4 mr-2" />
                <Text className="text-white font-medium">Download</Text>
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

