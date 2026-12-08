-- Date Debrief
-- Post-date feedback, ratings, insights, improvement suggestions

CREATE TABLE IF NOT EXISTS date_debriefs (
  id TEXT PRIMARY KEY,
  date_plan_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  partner_uid TEXT NOT NULL,
  overall_rating INTEGER NOT NULL CHECK(overall_rating BETWEEN 1 AND 5),
  chemistry_rating INTEGER NOT NULL CHECK(chemistry_rating BETWEEN 1 AND 5),
  conversation_rating INTEGER NOT NULL CHECK(conversation_rating BETWEEN 1 AND 5),
  connection_rating INTEGER NOT NULL CHECK(connection_rating BETWEEN 1 AND 5),
  would_see_again INTEGER NOT NULL CHECK(would_see_again IN (0,1)),
  feedback TEXT,
  highlights TEXT NOT NULL DEFAULT '[]',
  red_flags TEXT NOT NULL DEFAULT '[]',
  ai_insights TEXT NOT NULL DEFAULT '{}',
  is_shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (date_plan_id) REFERENCES date_plans(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (partner_uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(date_plan_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_date_debriefs_partner ON date_debriefs(partner_uid);
