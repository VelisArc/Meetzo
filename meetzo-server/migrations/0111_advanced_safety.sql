-- Advanced Safety & Verification Database Tables
-- Video verification, background checks, incidents, emergency contacts, date safety, risk alerts

-- Video Verifications
CREATE TABLE IF NOT EXISTS video_verifications (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_review', 'approved', 'rejected', 'expired')),
  video_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  verification_code TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  rejection_reason TEXT,
  expires_at TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_video_verifications_status ON video_verifications(status, submitted_at DESC);

-- Background Checks
CREATE TABLE IF NOT EXISTS background_checks (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('criminal', 'identity', 'sex_offender', 'global_watchlist', 'employment', 'education')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed', 'failed', 'expired')),
  provider TEXT NOT NULL,
  provider_reference_id TEXT NOT NULL,
  result_json TEXT,
  requested_at TEXT NOT NULL,
  completed_at TEXT,
  expires_at TEXT,
  cost INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_background_checks_status ON background_checks(status, requested_at DESC);

-- Safety Incidents
CREATE TABLE IF NOT EXISTS safety_incidents (
  id TEXT PRIMARY KEY,
  reporter_uid TEXT NOT NULL,
  reported_uid TEXT,
  type TEXT NOT NULL CHECK(type IN ('harassment', 'abuse', 'scam', 'fake_profile', 'inappropriate_content', 'threat', 'violence', 'sexual_misconduct', 'minor_safety', 'privacy_violation', 'other')),
  severity TEXT NOT NULL CHECK(severity IN ('low', 'medium', 'high', 'critical')),
  description TEXT NOT NULL,
  evidence_urls_json TEXT NOT NULL DEFAULT '[]',
  match_id TEXT,
  message_id TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'investigating', 'resolved', 'dismissed', 'escalated')),
  assigned_to TEXT,
  resolution TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_safety_incidents_reporter ON safety_incidents(reporter_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_incidents_reported ON safety_incidents(reported_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_incidents_status ON safety_incidents(status, severity, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_incidents_match ON safety_incidents(match_id, created_at DESC);

-- Emergency Contacts
CREATE TABLE IF NOT EXISTS emergency_contacts (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  relationship TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 0,
  verification_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Safety Check-ins
CREATE TABLE IF NOT EXISTS safety_checkins (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('scheduled', 'manual', 'emergency', 'date_safety')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'checked_in', 'missed', 'emergency_triggered')),
  scheduled_at TEXT NOT NULL,
  checked_in_at TEXT,
  location_json TEXT,
  date_safety_plan_id TEXT,
  emergency_contacts_notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_checkins_user ON safety_checkins(user_uid, status, scheduled_at ASC);
CREATE INDEX IF NOT EXISTS idx_safety_checkins_plan ON safety_checkins(date_safety_plan_id, scheduled_at ASC);

-- Date Safety Plans
CREATE TABLE IF NOT EXISTS date_safety_plans (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  match_uid TEXT,
  title TEXT NOT NULL,
  date_time TEXT NOT NULL,
  location TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  transport_plan TEXT NOT NULL CHECK(transport_plan IN ('drive_self', 'rideshare', 'public_transit', 'walk', 'other')),
  transport_details TEXT,
  checkin_schedule_json TEXT NOT NULL DEFAULT '[]',
  emergency_contacts_json TEXT NOT NULL DEFAULT '[]',
  share_with_match INTEGER NOT NULL DEFAULT 0,
  share_token TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'active', 'completed', 'cancelled', 'emergency')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_safety_plans_share ON date_safety_plans(share_token);

-- Safety Scores
CREATE TABLE IF NOT EXISTS safety_scores (
  user_uid TEXT PRIMARY KEY,
  overall_score INTEGER NOT NULL CHECK(overall_score BETWEEN 0 AND 100),
  factors_json TEXT NOT NULL DEFAULT '[]',
  badges_json TEXT NOT NULL DEFAULT '[]',
  last_updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_scores_overall ON safety_scores(overall_score DESC);

-- Risk Alerts
CREATE TABLE IF NOT EXISTS risk_alerts (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('location_deviation', 'missed_checkin', 'suspicious_activity', 'content_flag', 'behavioral_anomaly', 'network_anomaly')),
  severity TEXT NOT NULL CHECK(severity IN ('info', 'warning', 'high', 'critical')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{}',
  auto_resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  acknowledged_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_risk_alerts_user ON risk_alerts(user_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_risk_alerts_unacked ON risk_alerts(user_uid, acknowledged_at) WHERE acknowledged_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_risk_alerts_severity ON risk_alerts(severity, created_at DESC);

-- Safety Audit Log (for compliance)
CREATE TABLE IF NOT EXISTS safety_audit_log (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_audit_user ON safety_audit_log(user_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_audit_action ON safety_audit_log(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_audit_resource ON safety_audit_log(resource_type, resource_id);
