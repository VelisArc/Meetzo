-- Meetzo Advanced Matching System Expansion
-- Personality assessments, question-based matching, compatibility deep dive, video speed dating, group matching

-- Personality Assessments (Big Five, MBTI, Attachment Style, Love Languages, etc.)
CREATE TABLE IF NOT EXISTS personality_assessments (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE, -- 'big_five', 'mbti', 'attachment_style', 'love_languages', 'enneagram', 'human_design', 'astrology', 'values'
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0',
  questions_json TEXT NOT NULL, -- array of {id, text, type: 'likert'|'choice'|'ranking', options, dimension, reverse_scored}
  scoring_algorithm_json TEXT NOT NULL, -- how to calculate results from answers
  dimensions_json TEXT NOT NULL, -- array of {key, name, description, min, max}
  estimated_minutes INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_premium INTEGER NOT NULL DEFAULT 0 CHECK(is_premium IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- User Personality Assessment Results
CREATE TABLE IF NOT EXISTS user_personality_results (
  uid TEXT NOT NULL,
  assessment_id TEXT NOT NULL,
  answers_json TEXT NOT NULL, -- {question_id: answer_value}
  raw_scores_json TEXT NOT NULL, -- dimension_key: raw_score
  normalized_scores_json TEXT NOT NULL, -- dimension_key: 0-100 normalized
  percentile_scores_json TEXT NOT NULL, -- dimension_key: percentile vs population
  result_type TEXT, -- e.g., 'INTJ', 'secure', 'quality_time'
  result_description TEXT,
  confidence_score REAL NOT NULL CHECK(confidence_score BETWEEN 0 AND 1),
  completed_at TEXT NOT NULL,
  expires_at TEXT, -- results expire after 6 months
  PRIMARY KEY(uid, assessment_id)
);
CREATE INDEX IF NOT EXISTS idx_user_personality_uid ON user_personality_results(uid, completed_at DESC);

-- Compatibility Analysis (deep dive between two users)
CREATE TABLE IF NOT EXISTS compatibility_analyses (
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  analysis_version TEXT NOT NULL,
  overall_compatibility REAL NOT NULL CHECK(overall_compatibility BETWEEN 0 AND 100),
  dimension_scores_json TEXT NOT NULL, -- {dimension: {score, weight, explanation}}
  strengths_json TEXT NOT NULL DEFAULT '[]', -- array of {dimension, description, evidence}
  growth_areas_json TEXT NOT NULL DEFAULT '[]', -- array of {dimension, description, suggestion}
  communication_style_match REAL,
  conflict_resolution_match REAL,
  values_alignment REAL,
  lifestyle_compatibility REAL,
  emotional_compatibility REAL,
  intellectual_compatibility REAL,
  physical_compatibility REAL,
  long_term_potential REAL,
  deal_breakers_json TEXT NOT NULL DEFAULT '[]',
  green_flags_json TEXT NOT NULL DEFAULT '[]',
  conversation_starters_json TEXT NOT NULL DEFAULT '[]', -- personalized based on compatibility
  date_ideas_json TEXT NOT NULL DEFAULT '[]', -- personalized date suggestions
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(uid_a, uid_b, analysis_version)
);
CREATE INDEX IF NOT EXISTS idx_compatibility_uid_a ON compatibility_analyses(uid_a, overall_compatibility DESC);
CREATE INDEX IF NOT EXISTS idx_compatibility_uid_b ON compatibility_analyses(uid_b, overall_compatibility DESC);

-- Question-Based Matching (OkCupid-style questions)
CREATE TABLE IF NOT EXISTS match_questions (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  question_text TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('values', 'lifestyle', 'relationship', 'personality', 'preferences', 'deal_breakers', 'fun', 'deep')),
  question_type TEXT NOT NULL CHECK(question_type IN ('single_choice', 'multiple_choice', 'scale', 'yes_no', 'ranking')),
  options_json TEXT NOT NULL, -- array of {id, text, weight}
  acceptable_answers_json TEXT NOT NULL, -- for matching: which answers are acceptable from partner
  importance_weights_json TEXT NOT NULL, -- {answer_id: importance} where importance: 'irrelevant', 'little', 'somewhat', 'very', 'mandatory'
  is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0,1)), -- shown on profile
  is_premium INTEGER NOT NULL DEFAULT 0 CHECK(is_premium IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_questions_category ON match_questions(category, is_public, display_order);

-- User Answers to Match Questions
CREATE TABLE IF NOT EXISTS user_match_answers (
  uid TEXT NOT NULL,
  question_id TEXT NOT NULL,
  answer_ids_json TEXT NOT NULL, -- array of selected option ids
  own_importance TEXT NOT NULL CHECK(own_importance IN ('irrelevant', 'little', 'somewhat', 'very', 'mandatory')),
  acceptable_answers_json TEXT NOT NULL, -- what they accept from partner
  acceptable_importance TEXT NOT NULL CHECK(acceptable_importance IN ('irrelevant', 'little', 'somewhat', 'very', 'mandatory')),
  explanation TEXT DEFAULT '', -- optional explanation
  is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0,1)),
  answered_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(uid, question_id)
);
CREATE INDEX IF NOT EXISTS idx_user_match_answers_uid ON user_match_answers(uid, answered_at DESC);

