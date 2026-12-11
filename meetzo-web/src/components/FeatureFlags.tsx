"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { ToggleLeft as Toggle, Zap, FlaskConical, Bug, CheckCircle, XCircle as _XCircle, Loader2 as _Loader2, RefreshCw, Filter, ChevronDown, ChevronUp, Shield } from "lucide-react";

export interface FeatureFlag {
  id: string;
  key: string;
  name: string;
  description: string;
  category: "release" | "experiment" | "operational" | "permission" | "kill_switch";
  defaultValue: unknown;
  variants: Array<{
    id: string;
    key: string;
    name: string;
    value: unknown;
    weight: number;
    payload?: Record<string, unknown>;
  }>;
  targetingRules: Array<{
    id: string;
    name: string;
    conditions: Array<{
      attribute: string;
      operator: string;
      value: unknown;
      negate?: boolean;
    }>;
    variants: Record<string, number>;
    priority: number;
    isEnabled: boolean;
  }>;
  dependencies: string[];
  conflicts: string[];
  rolloutPercentage: number;
  isActive: boolean;
  isArchived: boolean;
  tags: string[];
}

export interface FlagEvaluation {
  flagKey: string;
  userId: string;
  value: unknown;
  variantKey: string;
  reason: "default" | "targeting_rule" | "rollout" | "override" | "disabled";
  ruleMatched?: string;
  evaluatedAt: string;
}

export interface FlagOverride {
  id: string;
  flagKey: string;
  userId: string;
  variantKey: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  expiresAt?: string;
}

interface FeatureFlagsProps {
  className?: string;
}

const CATEGORY_COLORS = {
  release: "bg-blue-100 text-blue-700",
  experiment: "bg-purple-100 text-purple-700",
  operational: "bg-green-100 text-green-700",
  permission: "bg-amber-100 text-amber-700",
  kill_switch: "bg-red-100 text-red-700",
};

const CATEGORY_ICONS = {
  release: Zap,
  experiment: FlaskConical,
  operational: Toggle,
  permission: Shield,
  kill_switch: Bug,
};

