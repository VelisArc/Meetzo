-- Meetzo Safety Enhancements Expansion
-- Video verification, emergency SOS, location sharing, background checks, AI safety, consent management

-- Video Verification (live video call with moderator/AI)
CREATE TABLE IF NOT EXISTS video_verifications (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'scheduled', 'in_progress', 'completed', 'failed', 'rejected', 'expired')),
  verification_type TEXT NOT NULL CHECK(verification_type IN ('ai_automated', 'human_moderator', 'hybrid')),
  scheduled_at TEXT,
  started_at TEXT,
  completed_at TEXT,
  moderator_uid TEXT, -- for human verification
  session_recording_url TEXT,
  ai_analysis_json TEXT NOT NULL DEFAULT '{}', -- {liveness_score, face_match_score, document_match_score, risk_flags}
  human_notes TEXT,
  result TEXT CHECK(result IN ('verified', 'rejected', 'inconclusive')),
  rejection_reason TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_verifications_uid ON video_verifications(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_verifications_status ON video_verifications(status, scheduled_at);

-- Emergency SOS System
CREATE TABLE IF NOT EXISTS emergency_contacts (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  phone TEXT NOT NULL,
  email TEXT,
  relationship TEXT NOT NULL CHECK(relationship IN ('family', 'friend', 'partner', 'roommate', 'colleague', 'other')),
  priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 1 AND 5),
  can_receive_location INTEGER NOT NULL DEFAULT 1 CHECK(can_receive_location IN (0,1)),
  can_receive_sos_alerts INTEGER NOT NULL DEFAULT 1 CHECK(can_receive_sos_alerts IN (0,1)),
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK(is_verified IN (0,1)),
  verification_code_hash TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_emergency_contacts_uid ON emergency_contacts(uid, priority);

-- SOS Alerts (triggered by user)
CREATE TABLE IF NOT EXISTS sos_alerts (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK(trigger_type IN ('manual_button', 'shake_gesture', 'voice_command', 'timer_expired', 'check_in_missed', 'automatic_detection')),
  latitude REAL,
  longitude REAL,
  accuracy_meters REAL,
  location_address TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'acknowledged', 'resolved', 'false_alarm', 'cancelled')),
  alert_level INTEGER NOT NULL DEFAULT 3 CHECK(alert_level BETWEEN 1 AND 5), -- 1=low, 5=critical
  message TEXT, -- custom message from user
  audio_recording_url TEXT, -- optional audio evidence
  video_recording_url TEXT, -- optional video evidence
  responders_notified_json TEXT NOT NULL DEFAULT '[]', -- array of {contact_id, notified_at, acknowledged_at}
  emergency_services_contacted INTEGER NOT NULL DEFAULT 0,
  emergency_services_reference TEXT,
  resolved_at TEXT,
  resolved_by TEXT,
  resolution_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sos_alerts_uid ON sos_alerts(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sos_alerts_active ON sos_alerts(status, created_at) WHERE status='active';

-- Location Sharing During Dates (with trusted contacts)
CREATE TABLE IF NOT EXISTS date_location_shares (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL, -- the person on the date
  date_safety_plan_id TEXT, -- references date_safety_plans
  match_id TEXT, -- the match they're meeting
  share_type TEXT NOT NULL CHECK(share_type IN ('live_continuous', 'periodic_checkins', 'arrival_departure_only', 'sos_only')),
  trusted_contact_ids_json TEXT NOT NULL DEFAULT '[]', -- array of emergency_contact ids
  share_start_at TEXT NOT NULL,
  share_end_at TEXT NOT NULL, -- planned end
  actual_end_at TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'active', 'paused', 'ended', 'cancelled')),
  location_updates_json TEXT NOT NULL DEFAULT '[]', -- array of {lat, lon, accuracy, timestamp, battery_level}
  check_in_schedule_json TEXT NOT NULL DEFAULT '[]', -- array of {time, required: boolean}
  missed_checkins INTEGER NOT NULL DEFAULT 0,
  auto_sos_on_missed_checkins INTEGER NOT NULL DEFAULT 3, -- trigger SOS after N missed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_location_shares_uid ON date_location_shares(uid, share_start_at DESC);
CREATE INDEX IF NOT EXISTS idx_date_location_shares_active ON date_location_shares(status, share_start_at) WHERE status IN ('scheduled', 'active');

