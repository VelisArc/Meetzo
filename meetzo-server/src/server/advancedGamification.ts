/**
 * Advanced Gamification & Social Mechanics System
 * 
 * Features:
 * - Dynamic achievement system with progressive unlocks
 * - Multi-dimensional XP & leveling (social, dating, wellness, creator)
 * - Seasonal events & battle passes
 * - Leaderboards (global, friends, local, category)
 * - Quests & missions (daily, weekly, monthly, special)
 * - Streaks & consistency rewards
 * - Social challenges & cooperative goals
 * - Virtual economy (coins, gems, tokens, reputation)
 * - Item system (collectibles, cosmetics, consumables, equipment)
 * - Crafting & upgrading system
 * - Trading & gifting between users
 * - Guilds/clubs with shared progression
 * - Tournaments & competitive ladders
 * - Reputation & trust scoring
 * - Mentorship & buddy systems
 * - Social discovery through gamification
 * - Adaptive difficulty & personalization
 * - Anti-gaming & fairness measures
 * - Analytics & optimization
 */

import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types & Interfaces
// ============================================================================

export type XPCategory = 
  | "social"       // Messaging, matching, interactions
  | "dating"       // Dates, relationships, date quality
  | "wellness"     // Mood tracking, safety, self-care
  | "creator"      // Content creation, streaming, coaching
  | "exploration"  // Profile completion, discovery, learning
  | "community"    // Groups, events, moderation, help
  | "overall";     // Composite score

export type AchievementCategory = 
  | "onboarding" 
  | "social" 
  | "dating" 
  | "wellness" 
  | "creator" 
  | "exploration" 
  | "community" 
  | "seasonal" 
  | "special" 
  | "milestone" 
  | "secret";

export type AchievementRarity = 
  | "common" 
  | "uncommon" 
  | "rare" 
  | "epic" 
  | "legendary" 
  | "mythic";

export type QuestType = 
  | "daily" 
  | "weekly" 
  | "monthly" 
  | "seasonal" 
  | "special" 
  | "tutorial" 
  | "milestone" 
  | "social" 
  | "cooperative";

export type QuestStatus = 
  | "available" 
  | "active" 
  | "completed" 
  | "claimed" 
  | "expired" 
  | "failed";

export type LeaderboardType = 
  | "global" 
  | "friends" 
  | "local" 
  | "category" 
  | "seasonal" 
  | "guild" 
  | "tournament";

export type LeaderboardPeriod = 
  | "daily" 
  | "weekly" 
  | "monthly" 
  | "seasonal" 
  | "all_time";

export type ItemType = 
  | "cosmetic"      // Profile frames, badges, themes, emotes
  | "consumable"    // XP boosts, energy refills, rerolls
  | "equipment"     // Profile enhancements, virtual items
  | "collectible"   // Trading cards, trophies, memories
  | "currency"      // Coins, gems, tokens
  | "ticket"        // Event tickets, premium access
  | "gift"          // Gifts for others
  | "tool";         // Utility items

export type ItemRarity = 
  | "common" 
  | "uncommon" 
  | "rare" 
  | "epic" 
  | "legendary" 
  | "mythic" 
  | "unique";

export type CurrencyType = 
  | "coins"       // Earned through gameplay
  | "gems"        // Premium currency (purchased)
  | "tokens"      // Event/seasonal currency
  | "reputation"  // Social standing (non-tradeable)
  | "xp"          // Experience points (non-tradeable)
  | "energy";     // Action points (regenerates)

export type GuildType = 
  | "social" 
  | "dating_support" 
  | "wellness" 
  | "creator" 
  | "interest_based" 
  | "location_based" 
  | "competitive";

export type GuildRole = 
  | "member" 
  | "officer" 
  | "leader" 
  | "founder";

export type TournamentType = 
  | "matching" 
  | "dating" 
  | "creativity" 
  | "knowledge" 
  | "wellness" 
  | "social";

export type TournamentStatus = 
  | "upcoming" 
  | "registration_open" 
  | "in_progress" 
  | "completed" 
  | "cancelled";

