-- Completion tables and state needed by the ecosystem APIs.
ALTER TABLE speed_date_rounds ADD COLUMN call_match_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_speed_round_call_id
  ON speed_date_rounds(call_match_id) WHERE call_match_id IS NOT NULL;
ALTER TABLE community_events ADD COLUMN ticket_url TEXT NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN voice_intro_mime TEXT;
ALTER TABLE date_safety_plans ADD COLUMN escalation_claimed_at TEXT;
ALTER TABLE date_safety_plans ADD COLUMN escalation_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE trusted_contacts ADD COLUMN invite_expires_at TEXT;

CREATE TABLE IF NOT EXISTS event_interest_votes (
  event_id TEXT NOT NULL,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  choice TEXT NOT NULL CHECK(choice IN ('interested','pass')),
  created_at TEXT NOT NULL,
  PRIMARY KEY(event_id, from_uid, to_uid),
  CHECK(from_uid <> to_uid)
);
CREATE INDEX IF NOT EXISTS idx_event_interest_pair ON event_interest_votes(event_id, to_uid, choice);

CREATE TABLE IF NOT EXISTS profile_verification_requests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('selfie_challenge','detail_review')),
  challenge TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified','rejected','withdrawn')),
  reviewer_uid TEXT,
  reviewer_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_verification_queue ON profile_verification_requests(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_verification_pending ON profile_verification_requests(uid, kind) WHERE status='pending';

CREATE TABLE IF NOT EXISTS user_privacy_preferences (
  uid TEXT PRIMARY KEY,
  discoverable INTEGER NOT NULL DEFAULT 1 CHECK(discoverable IN (0,1)),
  location_visibility TEXT NOT NULL DEFAULT 'city' CHECK(location_visibility IN ('hidden','city','approximate')),
  chat_retention_days INTEGER NOT NULL DEFAULT 365 CHECK(chat_retention_days BETWEEN 30 AND 3650),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS moderation_audit (
  id TEXT PRIMARY KEY,
  actor_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_moderation_audit_recent ON moderation_audit(created_at DESC);
ALTER TABLE moderation_signals ADD COLUMN context_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_open_message_signal_dedupe
  ON moderation_signals(uid,signal_code,evidence_hash) WHERE source='message' AND status='open';

CREATE TABLE IF NOT EXISTS experiment_events (
  id TEXT PRIMARY KEY,
  experiment_id TEXT,
  uid TEXT NOT NULL,
  event_key TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_experiment_events_key_time ON experiment_events(event_key,created_at);
CREATE INDEX IF NOT EXISTS idx_experiment_events_exp_variant ON experiment_events(experiment_id,variant,event_key);

CREATE TABLE IF NOT EXISTS ecosystem_job_runs (
  id TEXT PRIMARY KEY,
  worker TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK(status IN ('running','ok','degraded','failed')),
  processed INTEGER NOT NULL DEFAULT 0,
  error_code TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_ecosystem_job_runs_recent ON ecosystem_job_runs(worker, started_at DESC);

INSERT OR IGNORE INTO platform_feature_flags(key,description,enabled,rollout_percent,rules_json,updated_at) VALUES
  ('circles_events','Interest circles, hosted events and RSVP flows',1,100,'{}',datetime('now')),
  ('speed_dating','Scheduled rotating video rounds with mutual opt-in',1,100,'{}',datetime('now')),
  ('compatibility_explanations','Explainable compatibility reasons and feedback',1,100,'{}',datetime('now')),
  ('profile_authenticity','Profile verification review requests',1,100,'{}',datetime('now')),
  ('profile_coach','Personalized profile improvement guidance',1,100,'{}',datetime('now')),
  ('date_safety_escalation','User-approved trusted contact escalation',1,100,'{}',datetime('now')),
  ('privacy_control_center','Discoverability, location and retention controls',1,100,'{}',datetime('now')),
  ('support_tickets','In-app support ticket tracking',1,100,'{}',datetime('now')),
  ('chat_scheduled_messages','Plaintext scheduled chat messages',1,100,'{}',datetime('now')),
  ('conversation_tools','Optional user-controlled chat assists',1,100,'{}',datetime('now')),
  ('trust_safety_signals','Review-only abuse and scam indicators',1,100,'{}',datetime('now')),
  ('call_safety','Per-call report, block and reconnect controls',1,100,'{}',datetime('now')),
  ('calendar_integrations','Calendar links and event reminders',1,100,'{}',datetime('now')),
  ('chat_translation','Optional translation provider integration',0,0,'{}',datetime('now')),
  ('voice_transcription','Optional voice transcription provider integration',0,0,'{}',datetime('now'));
