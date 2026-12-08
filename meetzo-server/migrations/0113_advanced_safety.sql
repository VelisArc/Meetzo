-- Advanced Safety & Verification System
-- Identity verification, background checks, safety scores, emergency contacts, location sharing, reporting

CREATE TABLE IF NOT EXISTS identity_verifications (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('basic','enhanced','premium','government')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','in_review','approved','rejected','expired','revoked')),
  document_type TEXT NOT NULL CHECK(document_type IN ('passport','drivers_license','national_id','other')),
  document_front_url TEXT NOT NULL,
  document_back_url TEXT,
  selfie_url TEXT NOT NULL,
  liveness_video_url TEXT,
  extracted_data TEXT NOT NULL DEFAULT '{}', -- JSON
  verification_result TEXT NOT NULL DEFAULT '{}', -- JSON
  provider TEXT NOT NULL DEFAULT 'internal' CHECK(provider IN ('internal','jumio','onfido','veriff','stripe_identity','persona')),
  provider_reference TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_uid ON identity_verifications(uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_status ON identity_verifications(status, created_at);

CREATE TABLE IF NOT EXISTS background_checks (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('criminal','sex_offender','sanctions','global_watchlist','employment','education','comprehensive')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','in_progress','completed','failed','cancelled')),
  provider TEXT NOT NULL DEFAULT 'internal' CHECK(provider IN ('checkr','sterling','hireright','internal','worldcheck','dow_jones')),
  provider_reference TEXT,
  scope TEXT NOT NULL DEFAULT '[]',
  jurisdictions TEXT NOT NULL DEFAULT '[]',
  results TEXT NOT NULL DEFAULT '{}',
  adjudication TEXT NOT NULL DEFAULT 'clear' CHECK(adjudication IN ('clear','consider','adverse','manual_review')),
  completed_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_background_checks_uid ON background_checks(uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_background_checks_expires ON background_checks(expires_at);

CREATE TABLE IF NOT EXISTS safety_scores (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  overall INTEGER NOT NULL CHECK(overall BETWEEN 0 AND 100),
  identity_score INTEGER NOT NULL CHECK(identity_score BETWEEN 0 AND 100),
  background_score INTEGER NOT NULL CHECK(background_score BETWEEN 0 AND 100),
  behavioral_score INTEGER NOT NULL CHECK(behavioral_score BETWEEN 0 AND 100),
  social_score INTEGER NOT NULL CHECK(social_score BETWEEN 0 AND 100),
  reporting_score INTEGER NOT NULL CHECK(reporting_score BETWEEN 0 AND 100),
  badges TEXT NOT NULL DEFAULT '[]',
  risk_factors TEXT NOT NULL DEFAULT '[]',
  trend TEXT NOT NULL DEFAULT 'stable' CHECK(trend IN ('improving','stable','declining')),
  calculated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_scores_overall ON safety_scores(overall DESC);

CREATE TABLE IF NOT EXISTS safety_score_history (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  overall INTEGER NOT NULL CHECK(overall BETWEEN 0 AND 100),
  components TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_score_history_uid ON safety_score_history(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS safety_badges (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  badge_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('verification','behavior','community','longevity')),
  tier TEXT NOT NULL CHECK(tier IN ('bronze','silver','gold','platinum')),
  earned_at TEXT NOT NULL,
  UNIQUE(uid, badge_id)
);
CREATE INDEX IF NOT EXISTS idx_safety_badges_uid ON safety_badges(uid, earned_at DESC);

CREATE TABLE IF NOT EXISTS safety_risk_factors (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  factor TEXT NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high','critical')),
  description TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  mitigated INTEGER NOT NULL DEFAULT 0 CHECK(mitigated IN (0,1)),
  mitigation_actions TEXT NOT NULL DEFAULT '[]',
  mitigated_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_risk_factors_uid ON safety_risk_factors(uid, mitigated, severity DESC);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  can_receive_location INTEGER NOT NULL DEFAULT 1 CHECK(can_receive_location IN (0,1)),
  can_receive_alerts INTEGER NOT NULL DEFAULT 1 CHECK(can_receive_alerts IN (0,1)),
  priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 1 AND 5),
  verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_emergency_contacts_uid ON emergency_contacts(uid, priority);

CREATE TABLE IF NOT EXISTS location_shares (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  contact_ids TEXT NOT NULL DEFAULT '[]',
  type TEXT NOT NULL CHECK(type IN ('live','check_in','scheduled','emergency')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','ended','expired')),
  started_at TEXT NOT NULL,
  ends_at TEXT,
  current_location TEXT, -- JSON
  check_ins TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_location_shares_uid ON location_shares(uid, status, started_at DESC);

CREATE TABLE IF NOT EXISTS safety_reports (
  id TEXT PRIMARY KEY,
  reporter_uid TEXT NOT NULL,
  reported_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('harassment','abuse','scam','fake_profile','inappropriate_content','spam','safety_concern','legal_violation','other')),
  severity TEXT NOT NULL CHECK(severity IN ('low','medium','high','critical')),
  description TEXT NOT NULL,
  evidence TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','under_review','investigating','actioned','dismissed','escalated')),
  assigned_to TEXT,
  actions TEXT NOT NULL DEFAULT '[]',
  resolution TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reporter ON safety_reports(reporter_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reported ON safety_reports(reported_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_reports_status ON safety_reports(status, severity, created_at);

CREATE TABLE IF NOT EXISTS safety_resources (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK(category IN ('emergency','dating_safety','online_safety','privacy','reporting','legal_rights','mental_health','community_guidelines')),
  format TEXT NOT NULL CHECK(format IN ('article','video','infographic','checklist','hotline','tool')),
  content TEXT NOT NULL,
  url TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  region TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_safety_resources_category ON safety_resources(category, language, is_active, priority DESC);
