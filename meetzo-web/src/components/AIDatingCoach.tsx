"use client";

import { useState, useEffect, useCallback as _useCallback, useRef as _useRef } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import {
  Sparkles,
  MessageSquare,
  Calendar,
  Heart,
  Brain,
  Star,
  ArrowRight,
  Loader2,
  X,
  ChevronLeft as _ChevronLeft,
  ChevronRight,
  RefreshCw,
  Copy,
  Check,
  AlertTriangle,
  Lightbulb,
  Flag,
  Target,
  BookOpen,
  Users,
  Clock,
  MapPin,
  DollarSign,
  Zap,
  Palette,
  Mic,
  Camera,
  Shield,
  TrendingUp,
  Menu as _Menu,
  Send,
  Plus,
  Trash2 as _Trash2,
  Edit as _Edit,
  Eye as _Eye,
  EyeOff as _EyeOff,
  Download as _Download,
  Share2 as _Share2,
} from "lucide-react";

interface ProfileAnalysis {
  score: number;
  strengths: string[];
  improvements: string[];
  photoAnalysis: Array<{
    photoId: string;
    score: number;
    feedback: string[];
    suggestions: string[];
  }>;
  bioAnalysis: {
    score: number;
    wordCount: number;
    sentiment: "positive" | "neutral" | "negative";
    keywords: string[];
    missingElements: string[];
  };
  completeness: number;
  recommendations: Array<{
    type: "photo" | "bio" | "prompt" | "setting" | "activity";
    priority: "high" | "medium" | "low";
    title: string;
    description: string;
    actionItems: string[];
  }>;
  analyzedAt: string;
}

type Recommendation = ProfileAnalysis["recommendations"][number];

interface ConversationSuggestion {
  text: string;
  type: "question" | "compliment" | "shared_interest" | "playful" | "deep" | "date_proposal";
  confidence: number;
  reasoning: string;
}

interface DatePlan {
  id: string;
  title: string;
  description: string;
  estimatedCost: string;
  duration: number;
  location: string;
  vibe: string;
  steps: string[];
  tips: string[];
  backupPlan: string;
}

interface CoachSession {
  id: string;
  topic: string;
  status: "active" | "completed" | "archived";
  createdAt: string;
  updatedAt: string;
  messages?: CoachMessage[];
}

interface MatchApiRecord {
  id: string;
  partnerUid?: string;
  partner?: string;
  otherUser?: {
    fullName?: string;
    name?: string;
    photos?: Array<{ url?: string }>;
  };
}

interface RelationshipAdvice {
  analysis: string;
  advice?: string[];
  actionPlan?: Array<{ step: number; action: string; timeframe: string }>;
  resources?: Array<{ type: "video" | "article" | "exercise"; title: string; url?: string }>;
  followUpQuestions?: string[];
}

interface CoachMessage {
  id: string;
  role: "user" | "coach";
  content: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

interface CoachInsight {
  id: string;
  insight_type?: string;
  title: string;
  content: string;
  strength?: string | null;
  is_read: number | boolean;
  created_at: string;
}

type CoachTab = "dashboard" | "profile" | "chat" | "dates" | "advice" | "sessions";

const TAB_CONFIG: { id: CoachTab; label: string; icon: React.ReactNode }[] = [
  { id: "dashboard", label: "Dashboard", icon: <Brain size={18} /> },
  { id: "profile", label: "Profile Coach", icon: <Star size={18} /> },
  { id: "chat", label: "Chat Helper", icon: <MessageSquare size={18} /> },
  { id: "dates", label: "Date Planner", icon: <Calendar size={18} /> },
  { id: "advice", label: "Relationship Advice", icon: <Heart size={18} /> },
  { id: "sessions", label: "My Sessions", icon: <BookOpen size={18} /> },
];

const STAGE_OPTIONS = [
  { value: "opener", label: "First Message", description: "Break the ice with a great opener" },
  { value: "ongoing", label: "Keep Chat Going", description: "Maintain engaging conversation" },
  { value: "date_planning", label: "Ask for a Date", description: "Transition smoothly to meeting up" },
  { value: "deepening", label: "Deepen Connection", description: "Move beyond surface-level chat" },
  { value: "recovery", label: "Recover Conversation", description: "Restart after a gap or awkward moment" },
];

const VIBE_OPTIONS = [
  { value: "casual", label: "Casual", icon: <Coffee size={16} /> },
  { value: "romantic", label: "Romantic", icon: <Heart size={16} /> },
  { value: "adventurous", label: "Adventurous", icon: <Zap size={16} /> },
  { value: "cultural", label: "Cultural", icon: <Palette size={16} /> },
  { value: "active", label: "Active", icon: <Users size={16} /> },
];

const BUDGET_OPTIONS = [
  { value: "low", label: "Budget-Friendly", icon: <DollarSign size={16} /> },
  { value: "medium", label: "Moderate", icon: <DollarSign size={16} /> },
  { value: "high", label: "Premium", icon: <DollarSign size={16} /> },
];

function Coffee({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 8h1a4 4 0 0 1 0 8h-1" />
      <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
      <line x1="6" y1="2" x2="6" y2="4" />
      <line x1="10" y1="2" x2="10" y2="4" />
      <line x1="14" y1="2" x2="14" y2="4" />
    </svg>
  );
}

export default function AIDatingCoach() {
  const t = useTranslations("aiCoach");
  const tnc = useTranslations("notificationsCenter");
  const _tc = useTranslations("common");
  const { user } = useAuth();
  
  const [activeTab, setActiveTab] = useState<CoachTab>("dashboard");
  const [_isLoading, _setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // Profile Analysis
  const [profileAnalysis, setProfileAnalysis] = useState<ProfileAnalysis | null>(null);
  const [analyzingProfile, setAnalyzingProfile] = useState(false);
  
  // Conversation Help
  const [conversationStage, setConversationStage] = useState("opener");
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [matches, setMatches] = useState<Array<{ id: string; partnerUid: string; name: string; avatar?: string }>>([]);
  const [conversationSuggestions, setConversationSuggestions] = useState<ConversationSuggestion[]>([]);
  const [coachingTips, setCoachingTips] = useState<string[]>([]);
  const [redFlags, setRedFlags] = useState<string[]>([]);
  const [gettingConversationHelp, setGettingConversationHelp] = useState(false);
  
  // Date Planner
  const [datePlanMatchId, setDatePlanMatchId] = useState("");
  const [dateVibe, setDateVibe] = useState("casual");
  const [dateBudget, setDateBudget] = useState("medium");
  const [dateLocation, setDateLocation] = useState("");
  const [dateDuration, setDateDuration] = useState(120);
  const [dateInterests, setDateInterests] = useState("");
  const [datePlans, setDatePlans] = useState<DatePlan[]>([]);
  const [dateConversationStarters, setDateConversationStarters] = useState<string[]>([]);
  const [planningDate, setPlanningDate] = useState(false);
  
  // Relationship Advice
  const [adviceMatchId, setAdviceMatchId] = useState("");
  const [adviceConcern, setAdviceConcern] = useState("");
  const [adviceStage, setAdviceStage] = useState("dating");
  const [adviceDuration, setAdviceDuration] = useState("");
  const [adviceIssues, setAdviceIssues] = useState("");
  const [relationshipAdvice, setRelationshipAdvice] = useState<RelationshipAdvice | null>(null);
  const [gettingAdvice, setGettingAdvice] = useState(false);
  
  // Sessions
  const [sessions, setSessions] = useState<CoachSession[]>([]);
  const [activeSession, setActiveSession] = useState<CoachSession | null>(null);
  const [newSessionTopic, setNewSessionTopic] = useState("");
  const [sessionMessage, setSessionMessage] = useState("");
  const [creatingSession, setCreatingSession] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Personalized Coach Insights (/api/coach/insights)
  const [insights, setInsights] = useState<CoachInsight[]>([]);
  const [markingInsightId, setMarkingInsightId] = useState<string | null>(null);

  // Fetch matches, sessions, and insights
  useEffect(() => {
    if (user) {
      fetchMatches();
      fetchSessions();
      void fetchInsights();
    }
  }, [user]);

  const fetchInsights = async () => {
    try {
      const res = await apiFetch("/api/coach/insights?limit=10");
      if (!res.ok) return;
      const data = await res.json() as CoachInsight[] | { insights?: CoachInsight[] };
      const list = Array.isArray(data) ? data : (Array.isArray(data?.insights) ? data.insights : []);
      setInsights(list);
    } catch { /* insights panel degrades gracefully */ }
  };

  const markInsightRead = async (insightId: string) => {
    setMarkingInsightId(insightId);
    try {
      const res = await apiFetch(`/api/coach/insights/${encodeURIComponent(insightId)}/read`, {
        method: "PATCH",
      });
      if (res.ok) {
        setInsights((prev) => prev.map((item) => item.id === insightId ? { ...item, is_read: 1 } : item));
      }
    } catch { /* ignore transient failure */ }
    finally {
      setMarkingInsightId(null);
    }
  };

  const fetchMatches = async () => {
    try {
      const res = await apiFetch("/api/matches");
      if (res.ok) {
        const data = await res.json();
        const matchRecords = (Array.isArray(data) ? data : data.matches) as MatchApiRecord[] | undefined;
        setMatches(matchRecords?.map((m) => ({
          id: m.id,
          partnerUid: m.partnerUid || m.partner || m.id,
          name: m.otherUser?.fullName || m.otherUser?.name || "Meetzo member",
          avatar: m.otherUser?.photos?.[0]?.url,
        })) || []);
      }
    } catch (err) {
      console.error("Failed to fetch matches:", err);
    }
  };

  const fetchSessions = async () => {
    setLoadingSessions(true);
    try {
      const res = await apiFetch("/api/ai/coach/sessions");
      if (res.ok) {
        const data = await res.json();
          setSessions(Array.isArray(data) ? data : data.sessions || []);
      }
    } catch (err) {
      console.error("Failed to fetch sessions:", err);
    } finally {
      setLoadingSessions(false);
    }
  };

  const showError = (msg: string) => {
    setError(msg);
    setTimeout(() => setError(null), 5000);
  };

  const showSuccess = (msg: string) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(null), 3000);
  };

