import Database from "better-sqlite3";

const platformFeatureFlags = [
  ["circles_events", "Circles and events", "Interest circles, hosted events and RSVP flows", 1, 100],
  ["speed_dating", "Speed dating", "Scheduled rotating video rounds with mutual opt-in", 1, 100],
  ["compatibility_explanations", "Compatibility explanations", "Explainable compatibility reasons and feedback", 1, 100],
  ["profile_authenticity", "Profile authenticity", "Profile verification review requests", 1, 100],
  ["profile_coach", "Profile coach", "Personalized profile improvement guidance", 1, 100],
  ["date_safety_escalation", "Date safety escalation", "User-approved trusted contact escalation", 1, 100],
  ["privacy_control_center", "Privacy controls", "Discoverability, location and retention controls", 1, 100],
  ["support_tickets", "Support tickets", "In-app support ticket tracking", 1, 100],
  ["chat_scheduled_messages", "Scheduled chat messages", "Plaintext scheduled chat messages", 1, 100],
  ["conversation_tools", "Conversation tools", "Optional user-controlled chat assists", 1, 100],
  ["trust_safety_signals", "Trust and safety signals", "Review-only abuse and scam indicators", 1, 100],
  ["call_safety", "Call safety", "Per-call report, block and reconnect controls", 1, 100],
  ["calendar_integrations", "Calendar integrations", "Calendar links and event reminders", 1, 100],
  ["chat_translation", "Chat translation", "Optional translation provider integration", 0, 0],
  ["voice_transcription", "Voice transcription", "Optional voice transcription provider integration", 0, 0],
] as const;

/** Seed both historical layouts without changing existing admin policy. */
export function seedPlatformFeatureFlags(db: Database.Database): void {
  const columns = db.pragma("table_info(platform_feature_flags)") as Array<{ name: string }>;
  if (columns.length === 0) throw new Error("platform_feature_flags table is missing");

  if (columns.some((column) => column.name === "name")) {
    db.prepare("UPDATE platform_feature_flags SET name = key WHERE name IS NULL OR trim(name) = ''").run();
    const insert = db.prepare(`
      INSERT OR IGNORE INTO platform_feature_flags
        (key, name, description, enabled, rollout_percent, rules_json, updated_at)
      VALUES (?, ?, ?, ?, ?, '{}', datetime('now'))
    `);
    for (const row of platformFeatureFlags) insert.run(...row);
    return;
  }

  const insert = db.prepare(`
    INSERT OR IGNORE INTO platform_feature_flags
      (key, description, enabled, rollout_percent, rules_json, updated_at)
    VALUES (?, ?, ?, ?, '{}', datetime('now'))
  `);
  for (const [key, , description, enabled, rollout] of platformFeatureFlags) {
    insert.run(key, description, enabled, rollout);
  }
}
