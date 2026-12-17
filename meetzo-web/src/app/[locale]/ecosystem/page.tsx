"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { useRouter } from "@/i18n/navigation";
import { getApiUrl } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";
import { LayoutDashboard as _LayoutDashboard, Zap, Brain, Users, BarChart2, Shield, Star, Settings as _Settings, ChevronRight as _ChevronRight } from "lucide-react";
import { AIRecommendations } from "@/components/AIRecommendations";
import { FeatureFlags } from "@/components/FeatureFlags";
import { SocialGraph } from "@/components/SocialGraph";
import { AnalyticsDashboard } from "@/components/AnalyticsDashboard";

const ECOSYSTEM_MODULES = [
  {
    id: "ai-recommendations",
    title: "AI Recommendations",
    description: "Hybrid ML-powered recommendations with collaborative filtering, content-based, and contextual bandits",
    icon: Brain,
    color: "purple",
    component: "AIRecommendations",
  },
  {
    id: "feature-flags",
    title: "Feature Flags & Experimentation",
    description: "Progressive rollouts, targeting rules, A/B testing integration, and real-time evaluation",
    icon: Zap,
    color: "blue",
    component: "FeatureFlags",
  },
  {
    id: "social-graph",
    title: "Social Graph Engine",
    description: "Connection management, mutual discovery, influence scoring, trust scores, and graph recommendations",
    icon: Users,
    color: "green",
    component: "SocialGraph",
  },
  {
    id: "analytics",
    title: "Analytics Dashboard",
    description: "Revenue metrics, retention cohorts, funnel analysis, automated insights, and custom dashboards",
    icon: BarChart2,
    color: "rose",
    component: "AnalyticsDashboard",
  },
  {
    id: "content-moderation",
    title: "Content Moderation",
    description: "ML-based detection, human review workflows, policy enforcement, and transparency reporting",
    icon: Shield,
    color: "red",
    component: "ContentModerationDemo",
  },
];

export default function EcosystemPage() {
  const t = useTranslations("ecosystem");
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [activeModule, setActiveModule] = useState<string | null>(null);

  useEffect(() => {
    const requestedModule = new URLSearchParams(window.location.search).get("module");
    if (requestedModule && ECOSYSTEM_MODULES.some((module) => module.id === requestedModule)) {
      setActiveModule(requestedModule);
    }
  }, []);

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-primary mb-2">{t("signInRequired")}</h2>
          <p className="text-primary/60 mb-4">{t("signInRequiredDesc")}</p>
          <button
            onClick={() => router.push("/auth?returnUrl=/ecosystem")}
            className="px-6 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
          >
            {t("signIn")}
          </button>
        </div>
      </div>
    );
  }

  const renderModule = () => {
    switch (activeModule) {
      case "ai-recommendations":
        return <AIRecommendations surface="explore" limit={15} />;
      case "feature-flags":
        return <FeatureFlags />;
      case "social-graph":
        return <SocialGraph />;
      case "analytics":
        return <AnalyticsDashboard />;
      case "content-moderation":
        return <ContentModerationDemo />;
      default:
        return null;
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-primary mb-2">{t("title")}</h1>
        <p className="text-primary/60">{t("subtitle")}</p>
      </div>

      {activeModule ? (
        // Module View
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <button
              onClick={() => setActiveModule(null)}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              {t("backToModules")}
            </button>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 text-sm font-medium bg-primary/10 text-primary/70 rounded-full">
                {t("version", { version: APP_VERSION })}
              </span>
            </div>
          </div>
          <div className="p-6 rounded-2xl bg-white border border-primary/10">
            {renderModule()}
          </div>
        </div>
      ) : (
        // Module Grid
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {ECOSYSTEM_MODULES.map(module => (
            <ModuleCard
              key={module.id}
              module={module}
              onClick={() => setActiveModule(module.id)}
            />
          ))}
        </div>
      )}

      {/* Connected Ecosystem Portals */}
      <div className="mt-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Creator Hub", href: "/marketplace/creators" },
          { label: "Virtual Wallet", href: "/wallet" },
          { label: "Couple Space", href: "/couple" },
          { label: "Meetup Concierge", href: "/meetups" },
          { label: "Date Safety Plan", href: "/safety/plan" },
          { label: "Data & DSARs", href: "/settings/data" },
        ].map((portal) => (
          <button
            key={portal.href}
            type="button"
            onClick={() => router.push(portal.href)}
            className="p-3.5 rounded-xl bg-white border border-primary/10 hover:border-primary/40 hover:shadow-sm text-left transition-all"
          >
            <p className="text-sm font-semibold text-primary">{portal.label}</p>
            <p className="text-xs text-primary/50 mt-0.5">{portal.href}</p>
          </button>
        ))}
      </div>

      {/* Footer Info */}
      <div className="mt-12 p-6 rounded-2xl bg-primary/5 border border-primary/10">
        <h3 className="font-semibold text-primary mb-3 flex items-center gap-2">
          <Star size={20} />
          {t("ecosystemInfo.title")}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm text-primary/70">
          <div>
            <h4 className="font-medium text-primary mb-2">{t("ecosystemInfo.architecture.title")}</h4>
            <ul className="space-y-1 list-disc list-inside">
              <li>{t("ecosystemInfo.architecture.item1")}</li>
              <li>{t("ecosystemInfo.architecture.item2")}</li>
              <li>{t("ecosystemInfo.architecture.item3")}</li>
            </ul>
          </div>
          <div>
            <h4 className="font-medium text-primary mb-2">{t("ecosystemInfo.features.title")}</h4>
            <ul className="space-y-1 list-disc list-inside">
              <li>{t("ecosystemInfo.features.item1")}</li>
              <li>{t("ecosystemInfo.features.item2")}</li>
              <li>{t("ecosystemInfo.features.item3")}</li>
              <li>{t("ecosystemInfo.features.item4")}</li>
            </ul>
          </div>
          <div>
            <h4 className="font-medium text-primary mb-2">{t("ecosystemInfo.integration.title")}</h4>
            <ul className="space-y-1 list-disc list-inside">
              <li>{t("ecosystemInfo.integration.item1")}</li>
              <li>{t("ecosystemInfo.integration.item2")}</li>
              <li>{t("ecosystemInfo.integration.item3")}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function ModuleCard({ module, onClick }: { module: typeof ECOSYSTEM_MODULES[0]; onClick: () => void }) {
  const Icon = module.icon;
  const colorClasses = {
    purple: "bg-purple-100 text-purple-700",
    amber: "bg-amber-100 text-amber-700",
    blue: "bg-blue-100 text-blue-700",
    green: "bg-green-100 text-green-700",
    rose: "bg-rose-100 text-rose-700",
    red: "bg-red-100 text-red-700",
  };

  return (
    <button
      onClick={onClick}
      className="group p-6 rounded-2xl bg-white border border-primary/10 hover:shadow-xl hover:border-primary/30 transition-all duration-300 cursor-pointer h-full flex flex-col"
    >
      <div className={`p-3 rounded-xl ${colorClasses[module.color as keyof typeof colorClasses] || colorClasses.purple} mb-4`}>
        <Icon size={28} />
      </div>
      <h3 className="text-lg font-semibold text-primary mb-2 group-hover:text-primary/80 transition-colors">
        {module.title}
      </h3>
      <p className="text-sm text-primary/60 mb-4 flex-1">
        {module.description}
      </p>
      <div className="flex items-center justify-between pt-4 border-t border-primary/10">
        <span className={`px-3 py-1 text-xs font-medium rounded-full ${colorClasses[module.color as keyof typeof colorClasses] || colorClasses.purple}`}>
          {module.title}
        </span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-primary/50 group-hover:text-primary transition-colors">
          <line x1="5" y1="12" x2="19" y2="12" />
          <polyline points="12 5 19 12 12 19" />
        </svg>
      </div>
    </button>
  );
}