  // ==================== PROFILE ANALYSIS ====================
  const handleAnalyzeProfile = async () => {
    if (analyzingProfile) return;
    setAnalyzingProfile(true);
    setError(null);
    try {
      const res = await apiFetch("/api/ai/profile/analyze", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to analyze profile");
      const analysis = data.analysis;
      const bio = analysis.categories?.find((category: { category: string }) => category.category === "bio");
      const photos = analysis.categories?.find((category: { category: string }) => category.category === "photos");
      setProfileAnalysis({
        score: analysis.overallScore,
        strengths: analysis.strengths || [],
        improvements: analysis.weaknesses || [],
        photoAnalysis: photos ? [{
          photoId: "profile-photos",
          score: photos.score,
          feedback: photos.details || [],
          suggestions: photos.recommendations || [],
        }] : [],
        bioAnalysis: {
          score: bio?.score || 0,
          wordCount: 0,
          sentiment: "neutral",
          keywords: [],
          missingElements: bio?.details || [],
        },
        completeness: analysis.completeness,
        recommendations: (analysis.recommendations || []).map((item: {
          category: string;
          priority: string;
          title: string;
          description: string;
          actionableSteps?: string[];
        }) => ({
          type: (item.category === "photos" ? "photo" : item.category === "bio" ? "bio" : item.category === "prompts" ? "prompt" : "setting") as Recommendation["type"],
          priority: (item.priority === "critical" ? "high" : item.priority) as Recommendation["priority"],
          title: item.title,
          description: item.description,
          actionItems: item.actionableSteps || [],
        })),
        analyzedAt: analysis.analyzedAt,
      });
      showSuccess(t("profileAnalysisComplete"));
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    } finally {
      setAnalyzingProfile(false);
    }
  };

  // ==================== CONVERSATION HELP ====================
  const handleGetConversationHelp = async () => {
    if (!selectedMatchId) {
      showError(t("selectMatch"));
      return;
    }
    setGettingConversationHelp(true);
    setError(null);
    try {
      const partnerUid = matches.find((match) => match.id === selectedMatchId)?.partnerUid;
      if (!partnerUid) throw new Error(t("selectMatch"));
      const res = await apiFetch(`/api/ai/coach/conversation/${encodeURIComponent(partnerUid)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to get conversation help");
      setConversationSuggestions((data.suggestions || []).map((suggestion: { text: string; type: string; confidence: number; reasoning: string }) => ({
        text: suggestion.text,
        type: suggestion.type === "escalate" ? "date_proposal" : suggestion.type === "celebrate" ? "compliment" : "question",
        confidence: suggestion.confidence,
        reasoning: suggestion.reasoning,
      })));
      setCoachingTips(data.analysis?.strengths || []);
      setRedFlags(data.analysis?.redFlags || []);
      showSuccess(t("conversationHelpReady"));
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    } finally {
      setGettingConversationHelp(false);
    }
  };

  const copySuggestion = (text: string) => {
    navigator.clipboard.writeText(text);
    showSuccess(t("copied"));
  };

  // ==================== DATE PLANNER ====================
  const handlePlanDate = async () => {
    if (!datePlanMatchId) {
      showError(t("selectMatch"));
      return;
    }
    setPlanningDate(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/meetup/ideas?matchId=${encodeURIComponent(datePlanMatchId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to plan date");
      const venues = (data.venues || []) as Array<{
        id: string;
        name: string;
        description?: string;
        category?: string;
        address?: string;
        city?: string;
        priceLevel?: number;
        tags?: string[];
      }>;
      const interests = dateInterests.split(",").map((value) => value.trim()).filter(Boolean);
      setDatePlans(venues.map((venue) => ({
        id: venue.id,
        title: venue.name,
        description: venue.description || `${venue.category || dateVibe} idea for a ${dateVibe} date.`,
        estimatedCost: `Price level ${venue.priceLevel || 2} · ${dateBudget} budget`,
        duration: dateDuration,
        location: [venue.address, venue.city].filter(Boolean).join(", ") || dateLocation || data.city || "Nearby",
        vibe: dateVibe,
        steps: [`Meet at ${venue.name}`, ...interests.map((interest) => `Share a favorite ${interest} story`) ],
        tips: venue.tags?.length ? venue.tags : ["Check opening hours before you go."],
        backupPlan: "If this venue is unavailable, pick another nearby suggestion from your list.",
      })));
      setDateConversationStarters([]);
      showSuccess(t("datePlansReady"));
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    } finally {
      setPlanningDate(false);
    }
  };

  // ==================== RELATIONSHIP ADVICE ====================
  const handleGetAdvice = async () => {
    if (!adviceMatchId || !adviceConcern.trim()) {
      showError(t("fillRequired"));
      return;
    }
    setGettingAdvice(true);
    setError(null);
    try {
      const sessionResponse = await apiFetch("/api/ai/coach/session", {
        method: "POST",
        body: JSON.stringify({
          type: "conflict",
          context: {
            matchUid: matches.find((match) => match.id === adviceMatchId)?.partnerUid,
            relationshipStage: adviceStage,
            duration: adviceDuration,
            issues: adviceIssues.split(",").map(s => s.trim()).filter(Boolean),
          },
        }),
      });
      const sessionData = await sessionResponse.json();
      if (!sessionResponse.ok) throw new Error(sessionData.error || "Failed to start a coaching session");
      const adviceResponse = await apiFetch(`/api/ai/coach/session/${sessionData.id}/message`, {
        method: "POST",
        body: JSON.stringify({
          content: `Please give thoughtful, practical relationship advice. Concern: ${adviceConcern}. Stage: ${adviceStage}. Relationship duration: ${adviceDuration || "not specified"}. Other issues: ${adviceIssues || "not specified"}.`,
        }),
      });
      const data = await adviceResponse.json();
      if (!adviceResponse.ok) throw new Error(data.error || "Failed to get advice");
      setRelationshipAdvice({ analysis: data.response?.content || "No advice was returned.", advice: [], actionPlan: [], resources: [] });
      showSuccess(t("adviceReady"));
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    } finally {
      setGettingAdvice(false);
    }
  };

  // ==================== SESSIONS ====================
  const handleCreateSession = async () => {
    if (!newSessionTopic.trim()) {
      showError(t("enterTopic"));
      return;
    }
    setCreatingSession(true);
    try {
      const res = await apiFetch("/api/ai/coach/session", {
        method: "POST",
        body: JSON.stringify({ type: "conversation", context: { topic: newSessionTopic } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create session");
      const session = data.session || data;
      setSessions([session, ...sessions.filter((item) => item.id !== session.id)]);
      setActiveSession(session);
      setNewSessionTopic("");
      showSuccess(t("sessionCreated"));
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    } finally {
      setCreatingSession(false);
    }
  };

  const handleOpenSession = async (session: CoachSession) => {
    try {
      const res = await apiFetch(`/api/ai/coach/session/${session.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load session");
      setActiveSession(data.session || data);
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    }
  };

  const handleSendSessionMessage = async () => {
    if (!activeSession || !sessionMessage.trim() || sendingMessage) return;
    setSendingMessage(true);
    try {
      const res = await apiFetch(`/api/ai/coach/session/${activeSession.id}/message`, {
        method: "POST",
        body: JSON.stringify({ content: sessionMessage }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send message");
      const nextMessages = [
        ...(activeSession.messages || []),
        { id: data.message?.id || crypto.randomUUID(), role: "user", content: sessionMessage, createdAt: new Date().toISOString() },
        ...(data.response ? [{ id: crypto.randomUUID(), role: "assistant", content: String(data.response), createdAt: new Date().toISOString() }] : []),
      ];
      setActiveSession(data.session || {
        ...activeSession,
        messages: nextMessages,
      });
      setSessionMessage("");
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    } finally {
      setSendingMessage(false);
    }
  };

  const handleCloseSession = () => setActiveSession(null);

  const handleArchiveSession = async (sessionId: string) => {
    try {
      const res = await apiFetch(`/api/ai/coach/session/${sessionId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "archived" }),
      });
      if (!res.ok) throw new Error("Failed to archive");
      setSessions(sessions.map(s => s.id === sessionId ? { ...s, status: "archived" } : s));
      if (activeSession?.id === sessionId) setActiveSession(null);
      showSuccess(t("sessionArchived"));
    } catch (err) {
      showError(err instanceof Error ? err.message : t("error"));
    }
  };

  // Render functions for each tab
  const renderDashboard = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <FeatureCard
          icon={<Star className="w-6 h-6 text-amber-500" />}
          title={t("profileCoach")}
          description={t("profileCoachDesc")}
          onClick={() => setActiveTab("profile")}
          loading={analyzingProfile}
        >
          <button className="w-full btn-primary" onClick={(e) => { e.stopPropagation(); void handleAnalyzeProfile(); }} disabled={analyzingProfile}>
            {analyzingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : t("analyzeNow")}
          </button>
        </FeatureCard>
        <FeatureCard
          icon={<MessageSquare className="w-6 h-6 text-blue-500" />}
          title={t("chatHelper")}
          description={t("chatHelperDesc")}
          onClick={() => setActiveTab("chat")}
          loading={gettingConversationHelp}
        >
          <button className="w-full btn-primary" onClick={(e) => { e.stopPropagation(); if (selectedMatchId) void handleGetConversationHelp(); else setActiveTab("chat"); }} disabled={gettingConversationHelp}>
            {gettingConversationHelp ? <Loader2 className="w-4 h-4 animate-spin" /> : selectedMatchId ? t("getHelp") : t("chatHelper")}
          </button>
        </FeatureCard>
        <FeatureCard
          icon={<Calendar className="w-6 h-6 text-pink-500" />}
          title={t("datePlanner")}
          description={t("datePlannerDesc")}
          onClick={() => setActiveTab("dates")}
          loading={planningDate}
        >
          <button className="w-full btn-primary" onClick={(e) => { e.stopPropagation(); if (datePlanMatchId) void handlePlanDate(); else setActiveTab("dates"); }} disabled={planningDate}>
            {planningDate ? <Loader2 className="w-4 h-4 animate-spin" /> : datePlanMatchId ? t("planDate") : t("datePlanner")}
          </button>
        </FeatureCard>
        <FeatureCard
          icon={<Heart className="w-6 h-6 text-red-500" />}
          title={t("relationshipAdvice")}
          description={t("relationshipAdviceDesc")}
          onClick={() => setActiveTab("advice")}
          loading={gettingAdvice}
        >
          <button className="w-full btn-primary" onClick={(e) => { e.stopPropagation(); if (adviceMatchId) void handleGetAdvice(); else setActiveTab("advice"); }} disabled={gettingAdvice}>
            {gettingAdvice ? <Loader2 className="w-4 h-4 animate-spin" /> : adviceMatchId ? t("getAdvice") : t("relationshipAdvice")}
          </button>
        </FeatureCard>
        <FeatureCard
          icon={<BookOpen className="w-6 h-6 text-purple-500" />}
          title={t("coachingSessions")}
          description={t("coachingSessionsDesc")}
          onClick={() => setActiveTab("sessions")}
          loading={loadingSessions}
        >
          <button className="w-full btn-primary" onClick={(e) => { e.stopPropagation(); setActiveTab("sessions"); void fetchSessions(); }} disabled={loadingSessions}>
            {loadingSessions ? <Loader2 className="w-4 h-4 animate-spin" /> : t("viewSessions")}
          </button>
        </FeatureCard>
        <FeatureCard
          icon={<TrendingUp className="w-6 h-6 text-green-500" />}
          title={t("trackProgress")}
          description={t("trackProgressDesc")}
          onClick={() => setActiveTab("profile")}
        >
          <span className="text-sm text-green-600 font-medium">{profileAnalysis ? `${profileAnalysis.score}/100` : t("notAnalyzed")}</span>
        </FeatureCard>
      </div>

      {profileAnalysis && (
        <div className="bg-gradient-to-r from-primary/10 to-purple-500/10 rounded-2xl p-6 border border-primary/20">
          <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
            <TrendingUp className="w-5 h-5" />
            {t("yourProfileScore")}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <StatCard label={t("overallScore")} value={`${profileAnalysis.score}/100`} icon={<Target className="w-5 h-5" />} color="primary" />
            <StatCard label={t("completeness")} value={`${profileAnalysis.completeness}%`} icon={<Check className="w-5 h-5" />} color="green" />
            <StatCard label={t("strengths")} value={profileAnalysis.strengths.length} icon={<Star className="w-5 h-5" />} color="amber" />
            <StatCard label={t("improvements")} value={profileAnalysis.improvements.length} icon={<Lightbulb className="w-5 h-5" />} color="blue" />
          </div>
        </div>
      )}

      {insights.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold flex items-center gap-2 text-gray-900">
              <Lightbulb className="w-4 h-4 text-amber-500" />
              {t("trackProgress")}
            </h3>
            {insights.some((item) => !item.is_read) && (
              <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                {insights.filter((item) => !item.is_read).length}
              </span>
            )}
          </div>
          <div className="space-y-2.5">
            {insights.map((insight) => {
              const unread = !insight.is_read;
              return (
                <article
                  key={insight.id}
                  className={`rounded-xl border p-3.5 transition-colors ${unread ? "border-amber-200 bg-amber-50/50" : "border-gray-100 bg-gray-50/60"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-semibold text-gray-900">{insight.title}</h4>
                      <p className="mt-1 text-xs leading-relaxed text-gray-600">{insight.content}</p>
                    </div>
                    {unread && (
                      <button
                        type="button"
                        disabled={markingInsightId === insight.id}
                        onClick={() => void markInsightRead(insight.id)}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-gray-200 bg-white text-gray-600 transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
                        aria-label={tnc("markRead")}
                      >
                        {markingInsightId === insight.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const renderProfileCoach = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">{t("profileCoach")}</h2>
        <button className="btn-primary" onClick={handleAnalyzeProfile} disabled={analyzingProfile}>
          {analyzingProfile ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              {t("analyzing")}
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4 mr-2" />
              {t("reAnalyze")}
            </>
          )}
        </button>
      </div>

      {profileAnalysis && (
        <div className="space-y-6">
          {/* Score Overview */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <ScoreCard
              label={t("overallScore")}
              score={profileAnalysis.score}
              max={100}
              color="primary"
              icon={<Target className="w-6 h-6" />}
            />
            <ScoreCard
              label={t("completeness")}
              score={profileAnalysis.completeness}
              max={100}
              color="green"
              icon={<Check className="w-6 h-6" />}
            />
            <ScoreCard
              label={t("bioQuality")}
              score={profileAnalysis.bioAnalysis.score}
              max={100}
              color="blue"
              icon={<BookOpen className="w-6 h-6" />}
            />
          </div>

          {/* Strengths & Improvements */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SectionCard title={t("strengths")} icon={<Star className="w-5 h-5 text-amber-500" />}>
              <ul className="space-y-2">
                {profileAnalysis.strengths.map((s, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm text-green-700 bg-green-50 px-3 py-2 rounded-lg">
                    <Check className="w-4 h-4" />
                    {s}
                  </li>
                ))}
                {profileAnalysis.strengths.length === 0 && (
                  <li className="text-sm text-gray-500 text-center py-4">{t("noStrengthsYet")}</li>
                )}
              </ul>
            </SectionCard>
            <SectionCard title={t("areasToImprove")} icon={<Lightbulb className="w-5 h-5 text-blue-500" />}>
              <ul className="space-y-2">
                {profileAnalysis.improvements.map((s, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm text-blue-700 bg-blue-50 px-3 py-2 rounded-lg">
                    <ArrowRight className="w-4 h-4" />
                    {s}
                  </li>
                ))}
                {profileAnalysis.improvements.length === 0 && (
                  <li className="text-sm text-gray-500 text-center py-4">{t("noImprovements")}</li>
                )}
              </ul>
            </SectionCard>
          </div>

          {/* Photo Analysis */}
          {profileAnalysis.photoAnalysis.length > 0 && (
            <SectionCard title={t("photoAnalysis")} icon={<Camera className="w-5 h-5 text-purple-500" />}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {profileAnalysis.photoAnalysis.map((photo, i) => (
                  <div key={i} className="bg-white rounded-xl p-4 border border-gray-100">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-medium text-sm">{t("photo")} {i + 1}</span>
                      <ScoreBadge score={photo.score} />
                    </div>
                    <ul className="space-y-1 text-xs text-gray-600">
                      {photo.feedback.map((f, j) => (
                        <li key={j} className="flex items-center gap-1"><Check className="w-3 h-3 text-green-500" /> {f}</li>
                      ))}
                    </ul>
                    <div className="mt-3 pt-3 border-t">
                      <p className="text-xs font-medium text-purple-600 mb-1">{t("suggestions")}</p>
                      <ul className="space-y-1 text-xs text-gray-600">
                        {photo.suggestions.map((s, j) => (
                          <li key={j} className="flex items-center gap-1"><Lightbulb className="w-3 h-3 text-amber-500" /> {s}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {/* Bio Analysis */}
          <SectionCard title={t("bioAnalysis")} icon={<BookOpen className="w-5 h-5 text-blue-500" />}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <p className="text-sm text-gray-500">{t("wordCount")}</p>
                <p className="text-2xl font-bold">{profileAnalysis.bioAnalysis.wordCount}</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">{t("sentiment")}</p>
                <p className="text-2xl font-bold capitalize">{profileAnalysis.bioAnalysis.sentiment}</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">{t("keywords")}</p>
                <div className="flex flex-wrap gap-1">
                  {profileAnalysis.bioAnalysis.keywords.map((k, i) => (
                    <span key={i} className="px-2 py-1 bg-blue-50 text-blue-700 text-xs rounded-full">{k}</span>
                  ))}
                </div>
              </div>
            </div>
            {profileAnalysis.bioAnalysis.missingElements.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-medium text-orange-600 mb-2">{t("missingElements")}</p>
                <ul className="space-y-1">
                  {profileAnalysis.bioAnalysis.missingElements.map((m, i) => (
                    <li key={i} className="text-sm text-orange-700 bg-orange-50 px-3 py-2 rounded-lg flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4" />
                      {m}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </SectionCard>

          {/* Recommendations */}
          {profileAnalysis.recommendations.length > 0 && (
            <SectionCard title={t("recommendations")} icon={<Lightbulb className="w-5 h-5 text-amber-500" />}>
              <div className="space-y-3">
                {profileAnalysis.recommendations.map((rec, i) => (
                  <RecommendationCard key={i} recommendation={rec} />
                ))}
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {!profileAnalysis && !analyzingProfile && (
        <EmptyState
          icon={<Star className="w-12 h-12 text-gray-300" />}
          title={t("noAnalysisYet")}
          description={t("noAnalysisDesc")}
          actionLabel={t("analyzeNow")}
          onAction={handleAnalyzeProfile}
        />
      )}
    </div>
  );

  const renderChatHelper = () => (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h2 className="text-xl font-bold">{t("chatHelper")}</h2>
        <div className="flex gap-2">
          <select
            value={conversationStage}
            onChange={e => setConversationStage(e.target.value)}
            className="select-input"
          >
            {STAGE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Match Selector & Controls */}
        <div className="lg:col-span-1 space-y-4">
          <SectionCard title={t("selectMatch")} icon={<Users className="w-5 h-5" />}>
            <select
              value={selectedMatchId}
              onChange={e => setSelectedMatchId(e.target.value)}
              className="w-full select-input mb-3"
            >
              <option value="">{t("chooseMatch")}</option>
              {matches.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name} {m.avatar && "📷"}
                </option>
              ))}
            </select>
            {matches.length === 0 && (
              <p className="text-sm text-gray-500 text-center py-4">{t("noMatchesYet")}</p>
            )}
          </SectionCard>

          <SectionCard title={t("conversationStage")} icon={<MessageSquare className="w-5 h-5" />}>
            <div className="space-y-2">
              {STAGE_OPTIONS.map(opt => (
                <label key={opt.value} className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all ${
                  conversationStage === opt.value
                    ? "bg-primary/10 border border-primary/30"
                    : "bg-gray-50 border border-transparent hover:bg-gray-100"
                }`}>
                  <input
                    type="radio"
                    name="stage"
                    value={opt.value}
                    checked={conversationStage === opt.value}
                    onChange={_e => setConversationStage(opt.value)}
                    className="radio-input"
                  />
                  <div>
                    <p className="font-medium text-sm">{opt.label}</p>
                    <p className="text-xs text-gray-500">{opt.description}</p>
                  </div>
                </label>
              ))}
            </div>
          </SectionCard>

          <button
            className="w-full btn-primary py-3"
            onClick={handleGetConversationHelp}
            disabled={gettingConversationHelp || !selectedMatchId}
          >
            {gettingConversationHelp ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                {t("gettingHelp")}
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 mr-2" />
                {t("getSuggestions")}
              </>
            )}
          </button>
        </div>

        {/* Suggestions */}
        <div className="lg:col-span-2 space-y-4">
          {conversationSuggestions.length > 0 && (
            <SectionCard title={t("suggestedMessages")} icon={<Sparkles className="w-5 h-5 text-primary" />}>
              <div className="space-y-3">
                {conversationSuggestions.map((sug, i) => (
                  <SuggestionCard key={i} suggestion={sug} onCopy={() => copySuggestion(sug.text)} />
                ))}
              </div>
            </SectionCard>
          )}

          {coachingTips.length > 0 && (
            <SectionCard title={t("coachingTips")} icon={<Lightbulb className="w-5 h-5 text-amber-500" />}>
              <ul className="space-y-2">
                {coachingTips.map((tip, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                    <span className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-500">→</span>
                    {tip}
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          {redFlags.length > 0 && (
            <SectionCard title={t("redFlags")} icon={<Flag className="w-5 h-5 text-red-500" />}>
              <ul className="space-y-2">
                {redFlags.map((flag, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-red-700 bg-red-50 px-3 py-2 rounded-lg">
                    <Flag className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    {flag}
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          {!conversationSuggestions.length && !coachingTips.length && !redFlags.length && !gettingConversationHelp && (
            <EmptyState
              icon={<MessageSquare className="w-12 h-12 text-gray-300" />}
              title={t("noSuggestionsYet")}
              description={t("noSuggestionsDesc")}
            />
          )}
        </div>
      </div>
    </div>
  );

  const renderDatePlanner = () => (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h2 className="text-xl font-bold">{t("datePlanner")}</h2>
        <button className="btn-primary" onClick={handlePlanDate} disabled={planningDate || !datePlanMatchId}>
          {planningDate ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              {t("planning")}
            </>
          ) : (
            <>
              <Calendar className="w-4 h-4 mr-2" />
              {t("planDate")}
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Preferences */}
        <div className="lg:col-span-1 space-y-4">
          <SectionCard title={t("selectMatch")} icon={<Users className="w-5 h-5" />}>
            <select
              value={datePlanMatchId}
              onChange={e => setDatePlanMatchId(e.target.value)}
              className="w-full select-input"
            >
              <option value="">{t("chooseMatch")}</option>
              {matches.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </SectionCard>

          <SectionCard title={t("dateVibe")} icon={<Palette className="w-5 h-5" />}>
            <div className="grid grid-cols-2 gap-2">
              {VIBE_OPTIONS.map(opt => (
                <label key={opt.value} className={`p-3 rounded-lg text-center cursor-pointer transition-all ${
                  dateVibe === opt.value
                    ? "bg-primary/10 border border-primary/30"
                    : "bg-gray-50 border border-transparent hover:bg-gray-100"
                }`}>
                  <input
                    type="radio"
                    name="vibe"
                    value={opt.value}
                    checked={dateVibe === opt.value}
                    onChange={_e => setDateVibe(opt.value)}
                    className="sr-only"
                  />
                  <div className="flex flex-col items-center gap-1">
                    <div className="text-primary">{opt.icon}</div>
                    <span className="text-sm font-medium">{opt.label}</span>
                  </div>
                </label>
              ))}
            </div>
          </SectionCard>

          <SectionCard title={t("budget")} icon={<DollarSign className="w-5 h-5" />}>
            <div className="space-y-2">
              {BUDGET_OPTIONS.map(opt => (
                <label key={opt.value} className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-all ${
                  dateBudget === opt.value
                    ? "bg-primary/10 border border-primary/30"
                    : "bg-gray-50 border border-transparent hover:bg-gray-100"
                }`}>
                  <input
                    type="radio"
                    name="budget"
                    value={opt.value}
                    checked={dateBudget === opt.value}
                    onChange={_e => setDateBudget(opt.value)}
                    className="radio-input"
                  />
                  <div className="flex items-center gap-2">
                    {opt.icon}
                    <span className="font-medium">{opt.label}</span>
                  </div>
                </label>
              ))}
            </div>
          </SectionCard>

          <SectionCard title={t("additionalDetails")} icon={<MapPin className="w-5 h-5" />}>
            <div className="space-y-3">
              <div>
                <label className="label-input">{t("location")}</label>
                <input
                  type="text"
                  value={dateLocation}
                  onChange={e => setDateLocation(e.target.value)}
                  placeholder={t("locationPlaceholder")}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-input">{t("duration")} ({t("minutes")})</label>
                <input
                  type="number"
                  value={dateDuration}
                  onChange={e => setDateDuration(Number(e.target.value))}
                  min={30}
                  max={480}
                  step={30}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-input">{t("sharedInterests")}</label>
                <input
                  type="text"
                  value={dateInterests}
                  onChange={e => setDateInterests(e.target.value)}
                  placeholder={t("interestsPlaceholder")}
                  className="input-field"
                />
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Date Plans */}
        <div className="lg:col-span-2 space-y-4">
          {datePlans.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-lg font-bold">{t("suggestedPlans")}</h3>
              {datePlans.map((plan, i) => (
                <DatePlanCard key={i} plan={plan} index={i} />
              ))}
            </div>
          )}

          {dateConversationStarters.length > 0 && (
            <SectionCard title={t("conversationStarters")} icon={<MessageSquare className="w-5 h-5" />}>
              <ul className="space-y-2">
                {dateConversationStarters.map((starter, i) => (
                  <li key={i} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                    <span className="w-6 h-6 flex-shrink-0 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center">{i + 1}</span>
                    <span className="text-sm text-gray-700">{starter}</span>
                    <button
                      onClick={() => copySuggestion(starter)}
                      className="ml-auto p-1 text-gray-400 hover:text-primary transition-colors"
                      aria-label={t("copy")}
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          {!datePlans.length && !planningDate && (
            <EmptyState
              icon={<Calendar className="w-12 h-12 text-gray-300" />}
              title={t("noPlansYet")}
              description={t("noPlansDesc")}
            />
          )}
        </div>
      </div>
    </div>
  );

  const renderRelationshipAdvice = () => (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h2 className="text-xl font-bold">{t("relationshipAdvice")}</h2>
        <button className="btn-primary" onClick={handleGetAdvice} disabled={gettingAdvice || !adviceMatchId || !adviceConcern.trim()}>
          {gettingAdvice ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              {t("gettingAdvice")}
            </>
          ) : (
            <>
              <Heart className="w-4 h-4 mr-2" />
              {t("getAdvice")}
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Input Form */}
        <div className="lg:col-span-1 space-y-4">
          <SectionCard title={t("selectMatch")} icon={<Users className="w-5 h-5" />}>
            <select
              value={adviceMatchId}
              onChange={e => setAdviceMatchId(e.target.value)}
              className="w-full select-input"
            >
              <option value="">{t("chooseMatch")}</option>
              {matches.map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </SectionCard>

          <SectionCard title={t("relationshipStage")} icon={<Heart className="w-5 h-5" />}>
            <select
              value={adviceStage}
              onChange={e => setAdviceStage(e.target.value)}
              className="w-full select-input"
            >
              <option value="matching">{t("stageMatching")}</option>
              <option value="chatting">{t("stageChatting")}</option>
              <option value="dating">{t("stageDating")}</option>
              <option value="exclusive">{t("stageExclusive")}</option>
              <option value="long_term">{t("stageLongTerm")}</option>
            </select>
          </SectionCard>

          <SectionCard title={t("duration")} icon={<Clock className="w-5 h-5" />}>
            <input
              type="text"
              value={adviceDuration}
              onChange={e => setAdviceDuration(e.target.value)}
              placeholder={t("durationPlaceholder")}
              className="w-full input-field"
            />
          </SectionCard>

          <SectionCard title={t("concern")} icon={<MessageSquare className="w-5 h-5" />}>
            <textarea
              value={adviceConcern}
              onChange={e => setAdviceConcern(e.target.value)}
              placeholder={t("concernPlaceholder")}
              rows={4}
              className="w-full input-field"
            />
          </SectionCard>

          <SectionCard title={t("specificIssues")} icon={<Flag className="w-5 h-5" />}>
            <input
              type="text"
              value={adviceIssues}
              onChange={e => setAdviceIssues(e.target.value)}
              placeholder={t("issuesPlaceholder")}
              className="w-full input-field"
            />
            <p className="text-xs text-gray-500">{t("issuesHint")}</p>
          </SectionCard>
        </div>

        {/* Advice Result */}
        <div className="lg:col-span-2 space-y-4">
          {relationshipAdvice && (
            <div className="space-y-6">
              <SectionCard title={t("analysis")} icon={<Brain className="w-5 h-5" />}>
                <p className="text-gray-700">{relationshipAdvice.analysis}</p>
              </SectionCard>

              <SectionCard title={t("advice")} icon={<Lightbulb className="w-5 h-5 text-amber-500" />}>
                <ul className="space-y-2">
                  {relationshipAdvice.advice?.map((a: string, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-gray-700">
                      <span className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-500">→</span>
                      {a}
                    </li>
                  ))}
                </ul>
              </SectionCard>

              {(relationshipAdvice.actionPlan ?? []).length > 0 && (
                <SectionCard title={t("actionPlan")} icon={<Target className="w-5 h-5 text-green-500" />}>
                  <ol className="space-y-3">
                  {(relationshipAdvice.actionPlan ?? []).map((step, i) => (
                      <li key={i} className="flex gap-3 p-3 bg-green-50 rounded-lg">
                        <span className="w-6 h-6 flex-shrink-0 rounded-full bg-green-500 text-white text-xs font-bold flex items-center justify-center">{step.step}</span>
                        <div>
                          <p className="font-medium text-gray-800">{step.action}</p>
                          <p className="text-sm text-green-700">{step.timeframe}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </SectionCard>
              )}

              {(relationshipAdvice.resources ?? []).length > 0 && (
                <SectionCard title={t("resources")} icon={<BookOpen className="w-5 h-5 text-blue-500" />}>
                  <ul className="space-y-2">
                    {(relationshipAdvice.resources ?? []).map((r, i) => (
                      <li key={i} className="flex items-center gap-3 p-3 bg-blue-50 rounded-lg">
                        {r.type === "video" && <Mic className="w-5 h-5 text-blue-500" />}
                        {r.type === "article" && <BookOpen className="w-5 h-5 text-blue-500" />}
                        {r.type === "exercise" && <Target className="w-5 h-5 text-blue-500" />}
                        <div className="flex-1">
                          <p className="font-medium text-gray-800">{r.title}</p>
                          <p className="text-xs text-blue-600 capitalize">{r.type}</p>
                        </div>
                        {r.url && (
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline text-sm">
                            {t("view")} <ArrowRight className="w-3 h-3 inline" />
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </SectionCard>
              )}

              {(relationshipAdvice.followUpQuestions ?? []).length > 0 && (
                <SectionCard title={t("reflectionQuestions")} icon={<Heart className="w-5 h-5 text-red-500" />}>
                  <ul className="space-y-2">
                    {(relationshipAdvice.followUpQuestions ?? []).map((q: string, i: number) => (
                      <li key={i} className="flex items-start gap-2 text-gray-700">
                        <span className="w-5 h-5 flex-shrink-0 mt-0.5 text-red-500">♥</span>
                        {q}
                      </li>
                    ))}
                  </ul>
                </SectionCard>
              )}
            </div>
          )}

          {!relationshipAdvice && !gettingAdvice && (
            <EmptyState
              icon={<Heart className="w-12 h-12 text-gray-300" />}
              title={t("noAdviceYet")}
              description={t("noAdviceDesc")}
            />
          )}
        </div>
      </div>
    </div>
  );

  const renderSessions = () => (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h2 className="text-xl font-bold">{t("coachingSessions")}</h2>
        <button
          className="btn-primary"
          onClick={() => {
            setNewSessionTopic("");
            setShowNewSessionModal(true);
          }}
        >
          <Plus className="w-4 h-4 mr-2" />
          {t("newSession")}
        </button>
      </div>

      {sessions.length > 0 ? (
        <div className="space-y-3">
          {sessions.map(session => (
            <SessionCard
              key={session.id}
              session={session}
              onClick={() => handleOpenSession(session)}
              onArchive={() => handleArchiveSession(session.id)}
              isActive={activeSession?.id === session.id}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<BookOpen className="w-12 h-12 text-gray-300" />}
          title={t("noSessionsYet")}
          description={t("noSessionsDesc")}
          actionLabel={t("newSession")}
          onAction={() => setShowNewSessionModal(true)}
        />
      )}

      {/* Active Session Modal */}
      {activeSession && (
        <SessionModal
          session={activeSession}
          onClose={handleCloseSession}
          onSendMessage={handleSendSessionMessage}
          message={sessionMessage}
          setMessage={setSessionMessage}
          sending={sendingMessage}
        />
      )}

      {/* New Session Modal */}
      {showNewSessionModal && (
        <NewSessionModal
          onClose={() => setShowNewSessionModal(false)}
          onCreate={handleCreateSession}
          topic={newSessionTopic}
          setTopic={setNewSessionTopic}
          creating={creatingSession}
        />
      )}
    </div>
  );

  const [showNewSessionModal, setShowNewSessionModal] = useState(false);

  // Main render
  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-2">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Sparkles className="w-7 h-7 text-primary" />
            {t("aiDatingCoach")}
          </h1>
          <p className="text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-green-500" />
          <span className="text-sm text-green-600 font-medium">{t("aiPowered")}</span>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div className="fixed left-4 right-4 top-20 z-[120] flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700 shadow-lg animate-in slide-in-from-top-2 sm:left-auto sm:max-w-sm">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span className="min-w-0 flex-1 text-sm">{error}</span>
          <button onClick={() => setError(null)} className="ml-2 shrink-0 text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}
      {success && (
        <div className="fixed left-4 right-4 top-20 z-[120] flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-green-700 shadow-lg animate-in slide-in-from-top-2 sm:left-auto sm:max-w-sm">
          <Check className="w-5 h-5 shrink-0" />
          <span className="min-w-0 flex-1 text-sm">{success}</span>
          <button onClick={() => setSuccess(null)} className="ml-2 shrink-0 text-green-500 hover:text-green-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-gray-200 overflow-x-auto">
        <nav className="flex gap-1 min-w-max" role="tablist">
          {TAB_CONFIG.map(tab => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium rounded-t-lg transition-all whitespace-nowrap ${
                activeTab === tab.id
                  ? "bg-primary text-white border-b-2 border-primary"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <div className="animate-in fade-in duration-200">
        {activeTab === "dashboard" && renderDashboard()}
        {activeTab === "profile" && renderProfileCoach()}
        {activeTab === "chat" && renderChatHelper()}
        {activeTab === "dates" && renderDatePlanner()}
        {activeTab === "advice" && renderRelationshipAdvice()}
        {activeTab === "sessions" && renderSessions()}
      </div>
    </div>
  );
}

// ==================== UI COMPONENTS ====================

function FeatureCard({ icon, title, description, children, loading: _loading, onClick }: { icon: React.ReactNode; title: string; description: string; children: React.ReactNode; loading?: boolean; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-2xl p-5 border border-gray-100 hover:border-primary/30 hover:shadow-lg transition-all${onClick ? " cursor-pointer" : ""}`}
    >
      <div className="flex items-start gap-3 mb-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">{icon}</div>
        <div>
          <h3 className="font-bold text-gray-900">{title}</h3>
          <p className="text-sm text-gray-500 mt-0.5">{description}</p>
        </div>
      </div>
      <div>{children}</div>
    </div>
  );
}

function StatCard({ label, value, icon, color }: { label: string; value: string | number; icon: React.ReactNode; color: string }) {
  const colors = {
    primary: "bg-primary/10 text-primary",
    green: "bg-green-50 text-green-600",
    amber: "bg-amber-50 text-amber-600",
    blue: "bg-blue-50 text-blue-600",
  };
  return (
    <div className="bg-white rounded-xl p-4 border border-gray-100">
      <div className="flex items-center gap-2 mb-2">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${colors[color as keyof typeof colors] || colors.primary}`}>{icon}</div>
        <span className="text-xs font-medium text-gray-500">{label}</span>
      </div>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function ScoreCard({ label, score, max, color, icon }: { label: string; score: number; max: number; color: string; icon: React.ReactNode }) {
  const percentage = Math.round((score / max) * 100);
  const colors = {
    primary: { badge: "bg-primary/10 text-primary", stroke: "#171924" },
    green: { badge: "bg-emerald-50 text-emerald-600", stroke: "#10b981" },
    blue: { badge: "bg-blue-50 text-blue-600", stroke: "#3b82f6" },
    amber: { badge: "bg-amber-50 text-amber-600", stroke: "#f59e0b" },
  };
  const palette = colors[color as keyof typeof colors] || colors.primary;
  return (
    <div className="bg-white rounded-xl p-5 border border-gray-100">
      <div className="flex items-center gap-2 mb-3">
        <div className={`w-8 h-8 rounded-lg ${palette.badge} flex items-center justify-center`}>{icon}</div>
        <span className="text-sm font-medium text-gray-500">{label}</span>
      </div>
      <div className="relative h-24">
        <svg viewBox="0 0 100 100" className="w-full h-full transform -rotate-90">
          <circle
            cx="50"
            cy="50"
            r="40"
            stroke="#e5e7eb"
            strokeWidth="6"
            fill="none"
          />
          <circle
            cx="50"
            cy="50"
            r="40"
            stroke={palette.stroke}
            strokeWidth="6"
            fill="none"
            strokeDasharray={251.2}
            strokeDashoffset={251.2 - (251.2 * percentage) / 100}
            strokeLinecap="round"
            className="transition-all duration-1000"
            style={{ filter: `drop-shadow(0 2px 4px ${palette.stroke}40)` }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-3xl font-bold text-gray-900">{percentage}%</span>
        </div>
      </div>
    </div>
  );
}

function ScoreBadge({ score }: { score: number }) {
  const color = score >= 80 ? "green" : score >= 60 ? "amber" : "red";
  return (
    <span className={`px-2 py-1 rounded-full text-xs font-bold ${color === "green" ? "bg-green-100 text-green-700" : color === "amber" ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
      {score}/100
    </span>
  );
}

function SectionCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl p-5 border border-gray-100">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">{icon}</div>
        <h3 className="font-bold text-gray-900">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function SuggestionCard({ suggestion, onCopy }: { suggestion: ConversationSuggestion; onCopy: () => void }) {
  const typeColors = {
    question: "bg-blue-50 text-blue-700",
    compliment: "bg-pink-50 text-pink-700",
    shared_interest: "bg-green-50 text-green-700",
    playful: "bg-purple-50 text-purple-700",
    deep: "bg-indigo-50 text-indigo-700",
    date_proposal: "bg-red-50 text-red-700",
  };
  const typeLabels = {
    question: "Question",
    compliment: "Compliment",
    shared_interest: "Shared Interest",
    playful: "Playful",
    deep: "Deep",
    date_proposal: "Date Proposal",
  };
  return (
    <div className="bg-white rounded-xl p-4 border border-gray-100 hover:border-primary/30 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <p className="text-gray-800 mb-2">&quot;{suggestion.text}&quot;</p>
          <div className="flex items-center gap-2 text-xs">
            <span className={`px-2 py-1 rounded-full ${typeColors[suggestion.type]}`}>
              {typeLabels[suggestion.type]}
            </span>
            <span className="text-gray-500">{Math.round(suggestion.confidence * 100)}% confidence</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onCopy} className="p-2 text-gray-400 hover:text-primary hover:bg-gray-100 rounded-lg transition-colors" aria-label="Copy">
            <Copy className="w-4 h-4" />
          </button>
        </div>
      </div>
      <p className="mt-2 text-xs text-gray-500">{suggestion.reasoning}</p>
    </div>
  );
}

function RecommendationCard({ recommendation }: { recommendation: Recommendation }) {
  const priorityColors = {
    high: "bg-red-50 border-red-200 text-red-700",
    medium: "bg-amber-50 border-amber-200 text-amber-700",
    low: "bg-blue-50 border-blue-200 text-blue-700",
  };
  const typeIcons = {
    photo: <Camera className="w-4 h-4" />,
    bio: <BookOpen className="w-4 h-4" />,
    prompt: <MessageSquare className="w-4 h-4" />,
    setting: <Shield className="w-4 h-4" />,
    activity: <Zap className="w-4 h-4" />,
  };
  return (
    <div className={`border rounded-xl p-4 ${priorityColors[recommendation.priority]}`}>
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">{typeIcons[recommendation.type]}</div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <h4 className="font-bold">{recommendation.title}</h4>
            <span className={`px-2 py-0.5 rounded text-xs font-medium ${priorityColors[recommendation.priority]}`}>
              {recommendation.priority}
            </span>
          </div>
          <p className="text-sm mb-2">{recommendation.description}</p>
          <ul className="space-y-1 text-sm">
            {recommendation.actionItems.map((item, i) => (
              <li key={i} className="flex items-center gap-2">
                <ArrowRight className="w-3 h-3 flex-shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function DatePlanCard({ plan, index }: { plan: DatePlan; index: number }) {
  const t = useTranslations("aiCoach");
  const vibeIcons = {
    casual: <Coffee className="w-5 h-5" />,
    romantic: <Heart className="w-5 h-5" />,
    adventurous: <Zap className="w-5 h-5" />,
    cultural: <Palette className="w-5 h-5" />,
    active: <Users className="w-5 h-5" />,
  };
  return (
    <div className="bg-white rounded-xl p-5 border border-gray-100 hover:border-primary/30 hover:shadow-md transition-all">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
            {vibeIcons[plan.vibe as keyof typeof vibeIcons] || <Calendar className="w-5 h-5" />}
          </div>
          <div>
            <h4 className="font-bold text-gray-900">{plan.title}</h4>
            <p className="text-sm text-gray-500">{plan.vibe} • {plan.estimatedCost} • {Math.round(plan.duration / 60)}h {plan.duration % 60 > 0 ? `${plan.duration % 60}m` : ""}</p>
          </div>
        </div>
        <span className="px-3 py-1 bg-primary/10 text-primary text-sm font-medium rounded-full">#{index + 1}</span>
      </div>
      <p className="text-gray-600 mb-3">{plan.description}</p>
      <div className="grid grid-cols-2 gap-3 mb-3 text-sm">
        <div className="flex items-center gap-1 text-gray-500"><MapPin className="w-4 h-4" /> {plan.location}</div>
        <div className="flex items-center gap-1 text-gray-500"><Clock className="w-4 h-4" /> {Math.round(plan.duration / 60)}h</div>
      </div>
      <div className="space-y-2 text-sm">
        <details className="group">
          <summary className="flex items-center gap-2 cursor-pointer font-medium text-gray-700">
            <Zap className="w-4 h-4" /> {t("steps")}
            <ChevronRight className="w-4 h-4 text-gray-400 group-open:rotate-90 transition-transform" />
          </summary>
          <ul className="mt-2 ml-6 space-y-1 list-disc text-gray-600">
            {plan.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </details>
        <details className="group">
          <summary className="flex items-center gap-2 cursor-pointer font-medium text-gray-700">
            <Lightbulb className="w-4 h-4" /> {t("tips")}
            <ChevronRight className="w-4 h-4 text-gray-400 group-open:rotate-90 transition-transform" />
          </summary>
          <ul className="mt-2 ml-6 space-y-1 list-disc text-gray-600">
            {plan.tips.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </details>
        <details className="group">
          <summary className="flex items-center gap-2 cursor-pointer font-medium text-gray-700">
            <AlertTriangle className="w-4 h-4" /> {t("backupPlan")}
            <ChevronRight className="w-4 h-4 text-gray-400 group-open:rotate-90 transition-transform" />
          </summary>
          <p className="mt-2 ml-6 text-gray-600">{plan.backupPlan}</p>
        </details>
      </div>
    </div>
  );
}

function SessionCard({ session, onClick, onArchive, isActive }: { session: CoachSession; onClick: () => void; onArchive: () => void; isActive: boolean }) {
  return (
    <div className={`bg-white rounded-xl p-4 border transition-all cursor-pointer ${isActive ? "border-primary/30 bg-primary/5" : "border-gray-100 hover:border-primary/30"}`} onClick={onClick}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
            <Brain className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-medium text-gray-900">{session.topic || (session as unknown as { type?: string }).type || "Coaching Session"}</h4>
            <p className="text-xs text-gray-500">{session.updatedAt ? new Date(session.updatedAt).toLocaleDateString() : ""}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`px-2 py-1 rounded-full text-xs font-medium ${
            session.status === "active" ? "bg-green-100 text-green-700" :
            session.status === "completed" ? "bg-blue-100 text-blue-700" :
            "bg-gray-100 text-gray-700"
          }`}>
            {session.status}
          </span>
          <button
            onClick={e => { e.stopPropagation(); onArchive(); }}
            className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
            aria-label="Archive"
          >
            <Archive className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Archive({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="21 8 21 21 3 21 3 8" />
      <rect x="1" y="3" width="22" height="5" />
      <line x1="10" y1="12" x2="14" y2="12" />
    </svg>
  );
}

function SessionModal({ session, onClose, onSendMessage, message, setMessage, sending }: { session: CoachSession; onClose: () => void; onSendMessage: () => void; message: string; setMessage: (v: string) => void; sending: boolean }) {
  const t = useTranslations("aiCoach");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        <div className="flex items-center justify-between p-4 border-b">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold">{session.topic || (session as unknown as { type?: string }).type || "Coaching Session"}</h3>
              <p className="text-xs text-gray-500">{session.messages?.length || 0} messages</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {session.messages?.map((msg, i) => {
            const rawTime = msg.createdAt || (msg as unknown as { timestamp?: string }).timestamp;
            const d = rawTime ? new Date(rawTime) : null;
            return (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[75%] p-3 rounded-2xl ${msg.role === "user" ? "bg-primary text-white rounded-br-md" : "bg-gray-100 text-gray-900 rounded-bl-md"}`}>
                <p className="text-sm">{msg.content}</p>
                {d && Number.isFinite(d.getTime()) && (
                  <p className={`text-xs mt-1 ${msg.role === "user" ? "text-white/75" : "text-gray-500"}`}>
                    {d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
            </div>
          ); })}
        </div>
        <div className="p-4 border-t">
          <div className="flex gap-2">
            <input
              type="text"
              value={message}
              onChange={e => setMessage(e.target.value)}
              onKeyDown={e => e.key === "Enter" && !sending && onSendMessage()}
              placeholder={t("datingCoachPlaceholder")}
              className="flex-1 input-field"
              disabled={sending}
            />
            <button onClick={onSendMessage} disabled={sending || !message.trim()} className="btn-primary px-6">
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NewSessionModal({ onClose, onCreate, topic, setTopic, creating }: { onClose: () => void; onCreate: () => void; topic: string; setTopic: (v: string) => void; creating: boolean }) {
  const t = useTranslations("aiCoach");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-2xl w-full max-w-md p-6 animate-in zoom-in-95">
        <h3 className="text-lg font-bold mb-4">{t("newCoachingSession")}</h3>
        <p className="text-gray-500 mb-4">{t("newSessionDesc")}</p>
        <input
          type="text"
          value={topic}
          onChange={e => setTopic(e.target.value)}
          placeholder={t("topicPlaceholder")}
          className="w-full input-field mb-4"
          autoFocus
        />
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 btn-secondary">{t("cancel")}</button>
          <button onClick={onCreate} disabled={creating || !topic.trim()} className="flex-1 btn-primary">
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : t("create")}
          </button>
        </div>
      </div>
    </div>
  );
}

function EmptyState({ icon, title, description, actionLabel, onAction }: { icon: React.ReactNode; title: string; description: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="text-center py-12 px-4">
      <div className="mx-auto mb-4 text-gray-300">{icon}</div>
      <h3 className="text-lg font-medium text-gray-900 mb-1">{title}</h3>
      <p className="text-gray-500 mb-6">{description}</p>
      {actionLabel && onAction && (
        <button onClick={onAction} className="btn-primary inline-flex items-center gap-2">
          <Sparkles className="w-4 h-4" />
          {actionLabel}
        </button>
      )}
    </div>
  );
}

// Input components
const inputFieldClass = "w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-900 placeholder-gray-400 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none transition";
const selectInputClass = "w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none transition";
const labelClass = "block text-sm font-medium text-gray-700 mb-1.5";
const btnPrimaryClass = "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-white font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const btnSecondaryClass = "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200 transition-colors";

const _InputField = ({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input className={`${inputFieldClass} ${className}`} {...props} />
);
const _SelectInput = ({ className = "", ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select className={`${selectInputClass} ${className}`} {...props} />
);
const _Label = ({ className = "", ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
  <label className={`${labelClass} ${className}`} {...props} />
);
const _ButtonPrimary = ({ className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button className={`${btnPrimaryClass} ${className}`} {...props} />
);
const _ButtonSecondary = ({ className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button className={`${btnSecondaryClass} ${className}`} {...props} />
);
const _RadioInput = ({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input type="radio" className={`${className} w-4 h-4 text-primary border-gray-300 focus:ring-primary`} {...props} />
);
