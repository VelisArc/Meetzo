"use client";

/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */

import { useState, useEffect } from "react";
import { useRouter, Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import {
  Brain,
  Target,
  MessageSquare,
  Calendar,
  Heart,
  Shield as _Shield,
  TrendingUp,
  Sparkles,
  Star,
  Award as _Award,
  AlertTriangle,
  CheckCircle,
  XCircle as _XCircle,
  HelpCircle,
  Loader2,
  Send,
  Mic,
  X as _X,
  Plus as _Plus,
  History as _History,
  Settings as _Settings,
  User,
  MessageCircle,
  Video as _Video,
  Clock,
  MapPin,
  DollarSign,
  Zap,
  Crown,
  Gem,
  Diamond,
  UserCheck,
  SearchCheck as _SearchCheck,
  HeartHandshake,
  Users,
  CalendarCheck as _CalendarCheck,
  ShieldCheck,
  BadgeCheck as _BadgeCheck,
  ArrowRight,
  ChevronDown,
  ChevronUp as _ChevronUp,
} from "lucide-react";
import { AuthProvider as _AuthProvider, useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { apiFetch } from "@/lib/database";
import {
  getProfileOptimization,
  getConversationAnalysis,
  getDatePlans,
  getDatingStrategy,
  createCoachSession,
  sendCoachMessage,
  getCoachHistory,
  getQuickInsights,
} from "@/lib/aiDatingCoach";
import type {
  ProfileOptimization,
  ConversationAnalysis,
  DatePlan,
  DatingStrategy,
  QuickInsightsResponse,
  QuickInsight,
  ConversationInsight,
  CoachMessage,
} from "@/lib/aiDatingCoach";

const _TIER_COLORS = {
  free: "bg-gray-100 text-gray-700 border-gray-200",
  plus: "bg-blue-100 text-blue-700 border-blue-200",
  premium: "bg-yellow-100 text-yellow-700 border-yellow-200",
  vip: "bg-purple-100 text-purple-700 border-purple-200",
  diamond: "bg-pink-100 text-pink-700 border-pink-200",
};

const _TIER_ICONS = {
  free: User,
  plus: Star,
  premium: Crown,
  vip: Gem,
  diamond: Diamond,
};

export default function CoachClient() {
  const t = useTranslations("coach");
  const router = useRouter();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"insights" | "profile" | "conversations" | "dates" | "strategy" | "chat">("insights");
  const [loading, setLoading] = useState(true);
  const [insights, setInsights] = useState<QuickInsightsResponse | null>(null);
  const [profileOptimization, setProfileOptimization] = useState<ProfileOptimization | null>(null);
  const [strategy, setStrategy] = useState<DatingStrategy | null>(null);
  const [chatSessionId, setChatSessionId] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<CoachMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [conversationAnalysis, setConversationAnalysis] = useState<ConversationAnalysis | null>(null);
  const [datePlans, setDatePlans] = useState<DatePlan[]>([]);
  const [matches, setMatches] = useState<Array<{ id: string; name: string; avatar?: string }>>([]);

  useEffect(() => {
    if (!user) {
      router.push(`/auth?redirect=/coach`);
      return;
    }
    loadData();
  }, [user, router]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [insightsData, profileData, strategyData] = await Promise.all([
        getQuickInsights(),
        getProfileOptimization(),
        getDatingStrategy(),
      ]);
      setInsights(insightsData);
      setProfileOptimization(profileData);
      setStrategy(strategyData);
      
      // Load matches for conversation analysis
      const matchesResponse = await apiFetch(getApiUrl("/api/matches"));
      if (matchesResponse.ok) {
        const matchesData = await matchesResponse.json();
        setMatches(matchesData.matches || []);
      }
    } catch (error) {
      console.error("Failed to load coach data:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeConversation = async (matchId: string) => {
    setSelectedMatchId(matchId);
    setActiveTab("conversations");
    try {
      const analysis = await getConversationAnalysis(matchId);
      setConversationAnalysis(analysis);
    } catch (error) {
      console.error("Failed to analyze conversation:", error);
    }
  };

  const handleGetDatePlans = async (matchId: string) => {
    try {
      const plans = await getDatePlans(matchId);
      setDatePlans(plans);
      setActiveTab("dates");
    } catch (error) {
      console.error("Failed to get date plans:", error);
    }
  };

  const handleCreateChatSession = async () => {
    try {
      const sessionId = await createCoachSession();
      setChatSessionId(sessionId);
      const history = await getCoachHistory(sessionId);
      setChatHistory(history);
      setActiveTab("chat");
    } catch (error) {
      console.error("Failed to create chat session:", error);
    }
  };

  const handleSendMessage = async () => {
    if (!chatInput.trim() || !chatSessionId || chatLoading) return;
    
    const message = chatInput;
    setChatInput("");
    setChatLoading(true);
    
    try {
      const response = await sendCoachMessage(chatSessionId, { role: "user", content: message });
      setChatHistory(prev => [...prev, { role: "user", content: message }, { role: "coach", content: response }]);
    } catch (error) {
      console.error("Failed to send message:", error);
    } finally {
      setChatLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  const tabs = [
    { id: "insights", label: t("tabs.insights"), icon: TrendingUp, badge: insights?.insights.length },
    { id: "profile", label: t("tabs.profile"), icon: UserCheck, badge: profileOptimization?.improvements.filter(i => i.priority === "high").length },
    { id: "conversations", label: t("tabs.conversations"), icon: MessageSquare },
    { id: "dates", label: t("tabs.dates"), icon: Calendar, badge: datePlans.length },
    { id: "strategy", label: t("tabs.strategy"), icon: Target },
    { id: "chat", label: t("tabs.chat"), icon: Brain },
  ];

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col hidden lg:flex">
        <div className="p-4 border-b border-gray-200">
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Brain className="w-6 h-6 text-primary-600" />
            {t("title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  activeTab === tab.id
                    ? "bg-primary-50 text-primary-700 shadow-sm"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                }`}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                <span className="flex-1 text-left">{tab.label}</span>
                {tab.badge && tab.badge > 0 && (
                  <span className="w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-gray-200">
          <div className="bg-primary-50 rounded-xl p-3">
            <p className="text-sm text-primary-700">{t("tip")}</p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-gray-50">
        <div className="p-6 lg:p-8 max-w-4xl mx-auto">
          {activeTab === "insights" && <InsightsTab insights={insights} profileScore={profileOptimization?.score} />}
          {activeTab === "profile" && <ProfileTab optimization={profileOptimization} />}
          {activeTab === "conversations" && <ConversationsTab matches={matches} analysis={conversationAnalysis} selectedMatchId={selectedMatchId} onAnalyze={handleAnalyzeConversation} />}
          {activeTab === "dates" && <DatesTab datePlans={datePlans} matches={matches} onGetPlans={handleGetDatePlans} />}
          {activeTab === "strategy" && <StrategyTab strategy={strategy} />}
          {activeTab === "chat" && <ChatTab sessionId={chatSessionId} history={chatHistory} input={chatInput} onInputChange={setChatInput} onSend={handleSendMessage} loading={chatLoading} onCreateSession={handleCreateChatSession} />}
        </div>
      </main>
    </div>
  );
}

// Insights Tab
function InsightsTab({ insights, profileScore }: { insights: QuickInsightsResponse | null; profileScore?: number }) {
  const t = useTranslations("coach.insights");
  
  if (!insights) return <div className="text-center py-12 text-gray-500">{t("loading")}</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-center">
            <div className="text-3xl font-bold text-primary-600">{profileScore || 0}%</div>
            <div className="text-sm text-gray-500">{t("profileScore")}</div>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title={t("matches")} value={insights.matchCount} icon={Heart} color="red" />
        <StatCard title={t("unreadMessages")} value={insights.unreadCount} icon={MessageCircle} color="blue" />
        <StatCard title={t("profileComplete")} value={`${profileScore || 0}%`} icon={UserCheck} color="green" />
        <StatCard title={t("activeChats")} value={Math.max(0, insights.unreadCount)} icon={MessageSquare} color="purple" />
      </div>

      {/* Insights */}
      {insights.insights.length > 0 ? (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-gray-900">{t("recommendations")}</h3>
          {insights.insights.map((insight, index) => (
            <InsightCard key={index} insight={insight} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={CheckCircle}
          title={t("allGood.title")}
          description={t("allGood.description")}
          action={{ label: t("allGood.action"), href: "/" }}
        />
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <QuickAction icon={UserCheck} label={t("actions.profile")} href="/coach#profile" />
        <QuickAction icon={MessageSquare} label={t("actions.conversations")} href="/coach#conversations" />
        <QuickAction icon={Calendar} label={t("actions.dates")} href="/coach#dates" />
        <QuickAction icon={Target} label={t("actions.strategy")} href="/coach#strategy" />
      </div>
    </div>
  );
}

function StatCard({ title, value, icon: Icon, color }: { title: string; value: number | string; icon: React.ComponentType<{ className?: string }>; color: string }) {
  const colors = {
    red: "bg-red-50 text-red-600 border-red-100",
    blue: "bg-blue-50 text-blue-600 border-blue-100",
    green: "bg-green-50 text-green-600 border-green-100",
    purple: "bg-purple-50 text-purple-600 border-purple-100",
  };
  
  return (
    <div className={`p-4 rounded-xl border ${colors[color as keyof typeof colors]} hover:shadow-md transition-shadow`}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-600">{title}</p>
          <p className="text-2xl font-bold mt-1">{value}</p>
        </div>
        <Icon className="w-8 h-8" />
      </div>
    </div>
  );
}

type InsightCardData = QuickInsight | ConversationInsight;

function InsightCard({ insight }: { insight: InsightCardData }) {
  const priorityColors = {
    high: "bg-red-50 border-red-200 text-red-800",
    medium: "bg-yellow-50 border-yellow-200 text-yellow-800",
    low: "bg-blue-50 border-blue-200 text-blue-800",
  };

  // The dashboard mixes two insight shapes: quick insights carry a priority
  // and a target URL, conversation analysis carries a confidence score and a
  // longer description. Normalize both here instead of duplicating the card.
  const isQuick = "priority" in insight;
  const priority = isQuick
    ? insight.priority
    : insight.confidence >= 0.7
      ? "high"
      : insight.confidence >= 0.4
        ? "medium"
        : "low";
  const message = isQuick ? insight.message : insight.description;
  const actionUrl = isQuick ? insight.actionUrl : "#conversations";
  const type = insight.type;

  return (
    <Link href={actionUrl} className={`block p-4 rounded-xl border hover:shadow-md transition-shadow ${priorityColors[priority]}`}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-white/50 flex items-center justify-center flex-shrink-0">
          {type === "profile" && <UserCheck className="w-5 h-5" />}
          {type === "matches" && <Heart className="w-5 h-5" />}
          {type === "messages" && <MessageCircle className="w-5 h-5" />}
          {type === "conversation" && <MessageSquare className="w-5 h-5" />}
          {(type === "pattern" || type === "opportunity") && <Sparkles className="w-5 h-5" />}
          {(type === "concern" || type === "strength") && <AlertTriangle className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-semibold">{insight.title}</h4>
          <p className="text-sm mt-1 opacity-80">{message}</p>
        </div>
        <ArrowRight className="w-5 h-5 opacity-50 flex-shrink-0" />
      </div>
    </Link>
  );
}

function QuickAction({ icon: Icon, label, href }: { icon: React.ComponentType<{ className?: string }>; label: string; href: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 p-4 rounded-xl border border-gray-200 bg-white hover:border-primary-300 hover:shadow-md transition-all"
    >
      <span className="w-9 h-9 rounded-lg bg-primary-50 text-primary-600 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </span>
      <span className="text-sm font-medium text-gray-800">{label}</span>
    </Link>
  );
}

// Profile Tab
function ProfileTab({ optimization }: { optimization: ProfileOptimization | null }) {
  const t = useTranslations("coach.profile");
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  
  if (!optimization) return <div className="text-center py-12 text-gray-500">{t("loading")}</div>;

  const toggleSection = (key: string) => {
    setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        <div className="text-center">
          <div className="text-4xl font-bold text-primary-600">{optimization.score}%</div>
          <div className="text-sm text-gray-500">{t("completeness")}</div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="bg-gray-100 rounded-full h-3 overflow-hidden">
        <div 
          className="bg-primary-600 h-full rounded-full transition-all duration-500" 
          style={{ width: `${optimization.score}%` }}
        />
      </div>

      {/* Strengths */}
      {optimization.strengths.length > 0 && (
        <SectionCard
          title={t("strengths")}
          icon={CheckCircle}
          iconColor="green"
          expanded={expandedSections.strengths}
          onToggle={() => toggleSection("strengths")}
        >
          <ul className="space-y-2">
            {optimization.strengths.map((strength, i) => (
              <li key={i} className="flex items-center gap-2 text-sm text-gray-600">
                <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                {strength}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {/* Improvements */}
      <SectionCard
        title={t("improvements")}
        icon={Target}
        iconColor="blue"
        badge={optimization.improvements.length}
        expanded={expandedSections.improvements}
        onToggle={() => toggleSection("improvements")}
      >
        <div className="space-y-4">
          {optimization.improvements.map((imp, i) => (
            <ImprovementCard key={i} improvement={imp} />
          ))}
        </div>
      </SectionCard>

      {/* Photo Recommendations */}
      <SectionCard
        title={t("photos")}
        icon={User}
        iconColor="purple"
        expanded={expandedSections.photos}
        onToggle={() => toggleSection("photos")}
      >
        <div className="space-y-4">
          {optimization.photoRecommendations.map((rec, i) => (
            <PhotoRecommendationCard key={i} recommendation={rec} />
          ))}
        </div>
      </SectionCard>

      {/* Bio Suggestions */}
      <SectionCard
        title={t("bio")}
        icon={MessageSquare}
        iconColor="orange"
        expanded={expandedSections.bio}
        onToggle={() => toggleSection("bio")}
      >
        <div className="space-y-2">
          {optimization.bioSuggestions.map((suggestion, i) => (
            <div key={i} className="flex items-start gap-2 p-3 bg-gray-50 rounded-lg">
              <span className="w-5 h-5 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center text-xs font-bold flex-shrink-0">{i + 1}</span>
              <p className="text-sm text-gray-600">{suggestion}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

function SectionCard({ title, icon: Icon, iconColor, badge, expanded, onToggle, children }: { 
  title: string; 
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  badge?: number;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  // Internal collapse state: call sites pass expanded={true} with a no-op
  // onToggle, so the header button previously did nothing. The prop now
  // seeds the initial state and the header toggles it locally.
  const [open, setOpen] = useState(expanded);
  const handleToggle = () => { setOpen((v) => !v); onToggle(); };
  const colors = {
    green: "bg-green-100 text-green-600",
    blue: "bg-blue-100 text-blue-600",
    purple: "bg-purple-100 text-purple-600",
    orange: "bg-orange-100 text-orange-600",
  };
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <button onClick={handleToggle} className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors">
        <Icon className={`w-5 h-5 ${colors[iconColor as keyof typeof colors]}`} />
        <span className="font-semibold text-gray-900">{title}</span>
        {badge !== undefined && (
          <span className="ml-auto px-2 py-0.5 text-xs font-medium bg-gray-100 text-gray-600 rounded-full">{badge}</span>
        )}
        <ChevronDown className={`ml-auto w-4 h-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-4 pb-4 border-t border-gray-100">{children}</div>}
    </div>
  );
}

function ImprovementCard({ improvement }: { improvement: { field: string; currentValue: string | null; suggestedValue: string; priority: string; reason: string; impactScore: number } }) {
  const priorityColors = {
    high: "bg-red-50 border-red-200 text-red-800",
    medium: "bg-yellow-50 border-yellow-200 text-yellow-800",
    low: "bg-blue-50 border-blue-200 text-blue-800",
  };
  
  return (
    <div className={`p-4 rounded-lg border ${priorityColors[improvement.priority as keyof typeof priorityColors]}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900 capitalize">{improvement.field.replace(/_/g, " ")}</span>
            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-white/50">
              {improvement.priority}
            </span>
          </div>
          <p className="text-sm text-gray-600 mt-1">{improvement.reason}</p>
          <div className="mt-2 flex items-center gap-3 text-xs text-gray-500">
            <span>Impact: {improvement.impactScore}/100</span>
            {improvement.currentValue && (
              <span>Current: &quot;{improvement.currentValue.slice(0, 30)}...&quot;</span>
            )}
          </div>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-sm font-medium text-gray-900">→</p>
          <p className="text-sm text-gray-600 mt-1 max-w-xs">{improvement.suggestedValue}</p>
        </div>
      </div>
    </div>
  );
}

function PhotoRecommendationCard({ recommendation }: { recommendation: { slot: number; currentPhotoUrl: string | null; recommendation: string; priority: string; reason: string } }) {
  const priorityColors = {
    high: "bg-red-50 border-red-200",
    medium: "bg-yellow-50 border-yellow-200",
    low: "bg-blue-50 border-blue-200",
  };
  
  return (
    <div className={`p-4 rounded-lg border ${priorityColors[recommendation.priority as keyof typeof priorityColors]}`}>
      <div className="flex items-center gap-3">
        <div className="w-16 h-16 rounded-lg bg-gray-100 flex items-center justify-center overflow-hidden flex-shrink-0">
          {recommendation.currentPhotoUrl ? (
            <img src={recommendation.currentPhotoUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            <User className="w-8 h-8 text-gray-400" />
          )}
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900">Photo Slot {recommendation.slot + 1}</span>
            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-white/50 text-gray-600">
              {recommendation.priority}
            </span>
          </div>
          <p className="text-sm text-gray-600 mt-1">{recommendation.recommendation}</p>
          <p className="text-xs text-gray-500 mt-1">{recommendation.reason}</p>
        </div>
      </div>
    </div>
  );
}

// Conversations Tab
function ConversationsTab({ matches, analysis, selectedMatchId, onAnalyze }: { 
  matches: Array<{ id: string; name: string; avatar?: string }>;
  analysis: ConversationAnalysis | null;
  selectedMatchId: string | null;
  onAnalyze: (matchId: string) => void;
}) {
  const t = useTranslations("coach.conversations");
  
  if (!analysis && !selectedMatchId) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">{t("selectMatch")}</h3>
          {matches.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title={t("noMatches.title")}
              description={t("noMatches.description")}
              action={{ label: t("noMatches.action"), href: "/" }}
            />
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {matches.map(match => (
                <button
                  key={match.id}
                  onClick={() => onAnalyze(match.id)}
                  className="p-3 rounded-lg border border-gray-200 hover:border-primary-300 hover:bg-primary-50 transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden">
                      {match.avatar ? (
                        <img src={match.avatar} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <User className="w-5 h-5 text-gray-400" />
                      )}
                    </div>
                    <span className="text-sm font-medium text-gray-900 truncate">{match.name}</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">{t("analyze")}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
  
  if (!analysis) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("analysisTitle")}</h2>
          <p className="text-gray-500 mt-1">{t("analysisDescription")}</p>
        </div>
        <div className="text-center">
          <div className="text-4xl font-bold text-primary-600">{analysis.overallScore}</div>
          <div className="text-sm text-gray-500">{t("overallScore")}</div>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard label={t("metrics.balance")} value={`${Math.round(analysis.metrics.conversationBalance * 100)}%`} icon={HeartHandshake} />
        <MetricCard label={t("metrics.responseTime")} value={`${analysis.metrics.avgResponseTimeMinutes}min`} icon={Clock} />
        <MetricCard label={t("metrics.questionRatio")} value={`${Math.round(analysis.metrics.questionRatio * 100)}%`} icon={HelpCircle} />
        <MetricCard label={t("metrics.engagement")} value={analysis.metrics.engagementTrend} icon={TrendingUp} />
      </div>

      {/* Insights */}
      <SectionCard
        title={t("insights")}
        icon={Sparkles}
        iconColor="purple"
        badge={analysis.insights.length}
        expanded={true}
        onToggle={() => {}}
      >
        <div className="space-y-3">
          {analysis.insights.map((insight, i) => (
            <InsightCard key={i} insight={insight} />
          ))}
        </div>
      </SectionCard>

      {/* Suggestions */}
      <SectionCard
        title={t("suggestions")}
        icon={Target}
        iconColor="blue"
        badge={analysis.suggestions.length}
        expanded={true}
        onToggle={() => {}}
      >
        <div className="space-y-3">
          {analysis.suggestions.map((suggestion, i) => (
            <SuggestionCard key={i} suggestion={suggestion} />
          ))}
        </div>
      </SectionCard>

      {/* Red Flags */}
      {analysis.redFlags.length > 0 && (
        <SectionCard
          title={t("redFlags")}
          icon={AlertTriangle}
          iconColor="red"
          badge={analysis.redFlags.length}
          expanded={true}
          onToggle={() => {}}
        >
          <div className="space-y-3">
            {analysis.redFlags.map((flag, i) => (
              <FlagCard key={i} flag={flag} type="red" />
            ))}
          </div>
        </SectionCard>
      )}

      {/* Green Flags */}
      {analysis.greenFlags.length > 0 && (
        <SectionCard
          title={t("greenFlags")}
          icon={CheckCircle}
          iconColor="green"
          badge={analysis.greenFlags.length}
          expanded={true}
          onToggle={() => {}}
        >
          <div className="space-y-3">
            {analysis.greenFlags.map((flag, i) => (
              <FlagCard key={i} flag={flag} type="green" />
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}

function MetricCard({ label, value, icon: Icon }: { label: string; value: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <div className="flex items-center gap-2 text-gray-500 text-sm mb-1">
        <Icon className="w-4 h-4" />
        <span>{label}</span>
      </div>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function SuggestionCard({ suggestion }: { suggestion: { type: string; suggestion: string; reasoning: string; priority: number } }) {
  const typeIcons = {
    topic: MapPin,
    question: HelpCircle,
    approach: Target,
    timing: Clock,
  };
  const Icon = typeIcons[suggestion.type as keyof typeof typeIcons] || Target;
  
  return (
    <div className="p-3 bg-blue-50 rounded-lg border border-blue-100">
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
        <div className="flex-1">
          <p className="font-medium text-gray-900">{suggestion.suggestion}</p>
          <p className="text-sm text-gray-500 mt-1">{suggestion.reasoning}</p>
        </div>
        <span className="px-2 py-0.5 text-xs font-medium bg-blue-100 text-blue-700 rounded-full">{suggestion.priority}/10</span>
      </div>
    </div>
  );
}

function FlagCard({ flag, type }: { flag: { type: string; severity?: string; description: string; evidence: string[] }; type: "red" | "green" }) {
  return (
    <div className={`p-3 rounded-lg border ${type === "red" ? "bg-red-50 border-red-200" : "bg-green-50 border-green-200"}`}>
      <div className="flex items-start gap-3">
        {type === "red" ? <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" /> : <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />}
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900 capitalize">{flag.type.replace(/_/g, " ")}</span>
            {flag.severity && (
              <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${type === "red" ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                {flag.severity}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-600 mt-1">{flag.description}</p>
          {flag.evidence.length > 0 && (
            <div className="mt-2 space-y-1">
              {flag.evidence.map((evidence, i) => (
                <p key={i} className="text-xs text-gray-500">• {evidence}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Dates Tab
function DatesTab({ datePlans, matches, onGetPlans }: { 
  datePlans: DatePlan[];
  matches: Array<{ id: string; name: string; avatar?: string }>;
  onGetPlans: (matchId: string) => void;
}) {
  const t = useTranslations("coach.dates");
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  
  const categoryIcons = {
    food: DollarSign,
    activity: Zap,
    culture: Users,
    outdoor: MapPin,
    relaxed: Heart,
    adventure: Crown,
  };
  
  const costColors = {
    free: "bg-green-100 text-green-700",
    low: "bg-blue-100 text-blue-700",
    medium: "bg-yellow-100 text-yellow-700",
    high: "bg-red-100 text-red-700",
  };

  if (!selectedMatchId) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
          <p className="text-gray-500 mt-1">{t("description")}</p>
        </div>
        
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">{t("selectMatch")}</h3>
          {matches.length === 0 ? (
            <EmptyState
              icon={Heart}
              title={t("noMatches.title")}
              description={t("noMatches.description")}
              action={{ label: t("noMatches.action"), href: "/" }}
            />
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {matches.map(match => (
                <button
                  key={match.id}
                  onClick={() => { setSelectedMatchId(match.id); onGetPlans(match.id); }}
                  className="p-3 rounded-lg border border-gray-200 hover:border-primary-300 hover:bg-primary-50 transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden">
                      {match.avatar ? (
                        <img src={match.avatar} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <User className="w-5 h-5 text-gray-400" />
                      )}
                    </div>
                    <span className="text-sm font-medium text-gray-900 truncate">{match.name}</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">{t("getPlans")}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => setSelectedMatchId(null)} className="p-2 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-700">
            <ChevronDown className="w-5 h-5" />
          </button>
          <div>
            <h2 className="text-2xl font-bold text-gray-900">{t("plansFor")}</h2>
            <p className="text-gray-500">{t("suggestions")}</p>
          </div>
        </div>
      </div>

      {datePlans.length === 0 ? (
        <EmptyState
          icon={Calendar}
          title={t("noPlans.title")}
          description={t("noPlans.description")}
        />
      ) : (
        <div className="space-y-4">
          {datePlans.map((plan, i) => (
            <DatePlanCard key={i} plan={plan} categoryIcons={categoryIcons} costColors={costColors} />
          ))}
        </div>
      )}
    </div>
  );
}

function DatePlanCard({ plan, categoryIcons, costColors }: { 
  plan: DatePlan; 
  categoryIcons: Record<string, React.ComponentType<{ className?: string }>>;
  costColors: Record<string, string>;
}) {
  const t = useTranslations("coach.dates");
  const CategoryIcon = categoryIcons[plan.category] || MapPin;
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6 hover:shadow-md transition-shadow">
      <div className="flex items-start gap-4">
        <div className="w-14 h-14 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center flex-shrink-0">
          <CategoryIcon className="w-7 h-7" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <h3 className="text-lg font-semibold text-gray-900">{plan.title}</h3>
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${costColors[plan.estimatedCost]}`}>
              {plan.estimatedCost}
            </span>
          </div>
          <p className="text-gray-600 mb-3">{plan.description}</p>
          
          <div className="flex flex-wrap items-center gap-3 text-sm text-gray-500 mb-3">
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {plan.durationMinutes} min</span>
            <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {plan.locationType}</span>
            {plan.suggestedLocation && (
              <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {plan.suggestedLocation}</span>
            )}
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <h4 className="font-medium text-gray-900 text-sm mb-2">{t("tips")}</h4>
              <ul className="space-y-1 text-sm text-gray-600">
                {plan.tips.map((tip, i) => (
                  <li key={i} className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-primary-500 flex-shrink-0 mt-1.5" /> {tip}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="font-medium text-gray-900 text-sm mb-2">{t("conversationStarters")}</h4>
              <ul className="space-y-1 text-sm text-gray-600">
                {plan.conversationStarters.map((starter, i) => (
                  <li key={i} className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-primary-500 flex-shrink-0 mt-1.5" /> {starter}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Strategy Tab
function StrategyTab({ strategy }: { strategy: DatingStrategy | null }) {
  const t = useTranslations("coach.strategy");
  
  if (!strategy) return <div className="text-center py-12 text-gray-500">{t("loading")}</div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">{t("title")}</h2>
        <p className="text-gray-500 mt-1">{t("description")}</p>
      </div>

      {/* Current vs Recommended Approach */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <Target className="w-5 h-5 text-gray-400" />
            {t("currentApproach")}
          </h3>
          <p className="text-gray-600">{strategy.currentApproach}</p>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-6 border-primary-200">
          <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary-600" />
            {t("recommendedApproach")}
          </h3>
          <p className="text-gray-600">{strategy.recommendedApproach}</p>
        </div>
      </div>

      {/* Focus Areas */}
      <SectionCard
        title={t("focusAreas")}
        icon={Target}
        iconColor="blue"
        badge={strategy.focusAreas.length}
        expanded={true}
        onToggle={() => {}}
      >
        <div className="space-y-4">
          {strategy.focusAreas.map((area, i) => (
            <FocusAreaCard key={i} area={area} index={i} />
          ))}
        </div>
      </SectionCard>

      {/* Weekly Actions */}
      <SectionCard
        title={t("weeklyPlan")}
        icon={Calendar}
        iconColor="green"
        expanded={true}
        onToggle={() => {}}
      >
        <div className="space-y-4">
          {strategy.weeklyActions.map((week, i) => (
            <WeeklyActionCard key={i} week={week} />
          ))}
        </div>
      </SectionCard>

      {/* Metrics to Track */}
      <SectionCard
        title={t("metricsToTrack")}
        icon={TrendingUp}
        iconColor="purple"
        expanded={true}
        onToggle={() => {}}
      >
        <div className="flex flex-wrap gap-2">
          {strategy.metricsToTrack.map((metric, i) => (
            <span key={i} className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm">{metric}</span>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

function FocusAreaCard({ area, index: _index }: { area: { area: string; priority: number; currentState: string; targetState: string; actions: string[] }; index: number }) {
  const t = useTranslations("coach.strategy");
  const areaIcons = {
    profile: UserCheck,
    swiping: Zap,
    messaging: MessageSquare,
    dates: Calendar,
    boundaries: ShieldCheck,
    communication: MessageCircle,
  };
  const Icon = areaIcons[area.area as keyof typeof areaIcons] || Target;
  
  return (
    <div className="bg-gray-50 rounded-lg p-4">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-primary-100 text-primary-600 flex items-center justify-center flex-shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900 capitalize">{area.area}</span>
            <span className="px-2 py-0.5 text-xs font-medium bg-primary-100 text-primary-700 rounded-full">Priority {area.priority}</span>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-3 text-sm">
            <div>
              <p className="text-gray-500">{t("currentState")}</p>
              <p className="font-medium text-gray-900">{area.currentState}</p>
            </div>
            <div>
              <p className="text-gray-500">{t("targetState")}</p>
              <p className="font-medium text-gray-900">{area.targetState}</p>
            </div>
          </div>
          <div className="mt-3">
            <p className="text-xs text-gray-500 mb-1">{t("actions")}</p>
            <ul className="space-y-1 text-sm text-gray-600">
              {area.actions.map((action, i) => (
                <li key={i} className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-primary-500 flex-shrink-0 mt-1.5" /> {action}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function WeeklyActionCard({ week }: { week: { week: number; focus: string; actions: string[]; successMetrics: string[] } }) {
  const t = useTranslations("coach.strategy");
  
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4">
      <div className="flex items-center gap-3 mb-3">
        <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-600 flex items-center justify-center font-bold">{week.week}</div>
        <div>
          <h4 className="font-semibold text-gray-900">{t("week")} {week.week}: {week.focus}</h4>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs text-gray-500 mb-1">{t("actions")}</p>
          <ul className="space-y-1 text-sm text-gray-600">
            {week.actions.map((action, i) => (
              <li key={i} className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-primary-500 flex-shrink-0 mt-1.5" /> {action}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-xs text-gray-500 mb-1">{t("successMetrics")}</p>
          <ul className="space-y-1 text-sm text-gray-600">
            {week.successMetrics.map((metric, i) => (
              <li key={i} className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-green-500 flex-shrink-0 mt-1.5" /> {metric}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// Chat Tab
function ChatTab({ sessionId, history, input, onInputChange, onSend, loading, onCreateSession }: { 
  sessionId: string | null;
  history: CoachMessage[];
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  loading: boolean;
  onCreateSession: () => void;
}) {
  const t = useTranslations("coach.chat");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  
  useEffect(() => { scrollToBottom(); }, [history]);

  if (!sessionId) {
    return (
      <div className="text-center py-12">
        <Brain className="w-16 h-16 text-primary-600 mx-auto mb-4" />
        <h2 className="text-2xl font-bold text-gray-900 mb-2">{t("welcome.title")}</h2>
        <p className="text-gray-500 mb-6 max-w-md mx-auto">{t("welcome.description")}</p>
        <button onClick={onCreateSession} className="px-6 py-3 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors flex items-center gap-2 mx-auto">
          <Brain className="w-5 h-5" />
          {t("welcome.startChat")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-14rem)] bg-white rounded-xl border border-gray-200 overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center">
            <Brain className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-900">{t("title")}</h3>
            <p className="text-sm text-gray-500">{t("subtitle")}</p>
          </div>
        </div>
        <span className="px-2 py-1 text-xs font-medium bg-green-100 text-green-700 rounded-full">{t("online")}</span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4" ref={messagesEndRef}>
        {history.length === 0 && (
          <div className="text-center py-8 text-gray-500">
            <MessageSquare className="w-12 h-12 mx-auto mb-3 text-gray-300" />
            <p>{t("noMessages")}</p>
          </div>
        )}
        {history.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[70%] px-4 py-3 rounded-2xl ${msg.role === "user" ? "bg-primary-600 text-white rounded-br-md" : "bg-gray-100 text-gray-900 rounded-bl-md"}`}>
              <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-gray-100 rounded-2xl rounded-bl-md px-4 py-3">
              <div className="flex gap-1">
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <div className="p-4 border-t border-gray-200">
        <div className="flex items-center gap-2">
          <button className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors">
            <Mic className="w-5 h-5" />
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSend()}
            placeholder={t("placeholder")}
            className="flex-1 px-4 py-2.5 bg-gray-100 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            disabled={loading}
          />
          <button onClick={onSend} disabled={!input.trim() || loading} className="px-4 py-2.5 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            <Send className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

// Empty State
function EmptyState({ icon: Icon, title, description, action }: { 
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: { label: string; href: string };
}) {
  return (
    <div className="text-center py-12">
      <Icon className="w-16 h-16 text-gray-300 mx-auto mb-4" />
      <h3 className="text-lg font-medium text-gray-900 mb-2">{title}</h3>
      <p className="text-gray-500 mb-6 max-w-md mx-auto">{description}</p>
      {action && (
        <Link href={action.href} className="inline-flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-xl font-medium hover:bg-primary-700 transition-colors">
          {action.label}
          <ArrowRight className="w-4 h-4" />
        </Link>
      )}
    </div>
  );
}

import { useRef } from "react";

