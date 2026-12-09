-- Track the first in-date safety check-in prompt separately from the existing
-- post-date reminder so each phase has independent retry and dedupe state.
ALTER TABLE date_safety_plans
  ADD COLUMN checkin_prompt_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE date_safety_plans
  ADD COLUMN checkin_prompt_claimed_at TEXT;
ALTER TABLE date_safety_plans
  ADD COLUMN checkin_prompt_sent_at TEXT;

CREATE INDEX IF NOT EXISTS idx_date_safety_checkin_prompt_due
  ON date_safety_plans (status, checkin_prompt_sent_at, scheduled_at);