function ContentModerationDemo() {
  const t = useTranslations("ecosystem");
  const { getIdToken } = useAuth();
  const [testContent, setTestContent] = useState("");
  const [results, setResults] = useState<ContentTestResult[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  interface ContentTestResult {
    policy: { name: string; category: string; severity: "critical" | "high" | "medium" | "low" };
    confidence: number;
    matchedPatterns: string[];
  }

  const mapSeverity = (score: number): "critical" | "high" | "medium" | "low" => {
    if (score >= 9) return "critical";
    if (score >= 7) return "high";
    if (score >= 4) return "medium";
    return "low";
  };

  const handleAnalyze = async () => {
    if (!testContent.trim()) return;
    setAnalyzing(true);
    setError(null);
    try {
      const idToken = await getIdToken();
      const res = await fetch(getApiUrl("/api/safety/moderate"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ content: testContent, contentType: "message" }),
      });
      const data = await res.json().catch(() => ({})) as {
        error?: string;
        results?: Array<{ category: string; flagged: boolean; confidence: number; severity: number }>;
      };
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      const mapped: ContentTestResult[] = (data.results || [])
        .slice()
        .sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.confidence - a.confidence)
        .slice(0, 6)
        .map((r) => ({
          policy: {
            name: r.category.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
            category: r.category,
            severity: mapSeverity(Number(r.severity || 0)),
          },
          confidence: Math.round(Number(r.confidence || 0) * 100),
          matchedPatterns: r.flagged ? [r.category] : [],
        }));
      setResults(mapped);
    } catch (err) {
      console.error("Analysis failed:", err);
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-semibold text-primary mb-3">{t("contentModeration.demoTitle")}</h3>
        <p className="text-primary/60 mb-4">{t("contentModeration.demoDesc")}</p>
        <textarea
          value={testContent}
          onChange={(e) => setTestContent(e.target.value)}
          placeholder={t("contentModeration.placeholder")}
          rows={6}
          className="w-full p-4 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
        />
        <button
          onClick={handleAnalyze}
          disabled={analyzing || !testContent.trim()}
          className="mt-3 px-6 py-2.5 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center gap-2"
        >
          {analyzing ? (
            <>
              <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              {t("analyzing")}
            </>
          ) : (
            t("analyze")
          )}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-4">
          <h4 className="font-semibold text-primary">{t("contentModeration.results")}</h4>
          {results.map((result, i) => (
            <div key={i} className="p-4 rounded-xl bg-white border border-primary/10">
              <div className="flex items-center justify-between mb-2">
                <h5 className="font-medium text-primary">{result.policy.name}</h5>
                <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full ${
                  result.policy.severity === "critical" ? "bg-rose-100 text-rose-700" :
                  result.policy.severity === "high" ? "bg-amber-100 text-amber-700" :
                  result.policy.severity === "medium" ? "bg-blue-100 text-blue-700" :
                  "bg-green-100 text-green-700"
                }`}>
                  {result.policy.severity}
                </span>
              </div>
              <div className="flex items-center gap-4 text-sm text-primary/60">
                <span>Confidence: <span className="font-medium">{result.confidence}%</span></span>
                <span>Category: <span className="font-medium capitalize">{result.policy.category}</span></span>
              </div>
              {result.matchedPatterns.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {result.matchedPatterns.map((pattern: string, j: number) => (
                    <span key={j} className="px-2 py-0.5 text-[10px] bg-rose-100 text-rose-700 rounded-full font-mono">
                      {pattern}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
