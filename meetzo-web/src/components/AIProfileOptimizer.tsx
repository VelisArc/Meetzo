"use client";

type TranslationFn = ReturnType<typeof useTranslations>;

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import {
  Brain,
  Target,
  Award,
  Heart,
  Shield,
  Camera,
  PenTool,
  Tag,
  MessageSquare,
  CheckCircle,
  AlertCircle,
  XCircle as _XCircle,
  Loader2,
  RefreshCw,
  TrendingUp,
  Sparkles,
  Lightbulb,
  Zap,
  ChevronDown,
  ChevronUp,
  Check as _Check,
  Star,
  Clock as _Clock,
  MapPin as _MapPin,
  DollarSign as _DollarSign,
  Users as _Users,
  Home as _Home,
} from "lucide-react";

export interface ProfileAnalysis {
  uid: string;
  overallScore: number;
  completeness: number;
  qualityScore: number;
  attractivenessScore: number;
  trustScore: number;
  categories: ProfileCategoryAnalysis[];
  recommendations: ProfileRecommendation[];
  strengths: string[];
  weaknesses: string[];
  analyzedAt: string;
}

export interface ProfileCategoryAnalysis {
  category: 'photos' | 'bio' | 'interests' | 'preferences' | 'prompts' | 'verification' | 'details';
  score: number;
  weight: number;
  status: 'excellent' | 'good' | 'needs_improvement' | 'critical';
  details: string[];
  recommendations: string[];
}

export interface ProfileRecommendation {
  id: string;
  category: ProfileCategoryAnalysis['category'];
  priority: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  description: string;
  actionableSteps: string[];
  estimatedImpact: number;
  effort: 'easy' | 'moderate' | 'hard';
  createdAt: string;
}

export interface ProfileComparison {
  uid: string;
  comparedTo: 'top_matches' | 'average' | 'premium_users';
  percentile: number;
  betterThan: string[];
  worseThan: string[];
  similarTo: string[];
  generatedAt: string;
}

const CATEGORY_ICONS: Record<ProfileCategoryAnalysis['category'], React.ComponentType<{ size?: number; className?: string }>> = {
  photos: Camera,
  bio: PenTool,
  interests: Tag,
  preferences: Target,
  prompts: MessageSquare,
  verification: Shield,
  details: Award,
};

const CATEGORY_LABELS: Record<ProfileCategoryAnalysis['category'], string> = {
  photos: 'Photos',
  bio: 'Bio',
  interests: 'Interests',
  preferences: 'Preferences',
  prompts: 'Prompts',
  verification: 'Verification',
  details: 'Details',
};