export function FeatureFlags({ className = "" }: FeatureFlagsProps) {
  const t = useTranslations("featureFlags");
  const { user, getIdToken } = useAuth();
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [evaluations, setEvaluations] = useState<Map<string, FlagEvaluation>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterActive, setFilterActive] = useState<"all" | "active" | "inactive">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedFlags, setExpandedFlags] = useState<Set<string>>(new Set());
  const [evaluating, setEvaluating] = useState<string | null>(null);

  const fetchFlags = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);

    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/feature-flags"), {
        headers: { Authorization: `Bearer ${idToken}` },
      });

      if (!response.ok) throw new Error(`Failed to fetch flags: ${response.status}`);
      
      const data = await response.json() as {
        flags?: FeatureFlag[] | Record<string, boolean>;
        details?: Record<string, { description: string | null; rolloutPercentage: number | null }>;
      };
      const normalizedFlags: FeatureFlag[] = Array.isArray(data.flags)
        ? data.flags
        : Object.entries(data.flags ?? {}).map(([key, enabled]) => {
            const detail = data.details?.[key];
            const rolloutPercentage = detail?.rolloutPercentage ?? (enabled ? 100 : 0);
            return {
              id: key,
              key,
              name: key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
              description: detail?.description ?? "",
              category: "release",
              defaultValue: enabled,
              variants: [
                { id: "true", key: "true", name: t("enabled"), value: true, weight: rolloutPercentage },
                { id: "false", key: "false", name: t("disabled"), value: false, weight: 100 - rolloutPercentage },
              ],
              targetingRules: [],
              dependencies: [],
              conflicts: [],
              tags: [],
              rolloutPercentage,
              isActive: enabled,
              isArchived: false,
            };
          });
      setFlags(normalizedFlags);
    } catch (err) {
      console.error("Failed to fetch feature flags:", err);
      setError(err instanceof Error ? err.message : "Failed to load feature flags");
    } finally {
      setLoading(false);
    }
  }, [user, getIdToken, t]);

  const evaluateFlag = async (flagKey: string) => {
    if (!user) return;
    setEvaluating(flagKey);

    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/feature-flags/evaluate"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ flagKeys: [flagKey] }),
      });

      if (!response.ok) throw new Error(`Failed to evaluate flag: ${response.status}`);
      
      const data = await response.json();
      setEvaluations(prev => {
        const next = new Map(prev);
        Object.entries(data.evaluations || {}).forEach(([key, value]) => {
          next.set(key, value as FlagEvaluation);
        });
        return next;
      });
    } catch (err) {
      console.error("Failed to evaluate flag:", err);
    } finally {
      setEvaluating(null);
    }
  };

  const evaluateAllVisible = async () => {
    const visibleFlags = getFilteredFlags();
    const flagKeys = visibleFlags.map(f => f.key);
    if (flagKeys.length === 0) return;

    if (!user) return;
    setEvaluating("all");

    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/feature-flags/evaluate"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ flagKeys }),
      });

      if (!response.ok) throw new Error(`Failed to evaluate flags: ${response.status}`);
      
      const data = await response.json();
      setEvaluations(prev => {
        const next = new Map(prev);
        Object.entries(data.evaluations || {}).forEach(([key, value]) => {
          next.set(key, value as FlagEvaluation);
        });
        return next;
      });
    } catch (err) {
      console.error("Failed to evaluate flags:", err);
    } finally {
      setEvaluating(null);
    }
  };

  const toggleExpanded = (flagId: string) => {
    setExpandedFlags(prev => {
      const next = new Set(prev);
      if (next.has(flagId)) {
        next.delete(flagId);
      } else {
        next.add(flagId);
      }
      return next;
    });
  };

  const createOverride = async (flagKey: string, variantKey: string) => {
    if (!user) return;
    
    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/feature-flags/overrides"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          flagKey,
          userId: user.uid,
          variantKey,
          reason: "Manual override for testing",
        }),
      });

      if (!response.ok) throw new Error("Failed to create override");
      
      await evaluateFlag(flagKey);
    } catch (err) {
      console.error("Failed to create override:", err);
      alert("Failed to create override");
    }
  };

  const removeOverride = async (flagKey: string) => {
    if (!user) return;
    
    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl(`/api/feature-flags/overrides/${flagKey}/${user.uid}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
      });

      if (!response.ok) throw new Error("Failed to remove override");
      
      await evaluateFlag(flagKey);
    } catch (err) {
      console.error("Failed to remove override:", err);
      alert("Failed to remove override");
    }
  };

  useEffect(() => {
    fetchFlags();
  }, [fetchFlags]);

  const getFilteredFlags = () => {
    return flags.filter(flag => {
      const matchesCategory = filterCategory === "all" || flag.category === filterCategory;
      const matchesActive = filterActive === "all" || 
        (filterActive === "active" && flag.isActive) || 
        (filterActive === "inactive" && !flag.isActive);
      const matchesSearch = searchQuery === "" || 
        flag.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
        flag.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        flag.description?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesActive && matchesSearch;
    });
  };

  const filteredFlags = getFilteredFlags();
  const categories = [...new Set(flags.map(f => f.category))].sort();

  if (loading && flags.length === 0) {
    return (
      <div className={`space-y-4 ${className}`}>
        {[...Array(5)].map((_, i) => (
          <FlagRowSkeleton key={i} />
        ))}
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-primary">{t("title")}</h2>
          <p className="text-sm text-primary/60 mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={evaluateAllVisible}
            disabled={evaluating !== null}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-primary/70 hover:text-primary bg-primary/5 rounded-xl transition-colors disabled:opacity-50"
          >
            <RefreshCw size={16} className={evaluating === "all" ? "animate-spin" : ""} />
            {t("evaluateAll")}
          </button>
          <button
            onClick={fetchFlags}
            className="px-3 py-2 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-xl transition-colors"
          >
            {t("refresh")}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-4 mb-6 p-4 rounded-2xl bg-white border border-primary/10">
        <div className="flex-1 min-w-[200px] relative">
          <Filter size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary/40" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="w-full pl-10 pr-4 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <div className="flex gap-2">
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-3 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary bg-white"
          >
            <option value="all">{t("allCategories")}</option>
            {categories.map(cat => (
              <option key={cat} value={cat}>{t(`category.${cat}`)}</option>
            ))}
          </select>
          <select
            value={filterActive}
            onChange={(e) => setFilterActive(e.target.value as "all" | "active" | "inactive")}
            className="px-3 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary bg-white"
          >
            <option value="all">{t("allStatus")}</option>
            <option value="active">{t("active")}</option>
            <option value="inactive">{t("inactive")}</option>
          </select>
        </div>
      </div>

      {/* Flags List */}
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
          <button onClick={fetchFlags} className="ml-2 underline">{t("retry")}</button>
        </div>
      )}

      <div className="space-y-3">
        {filteredFlags.length === 0 ? (
          <div className="text-center py-12">
            <Toggle size={48} className="mx-auto text-primary/30 mb-4" />
            <h3 className="text-lg font-semibold text-primary mb-2">{t("noFlagsFound")}</h3>
            <p className="text-primary/60">{t("noFlagsFoundDesc")}</p>
          </div>
        ) : (
          filteredFlags.map(flag => (
            <FlagRow
              key={flag.id}
              flag={flag}
              evaluation={evaluations.get(flag.key)}
              isExpanded={expandedFlags.has(flag.id)}
              isEvaluating={evaluating === flag.id || evaluating === "all"}
              onToggleExpand={() => toggleExpanded(flag.id)}
              onEvaluate={() => evaluateFlag(flag.key)}
              onCreateOverride={createOverride}
              onRemoveOverride={removeOverride}
            />
          ))
        )}
      </div>

      {/* Stats */}
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label={t("totalFlags")}
          value={flags.length}
          icon={<Toggle size={24} />}
          color="blue"
        />
        <StatCard
          label={t("activeFlags")}
          value={flags.filter(f => f.isActive).length}
          icon={<CheckCircle size={24} />}
          color="green"
        />
        <StatCard
          label={t("experimentsRunning")}
          value={flags.filter(f => f.category === "experiment" && f.isActive).length}
          icon={<FlaskConical size={24} />}
          color="purple"
        />
        <StatCard
          label={t("rolloutFlags")}
          value={flags.filter(f => f.rolloutPercentage > 0 && f.rolloutPercentage < 100).length}
          icon={<Zap size={24} />}
          color="amber"
        />
      </div>
    </div>
  );
}

function FlagRow({
  flag,
  evaluation,
  isExpanded,
  isEvaluating,
  onToggleExpand,
  onEvaluate,
  onCreateOverride,
  onRemoveOverride,
}: {
  flag: FeatureFlag;
  evaluation?: FlagEvaluation;
  isExpanded: boolean;
  isEvaluating: boolean;
  onToggleExpand: () => void;
  onEvaluate: () => void;
  onCreateOverride: (flagKey: string, variantKey: string) => void;
  onRemoveOverride: (flagKey: string) => void;
}) {
  const t = useTranslations("featureFlags");
  const CategoryIcon = CATEGORY_ICONS[flag.category] || Toggle;
  const categoryClass = CATEGORY_COLORS[flag.category] || CATEGORY_COLORS.release;
  const defaultVariant = flag.variants.find(v => v.key === "default") || flag.variants[0];
  const currentValue = evaluation?.value ?? flag.defaultValue;
  const currentVariant = evaluation?.variantKey
    ?? (typeof currentValue === "boolean" ? String(currentValue) : defaultVariant?.key ?? "default");
  const reason = evaluation?.reason ?? "default";
  const reasonLabels = {
    default: t("reason.default"),
    targeting_rule: t("reason.targetingRule"),
    rollout: t("reason.rollout"),
    override: t("reason.override"),
    disabled: t("reason.disabled"),
  };

  return (
    <div className="rounded-2xl bg-white border border-primary/10 overflow-hidden">
      {/* Main Row */}
      <div className="p-4 flex items-center gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className={`p-2 rounded-xl ${categoryClass}`}>
            <CategoryIcon size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-primary truncate">{flag.name}</h3>
              <code className="px-2 py-0.5 text-[10px] font-mono bg-primary/10 text-primary/70 rounded">{flag.key}</code>
              <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full border ${categoryClass}`}>
                {t(`category.${flag.category}`)}
              </span>
              {flag.isArchived && (
                <span className="px-2 py-0.5 text-[10px] font-medium bg-gray-100 text-gray-600 rounded-full">
                  {t("archived")}
                </span>
              )}
              {!flag.isActive && !flag.isArchived && (
                <span className="px-2 py-0.5 text-[10px] font-medium bg-rose-100 text-rose-600 rounded-full">
                  {t("inactive")}
                </span>
              )}
            </div>
            <p className="text-sm text-primary/60 mt-1 line-clamp-1">{flag.description || t("noDescription")}</p>
          </div>
        </div>

        {/* Current Value */}
        <div className="flex items-center gap-3 px-4 py-2 bg-primary/5 rounded-xl mx-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-primary/60">{t("currentValue")}:</span>
            <span className="px-2 py-1 text-sm font-mono bg-white border border-primary/20 rounded-lg">
              {typeof currentValue === "object" ? JSON.stringify(currentValue) : String(currentValue)}
            </span>
          </div>
          <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full ${getReasonColor(reason)}`}>
            {reasonLabels[reason as keyof typeof reasonLabels] || reason}
          </span>
          {evaluation?.ruleMatched && (
            <span className="px-2 py-0.5 text-[10px] font-medium bg-purple-100 text-purple-700 rounded-full">
              {t("ruleMatched", { rule: evaluation.ruleMatched })}
            </span>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 px-4">
          <button
            onClick={onEvaluate}
            disabled={isEvaluating}
            className="px-3 py-1.5 text-xs font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-1.5"
          >
            <Zap size={12} className={isEvaluating ? "animate-spin" : ""} />
            {t("evaluate")}
          </button>
          {flag.variants.length > 1 && (
            <div className="flex items-center gap-1 ml-2">
              {flag.variants.map(variant => (
                <button
                  key={variant.key}
                  onClick={() => onCreateOverride(flag.key, variant.key)}
                  className={`px-2 py-1 text-xs font-medium rounded-lg transition-colors ${
                    currentVariant === variant.key
                      ? "bg-primary text-white"
                      : "text-primary/70 hover:bg-primary/5"
                  }`}
                >
                  {variant.key}
                </button>
              ))}
            </div>
          )}
          {evaluation?.reason === "override" && (
            <button
              onClick={() => onRemoveOverride(flag.key)}
              className="ml-2 px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
            >
              {t("removeOverride")}
            </button>
          )}
          <button
            onClick={onToggleExpand}
            className="ml-auto p-1.5 text-primary/50 hover:text-primary hover:bg-primary/5 rounded-lg transition-colors"
          >
            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {/* Expanded Details */}
      {isExpanded && (
        <div className="border-t border-primary/10 p-4 bg-primary/2">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h4 className="font-medium text-primary mb-2">{t("variants")}</h4>
              <div className="space-y-2">
                {flag.variants.map(variant => (
                  <div key={variant.key} className="p-3 rounded-lg bg-white border border-primary/10 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-medium text-primary">{variant.key}</span>
                      <span className="text-sm text-primary/60">{variant.name}</span>
                      <span className="px-2 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-700 rounded-full">
                        {t("weight", { weight: variant.weight })}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-primary/60 bg-primary/10 px-2 py-0.5 rounded">
                      {typeof variant.value === "object" ? JSON.stringify(variant.value) : String(variant.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-medium text-primary mb-2">{t("targetingRules")}</h4>
              {flag.targetingRules.length === 0 ? (
                <p className="text-sm text-primary/50">{t("noTargetingRules")}</p>
              ) : (
                <div className="space-y-2">
                  {flag.targetingRules.map(rule => (
                    <div key={rule.id} className="p-3 rounded-lg bg-white border border-primary/10">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-medium text-primary">{rule.name}</span>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full ${
                            rule.isEnabled ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"
                          }`}>
                            {rule.isEnabled ? t("enabled") : t("disabled")}
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-medium bg-purple-100 text-purple-700 rounded-full">
                            {t("priority", { priority: rule.priority })}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {rule.conditions.map((condition, i) => (
                          <span key={i} className="px-2 py-0.5 text-[10px] bg-primary/10 text-primary/70 rounded-full font-mono">
                            {condition.attribute} {condition.operator} {String(condition.value)}
                            {condition.negate ? " (NOT)" : ""}
                          </span>
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {Object.entries(rule.variants).map(([variantKey, weight]) => (
                          <span key={variantKey} className="px-2 py-0.5 text-[10px] bg-amber-100 text-amber-700 rounded-full">
                            {variantKey}: {weight}%
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-4 pt-4 border-t border-primary/10">
                <h4 className="font-medium text-primary mb-2">{t("config")}</h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  <ConfigItem label={t("rolloutPercentage")} value={`${flag.rolloutPercentage}%`} />
                  <ConfigItem label={t("dependencies")} value={flag.dependencies.length > 0 ? flag.dependencies.join(", ") : t("none")} />
                  <ConfigItem label={t("conflicts")} value={flag.conflicts.length > 0 ? flag.conflicts.join(", ") : t("none")} />
                  <ConfigItem label={t("tags")} value={flag.tags.length > 0 ? flag.tags.join(", ") : t("none")} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ConfigItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2 rounded-lg bg-white border border-primary/10">
      <span className="text-xs text-primary/50">{label}</span>
      <span className="block text-sm font-mono text-primary/70 mt-0.5">{value}</span>
    </div>
  );
}

function getReasonColor(reason: string): string {
  switch (reason) {
    case "override": return "bg-purple-100 text-purple-700";
    case "targeting_rule": return "bg-blue-100 text-blue-700";
    case "rollout": return "bg-amber-100 text-amber-700";
    case "disabled": return "bg-rose-100 text-rose-700";
    default: return "bg-gray-100 text-gray-700";
  }
}

function FlagRowSkeleton() {
  return (
    <div className="rounded-2xl bg-white border border-primary/10 p-4 animate-pulse">
      <div className="flex items-center gap-4">
        <div className="w-10 h-10 rounded-xl bg-primary/10" />
        <div className="flex-1 space-y-2">
          <div className="h-5 w-1/3 bg-primary/10 rounded" />
          <div className="h-4 w-1/2 bg-primary/10 rounded" />
        </div>
        <div className="h-8 w-24 bg-primary/10 rounded" />
      </div>
    </div>
  );
}

function StatCard({ label, value, icon, color }: { label: string; value: number; icon: React.ReactNode; color: string }) {
  const colorClasses = {
    blue: "bg-blue-100 text-blue-700",
    green: "bg-green-100 text-green-700",
    purple: "bg-purple-100 text-purple-700",
    amber: "bg-amber-100 text-amber-700",
  };
  
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between">
        <div className={`p-2 rounded-xl ${colorClasses[color as keyof typeof colorClasses] || colorClasses.blue}`}>
          {icon}
        </div>
      </div>
      <div className="mt-3">
        <p className="text-2xl font-bold text-primary">{value}</p>
        <p className="text-xs text-primary/50">{label}</p>
      </div>
    </div>
  );
}
