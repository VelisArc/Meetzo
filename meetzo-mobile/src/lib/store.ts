import { create } from "zustand";
import type { UserProfile } from "@/types/profile";
import type { Match, ChatMessage, LoyaltyBalance, PointTransaction } from "@/types";

interface AppState {
  profile: UserProfile | null;
  discoveredProfiles: UserProfile[];
  hasLoadedDiscover: boolean;
  matches: Match[];
  activeMatch: Match | null;
  activeMatchId: string | null;
  messages: Map<string, ChatMessage[]>;
  isAuthenticated: boolean;
  isLoading: boolean;
  idToken: string | null;
  loyaltyBalance: LoyaltyBalance | null;
  loyaltyTransactions: PointTransaction[];

  setProfile: (profile: UserProfile | null) => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  setDiscoveredProfiles: (profiles: UserProfile[]) => void;
  removeDiscoveredProfile: (uid: string) => void;
  setHasLoadedDiscover: (val: boolean) => void;
  setMatches: (matches: Match[]) => void;
  addMatch: (match: Match) => void;
  setActiveMatch: (match: Match | null) => void;
  setActiveMatchId: (id: string | null) => void;
  setMessages: (matchId: string, messages: ChatMessage[]) => void;
  addMessage: (matchId: string, message: ChatMessage) => void;
  setAuthenticated: (val: boolean) => void;
  setLoading: (val: boolean) => void;
  setIdToken: (token: string | null) => void;
  setLoyaltyBalance: (balance: LoyaltyBalance | null) => void;
  setLoyaltyTransactions: (transactions: PointTransaction[]) => void;
  reset: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  profile: null,
  discoveredProfiles: [],
  hasLoadedDiscover: false,
  matches: [],
  activeMatch: null,
  activeMatchId: null,
  messages: new Map(),
  isAuthenticated: false,
  isLoading: true,
  idToken: null,
  loyaltyBalance: null,
  loyaltyTransactions: [],

  setProfile: (profile) => set({ profile }),
  updateProfile: (updates) =>
    set((state) => ({
      profile: state.profile ? { ...state.profile, ...updates } : null,
    })),
  setDiscoveredProfiles: (discoveredProfiles) => set({ discoveredProfiles, hasLoadedDiscover: true }),
  removeDiscoveredProfile: (uid) =>
    set((state) => ({
      discoveredProfiles: state.discoveredProfiles.filter((p) => p.uid !== uid),
    })),
  setHasLoadedDiscover: (hasLoadedDiscover) => set({ hasLoadedDiscover }),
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
  setLoyaltyBalance: (loyaltyBalance) => set({ loyaltyBalance }),
  setLoyaltyTransactions: (loyaltyTransactions) => set({ loyaltyTransactions }),
  reset: () =>
    set({
      profile: null,
      discoveredProfiles: [],
      hasLoadedDiscover: false,
      matches: [],
      activeMatch: null,
      activeMatchId: null,
      messages: new Map(),
      isAuthenticated: false,
      isLoading: false,
      idToken: null,
      loyaltyBalance: null,
      loyaltyTransactions: [],
    }),
}));