const CATEGORY_COLORS: Record<ProfileCategoryAnalysis['category'], { bg: string; text: string; border: string }> = {
  photos: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-100' },
  bio: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-100' },
  interests: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-100' },
  preferences: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-100' },
  prompts: { bg: 'bg-pink-50', text: 'text-pink-700', border: 'border-pink-100' },
  verification: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-100' },
  details: { bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-100' },
};

const STATUS_COLORS: Record<ProfileCategoryAnalysis['status'], { bg: string; text: string; border: string }> = {
  excellent: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-100' },
  good: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-100' },
  needs_improvement: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-100' },
  critical: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-100' },
};

const STATUS_LABELS: Record<ProfileCategoryAnalysis['status'], string> = {
  excellent: 'Excellent',
  good: 'Good',
  needs_improvement: 'Needs Work',
  critical: 'Critical',
};

const PRIORITY_COLORS: Record<ProfileRecommendation['priority'], { bg: string; text: string; border: string }> = {
  critical: { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-100' },
  high: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-100' },
  medium: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-100' },
  low: { bg: 'bg-gray-50', text: 'text-gray-700', border: 'border-gray-100' },
};

const PRIORITY_LABELS: Record<ProfileRecommendation['priority'], string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const EFFORT_LABELS: Record<ProfileRecommendation['effort'], string> = {
  easy: 'Easy',
  moderate: 'Moderate',
  hard: 'Hard',
};

export function AIProfileOptimizer({ onClose }: { onClose?: () => void }) {
  const t = useTranslations("profileOptimizer");
  const { user } = useAuth();
  const [analysis, setAnalysis] = useState<ProfileAnalysis | null>(null);
  const [comparison, setComparison] = useState<ProfileComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'details' | 'comparison'>('overview');
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [expandedTips, setExpandedTips] = useState<Set<string>>(new Set());
 
  const runAnalysis = useCallback(async () => {
    if (!user) return;
    setAnalyzing(true);
    try {
      const res = await fetch(getApiUrl(`/api/ai/profile/analyze`), {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) throw new Error("Analysis failed");
      const data = await res.json();
      setAnalysis(data.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setAnalyzing(false);
    }
  }, [user]);

  const fetchAnalysis = useCallback(async (force = false) => {
    if (!user) return;
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(getApiUrl(`/api/ai/profile/analysis`), {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) {
        if (res.status === 404 || force) {
          await runAnalysis();
          return;
        }
        throw new Error("Failed to load analysis");
      }
      const data = await res.json();
      setAnalysis(data.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [user, runAnalysis]);

  const fetchComparison = useCallback(async (compareTo: 'top_matches' | 'average' | 'premium_users' = 'top_matches') => {
    if (!user) return;
    try {
      const res = await fetch(getApiUrl(`/api/ai/profile/compare?compareTo=${compareTo}`), {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) throw new Error("Comparison failed");
      const data = await res.json();
      setComparison(data.comparison);
    } catch (err) {
      console.error("Comparison failed:", err);
    }
  }, [user]);

  useEffect(() => {
    fetchAnalysis();
  }, [fetchAnalysis]);

  useEffect(() => {
    if (activeTab === 'comparison' && !comparison) {
      fetchComparison();
    }
  }, [activeTab, comparison, fetchComparison]);

  const toggleCategory = (category: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const toggleTip = (tipId: string) => {
    setExpandedTips(prev => {
      const next = new Set(prev);
      if (next.has(tipId)) next.delete(tipId);
      else next.add(tipId);
      return next;
    });
  };

  if (loading && !analysis) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error && !analysis) {
    return (
      <div className="text-center py-8">
        <AlertCircle className="h-12 w-12 text-rose-500 mx-auto mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 mb-2">{t("loadError")}</h3>
        <p className="text-sm text-gray-500 mb-4">{error}</p>
        <button onClick={runAnalysis} disabled={analyzing} className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 disabled:opacity-50">
          {analyzing ? t("analyzing") : t("tryAnalysis")}
        </button>
      </div>
    );
  }

  if (!analysis) return null;

  const criticalTips = analysis.recommendations.filter(r => r.priority === 'critical' || r.priority === 'high');
  const otherTips = analysis.recommendations.filter(r => r.priority === 'medium' || r.priority === 'low');

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-gray-50">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-to-br from-purple-500 to-pink-500 rounded-xl">
            <Brain className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900">{t("title")}</h2>
            <p className="text-xs text-gray-500">{t("subtitle")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={runAnalysis} disabled={analyzing} className="px-3 py-1.5 text-xs bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1">
            {analyzing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            {analyzing ? t("analyzing") : t("reanalyze")}
          </button>
          {onClose && (
            <button onClick={onClose} className="p-2 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          )}
        </div>
      </div>

      {/* Score Overview */}
      <div className="p-4 border-b border-gray-100 bg-gray-50">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <ScoreCard
            icon={<Target className="h-5 w-5" />}
            label={t("scores.overall")}
            value={analysis.overallScore}
            color="purple"
            max={100}
          />
          <ScoreCard
            icon={<CheckCircle className="h-5 w-5" />}
            label={t("scores.completeness")}
            value={analysis.completeness}
            color="green"
            max={100}
          />
          <ScoreCard
            icon={<Award className="h-5 w-5" />}
            label={t("scores.quality")}
            value={analysis.qualityScore}
            color="blue"
            max={100}
          />
          <ScoreCard
            icon={<Heart className="h-5 w-5" />}
            label={t("scores.attractiveness")}
            value={analysis.attractivenessScore}
            color="pink"
            max={100}
          />
          <ScoreCard
            icon={<Shield className="h-5 w-5" />}
            label={t("scores.trust")}
            value={analysis.trustScore}
            color="amber"
            max={100}
          />
          <ScoreCard
            icon={<Sparkles className="h-5 w-5" />}
            label={t("scores.potential")}
            value={Math.min(100, analysis.overallScore + 15)}
            color="indigo"
            max={100}
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-100 bg-gray-50">
        {[
          { id: 'overview', label: t("tabs.overview"), icon: <TrendingUp className="h-4 w-4" />, badge: criticalTips.length > 0 ? criticalTips.length : null },
          { id: 'details', label: t("tabs.details"), icon: <Lightbulb className="h-4 w-4" />, badge: null },
          { id: 'comparison', label: t("tabs.comparison"), icon: <Zap className="h-4 w-4" />, badge: comparison?.percentile ? `${comparison.percentile}%` : null },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => { setActiveTab(tab.id as typeof activeTab); if (tab.id === 'comparison') fetchComparison(); }}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors border-b-2 ${
              activeTab === tab.id
                ? "border-primary text-primary"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-100"
            }`}
          >
            {tab.icon}
            {tab.label}
            {tab.badge && <span className="ml-1.5 px-1.5 py-0.5 text-xs font-bold bg-primary text-white rounded-full">{tab.badge}</span>}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="p-4">
        {activeTab === 'overview' && (
          <OverviewTab
            analysis={analysis}
            criticalTips={criticalTips}
            otherTips={otherTips}
            expandedTips={expandedTips}
            toggleTip={toggleTip}
            t={t}
          />
        )}

        {activeTab === 'details' && (
          <DetailsTab
            analysis={analysis}
            expandedCategories={expandedCategories}
            toggleCategory={toggleCategory}
            t={t}
          />
        )}

        {activeTab === 'comparison' && (
          <ComparisonTab
            comparison={comparison}
            onFetchComparison={fetchComparison}
            t={t}
          />
        )}
      </div>
    </div>
  );
}

// Overview Tab
function OverviewTab({
  analysis,
  criticalTips,
  otherTips,
  expandedTips,
  toggleTip,
  t,
}: {
  analysis: ProfileAnalysis;
  criticalTips: ProfileRecommendation[];
  otherTips: ProfileRecommendation[];
  expandedTips: Set<string>;
  toggleTip: (id: string) => void;
  t: TranslationFn;
}) {
  return (
    <div className="space-y-6">
      {/* Strengths */}
      {analysis.strengths.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <CheckCircle className="h-4 w-4 text-green-500" />
            {t("sections.strengths")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {analysis.strengths.slice(0, 5).map((strength, i) => (
              <span key={i} className="px-3 py-1.5 text-xs bg-green-50 text-green-700 rounded-full border border-green-100">
                {strength}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Priority Tips */}
      {criticalTips.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-500" />
            {t("sections.priorityTips")}
            <span className="px-2 py-0.5 text-xs bg-rose-50 text-rose-700 rounded-full">{criticalTips.length}</span>
          </h3>
          <div className="space-y-2">
            {criticalTips.map(tip => (
              <TipCard
                key={tip.id}
                tip={tip}
                expanded={expandedTips.has(tip.id)}
                onToggle={() => toggleTip(tip.id)}
                priority={true}
              />
            ))}
          </div>
        </section>
      )}

      {/* Other Tips */}
      {otherTips.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-purple-500" />
            {t("sections.otherTips")}
          </h3>
          <div className="space-y-2">
            {otherTips.slice(0, 5).map(tip => (
              <TipCard
                key={tip.id}
                tip={tip}
                expanded={expandedTips.has(tip.id)}
                onToggle={() => toggleTip(tip.id)}
              />
            ))}
            {otherTips.length > 5 && (
              <p className="text-xs text-gray-500 text-center py-2">
                {t("sections.moreTips", { count: otherTips.length - 5 })}
              </p>
            )}
          </div>
        </section>
      )}

      {/* Quick Wins */}
      <section>
        <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
          <Zap className="h-4 w-4 text-amber-500" />
          {t("sections.quickWins")}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {analysis.categories
            .filter(c => c.status === 'needs_improvement' || c.status === 'critical')
            .slice(0, 4)
            .map(cat => (
              <QuickWinCard key={cat.category} category={cat} t={t} />
            ))}
        </div>
      </section>
    </div>
  );
}

// Details Tab
function DetailsTab({
  analysis,
  expandedCategories,
  toggleCategory,
  t,
}: {
  analysis: ProfileAnalysis;
  expandedCategories: Set<string>;
  toggleCategory: (category: string) => void;
  t: TranslationFn;
}) {
  return (
    <div className="space-y-4">
      {analysis.categories.map(cat => {
        const Icon = CATEGORY_ICONS[cat.category];
        const colors = CATEGORY_COLORS[cat.category];
        const expanded = expandedCategories.has(cat.category);
        return (
          <CategoryCard
            key={cat.category}
            category={cat}
            Icon={Icon}
            colors={colors}
            expanded={expanded}
            onToggle={() => toggleCategory(cat.category)}
            t={t}
          />
        );
      })}
    </div>
  );
}

// Comparison Tab
function ComparisonTab({
  comparison,
  onFetchComparison,
  t,
}: {
  comparison: ProfileComparison | null;
  onFetchComparison: (compareTo: 'top_matches' | 'average' | 'premium_users') => void;
  t: TranslationFn;
}) {
  if (!comparison) {
    return (
      <div className="text-center py-8">
        <Zap className="h-12 w-12 text-gray-300 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-gray-900 mb-2">{t("comparison.loading")}</h3>
        <p className="text-sm text-gray-500">{t("comparison.loadingDesc")}</p>
      </div>
    );
  }

  const compareLabels: Record<string, string> = {
    top_matches: t("comparison.compareTo.topMatches"),
    average: t("comparison.compareTo.average"),
    premium_users: t("comparison.compareTo.premium"),
  };

  return (
    <div className="space-y-6">
      {/* Percentile */}
      <div className="text-center p-6 bg-gradient-to-r from-purple-50 to-pink-50 rounded-2xl">
        <p className="text-sm text-gray-500 mb-1">{t("comparison.yourPercentile")}</p>
        <p className="text-5xl font-bold text-primary">{comparison.percentile}%</p>
        <p className="text-xs text-gray-500 mt-2">
          {t("comparison.vs", { target: compareLabels[comparison.comparedTo] || comparison.comparedTo })}
        </p>
      </div>

      {/* Better Than */}
      {comparison.betterThan.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <CheckCircle className="h-4 w-4 text-green-500" />
            {t("comparison.betterThan")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {comparison.betterThan.map((item, i) => (
              <span key={i} className="px-3 py-1.5 text-xs bg-green-50 text-green-700 rounded-full border border-green-100">
                {item}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Similar To */}
      {comparison.similarTo.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <Star className="h-4 w-4 text-amber-500" />
            {t("comparison.similarTo")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {comparison.similarTo.map((item, i) => (
              <span key={i} className="px-3 py-1.5 text-xs bg-amber-50 text-amber-700 rounded-full border border-amber-100">
                {item}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Worse Than */}
      {comparison.worseThan.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-500" />
            {t("comparison.needsWork")}
          </h3>
          <div className="flex flex-wrap gap-2">
            {comparison.worseThan.map((item, i) => (
              <span key={i} className="px-3 py-1.5 text-xs bg-rose-50 text-rose-700 rounded-full border border-rose-100">
                {item}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Compare To Selector */}
      <div className="pt-4 border-t border-gray-100">
        <p className="text-xs text-gray-500 mb-2">{t("comparison.changeTarget")}</p>
        <div className="flex gap-2">
          {(['top_matches', 'average', 'premium_users'] as const).map(type => (
            <button
              key={type}
              onClick={() => onFetchComparison(type)}
              className={`px-3 py-1.5 text-xs rounded-full transition-colors ${
                type === comparison.comparedTo
                  ? 'bg-primary text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {compareLabels[type] || type}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Helper Components
function ScoreCard({ icon, label, value, color, max }: { icon: React.ReactNode; label: string; value: number; color: string; max: number }) {
  const colors: Record<string, string> = {
    purple: 'bg-purple-50 text-purple-600 border-purple-100',
    green: 'bg-green-50 text-green-600 border-green-100',
    blue: 'bg-blue-50 text-blue-600 border-blue-100',
    pink: 'bg-pink-50 text-pink-600 border-pink-100',
    amber: 'bg-amber-50 text-amber-600 border-amber-100',
    indigo: 'bg-indigo-50 text-indigo-600 border-indigo-100',
    red: 'bg-rose-50 text-rose-600 border-rose-100',
    orange: 'bg-orange-50 text-orange-600 border-orange-100',
  };
  const percentage = Math.round((value / max) * 100);
  return (
    <div className={`p-3 rounded-xl border ${colors[color] || colors.purple}`}>
      <div className="flex items-center justify-between">
        <div className="text-2xl font-bold text-gray-900">{value}</div>
        <div className="p-1.5 bg-white/50 rounded-lg">{icon}</div>
      </div>
      <div className="mt-2 h-1.5 bg-white/50 rounded-full overflow-hidden">
        <div className="h-full bg-current transition-all duration-500" style={{ width: `${percentage}%` }} />
      </div>
      <p className="text-xs font-medium mt-1">{label}</p>
    </div>
  );
}

function TipCard({
  tip,
  expanded,
  onToggle,
  priority = false,
}: {
  tip: ProfileRecommendation;
  expanded: boolean;
  onToggle: () => void;
  priority?: boolean;
}) {
  const t = useTranslations("aiCoach");
  const colors = PRIORITY_COLORS[tip.priority];
  return (
    <div className={`p-3 rounded-xl border ${priority ? 'bg-rose-50 border-rose-200' : 'border-gray-100 bg-white'} transition-shadow hover:shadow-md`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1">
          <div className={`p-2 rounded-lg ${colors.bg} ${colors.text} shrink-0`}>
            <span className="text-xs font-bold">{PRIORITY_LABELS[tip.priority][0]}</span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="font-medium text-gray-900 text-sm">{tip.title}</h4>
              <span className={`px-1.5 py-0.5 text-xs font-medium rounded-full ${colors.bg} ${colors.text}`}>
                {PRIORITY_LABELS[tip.priority]}
              </span>
              <span className="px-1.5 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-600">
                {EFFORT_LABELS[tip.effort]}
              </span>
              <span className="px-1.5 py-0.5 text-xs font-medium rounded-full bg-primary-50 text-primary-700">
                +{tip.estimatedImpact}% impact
              </span>
            </div>
            {!expanded && <p className="text-sm text-gray-600 mt-1 line-clamp-2">{tip.description}</p>}
            {expanded && (
              <div className="mt-2 space-y-1">
                <p className="text-sm text-gray-600">{tip.description}</p>
                <ul className="space-y-1">
                  {tip.actionableSteps.map((step, i) => (
                    <li key={i} className="text-xs text-gray-700 flex items-start gap-1 pl-1">
                      <span className="text-primary">→</span> {step}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button onClick={onToggle} className="mt-2 text-xs text-primary hover:underline flex items-center gap-1">
              {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {expanded ? t("tip.showLess") : t("tip.showMore")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CategoryCard({
  category,
  Icon,
  colors,
  expanded,
  onToggle,
  t,
}: {
  category: ProfileCategoryAnalysis;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  colors: { bg: string; text: string; border: string };
  expanded: boolean;
  onToggle: () => void;
  t: TranslationFn;
}) {
  const statusColors = STATUS_COLORS[category.status];
  const percentage = category.score;
  
  return (
    <div className="border border-gray-100 rounded-xl overflow-hidden bg-white">
      <button onClick={onToggle} className="w-full p-4 flex items-center justify-between gap-4 text-left hover:bg-gray-50 transition-colors">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className={`p-2 rounded-lg ${colors.bg} ${colors.text} shrink-0`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h4 className="font-medium text-gray-900 text-sm">{CATEGORY_LABELS[category.category]}</h4>
            <div className="flex items-center gap-2 mt-1">
              <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColors.bg} ${statusColors.text}`}>
                {STATUS_LABELS[category.status]}
              </span>
              <span className="text-xs text-gray-500">Weight: {category.weight}%</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4 shrink-0">
          <div className="w-24 text-right">
            <p className="text-2xl font-bold text-gray-900">{category.score}%</p>
          </div>
          <ChevronDown className={`h-5 w-5 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>
      {expanded && (
        <div className="px-4 pb-4 border-t border-gray-100 space-y-3">
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div className="h-full bg-gradient-to-r from-primary to-pink-500 rounded-full transition-all duration-500" style={{ width: `${percentage}%` }} />
          </div>
          {category.details.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">{t("category.details")}</p>
              <ul className="space-y-1">
                {category.details.map((detail, i) => (
                  <li key={i} className="text-xs text-gray-600 flex items-start gap-1">
                    <span className="text-primary">•</span> {detail}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {category.recommendations.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">{t("category.recommendations")}</p>
              <ul className="space-y-1">
                {category.recommendations.map((rec, i) => (
                  <li key={i} className="text-xs text-gray-700 flex items-start gap-1">
                    <span className="text-primary">→</span> {rec}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function QuickWinCard({ category, t }: { category: ProfileCategoryAnalysis; t: TranslationFn }) {
  const Icon = CATEGORY_ICONS[category.category];
  const colors = CATEGORY_COLORS[category.category];
  const quickRec = category.recommendations[0] || t("category.noQuickWin");
  
  return (
    <div className="p-3 rounded-xl border border-gray-100 bg-white hover:shadow-md transition-shadow">
      <div className="flex items-start gap-3">
        <div className={`p-2 rounded-lg ${colors.bg} ${colors.text} shrink-0`}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-gray-900 text-sm">{CATEGORY_LABELS[category.category]}</h4>
          <p className="text-xs text-gray-600 mt-1 line-clamp-2">{quickRec}</p>
          <div className="flex items-center gap-2 mt-2">
            <span className={`px-1.5 py-0.5 text-xs font-medium rounded-full ${STATUS_COLORS[category.status].bg} ${STATUS_COLORS[category.status].text}`}>
              {STATUS_LABELS[category.status]}
            </span>
            <span className="px-1.5 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-600">
              {category.weight}% weight
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}