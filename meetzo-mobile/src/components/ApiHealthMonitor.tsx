import { useApiHealth, useApiHealthSummary, getStatusColor, formatResponseTime } from "@/hooks/useApiHealth";
import { RefreshCw, AlertCircle, CheckCircle, Clock } from "lucide-react";
import { View, Text, ActivityIndicator } from "react-native-web";

interface ApiHealthMonitorProps {
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function ApiHealthMonitor({ refreshing = false, onRefresh }: ApiHealthMonitorProps) {
  const { data: health, isLoading, error } = useApiHealth();
  const { data: summary } = useApiHealthSummary();

  if (isLoading) {
    return (
      <View className="bg-white dark:bg-gray-900 rounded-xl p-6">
        <ActivityIndicator size="large" color="#3b82f6" />
        <Text className="text-center text-gray-600 dark:text-gray-400 mt-2">
          Loading API health...
        </Text>
      </View>
    );
  }

  const errorRate = health?.errorRate || 0;
  const isHealthy = errorRate < 5;

  return (
    <View className="bg-white dark:bg-gray-900 rounded-xl shadow-lg p-6">
      <View className="flex-row items-center justify-between mb-4">
        <Text className="text-lg font-semibold text-gray-900 dark:text-white">
          API Health
        </Text>
        <button type="button" aria-label="Refresh API health" onClick={onRefresh} disabled={!onRefresh || refreshing} className="rounded p-1 text-gray-500 disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </View>

      {error && (
        <View className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 mb-4">
          <Text className="text-red-600 dark:text-red-400 text-sm">
            Failed to load API health data
          </Text>
        </View>
      )}

      {health ? (
        <>
          {/* Overview Stats */}
          <View className="grid grid-cols-3 gap-4 mb-6">
            <View className="items-center p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
              <Text className="text-2xl font-bold text-gray-900 dark:text-white">
                {health.totalRequests?.toLocaleString() || 0}
              </Text>
              <Text className="text-xs text-gray-600 dark:text-gray-400">Total Requests</Text>
            </View>
            
            <View className="items-center p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
              <Text className="text-2xl font-bold text-gray-900 dark:text-white">
                {formatResponseTime(health.avgResponseTime || 0)}
              </Text>
              <Text className="text-xs text-gray-600 dark:text-gray-400">Avg Response</Text>
            </View>
            
            <View className="items-center p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
              <Text className={`text-2xl font-bold ${getStatusColor(health.errorCount > 0 ? 400 : 200)}`}>
                {health.errorRate?.toFixed(1) || 0}%
              </Text>
              <Text className="text-xs text-gray-600 dark:text-gray-400">Error Rate</Text>
            </View>
          </View>

          {summary && (
            <View className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3 mb-4">
              <Text className="text-xs text-gray-600 dark:text-gray-300">
                {summary.responsesInLastHour.toLocaleString()} requests in the last hour · {summary.uptime.toFixed(1)}% estimated uptime
              </Text>
            </View>
          )}

          {/* Status Indicator */}
          <View className="flex-row items-center justify-center py-4 mb-4">
            {isHealthy ? (
              <CheckCircle className="w-6 h-6 text-green-500" />
            ) : errorRate < 20 ? (
              <AlertCircle className="w-6 h-6 text-yellow-500" />
            ) : (
              <AlertCircle className="w-6 h-6 text-red-500" />
            )}
            <Text className="text-2xl font-bold text-gray-900 dark:text-white ml-2">
              {isHealthy ? "Healthy" : "Degraded"}
            </Text>
          </View>

          {/* Recent Errors */}
          {health.errorCount > 0 && (
            <View className="mb-4">
              <Text className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Recent Issues
              </Text>
              <View className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
                <Text className="text-sm text-red-700 dark:text-red-300">
                  {health.errorCount} errors detected in the last hour
                </Text>
              </View>
            </View>
          )}
        </>
      ) : (
        <View className="items-center py-8">
          <Clock className="w-12 h-12 text-gray-400 mb-3" />
          <Text className="text-gray-500 dark:text-gray-400">
            No health data available
          </Text>
        </View>
      )}
    </View>
  );
}
