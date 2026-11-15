-- Missed-check-in messages are sent only after the plan owner explicitly
-- enables escalation. Existing plans remain opted out.
ALTER TABLE date_safety_plans
  ADD COLUMN trusted_contact_approved INTEGER NOT NULL DEFAULT 0
  CHECK (trusted_contact_approved IN (0, 1));
