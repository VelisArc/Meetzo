import { apiFetch } from "@/lib/database";

export type ProductMetric = "profile_view" | "first_reply" | "meaningful_conversation" | "report_submitted" | "event_rsvp" | "speed_date_opt_in" | "compatibility_feedback";

const FEATURE_FOR_METRIC: Record<ProductMetric, string> = {
  profile_view: "profile_coach",
  first_reply: "conversation_tools",
  meaningful_conversation: "conversation_tools",
  report_submitted: "trust_safety_signals",
  event_rsvp: "circles_events",
  speed_date_opt_in: "speed_dating",
  compatibility_feedback: "compatibility_explanations",
};

const pendingMetrics = new Map<string, Promise<void>>();

/** Records only allow-listed event names and a per-user stable context hash; no message or profile content leaves the screen. */
export async function recordProductMetric(eventKey: ProductMetric, contextId: string, uid: string): Promise<void> {
  if (typeof window === "undefined" || !uid || !contextId) return;
  const dedupeKey = `meetzo:metric:v1:${uid}:${eventKey}:${contextId}`;
  const existing = pendingMetrics.get(dedupeKey);
  if (existing) return existing;
  const pending = (async () => {
    try {
      if (localStorage.getItem(dedupeKey)) return;
      const response = await apiFetch("/api/experiments");
      if (!response.ok) return;
      const assignments = await response.json() as Array<{ experimentId: string; featureKey: string }>;
      const relevant = assignments.filter((assignment) => assignment.featureKey === FEATURE_FOR_METRIC[eventKey]).slice(0, 20);
      let recorded = false;
      for (const assignment of relevant) {
        const result = await apiFetch("/api/experiments/events", { method: "POST", body: JSON.stringify({ experimentId: assignment.experimentId, eventKey }) });
        recorded ||= result.ok;
      }
      if (recorded) localStorage.setItem(dedupeKey, new Date().toISOString());
    } catch { /* Product insights are best effort and never block the user action. */ }
  })();
  pendingMetrics.set(dedupeKey, pending);
  try { await pending; } finally { pendingMetrics.delete(dedupeKey); }
}
