import { useApiHealth, useHealthSummary, getStatusColor } from "@/hooks/useApiHealth";
import { Activity, RefreshCw, AlertCircle, CheckCircle, Clock } from "lucide-react";

interface ApiHealthMonitorProps {
  showEndpoints?: boolean;
 className?: string;
}

export function ApiHealthMonitor({ showEndpoints = false, className = "" }: ApiHealthMonitorProps) {
  const { data: health, isLoading, error } = useApiHealth();
  const { data: summary } = useHealthSummary();

  if (isLoading) {
    return (
      <div className={`bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 ${className}`}>
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-gray-200 dark:bg-gray-700 rounded"></div>
          <div className="grid grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-20 bg-gray-200 dark:bg-gray-700 rounded"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const renderHealthIndicator = () => {
    if (!health) return null;
    
    const errorRate = health.errorRate || 0;
    const isHealthy = errorRate < 5;

    return (
      <div className="flex items-center space-x-3">
        {isHealthy ? (
          <CheckCircle className="w-6 h-6 text-green-500" />
        ) : errorRate < 20 ? (
          <AlertCircle className="w-6 h-6 text-yellow-500" />
        ) : (
          <AlertCircle className="w-6 h-6 text-red-500" />
        )}
        <span className="text-2xl font-bold text-gray-900 dark:text-white">
          {isHealthy ? "Healthy" : "Degraded"}
        </span>
      </div>
    );
  };

  return (
    <div className={`bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 ${className}`}>
      <div className="flex justify-between items-center mb-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center">
          <Activity className="w-5 h-5 mr-2 text-blue-500" />
          API Health
        </h3>
        <RefreshCw className="w-4 h-4 text-gray-400" />
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 mb-4">
          <p className="text-red-600 dark:text-red-400 text-sm">
            Failed to load API health data
          </p>
        </div>
      )}

      {health ? (
        <>
          {summary && (
            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-700 dark:text-gray-300">
              <span>{summary.responsesInLastHour.toLocaleString()} requests in the last hour</span>
              <span>{summary.uptime.toFixed(1)}% estimated uptime</span>
              {summary.slowestEndpoint && <span>Slowest: {summary.slowestEndpoint}</span>}
            </div>
          )}

          {/* Overview Stats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="text-center p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                {health.totalRequests?.toLocaleString() || 0}
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400">Total Requests</p>
            </div>
            
            <div className="text-center p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                {health.avgResponseTime?.toFixed(0) || 0}ms
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400">Avg Response</p>
            </div>
            
            <div className="text-center p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
              <p className={`text-2xl font-bold ${getStatusColor(health.errorCount > 0 ? 400 : 200)}`}>
                {health.errorRate?.toFixed(1) || 0}%
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400">Error Rate</p>
            </div>
          </div>

          {/* Status Indicator */}
          <div className="flex items-center justify-center py-4 mb-4">
            {renderHealthIndicator()}
          </div>

          {/* Recent Errors */}
          {health.errorCount > 0 && (
            <div className="mb-4">
              <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Recent Issues
              </h4>
              <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
                <p className="text-sm text-red-700 dark:text-red-300">
                  {health.errorCount} errors detected in the last hour
                </p>
              </div>
            </div>
          )}

          {/* Endpoint Details */}
          {showEndpoints && health.endpoints && health.endpoints.length > 0 && (
            <div>
              <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                Monitored Endpoints
              </h4>
              <div className="space-y-2">
                {health.endpoints.map((endpoint, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between p-2 bg-gray-50 dark:bg-gray-700 rounded"
                  >
                    <code className="text-xs text-gray-800 dark:text-gray-200">
                      {endpoint}
                    </code>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      Active
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-8">
          <Clock className="w-12 h-12 text-gray-400 mx-auto mb-3" />
          <p className="text-gray-500 dark:text-gray-400">
            No health data available
          </p>
        </div>
      )}
    </div>
  );
}
