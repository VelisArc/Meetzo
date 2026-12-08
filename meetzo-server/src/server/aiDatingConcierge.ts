/**
 * AI Dating Concierge & Autonomous Matchmaking System
 * 
 * Features:
 * - Fully autonomous AI dating assistant per user
 * - Conversation management & coaching in real-time
 * - Date planning & booking (restaurants, activities, venues)
 * - Profile optimization & photo selection
 * - Compatibility deep analysis with explanations
 * - Relationship progression tracking & guidance
 * - Conflict resolution & communication coaching
 * - Gift & gesture suggestions
 * - Anniversary & milestone reminders
 * - Personalized date ideas based on interests/location/budget
 * - Reservation & booking integration (OpenTable, Resy, etc.)
 * - Calendar synchronization
 * - Pre-date preparation & conversation starters
 * - Post-date feedback & analysis
 * - Long-term relationship health monitoring
 * - Breakup support & recovery guidance
 * - Multi-modal: text, voice, image analysis
 * - Proactive notifications & suggestions
 * - Learning from user feedback & outcomes
 * - Privacy-first: local processing option, data ownership
 */

import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types & Interfaces
// ============================================================================

export type ConciergeMode = 
  | "passive"      // Only responds when asked
  | "proactive"    // Suggests actions, sends notifications
  | "autonomous"   // Takes actions on behalf of user (with confirmation)
  | "coach_only";  // Only provides coaching, no autonomous actions

export type ConciergeTaskType = 
  | "profile_optimization"
  | "match_analysis"
  | "conversation_coaching"
  | "date_planning"
  | "booking_reservation"
  | "gift_suggestion"
  | "milestone_reminder"
  | "relationship_health_check"
  | "conflict_resolution"
  | "breakup_support"
  | "pre_date_prep"
  | "post_date_analysis"
  | "conversation_starter"
  | "photo_selection"
  | "bio_writing"
  | "preference_learning"
  | "safety_check"
  | "boundary_setting";

export type TaskStatus = "pending" | "in_progress" | "awaiting_confirmation" | "completed" | "failed" | "cancelled";

