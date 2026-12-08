import { create } from "zustand";
import type { UserProfile } from "@/types/profile";
import type { Match, ChatMessage } from "@/types";
import type { ScheduledMessage as _ScheduledMessage, SelfCareGoal as _SelfCareGoal, MoodEntry as _MoodEntry, WellnessPartner as _WellnessPartner, CoupleSpaceEntry as _CoupleSpaceEntry, RelationshipInsight as _RelationshipInsight, NotificationPreference, SystemHealth, DatabaseMetrics as _DatabaseMetrics, CacheMetrics as _CacheMetrics, PerformanceMetrics, DeploymentInfo as _DeploymentInfo, SystemAlert as _SystemAlert, FeatureUsage as _FeatureUsage, ScheduledCampaign as _ScheduledCampaign, AuditResult as _AuditResult, ErrorRecord, TestResult, TestSuite, CodeQualityMetric as _CodeQualityMetric, UserExperienceMetric as _UserExperienceMetric, OfflineDataCache } from "./types/extended";

interface AppState {
  profile: UserProfile | null;
  matches: Match[];
  activeMatch: Match | null;
  activeMatchId: string | null;
  messages: Map<string, ChatMessage[]>;
  isAuthenticated: boolean;
  isLoading: boolean;
  idToken: string | null;

  // Advanced features cache
  wellnessData: OfflineDataCache | null;
  relationshipData: OfflineDataCache | null;
  notificationPrefs: NotificationPreference[] | null;
  systemHealth: SystemHealth | null;
  performanceMetrics: PerformanceMetrics | null;
  syncQueue: OfflineDataCache | null;

  // Quality assurance
  testResults: TestResult[];
  testSuites: TestSuite[];
  errors: ErrorRecord[];

  setProfile: (profile: UserProfile | null) => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  setMatches: (matches: Match[]) => void;
  addMatch: (match: Match) => void;
  setActiveMatch: (match: Match | null) => void;
  setActiveMatchId: (id: string | null) => void;
  setMessages: (matchId: string, messages: ChatMessage[]) => void;
  addMessage: (matchId: string, message: ChatMessage) => void;
  setAuthenticated: (val: boolean) => void;
  setLoading: (val: boolean) => void;
  setIdToken: (token: string | null) => void;
  reset: () => void;

  // Advanced feature setters
  setWellnessData: (data: OfflineDataCache) => void;
  setRelationshipData: (data: OfflineDataCache) => void;
  setNotificationPrefs: (prefs: NotificationPreference[]) => void;
  setSystemHealth: (health: SystemHealth) => void;
  setPerformanceMetrics: (metrics: PerformanceMetrics) => void;
  setSyncQueue: (queue: OfflineDataCache) => void;

  // QA setters
  setTestResults: (results: TestResult[]) => void;
  setTestSuites: (suites: TestSuite[]) => void;
  setErrors: (errors: ErrorRecord[]) => void;
  addError: (error: ErrorRecord) => void;
}

export const useAppStore = create<AppState>((set) => ({
  profile: null,
  matches: [],
  activeMatch: null,
  activeMatchId: null,
  messages: new Map(),
  isAuthenticated: false,
  isLoading: true,
  idToken: null,

  // Advanced features cache
  wellnessData: null,
  relationshipData: null,
  notificationPrefs: null,
  systemHealth: null,
  performanceMetrics: null,
  syncQueue: null,

  // Quality assurance
  testResults: [],
  testSuites: [],
  errors: [],

  setProfile: (profile) => set({ profile }),
  updateProfile: (updates) =>
    set((state) => ({
      profile: state.profile ? { ...state.profile, ...updates } : null,
    })),
  setMatches: (matches) => set({ matches }),
  addMatch: (match) =>
    set((state) => ({
      matches: [match, ...state.matches.filter((m) => m.id !== match.id)],
    })),
  setActiveMatch: (match) => set({ activeMatch: match, activeMatchId: match?.id ?? null }),
  setActiveMatchId: (id) => set({ activeMatchId: id }),
  setMessages: (matchId, messages) =>
    set((state) => {
      const newMessages = new Map(state.messages);
      newMessages.set(matchId, messages);
      return { messages: newMessages };
    }),
  addMessage: (matchId, message) =>
    set((state) => {
      const newMessages = new Map(state.messages);
      const existing = newMessages.get(matchId) || [];
      newMessages.set(matchId, [...existing, message]);
      return { messages: newMessages };
    }),
  setAuthenticated: (val) => set({ isAuthenticated: val }),
  setLoading: (val) => set({ isLoading: val }),
  setIdToken: (token) => set({ idToken: token }),
  reset: () =>
    set({
      profile: null,
      matches: [],
      activeMatch: null,
      activeMatchId: null,
      messages: new Map(),
      isAuthenticated: false,
      isLoading: false,
      idToken: null,
      wellnessData: null,
      relationshipData: null,
      notificationPrefs: null,
      systemHealth: null,
      performanceMetrics: null,
      syncQueue: null,
      testResults: [],
      testSuites: [],
      errors: [],
    }),

  // Advanced feature setters
  setWellnessData: (data) => set({ wellnessData: data }),
  setRelationshipData: (data) => set({ relationshipData: data }),
  setNotificationPrefs: (prefs) => set({ notificationPrefs: prefs }),
  setSystemHealth: (health) => set({ systemHealth: health }),
  setPerformanceMetrics: (metrics) => set({ performanceMetrics: metrics }),
  setSyncQueue: (queue) => set({ syncQueue: queue }),

  // QA setters
  setTestResults: (results) => set({ testResults: results }),
  setTestSuites: (suites) => set({ testSuites: suites }),
  setErrors: (errors) => set({ errors }),
  addError: (error) =>
    set((state) => ({
      errors: [error, ...state.errors.slice(0, 99)],
    })),
}));
