"use client";

import { useEffect, useState } from "react";
import { SpotlightAnalytics } from "@/components/SpotlightAnalytics";
import { getApiUrl } from "@/lib/api";
import { TrendingUp, BarChart3, Download, Users, MessageCircle } from "lucide-react";

interface SpotlightSessionOption {
  id: string;
  status: string;
  duration_min: number;
  impressions: number;
  taps: number;
  started_at: string;
}

export default function SpotlightAnalyticsPage() {
  const [spotlightId, setSpotlightId] = useState("");
  const [draftSpotlightId, setDraftSpotlightId] = useState("");
  const [daysNum, setDaysNum] = useState(30);
  const [spotlights, setSpotlights] = useState<SpotlightSessionOption[]>([]);
  const [spotlightsError, setSpotlightsError] = useState(false);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams(window.location.search);
    const id = query.get("spotlightId")?.trim() || "";
    const requestedDays = Number(query.get("days"));
    setSpotlightId(id);
    setDraftSpotlightId(id);
    if ([7, 14, 30, 60, 90].includes(requestedDays)) setDaysNum(requestedDays);
    void fetch(getApiUrl("/api/me/spotlight-analytics"), { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Spotlight history unavailable");
        return response.json() as Promise<{ spotlights?: SpotlightSessionOption[] }>;
      })
      .then((data) => {
        if (active) setSpotlights(Array.isArray(data.spotlights) ? data.spotlights : []);
      })
      .catch(() => {
        if (active) setSpotlightsError(true);
      });
    return () => { active = false; };
  }, []);

  const applyQuery = (id: string, days: number) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("spotlightId", id);
    else url.searchParams.delete("spotlightId");
    url.searchParams.set("days", String(days));
    window.history.replaceState(null, "", url);
  };

  const viewAnalytics = () => {
    const id = draftSpotlightId.trim();
    if (!id) return;
    setSpotlightId(id);
    applyQuery(id, daysNum);
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
              Spotlight Analytics
            </h1>
            <p className="text-gray-600 dark:text-gray-400 mt-1">
              Monitor the performance of your Spotlight placements
            </p>
          </div>
          
          <div className="flex items-center space-x-3">
            <select 
              className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800"
              value={daysNum.toString()}
              onChange={(event) => {
                const nextDays = Number(event.target.value);
                setDaysNum(nextDays);
                applyQuery(spotlightId, nextDays);
              }}
            >
              <option value="7">Last 7 days</option>
              <option value="14">Last 14 days</option>
              <option value="30">Last 30 days</option>
              <option value="60">Last 60 days</option>
              <option value="90">Last 90 days</option>
            </select>
            
            <button onClick={() => window.print()} className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              <Download className="w-4 h-4" />
              <span>Export Report</span>
            </button>
          </div>
        </div>

        {/* Spotlight Filter */}
        {!spotlightId && (
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              View Spotlight Analytics
            </h2>
            <p className="text-gray-600 dark:text-gray-400 mb-4">
              Select a spotlight to view detailed analytics
            </p>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {spotlights.length > 0 && (
                <div className="md:col-span-3">
                  <label htmlFor="spotlight-session" className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Your Spotlight sessions
                  </label>
                  <select
                    id="spotlight-session"
                    value={draftSpotlightId}
                    onChange={(event) => setDraftSpotlightId(event.target.value)}
                    className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2 dark:border-gray-600 dark:bg-gray-800"
                  >
                    <option value="">Choose a session</option>
                    {spotlights.map((spotlight) => (
                      <option key={spotlight.id} value={spotlight.id}>
                        {new Date(spotlight.started_at).toLocaleString()} · {spotlight.duration_min} min · {spotlight.impressions} impressions
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="col-span-2">
                <input
                  type="text"
                  value={draftSpotlightId}
                  onChange={(event) => setDraftSpotlightId(event.target.value)}
                  placeholder="Enter Spotlight ID or paste link..."
                  className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800"
                />
              </div>
              <button onClick={viewAnalytics} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                View Analytics
              </button>
            </div>
            {spotlightsError && (
              <p className="mt-3 text-sm text-red-600" role="status">Could not load your Spotlight sessions. You can still enter a session ID.</p>
            )}
          </div>
        )}

        {/* Spotlight Analytics Component */}
        {spotlightId ? (
          <SpotlightAnalytics spotlightId={spotlightId} periodDays={daysNum} />
        ) : (
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
            <div className="text-center py-12">
              <TrendingUp className="w-12 h-12 text-gray-400 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                No Spotlight Selected
              </h3>
              <p className="text-gray-500 dark:text-gray-400 mb-4">
                Select a spotlight above to view analytics
              </p>
              <div className="grid grid-cols-3 gap-4 max-w-md mx-auto">
                <div className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded">
                  <BarChart3 className="w-6 h-6 text-blue-500 mx-auto mb-2" />
                  <p className="text-xs text-gray-600 dark:text-gray-400">Impressions</p>
                </div>
                <div className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded">
                  <Users className="w-6 h-6 text-green-500 mx-auto mb-2" />
                  <p className="text-xs text-gray-600 dark:text-gray-400">Profile Views</p>
                </div>
                <div className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded">
                  <MessageCircle className="w-6 h-6 text-pink-500 mx-auto mb-2" />
                  <p className="text-xs text-gray-600 dark:text-gray-400">Matches</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
