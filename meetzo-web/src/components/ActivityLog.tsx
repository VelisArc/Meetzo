"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Calendar, History } from "lucide-react";
import { useActivityLog } from "@/hooks/useActivityLog";

interface ActivityLogProps {
  title?: string;
  limit?: number;
}

const ACTION_ICONS: Record<string, string> = {
  login: "🔑",
  logout: "🚪",
  profile_updated: "✏️",
  password_changed: "🔒",
  email_verified: "📧",
  photo_added: "📸",
  photo_removed: "🗑️",
  match_created: "💘",
  match_unmatched: "💔",
  message_sent: "💬",
  message_deleted: "🗑️",
  block_added: "🚫",
  block_removed: "✅",
  swipe_rewind: "↩️",
  premium_upgraded: "💎",
  referral_applied: "🎁",
  data_export_requested: "📥",
};

/** Action keys are server-owned identifiers; translate the known ones and
 *  fall back to a humanized token for anything the API adds later. */
function humanizeAction(action: string): string {
  return action.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function ActivityLog({ title, limit = 50 }: ActivityLogProps) {
  const t = useTranslations("settingsHub.activity");
  const [actionFilter, setActionFilter] = useState<string | null>(null);
  const { data, isLoading, error, fetchNextPage, hasNextPage, isFetchingNextPage } = useActivityLog(actionFilter || undefined, true, limit);

  const activities = data?.pages?.flatMap((page) => page.activities) || [];
  const hasMore = hasNextPage ?? false;
  const uniqueActions = Array.from(new Set(activities.map((activity) => activity.action)));
  const filteredActivities = actionFilter ? activities.filter((activity) => activity.action === actionFilter) : activities;

  const actionLabel = (action: string): string => {
    try {
      return t(`actions.${action}`);
    } catch {
      return humanizeAction(action);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-base font-semibold text-slate-900">{title ?? t("title")}</h3>
        <History className="h-5 w-5 text-slate-400" />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActionFilter(null)}
          className={`rounded-full px-3 py-1 text-sm transition-colors ${
            actionFilter === null ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          {t("all")}
        </button>
        {uniqueActions.slice(0, 10).map((action) => (
          <button
            key={action}
            type="button"
            onClick={() => setActionFilter(actionFilter === action ? null : action)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm transition-colors ${
              actionFilter === action ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <span aria-hidden>{ACTION_ICONS[action] ?? "📋"}</span>
            <span>{actionLabel(action)}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {t("loadFailed")}
        </div>
      )}

      {isLoading && activities.length === 0 ? (
        <div className="animate-pulse space-y-3">
          {[...Array(4)].map((_, index) => (
            <div key={index} className="flex items-start gap-3">
              <div className="h-8 w-8 rounded bg-slate-200" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-2/3 rounded bg-slate-200" />
                <div className="h-3 w-1/3 rounded bg-slate-200" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredActivities.length === 0 ? (
        <div className="py-8 text-center">
          <Calendar className="mx-auto mb-3 h-10 w-10 text-slate-300" />
          <p className="text-sm text-slate-500">{t("empty")}</p>
        </div>
      ) : (
        <div className="max-h-96 space-y-2.5 overflow-y-auto">
          {filteredActivities.map((activity) => (
            <div key={activity.id} className="rounded-lg border border-slate-200 p-3 transition-colors hover:bg-slate-50">
              <div className="flex items-start gap-3">
                <span className="text-xl" aria-hidden>{ACTION_ICONS[activity.action] ?? "📋"}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">{actionLabel(activity.action)}</p>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {new Date(activity.created_at).toLocaleString()}
                    </span>
                  </div>
                  {activity.entity_type && activity.entity_id && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      {activity.entity_type}: {activity.entity_id.slice(0, 24)}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={() => { void fetchNextPage(); }}
          disabled={isFetchingNextPage}
          className="mt-4 w-full py-2 text-sm font-medium text-slate-900 hover:underline disabled:opacity-50"
        >
          {isFetchingNextPage ? t("loading") : t("loadMore")}
        </button>
      )}
    </div>
  );
}