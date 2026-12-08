/**
 * Advanced API Hooks
 * 
 * React hooks for consuming advanced ecosystem features.
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getFeatureFlags as apiGetFeatureFlags,
  isFeatureEnabled as apiIsFeatureEnabled,
  createApiKey as apiCreateApiKey,
  listApiKeys as apiListApiKeys,
  revokeApiKey as apiRevokeApiKey,
  getEvents as apiGetEvents,
  analyzeFunnel as apiAnalyzeFunnel,
  searchCreators as apiSearchCreators,
  getVirtualCurrencies as apiGetVirtualCurrencies,
  recordTransaction as apiRecordTransaction,
  calculateCompatibility as apiCalculateCompatibility,
  getCommunityRecommendations as apiGetCommunityRecommendations,
  getUserInsights as apiGetUserInsights,
  getExperiment as apiGetExperiment,
  listExperiments as apiListExperiments,
  assignExperimentVariant as apiAssignVariant,
  getAdvancedHealthStatus as apiGetHealthStatus,
  type APIKey,
  type FeatureFlag,
  type CreatorProfile as _CreatorProfile,
  type VirtualCurrency as _VirtualCurrency,
  type CompatibilityScore,
  type CommunityRecommendation as _CommunityRecommendation,
  type UserInsight as _UserInsight,
  type FunnelAnalysis as _FunnelAnalysis,
  type ABTest,
} from "@/lib/advancedApi";

// ---------------------------------------------------------------------------
// Feature Flags Hooks
// ---------------------------------------------------------------------------

export function useFeatureFlags(keys?: string[]) {
  return useQuery<FeatureFlag[], Error>({
    queryKey: ["feature-flags", keys],
    queryFn: () => apiGetFeatureFlags(keys),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useFeatureFlag(key: string) {
  return useQuery<boolean, Error>({
    queryKey: ["feature-flag", key],
    queryFn: () => apiIsFeatureEnabled(key),
    staleTime: 30 * 1000, // 30 seconds
  });
}

// ---------------------------------------------------------------------------
// API Keys Hooks
// ---------------------------------------------------------------------------

export function useApiKeys() {
  const queryClient = useQueryClient();

  const {
    data: apiKeys,
    isLoading,
    error,
  } = useQuery<APIKey[], Error>({
    queryKey: ["api-keys"],
    queryFn: apiListApiKeys,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  const createMutation = useMutation({
    mutationFn: ({ name, scopes }: { name: string; scopes: string[] }) =>
      apiCreateApiKey(name, scopes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: revokeApiKey,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-keys"] });
    },
  });

  return {
    apiKeys: apiKeys || [],
    isLoading,
    error: error?.message,
    createApiKey: createMutation.mutate,
    revokeApiKey: revokeMutation.mutate,
  };
}

async function revokeApiKey(keyId: string): Promise<void> {
  return apiRevokeApiKey(keyId);
}

// ---------------------------------------------------------------------------
// Analytics Events Hooks
// ---------------------------------------------------------------------------

export function useEvents(uid: string, eventName?: string, limit: number = 100) {
  return useQuery({
    queryKey: ["events", uid, eventName, limit],
    queryFn: () => apiGetEvents(uid, eventName, limit),
    enabled: !!uid,
    staleTime: 1 * 60 * 1000, // 1 minute
  });
}

// ---------------------------------------------------------------------------
// Funnel Analysis Hooks
// ---------------------------------------------------------------------------

export function useFunnel(
  name: string,
  steps: string[],
  startDate: string,
  endDate: string
) {
  return useQuery({
    queryKey: ["funnel", name, steps, startDate, endDate],
    queryFn: () => apiAnalyzeFunnel(name, steps, startDate, endDate),
    enabled: !!name && steps.length > 0,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

// ---------------------------------------------------------------------------
// Creator Economy Hooks
// ---------------------------------------------------------------------------

export function useCreators(filters: {
  specialty?: string;
  minRating?: number;
  limit?: number;
} = {}) {
  return useQuery({
    queryKey: ["creators", filters],
    queryFn: () => apiSearchCreators(filters),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

// ---------------------------------------------------------------------------
// Virtual Economy Hooks
// ---------------------------------------------------------------------------

export function useVirtualCurrencies(uid: string) {
  return useQuery({
    queryKey: ["currencies", uid],
    queryFn: () => apiGetVirtualCurrencies(uid),
    enabled: !!uid,
    staleTime: 1 * 60 * 1000, // 1 minute
  });
}

export function useWalletHistory(uid: string) {
  return useQuery({
    queryKey: ["wallet-history", uid],
    queryFn: async () => {
      // This would need an export endpoint in the API
      // For now, we'll return transaction history from currencies
      const currencies = await apiGetVirtualCurrencies(uid);
      // Flatten transaction history
      return currencies;
    },
    enabled: !!uid,
    staleTime: 1 * 60 * 1000,
  });
}

export function useTransactionRecording() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      uid,
      currencyId,
      amount,
      type,
      referenceId,
      description,
    }: {
      uid: string;
      currencyId: string;
      amount: number;
      type: "earn" | "spend" | "transfer";
      referenceId: string;
      description: string;
    }) => apiRecordTransaction(uid, currencyId, amount, type, referenceId, description),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["currencies", variables.uid] });
    },
  });
}

// ---------------------------------------------------------------------------
// Compatibility Hooks
// ---------------------------------------------------------------------------

export function useCompatibility(uidA: string, uidB: string) {
  return useQuery<CompatibilityScore | null>({
    queryKey: ["compatibility", uidA, uidB],
    queryFn: () => apiCalculateCompatibility(uidA, uidB),
    enabled: !!uidA && !!uidB,
    staleTime: 10 * 60 * 1000, // 10 minutes
  });
}

// ---------------------------------------------------------------------------
// Community Recommendations Hooks
// ---------------------------------------------------------------------------

export function useCommunityRecommendations(uid: string, limit: number = 20) {
  return useQuery({
    queryKey: ["community-recommendations", uid, limit],
    queryFn: () => apiGetCommunityRecommendations(uid, limit),
    enabled: !!uid,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

// ---------------------------------------------------------------------------
// User Insights Hooks
// ---------------------------------------------------------------------------

export function useUserInsights(uid: string) {
  return useQuery({
    queryKey: ["user-insights", uid],
    queryFn: () => apiGetUserInsights(uid),
    enabled: !!uid,
    staleTime: 10 * 60 * 1000, // 10 minutes
  });
}

// ---------------------------------------------------------------------------
// Experiments Hooks
// ---------------------------------------------------------------------------

export function useExperiments() {
  return useQuery<ABTest[], Error>({
    queryKey: ["experiments"],
    queryFn: apiListExperiments,
    staleTime: 5 * 60 * 1000,
  });
}

export function useExperiment(key: string) {
  return useQuery<ABTest | null>({
    queryKey: ["experiment", key],
    queryFn: () => apiGetExperiment(key),
    enabled: !!key,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useAssignExperimentVariant() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ experimentKey, userId }: { experimentKey: string; userId: string }) =>
      apiAssignVariant(experimentKey, userId),
    onSuccess: () => {
      // Invalidate relevant queries
      queryClient.invalidateQueries({ predicate: (query) => query.queryKey.includes("experiment") });
    },
  });
}

// ---------------------------------------------------------------------------
// Health Status Hooks
// ---------------------------------------------------------------------------

export function useAdvancedHealth() {
  return useQuery({
    queryKey: ["health-advanced"],
    queryFn: apiGetHealthStatus,
    staleTime: 30 * 1000, // 30 seconds
    refetchInterval: 60 * 1000, // 1 minute
  });
}