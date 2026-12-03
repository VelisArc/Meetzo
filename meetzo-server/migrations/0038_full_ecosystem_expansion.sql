-- Meetzo ecosystem expansion: communities, events, speed dating, safety,
-- support, experimentation, moderation signals and durable work.

CREATE TABLE IF NOT EXISTS circles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 2000),
  topic TEXT NOT NULL CHECK(length(topic) BETWEEN 2 AND 40),
  tags TEXT NOT NULL DEFAULT '[]',
  owner_uid TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','private')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','archived')),
  member_limit INTEGER NOT NULL DEFAULT 500 CHECK(member_limit BETWEEN 2 AND 5000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_circles_status_topic ON circles(status, topic, created_at DESC);

CREATE TABLE IF NOT EXISTS circle_members (
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','moderator','member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','removed','banned')),
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(circle_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_circle_members_uid ON circle_members(uid, status, joined_at DESC);

CREATE TABLE IF NOT EXISTS community_events (
  id TEXT PRIMARY KEY,
  circle_id TEXT,
  host_uid TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 4000),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  venue_type TEXT NOT NULL DEFAULT 'online' CHECK(venue_type IN ('online','public_place')),
  venue_label TEXT NOT NULL DEFAULT '' CHECK(length(venue_label) <= 200),
  venue_url TEXT NOT NULL DEFAULT '' CHECK(length(venue_url) <= 1000),
  capacity INTEGER NOT NULL DEFAULT 50 CHECK(capacity BETWEEN 2 AND 5000),
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft','published','cancelled','completed')),
  checkin_token_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_community_events_start ON community_events(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_community_events_circle ON community_events(circle_id, status, starts_at);
CREATE INDEX IF NOT EXISTS idx_community_events_host ON community_events(host_uid, starts_at DESC);

CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('going','waitlisted','checked_in','cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  checked_in_at TEXT,
  PRIMARY KEY(event_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_event_rsvps_uid ON event_rsvps(uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_rsvps_waitlist ON event_rsvps(event_id, status, created_at);

CREATE TABLE IF NOT EXISTS event_messages (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 4000),
  created_at TEXT NOT NULL,
  edited_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_messages_order ON event_messages(event_id, created_at, id);

CREATE TABLE IF NOT EXISTS speed_date_sessions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  host_uid TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  round_seconds INTEGER NOT NULL DEFAULT 180 CHECK(round_seconds BETWEEN 60 AND 600),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','lobby','active','completed','cancelled')),
  current_round INTEGER NOT NULL DEFAULT 0,
  round_started_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_speed_sessions_status ON speed_date_sessions(status, starts_at);

CREATE TABLE IF NOT EXISTS speed_date_participants (
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'joined' CHECK(status IN ('joined','withdrawn','removed')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY(session_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_speed_participants_uid ON speed_date_participants(uid, status, joined_at DESC);

CREATE TABLE IF NOT EXISTS speed_date_rounds (
  session_id TEXT NOT NULL,
  round_no INTEGER NOT NULL,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','active','completed','cancelled')),
  PRIMARY KEY(session_id, round_no, uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_speed_round_pair ON speed_date_rounds(session_id, round_no, starts_at);

CREATE TABLE IF NOT EXISTS speed_date_votes (
  session_id TEXT NOT NULL,
  round_no INTEGER NOT NULL,
  uid TEXT NOT NULL,
  choice TEXT NOT NULL CHECK(choice IN ('interested','pass')),
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, round_no, uid)
);

CREATE TABLE IF NOT EXISTS compatibility_feedback (
  uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  feedback TEXT NOT NULL CHECK(feedback IN ('useful','not_useful')),
  reason_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY(uid, target_uid)
);
CREATE INDEX IF NOT EXISTS idx_compatibility_feedback_target ON compatibility_feedback(target_uid, feedback);

CREATE TABLE IF NOT EXISTS trusted_contacts (
  id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  email TEXT NOT NULL,
  invite_token_hash TEXT NOT NULL UNIQUE,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(owner_uid, email)
);
CREATE INDEX IF NOT EXISTS idx_trusted_contacts_owner ON trusted_contacts(owner_uid, revoked_at, created_at DESC);
ALTER TABLE date_safety_plans ADD COLUMN trusted_contact_id TEXT;
ALTER TABLE date_safety_plans ADD COLUMN escalation_token_hash TEXT;
ALTER TABLE date_safety_plans ADD COLUMN escalation_sent_at TEXT;
CREATE INDEX IF NOT EXISTS idx_date_safety_escalation ON date_safety_plans(status, scheduled_at, escalation_sent_at);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('account','billing','safety','bug','other')),
  subject TEXT NOT NULL CHECK(length(subject) BETWEEN 3 AND 160),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','waiting_user','waiting_support','resolved','closed')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_uid ON support_tickets(uid, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_queue ON support_tickets(status, priority, updated_at);

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  author_role TEXT NOT NULL CHECK(author_role IN ('member','support')),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 8000),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_order ON support_ticket_messages(ticket_id, created_at, id);

CREATE TABLE IF NOT EXISTS platform_feature_flags (
  key TEXT PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  rollout_percent INTEGER NOT NULL DEFAULT 0 CHECK(rollout_percent BETWEEN 0 AND 100),
  rules_json TEXT NOT NULL DEFAULT '{}',
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_experiments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  variants_json TEXT NOT NULL,
  primary_metric TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','running','paused','completed')),
  starts_at TEXT,
  ends_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS platform_experiment_assignments (
  experiment_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  variant TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  PRIMARY KEY(experiment_id, uid),
  FOREIGN KEY (experiment_id) REFERENCES platform_experiments(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_platform_experiment_assignments_variant
  ON platform_experiment_assignments(experiment_id, variant);

CREATE TABLE IF NOT EXISTS moderation_signals (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('report','message','profile','system')),
  signal_code TEXT NOT NULL,
  severity INTEGER NOT NULL CHECK(severity BETWEEN 1 AND 5),
  evidence_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed','actioned')),
  created_at TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_moderation_signals_queue ON moderation_signals(status, severity DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_moderation_signals_uid ON moderation_signals(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_messages (
  id TEXT PRIMARY KEY,
  sender_uid TEXT NOT NULL,
  recipient_uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  message_id TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 32000),
  deliver_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','delivered','cancelled','failed')),
  created_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due ON scheduled_messages(status, deliver_at);

CREATE TABLE IF NOT EXISTS durable_jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  run_at TEXT NOT NULL,
  locked_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_durable_jobs_due ON durable_jobs(status, run_at);

ALTER TABLE profiles ADD COLUMN voice_intro_url TEXT;
ALTER TABLE profiles ADD COLUMN voice_intro_updated_at TEXT;