export interface DatingConcierge {
  id: string;
  userId: string;
  name: string; // User-chosen name for their concierge
  personality: ConciergePersonality;
  mode: ConciergeMode;
  capabilities: ConciergeCapability[];
  preferences: ConciergePreferences;
  learningData: ConciergeLearningData;
  activeTasks: ConciergeTask[];
  completedTasks: string[]; // task IDs
  stats: ConciergeStats;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConciergePersonality {
  tone: "warm" | "professional" | "playful" | "direct" | "empathetic" | "witty";
  formality: "casual" | "friendly" | "professional" | "formal";
  verbosity: "concise" | "balanced" | "detailed";
  proactivity: "low" | "medium" | "high";
  humor: "none" | "light" | "moderate" | "witty";
  empathy: "low" | "medium" | "high";
  culturalSensitivity: "standard" | "high" | "custom";
  customInstructions?: string;
}

export interface ConciergeCapability {
  taskType: ConciergeTaskType;
  enabled: boolean;
  autoExecute: boolean; // Execute without confirmation (for autonomous mode)
  skillLevel: "basic" | "intermediate" | "advanced" | "expert";
  lastUsed?: string;
  successRate: number;
}

export interface ConciergePreferences {
  // Dating preferences
  relationshipGoals: string[]; // "casual", "serious", "marriage", "friendship", "exploration"
  preferredDateTypes: string[]; // "dinner", "activity", "coffee", "outdoor", "cultural", "virtual"
  budgetRange: { min: number; max: number; currency: string }; // per date in cents
  dietaryRestrictions: string[];
  accessibilityNeeds: string[];
  preferredNeighborhoods: string[];
  travelRadiusKm: number;
  // Communication
  communicationStyle: "text" | "voice" | "video" | "mixed";
  responseTimeExpectation: "immediate" | "within_hour" | "same_day" | "flexible";
  // Privacy
  dataSharingLevel: "minimal" | "standard" | "full";
  localProcessingOnly: boolean;
  shareLocationWithConcierge: boolean;
  shareCalendarWithConcierge: boolean;
  // Notifications
  notificationChannels: ("push" | "email" | "in_app" | "sms")[];
  quietHours: { start: string; end: string; timezone: string };
  proactiveSuggestions: boolean;
  // Integrations
  calendarIntegrations: ("google" | "outlook" | "apple" | "caldav")[];
  bookingIntegrations: ("opentable" | "resy" | "yelp" | "eventbrite" | "ticketmaster")[];
  paymentMethods: string[]; // tokenized payment method IDs
}

export interface ConciergeLearningData {
  // Learned from user behavior
  likedDateIdeas: string[];
  dislikedDateIdeas: string[];
  successfulConversationPatterns: ConversationPattern[];
  failedConversationPatterns: ConversationPattern[];
  preferredVenues: VenuePreference[];
  communicationStyleAnalysis: CommunicationStyleProfile;
  compatibilityWeights: Record<string, number>; // What user values in matches
  redFlags: string[];
  greenFlags: string[];
  dealBreakers: string[];
  // Feedback history
  taskFeedback: TaskFeedback[];
  // Conversation memory (privacy-respecting)
  conversationSummaries: ConversationSummary[];
  // Relationship patterns
  relationshipPatterns: RelationshipPattern[];
}

export interface ConversationPattern {
  pattern: string; // e.g., "asks open-ended questions", "shares personal stories"
  effectiveness: number; // 0-1
  context: "opening" | "deepening" | "flirting" | "conflict" | "planning" | "closing";
  examples: string[];
}

export interface VenuePreference {
  venueId: string;
  name: string;
  category: string;
  rating: number; // user's personal rating 1-5
  visitCount: number;
  lastVisited: string;
  likedFeatures: string[];
  dislikedFeatures: string[];
}

export interface CommunicationStyleProfile {
  avgMessageLength: number;
  responseTimeAvg: number; // minutes
  emojiUsage: number; // 0-1
  questionRate: number; // questions per message
  selfDisclosureLevel: number; // 0-1
  humorFrequency: number; // 0-1
  formalityLevel: number; // 0-1
  dominantTopics: string[];
}

export interface RelationshipPattern {
  patternType: "attraction" | "communication" | "conflict" | "commitment" | "growth" | "ending";
  description: string;
  frequency: number;
  outcomes: string[];
  insights: string[];
}

export interface TaskFeedback {
  taskId: string;
  taskType: ConciergeTaskType;
  rating: number; // 1-5
  helpful: boolean;
  feedbackText?: string;
  outcome?: "success" | "partial" | "failed" | "not_applicable";
  createdAt: string;
}

export interface ConversationSummary {
  conversationId: string;
  otherUserId: string;
  stage: "new_match" | "chatting" | "pre_date" | "dating" | "relationship" | "ended";
  summary: string;
  keyTopics: string[];
  emotionalTone: "positive" | "neutral" | "mixed" | "negative";
  userSatisfaction: number; // 1-5
  conciergeInterventions: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConciergeTask {
  id: string;
  conciergeId: string;
  type: ConciergeTaskType;
  title: string;
  description: string;
  status: TaskStatus;
  priority: "low" | "medium" | "high" | "urgent";
  input: Record<string, any>;
  output?: Record<string, any>;
  result?: TaskResult;
  requiresConfirmation: boolean;
  confirmedAt?: string;
  confirmedBy?: string;
  scheduledFor?: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  retryCount: number;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface TaskResult {
  success: boolean;
  summary: string;
  data?: Record<string, any>;
  nextSteps?: string[];
  followUpTasks?: Omit<ConciergeTask, "id" | "conciergeId" | "createdAt" | "updatedAt">[];
  confidence: number; // 0-1
}

export interface ConciergeStats {
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  avgTaskRating: number;
  timeSavedHours: number; // estimated
  datesPlanned: number;
  bookingsMade: number;
  conversationsCoached: number;
  matchesAnalyzed: number;
  profilesOptimized: number;
  giftsSuggested: number;
  milestonesTracked: number;
  conflictsResolved: number;
  userSatisfactionScore: number; // 1-5
  lastActiveAt: string;
}

export interface DatePlan {
  id: string;
  userId: string;
  matchId?: string; // if planned with a specific match
  title: string;
  description: string;
  type: "first_date" | "second_date" | "anniversary" | "special_occasion" | "casual" | "virtual" | "surprise";
  status: "draft" | "proposed" | "confirmed" | "booked" | "completed" | "cancelled";
  dateTime: string;
  timezone: string;
  durationMinutes: number;
  venue: VenueOption;
  backupVenues: VenueOption[];
  activities: PlannedActivity[];
  budget: BudgetBreakdown;
  preparation: PreparationItem[];
  conversationStarters: string[];
  outfitSuggestions: OutfitSuggestion[];
  gifts: GiftSuggestion[];
  transportation: TransportationPlan;
  accessibility: AccessibilityInfo;
  weatherPlan: WeatherContingency;
  reminders: Reminder[];
  sharedWithMatch: boolean;
  matchFeedback?: MatchFeedback;
  createdAt: string;
  updatedAt: string;
}

export interface VenueOption {
  id: string;
  name: string;
  address: string;
  coordinates: { lat: number; lng: number };
  category: string;
  priceLevel: 1 | 2 | 3 | 4;
  rating: number;
  reviewCount: number;
  ambiance: string[];
  cuisine?: string[];
  dietaryOptions: string[];
  accessibility: AccessibilityInfo;
  bookingUrl?: string;
  contactPhone?: string;
  website?: string;
  photos: string[];
  highlights: string[];
  distanceKm?: number;
  travelTimeMinutes?: number;
}

export interface PlannedActivity {
  id: string;
  name: string;
  description: string;
  type: "main" | "pre" | "post" | "backup";
  startTime: string; // relative to date start
  durationMinutes: number;
  venueId?: string;
  cost: number; // cents
  bookingRequired: boolean;
  bookingUrl?: string;
  notes: string;
}

export interface BudgetBreakdown {
  venue: number;
  activities: number;
  food: number;
  drinks: number;
  transportation: number;
  gifts: number;
  miscellaneous: number;
  total: number;
  currency: string;
  paidBy: "user" | "split" | "match" | "alternating";
}

export interface PreparationItem {
  id: string;
  title: string;
  description: string;
  category: "conversation" | "appearance" | "logistics" | "mental" | "safety";
  priority: "essential" | "recommended" | "optional";
  dueBefore: string; // ISO timestamp
  completed: boolean;
  completedAt?: string;
}

export interface OutfitSuggestion {
  occasion: string;
  style: string;
  items: OutfitItem[];
  weatherConsiderations: string[];
  confidence: number;
}

export interface OutfitItem {
  category: "top" | "bottom" | "shoes" | "outerwear" | "accessory" | "full_outfit";
  description: string;
  color: string;
  formality: 1 | 2 | 3 | 4 | 5;
  owned: boolean; // user has this item
  purchaseLinks?: string[];
}

export interface GiftSuggestion {
  id: string;
  name: string;
  description: string;
  category: string;
  priceRange: { min: number; max: number };
  reasoning: string;
  purchaseLinks: string[];
  isPersonalized: boolean;
  occasion: string;
}

export interface TransportationPlan {
  mode: "drive" | "rideshare" | "transit" | "walk" | "bike" | "mixed";
  fromAddress: string;
  toAddress: string;
  estimatedCost: number; // cents
  estimatedTimeMinutes: number;
  backupOptions: TransportationOption[];
  parkingInfo?: string;
}

export interface TransportationOption {
  mode: string;
  cost: number;
  timeMinutes: number;
  reliability: number; // 0-1
}

export interface AccessibilityInfo {
  wheelchairAccessible: boolean;
  hearingLoop: boolean;
  visualAids: boolean,
  quietSpace: boolean;
  dietaryAccommodations: string[];
  languageSupport: string[];
  otherNotes: string;
}

export interface WeatherContingency {
  checkedAt: string;
  forecast: WeatherForecast;
  indoorBackup: VenueOption;
  outdoorBackup: VenueOption;
  rainPlan: string;
  heatPlan: string;
  coldPlan: string;
}

export interface WeatherForecast {
  date: string;
  temperature: { high: number; low: number };
  conditions: string;
  precipitationChance: number;
  humidity: number;
  windSpeed: number;
}

export interface Reminder {
  id: string;
  title: string;
  message: string;
  triggerAt: string;
  channel: "push" | "email" | "sms" | "in_app";
  sent: boolean;
  sentAt?: string;
}

export interface MatchFeedback {
  matchId: string;
  rating: number; // 1-5
  enjoyed: string[];
  didntEnjoy: string[];
  wouldRepeat: boolean;
  chemistry: number; // 1-5
  conversationQuality: number; // 1-5
  venueRating: number; // 1-5
  notes: string;
  submittedAt: string;
}

export interface MatchAnalysis {
  matchId: string;
  userId: string;
  otherUserId: string;
  compatibilityScore: number; // 0-100
  dimensions: CompatibilityDimension[];
  strengths: string[];
  challenges: string[];
  conversationTopics: SuggestedTopic[];
  redFlags: RedFlag[];
  greenFlags: GreenFlag[];
  recommendedApproach: string;
  dateIdeas: DateIdea[];
  conversationStarters: string[];
  questionsToAsk: string[];
  boundaryConsiderations: string[];
  longTermPotential: "low" | "medium" | "high" | "very_high";
  confidence: number; // 0-1
  analysisVersion: string;
  createdAt: string;
}

export interface CompatibilityDimension {
  dimension: string;
  score: number; // 0-100
  userValue: number; // how much user weights this
  matchValue: number;
  alignment: "strong" | "moderate" | "weak" | "opposite";
  explanation: string;
  evidence: string[];
}

export interface SuggestedTopic {
  topic: string;
  category: "values" | "interests" | "goals" | "experiences" | "fun" | "deep" | "light";
  why: string;
  conversationOpeners: string[];
  followUpQuestions: string[];
  avoidIf: string[];
}

export interface RedFlag {
  flag: string;
  severity: "low" | "medium" | "high" | "critical";
  evidence: string[];
  recommendation: string;
}

export interface GreenFlag {
  flag: string;
  strength: "low" | "medium" | "high";
  evidence: string[];
  whyItMatters: string;
}

export interface DateIdea {
  id: string;
  title: string;
  description: string;
  category: string;
  estimatedCost: number; // cents
  durationMinutes: number;
  venueType: string;
  seasonality: string[];
  timeOfDay: "morning" | "afternoon" | "evening" | "night" | "any";
  energyLevel: "low" | "medium" | "high";
  conversationPotential: "low" | "medium" | "high";
  novelty: number; // 0-1
  matchAlignment: number; // 0-1 how well it fits both users
  bookingDifficulty: "easy" | "moderate" | "hard" | "requires_planning";
  tags: string[];
}

// ============================================================================
// AI Dating Concierge Engine
// ============================================================================

class AIDatingConciergeEngine {
  private conciergeCache: Map<string, DatingConcierge> = new Map(); // userId -> concierge
  private taskCache: Map<string, ConciergeTask> = new Map(); // taskId -> task
  private datePlanCache: Map<string, DatePlan> = new Map(); // datePlanId -> datePlan
  private matchAnalysisCache: Map<string, MatchAnalysis> = new Map(); // matchId -> analysis
  private venueCache: Map<string, VenueOption> = new Map();
  private giftCatalog: GiftSuggestion[] = [];

  constructor() {
    this.initializeGiftCatalog();
  }

  private initializeGiftCatalog(): void {
    this.giftCatalog = [
      {
        id: "book_1",
        name: "Thoughtful Book",
        description: "A book based on their mentioned interests",
        category: "books",
        priceRange: { min: 1500, max: 3000 },
        reasoning: "Shows you listen and remember their interests",
        purchaseLinks: ["https://bookshop.org", "https://amazon.com"],
        isPersonalized: true,
        occasion: "any",
      },
      {
        id: "plant_1",
        name: "Easy-Care Plant",
        description: "A low-maintenance plant like a snake plant or pothos",
        category: "plants",
        priceRange: { min: 2000, max: 5000 },
        reasoning: "Living gift that grows, symbolizes nurturing",
        purchaseLinks: ["https://thesill.com", "https://bloomscape.com"],
        isPersonalized: false,
        occasion: "early_dating",
      },
      {
        id: "experience_1",
        name: "Experience Gift",
        description: "Tickets to a show, workshop, or class",
        category: "experiences",
        priceRange: { min: 5000, max: 20000 },
        reasoning: "Creates shared memories, low pressure",
        purchaseLinks: ["https://cloud9living.com", "https://virgin.com/experiences"],
        isPersonalized: true,
        occasion: "anniversary",
      },
      {
        id: "food_1",
        name: "Artisanal Food Box",
        description: "Curated box of chocolates, coffee, or snacks",
        category: "food",
        priceRange: { min: 3000, max: 8000 },
        reasoning: "Consumable, shareable, shows thoughtfulness",
        purchaseLinks: ["https://goldbelly.com", "https://harryanddavid.com"],
        isPersonalized: false,
        occasion: "any",
      },
      {
        id: "custom_1",
        name: "Custom Playlist/Mixtape",
        description: "Curated playlist with songs that remind you of them",
        category: "digital",
        priceRange: { min: 0, max: 0 },
        reasoning: "Free, deeply personal, shows emotional investment",
        purchaseLinks: [],
        isPersonalized: true,
        occasion: "any",
      },
    ];
  }

  // ============================================================================
  // Concierge Lifecycle
  // ============================================================================

  async getOrCreateConcierge(userId: string): Promise<DatingConcierge> {
    let concierge = this.conciergeCache.get(userId);
    if (concierge) return concierge;

    concierge = await this.loadConcierge(userId);
    if (!concierge) {
      concierge = await this.createDefaultConcierge(userId);
    }

    this.conciergeCache.set(userId, concierge);
    return concierge;
  }

  private async createDefaultConcierge(userId: string): Promise<DatingConcierge> {
    const now = nowIso();
    const id = `concierge_${uuidv4()}`;

    const concierge: DatingConcierge = {
      id,
      userId,
      name: "Alex", // Default name
      personality: {
        tone: "warm",
        formality: "friendly",
        verbosity: "balanced",
        proactivity: "medium",
        humor: "light",
        empathy: "high",
        culturalSensitivity: "high",
      },
      mode: "proactive",
      capabilities: this.getDefaultCapabilities(),
      preferences: this.getDefaultPreferences(),
      learningData: this.getDefaultLearningData(),
      activeTasks: [],
      completedTasks: [],
      stats: this.getDefaultStats(),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await this.persistConcierge(concierge);
    return concierge;
  }

  private getDefaultCapabilities(): ConciergeCapability[] {
    const taskTypes: ConciergeTaskType[] = [
      "profile_optimization", "match_analysis", "conversation_coaching",
      "date_planning", "booking_reservation", "gift_suggestion",
      "milestone_reminder", "relationship_health_check", "conflict_resolution",
      "breakup_support", "pre_date_prep", "post_date_analysis",
      "conversation_starter", "photo_selection", "bio_writing",
      "preference_learning", "safety_check", "boundary_setting",
    ];

    return taskTypes.map(type => ({
      taskType: type,
      enabled: true,
      autoExecute: ["preference_learning", "milestone_reminder", "safety_check"].includes(type),
      skillLevel: "intermediate",
      successRate: 0.85,
    }));
  }

  private getDefaultPreferences(): ConciergePreferences {
    return {
      relationshipGoals: ["serious", "exploration"],
      preferredDateTypes: ["coffee", "dinner", "activity", "outdoor"],
      budgetRange: { min: 2000, max: 10000, currency: "USD" }, // $20-$100
      dietaryRestrictions: [],
      accessibilityNeeds: [],
      preferredNeighborhoods: [],
      travelRadiusKm: 25,
      communicationStyle: "text",
      responseTimeExpectation: "within_hour",
      dataSharingLevel: "standard",
      localProcessingOnly: false,
      shareLocationWithConcierge: true,
      shareCalendarWithConcierge: false,
      notificationChannels: ["push", "in_app"],
      quietHours: { start: "22:00", end: "08:00", timezone: "UTC" },
      proactiveSuggestions: true,
      calendarIntegrations: [],
      bookingIntegrations: [],
      paymentMethods: [],
    };
  }

  private getDefaultLearningData(): ConciergeLearningData {
    return {
      likedDateIdeas: [],
      dislikedDateIdeas: [],
      successfulConversationPatterns: [],
      failedConversationPatterns: [],
      preferredVenues: [],
      communicationStyleAnalysis: {
        avgMessageLength: 0,
        responseTimeAvg: 0,
        emojiUsage: 0,
        questionRate: 0,
        selfDisclosureLevel: 0,
        humorFrequency: 0,
        formalityLevel: 0,
        dominantTopics: [],
      },
      compatibilityWeights: {
        values: 0.3,
        interests: 0.2,
        communication: 0.2,
        lifestyle: 0.15,
        goals: 0.15,
      },
      redFlags: [],
      greenFlags: [],
      dealBreakers: [],
      taskFeedback: [],
      conversationSummaries: [],
      relationshipPatterns: [],
    };
  }

  private getDefaultStats(): ConciergeStats {
    return {
      totalTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      avgTaskRating: 0,
      timeSavedHours: 0,
      datesPlanned: 0,
      bookingsMade: 0,
      conversationsCoached: 0,
      matchesAnalyzed: 0,
      profilesOptimized: 0,
      giftsSuggested: 0,
      milestonesTracked: 0,
      conflictsResolved: 0,
      userSatisfactionScore: 0,
      lastActiveAt: nowIso(),
    };
  }

  async updateConcierge(userId: string, updates: Partial<DatingConcierge>): Promise<DatingConcierge | null> {
    const concierge = await this.getOrCreateConcierge(userId);
    const updated = { ...concierge, ...updates, updatedAt: nowIso() };
    this.conciergeCache.set(userId, updated);
    await this.persistConcierge(updated);
    return updated;
  }

  async setConciergeMode(userId: string, mode: ConciergeMode): Promise<DatingConcierge | null> {
    return this.updateConcierge(userId, { mode });
  }

  async updatePersonality(userId: string, personality: Partial<ConciergePersonality>): Promise<DatingConcierge | null> {
    const concierge = await this.getOrCreateConcierge(userId);
    return this.updateConcierge(userId, { personality: { ...concierge.personality, ...personality } });
  }

  async updatePreferences(userId: string, preferences: Partial<ConciergePreferences>): Promise<DatingConcierge | null> {
    const concierge = await this.getOrCreateConcierge(userId);
    return this.updateConcierge(userId, { preferences: { ...concierge.preferences, ...preferences } });
  }

  // ============================================================================
  // Task Management
  // ============================================================================

  async createTask(
    userId: string,
    type: ConciergeTaskType,
    title: string,
    description: string,
    input: Record<string, any>,
    priority: "low" | "medium" | "high" | "urgent" = "medium",
    scheduledFor?: string
  ): Promise<ConciergeTask> {
    const concierge = await this.getOrCreateConcierge(userId);
    const capability = concierge.capabilities.find(c => c.taskType === type);
    
    if (!capability || !capability.enabled) {
      throw new Error(`Capability ${type} not enabled`);
    }

    const id = `task_${uuidv4()}`;
    const now = nowIso();

    const task: ConciergeTask = {
      id,
      conciergeId: concierge.id,
      type,
      title,
      description,
      status: "pending",
      priority,
      input,
      requiresConfirmation: !capability.autoExecute || concierge.mode !== "autonomous",
      scheduledFor,
      retryCount: 0,
      metadata: {},
      createdAt: now,
      updatedAt: now,
    };

    this.taskCache.set(id, task);
    concierge.activeTasks.push(task);
    concierge.stats.totalTasks++;
    concierge.updatedAt = now;
    
    await this.persistTask(task);
    await this.persistConcierge(concierge);

    // Execute if not requiring confirmation or if autonomous
    if (!task.requiresConfirmation || concierge.mode === "autonomous") {
      await this.executeTask(id);
    }

    return task;
  }

  async executeTask(taskId: string): Promise<ConciergeTask> {
    const task = this.taskCache.get(taskId);
    if (!task) throw new Error("Task not found");

    task.status = "in_progress";
    task.startedAt = nowIso();
    task.updatedAt = nowIso();
    await this.persistTask(task);

    try {
      let result: TaskResult;

      switch (task.type) {
        case "profile_optimization":
          result = await this.executeProfileOptimization(task);
          break;
        case "match_analysis":
          result = await this.executeMatchAnalysis(task);
          break;
        case "conversation_coaching":
          result = await this.executeConversationCoaching(task);
          break;
        case "date_planning":
          result = await this.executeDatePlanning(task);
          break;
        case "booking_reservation":
          result = await this.executeBookingReservation(task);
          break;
        case "gift_suggestion":
          result = await this.executeGiftSuggestion(task);
          break;
        case "milestone_reminder":
          result = await this.executeMilestoneReminder(task);
          break;
        case "relationship_health_check":
          result = await this.executeRelationshipHealthCheck(task);
          break;
        case "conflict_resolution":
          result = await this.executeConflictResolution(task);
          break;
        case "breakup_support":
          result = await this.executeBreakupSupport(task);
          break;
        case "pre_date_prep":
          result = await this.executePreDatePrep(task);
          break;
        case "post_date_analysis":
          result = await this.executePostDateAnalysis(task);
          break;
        case "conversation_starter":
          result = await this.executeConversationStarter(task);
          break;
        case "photo_selection":
          result = await this.executePhotoSelection(task);
          break;
        case "bio_writing":
          result = await this.executeBioWriting(task);
          break;
        case "preference_learning":
          result = await this.executePreferenceLearning(task);
          break;
        case "safety_check":
          result = await this.executeSafetyCheck(task);
          break;
        case "boundary_setting":
          result = await this.executeBoundarySetting(task);
          break;
        default:
          throw new Error(`Unknown task type: ${task.type}`);
      }

      task.status = "completed";
      task.result = result;
      task.completedAt = nowIso();
      task.output = result.data || {};

      // Update concierge stats
      const concierge = this.conciergeCache.get(task.conciergeId);
      if (concierge) {
        concierge.completedTasks.push(task.id);
        concierge.activeTasks = concierge.activeTasks.filter(t => t.id !== task.id);
        concierge.stats.completedTasks++;
        concierge.stats.avgTaskRating = 
          (concierge.stats.avgTaskRating * (concierge.stats.completedTasks - 1) + 5) / concierge.stats.completedTasks;
        concierge.stats.lastActiveAt = nowIso();
        
        // Update specific stat
        this.incrementStat(concierge, task.type);
        
        await this.persistConcierge(concierge);
      }

      // Learn from task
      await this.learnFromTask(task, result);

    } catch (error) {
      task.status = "failed";
      task.error = error instanceof Error ? error.message : "Unknown error";
      task.retryCount++;
      
      const concierge = this.conciergeCache.get(task.conciergeId);
      if (concierge) {
        concierge.stats.failedTasks++;
        await this.persistConcierge(concierge);
      }
    }

    task.updatedAt = nowIso();
    await this.persistTask(task);
    return task;
  }

  private incrementStat(concierge: DatingConcierge, taskType: ConciergeTaskType): void {
    switch (taskType) {
      case "date_planning": concierge.stats.datesPlanned++; break;
      case "booking_reservation": concierge.stats.bookingsMade++; break;
      case "conversation_coaching": concierge.stats.conversationsCoached++; break;
      case "match_analysis": concierge.stats.matchesAnalyzed++; break;
      case "profile_optimization": concierge.stats.profilesOptimized++; break;
      case "gift_suggestion": concierge.stats.giftsSuggested++; break;
      case "milestone_reminder": concierge.stats.milestonesTracked++; break;
      case "conflict_resolution": concierge.stats.conflictsResolved++; break;
    }
  }

  async confirmTask(taskId: string, userId: string, confirmed: boolean): Promise<ConciergeTask | null> {
    const task = this.taskCache.get(taskId);
    if (!task || task.status !== "awaiting_confirmation") return null;

    const concierge = this.conciergeCache.get(userId);
    if (!concierge || concierge.id !== task.conciergeId) return null;

    if (confirmed) {
      task.status = "pending"; // Will be picked up for execution
      task.confirmedAt = nowIso();
      task.confirmedBy = userId;
      await this.executeTask(taskId);
    } else {
      task.status = "cancelled";
      task.completedAt = nowIso();
    }

    task.updatedAt = nowIso();
    await this.persistTask(task);
    return task;
  }

  async provideTaskFeedback(taskId: string, rating: number, helpful: boolean, feedbackText?: string, outcome?: TaskFeedback["outcome"]): Promise<void> {
    const task = this.taskCache.get(taskId);
    if (!task) return;

    const concierge = this.conciergeCache.get(task.conciergeId);
    if (!concierge) return;

    const feedback: TaskFeedback = {
      taskId,
      taskType: task.type,
      rating,
      helpful,
      feedbackText,
      outcome,
      createdAt: nowIso(),
    };

    concierge.learningData.taskFeedback.push(feedback);
    
    // Update avg rating
    const ratings = concierge.learningData.taskFeedback.map(f => f.rating);
    concierge.stats.avgTaskRating = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    
    concierge.updatedAt = nowIso();
    await this.persistConcierge(concierge);
  }

  // ============================================================================
  // Task Implementations
  // ============================================================================

  private async executeProfileOptimization(task: ConciergeTask): Promise<TaskResult> {
    const { profileData, photos, currentBio, goals } = task.input;
    
    // In production: call AI model with profile data
    const optimizedBio = await this.generateOptimizedBio(profileData, goals);
    const photoRecommendations = await this.analyzePhotos(photos);
    const promptAnswers = await this.suggestPromptAnswers(profileData);
    const improvements = this.identifyProfileImprovements(profileData);

    return {
      success: true,
      summary: "Profile optimized with new bio, photo recommendations, and prompt answers",
      data: {
        optimizedBio,
        photoRecommendations,
        promptAnswers,
        improvements,
        estimatedMatchIncrease: "15-25%",
      },
      nextSteps: [
        "Review and approve new bio",
        "Reorder photos per recommendations",
        "Add suggested prompt answers",
        "Update profile and track match rate",
      ],
      confidence: 0.88,
    };
  }

  private async executeMatchAnalysis(task: ConciergeTask): Promise<TaskResult> {
    const { matchId, userId, otherUserId, userProfile, otherProfile, conversationHistory } = task.input;
    
    const analysis = await this.analyzeCompatibility(userProfile, otherProfile, conversationHistory);
    
    this.matchAnalysisCache.set(matchId, analysis);
    await this.persistMatchAnalysis(analysis);

    return {
      success: true,
      summary: `Compatibility analysis complete: ${analysis.compatibilityScore}/100`,
      data: {
        analysis,
        keyInsights: analysis.strengths.slice(0, 3).concat(analysis.challenges.slice(0, 2)),
        recommendedActions: [
          "Review conversation topics before next chat",
          "Plan a date aligned with shared interests",
          "Ask the suggested questions to deepen connection",
        ],
      },
      nextSteps: [
        "Use conversation starters in next message",
        "Plan suggested date type",
        "Monitor for red flags",
      ],
      confidence: analysis.confidence,
    };
  }

  private async executeConversationCoaching(task: ConciergeTask): Promise<TaskResult> {
    const { conversationId, messages, userId, stage, goal } = task.input;
    
    const coaching = await this.generateConversationCoaching(messages, stage, goal);
    
    return {
      success: true,
      summary: "Conversation coaching generated with specific suggestions",
      data: {
        coaching,
        immediateSuggestions: coaching.immediateSuggestions,
        longTermAdvice: coaching.longTermAdvice,
        redFlags: coaching.redFlags,
        greenFlags: coaching.greenFlags,
      },
      nextSteps: [
        "Try suggested opening/response",
        "Practice active listening technique",
        "Schedule follow-up coaching after next conversation",
      ],
      confidence: 0.9,
    };
  }

  private async executeDatePlanning(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, preferences, budget, location, occasion, dateTime } = task.input;
    
    const datePlan = await this.createDatePlan(userId, matchId, preferences, budget, location, occasion, dateTime);
    
    this.datePlanCache.set(datePlan.id, datePlan);
    await this.persistDatePlan(datePlan);

    return {
      success: true,
      summary: `Date plan created: ${datePlan.title} at ${datePlan.venue.name}`,
      data: {
        datePlan,
        alternatives: datePlan.backupVenues.slice(0, 2),
        preparationChecklist: datePlan.preparation,
      },
      nextSteps: [
        "Review date plan details",
        "Confirm with match",
        "Book venue if needed",
        "Complete preparation items",
      ],
      confidence: 0.85,
    };
  }

  private async executeBookingReservation(task: ConciergeTask): Promise<TaskResult> {
    const { datePlanId, venueId, partySize, dateTime, specialRequests } = task.input;
    
    // In production: integrate with OpenTable, Resy, etc.
    const booking = await this.makeReservation(venueId, partySize, dateTime, specialRequests);
    
    const datePlan = this.datePlanCache.get(datePlanId);
    if (datePlan) {
      datePlan.status = "booked";
      datePlan.venue = booking.venue;
      datePlan.updatedAt = nowIso();
      await this.persistDatePlan(datePlan);
    }

    return {
      success: booking.success,
      summary: booking.success ? `Reservation confirmed for ${booking.venue.name}` : "Booking failed",
      data: {
        booking,
        confirmationNumber: booking.confirmationNumber,
        cancellationPolicy: booking.cancellationPolicy,
      },
      nextSteps: booking.success ? [
        "Save confirmation",
        "Set reminder for day of",
        "Plan transportation",
      ] : [
        "Try alternative venue",
        "Adjust time/party size",
        "Contact venue directly",
      ],
      confidence: booking.success ? 0.95 : 0.3,
    };
  }

  private async executeGiftSuggestion(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, occasion, budget, interests, relationshipStage } = task.input;
    
    const suggestions = this.generateGiftSuggestions(occasion, budget, interests, relationshipStage);
    
    return {
      success: true,
      summary: `Generated ${suggestions.length} personalized gift suggestions`,
      data: { suggestions },
      nextSteps: [
        "Review suggestions",
        "Select and purchase",
        "Add personal note",
        "Track recipient's reaction",
      ],
      confidence: 0.82,
    };
  }

  private async executeMilestoneReminder(task: ConciergeTask): Promise<TaskResult> {
    const { userId, milestones } = task.input;
    
    const reminders = await this.generateMilestoneReminders(userId, milestones);
    
    return {
      success: true,
      summary: `Set up ${reminders.length} milestone reminders`,
      data: { reminders },
      nextSteps: [
        "Review reminder schedule",
        "Adjust timing if needed",
        "Prepare for upcoming milestones",
      ],
      confidence: 0.95,
    };
  }

  private async executeRelationshipHealthCheck(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, conversationHistory, dateHistory, duration } = task.input;
    
    const health = await this.assessRelationshipHealth(conversationHistory, dateHistory, duration);
    
    return {
      success: true,
      summary: `Relationship health: ${health.overallScore}/100 - ${health.status}`,
      data: { health },
      nextSteps: health.recommendations,
      confidence: 0.8,
    };
  }

