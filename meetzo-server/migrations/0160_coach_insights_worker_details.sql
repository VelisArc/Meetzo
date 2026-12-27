-- Personalized insights are separate from the legacy shared coaching library.
CREATE TABLE IF NOT EXISTS member_coach_insights (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  rule_key TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  strength TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(uid, rule_key)
);
CREATE INDEX IF NOT EXISTS idx_member_coach_insights_uid ON member_coach_insights(uid, updated_at DESC);
-- Preserve member-specific entries from the legacy shared library.
INSERT OR IGNORE INTO member_coach_insights
  (id,uid,rule_key,insight_type,title,content,strength,is_read,created_at,updated_at)
SELECT 'legacy:' || i.id,i.uid,'legacy:' || i.id,i.category,i.title,i.description,
       i.priority,COALESCE(i.is_read,0),i.created_at,i.created_at
FROM ai_coach_insights i JOIN profiles p ON p.uid=i.uid
WHERE i.uid IS NOT NULL;
ALTER TABLE ecosystem_job_runs ADD COLUMN details_json TEXT;
CREATE INDEX IF NOT EXISTS idx_account_activity_uid_created ON account_activity(uid, created_at DESC, id DESC);
