import { useState } from "react";
import { useActivityLog, getActivityActionLabel, getActivityActionIcon } from "@/hooks/useActivityLog";
import { X, Search } from "lucide-react";
import { ScrollView, View, Text, TextInput, Pressable } from "react-native-web";

interface ActivityLogSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function ActivityLogSheet({ visible, onClose }: ActivityLogSheetProps) {
  const [actionFilter, setActionFilter] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useActivityLog(actionFilter || undefined);

  const activities = data?.pages?.flatMap(page => page.activities) || [];

  if (!visible) return null;

  return (
    <div className="absolute inset-0 bg-black/50 z-50 flex">
      <div className="w-full max-w-sm bg-white dark:bg-gray-900 flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-800">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            Activity Log
          </h3>
          <Pressable onPress={onClose}>
            <X className="w-6 h-6 text-gray-500" />
          </Pressable>
        </div>

        {/* Search & Filter */}
        <View className="p-4 border-b border-gray-200 dark:border-gray-800">
          <View className="relative mb-3">
            <Search className="absolute left-3 top-3 w-5 h-5 text-gray-400" />
            <TextInput
              className="pl-10 pr-4 h-10 bg-gray-100 dark:bg-gray-800 rounded-lg"
              placeholder="Search activities..."
              value={searchTerm}
              onChangeText={setSearchTerm}
            />
          </View>
          
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              <Pressable 
                className={`px-3 py-1 rounded-full ${
                  actionFilter === null 
                    ? "bg-blue-100 dark:bg-blue-900/20" 
                    : "bg-gray-100 dark:bg-gray-800"
                }`}
                onPress={() => setActionFilter(null)}
              >
                <Text className="text-xs font-medium text-gray-700 dark:text-gray-300">
                  All
                </Text>
              </Pressable>
              {/* Add action filters dynamically */}
            </View>
          </ScrollView>
        </View>

        {/* List */}
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 4 }}>
          {isLoading ? (
            <ActivitySkeleton />
          ) : (
            activities
              .filter(a => !searchTerm || 
                getActivityActionLabel(a.action).toLowerCase().includes(searchTerm.toLowerCase())
              )
              .map(activity => (
                <View
                  key={activity.id}
                  className="bg-gray-50 dark:bg-gray-800 mx-4 my-2 rounded-lg p-3"
                >
                  <View className="flex-row items-start">
                    <Text className="text-2xl mr-3">{getActivityActionIcon(activity.action)}</Text>
                    <View className="flex-1">
                      <View className="flex-row items-center justify-between">
                        <Text className="font-medium text-gray-900 dark:text-white">
                          {getActivityActionLabel(activity.action)}
                        </Text>
                        <Text className="text-xs text-gray-500 dark:text-gray-400">
                          {new Date(activity.created_at).toLocaleString()}
                        </Text>
                      </View>
                      
                      {activity.entity_type && activity.entity_id && (
                        <Text className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                          {activity.entity_type}: {activity.entity_id}
                        </Text>
                      )}
                      
                      {activity.ip_address && (
                        <Text className="text-xs text-gray-500 dark:text-gray-500">
                          IP: {activity.ip_address}
                        </Text>
                      )}
                    </View>
                  </View>
                </View>
              ))
          )}
        </ScrollView>
        {hasNextPage && (
          <button
            type="button"
            onClick={() => { void fetchNextPage(); }}
            disabled={isFetchingNextPage}
            className="border-t border-gray-200 px-4 py-3 text-sm font-medium text-blue-600 disabled:opacity-50 dark:border-gray-800"
          >
            {isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}

function ActivitySkeleton() {
  return (
    <>
      {[...Array(5)].map((_, i) => (
        <View key={i} className="bg-gray-100 dark:bg-gray-800 mx-4 my-2 rounded-lg p-3">
          <View className="flex-row items-center">
            <View className="w-8 h-8 bg-gray-200 dark:bg-gray-700 rounded-full mr-3" />
            <View className="flex-1">
              <View className="h-4 bg-gray-200 dark:bg-gray-700 rounded mb-2" />
              <View className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-3/4" />
            </View>
          </View>
        </View>
      ))}
    </>
  );
}
