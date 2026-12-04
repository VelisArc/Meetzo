import { useState } from "react";
import { useActivityLog, getActivityActionLabel, getActivityActionIcon } from "@/hooks/useActivityLog";
import {  History, Calendar } from "lucide-react";

interface ActivityLogProps {
  title?: string;
  limit?: number;
}

export function ActivityLog({ title = "Activity Log", limit = 50 }: ActivityLogProps) {
  const [actionFilter, setActionFilter] = useState<string | null>(null);
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useActivityLog(actionFilter || undefined, true, limit);

  const activities = data?.pages?.flatMap(page => page.activities) || [];
  const hasMore = hasNextPage ?? false;

  const uniqueActions = Array.from(new Set(activities.map(a => a.action)));

  if (isLoading && activities.length === 0) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {title}
        </h3>
        <div className="animate-pulse space-y-4">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="flex items-start space-x-3">
              <div className="w-8 h-8 bg-gray-200 dark:bg-gray-700 rounded"></div>
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded"></div>
                <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded"></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const filteredActivities = actionFilter
    ? activities.filter(a => a.action === actionFilter)
    : activities;

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
          {title}
        </h3>
        <History className="w-5 h-5 text-gray-400" />
      </div>

      {/* Action Filters */}
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => setActionFilter(null)}
          className={`px-3 py-1 text-sm rounded-full transition-colors ${
            actionFilter === null
              ? "bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300"
              : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200"
          }`}
        >
          All Actions
        </button>
        {uniqueActions.slice(0, 10).map(action => (
          <button
            key={action}
            onClick={() => setActionFilter(actionFilter === action ? null : action)}
            className={`px-3 py-1 text-sm rounded-full transition-colors flex items-center space-x-1 ${
              actionFilter === action
                ? "bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300"
                : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200"
            }`}
          >
            <span>{getActivityActionIcon(action)}</span>
            <span>{getActivityActionLabel(action)}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 mb-4">
          <p className="text-red-600 dark:text-red-400 text-sm">
            Failed to load activity log. Please try again.
          </p>
        </div>
      )}

      {filteredActivities.length === 0 && !isLoading ? (
        <div className="text-center py-8">
          <Calendar className="w-12 h-12 text-gray-400 mx-auto mb-3" />
          <p className="text-gray-500 dark:text-gray-400">
            No activities found.
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-96 overflow-y-auto">
          {filteredActivities.map(activity => (
            <div
              key={activity.id}
              className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              <div className="flex items-start space-x-3">
                <span className="text-2xl">{getActivityActionIcon(activity.action)}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-gray-900 dark:text-white">
                      {getActivityActionLabel(activity.action)}
                    </p>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {new Date(activity.created_at).toLocaleString()}
                    </span>
                  </div>
                  
                  {activity.entity_type && activity.entity_id && (
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {activity.entity_type}: {activity.entity_id}
                    </p>
                  )}
                  
                  {activity.ip_address && (
                    <p className="text-xs text-gray-500 dark:text-gray-500">
                      IP: {activity.ip_address}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Load More */}
      {hasMore && (
        <button
          onClick={() => { void fetchNextPage(); }}
          disabled={isFetchingNextPage}
          className="mt-4 w-full py-2 text-blue-600 hover:text-blue-700 font-medium"
        >
          {isFetchingNextPage ? "Loading…" : "Load More"}
        </button>
      )}
    </div>
  );
}