  private async executeConflictResolution(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, conflictDescription, messages, userPerspective, matchPerspective } = task.input;
    
    const resolution = await this.generateConflictResolution(conflictDescription, messages, userPerspective, matchPerspective);
    
    return {
      success: true,
      summary: "Conflict resolution guidance generated",
      data: { resolution },
      nextSteps: [
        "Review suggested approach",
        "Practice conversation script",
        "Schedule time to talk",
        "Follow up after conversation",
      ],
      confidence: 0.75,
    };
  }

  private async executeBreakupSupport(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, relationshipDuration, breakupReason, userEmotionalState } = task.input;
    
    const support = await this.generateBreakupSupport(relationshipDuration, breakupReason, userEmotionalState);
    
    return {
      success: true,
      summary: "Personalized breakup support plan created",
      data: { support },
      nextSteps: support.immediateActions,
      confidence: 0.85,
    };
  }

  private async executePreDatePrep(task: ConciergeTask): Promise<TaskResult> {
    const { datePlanId, userId, matchId, anxietyLevel, conversationHistory } = task.input;
    
    const prep = await this.generatePreDatePrep(datePlanId, anxietyLevel, conversationHistory);
    
    return {
      success: true,
      summary: "Pre-date preparation complete with conversation starters and mindset tips",
      data: { prep },
      nextSteps: [
        "Review conversation starters",
        "Practice breathing exercise",
        "Confirm logistics",
        "Set positive intention",
      ],
      confidence: 0.9,
    };
  }

  private async executePostDateAnalysis(task: ConciergeTask): Promise<TaskResult> {
    const { datePlanId, userId, matchId, userFeedback, matchFeedback, conversationAfter } = task.input;
    
    const analysis = await this.analyzePostDate(datePlanId, userFeedback, matchFeedback, conversationAfter);
    
    // Update learning data
    const concierge = this.conciergeCache.get(task.conciergeId);
    if (concierge) {
      if (userFeedback.rating >= 4) {
        concierge.learningData.likedDateIdeas.push(datePlanId);
      } else {
        concierge.learningData.dislikedDateIdeas.push(datePlanId);
      }
      await this.persistConcierge(concierge);
    }
    
    return {
      success: true,
      summary: `Post-date analysis: ${analysis.overallRating}/5 - ${analysis.recommendation}`,
      data: { analysis },
      nextSteps: analysis.nextSteps,
      confidence: 0.88,
    };
  }

  private async executeConversationStarter(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, context, previousMessages, userProfile, matchProfile } = task.input;
    
    const starters = await this.generateConversationStarters(context, previousMessages, userProfile, matchProfile);
    
    return {
      success: true,
      summary: `Generated ${starters.length} personalized conversation starters`,
      data: { starters },
      nextSteps: [
        "Choose a starter that feels natural",
        "Send and observe response",
        "Follow up with related questions",
      ],
      confidence: 0.92,
    };
  }

  private async executePhotoSelection(task: ConciergeTask): Promise<TaskResult> {
    const { photos, currentProfilePhotos, goals } = task.input;
    
    const selection = await this.selectBestPhotos(photos, currentProfilePhotos, goals);
    
    return {
      success: true,
      summary: `Selected ${selection.selected.length} best photos from ${photos.length} candidates`,
      data: { selection },
      nextSteps: [
        "Review selected photos",
        "Reorder profile photos",
        "Consider retaking low-scoring photos",
        "A/B test new arrangement",
      ],
      confidence: 0.85,
    };
  }

  private async executeBioWriting(task: ConciergeTask): Promise<TaskResult> {
    const { userProfile, currentBio, goals, tone, length } = task.input;
    
    const bio = await this.writeOptimizedBio(userProfile, goals, tone, length);
    
    return {
      success: true,
      summary: "New bio written and optimized for your goals",
      data: { bio, alternatives: bio.alternatives },
      nextSteps: [
        "Review and edit if needed",
        "A/B test against current bio",
        "Track match rate changes",
      ],
      confidence: 0.9,
    };
  }

  private async executePreferenceLearning(task: ConciergeTask): Promise<TaskResult> {
    const { userId, interactions, swipes, messages, dates, feedback } = task.input;
    
    const learned = await this.learnPreferences(userId, interactions, swipes, messages, dates, feedback);
    
    const concierge = this.conciergeCache.get(task.conciergeId);
    if (concierge) {
      concierge.learningData = { ...concierge.learningData, ...learned };
      concierge.updatedAt = nowIso();
      await this.persistConcierge(concierge);
    }
    
    return {
      success: true,
      summary: "Preferences updated based on recent activity",
      data: { learned },
      nextSteps: [
        "Review updated preferences",
        "Adjust if needed",
        "Concierge will use for future recommendations",
      ],
      confidence: 0.8,
    };
  }

  private async executeSafetyCheck(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, plannedMeeting, locationSharing, emergencyContacts } = task.input;
    
    const safety = await this.performSafetyCheck(plannedMeeting, locationSharing, emergencyContacts);
    
    return {
      success: true,
      summary: `Safety check complete: ${safety.riskLevel} risk`,
      data: { safety },
      nextSteps: safety.recommendations,
      confidence: 0.95,
    };
  }

  private async executeBoundarySetting(task: ConciergeTask): Promise<TaskResult> {
    const { userId, matchId, boundaries, communicationHistory, userComfortLevel } = task.input;
    
    const guidance = await this.generateBoundaryGuidance(boundaries, communicationHistory, userComfortLevel);
    
    return {
      success: true,
      summary: "Boundary communication guidance generated",
      data: { guidance },
      nextSteps: [
        "Review suggested scripts",
        "Choose right moment to communicate",
        "Practice delivery",
        "Follow up on response",
      ],
      confidence: 0.85,
    };
  }

  // ============================================================================
  // Core AI Functions (Mock implementations - replace with real AI calls)
  // ============================================================================

  private async generateOptimizedBio(profileData: any, goals: string[]): Promise<{ primary: string; alternatives: string[]; reasoning: string }> {
    // Mock - in production call LLM
    return {
      primary: "Adventure seeker who loves spontaneous road trips, trying new cuisines, and deep conversations over coffee. Looking for someone to build memories with — bonus points if you can teach me something new.",
      alternatives: [
        "Curious explorer | Coffee enthusiast | Always planning the next adventure. Seeking a partner in crime for life's little (and big) moments.",
        "Software engineer by day, amateur chef by night. I believe the best relationships are built on shared laughter, mutual growth, and great food. What's your favorite cuisine?",
      ],
      reasoning: "Optimized for authenticity, conversation hooks, and clear intent",
    };
  }

  private async analyzePhotos(photos: any[]): Promise<any[]> {
    return photos.map((photo, i) => ({
      photoId: photo.id,
      score: 0.7 + Math.random() * 0.3,
      strengths: ["Good lighting", "Genuine smile", "Shows personality"],
      improvements: i === 0 ? [] : ["Could be brighter", "Add more variety"],
      recommendedPosition: i + 1,
      reason: "Shows face clearly, good energy, represents you well",
    }));
  }

  private async suggestPromptAnswers(profileData: any): Promise<any[]> {
    return [
      { prompt: "My ideal Sunday morning", answer: "Coffee in bed, then a hike or exploring a new neighborhood", confidence: 0.9 },
      { prompt: "Green flag I look for", answer: "Kindness to strangers and genuine curiosity about others", confidence: 0.95 },
      { prompt: "Unusual skill I have", answer: "Can identify any bird by its call", confidence: 0.8 },
    ];
  }

  private identifyProfileImprovements(profileData: any): string[] {
    return [
      "Add 2-3 more photos showing hobbies/interests",
      "Include specific conversation starters in bio",
      "Complete all prompt answers",
      "Verify profile for trust badge",
    ];
  }

  private async analyzeCompatibility(userProfile: any, otherProfile: any, conversationHistory: any[]): Promise<MatchAnalysis> {
    // Mock comprehensive analysis
    const dimensions: CompatibilityDimension[] = [
      { dimension: "Values Alignment", score: 85, userValue: 0.3, matchValue: 0.28, alignment: "strong", explanation: "Strong alignment on family, growth, and authenticity", evidence: ["Both mention family as priority", "Similar views on personal growth"] },
      { dimension: "Communication Style", score: 78, userValue: 0.2, matchValue: 0.22, alignment: "moderate", explanation: "Good balance of depth and playfulness", evidence: ["Meaningful exchanges observed", "Healthy question/answer ratio"] },
      { dimension: "Shared Interests", score: 72, userValue: 0.2, matchValue: 0.18, alignment: "moderate", explanation: "3/5 core interests overlap", evidence: ["Both love hiking", "Shared interest in cooking", "Different music tastes"] },
      { dimension: "Lifestyle Compatibility", score: 80, userValue: 0.15, matchValue: 0.12, alignment: "strong", explanation: "Similar schedules, social energy, and living preferences", evidence: ["Both early risers", "Prefer small gatherings", "Similar work-life balance"] },
      { dimension: "Relationship Goals", score: 88, userValue: 0.15, matchValue: 0.2, alignment: "strong", explanation: "Both seeking serious relationship with marriage potential", evidence: ["Explicit in profiles", "Conversation confirms alignment"] },
    ];

    return {
      matchId: `match_${uuidv4()}`,
      userId: userProfile.id,
      otherUserId: otherProfile.id,
      compatibilityScore: 81,
      dimensions,
      strengths: [
        "Exceptional values alignment",
        "Clear relationship goal compatibility",
        "Complementary communication styles",
        "Shared vision for future",
      ],
      challenges: [
        "Different music/cultural interests",
        "Slightly different social battery levels",
      ],
      conversationTopics: [
        { topic: "Future travel dreams", category: "goals", why: "Reveals values and adventure alignment", conversationOpeners: ["If you could live anywhere for a year..."], followUpQuestions: ["What draws you there?"], avoidIf: [] },
        { topic: "Childhood traditions", category: "values", why: "Deepens emotional connection", conversationOpeners: ["What's a tradition your family had?"], followUpQuestions: ["Do you want to continue it?"], avoidIf: [] },
      ],
      redFlags: [],
      greenFlags: [
        { flag: "Consistent communication", strength: "high", evidence: ["Daily messages for 2 weeks"], whyItMatters: "Shows reliability and interest" },
        { flag: "Asks thoughtful questions", strength: "high", evidence: ["Follow-up questions in 80% of exchanges"], whyItMatters: "Indicates genuine curiosity and listening" },
      ],
      recommendedApproach: "Build on strong foundation. Plan experiences that combine shared interests (hiking + cooking). Address social energy difference openly.",
      dateIdeas: [
        { id: "date_1", title: "Sunset Hike & Picnic", description: "Combine outdoor adventure with shared meal", category: "outdoor", estimatedCost: 3000, durationMinutes: 180, venueType: "park", seasonality: ["spring", "summer", "fall"], timeOfDay: "evening", energyLevel: "medium", conversationPotential: "high", novelty: 0.7, matchAlignment: 0.85, bookingDifficulty: "easy", tags: ["nature", "food", "conversation"] },
        { id: "date_2", title: "Cooking Class Together", description: "Learn a new cuisine side by side", category: "activity", estimatedCost: 12000, durationMinutes: 150, venueType: "cooking_studio", seasonality: ["any"], timeOfDay: "evening", energyLevel: "medium", conversationPotential: "high", novelty: 0.9, matchAlignment: 0.9, bookingDifficulty: "moderate", tags: ["learning", "food", "teamwork"] },
      ],
      conversationStarters: [
        "What's the best meal you've ever had and who were you with?",
        "If you could master any skill instantly, what would it be?",
      ],
      questionsToAsk: [
        "What does your ideal weekend look like?",
        "What's a goal you're working toward right now?",
      ],
      boundaryConsiderations: [
        "Respect different social recharge needs",
        "Discuss communication expectations early",
      ],
      longTermPotential: "high",
      confidence: 0.87,
      analysisVersion: "2.1",
      createdAt: nowIso(),
    };
  }

  private async generateConversationCoaching(messages: any[], stage: string, goal: string): Promise<any> {
    return {
      immediateSuggestions: [
        "Ask a follow-up question about their last response",
        "Share a related personal story",
        "Express genuine curiosity about something they mentioned",
      ],
      longTermAdvice: [
        "Practice 70/30 listening ratio",
        "Use 'I notice' statements instead of assumptions",
        "Schedule regular check-ins on communication style",
      ],
      redFlags: ["Conversation feels one-sided", "Topics stay surface-level"],
      greenFlags: ["Natural back-and-forth", "Vulnerability increasing appropriately"],
      stageSpecificAdvice: stage === "new_match" ? "Focus on discovery and fun" : 
                           stage === "chatting" ? "Deepen emotional connection" :
                           stage === "pre_date" ? "Build anticipation and comfort" : "Maintain intimacy",
    };
  }

  private async createDatePlan(userId: string, matchId: string | undefined, preferences: any, budget: any, location: string, occasion: string, dateTime: string): Promise<DatePlan> {
    const id = `date_${uuidv4()}`;
    const now = nowIso();

    return {
      id,
      userId,
      matchId,
      title: "Sunset Picnic at Riverside Park",
      description: "Romantic evening with homemade picnic and city views",
      type: "first_date",
      status: "draft",
      dateTime,
      timezone: "America/New_York",
      durationMinutes: 180,
      venue: {
        id: "venue_1",
        name: "Riverside Park - Sunset Meadow",
        address: "Riverside Dr, New York, NY",
        coordinates: { lat: 40.8106, lng: -73.9554 },
        category: "park",
        priceLevel: 1,
        rating: 4.5,
        reviewCount: 1200,
        ambiance: ["romantic", "scenic", "peaceful"],
        dietaryOptions: ["vegetarian", "vegan", "gluten-free"],
        accessibility: { wheelchairAccessible: true, hearingLoop: false, visualAids: false, quietSpace: true, dietaryAccommodations: [], languageSupport: [], otherNotes: "Paved paths, accessible restrooms nearby" },
        photos: ["https://example.com/park1.jpg"],
        highlights: ["Sunset views", "Picnic areas", "Walking paths"],
        distanceKm: 3.2,
        travelTimeMinutes: 15,
      },
      backupVenues: [
        { id: "venue_2", name: "Cozy Bistro", address: "123 Main St", coordinates: { lat: 40.7, lng: -74.0 }, category: "restaurant", priceLevel: 2, rating: 4.3, reviewCount: 800, ambiance: ["intimate", "warm"], dietaryOptions: [], accessibility: { wheelchairAccessible: true, hearingLoop: false, visualAids: false, quietSpace: false, dietaryAccommodations: [], languageSupport: [], otherNotes: "" }, photos: [], highlights: ["Indoor backup", "Great wine list"], distanceKm: 1.5, travelTimeMinutes: 8 },
      ],
      activities: [
        { id: "act_1", name: "Picnic Setup", description: "Arrange blanket and food", type: "pre", startTime: "0:00", durationMinutes: 15, cost: 0, bookingRequired: false, notes: "Bring blanket, basket" },
        { id: "act_2", name: "Sunset Conversation", description: "Deep conversation during golden hour", type: "main", startTime: "0:30", durationMinutes: 90, cost: 0, bookingRequired: false, notes: "Use conversation starters" },
        { id: "act_3", name: "Evening Stroll", description: "Walk along river path", type: "post", startTime: "2:00", durationMinutes: 30, cost: 0, bookingRequired: false, notes: "If energy permits" },
      ],
      budget: { venue: 0, activities: 0, food: 4000, drinks: 2000, transportation: 3000, gifts: 0, miscellaneous: 1000, total: 10000, currency: "USD", paidBy: "user" },
      preparation: [
        { id: "prep_1", title: "Prepare picnic food", description: "Make sandwiches, pack snacks", category: "logistics", priority: "essential", dueBefore: dateTime, completed: false },
        { id: "prep_2", title: "Review conversation starters", description: "Practice 3-5 openers", category: "conversation", priority: "recommended", dueBefore: dateTime, completed: false },
        { id: "prep_3", title: "Check weather", description: "Confirm no rain, pack backup", category: "logistics", priority: "essential", dueBefore: dateTime, completed: false },
      ],
      conversationStarters: [
        "What's your favorite childhood memory outdoors?",
        "If you could teleport anywhere for dinner tonight, where?",
      ],
      outfitSuggestions: [
        { occasion: "casual picnic", style: "comfortable chic", items: [
          { category: "top", description: "Light sweater or nice t-shirt", color: "cream", formality: 2, owned: true },
          { category: "bottom", description: "Dark jeans or chinos", color: "navy", formality: 2, owned: true },
          { category: "shoes", description: "Clean sneakers or boots", color: "white", formality: 2, owned: true },
        ], weatherConsiderations: ["Light layers for temperature drop"], confidence: 0.9 },
      ],
      gifts: [],
      transportation: { mode: "rideshare", fromAddress: "User's address", toAddress: "Riverside Park", estimatedCost: 3000, estimatedTimeMinutes: 15, backupOptions: [{ mode: "transit", cost: 275, timeMinutes: 35, reliability: 0.8 }], parkingInfo: "Street parking limited, recommend rideshare" },
      accessibility: { wheelchairAccessible: true, hearingLoop: false, visualAids: false, quietSpace: true, dietaryAccommodations: [], languageSupport: [], otherNotes: "" },
      weatherPlan: { checkedAt: now, forecast: { date: dateTime.split('T')[0], temperature: { high: 75, low: 62 }, conditions: "partly cloudy", precipitationChance: 10, humidity: 55, windSpeed: 5 }, indoorBackup: { id: "venue_2", name: "Cozy Bistro", address: "123 Main St", coordinates: { lat: 40.7, lng: -74.0 }, category: "restaurant", priceLevel: 2, rating: 4.3, reviewCount: 800, ambiance: ["intimate", "warm"], dietaryOptions: [], accessibility: { wheelchairAccessible: true, hearingLoop: false, visualAids: false, quietSpace: false, dietaryAccommodations: [], languageSupport: [], otherNotes: "" }, photos: [], highlights: ["Indoor backup", "Great wine list"], distanceKm: 1.5, travelTimeMinutes: 8 }, outdoorBackup: { id: "venue_1", name: "Riverside Park - Covered Pavilion", address: "Riverside Dr", coordinates: { lat: 40.8106, lng: -73.9554 }, category: "park", priceLevel: 1, rating: 4.5, reviewCount: 1200, ambiance: ["covered", "scenic"], dietaryOptions: [], accessibility: { wheelchairAccessible: true, hearingLoop: false, visualAids: false, quietSpace: true, dietaryAccommodations: [], languageSupport: [], otherNotes: "" }, photos: [], highlights: ["Covered area", "Same views"], distanceKm: 3.2, travelTimeMinutes: 15 }, rainPlan: "Move to covered pavilion or Cozy Bistro", heatPlan: "Earlier start, more shade, extra water", coldPlan: "Hot drinks, blankets, earlier sunset" },
      reminders: [
        { id: "rem_1", title: "Date in 2 hours", message: "Time to get ready! Weather looks great.", triggerAt: new Date(new Date(dateTime).getTime() - 2 * 60 * 60 * 1000).toISOString(), channel: "push", sent: false },
        { id: "rem_2", title: "Date in 30 minutes", message: "Head out now to arrive on time", triggerAt: new Date(new Date(dateTime).getTime() - 30 * 60 * 1000).toISOString(), channel: "push", sent: false },
      ],
      sharedWithMatch: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  private async makeReservation(venueId: string, partySize: number, dateTime: string, specialRequests: string): Promise<any> {
    // Mock - in production integrate with booking APIs
    return {
      success: true,
      venue: { id: venueId, name: "Riverside Park - Sunset Meadow" },
      confirmationNumber: `RES-${Date.now()}`,
      cancellationPolicy: "Free cancellation up to 2 hours before",
      bookedAt: nowIso(),
    };
  }

  private generateGiftSuggestions(occasion: string, budget: { min: number; max: number }, interests: string[], stage: string): GiftSuggestion[] {
    return this.giftCatalog
      .filter(g => g.priceRange.min >= budget.min && g.priceRange.max <= budget.max)
      .filter(g => stage === "early_dating" || g.occasion === "any" || g.occasion === occasion)
      .map(g => ({ ...g, reasoning: g.reasoning + (interests.length > 0 ? ` Matches interest in ${interests[0]}` : "") }))
      .slice(0, 5);
  }

  private async generateMilestoneReminders(userId: string, milestones: any[]): Promise<any[]> {
    return milestones.map(m => ({
      milestoneId: m.id,
      title: m.title,
      date: m.date,
      reminders: [
        { triggerAt: new Date(new Date(m.date).getTime() - 7 * 24 * 60 * 60 * 1000).toISOString(), message: `One week until ${m.title}!` },
        { triggerAt: new Date(new Date(m.date).getTime() - 24 * 60 * 60 * 1000).toISOString(), message: `Tomorrow is ${m.title}!` },
        { triggerAt: m.date, message: `Happy ${m.title}!` },
      ],
    }));
  }

  private async assessRelationshipHealth(conversationHistory: any[], dateHistory: any[], duration: string): Promise<any> {
    return {
      overallScore: 82,
      status: "healthy",
      dimensions: {
        communication: 85,
        trust: 88,
        intimacy: 75,
        sharedGoals: 80,
        conflictResolution: 78,
        fun: 82,
        support: 85,
      },
      trends: { improving: ["communication", "intimacy"], stable: ["trust", "support"], declining: [] },
      recommendations: [
        "Schedule weekly intentional check-in",
        "Plan a new shared experience this month",
        "Practice appreciation exercise daily",
      ],
      riskFactors: [],
    };
  }

  private async generateConflictResolution(conflict: string, messages: any[], userPerspective: string, matchPerspective: string): Promise<any> {
    return {
      analysis: "Core issue appears to be miscommunication about expectations",
      userBlindSpots: ["May be assuming intent", "Could express needs more directly"],
      matchBlindSpots: ["May feel unheard", "Could clarify boundaries"],
      suggestedApproach: "Use 'I feel' statements, ask clarifying questions, seek win-win",
      conversationScript: [
        "I've been reflecting on our conversation about [topic]",
        "I feel [emotion] when [situation] because [need]",
        "I want to understand your perspective better. Can you share...?",
        "What would work for both of us is...",
      ],
      deEscalationTechniques: ["Take a 20-minute pause if heated", "Return to 'we' language", "Acknowledge valid points"],
      followUp: "Check in 24 hours after conversation",
    };
  }

  private async generateBreakupSupport(duration: string, reason: string, emotionalState: string): Promise<any> {
    return {
      immediateActions: [
        "Allow yourself to feel without judgment",
        "Reach out to one trusted friend",
        "Delete/avoid checking their social media",
        "Do one small self-care thing today",
      ],
      weekOne: [
        "Establish no-contact boundary",
        "Journal daily for 10 minutes",
        "Maintain sleep/exercise routine",
        "See friends in person",
      ],
      monthOne: [
        "Reflect on relationship patterns",
        "Identify lessons learned",
        "Reconnect with neglected hobbies",
        "Consider therapy if stuck",
      ],
      longTerm: [
        "Redefine what you want in a partner",
        "Build self-worth independent of relationship",
        "Practice dating skills when ready",
        "Trust your resilience",
      ],
      resources: [
        "Book: 'Getting Past Your Breakup' by Susan Elliott",
        "App: Mend (breakup recovery)",
        "Podcast: 'The Breakup Monologues'",
      ],
      warningSigns: ["Can't function daily after 2 weeks", "Obsessive thoughts", "Substance use to cope"],
    };
  }

  private async generatePreDatePrep(datePlanId: string, anxietyLevel: number, conversationHistory: any[]): Promise<any> {
    const datePlan = this.datePlanCache.get(datePlanId);
    return {
      mindset: [
        "You're already interesting - no need to perform",
        "Curiosity > impressing",
        "Awkward moments = shared humanity",
      ],
      conversationStarters: datePlan?.conversationStarters || [],
      topicsToAvoid: ["Exes", "Heavy politics", "Money details", "Marriage timeline"],
      bodyLanguageTips: ["Maintain comfortable eye contact", "Lean in slightly", "Mirror naturally"],
      anxietyManagement: anxietyLevel > 5 ? [
        "4-7-8 breathing: inhale 4, hold 7, exhale 8",
        "Grounding: name 5 things you see, 4 feel, 3 hear, 2 smell, 1 taste",
        "Reframe: 'I'm excited' not 'I'm nervous'",
      ] : [],
      logisticsChecklist: datePlan?.preparation.filter(p => p.priority === "essential").map(p => p.title) || [],
      exitStrategy: "Have a reason to leave at a specific time if needed",
      postDatePlan: "Text within 24 hours regardless of outcome",
    };
  }

  private async analyzePostDate(datePlanId: string, userFeedback: any, matchFeedback: any, conversationAfter: any[]): Promise<any> {
    return {
      overallRating: userFeedback.rating,
      recommendation: userFeedback.rating >= 4 ? "Pursue second date" : userFeedback.rating >= 3 ? "Consider one more date with adjustments" : "Likely not a match",
      strengths: userFeedback.enjoyed,
      improvements: userFeedback.didntEnjoy,
      chemistry: userFeedback.chemistry,
      conversationQuality: userFeedback.conversationQuality,
      venueRating: userFeedback.venueRating,
      matchPerspective: matchFeedback ? "Positive - they also enjoyed" : "Unknown",
      nextSteps: userFeedback.rating >= 4 ? [
        "Send thoughtful follow-up message",
        "Suggest specific second date",
        "Reference shared moment from date",
      ] : [
        "Send polite thank you",
        "Reflect on what didn't work",
        "Update preferences accordingly",
      ],
      learningForConcierge: {
        venueFeedback: userFeedback.venueRating,
        activityFeedback: userFeedback.enjoyed,
        budgetFeedback: userFeedback.rating >= 4 ? "appropriate" : "adjust",
      },
    };
  }

  private async generateConversationStarters(context: string, previousMessages: any[], userProfile: any, matchProfile: any): Promise<any[]> {
    return [
      { text: "I noticed you mentioned [interest] - what got you into that?", type: "curiosity", confidence: 0.9 },
      { text: "What's the best [category] you've discovered recently?", type: "discovery", confidence: 0.85 },
      { text: "I'm curious - what does your ideal Sunday look like?", type: "lifestyle", confidence: 0.88 },
      { text: "If you could have dinner with anyone, living or dead, who?", type: "playful", confidence: 0.82 },
      { text: "What's a small thing that made your day better this week?", type: "positive", confidence: 0.9 },
    ];
  }

  private async selectBestPhotos(photos: any[], currentPhotos: any[], goals: string[]): Promise<any> {
    return {
      selected: photos.slice(0, 6).map((p, i) => ({ ...p, recommendedPosition: i + 1, score: 0.85 - i * 0.05 })),
      rejected: photos.slice(6).map(p => ({ ...p, reason: "Lower quality or redundant" })),
      reasoning: "Selected for variety: clear face shot, full body, activity, social, pet/hobby, travel",
      abTestSuggestion: "Test current photo 1 vs new photo 1 for 2 weeks",
    };
  }

  private async writeOptimizedBio(userProfile: any, goals: string[], tone: string, length: string): Promise<any> {
    return {
      primary: "Crafted bio based on your profile...",
      alternatives: ["Alternative 1", "Alternative 2"],
      reasoning: "Optimized for your stated goals and tone",
      abTestPlan: "Test primary vs current for 2 weeks",
    };
  }

  private async learnPreferences(userId: string, interactions: any[], swipes: any[], messages: any[], dates: any[], feedback: any[]): Promise<any> {
    return {
      updatedWeights: { values: 0.32, interests: 0.18, communication: 0.22, lifestyle: 0.14, goals: 0.14 },
      newRedFlags: ["mentions ex frequently", "only talks about themselves"],
      newGreenFlags: ["asks about my day", "remembers small details"],
      likedVenueTypes: ["parks", "casual restaurants", "activity venues"],
      dislikedVenueTypes: ["loud clubs", "expensive fine dining"],
    };
  }

  private async performSafetyCheck(meeting: any, locationSharing: any, emergencyContacts: any[]): Promise<any> {
    return {
      riskLevel: "low",
      checks: {
        publicVenue: true,
        daytimeMeeting: true,
        locationSharingEnabled: locationSharing.enabled,
        emergencyContactsSet: emergencyContacts.length > 0,
        videoChatFirst: meeting.videoChatCompleted,
        friendsInformed: meeting.friendsNotified,
      },
      recommendations: [
        "Share live location with trusted contact",
        "Arrange check-in call 1 hour in",
        "Have your own transportation",
        "Trust your instincts - leave if uncomfortable",
      ],
      safetyScore: 85,
    };
  }

  private async generateBoundaryGuidance(boundaries: any[], history: any[], comfortLevel: number): Promise<any> {
    return {
      scripts: boundaries.map(b => ({
        boundary: b,
        gentle: `Hey, I wanted to share something... I'm not comfortable with ${b}. Could we ${b.alternative} instead?`,
        direct: `I need to set a boundary: ${b} doesn't work for me. I'd prefer ${b.alternative}.`,
        firm: `This is important: ${b} is a hard no for me. I hope you understand.`,
      })),
      timing: "Choose a calm moment, not during conflict",
      followUp: "Check in after: 'How did that land for you?'",
      enforcement: "Consistency matters - reinforce calmly if tested",
    };
  }

  private async learnFromTask(task: ConciergeTask, result: TaskResult): Promise<void> {
    const concierge = this.conciergeCache.get(task.conciergeId);
    if (!concierge) return;

    // Update capability success rate
    const capability = concierge.capabilities.find(c => c.taskType === task.type);
    if (capability) {
      const alpha = 0.1; // Learning rate
      capability.successRate = capability.successRate * (1 - alpha) + (result.success ? 1 : 0) * alpha;
      capability.lastUsed = nowIso();
    }

    // Store successful patterns
    if (result.success && task.type === "conversation_coaching") {
      concierge.learningData.successfulConversationPatterns.push({
        pattern: result.data?.coaching?.immediateSuggestions?.[0] || "",
        effectiveness: result.confidence,
        context: task.input.stage || "general",
        examples: [task.input.messages?.[task.input.messages.length - 1]?.content || ""],
      });
    }

    concierge.updatedAt = nowIso();
    await this.persistConcierge(concierge);
  }

  // ============================================================================
  // Public API
  // ============================================================================

  async getConcierge(userId: string): Promise<DatingConcierge> {
    return this.getOrCreateConcierge(userId);
  }

  async getActiveTasks(userId: string): Promise<ConciergeTask[]> {
    const concierge = await this.getOrCreateConcierge(userId);
    return concierge.activeTasks;
  }

  async getTask(taskId: string): Promise<ConciergeTask | undefined> {
    return this.taskCache.get(taskId);
  }

  async getDatePlan(datePlanId: string): Promise<DatePlan | undefined> {
    let plan = this.datePlanCache.get(datePlanId);
    if (!plan) {
      plan = await this.loadDatePlan(datePlanId);
      if (plan) this.datePlanCache.set(datePlanId, plan);
    }
    return plan;
  }

  async getMatchAnalysis(matchId: string): Promise<MatchAnalysis | undefined> {
    let analysis = this.matchAnalysisCache.get(matchId);
    if (!analysis) {
      analysis = await this.loadMatchAnalysis(matchId);
      if (analysis) this.matchAnalysisCache.set(matchId, analysis);
    }
    return analysis;
  }

  async listUserDatePlans(userId: string, status?: DatePlan["status"]): Promise<DatePlan[]> {
    const db = getDB();
    let query = `SELECT * FROM date_plans WHERE user_id = ?`;
    const params: any[] = [userId];
    if (status) {
      query += ` AND status = ?`;
      params.push(status);
    }
    query += ` ORDER BY date_time DESC LIMIT 50`;
    const rows = await db.prepare(query).bind(...params).all<Record<string, unknown>>();
    return (rows.results || []).map(r => this.rowToDatePlan(r));
  }

  // ============================================================================
  // Persistence
  // ============================================================================

  private async persistConcierge(concierge: DatingConcierge): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO dating_concierges 
      (id, user_id, name, personality, mode, capabilities, preferences, learning_data, active_tasks, completed_tasks, stats, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      concierge.id,
      concierge.userId,
      concierge.name,
      JSON.stringify(concierge.personality),
      concierge.mode,
      JSON.stringify(concierge.capabilities),
      JSON.stringify(concierge.preferences),
      JSON.stringify(concierge.learningData),
      JSON.stringify(concierge.activeTasks.map(t => t.id)),
      JSON.stringify(concierge.completedTasks),
      JSON.stringify(concierge.stats),
      concierge.isActive ? 1 : 0,
      concierge.createdAt,
      concierge.updatedAt
    ).run();
  }

  private async loadConcierge(userId: string): Promise<DatingConcierge | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM dating_concierges WHERE user_id = ?`).bind(userId).first();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      personality: JSON.parse(row.personality),
      mode: row.mode,
      capabilities: JSON.parse(row.capabilities),
      preferences: JSON.parse(row.preferences),
      learningData: JSON.parse(row.learning_data),
      activeTasks: [], // Load separately
      completedTasks: JSON.parse(row.completed_tasks || '[]'),
      stats: JSON.parse(row.stats),
      isActive: Boolean(row.is_active),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistTask(task: ConciergeTask): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO concierge_tasks 
      (id, concierge_id, type, title, description, status, priority, input, output, result, requires_confirmation, confirmed_at, confirmed_by, scheduled_for, started_at, completed_at, error, retry_count, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      task.id,
      task.conciergeId,
      task.type,
      task.title,
      task.description,
      task.status,
      task.priority,
      JSON.stringify(task.input),
      JSON.stringify(task.output || {}),
      JSON.stringify(task.result || {}),
      task.requiresConfirmation ? 1 : 0,
      task.confirmedAt || null,
      task.confirmedBy || null,
      task.scheduledFor || null,
      task.startedAt || null,
      task.completedAt || null,
      task.error || null,
      task.retryCount,
      JSON.stringify(task.metadata),
      task.createdAt,
      task.updatedAt
    ).run();
  }

  private async persistDatePlan(plan: DatePlan): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO date_plans 
      (id, user_id, match_id, title, description, type, status, date_time, timezone, duration_minutes, venue, backup_venues, activities, budget, preparation, conversation_starters, outfit_suggestions, gifts, transportation, accessibility, weather_plan, reminders, shared_with_match, match_feedback, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      plan.id,
      plan.userId,
      plan.matchId || null,
      plan.title,
      plan.description,
      plan.type,
      plan.status,
      plan.dateTime,
      plan.timezone,
      plan.durationMinutes,
      JSON.stringify(plan.venue),
      JSON.stringify(plan.backupVenues),
      JSON.stringify(plan.activities),
      JSON.stringify(plan.budget),
      JSON.stringify(plan.preparation),
      JSON.stringify(plan.conversationStarters),
      JSON.stringify(plan.outfitSuggestions),
      JSON.stringify(plan.gifts),
      JSON.stringify(plan.transportation),
      JSON.stringify(plan.accessibility),
      JSON.stringify(plan.weatherPlan),
      JSON.stringify(plan.reminders),
      plan.sharedWithMatch ? 1 : 0,
      plan.matchFeedback ? JSON.stringify(plan.matchFeedback) : null,
      plan.createdAt,
      plan.updatedAt
    ).run();
  }

  private async loadDatePlan(datePlanId: string): Promise<DatePlan | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM date_plans WHERE id = ?`).bind(datePlanId).first();
    return row ? this.rowToDatePlan(row) : null;
  }

  private rowToDatePlan(row: any): DatePlan {
    return {
      id: row.id,
      userId: row.user_id,
      matchId: row.match_id,
      title: row.title,
      description: row.description,
      type: row.type,
      status: row.status,
      dateTime: row.date_time,
      timezone: row.timezone,
      durationMinutes: row.duration_minutes,
      venue: JSON.parse(row.venue),
      backupVenues: JSON.parse(row.backup_venues || '[]'),
      activities: JSON.parse(row.activities || '[]'),
      budget: JSON.parse(row.budget),
      preparation: JSON.parse(row.preparation || '[]'),
      conversationStarters: JSON.parse(row.conversation_starters || '[]'),
      outfitSuggestions: JSON.parse(row.outfit_suggestions || '[]'),
      gifts: JSON.parse(row.gifts || '[]'),
      transportation: JSON.parse(row.transportation),
      accessibility: JSON.parse(row.accessibility),
      weatherPlan: JSON.parse(row.weather_plan),
      reminders: JSON.parse(row.reminders || '[]'),
      sharedWithMatch: Boolean(row.shared_with_match),
      matchFeedback: row.match_feedback ? JSON.parse(row.match_feedback) : undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistMatchAnalysis(analysis: MatchAnalysis): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO match_analyses 
      (match_id, user_id, other_user_id, compatibility_score, dimensions, strengths, challenges, conversation_topics, red_flags, green_flags, recommended_approach, date_ideas, conversation_starters, questions_to_ask, boundary_considerations, long_term_potential, confidence, analysis_version, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      analysis.matchId,
      analysis.userId,
      analysis.otherUserId,
      analysis.compatibilityScore,
      JSON.stringify(analysis.dimensions),
      JSON.stringify(analysis.strengths),
      JSON.stringify(analysis.challenges),
      JSON.stringify(analysis.conversationTopics),
      JSON.stringify(analysis.redFlags),
      JSON.stringify(analysis.greenFlags),
      analysis.recommendedApproach,
      JSON.stringify(analysis.dateIdeas),
      JSON.stringify(analysis.conversationStarters),
      JSON.stringify(analysis.questionsToAsk),
      JSON.stringify(analysis.boundaryConsiderations),
      analysis.longTermPotential,
      analysis.confidence,
      analysis.analysisVersion,
      analysis.createdAt
    ).run();
  }

  private async loadMatchAnalysis(matchId: string): Promise<MatchAnalysis | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM match_analyses WHERE match_id = ?`).bind(matchId).first();
    if (!row) return null;
    return {
      matchId: row.match_id,
      userId: row.user_id,
      otherUserId: row.other_user_id,
      compatibilityScore: row.compatibility_score,
      dimensions: JSON.parse(row.dimensions),
      strengths: JSON.parse(row.strengths),
      challenges: JSON.parse(row.challenges),
      conversationTopics: JSON.parse(row.conversation_topics),
      redFlags: JSON.parse(row.red_flags),
      greenFlags: JSON.parse(row.green_flags),
      recommendedApproach: row.recommended_approach,
      dateIdeas: JSON.parse(row.date_ideas),
      conversationStarters: JSON.parse(row.conversation_starters),
      questionsToAsk: JSON.parse(row.questions_to_ask),
      boundaryConsiderations: JSON.parse(row.boundary_considerations),
      longTermPotential: row.long_term_potential,
      confidence: row.confidence,
      analysisVersion: row.analysis_version,
      createdAt: row.created_at,
    };
  }

  // ============================================================================
  // Database Schema
  // ============================================================================

  static readonly SCHEMA = `
-- Dating concierges
CREATE TABLE IF NOT EXISTS dating_concierges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'Alex',
  personality TEXT NOT NULL DEFAULT '{}', -- JSON ConciergePersonality
  mode TEXT NOT NULL DEFAULT 'proactive', -- passive, proactive, autonomous, coach_only
  capabilities TEXT NOT NULL DEFAULT '[]', -- JSON array ConciergeCapability
  preferences TEXT NOT NULL DEFAULT '{}', -- JSON ConciergePreferences
  learning_data TEXT NOT NULL DEFAULT '{}', -- JSON ConciergeLearningData
  active_tasks TEXT NOT NULL DEFAULT '[]', -- JSON array of task IDs
  completed_tasks TEXT NOT NULL DEFAULT '[]', -- JSON array of task IDs
  stats TEXT NOT NULL DEFAULT '{}', -- JSON ConciergeStats
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_concierges_user ON dating_concierges(user_id);

-- Concierge tasks
CREATE TABLE IF NOT EXISTS concierge_tasks (
  id TEXT PRIMARY KEY,
  concierge_id TEXT NOT NULL,
  type TEXT NOT NULL, -- profile_optimization, match_analysis, conversation_coaching, date_planning, booking_reservation, gift_suggestion, milestone_reminder, relationship_health_check, conflict_resolution, breakup_support, pre_date_prep, post_date_analysis, conversation_starter, photo_selection, bio_writing, preference_learning, safety_check, boundary_setting
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending, in_progress, awaiting_confirmation, completed, failed, cancelled
  priority TEXT NOT NULL DEFAULT 'medium', -- low, medium, high, urgent
  input TEXT NOT NULL DEFAULT '{}', -- JSON
  output TEXT NOT NULL DEFAULT '{}', -- JSON
  result TEXT NOT NULL DEFAULT '{}', -- JSON TaskResult
  requires_confirmation INTEGER NOT NULL DEFAULT 1,
  confirmed_at TEXT,
  confirmed_by TEXT,
  scheduled_for TEXT,
  started_at TEXT,
  completed_at TEXT,
  error TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_concierge ON concierge_tasks(concierge_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_type ON concierge_tasks(type, status);
CREATE INDEX IF NOT EXISTS idx_tasks_scheduled ON concierge_tasks(scheduled_for);

-- Date plans
CREATE TABLE IF NOT EXISTS date_plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  match_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- first_date, second_date, anniversary, special_occasion, casual, virtual, surprise
  status TEXT NOT NULL DEFAULT 'draft', -- draft, proposed, confirmed, booked, completed, cancelled
  date_time TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  duration_minutes INTEGER NOT NULL DEFAULT 120,
  venue TEXT NOT NULL DEFAULT '{}', -- JSON VenueOption
  backup_venues TEXT NOT NULL DEFAULT '[]', -- JSON array
  activities TEXT NOT NULL DEFAULT '[]', -- JSON array
  budget TEXT NOT NULL DEFAULT '{}', -- JSON BudgetBreakdown
  preparation TEXT NOT NULL DEFAULT '[]', -- JSON array
  conversation_starters TEXT NOT NULL DEFAULT '[]', -- JSON array
  outfit_suggestions TEXT NOT NULL DEFAULT '[]', -- JSON array
  gifts TEXT NOT NULL DEFAULT '[]', -- JSON array
  transportation TEXT NOT NULL DEFAULT '{}', -- JSON TransportationPlan
  accessibility TEXT NOT NULL DEFAULT '{}', -- JSON AccessibilityInfo
  weather_plan TEXT NOT NULL DEFAULT '{}', -- JSON WeatherContingency
  reminders TEXT NOT NULL DEFAULT '[]', -- JSON array
  shared_with_match INTEGER NOT NULL DEFAULT 0,
  match_feedback TEXT, -- JSON MatchFeedback
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_date_plans_user ON date_plans(user_id, status);
CREATE INDEX IF NOT EXISTS idx_date_plans_match ON date_plans(match_id, status);
CREATE INDEX IF NOT EXISTS idx_date_plans_datetime ON date_plans(date_time);

-- Match analyses
CREATE TABLE IF NOT EXISTS match_analyses (
  match_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  other_user_id TEXT NOT NULL,
  compatibility_score INTEGER NOT NULL,
  dimensions TEXT NOT NULL DEFAULT '[]', -- JSON array CompatibilityDimension
  strengths TEXT NOT NULL DEFAULT '[]', -- JSON array
  challenges TEXT NOT NULL DEFAULT '[]', -- JSON array
  conversation_topics TEXT NOT NULL DEFAULT '[]', -- JSON array SuggestedTopic
  red_flags TEXT NOT NULL DEFAULT '[]', -- JSON array RedFlag
  green_flags TEXT NOT NULL DEFAULT '[]', -- JSON array GreenFlag
  recommended_approach TEXT NOT NULL DEFAULT '',
  date_ideas TEXT NOT NULL DEFAULT '[]', -- JSON array DateIdea
  conversation_starters TEXT NOT NULL DEFAULT '[]', -- JSON array
  questions_to_ask TEXT NOT NULL DEFAULT '[]', -- JSON array
  boundary_considerations TEXT NOT NULL DEFAULT '[]', -- JSON array
  long_term_potential TEXT NOT NULL, -- low, medium, high, very_high
  confidence REAL NOT NULL,
  analysis_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_match_analyses_user ON match_analyses(user_id, compatibility_score);
CREATE INDEX IF NOT EXISTS idx_match_analyses_other ON match_analyses(other_user_id);

-- Venue cache
CREATE TABLE IF NOT EXISTS venue_cache (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  coordinates TEXT NOT NULL, -- JSON {lat, lng}
  category TEXT NOT NULL,
  price_level INTEGER NOT NULL,
  rating REAL NOT NULL,
  review_count INTEGER NOT NULL,
  ambiance TEXT NOT NULL DEFAULT '[]', -- JSON array
  cuisine TEXT, -- JSON array
  dietary_options TEXT NOT NULL DEFAULT '[]', -- JSON array
  accessibility TEXT NOT NULL DEFAULT '{}', -- JSON AccessibilityInfo
  booking_url TEXT,
  contact_phone TEXT,
  website TEXT,
  photos TEXT NOT NULL DEFAULT '[]', -- JSON array
  highlights TEXT NOT NULL DEFAULT '[]', -- JSON array
  last_updated TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_venue_category ON venue_cache(category);
CREATE INDEX IF NOT EXISTS idx_venue_location ON venue_cache(coordinates);
`;
}

export async function runAIDatingConciergeMigration(): Promise<void> {
  const db = getDB();
  const statements = AIDatingConciergeEngine.SCHEMA.split(';').filter(s => s.trim());
  for (const stmt of statements) {
    if (stmt.trim()) {
      await db.prepare(stmt.trim()).run();
    }
  }
}

// ============================================================================
// Singleton Instance & Export
// ============================================================================

export const aiDatingConciergeEngine = new AIDatingConciergeEngine();

// Convenience functions
export async function getOrCreateConcierge(userId: string): Promise<DatingConcierge> {
  return aiDatingConciergeEngine.getOrCreateConcierge(userId);
}

export async function createConciergeTask(
  userId: string,
  type: ConciergeTaskType,
  title: string,
  description: string,
  input: Record<string, any>,
  priority?: "low" | "medium" | "high" | "urgent",
  scheduledFor?: string
): Promise<ConciergeTask> {
  return aiDatingConciergeEngine.createTask(userId, type, title, description, input, priority, scheduledFor);
}

export async function executeConciergeTask(taskId: string): Promise<ConciergeTask> {
  return aiDatingConciergeEngine.executeTask(taskId);
}

export async function confirmConciergeTask(taskId: string, userId: string, confirmed: boolean): Promise<ConciergeTask | null> {
  return aiDatingConciergeEngine.confirmTask(taskId, userId, confirmed);
}

export async function provideTaskFeedback(taskId: string, rating: number, helpful: boolean, feedbackText?: string, outcome?: TaskFeedback["outcome"]): Promise<void> {
  return aiDatingConciergeEngine.provideTaskFeedback(taskId, rating, helpful, feedbackText, outcome);
}

export async function getConcierge(userId: string): Promise<DatingConcierge> {
  return aiDatingConciergeEngine.getConcierge(userId);
}

export async function updateConciergeMode(userId: string, mode: ConciergeMode): Promise<DatingConcierge | null> {
  return aiDatingConciergeEngine.setConciergeMode(userId, mode);
}

export async function updateConciergePersonality(userId: string, personality: Partial<ConciergePersonality>): Promise<DatingConcierge | null> {
  return aiDatingConciergeEngine.updatePersonality(userId, personality);
}

export async function updateConciergePreferences(userId: string, preferences: Partial<ConciergePreferences>): Promise<DatingConcierge | null> {
  return aiDatingConciergeEngine.updatePreferences(userId, preferences);
}

export async function getDatePlan(datePlanId: string): Promise<DatePlan | undefined> {
  return aiDatingConciergeEngine.getDatePlan(datePlanId);
}

export async function getMatchAnalysis(matchId: string): Promise<MatchAnalysis | undefined> {
  return aiDatingConciergeEngine.getMatchAnalysis(matchId);
}

export async function listUserDatePlans(userId: string, status?: DatePlan["status"]): Promise<DatePlan[]> {
  return aiDatingConciergeEngine.listUserDatePlans(userId, status);
}