export interface UserProfile {
  userId: string;
  displayName: string;
  avatarUrl: string;
  level: number;
  overallXP: number;
  xpByCategory: Record<XPCategory, number>;
  prestige: number; // 0-10, resets level with bonuses
  title?: string; // Unlocked title
  activeFrame?: string; // Profile frame
  activeBadge?: string; // Display badge
  activeTheme?: string; // UI theme
  stats: UserGameStats;
  currencies: Record<CurrencyType, number>;
  inventory: InventoryItem[];
  achievements: UserAchievement[];
  activeQuests: UserQuest[];
  completedQuests: string[]; // quest IDs
  questProgress: Record<string, QuestProgress>;
  streaks: UserStreak[];
  guildId?: string;
  guildRole?: GuildRole;
  reputation: number;
  trustScore: number; // 0-100
  matchmakingRating: number; // MMR for competitive
  seasonPass: SeasonPassStatus;
  settings: GamificationSettings;
  lastActiveAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserGameStats {
  totalMatches: number;
  totalMessages: number;
  totalDates: number;
  totalDateHours: number;
  profileViews: number;
  likesGiven: number;
  likesReceived: number;
  superLikesGiven: number;
  superLikesReceived: number;
  giftsGiven: number;
  giftsReceived: number;
  tipsGiven: number; // cents
  tipsReceived: number; // cents
  contentCreated: number;
  contentViews: number;
  eventsAttended: number;
  eventsHosted: number;
  questsCompleted: number;
  achievementsUnlocked: number;
  maxStreakDays: number;
  currentStreakDays: number;
  longestConversationDays: number;
  friendsCount: number;
  blocksCount: number;
  reportsMade: number;
  reportsReceived: number;
}

export interface InventoryItem {
  itemId: string;
  itemType: ItemType;
  quantity: number;
  acquiredAt: string;
  expiresAt?: string;
  metadata: Record<string, any>; // Durability, charges, customization, etc.
  slot?: string; // Equipped slot
  isEquipped: boolean;
  isFavorite: boolean;
  isTradeable: boolean;
  isGiftable: boolean;
}

export interface UserAchievement {
  achievementId: string;
  unlockedAt: string;
  progress: number; // 0-1 for progressive achievements
  tier: number; // For multi-tier achievements
  isShowcased: boolean; // Display on profile
  notificationSent: boolean;
}

export interface UserQuest {
  questId: string;
  status: QuestStatus;
  startedAt: string;
  progress: Record<string, number>; // objectiveId -> progress
  expiresAt?: string;
  claimedAt?: string;
  rewardClaimed: boolean;
}

export interface QuestProgress {
  objectiveId: string;
  current: number;
  target: number;
  completed: boolean;
}

export interface UserStreak {
  type: "login" | "messaging" | "matching" | "dating" | "wellness" | "content" | "custom";
  currentStreak: number;
  maxStreak: number;
  lastActivityAt: string;
  startedAt: string;
  rewards: StreakReward[];
}

export interface StreakReward {
  day: number;
  reward: Reward;
  claimed: boolean;
}

export interface SeasonPassStatus {
  seasonId: string;
  tier: number;
  xp: number;
  freeTrackClaimed: number[]; // tier indices
  premiumTrackClaimed: number[]; // tier indices
  isPremium: boolean;
  purchasedAt?: string;
}

export interface GamificationSettings {
  notificationsEnabled: boolean;
  achievementNotifications: boolean;
  questNotifications: boolean;
  streakNotifications: boolean;
  leaderboardNotifications: boolean;
  socialChallengeNotifications: boolean;
  showProgressOnProfile: boolean;
  autoClaimRewards: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  iconUrl: string;
  animatedIconUrl?: string;
  criteria: AchievementCriteria;
  rewards: Reward[];
  tiers?: AchievementTier[]; // For progressive achievements
  prerequisites?: string[]; // Other achievement IDs
  isSecret: boolean;
  isRepeatable: boolean;
  maxProgress?: number; // For progressive
  seasonId?: string; // Seasonal achievements
  tags: string[];
  xpReward: number;
  createdAt: string;
  updatedAt: string;
}

export interface AchievementCriteria {
  type: "count" | "streak" | "milestone" | "composite" | "custom";
  metric: string; // e.g., "matches", "messages_sent", "login_streak"
  target: number;
  timeframe?: "daily" | "weekly" | "monthly" | "all_time";
  conditions?: Record<string, any>; // Additional conditions
  composite?: AchievementCriteria[]; // For composite type
}

export interface AchievementTier {
  tier: number;
  name: string;
  description: string;
  target: number;
  iconUrl: string;
  rewards: Reward[];
}

export interface Quest {
  id: string;
  name: string;
  description: string;
  type: QuestType;
  category: string;
  iconUrl: string;
  objectives: QuestObjective[];
  rewards: Reward[];
  xpReward: number;
  currencyRewards: Record<CurrencyType, number>;
  prerequisites?: QuestPrerequisite[];
  repeatable: boolean;
  cooldownDays?: number;
  startDate?: string;
  endDate?: string;
  seasonId?: string;
  minLevel?: number;
  maxLevel?: number;
  requiredAchievements?: string[];
  tags: string[];
  difficulty: "easy" | "medium" | "hard" | "expert" | "adaptive";
  estimatedTimeMinutes?: number;
  isGroupQuest: boolean;
  minGroupSize?: number;
  maxGroupSize?: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuestObjective {
  id: string;
  description: string;
  metric: string;
  target: number;
  type: "count" | "streak" | "boolean" | "choice" | "custom";
  options?: string[]; // For choice type
  weight: number; // For partial completion
  isHidden: boolean; // Reveal on progress
  unlocksAt?: number; // Progress % to reveal
}

export interface QuestPrerequisite {
  type: "level" | "achievement" | "quest" | "item" | "currency" | "guild" | "custom";
  value: string; // ID or amount
  amount?: number;
  description: string;
}

export interface Reward {
  type: "xp" | "currency" | "item" | "title" | "frame" | "badge" | "theme" | "unlock" | "boost" | "reputation" | "custom";
  value: string; // ID or amount
  amount?: number;
  currencyType?: CurrencyType;
  rarity?: ItemRarity;
  description: string;
}

export interface Leaderboard {
  id: string;
  name: string;
  type: LeaderboardType;
  period: LeaderboardPeriod;
  category?: string; // For category leaderboards
  metric: string; // xp, matches, dates, etc.
  entries: LeaderboardEntry[];
  userRank?: LeaderboardEntry;
  totalParticipants: number;
  seasonId?: string;
  guildId?: string;
  tournamentId?: string;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  rewards: LeaderboardReward[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string;
  value: number;
  previousRank?: number;
  change: number; // Rank change
  guildId?: string;
  guildName?: string;
  isCurrentUser: boolean;
}

export interface LeaderboardReward {
  rankRange: [number, number]; // Inclusive [min, max]
  rewards: Reward[];
}

export interface Guild {
  id: string;
  name: string;
  description: string;
  type: GuildType;
  iconUrl: string;
  bannerUrl: string;
  leaderId: string;
  officers: string[]; // user IDs
  members: GuildMember[];
  maxMembers: number;
  level: number;
  xp: number;
  treasury: Record<CurrencyType, number>;
  perks: GuildPerk[];
  achievements: GuildAchievement[];
  quests: GuildQuest[];
  settings: GuildSettings;
  createdAt: string;
  updatedAt: string;
}

export interface GuildMember {
  userId: string;
  role: GuildRole;
  joinedAt: string;
  contributionXP: number;
  contributionCurrency: Record<CurrencyType, number>;
  lastActiveAt: string;
  isOnline: boolean;
}

export interface GuildPerk {
  id: string;
  name: string;
  description: string;
  requiredLevel: number;
  effects: PerkEffect[];
  isActive: boolean;
}

export interface PerkEffect {
  type: "xp_boost" | "currency_boost" | "queue_priority" | "extra_slots" | "discount" | "custom";
  value: number;
  currencyType?: CurrencyType;
  xpCategory?: XPCategory;
}

export interface GuildAchievement {
  achievementId: string;
  unlockedAt: string;
  contributors: string[]; // user IDs
  progress: number;
}

export interface GuildQuest {
  questId: string;
  status: QuestStatus;
  startedAt: string;
  progress: Record<string, number>;
  contributors: Record<string, number>; // userId -> contribution
  expiresAt?: string;
}

export interface GuildSettings {
  isPublic: boolean;
  requiresApproval: boolean;
  minLevel: number;
  autoAcceptApplications: boolean;
  chatEnabled: boolean;
  voiceEnabled: boolean;
  eventsEnabled: boolean;
  maxOfficers: number;
  language: string;
  region?: string;
}

export interface Tournament {
  id: string;
  name: string;
  description: string;
  type: TournamentType;
  status: TournamentStatus;
  format: TournamentFormat;
  iconUrl: string;
  bannerUrl: string;
  maxParticipants: number;
  currentParticipants: number;
  entryFee: Record<CurrencyType, number>;
  prizePool: Record<CurrencyType, number>;
  prizeDistribution: PrizeDistribution[];
  schedule: TournamentSchedule;
  rules: TournamentRules;
  brackets: TournamentBracket[];
  standings: TournamentStanding[];
  seasonId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TournamentFormat {
  type: "single_elimination" | "double_elimination" | "round_robin" | "swiss" | "leaderboard" | "custom";
  bestOf: number;
  teamSize: number;
  maxRounds?: number;
}

export interface PrizeDistribution {
  rankRange: [number, number];
  rewards: Reward[];
  currencyRewards: Record<CurrencyType, number>;
}

export interface TournamentSchedule {
  registrationOpensAt: string;
  registrationClosesAt: string;
  startsAt: string;
  estimatedEndAt: string;
  roundDurationMinutes: number;
  breakBetweenRoundsMinutes: number;
  timeZone: string;
}

export interface TournamentRules {
  allowedItems: string[]; // Item IDs
  bannedItems: string[];
  maxLevel?: number;
  minLevel?: number;
  requiredAchievements?: string[];
  customRules: string[];
}

export interface TournamentBracket {
  id: string;
  round: number;
  matchId: string;
  participant1: TournamentParticipant;
  participant2: TournamentParticipant;
  winner?: string; // participant ID
  score1: number;
  score2: number;
  status: "pending" | "in_progress" | "completed" | "cancelled";
  scheduledAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface TournamentParticipant {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  seed: number;
  guildId?: string;
  guildName?: string;
  mmr: number;
}

export interface TournamentStanding {
  rank: number;
  participantId: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  wins: number;
  losses: number;
  draws: number;
  points: number;
  mmrChange: number;
  prizesClaimed: boolean;
}

export interface SocialChallenge {
  id: string;
  name: string;
  description: string;
  type: "cooperative" | "competitive" | "race" | "collection" | "custom";
  initiatorId: string;
  participants: ChallengeParticipant[];
  maxParticipants: number;
  objectives: ChallengeObjective[];
  rewards: Reward[];
  status: "pending" | "active" | "completed" | "failed" | "cancelled";
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChallengeParticipant {
  userId: string;
  displayName: string;
  avatarUrl: string;
  joinedAt: string;
  progress: Record<string, number>;
  contribution: number;
  isReady: boolean;
  hasClaimedReward: boolean;
}

export interface ChallengeObjective {
  id: string;
  description: string;
  metric: string;
  target: number;
  isShared: boolean; // Shared progress across participants
  weight: number;
}

export interface VirtualShop {
  id: string;
  name: string;
  description: string;
  categories: ShopCategory[];
  featuredItems: string[]; // Item IDs
  refreshSchedule: RefreshSchedule;
  currencyExchangeRates: Record<CurrencyType, Partial<Record<CurrencyType, number>>>;
  isActive: boolean;
}

export interface ShopCategory {
  id: string;
  name: string;
  description: string;
  iconUrl: string;
  itemIds: string[];
  requiredLevel?: number;
  requiredAchievement?: string;
  requiredGuildLevel?: number;
}

export interface RefreshSchedule {
  type: "daily" | "weekly" | "monthly" | "manual" | "event_based";
  time?: string; // HH:MM
  timezone?: string;
  eventId?: string;
}

export interface Item {
  id: string;
  name: string;
  description: string;
  type: ItemType;
  rarity: ItemRarity;
  iconUrl: string;
  animatedIconUrl?: string;
  modelUrl?: string; // 3D model for AR
  price: ShopPrice;
  effects: ItemEffect[];
  requirements: ItemRequirement[];
  maxStack: number;
  maxOwned?: number;
  cooldownSeconds?: number;
  durationSeconds?: number; // For temporary effects
  isTradeable: boolean;
  isGiftable: boolean;
  isSellable: boolean;
  sellPrice?: number; // Coins
  tags: string[];
  collectionId?: string; // Part of collection
  collectionNumber?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShopPrice {
  currency: CurrencyType;
  amount: number;
  discountedAmount?: number;
  discountEndsAt?: string;
  requiresPremium?: boolean;
  // Allow additional properties for flexibility
  [key: string]: unknown;
}

export interface ItemEffect {
  type: "xp_boost" | "currency_boost" | "currency" | "stat_boost" | "unlock" | "cosmetic" | "consumable" | "custom";
  value: number;
  xpCategory?: XPCategory;
  currencyType?: CurrencyType;
  statType?: string; // e.g., "match_rate", "message_quality"
  durationSeconds?: number;
  charges?: number;
  description: string;
}

export interface ItemRequirement {
  type: "level" | "achievement" | "quest" | "currency" | "guild_level" | "reputation" | "custom";
  value: string;
  amount?: number;
  description: string;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  iconUrl: string;
  items: string[]; // Item IDs
  completionReward: Reward;
  partialRewards: PartialCollectionReward[];
  isSecret: boolean;
  seasonId?: string;
  createdAt?: string;
  updatedAt?: string;
  // Allow additional properties for flexibility
  [key: string]: unknown;
}

export interface PartialCollectionReward {
  count: number;
  reward: Reward;
}

export interface CraftingRecipe {
  id: string;
  name: string;
  description: string;
  outputItemId: string;
  outputQuantity: number;
  ingredients: CraftingIngredient[];
  requiredStation?: string; // Crafting station ID
  requiredLevel: number;
  xpReward: number;
  successRate: number; // 0-1
  criticalChance: number; // 0-1
  criticalBonus?: string; // Extra item ID
  cooldownSeconds: number;
  tags: string[];
  createdAt?: string;
  updatedAt?: string;
  // Allow additional properties for flexibility
  [key: string]: unknown;
}

export interface CraftingIngredient {
  itemId: string;
  quantity: number;
  isConsumed: boolean;
  alternatives?: string[]; // Alternative item IDs
}

export interface BattlePass {
  id: string;
  seasonId: string;
  name: string;
  description: string;
  iconUrl: string;
  bannerUrl: string;
  startDate: string;
  endDate: string;
  freeTrack: BattlePassTier[];
  premiumTrack: BattlePassTier[];
  premiumPrice: Partial<Record<CurrencyType, number>>;
  xpPerTier: number;
  maxTier: number;
  isActive: boolean;
}

export interface BattlePassTier {
  tier: number;
  freeRewards: Reward[];
  premiumRewards: Reward[];
  xpRequired: number;
  title?: string;
  iconUrl?: string;
}

export interface MatchmakingRating {
  userId: string;
  mmr: number;
  rating: string; // "Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master", "Grandmaster"
  division: number; // 1-4 within rating
  peakMMR: number;
  peakRating: string;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  lastMatchAt: string;
  seasonId: string;
  placementMatchesRemaining: number;
  isRanked: boolean;
}

// ============================================================================
// Gamification Engine
// ============================================================================

class GamificationEngine {
    private userProfileCache: Map<string, UserProfile> = new Map();
    private achievementCache: Map<string, Achievement> = new Map();
    private questCache: Map<string, Quest> = new Map();
    private leaderboardCache: Map<string, Leaderboard> = new Map();
    private guildCache: Map<string, Guild> = new Map();
    private tournamentCache: Map<string, Tournament> = new Map();
    private itemCache: Map<string, Item> = new Map();
    private shopCache: Map<string, VirtualShop> = new Map();
    private collectionCache: Map<string, Collection> = new Map();
    private recipeCache: Map<string, CraftingRecipe> = new Map();
    private battlePassCache: Map<string, BattlePass> = new Map();
    private mmrCache: Map<string, MatchmakingRating> = new Map();
    private challengeCache: Map<string, SocialChallenge> = new Map();
    
    private xpTables: Map<number, number> = new Map(); // level -> total XP required
    private xpCategoryWeights: Record<XPCategory, number> = {
        social: 1.0,
        dating: 1.5,
        wellness: 1.2,
        creator: 1.3,
        exploration: 1.0,
        community: 1.1,
        overall: 1.0,
    };
    
    constructor() {
        this.initializeXPTables();
        this.initializeDefaultAchievements();
        this.initializeDefaultQuests();
        this.initializeDefaultItems();
        this.initializeDefaultShop();
        this.initializeDefaultCollections();
        this.initializeDefaultRecipes();
        this.initializeDefaultBattlePass();
    }
    
    private initializeXPTables(): void {
        // Exponential XP curve: base * level^1.5
        const baseXP = 1000;
        for (let level = 1; level <= 1000; level++) {
            const xp = Math.floor(baseXP * Math.pow(level, 1.5));
            this.xpTables.set(level, xp);
        }
        // Prestige levels (after 100)
        for (let prestige = 1; prestige <= 10; prestige++) {
            const basePrestigeXP = 100000 * prestige;
            for (let level = 1; level <= 100; level++) {
                const xp = Math.floor(basePrestigeXP * Math.pow(level, 1.5));
                this.xpTables.set(prestige * 1000 + level, xp);
            }
        }
    }
    