-- Question-Based Match Scores (computed compatibility from questions)
CREATE TABLE IF NOT EXISTS question_match_scores (
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  total_questions_compared INTEGER NOT NULL,
  match_percentage REAL NOT NULL CHECK(match_percentage BETWEEN 0 AND 100),
  enemy_percentage REAL NOT NULL CHECK(enemy_percentage BETWEEN 0 AND 100),
  dimension_scores_json TEXT NOT NULL DEFAULT '{}', -- per category
  top_aligned_questions_json TEXT NOT NULL DEFAULT '[]',
  top_conflicting_questions_json TEXT NOT NULL DEFAULT '[]',
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_question_match_uid_a ON question_match_scores(uid_a, match_percentage DESC);
CREATE INDEX IF NOT EXISTS idx_question_match_uid_b ON question_match_scores(uid_b, match_percentage DESC);

-- Video Speed Dating Sessions (enhanced from existing speed_date_sessions)
CREATE TABLE IF NOT EXISTS video_speed_dating_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  host_uid TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('general', 'age_range', 'interest_based', 'location_based', 'premium', 'lgbtq', 'senior', 'student', 'professional', 'themed')),
  tags_json TEXT NOT NULL DEFAULT '[]',
  age_min INTEGER,
  age_max INTEGER,
  gender_filter TEXT CHECK(gender_filter IN ('women', 'men', 'everyone')),
  looking_for_filter TEXT CHECK(looking_for_filter IN ('women', 'men', 'everyone')),
  max_participants INTEGER NOT NULL DEFAULT 20 CHECK(max_participants % 2 = 0),
  round_duration_seconds INTEGER NOT NULL DEFAULT 180 CHECK(round_duration_seconds BETWEEN 60 AND 600),
  break_duration_seconds INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'registration_open', 'registration_closed', 'lobby', 'in_progress', 'completed', 'cancelled')),
  scheduled_at TEXT NOT NULL,
  registration_opens_at TEXT,
  registration_closes_at TEXT,
  started_at TEXT,
  ended_at TEXT,
  meeting_url TEXT, -- video conference link
  recording_enabled INTEGER NOT NULL DEFAULT 0,
  is_premium_only INTEGER NOT NULL DEFAULT 0 CHECK(is_premium_only IN (0,1)),
  entry_fee_coins INTEGER DEFAULT 0,
  prize_pool_coins INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_speed_dating_status ON video_speed_dating_events(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_video_speed_dating_category ON video_speed_dating_events(category, status, scheduled_at);

-- Video Speed Dating Participants
CREATE TABLE IF NOT EXISTS video_speed_dating_participants (
  event_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK(status IN ('registered', 'confirmed', 'checked_in', 'in_lobby', 'active', 'completed', 'no_show', 'withdrawn')),
  check_in_at TEXT,
  current_round INTEGER NOT NULL DEFAULT 0,
  matches_made_json TEXT NOT NULL DEFAULT '[]', -- array of {partner_uid, round, mutual_interest}
  feedback_json TEXT NOT NULL DEFAULT '[]', -- post-event feedback
  rating INTEGER CHECK(rating BETWEEN 1 AND 5),
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(event_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_vsd_participants_uid ON video_speed_dating_participants(uid, joined_at DESC);

-- Video Speed Dating Rounds
CREATE TABLE IF NOT EXISTS video_speed_dating_rounds (
  event_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  room_name TEXT NOT NULL, -- video room identifier
  started_at TEXT,
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'connecting', 'active', 'ended', 'skipped')),
  uid_a_interest TEXT CHECK(uid_a_interest IN ('interested', 'pass', 'pending')),
  uid_b_interest TEXT CHECK(uid_b_interest IN ('interested', 'pass', 'pending')),
  uid_a_feedback TEXT,
  uid_b_feedback TEXT,
  connection_quality_json TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY(event_id, round_number, uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_vsd_rounds_event ON video_speed_dating_rounds(event_id, round_number);

-- Group Matching (Double Dates, Group Dates)
CREATE TABLE IF NOT EXISTS group_matches (
  id TEXT PRIMARY KEY,
  name TEXT,
  type TEXT NOT NULL CHECK(type IN ('double_date', 'group_date', 'friend_group', 'activity_group')),
  initiator_uid TEXT NOT NULL,
  member_uids_json TEXT NOT NULL, -- array of uids (2-8 people)
  status TEXT NOT NULL DEFAULT 'forming' CHECK(status IN ('forming', 'inviting', 'confirmed', 'planning', 'active', 'completed', 'cancelled')),
  planned_activity TEXT,
  planned_location TEXT,
  planned_at TEXT,
  budget_per_person_cents INTEGER,
  group_chat_match_id TEXT, -- references matches table
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_matches_initiator ON group_matches(initiator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_matches_status ON group_matches(status, planned_at);

-- Group Match Invitations
CREATE TABLE IF NOT EXISTS group_match_invitations (
  id TEXT PRIMARY KEY,
  group_match_id TEXT NOT NULL,
  inviter_uid TEXT NOT NULL,
  invitee_uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('organizer', 'member', 'plus_one')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  message TEXT DEFAULT '',
  invited_at TEXT NOT NULL,
  responded_at TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_invite_invitee ON group_match_invitations(invitee_uid, status, invited_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_invite_group ON group_match_invitations(group_match_id, status);

-- Match Preferences (advanced filtering for discovery)
CREATE TABLE IF NOT EXISTS advanced_match_preferences (
  uid TEXT PRIMARY KEY,
  -- Personality preferences
  preferred_big_five_json TEXT NOT NULL DEFAULT '{}', -- {openness: {min, max, importance}, ...}
  preferred_mbti_types_json TEXT NOT NULL DEFAULT '[]',
  preferred_attachment_styles_json TEXT NOT NULL DEFAULT '[]',
  preferred_love_languages_json TEXT NOT NULL DEFAULT '[]',
  -- Values & Lifestyle
  required_values_json TEXT NOT NULL DEFAULT '[]', -- must match
  preferred_values_json TEXT NOT NULL DEFAULT '[]', -- nice to match
  deal_breaker_values_json TEXT NOT NULL DEFAULT '[]', -- must NOT match
  lifestyle_compatibility_weight REAL NOT NULL DEFAULT 1.0,
  -- Communication
  preferred_communication_styles_json TEXT NOT NULL DEFAULT '[]',
  conflict_resolution_preference TEXT,
  -- Relationship goals
  relationship_goals_json TEXT NOT NULL DEFAULT '[]', -- ['long_term', 'marriage', 'casual', 'friendship', 'open']
  relationship_timeline TEXT, -- 'immediate', '3_months', '6_months', 'year', 'flexible'
  -- Advanced filters
  min_question_match_percentage INTEGER DEFAULT 0,
  max_enemy_percentage INTEGER DEFAULT 100,
  require_verified INTEGER NOT NULL DEFAULT 0,
  require_photo_count INTEGER DEFAULT 1,
  min_profile_completeness REAL DEFAULT 0.5,
  -- Behavioral
  response_time_preference TEXT CHECK(response_time_preference IN ('instant', 'hours', 'days', 'flexible')),
  chat_initiation_preference TEXT CHECK(chat_initiation_preference IN ('always_me', 'mostly_me', 'balanced', 'mostly_them', 'always_them')),
  -- Updated
  updated_at TEXT NOT NULL
);

-- Discovery Feed Customization (algorithmic feed control)
CREATE TABLE IF NOT EXISTS discovery_feed_preferences (
  uid TEXT PRIMARY KEY,
  -- Algorithm weights (must sum to ~1.0)
  weight_mutual_intent REAL NOT NULL DEFAULT 0.35,
  weight_compatibility REAL NOT NULL DEFAULT 0.25,
  weight_recency REAL NOT NULL DEFAULT 0.15,
  weight_distance REAL NOT NULL DEFAULT 0.10,
  weight_popularity REAL NOT NULL DEFAULT 0.05,
  weight_boost REAL NOT NULL DEFAULT 0.10,
  -- Diversity settings
  diversity_enabled INTEGER NOT NULL DEFAULT 1,
  diversity_strength REAL NOT NULL DEFAULT 0.3,
  -- Exploration vs Exploitation
  exploration_rate REAL NOT NULL DEFAULT 0.15, -- 15% random/discovery
  -- Filters
  age_range_min INTEGER DEFAULT 18,
  age_range_max INTEGER DEFAULT 60,
  distance_max_km INTEGER DEFAULT 100,
  genders_json TEXT NOT NULL DEFAULT '["woman", "man", "non_binary"]',
  -- Premium features
  show_only_verified INTEGER NOT NULL DEFAULT 0,
  show_only_premium INTEGER NOT NULL DEFAULT 0,
  hide_incomplete_profiles INTEGER NOT NULL DEFAULT 1,
  -- Behavioral learning
  auto_learn_preferences INTEGER NOT NULL DEFAULT 1,
  learned_preferences_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