-- Background Check Integration (placeholder for third-party integration)
CREATE TABLE IF NOT EXISTS background_checks (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  provider TEXT NOT NULL, -- 'checkr', 'sterling', 'first_advantage', 'custom'
  provider_reference_id TEXT NOT NULL,
  check_type TEXT NOT NULL CHECK(check_type IN ('criminal', 'identity', 'sex_offender', 'comprehensive', 'custom')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'failed', 'expired', 'disputed')),
  result TEXT CHECK(result IN ('clear', 'review', 'adverse', 'error')),
  report_url TEXT,
  summary_json TEXT NOT NULL DEFAULT '{}',
  flags_json TEXT NOT NULL DEFAULT '[]',
  cost_cents INTEGER,
  paid_by_uid TEXT, -- who paid (user or platform)
  requested_at TEXT NOT NULL,
  completed_at TEXT,
  expires_at TEXT, -- background checks expire
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_background_checks_uid ON background_checks(uid, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_background_checks_status ON background_checks(status, completed_at);

-- Consent Management (explicit consent for various activities)
CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  consent_type TEXT NOT NULL CHECK(consent_type IN ('data_processing', 'marketing_emails', 'push_notifications', 'location_tracking', 'analytics', 'ai_profiling', 'chat_recording', 'video_call_recording', 'photo_analysis', 'third_party_sharing', 'research_participation', 'matchmaking', 'safety_features', 'emergency_contacts')),
  status TEXT NOT NULL DEFAULT 'granted' CHECK(status IN ('granted', 'denied', 'withdrawn', 'expired')),
  version TEXT NOT NULL DEFAULT '1.0', -- consent form version
  granted_at TEXT,
  denied_at TEXT,
  withdrawn_at TEXT,
  expires_at TEXT, -- for time-limited consent
  ip_address TEXT,
  user_agent TEXT,
  jurisdiction TEXT, -- GDPR, CCPA, etc.
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consent_records_uid ON consent_records(uid, consent_type, status);
CREATE INDEX IF NOT EXISTS idx_consent_records_type ON consent_records(consent_type, status, updated_at);

-- Safety Resources & Education
CREATE TABLE IF NOT EXISTS safety_resources (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('dating_safety', 'online_safety', 'meeting_safety', 'digital_security', 'emotional_wellbeing', 'reporting', 'legal_rights', 'crisis_resources', 'community_guidelines')),
  content_type TEXT NOT NULL CHECK(content_type IN ('article', 'video', 'infographic', 'checklist', 'quiz', 'interactive', 'hotline')),
  content_url TEXT, -- external URL or internal content key
  content_json TEXT NOT NULL DEFAULT '{}', -- structured content for interactive types
  language TEXT NOT NULL DEFAULT 'en',
  region TEXT, -- country/region specific
  is_featured INTEGER NOT NULL DEFAULT 0 CHECK(is_featured IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  helpful_votes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_resources_category ON safety_resources(category, language, is_featured DESC, display_order);

-- User Safety Resource Interactions
CREATE TABLE IF NOT EXISTS user_safety_interactions (
  uid TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  interaction_type TEXT NOT NULL CHECK(interaction_type IN ('viewed', 'completed', 'bookmarked', 'shared', 'rated_helpful', 'rated_not_helpful')),
  time_spent_seconds INTEGER,
  completed_at TEXT,
  PRIMARY KEY(uid, resource_id, interaction_type)
);
CREATE INDEX IF NOT EXISTS idx_user_safety_interactions_uid ON user_safety_interactions(uid, completed_at DESC);

-- Safety Score (user's safety reputation)
CREATE TABLE IF NOT EXISTS user_safety_scores (
  uid TEXT PRIMARY KEY,
  overall_score REAL NOT NULL DEFAULT 50 CHECK(overall_score BETWEEN 0 AND 100),
  verification_score REAL NOT NULL DEFAULT 0, -- 0-100
  behavior_score REAL NOT NULL DEFAULT 50, -- based on reports, blocks, moderation
  engagement_score REAL NOT NULL DEFAULT 50, -- response rates, conversation quality
  community_score REAL NOT NULL DEFAULT 50, -- event participation, helpfulness
  safety_training_completed INTEGER NOT NULL DEFAULT 0,
  last_incident_at TEXT,
  incident_count INTEGER NOT NULL DEFAULT 0,
  positive_feedback_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Date Safety Check-ins (automated during dates)
CREATE TABLE IF NOT EXISTS date_checkins (
  id TEXT PRIMARY KEY,
  date_safety_plan_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  scheduled_at TEXT NOT NULL,
  checkin_type TEXT NOT NULL CHECK(checkin_type IN ('arrival', 'periodic', 'departure', 'custom')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'responded_safe', 'responded_unsafe', 'missed', 'sos_triggered')),
  responded_at TEXT,
  location_lat REAL,
  location_lon REAL,
  location_accuracy REAL,
  response_method TEXT CHECK(response_method IN ('app_button', 'sms_reply', 'voice_call', 'auto_gps', 'widget')),
  battery_level INTEGER,
  network_type TEXT, -- 'wifi', 'cellular', 'offline'
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_checkins_plan ON date_checkins(date_safety_plan_id, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_date_checkins_uid ON date_checkins(uid, scheduled_at DESC);

-- Stalking/Harassment Detection (pattern analysis)
CREATE TABLE IF NOT EXISTS safety_pattern_alerts (
  id TEXT PRIMARY KEY,
  target_uid TEXT NOT NULL, -- potential victim
  source_uid TEXT NOT NULL, -- potential perpetrator
  pattern_type TEXT NOT NULL CHECK(pattern_type IN ('excessive_profile_views', 'repeated_matching_attempts', 'cross_platform_contact', 'location_proximity', 'message_flooding', 'account_cycling', 'coordinated_harassment')),
  severity INTEGER NOT NULL CHECK(severity BETWEEN 1 AND 5),
  evidence_json TEXT NOT NULL DEFAULT '{}',
  detection_method TEXT NOT NULL CHECK(detection_method IN ('automated_ml', 'user_report', 'moderator_review', 'pattern_matching')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'investigating', 'action_taken', 'dismissed', 'false_positive')),
  assigned_moderator_uid TEXT,
  action_taken_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_pattern_target ON safety_pattern_alerts(target_uid, status, severity DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_safety_pattern_source ON safety_pattern_alerts(source_uid, status, created_at);