    private initializeDefaultAchievements(): void {
        const achievements: Achievement[] = [
            // Onboarding
            {
                id: "first_login",
                name: "Welcome to Meetzo",
                description: "Log in for the first time",
                category: "onboarding",
                rarity: "common",
                iconUrl: "/achievements/first_login.png",
                criteria: { type: "count", metric: "login", target: 1, timeframe: "all_time" },
                rewards: [{ type: "xp", value: "100", amount: 100, description: "100 XP" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["onboarding"],
                xpReward: 100,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "complete_profile",
                name: "Profile Complete",
                description: "Fill out all profile sections",
                category: "onboarding",
                rarity: "common",
                iconUrl: "/achievements/complete_profile.png",
                criteria: { type: "milestone", metric: "profile_completeness", target: 100 },
                rewards: [{ type: "xp", value: "500", amount: 500, description: "500 XP" }, { type: "currency", value: "coins", amount: 50, currencyType: "coins", description: "50 Coins" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["onboarding", "profile"],
                xpReward: 500,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Social
            {
                id: "first_match",
                name: "First Connection",
                description: "Get your first mutual match",
                category: "social",
                rarity: "common",
                iconUrl: "/achievements/first_match.png",
                criteria: { type: "count", metric: "matches", target: 1, timeframe: "all_time" },
                rewards: [{ type: "xp", value: "200", amount: 200, description: "200 XP" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["social", "matching"],
                xpReward: 200,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "social_butterfly",
                name: "Social Butterfly",
                description: "Have 50 conversations",
                category: "social",
                rarity: "uncommon",
                iconUrl: "/achievements/social_butterfly.png",
                criteria: { type: "count", metric: "conversations_started", target: 50, timeframe: "all_time" },
                rewards: [{ type: "xp", value: "1000", amount: 1000, description: "1000 XP" }, { type: "item", value: "social_butterfly_badge", description: "Social Butterfly Badge" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["social", "messaging"],
                xpReward: 1000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "conversation_master",
                name: "Conversation Master",
                description: "Maintain a 30-day conversation streak with someone",
                category: "social",
                rarity: "rare",
                iconUrl: "/achievements/conversation_master.png",
                criteria: { type: "streak", metric: "conversation_streak", target: 30 },
                rewards: [{ type: "xp", value: "5000", amount: 5000, description: "5000 XP" }, { type: "title", value: "Conversation Master", description: "Title: Conversation Master" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["social", "streak"],
                xpReward: 5000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Dating
            {
                id: "first_date",
                name: "First Date",
                description: "Go on your first date",
                category: "dating",
                rarity: "common",
                iconUrl: "/achievements/first_date.png",
                criteria: { type: "count", metric: "dates_completed", target: 1 },
                rewards: [{ type: "xp", value: "500", amount: 500, description: "500 XP" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["dating"],
                xpReward: 500,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "dating_pro",
                name: "Dating Pro",
                description: "Go on 10 dates",
                category: "dating",
                rarity: "uncommon",
                iconUrl: "/achievements/dating_pro.png",
                criteria: { type: "count", metric: "dates_completed", target: 10 },
                rewards: [{ type: "xp", value: "2000", amount: 2000, description: "2000 XP" }, { type: "item", value: "dating_pro_frame", description: "Dating Pro Profile Frame" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["dating"],
                xpReward: 2000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "relationship_ready",
                name: "Relationship Ready",
                description: "Enter a committed relationship",
                category: "dating",
                rarity: "epic",
                iconUrl: "/achievements/relationship_ready.png",
                criteria: { type: "milestone", metric: "relationship_status", target: 1, conditions: { status: "committed" } },
                rewards: [{ type: "xp", value: "10000", amount: 10000, description: "10000 XP" }, { type: "title", value: "Taken", description: "Title: Taken" }, { type: "frame", value: "couple_frame", description: "Couple Profile Frame" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["dating", "milestone"],
                xpReward: 10000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Wellness
            {
                id: "mindful_user",
                name: "Mindful User",
                description: "Complete 7-day wellness streak",
                category: "wellness",
                rarity: "uncommon",
                iconUrl: "/achievements/mindful_user.png",
                criteria: { type: "streak", metric: "wellness_checkin", target: 7 },
                rewards: [{ type: "xp", value: "1000", amount: 1000, description: "1000 XP" }, { type: "currency", value: "gems", amount: 10, currencyType: "gems", description: "10 Gems" }] as Reward[],
                isSecret: false,
                isRepeatable: true,
                tags: ["wellness", "streak"],
                xpReward: 1000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Creator
            {
                id: "content_creator",
                name: "Content Creator",
                description: "Publish your first piece of content",
                category: "creator",
                rarity: "common",
                iconUrl: "/achievements/content_creator.png",
                criteria: { type: "count", metric: "content_published", target: 1 },
                rewards: [{ type: "xp", value: "500", amount: 500, description: "500 XP" }],
                isSecret: false,
                isRepeatable: false,
                tags: ["creator"],
                xpReward: 500,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Exploration
            {
                id: "explorer",
                name: "Explorer",
                description: "View 100 profiles",
                category: "exploration",
                rarity: "common",
                iconUrl: "/achievements/explorer.png",
                criteria: { type: "count", metric: "profiles_viewed", target: 100 },
                rewards: [{ type: "xp", value: "500", amount: 500, description: "500 XP" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["exploration"],
                xpReward: 500,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Community
            {
                id: "helpful_member",
                name: "Helpful Member",
                description: "Help 10 users (answer questions, give advice)",
                category: "community",
                rarity: "uncommon",
                iconUrl: "/achievements/helpful_member.png",
                criteria: { type: "count", metric: "help_actions", target: 10 },
                rewards: [{ type: "xp", value: "1000", amount: 1000, description: "1000 XP" }, { type: "reputation", value: "50", amount: 50, currencyType: "reputation", description: "50 Reputation" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                tags: ["community", "help"],
                xpReward: 1000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Seasonal (example)
            {
                id: "summer_romance_2024",
                name: "Summer Romance 2024",
                description: "Go on 5 dates during summer 2024",
                category: "seasonal",
                rarity: "rare",
                iconUrl: "/achievements/summer_romance.png",
                criteria: { type: "count", metric: "dates_completed", target: 5, timeframe: "monthly", conditions: { season: "summer_2024" } },
                rewards: [{ type: "xp", value: "3000", amount: 3000, description: "3000 XP" }, { type: "item", value: "summer_2024_frame", description: "Summer 2024 Frame" }, { type: "currency", value: "tokens", amount: 100, currencyType: "tokens", description: "100 Summer Tokens" }] as Reward[],
                isSecret: false,
                isRepeatable: false,
                seasonId: "summer_2024",
                tags: ["seasonal", "summer", "dating"],
                xpReward: 3000,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
        ];
        
        for (const achievement of achievements) {
            this.achievementCache.set(achievement.id, achievement);
        }
    }
    
    private initializeDefaultQuests(): void {
        const quests: Quest[] = [
            // Daily
            {
                id: "daily_login",
                name: "Daily Check-in",
                description: "Log in to Meetzo today",
                type: "daily",
                category: "engagement",
                iconUrl: "/quests/daily_login.png",
                objectives: [{ id: "login", description: "Log in", metric: "login", target: 1, type: "count", weight: 1, isHidden: false }],
                rewards: [{ type: "xp", value: "50", amount: 50, description: "50 XP" }, { type: "currency", value: "coins", amount: 10, currencyType: "coins", description: "10 Coins" }] as Reward[],
                xpReward: 50,
                currencyRewards: { coins: 10, gems: 0, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 1,
                difficulty: "easy",
                estimatedTimeMinutes: 1,
                isGroupQuest: false,
                tags: ["daily", "login"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "daily_message",
                name: "Start a Conversation",
                description: "Send a message to a match",
                type: "daily",
                category: "social",
                iconUrl: "/quests/daily_message.png",
                objectives: [{ id: "message", description: "Send a message", metric: "messages_sent", target: 1, type: "count", weight: 1, isHidden: false }],
                rewards: [{ type: "xp", value: "100", amount: 100, description: "100 XP" }, { type: "currency", value: "coins", amount: 20, currencyType: "coins", description: "20 Coins" }] as Reward[],
                xpReward: 100,
                currencyRewards: { coins: 20, gems: 0, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 1,
                difficulty: "easy",
                estimatedTimeMinutes: 5,
                isGroupQuest: false,
                tags: ["daily", "messaging"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "daily_wellness",
                name: "Wellness Check-in",
                description: "Complete your daily mood check-in",
                type: "daily",
                category: "wellness",
                iconUrl: "/quests/daily_wellness.png",
                objectives: [{ id: "checkin", description: "Mood check-in", metric: "wellness_checkin", target: 1, type: "count", weight: 1, isHidden: false }],
                rewards: [{ type: "xp", value: "150", amount: 150, description: "150 XP" }, { type: "currency", value: "gems", amount: 5, currencyType: "gems", description: "5 Gems" }] as Reward[],
                xpReward: 150,
                currencyRewards: { coins: 0, gems: 5, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 1,
                difficulty: "easy",
                estimatedTimeMinutes: 2,
                isGroupQuest: false,
                tags: ["daily", "wellness"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Weekly
            {
                id: "weekly_dates",
                name: "Weekly Dater",
                description: "Go on 2 dates this week",
                type: "weekly",
                category: "dating",
                iconUrl: "/quests/weekly_dates.png",
                objectives: [{ id: "dates", description: "Complete dates", metric: "dates_completed", target: 2, type: "count", weight: 1, isHidden: false }],
                rewards: [{ type: "xp", value: "2000", amount: 2000, description: "2000 XP" }, { type: "currency", value: "gems", amount: 50, currencyType: "gems", description: "50 Gems" }, { type: "item", value: "date_boost", description: "Date Boost (2x XP on next date)" }] as Reward[],
                xpReward: 2000,
                currencyRewards: { coins: 0, gems: 50, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 7,
                difficulty: "medium",
                estimatedTimeMinutes: 120,
                isGroupQuest: false,
                tags: ["weekly", "dating"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "weekly_social",
                name: "Social Butterfly Weekly",
                description: "Start 5 new conversations this week",
                type: "weekly",
                category: "social",
                iconUrl: "/quests/weekly_social.png",
                objectives: [{ id: "conversations", description: "New conversations", metric: "conversations_started", target: 5, type: "count", weight: 1, isHidden: false }],
                rewards: [{ type: "xp", value: "1500", amount: 1500, description: "1500 XP" }, { type: "currency", value: "coins", amount: 200, currencyType: "coins", description: "200 Coins" }] as Reward[],
                xpReward: 1500,
                currencyRewards: { coins: 200, gems: 0, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 7,
                difficulty: "medium",
                estimatedTimeMinutes: 30,
                isGroupQuest: false,
                tags: ["weekly", "social"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Monthly
            {
                id: "monthly_explorer",
                name: "Monthly Explorer",
                description: "View 50 new profiles this month",
                type: "monthly",
                category: "exploration",
                iconUrl: "/quests/monthly_explorer.png",
                objectives: [{ id: "profiles", description: "View profiles", metric: "profiles_viewed", target: 50, type: "count", weight: 1, isHidden: false }],
                rewards: [{ type: "xp", value: "5000", amount: 5000, description: "5000 XP" }, { type: "currency", value: "gems", amount: 100, currencyType: "gems", description: "100 Gems" }] as Reward[],
                xpReward: 5000,
                currencyRewards: { coins: 0, gems: 100, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 30,
                difficulty: "medium",
                estimatedTimeMinutes: 60,
                isGroupQuest: false,
                tags: ["monthly", "exploration"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Social/Cooperative
            {
                id: "couple_date_night",
                name: "Couple Date Night",
                description: "Go on a date with your partner",
                type: "social",
                category: "dating",
                iconUrl: "/quests/couple_date_night.png",
                objectives: [
                    { id: "date", description: "Go on a date", metric: "dates_completed", target: 1, type: "count", weight: 1, isHidden: false },
                    { id: "photo", description: "Share a date photo", metric: "date_photos_shared", target: 1, type: "count", weight: 0.5, isHidden: false }
                ],
                rewards: [{ type: "xp", value: "1000", amount: 1000, description: "1000 XP" }, { type: "currency", value: "reputation", amount: 20, currencyType: "reputation", description: "20 Reputation" }] as Reward[],
                xpReward: 1000,
                currencyRewards: { coins: 0, gems: 0, tokens: 0, reputation: 20, xp: 0, energy: 0 },
                repeatable: true,
                cooldownDays: 7,
                difficulty: "easy",
                estimatedTimeMinutes: 120,
                isGroupQuest: true,
                minGroupSize: 2,
                maxGroupSize: 2,
                tags: ["social", "couple", "dating"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
        ];
        
        for (const quest of quests) {
            this.questCache.set(quest.id, quest);
        }
    }
    
    private initializeDefaultItems(): void {
        const items: Item[] = [
            // Cosmetics
            {
                id: "social_butterfly_badge",
                name: "Social Butterfly Badge",
                description: "Shows you're a conversation starter",
                type: "cosmetic",
                rarity: "uncommon",
                iconUrl: "/items/social_butterfly_badge.png",
                price: { currency: "coins", amount: 500 },
                effects: [{ type: "cosmetic", value: 1, description: "Profile badge" }],
                requirements: [],
                maxStack: 1,
                isTradeable: false,
                isGiftable: true,
                isSellable: false,
                tags: ["badge", "social"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "dating_pro_frame",
                name: "Dating Pro Frame",
                description: "Golden frame for experienced daters",
                type: "cosmetic",
                rarity: "rare",
                iconUrl: "/items/dating_pro_frame.png",
                price: { currency: "gems", amount: 500 },
                effects: [{ type: "cosmetic", value: 1, description: "Profile frame" }],
                requirements: [{ type: "achievement", value: "dating_pro", description: "Dating Pro achievement" }],
                maxStack: 1,
                isTradeable: false,
                isGiftable: true,
                isSellable: false,
                tags: ["frame", "dating"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "couple_frame",
                name: "Couple Frame",
                description: "Matching frames for couples",
                type: "cosmetic",
                rarity: "epic",
                iconUrl: "/items/couple_frame.png",
                price: { currency: "gems", amount: 1000 },
                effects: [{ type: "cosmetic", value: 1, description: "Couple profile frame" }],
                requirements: [{ type: "achievement", value: "relationship_ready", description: "In a relationship" }],
                maxStack: 2, // One for each partner
                isTradeable: false,
                isGiftable: true,
                isSellable: false,
                tags: ["frame", "couple", "relationship"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Consumables
            {
                id: "xp_boost_2x_1h",
                name: "2x XP Boost (1 Hour)",
                description: "Double all XP gained for 1 hour",
                type: "consumable",
                rarity: "uncommon",
                iconUrl: "/items/xp_boost.png",
                price: { currency: "gems", amount: 100 },
                effects: [{ type: "xp_boost", value: 2, durationSeconds: 3600, description: "2x XP for 1 hour" }],
                requirements: [],
                maxStack: 10,
                isTradeable: true,
                isGiftable: true,
                isSellable: true,
                sellPrice: 50,
                tags: ["boost", "xp", "consumable"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "date_boost",
                name: "Date Boost",
                description: "2x XP on your next date",
                type: "consumable",
                rarity: "rare",
                iconUrl: "/items/date_boost.png",
                price: { currency: "gems", amount: 200 },
                effects: [{ type: "xp_boost", value: 2, charges: 1, xpCategory: "dating", description: "2x Dating XP on next date" }],
                requirements: [],
                maxStack: 5,
                isTradeable: true,
                isGiftable: true,
                isSellable: true,
                sellPrice: 100,
                tags: ["boost", "dating", "consumable"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            {
                id: "message_reroll",
                name: "Message Reroll",
                description: "Regenerate AI conversation starter suggestions",
                type: "consumable",
                rarity: "common",
                iconUrl: "/items/message_reroll.png",
                price: { currency: "coins", amount: 50 },
                effects: [{ type: "custom", value: 1, description: "Reroll conversation starters" }],
                requirements: [],
                maxStack: 20,
                isTradeable: true,
                isGiftable: true,
                isSellable: true,
                sellPrice: 10,
                tags: ["utility", "messaging", "consumable"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Currency
            {
                id: "coin_pouch_small",
                name: "Small Coin Pouch",
                description: "Contains 500 Coins",
                type: "currency",
                rarity: "common",
                iconUrl: "/items/coin_pouch.png",
                price: { currency: "gems", amount: 50 },
                effects: [{ type: "currency", value: 500, currencyType: "coins", description: "500 Coins" }] as ItemEffect[],
                requirements: [],
                maxStack: 99,
                isTradeable: false,
                isGiftable: true,
                isSellable: false,
                tags: ["currency", "coins"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
            // Collectibles
            {
                id: "first_date_memory",
                name: "First Date Memory",
                description: "A keepsake from your first date",
                type: "collectible",
                rarity: "rare",
                iconUrl: "/items/first_date_memory.png",
                price: { currency: "coins", amount: 0, requiresPremium: false },
                effects: [{ type: "cosmetic", value: 1, description: "Memory album entry" }],
                requirements: [{ type: "achievement", value: "first_date", description: "First Date achievement" }],
                maxStack: 1,
                isTradeable: false,
                isGiftable: false,
                isSellable: false,
                tags: ["memory", "dating", "milestone"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
        ];
        
        for (const item of items) {
            this.itemCache.set(item.id, item);
        }
    }
    
    private initializeDefaultShop(): void {
        const shop: VirtualShop = {
            id: "main_shop",
            name: "Meetzo Emporium",
            description: "Your one-stop shop for all things Meetzo",
            categories: [
                {
                    id: "cosmetics",
                    name: "Cosmetics",
                    description: "Profile frames, badges, and themes",
                    iconUrl: "/shop/cosmetics.png",
                    itemIds: ["social_butterfly_badge", "dating_pro_frame", "couple_frame"],
                },
                {
                    id: "boosts",
                    name: "Boosts",
                    description: "XP and currency multipliers",
                    iconUrl: "/shop/boosts.png",
                    itemIds: ["xp_boost_2x_1h", "date_boost"],
                },
                {
                    id: "utility",
                    name: "Utility",
                    description: "Helpful tools and consumables",
                    iconUrl: "/shop/utility.png",
                    itemIds: ["message_reroll"],
                },
                {
                    id: "currency",
                    name: "Currency",
                    description: "Coin pouches and gem bundles",
                    iconUrl: "/shop/currency.png",
                    itemIds: ["coin_pouch_small"],
                },
                {
                    id: "collectibles",
                    name: "Collectibles",
                    description: "Memories and trophies",
                    iconUrl: "/shop/collectibles.png",
                    itemIds: ["first_date_memory"],
                },
            ],
            featuredItems: ["xp_boost_2x_1h", "dating_pro_frame", "coin_pouch_small"],
            refreshSchedule: { type: "daily", time: "00:00", timezone: "UTC" },
            currencyExchangeRates: {
                coins: { gems: 0.01, tokens: 0.1, reputation: 0, xp: 0, energy: 0 },
                gems: { coins: 100, tokens: 10, reputation: 0, xp: 0, energy: 0 },
                tokens: { coins: 10, gems: 0.1, reputation: 0, xp: 0, energy: 0 },
                reputation: { coins: 0, gems: 0, tokens: 0, xp: 0, energy: 0 },
                xp: { coins: 0, gems: 0, tokens: 0, reputation: 0, energy: 0 },
                energy: { coins: 0, gems: 0, tokens: 0, reputation: 0, xp: 0 },
            } as Record<CurrencyType, Partial<Record<CurrencyType, number>>>,
            isActive: true,
        };
        
        this.shopCache.set(shop.id, shop);
    }
    
    private initializeDefaultCollections(): void {
        const collections: Collection[] = [
            {
                id: "dating_milestones",
                name: "Dating Milestones",
                description: "Collect memories from your dating journey",
                iconUrl: "/collections/dating_milestones.png",
                items: ["first_date_memory"],
                completionReward: { type: "title", value: "Romantic Historian", description: "Title: Romantic Historian" },
                partialRewards: [
                    { count: 1, reward: { type: "xp", value: "500", amount: 500, description: "500 XP" } },
                ],
                isSecret: false,
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
        ];
        
        for (const collection of collections) {
            this.collectionCache.set(collection.id, collection);
        }
    }
    
    private initializeDefaultRecipes(): void {
        const recipes: CraftingRecipe[] = [
            {
                id: "xp_boost_2x_4h",
                name: "Extended XP Boost",
                description: "Combine four 1-hour boosts into a 4-hour boost",
                outputItemId: "xp_boost_2x_4h",
                outputQuantity: 1,
                ingredients: [
                    { itemId: "xp_boost_2x_1h", quantity: 4, isConsumed: true },
                ],
                requiredLevel: 10,
                xpReward: 100,
                successRate: 1.0,
                criticalChance: 0.1,
                criticalBonus: "xp_boost_2x_1h",
                cooldownSeconds: 0,
                tags: ["crafting", "boost"],
                createdAt: nowIso(),
                updatedAt: nowIso(),
            },
        ];
        
        for (const recipe of recipes) {
            this.recipeCache.set(recipe.id, recipe);
        }
    }
    
    private initializeDefaultBattlePass(): void {
        const battlePass: BattlePass = {
            id: "season_1_battlepass",
            seasonId: "season_1",
            name: "Season 1: New Beginnings",
            description: "Unlock exclusive rewards as you level up this season",
            iconUrl: "/battlepass/season_1.png",
            bannerUrl: "/battlepass/season_1_banner.png",
            startDate: nowIso(),
            endDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
            freeTrack: Array.from({ length: 50 }, (_, i) => ({
                tier: i + 1,
                freeRewards: i % 5 === 4 ? [{ type: "currency", value: "coins", amount: 100 * (i + 1), currencyType: "coins", description: `${100 * (i + 1)} Coins` }] : [{ type: "xp", value: "500", amount: 500, description: "500 XP" }],
                premiumRewards: i % 5 === 4 ? [{ type: "currency", value: "gems", amount: 50 * (i + 1), currencyType: "gems", description: `${50 * (i + 1)} Gems` }] : [{ type: "xp", value: "1000", amount: 1000, description: "1000 XP" }],
                xpRequired: (i + 1) * 1000,
            })),
            premiumTrack: Array.from({ length: 50 }, (_, i) => ({
                tier: i + 1,
                freeRewards: [],
                premiumRewards: i % 5 === 4 ? [{ type: "item", value: `season_1_exclusive_${i + 1}`, description: `Exclusive Season 1 Item` }] : [{ type: "xp", value: "2000", amount: 2000, description: "2000 XP" }],
                xpRequired: (i + 1) * 1000,
            })),
            premiumPrice: { gems: 1000 },
            xpPerTier: 1000,
            maxTier: 50,
            isActive: true,
        };
        
        this.battlePassCache.set(battlePass.id, battlePass);
    }
    
    // ============================================================================
    // XP & Leveling
    // ============================================================================
    
    getXPForLevel(level: number): number {
        return this.xpTables.get(level) || Math.floor(1000 * Math.pow(level, 1.5));
    }
    
    getLevelForXP(xp: number): number {
        for (let level = 1; level <= 1000; level++) {
            if (xp < this.getXPForLevel(level + 1)) {
                return level;
            }
        }
        return 1000;
    }
    
    getXPProgress(xp: number): { currentLevel: number; currentLevelXP: number; nextLevelXP: number; progress: number } {
        const level = this.getLevelForXP(xp);
        const currentLevelXP = this.getXPForLevel(level);
        const nextLevelXP = this.getXPForLevel(level + 1);
        const progress = (xp - currentLevelXP) / (nextLevelXP - currentLevelXP);
        return { currentLevel: level, currentLevelXP, nextLevelXP, progress: Math.max(0, Math.min(1, progress)) };
    }
    
    addXP(userId: string, amount: number, category: XPCategory = "overall", source: string = "unknown"): { leveledUp: boolean; newLevel: number; newPrestige: number; rewards: Reward[] } {
        const profile = this.getOrCreateUserProfile(userId);
        const oldLevel = profile.level;
        const oldPrestige = profile.prestige;
        
        // Apply category weight
        const weightedAmount = Math.floor(amount * this.xpCategoryWeights[category]);
        
        // Add to category and overall
        profile.xpByCategory[category] = (profile.xpByCategory[category] || 0) + weightedAmount;
        profile.overallXP += weightedAmount;
        
        // Check for level up
        const newLevel = this.getLevelForXP(profile.overallXP);
        let leveledUp = false;
        let newPrestige = oldPrestige;
        const rewards: Reward[] = [];
        
        if (newLevel > oldLevel) {
            leveledUp = true;
            profile.level = newLevel;
            
            // Level up rewards
            rewards.push({ type: "xp", value: "0", amount: 0, description: `Level ${newLevel}!` });
            rewards.push({ type: "currency", value: "coins", amount: newLevel * 10, currencyType: "coins", description: `${newLevel * 10} Coins` });
            
            // Every 10 levels: gem reward
            if (newLevel % 10 === 0) {
                rewards.push({ type: "currency", value: "gems", amount: newLevel, currencyType: "gems", description: `${newLevel} Gems` });
            }
            
            // Every 25 levels: special reward
            if (newLevel % 25 === 0) {
                rewards.push({ type: "item", value: `level_${newLevel}_reward`, description: `Level ${newLevel} Special Reward` });
            }
            
            // Prestige at level 100
            if (newLevel >= 100 && oldPrestige < 10) {
                const newPrestigeLevel = Math.floor(newLevel / 100);
                if (newPrestigeLevel > oldPrestige) {
                    newPrestige = newPrestigeLevel;
                    profile.prestige = newPrestige;
                    profile.level = newLevel % 100 || 100;
                    profile.overallXP = this.getXPForLevel(profile.level);
                    
                    rewards.push({ type: "title", value: `Prestige ${newPrestige}`, description: `Prestige ${newPrestige} Unlocked!` });
                    rewards.push({ type: "currency", value: "gems", amount: 1000 * newPrestige, currencyType: "gems", description: `${1000 * newPrestige} Gems` });
                    rewards.push({ type: "unlock", value: `prestige_${newPrestige}_perks`, description: `Prestige ${newPrestige} Perks` });
                }
            }
        }
        
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        
        // Record XP event for analytics
        this.recordXPEvent(userId, weightedAmount, category, source, leveledUp, newLevel);
        
        return { leveledUp, newLevel: profile.level, newPrestige, rewards };
    }
    
    // ============================================================================
    // Achievements
    // ============================================================================
    
    checkAchievementProgress(userId: string, metric: string, value: number): UserAchievement[] {
        const profile = this.getOrCreateUserProfile(userId);
        const newlyUnlocked: UserAchievement[] = [];
        
        for (const achievement of this.achievementCache.values()) {
            if (achievement.criteria.metric !== metric) continue;
            
            const existing = profile.achievements.find(a => a.achievementId === achievement.id);
            if (existing && !achievement.isRepeatable) continue;
            
            let progress = value;
            let unlocked = false;
            
            if (achievement.criteria.type === "count") {
                if (achievement.criteria.timeframe === "all_time") {
                    progress = value; // Total count
                }
                // For timeframe-limited, would need time-series data
            } else if (achievement.criteria.type === "streak") {
                const streak = profile.streaks.find(s => s.type === metric.replace("_streak", ""));
                progress = streak?.currentStreak || 0;
            } else if (achievement.criteria.type === "milestone") {
                progress = value >= achievement.criteria.target ? 1 : 0;
            }
            
            if (progress >= achievement.criteria.target) {
                unlocked = true;
            }
            
            if (unlocked) {
                const userAchievement: UserAchievement = {
                    achievementId: achievement.id,
                    unlockedAt: nowIso(),
                    progress: 1,
                    tier: 1,
                    isShowcased: achievement.rarity === "epic" || achievement.rarity === "legendary" || achievement.rarity === "mythic",
                    notificationSent: false,
                };
                
                if (existing) {
                    // Repeatable achievement - create new instance
                    existing.unlockedAt = nowIso();
                    existing.tier = (existing.tier || 1) + 1;
                    existing.notificationSent = false;
                    newlyUnlocked.push(existing);
                } else {
                    profile.achievements.push(userAchievement);
                    newlyUnlocked.push(userAchievement);
                }
                
                // Grant rewards
                this.grantRewards(userId, achievement.rewards);
                
                // Award XP
                this.addXP(userId, achievement.xpReward, "exploration", `achievement_${achievement.id}`);
            } else if (!existing && progress > 0) {
                // Track progress for progressive achievements
                const userAchievement: UserAchievement = {
                    achievementId: achievement.id,
                    unlockedAt: nowIso(),
                    progress: Math.min(1, progress / achievement.criteria.target),
                    tier: 1,
                    isShowcased: false,
                    notificationSent: false,
                };
                profile.achievements.push(userAchievement);
            }
        }
        
        this.userProfileCache.set(userId, profile);
        return newlyUnlocked;
    }
    
    // ============================================================================
    // Quests
    // ============================================================================
    
    getAvailableQuests(userId: string): Quest[] {
        const profile = this.getOrCreateUserProfile(userId);
        const now = new Date();
        const available: Quest[] = [];
        
        for (const quest of this.questCache.values()) {
            // Check if already active or completed
            const active = profile.activeQuests.find(q => q.questId === quest.id);
            if (active) continue;
            
            if (profile.completedQuests.includes(quest.id) && !quest.repeatable) continue;
            
            // Check prerequisites
            if (!this.checkQuestPrerequisites(profile, quest)) continue;
            
            // Check level requirements
            if (quest.minLevel && profile.level < quest.minLevel) continue;
            if (quest.maxLevel && profile.level > quest.maxLevel) continue;
            
            // Check date availability
            if (quest.startDate && new Date(quest.startDate) > now) continue;
            if (quest.endDate && new Date(quest.endDate) < now) continue;
            
            // Check cooldown for repeatable
            if (quest.repeatable && quest.cooldownDays) {
                const lastCompleted = profile.activeQuests.find(q => q.questId === quest.id && q.status === "claimed");
                if (lastCompleted && new Date(lastCompleted.claimedAt || 0).getTime() + quest.cooldownDays * 24 * 60 * 60 * 1000 > now.getTime()) {
                    continue;
                }
            }
            
            available.push(quest);
        }
        
        return available;
    }
    
    startQuest(userId: string, questId: string): UserQuest | null {
        const quest = this.questCache.get(questId);
        if (!quest) return null;
        
        const profile = this.getOrCreateUserProfile(userId);
        if (profile.activeQuests.find(q => q.questId === questId)) return null;
        
        if (!this.checkQuestPrerequisites(profile, quest)) return null;
        
        const userQuest: UserQuest = {
            questId,
            status: "active",
            startedAt: nowIso(),
            progress: {},
            expiresAt: quest.endDate,
            rewardClaimed: false,
        };
        
        // Initialize objective progress
        for (const objective of quest.objectives) {
            userQuest.progress[objective.id] = 0;
        }
        
        profile.activeQuests.push(userQuest);
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        
        return userQuest;
    }
    
    updateQuestProgress(userId: string, questId: string, objectiveId: string, progress: number): UserQuest | null {
        const profile = this.getOrCreateUserProfile(userId);
        const userQuest = profile.activeQuests.find(q => q.questId === questId);
        if (!userQuest || userQuest.status !== "active") return null;
        
        const quest = this.questCache.get(questId);
        if (!quest) return null;
        
        const objective = quest.objectives.find(o => o.id === objectiveId);
        if (!objective) return null;
        
        userQuest.progress[objectiveId] = Math.min(objective.target, progress);
        
        // Check if all objectives complete
        const allComplete = quest.objectives.every(o => (userQuest.progress[o.id] || 0) >= o.target);
        if (allComplete) {
            userQuest.status = "completed";
            userQuest.claimedAt = nowIso();
        }
        
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        
        return userQuest;
    }
    
    claimQuestReward(userId: string, questId: string): Reward[] | null {
        const profile = this.getOrCreateUserProfile(userId);
        const userQuest = profile.activeQuests.find(q => q.questId === questId);
        if (!userQuest || userQuest.status !== "completed" || userQuest.rewardClaimed) return null;
        
        const quest = this.questCache.get(questId);
        if (!quest) return null;
        
        userQuest.status = "claimed";
        userQuest.rewardClaimed = true;
        userQuest.claimedAt = nowIso();
        
        // Move to completed
        profile.completedQuests.push(questId);
        profile.activeQuests = profile.activeQuests.filter(q => q.questId !== questId);
        
        // Grant rewards
        const rewards = this.grantRewards(userId, quest.rewards);
        
        // Award XP
        this.addXP(userId, quest.xpReward, "exploration", `quest_${questId}`);
        
        // Award currency
        for (const [currency, amount] of Object.entries(quest.currencyRewards)) {
            if (amount > 0) {
                this.addCurrency(userId, currency as CurrencyType, amount);
            }
        }
        
        // Update stats
        profile.stats.questsCompleted++;
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        
        return rewards;
    }
    
    private checkQuestPrerequisites(profile: UserProfile, quest: Quest): boolean {
        if (!quest.prerequisites) return true;
        
        for (const prereq of quest.prerequisites) {
            switch (prereq.type) {
                case "level":
                    if (profile.level < parseInt(prereq.value)) return false;
                    break;
                case "achievement":
                    if (!profile.achievements.find(a => a.achievementId === prereq.value)) return false;
                    break;
                case "quest":
                    if (!profile.completedQuests.includes(prereq.value)) return false;
                    break;
                case "item":
                    if (!profile.inventory.find(i => i.itemId === prereq.value)) return false;
                    break;
                case "currency":
                    if ((profile.currencies[prereq.value as CurrencyType] || 0) < (prereq.amount || 1)) return false;
                    break;
                case "guild":
                    if (!profile.guildId || profile.guildId !== prereq.value) return false;
                    break;
            }
        }
        return true;
    }
    
    // ============================================================================
    // Currency & Inventory
    // ============================================================================
    
    addCurrency(userId: string, currency: CurrencyType, amount: number): void {
        const profile = this.getOrCreateUserProfile(userId);
        profile.currencies[currency] = (profile.currencies[currency] || 0) + amount;
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
    }
    
    spendCurrency(userId: string, currency: CurrencyType, amount: number): boolean {
        const profile = this.getOrCreateUserProfile(userId);
        const current = profile.currencies[currency] || 0;
        if (current < amount) return false;
        
        profile.currencies[currency] = current - amount;
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        return true;
    }
    
    addItem(userId: string, itemId: string, quantity: number = 1): InventoryItem[] {
        const profile = this.getOrCreateUserProfile(userId);
        const item = this.itemCache.get(itemId);
        if (!item) return [];
        
        const added: InventoryItem[] = [];
        for (let i = 0; i < quantity; i++) {
            // Check max owned
            if (item.maxOwned && profile.inventory.filter(inv => inv.itemId === itemId).length >= item.maxOwned) {
                break;
            }
            
            // Find existing stack
            let existing = profile.inventory.find(inv => inv.itemId === itemId && inv.quantity < item.maxStack);
            if (existing) {
                existing.quantity++;
                added.push(existing);
            } else {
                const newItem: InventoryItem = {
                    itemId,
                    itemType: item.type,
                    quantity: 1,
                    acquiredAt: nowIso(),
                    expiresAt: item.durationSeconds ? new Date(Date.now() + item.durationSeconds * 1000).toISOString() : undefined,
                    metadata: {},
                    isEquipped: false,
                    isFavorite: false,
                    isTradeable: item.isTradeable,
                    isGiftable: item.isGiftable,
                };
                profile.inventory.push(newItem);
                added.push(newItem);
            }
        }
        
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        return added;
    }
    
    equipItem(userId: string, itemId: string, slot?: string): boolean {
        const profile = this.getOrCreateUserProfile(userId);
        const item = profile.inventory.find(i => i.itemId === itemId);
        if (!item) return false;
        
        const itemDef = this.itemCache.get(itemId);
        if (!itemDef) return false;
        
        // Unequip current item in slot
        if (slot) {
            const currentEquipped = profile.inventory.find(i => i.isEquipped && i.metadata.slot === slot);
            if (currentEquipped) {
                currentEquipped.isEquipped = false;
                delete currentEquipped.metadata.slot;
            }
        }
        
        item.isEquipped = true;
        if (slot) item.metadata.slot = slot;
        
        // Apply effects
        this.applyItemEffects(userId, itemDef);
        
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        return true;
    }
    
    private applyItemEffects(userId: string, item: Item): void {
        for (const effect of item.effects) {
            switch (effect.type) {
                case "xp_boost":
                    // Would apply temporary boost
                    break;
                case "stat_boost":
                    // Would apply stat modification
                    break;
                case "cosmetic":
                    // Apply cosmetic (frame, badge, theme)
                    if (effect.value === 1) {
                        const profile = this.getOrCreateUserProfile(userId);
                        if (item.tags.includes("frame")) profile.activeFrame = item.id;
                        else if (item.tags.includes("badge")) profile.activeBadge = item.id;
                        else if (item.tags.includes("theme")) profile.activeTheme = item.id;
                    }
                    break;
            }
        }
    }
    
    // ============================================================================
    // Leaderboards
    // ============================================================================
    
    getLeaderboard(leaderboardId: string, userId?: string): Leaderboard | null {
        let leaderboard = this.leaderboardCache.get(leaderboardId);
        if (!leaderboard) {
            // Generate mock leaderboard
            leaderboard = this.generateMockLeaderboard(leaderboardId);
            this.leaderboardCache.set(leaderboardId, leaderboard);
        }
        
        if (userId) {
            // Find user's rank
            const userEntry = leaderboard.entries.find(e => e.userId === userId);
            if (userEntry) {
                leaderboard.userRank = { ...userEntry, isCurrentUser: true };
            }
        }
        
        return leaderboard;
    }
    
    private generateMockLeaderboard(id: string): Leaderboard {
        const entries: LeaderboardEntry[] = Array.from({ length: 100 }, (_, i) => ({
            rank: i + 1,
            userId: `user_${i + 1}`,
            displayName: `User ${i + 1}`,
            avatarUrl: `/avatars/user_${i + 1}.png`,
            value: 10000 - i * 100 + Math.floor(Math.random() * 50),
            change: Math.floor(Math.random() * 10) - 5,
            isCurrentUser: false,
        }));
        
        return {
            id,
            name: id.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
            type: "global",
            period: "weekly",
            metric: "xp",
            entries,
            totalParticipants: 10000,
            startsAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
            endsAt: nowIso(),
            updatedAt: nowIso(),
            rewards: [
                { rankRange: [1, 1], rewards: [{ type: "currency", value: "gems", amount: 1000, currencyType: "gems", description: "1000 Gems" }, { type: "item", value: "top_1_badge", description: "Top 1 Badge" }] as Reward[] },
                { rankRange: [2, 3], rewards: [{ type: "currency", value: "gems", amount: 500, currencyType: "gems", description: "500 Gems" }] as Reward[] },
                { rankRange: [4, 10], rewards: [{ type: "currency", value: "gems", amount: 200, currencyType: "gems", description: "200 Gems" }] as Reward[] },
                { rankRange: [11, 100], rewards: [{ type: "currency", value: "coins", amount: 1000, currencyType: "coins", description: "1000 Coins" }] as Reward[] },
            ],
        };
    }
    
    // ============================================================================
    // Guilds
    // ============================================================================
    
    createGuild(leaderId: string, name: string, description: string, type: GuildType, settings: Partial<GuildSettings> = {}): Guild {
        const id = `guild_${uuidv4()}`;
        const now = nowIso();
        
        const leaderProfile = this.getOrCreateUserProfile(leaderId);
        
        const guild: Guild = {
            id,
            name,
            description,
            type,
            iconUrl: "/guilds/default_icon.png",
            bannerUrl: "/guilds/default_banner.png",
            leaderId,
            officers: [],
            members: [{
                userId: leaderId,
                role: "founder",
                joinedAt: now,
                contributionXP: 0,
                contributionCurrency: { coins: 0, gems: 0, tokens: 0, reputation: 0, xp: 0, energy: 0 },
                lastActiveAt: now,
                isOnline: true,
            }],
            maxMembers: 50,
            level: 1,
            xp: 0,
            treasury: { coins: 0, gems: 0, tokens: 0, reputation: 0, xp: 0, energy: 0 },
            perks: [],
            achievements: [],
            quests: [],
            settings: {
                isPublic: true,
                requiresApproval: false,
                minLevel: 1,
                autoAcceptApplications: true,
                chatEnabled: true,
                voiceEnabled: false,
                eventsEnabled: true,
                maxOfficers: 5,
                language: "en",
                ...settings,
            },
            createdAt: now,
            updatedAt: now,
        };
        
        // Update leader profile
        leaderProfile.guildId = id;
        leaderProfile.guildRole = "founder";
        this.userProfileCache.set(leaderId, leaderProfile);
        
        this.guildCache.set(id, guild);
        return guild;
    }
    
    joinGuild(userId: string, guildId: string): boolean {
        const guild = this.guildCache.get(guildId);
        if (!guild) return false;
        if (guild.members.length >= guild.maxMembers) return false;
        if (guild.members.some(m => m.userId === userId)) return false;
        
        const profile = this.getOrCreateUserProfile(userId);
        if (profile.guildId) return false; // Already in a guild
        
        const now = nowIso();
        guild.members.push({
            userId,
            role: "member",
            joinedAt: now,
            contributionXP: 0,
            contributionCurrency: { coins: 0, gems: 0, tokens: 0, reputation: 0, xp: 0, energy: 0 },
            lastActiveAt: now,
            isOnline: true,
        });
        
        profile.guildId = guildId;
        profile.guildRole = "member";
        profile.updatedAt = now;
        
        this.userProfileCache.set(userId, profile);
        guild.updatedAt = now;
        return true;
    }
    
    // ============================================================================
    // Social Challenges
    // ============================================================================
    
    createSocialChallenge(initiatorId: string, data: Omit<SocialChallenge, "id" | "initiatorId" | "participants" | "status" | "createdAt" | "updatedAt">): SocialChallenge {
        const id = `challenge_${uuidv4()}`;
        const now = nowIso();
        
        const initiatorProfile = this.getOrCreateUserProfile(initiatorId);
        
        const challenge: SocialChallenge = {
            ...data,
            id,
            initiatorId,
            participants: [{
                userId: initiatorId,
                displayName: initiatorProfile.displayName,
                avatarUrl: initiatorProfile.avatarUrl,
                joinedAt: now,
                progress: {},
                contribution: 0,
                isReady: false,
                hasClaimedReward: false,
            }],
            status: "pending",
            createdAt: now,
            updatedAt: now,
        };
        
        // Initialize progress
        for (const objective of challenge.objectives) {
            challenge.participants[0].progress[objective.id] = 0;
        }
        
        this.challengeCache.set(id, challenge);
        return challenge;
    }
    
    joinChallenge(challengeId: string, userId: string): boolean {
        const challenge = this.challengeCache.get(challengeId);
        if (!challenge || challenge.status !== "pending") return false;
        if (challenge.participants.length >= challenge.maxParticipants) return false;
        if (challenge.participants.some(p => p.userId === userId)) return false;
        
        const profile = this.getOrCreateUserProfile(userId);
        
        challenge.participants.push({
            userId,
            displayName: profile.displayName,
            avatarUrl: profile.avatarUrl,
            joinedAt: nowIso(),
            progress: {},
            contribution: 0,
            isReady: false,
            hasClaimedReward: false,
        });
        
        // Initialize progress
        for (const objective of challenge.objectives) {
            challenge.participants[challenge.participants.length - 1].progress[objective.id] = 0;
        }
        
        challenge.updatedAt = nowIso();
        return true;
    }
    
    // ============================================================================
    // Shop & Purchases
    // ============================================================================
    
    purchaseItem(userId: string, itemId: string, currency: CurrencyType = "coins"): boolean {
        const item = this.itemCache.get(itemId);
        if (!item) return false;
        
        const profile = this.getOrCreateUserProfile(userId);
        const price = item.price.discountedAmount || item.price.amount;
        
        if (item.price.requiresPremium && !this.hasPremium(userId)) return false;
        
        if (!this.spendCurrency(userId, currency, price)) return false;
        
        this.addItem(userId, itemId, 1);
        
        // Record purchase
        this.recordPurchase(userId, itemId, price, currency);
        
        return true;
    }
    
    private hasPremium(userId: string): boolean {
        // Check if user has premium subscription
        return true; // Simplified
    }
    
    // ============================================================================
    // Crafting
    // ============================================================================
    
    craftItem(userId: string, recipeId: string): { success: boolean; critical: boolean; output: InventoryItem[] } {
        const recipe = this.recipeCache.get(recipeId);
        if (!recipe) return { success: false, critical: false, output: [] };
        
        const profile = this.getOrCreateUserProfile(userId);
        if (profile.level < recipe.requiredLevel) return { success: false, critical: false, output: [] };
        
        // Check ingredients
        for (const ingredient of recipe.ingredients) {
            const owned = profile.inventory.filter(i => i.itemId === ingredient.itemId).reduce((sum, i) => sum + i.quantity, 0);
            if (owned < ingredient.quantity) return { success: false, critical: false, output: [] };
        }
        
        // Consume ingredients
        for (const ingredient of recipe.ingredients) {
            if (ingredient.isConsumed) {
                let remaining = ingredient.quantity;
                for (const invItem of profile.inventory) {
                    if (invItem.itemId === ingredient.itemId && remaining > 0) {
                        const consume = Math.min(invItem.quantity, remaining);
                        invItem.quantity -= consume;
                        remaining -= consume;
                        if (invItem.quantity === 0) {
                            profile.inventory = profile.inventory.filter(i => i !== invItem);
                        }
                    }
                }
            }
        }
        
        // Roll for success
        const roll = Math.random();
        const success = roll <= recipe.successRate;
        const critical = roll <= recipe.criticalChance;
        
        let output: InventoryItem[] = [];
        if (success) {
            output = this.addItem(userId, recipe.outputItemId, recipe.outputQuantity);
            
            // Critical bonus
            if (critical && recipe.criticalBonus) {
                output.push(...this.addItem(userId, recipe.criticalBonus, 1));
            }
            
            // Award XP
            this.addXP(userId, recipe.xpReward, "creator", `crafting_${recipeId}`);
        }
        
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        
        return { success, critical, output };
    }
    
    // ============================================================================
    // Battle Pass
    // ============================================================================
    
    getBattlePass(battlePassId: string): BattlePass | null {
        return this.battlePassCache.get(battlePassId) || null;
    }
    
    claimBattlePassTier(userId: string, battlePassId: string, tier: number, isPremium: boolean): Reward[] | null {
        const battlePass = this.battlePassCache.get(battlePassId);
        if (!battlePass || !battlePass.isActive) return null;
        
        const profile = this.getOrCreateUserProfile(userId);
        const seasonPass = profile.seasonPass;
        
        if (seasonPass.seasonId !== battlePass.seasonId) return null;
        
        const track = isPremium ? battlePass.premiumTrack : battlePass.freeTrack;
        const tierData = track.find(t => t.tier === tier);
        if (!tierData) return null;
        
        const claimedTrack = isPremium ? seasonPass.premiumTrackClaimed : seasonPass.freeTrackClaimed;
        if (claimedTrack.includes(tier)) return null;
        
        // Check if tier is unlocked
        if (seasonPass.tier < tier) return null;
        
        // Check premium access
        if (isPremium && !seasonPass.isPremium) return null;
        
        // Claim rewards
        const rewards = isPremium ? [...tierData.freeRewards, ...tierData.premiumRewards] : tierData.freeRewards;
        const granted = this.grantRewards(userId, rewards);
        
        claimedTrack.push(tier);
        profile.updatedAt = nowIso();
        this.userProfileCache.set(userId, profile);
        
        return granted;
    }
    
    // ============================================================================
    // Matchmaking Rating
    // ============================================================================
    
    getMMR(userId: string, seasonId: string): MatchmakingRating | null {
        const key = `${userId}|${seasonId}`;
        let mmr = this.mmrCache.get(key);
        if (!mmr) {
            mmr = this.generateDefaultMMR(userId, seasonId);
            this.mmrCache.set(key, mmr);
        }
        return mmr;
    }
    
    private generateDefaultMMR(userId: string, seasonId: string): MatchmakingRating {
        return {
            userId,
            mmr: 1200,
            rating: "Silver",
            division: 3,
            peakMMR: 1200,
            peakRating: "Silver",
            wins: 0,
            losses: 0,
            draws: 0,
            streak: 0,
            lastMatchAt: nowIso(),
            seasonId,
            placementMatchesRemaining: 10,
            isRanked: true,
        };
    }
    
    updateMMR(userId: string, seasonId: string, result: "win" | "loss" | "draw", opponentMMR: number): MatchmakingRating {
        const mmr = this.getMMR(userId, seasonId);
        if (!mmr) throw new Error("MMR not found");
        
        // ELO-style calculation
        const kFactor = mmr.placementMatchesRemaining > 0 ? 40 : 24;
        const expectedScore = 1 / (1 + Math.pow(10, (opponentMMR - mmr.mmr) / 400));
        const actualScore = result === "win" ? 1 : result === "draw" ? 0.5 : 0;
        
        const mmrChange = Math.round(kFactor * (actualScore - expectedScore));
        mmr.mmr += mmrChange;
        mmr.lastMatchAt = nowIso();
        
        if (result === "win") {
            mmr.wins++;
            mmr.streak = Math.max(1, mmr.streak + 1);
        } else if (result === "loss") {
            mmr.losses++;
            mmr.streak = Math.min(-1, mmr.streak - 1);
        } else {
            mmr.draws++;
            mmr.streak = 0;
        }
        
        if (mmr.placementMatchesRemaining > 0) {
            mmr.placementMatchesRemaining--;
        }
        
        // Update rating
        mmr.rating = this.mmrToRating(mmr.mmr);
        mmr.division = this.mmrToDivision(mmr.mmr);
        
        if (mmr.mmr > mmr.peakMMR) {
            mmr.peakMMR = mmr.mmr;
            mmr.peakRating = mmr.rating;
        }
        
        this.mmrCache.set(`${userId}|${seasonId}`, mmr);
        return mmr;
    }
    
    private mmrToRating(mmr: number): string {
        if (mmr >= 3000) return "Grandmaster";
        if (mmr >= 2700) return "Master";
        if (mmr >= 2400) return "Diamond";
        if (mmr >= 2100) return "Platinum";
        if (mmr >= 1800) return "Gold";
        if (mmr >= 1500) return "Silver";
        return "Bronze";
    }
    
    private mmrToDivision(mmr: number): number {
        const rating = this.mmrToRating(mmr);
        const ratingFloors: Record<string, number> = {
            "Bronze": 0, "Silver": 1500, "Gold": 1800, "Platinum": 2100,
            "Diamond": 2400, "Master": 2700, "Grandmaster": 3000
        };
        const floor = ratingFloors[rating] || 0;
        const division = Math.floor((mmr - floor) / 75) + 1;
        return Math.max(1, Math.min(4, division));
    }
    
    // ============================================================================
    // Helper Methods
    // ============================================================================
    
    private getOrCreateUserProfile(userId: string): UserProfile {
        let profile = this.userProfileCache.get(userId);
        if (!profile) {
            profile = this.createDefaultProfile(userId);
            this.userProfileCache.set(userId, profile);
        }
        return profile;
    }
    
    private createDefaultProfile(userId: string): UserProfile {
        const now = nowIso();
        return {
            userId,
            displayName: `User ${userId.slice(-4)}`,
            avatarUrl: "/avatars/default.png",
            level: 1,
            overallXP: 0,
            xpByCategory: {
                social: 0,
                dating: 0,
                wellness: 0,
                creator: 0,
                exploration: 0,
                community: 0,
                overall: 0,
            },
            prestige: 0,
            stats: this.getDefaultStats(),
            currencies: {
                coins: 1000,
                gems: 0,
                tokens: 0,
                reputation: 0,
                xp: 0,
                energy: 100,
            },
            inventory: [],
            achievements: [],
            activeQuests: [],
            completedQuests: [],
            questProgress: {},
            streaks: [],
            reputation: 0,
            trustScore: 50,
            matchmakingRating: 1200,
            seasonPass: {
                seasonId: "season_1",
                tier: 0,
                xp: 0,
                freeTrackClaimed: [],
                premiumTrackClaimed: [],
                isPremium: false,
            },
            settings: {
                notificationsEnabled: true,
                achievementNotifications: true,
                questNotifications: true,
                streakNotifications: true,
                leaderboardNotifications: true,
                socialChallengeNotifications: true,
                showProgressOnProfile: true,
                autoClaimRewards: false,
                reducedMotion: false,
                soundEnabled: true,
            },
            lastActiveAt: now,
            createdAt: now,
            updatedAt: now,
        };
    }
    
    private getDefaultStats(): UserGameStats {
        return {
            totalMatches: 0,
            totalMessages: 0,
            totalDates: 0,
            totalDateHours: 0,
            profileViews: 0,
            likesGiven: 0,
            likesReceived: 0,
            superLikesGiven: 0,
            superLikesReceived: 0,
            giftsGiven: 0,
            giftsReceived: 0,
            tipsGiven: 0,
            tipsReceived: 0,
            contentCreated: 0,
            contentViews: 0,
            eventsAttended: 0,
            eventsHosted: 0,
            questsCompleted: 0,
            achievementsUnlocked: 0,
            maxStreakDays: 0,
            currentStreakDays: 0,
            longestConversationDays: 0,
            friendsCount: 0,
            blocksCount: 0,
            reportsMade: 0,
            reportsReceived: 0,
        };
    }
    
    private grantRewards(userId: string, rewards: Reward[]): Reward[] {
        const granted: Reward[] = [];
        for (const reward of rewards) {
            switch (reward.type) {
                case "xp":
                    this.addXP(userId, reward.amount || 0, "exploration", `reward_${reward.type}`);
                    granted.push(reward);
                    break;
                case "currency":
                    if (reward.currencyType && reward.amount) {
                        this.addCurrency(userId, reward.currencyType, reward.amount);
                        granted.push(reward);
                    }
                    break;
                case "item":
                    if (reward.amount && reward.amount > 1) {
                        this.addItem(userId, reward.value, reward.amount);
                    } else {
                        this.addItem(userId, reward.value, 1);
                    }
                    granted.push(reward);
                    break;
                case "title":
                    const profile = this.getOrCreateUserProfile(userId);
                    profile.title = reward.value;
                    granted.push(reward);
                    break;
                case "frame":
                    profile.activeFrame = reward.value;
                    granted.push(reward);
                    break;
                case "badge":
                    profile.activeBadge = reward.value;
                    granted.push(reward);
                    break;
                case "theme":
                    profile.activeTheme = reward.value;
                    granted.push(reward);
                    break;
                case "reputation":
                    if (reward.amount) {
                        profile.reputation += reward.amount;
                        granted.push(reward);
                    }
                    break;
            }
        }
        return granted;
    }
    
    private recordXPEvent(userId: string, amount: number, category: XPCategory, source: string, leveledUp: boolean, newLevel: number): void {
        // In production: send to analytics
        console.log(`[XP EVENT] ${userId} | ${amount} ${category} | ${source} | Level up: ${leveledUp} (${newLevel})`);
    }
    
    private recordPurchase(userId: string, itemId: string, price: number, currency: CurrencyType): void {
        console.log(`[PURCHASE] ${userId} | ${itemId} | ${price} ${currency}`);
    }
    
    // ============================================================================
    // Public API
    // ============================================================================
    
    getUserProfile(userId: string): UserProfile {
        return this.getOrCreateUserProfile(userId);
    }
    
    getAchievement(achievementId: string): Achievement | null {
        return this.achievementCache.get(achievementId) || null;
    }
    
    getQuest(questId: string): Quest | null {
        return this.questCache.get(questId) || null;
    }
    
    getItem(itemId: string): Item | null {
        return this.itemCache.get(itemId) || null;
    }
    
    getShop(shopId: string): VirtualShop | null {
        return this.shopCache.get(shopId) || null;
    }
    
    getCollection(collectionId: string): Collection | null {
        return this.collectionCache.get(collectionId) || null;
    }
    
    getRecipe(recipeId: string): CraftingRecipe | null {
        return this.recipeCache.get(recipeId) || null;
    }
    
    getGuild(guildId: string): Guild | null {
        return this.guildCache.get(guildId) || null;
    }
    
    getTournament(tournamentId: string): Tournament | null {
        return this.tournamentCache.get(tournamentId) || null;
    }
    
    getChallenge(challengeId: string): SocialChallenge | null {
        return this.challengeCache.get(challengeId) || null;
    }
}

// ============================================================================
// Database Schema (for server-side persistence)
// ============================================================================

export const GAMIFICATION_SCHEMA = `
-- User gamification profiles
CREATE TABLE IF NOT EXISTS user_gamification (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  level INTEGER NOT NULL DEFAULT 1,
  overall_xp INTEGER NOT NULL DEFAULT 0,
  xp_by_category TEXT NOT NULL DEFAULT '{}', -- JSON
  prestige INTEGER NOT NULL DEFAULT 0,
  title TEXT,
  active_frame TEXT,
  active_badge TEXT,
  active_theme TEXT,
  stats TEXT NOT NULL DEFAULT '{}', -- JSON UserGameStats
  currencies TEXT NOT NULL DEFAULT '{}', -- JSON
  inventory TEXT NOT NULL DEFAULT '[]', -- JSON array InventoryItem
  achievements TEXT NOT NULL DEFAULT '[]', -- JSON array UserAchievement
  active_quests TEXT NOT NULL DEFAULT '[]', -- JSON array UserQuest
  completed_quests TEXT NOT NULL DEFAULT '[]', -- JSON array
  quest_progress TEXT NOT NULL DEFAULT '{}', -- JSON
  streaks TEXT NOT NULL DEFAULT '[]', -- JSON array UserStreak
  guild_id TEXT,
  guild_role TEXT,
  reputation INTEGER NOT NULL DEFAULT 0,
  trust_score INTEGER NOT NULL DEFAULT 50,
  matchmaking_rating INTEGER NOT NULL DEFAULT 1200,
  season_pass TEXT NOT NULL DEFAULT '{}', -- JSON SeasonPassStatus
  settings TEXT NOT NULL DEFAULT '{}', -- JSON GamificationSettings
  last_active_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_gamification_level ON user_gamification(level);
CREATE INDEX IF NOT EXISTS idx_gamification_guild ON user_gamification(guild_id);
CREATE INDEX IF NOT EXISTS idx_gamification_xp ON user_gamification(overall_xp);

-- Achievements
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL, -- onboarding, social, dating, wellness, creator, exploration, community, seasonal, special, milestone, secret
  rarity TEXT NOT NULL DEFAULT 'common', -- common, uncommon, rare, epic, legendary, mythic
  icon_url TEXT NOT NULL DEFAULT '',
  animated_icon_url TEXT,
  criteria TEXT NOT NULL DEFAULT '{}', -- JSON AchievementCriteria
  rewards TEXT NOT NULL DEFAULT '[]', -- JSON array Reward
  tiers TEXT, -- JSON array AchievementTier
  prerequisites TEXT NOT NULL DEFAULT '[]', -- JSON array
  is_secret INTEGER NOT NULL DEFAULT 0,
  is_repeatable INTEGER NOT NULL DEFAULT 0,
  max_progress INTEGER,
  season_id TEXT,
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  xp_reward INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_achievements_category ON achievements(category);
CREATE INDEX IF NOT EXISTS idx_achievements_rarity ON achievements(rarity);
CREATE INDEX IF NOT EXISTS idx_achievements_season ON achievements(season_id);

-- Quests
CREATE TABLE IF NOT EXISTS quests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- daily, weekly, monthly, seasonal, special, tutorial, milestone, social, cooperative
  category TEXT NOT NULL,
  icon_url TEXT NOT NULL DEFAULT '',
  objectives TEXT NOT NULL DEFAULT '[]', -- JSON array QuestObjective
  rewards TEXT NOT NULL DEFAULT '[]', -- JSON array Reward
  xp_reward INTEGER NOT NULL DEFAULT 0,
  currency_rewards TEXT NOT NULL DEFAULT '{}', -- JSON
  prerequisites TEXT NOT NULL DEFAULT '[]', -- JSON array QuestPrerequisite
  repeatable INTEGER NOT NULL DEFAULT 0,
  cooldown_days INTEGER,
  start_date TEXT,
  end_date TEXT,
  season_id TEXT,
  min_level INTEGER,
  max_level INTEGER,
  required_achievements TEXT NOT NULL DEFAULT '[]', -- JSON array
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  difficulty TEXT NOT NULL DEFAULT 'easy', -- easy, medium, hard, expert, adaptive
  estimated_time_minutes INTEGER,
  is_group_quest INTEGER NOT NULL DEFAULT 0,
  min_group_size INTEGER,
  max_group_size INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quests_type ON quests(type);
CREATE INDEX IF NOT EXISTS idx_quests_category ON quests(category);
CREATE INDEX IF NOT EXISTS idx_quests_season ON quests(season_id);

-- Items
CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- cosmetic, consumable, equipment, collectible, currency, ticket, gift, tool
  rarity TEXT NOT NULL DEFAULT 'common', -- common, uncommon, rare, epic, legendary, mythic, unique
  icon_url TEXT NOT NULL DEFAULT '',
  animated_icon_url TEXT,
  model_url TEXT,
  price TEXT NOT NULL DEFAULT '{}', -- JSON ShopPrice
  effects TEXT NOT NULL DEFAULT '[]', -- JSON array ItemEffect
  requirements TEXT NOT NULL DEFAULT '[]', -- JSON array ItemRequirement
  max_stack INTEGER NOT NULL DEFAULT 1,
  max_owned INTEGER,
  cooldown_seconds INTEGER,
  duration_seconds INTEGER,
  is_tradeable INTEGER NOT NULL DEFAULT 0,
  is_giftable INTEGER NOT NULL DEFAULT 0,
  is_sellable INTEGER NOT NULL DEFAULT 0,
  sell_price INTEGER,
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  collection_id TEXT,
  collection_number INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_type ON items(type);
CREATE INDEX IF NOT EXISTS idx_items_rarity ON items(rarity);
CREATE INDEX IF NOT EXISTS idx_items_collection ON items(collection_id);

-- Shops
CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  categories TEXT NOT NULL DEFAULT '[]', -- JSON array ShopCategory
  featured_items TEXT NOT NULL DEFAULT '[]', -- JSON array
  refresh_schedule TEXT NOT NULL DEFAULT '{}', -- JSON RefreshSchedule
  currency_exchange_rates TEXT NOT NULL DEFAULT '{}', -- JSON
  is_active INTEGER NOT NULL DEFAULT 1
);

-- Collections
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]', -- JSON array
  completion_reward TEXT NOT NULL DEFAULT '{}', -- JSON Reward
  partial_rewards TEXT NOT NULL DEFAULT '[]', -- JSON array PartialCollectionReward
  is_secret INTEGER NOT NULL DEFAULT 0,
  season_id TEXT
);

-- Crafting recipes
CREATE TABLE IF NOT EXISTS crafting_recipes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  output_item_id TEXT NOT NULL,
  output_quantity INTEGER NOT NULL DEFAULT 1,
  ingredients TEXT NOT NULL DEFAULT '[]', -- JSON array CraftingIngredient
  required_station TEXT,
  required_level INTEGER NOT NULL DEFAULT 1,
  xp_reward INTEGER NOT NULL DEFAULT 0,
  success_rate REAL NOT NULL DEFAULT 1.0,
  critical_chance REAL NOT NULL DEFAULT 0.0,
  critical_bonus TEXT,
  cooldown_seconds INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Battle passes
CREATE TABLE IF NOT EXISTS battle_passes (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  free_track TEXT NOT NULL DEFAULT '[]', -- JSON array BattlePassTier
  premium_track TEXT NOT NULL DEFAULT '[]', -- JSON array BattlePassTier
  premium_price TEXT NOT NULL DEFAULT '{}', -- JSON
  xp_per_tier INTEGER NOT NULL DEFAULT 1000,
  max_tier INTEGER NOT NULL DEFAULT 50,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_battlepasses_season ON battle_passes(season_id);

-- Guilds
CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- social, dating_support, wellness, creator, interest_based, location_based, competitive
  icon_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  leader_id TEXT NOT NULL,
  officers TEXT NOT NULL DEFAULT '[]', -- JSON array
  members TEXT NOT NULL DEFAULT '[]', -- JSON array GuildMember
  max_members INTEGER NOT NULL DEFAULT 50,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  treasury TEXT NOT NULL DEFAULT '{}', -- JSON
  perks TEXT NOT NULL DEFAULT '[]', -- JSON array GuildPerk
  achievements TEXT NOT NULL DEFAULT '[]', -- JSON array GuildAchievement
  quests TEXT NOT NULL DEFAULT '[]', -- JSON array GuildQuest
  settings TEXT NOT NULL DEFAULT '{}', -- JSON GuildSettings
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guilds_type ON guilds(type);
CREATE INDEX IF NOT EXISTS idx_guilds_leader ON guilds(leader_id);

-- Tournaments
CREATE TABLE IF NOT EXISTS tournaments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- matching, dating, creativity, knowledge, wellness, social
  status TEXT NOT NULL DEFAULT 'upcoming', -- upcoming, registration_open, in_progress, completed, cancelled
  format TEXT NOT NULL DEFAULT '{}', -- JSON TournamentFormat
  icon_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  max_participants INTEGER NOT NULL DEFAULT 64,
  current_participants INTEGER NOT NULL DEFAULT 0,
  entry_fee TEXT NOT NULL DEFAULT '{}', -- JSON
  prize_pool TEXT NOT NULL DEFAULT '{}', -- JSON
  prize_distribution TEXT NOT NULL DEFAULT '[]', -- JSON array PrizeDistribution
  schedule TEXT NOT NULL DEFAULT '{}', -- JSON TournamentSchedule
  rules TEXT NOT NULL DEFAULT '{}', -- JSON TournamentRules
  brackets TEXT NOT NULL DEFAULT '[]', -- JSON array TournamentBracket
  standings TEXT NOT NULL DEFAULT '[]', -- JSON array TournamentStanding
  season_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tournaments_status ON tournaments(status);
CREATE INDEX IF NOT EXISTS idx_tournaments_season ON tournaments(season_id);

-- Social challenges
CREATE TABLE IF NOT EXISTS social_challenges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- cooperative, competitive, race, collection, custom
  initiator_id TEXT NOT NULL,
  participants TEXT NOT NULL DEFAULT '[]', -- JSON array ChallengeParticipant
  max_participants INTEGER NOT NULL DEFAULT 10,
  objectives TEXT NOT NULL DEFAULT '[]', -- JSON array ChallengeObjective
  rewards TEXT NOT NULL DEFAULT '[]', -- JSON array Reward
  status TEXT NOT NULL DEFAULT 'pending', -- pending, active, completed, failed, cancelled
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_challenges_status ON social_challenges(status);
CREATE INDEX IF NOT EXISTS idx_challenges_initiator ON social_challenges(initiator_id);

-- Matchmaking ratings
CREATE TABLE IF NOT EXISTS matchmaking_ratings (
  user_id TEXT NOT NULL,
  season_id TEXT NOT NULL,
  mmr INTEGER NOT NULL DEFAULT 1200,
  rating TEXT NOT NULL DEFAULT 'Silver',
  division INTEGER NOT NULL DEFAULT 3,
  peak_mmr INTEGER NOT NULL DEFAULT 1200,
  peak_rating TEXT NOT NULL DEFAULT 'Silver',
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  draws INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  last_match_at TEXT NOT NULL,
  placement_matches_remaining INTEGER NOT NULL DEFAULT 10,
  is_ranked INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, season_id)
);

CREATE INDEX IF NOT EXISTS idx_mmr_season ON matchmaking_ratings(season_id, mmr);
CREATE INDEX IF NOT EXISTS idx_mmr_rating ON matchmaking_ratings(rating, division);
`;

// Migration helper
export async function runGamificationMigration(): Promise<void> {
    const db = getDB();
    const statements = GAMIFICATION_SCHEMA.split(';').filter(s => s.trim());
    for (const stmt of statements) {
        if (stmt.trim()) {
            await db.prepare(stmt.trim()).run();
        }
    }
}

// ============================================================================
// Singleton Instance & Export
// ============================================================================

export const gamificationEngine = new GamificationEngine();

// Convenience functions
export function getUserGamificationProfile(userId: string): UserProfile {
    return gamificationEngine.getUserProfile(userId);
}

export function addXP(userId: string, amount: number, category?: XPCategory, source?: string): { leveledUp: boolean; newLevel: number; newPrestige: number; rewards: Reward[] } {
    return gamificationEngine.addXP(userId, amount, category, source);
}

export function checkAchievementProgress(userId: string, metric: string, value: number): UserAchievement[] {
    return gamificationEngine.checkAchievementProgress(userId, metric, value);
}

export function getAvailableQuests(userId: string): Quest[] {
    return gamificationEngine.getAvailableQuests(userId);
}

export function startQuest(userId: string, questId: string): UserQuest | null {
    return gamificationEngine.startQuest(userId, questId);
}

export function updateQuestProgress(userId: string, questId: string, objectiveId: string, progress: number): UserQuest | null {
    return gamificationEngine.updateQuestProgress(userId, questId, objectiveId, progress);
}

export function claimQuestReward(userId: string, questId: string): Reward[] | null {
    return gamificationEngine.claimQuestReward(userId, questId);
}

export function addCurrency(userId: string, currency: CurrencyType, amount: number): void {
    gamificationEngine.addCurrency(userId, currency, amount);
}

export function spendCurrency(userId: string, currency: CurrencyType, amount: number): boolean {
    return gamificationEngine.spendCurrency(userId, currency, amount);
}

export function addItem(userId: string, itemId: string, quantity?: number): InventoryItem[] {
    return gamificationEngine.addItem(userId, itemId, quantity);
}

export function equipItem(userId: string, itemId: string, slot?: string): boolean {
    return gamificationEngine.equipItem(userId, itemId, slot);
}

export function getLeaderboard(leaderboardId: string, userId?: string): Leaderboard | null {
    return gamificationEngine.getLeaderboard(leaderboardId, userId);
}

export function createGuild(leaderId: string, name: string, description: string, type: GuildType, settings?: Partial<GuildSettings>): Guild {
    return gamificationEngine.createGuild(leaderId, name, description, type, settings);
}

export function joinGuild(userId: string, guildId: string): boolean {
    return gamificationEngine.joinGuild(userId, guildId);
}

export function createSocialChallenge(initiatorId: string, data: Omit<SocialChallenge, "id" | "initiatorId" | "participants" | "status" | "createdAt" | "updatedAt">): SocialChallenge {
    return gamificationEngine.createSocialChallenge(initiatorId, data);
}

export function joinChallenge(challengeId: string, userId: string): boolean {
    return gamificationEngine.joinChallenge(challengeId, userId);
}

export function purchaseItem(userId: string, itemId: string, currency?: CurrencyType): boolean {
    return gamificationEngine.purchaseItem(userId, itemId, currency);
}

export function craftItem(userId: string, recipeId: string): { success: boolean; critical: boolean; output: InventoryItem[] } {
    return gamificationEngine.craftItem(userId, recipeId);
}

export function getBattlePass(battlePassId: string): BattlePass | null {
    return gamificationEngine.getBattlePass(battlePassId);
}

export function claimBattlePassTier(userId: string, battlePassId: string, tier: number, isPremium: boolean): Reward[] | null {
    return gamificationEngine.claimBattlePassTier(userId, battlePassId, tier, isPremium);
}

export function getMMR(userId: string, seasonId: string): MatchmakingRating | null {
    return gamificationEngine.getMMR(userId, seasonId);
}

export function updateMMR(userId: string, seasonId: string, result: "win" | "loss" | "draw", opponentMMR: number): MatchmakingRating {
    return gamificationEngine.updateMMR(userId, seasonId, result, opponentMMR);
}

export function getAchievement(achievementId: string): Achievement | null {
    return gamificationEngine.getAchievement(achievementId);
}

export function getQuest(questId: string): Quest | null {
    return gamificationEngine.getQuest(questId);
}

export function getItem(itemId: string): Item | null {
    return gamificationEngine.getItem(itemId);
}

export function getShop(shopId: string): VirtualShop | null {
    return gamificationEngine.getShop(shopId);
}

export function getCollection(collectionId: string): Collection | null {
    return gamificationEngine.getCollection(collectionId);
}

export function getRecipe(recipeId: string): CraftingRecipe | null {
    return gamificationEngine.getRecipe(recipeId);
}

export function getGuild(guildId: string): Guild | null {
    return gamificationEngine.getGuild(guildId);
}

export function getTournament(tournamentId: string): Tournament | null {
    return gamificationEngine.getTournament(tournamentId);
}

export function getChallenge(challengeId: string): SocialChallenge | null {
    return gamificationEngine.getChallenge(challengeId);
}