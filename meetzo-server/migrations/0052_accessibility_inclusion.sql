-- Meetzo Accessibility & Inclusion Expansion
-- Screen reader support, high contrast, font scaling, voice control, sign language, color blind modes, cognitive accessibility

-- User Accessibility Preferences
CREATE TABLE IF NOT EXISTS user_accessibility_preferences (
  uid TEXT PRIMARY KEY,
  -- Visual
  high_contrast_mode INTEGER NOT NULL DEFAULT 0 CHECK(high_contrast_mode IN (0,1)),
  high_contrast_theme TEXT CHECK(high_contrast_theme IN ('dark', 'light', 'auto')),
  color_blind_mode TEXT CHECK(color_blind_mode IN ('none', 'protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia', 'auto')),
  font_scale REAL NOT NULL DEFAULT 1.0 CHECK(font_scale BETWEEN 0.75 AND 2.5),
  font_family TEXT CHECK(font_family IN ('system', 'dyslexic_friendly', 'high_legibility', 'monospace', 'custom')),
  reduced_motion INTEGER NOT NULL DEFAULT 0 CHECK(reduced_motion IN (0,1)), -- disable animations
  reduced_transparency INTEGER NOT NULL DEFAULT 0 CHECK(reduced_transparency IN (0,1)),
  focus_indicator_style TEXT CHECK(focus_indicator_style IN ('default', 'thick', 'high_contrast', 'custom')),
  cursor_size TEXT CHECK(cursor_size IN ('default', 'large', 'extra_large')),
  -- Screen Reader
  screen_reader_optimized INTEGER NOT NULL DEFAULT 0 CHECK(screen_reader_optimized IN (0,1)),
  screen_reader_verbosity TEXT CHECK(screen_reader_verbosity IN ('minimal', 'standard', 'verbose')),
  announce_notifications INTEGER NOT NULL DEFAULT 1 CHECK(announce_notifications IN (0,1)),
  announce_live_regions INTEGER NOT NULL DEFAULT 1 CHECK(announce_live_regions IN (0,1)),
  -- Audio
  mono_audio INTEGER NOT NULL DEFAULT 0 CHECK(mono_audio IN (0,1)),
  caption_enabled INTEGER NOT NULL DEFAULT 0 CHECK(caption_enabled IN (0,1)),
  caption_language TEXT DEFAULT 'en',
  caption_size TEXT CHECK(caption_size IN ('small', 'medium', 'large')),
  caption_style TEXT CHECK(caption_style IN ('default', 'high_contrast', 'outlined')),
  audio_description_enabled INTEGER NOT NULL DEFAULT 0 CHECK(audio_description_enabled IN (0,1)),
  -- Interaction
  voice_control_enabled INTEGER NOT NULL DEFAULT 0 CHECK(voice_control_enabled IN (0,1)),
  voice_control_language TEXT DEFAULT 'en',
  switch_control_enabled INTEGER NOT NULL DEFAULT 0 CHECK(switch_control_enabled IN (0,1)),
  touch_accommodations_json TEXT NOT NULL DEFAULT '{}', -- {hold_duration, ignore_repeat, tap_assistance}
  keyboard_navigation_only INTEGER NOT NULL DEFAULT 0 CHECK(keyboard_navigation_only IN (0,1)),
  sticky_keys INTEGER NOT NULL DEFAULT 0 CHECK(sticky_keys IN (0,1)),
  slow_keys INTEGER NOT NULL DEFAULT 0 CHECK(slow_keys IN (0,1)),
  -- Cognitive
  simplified_ui INTEGER NOT NULL DEFAULT 0 CHECK(simplified_ui IN (0,1)),
  reduced_content_density INTEGER NOT NULL DEFAULT 0 CHECK(reduced_content_density IN (0,1)),
  reading_mode INTEGER NOT NULL DEFAULT 0 CHECK(reading_mode IN (0,1)),
  text_to_speech_enabled INTEGER NOT NULL DEFAULT 0 CHECK(text_to_speech_enabled IN (0,1)),
  text_to_speech_voice TEXT,
  text_to_speech_rate REAL NOT NULL DEFAULT 1.0 CHECK(text_to_speech_rate BETWEEN 0.5 AND 2.0),
  text_to_speech_pitch REAL NOT NULL DEFAULT 1.0 CHECK(text_to_speech_pitch BETWEEN 0.5 AND 2.0),
  distraction_free_mode INTEGER NOT NULL DEFAULT 0 CHECK(distraction_free_mode IN (0,1)),
  auto_play_media INTEGER NOT NULL DEFAULT 1 CHECK(auto_play_media IN (0,1)),
  -- Sign Language
  sign_language_enabled INTEGER NOT NULL DEFAULT 0 CHECK(sign_language_enabled IN (0,1)),
  preferred_sign_language TEXT CHECK(preferred_sign_language IN ('ASL', 'BSL', 'ISL', 'LSF', 'DGS', 'LSE', 'Libras', 'Auslan', 'JSL', 'KSL', 'CSL', 'TSL')),
  sign_language_avatar_style TEXT CHECK(sign_language_avatar_style IN ('realistic', 'cartoon', 'minimal')),
  -- Custom
  custom_css TEXT, -- user-provided CSS for advanced customization
  preset_profile TEXT CHECK(preset_profile IN ('low_vision', 'blind', 'motor_impaired', 'cognitive', 'deaf', 'color_blind', 'photosensitive', 'custom')),
  updated_at TEXT NOT NULL
);

-- Accessibility Presets (pre-configured profiles)
CREATE TABLE IF NOT EXISTS accessibility_presets (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('vision', 'hearing', 'motor', 'cognitive', 'seizure', 'combination')),
  settings_json TEXT NOT NULL, -- all the preference keys and values
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Content Accessibility Metadata (for all user-generated content)
CREATE TABLE IF NOT EXISTS content_accessibility_metadata (
  content_id TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK(content_type IN ('profile_photo', 'profile_video', 'story_media', 'chat_image', 'chat_voice', 'chat_video', 'event_image', 'circle_image', 'verification_photo', 'video_profile')),
  uid TEXT NOT NULL,
  -- Alt text / descriptions
  alt_text TEXT,
  ai_generated_alt_text TEXT,
  alt_text_language TEXT DEFAULT 'en',
  alt_text_confidence REAL CHECK(alt_text_confidence BETWEEN 0 AND 1),
  -- Transcripts / captions
  transcript TEXT,
  transcript_language TEXT,
  transcript_confidence REAL CHECK(transcript_confidence BETWEEN 0 AND 1),
  captions_url TEXT,
  captions_language TEXT,
  -- Audio description
  audio_description_url TEXT,
  audio_description_language TEXT,
  -- Sign language
  sign_language_video_url TEXT,
  sign_language_type TEXT,
  -- Quality / compliance
  wcag_level TEXT CHECK(wcag_level IN ('A', 'AA', 'AAA')),
  accessibility_score REAL CHECK(accessibility_score BETWEEN 0 AND 100),
  issues_json TEXT NOT NULL DEFAULT '[]', -- array of {issue, severity, wcag_criterion, suggestion}
  reviewed_by_uid TEXT,
  reviewed_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'auto_processed', 'human_reviewed', 'approved', 'needs_improvement')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(content_id, content_type)
);
CREATE INDEX IF NOT EXISTS idx_cam_uid ON content_accessibility_metadata(uid, content_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cam_status ON content_accessibility_metadata(status, created_at);

-- Accessibility Audit Log (track compliance)
CREATE TABLE IF NOT EXISTS accessibility_audits (
  id TEXT PRIMARY KEY,
  audit_type TEXT NOT NULL CHECK(audit_type IN ('automated', 'manual', 'user_reported', 'third_party', 'wcag_audit')),
  scope TEXT NOT NULL CHECK(scope IN ('full_platform', 'web_app', 'mobile_app', 'api', 'specific_feature', 'user_flow')),
  feature_area TEXT,
  wcag_version TEXT NOT NULL DEFAULT '2.1',
  target_level TEXT NOT NULL DEFAULT 'AA' CHECK(target_level IN ('A', 'AA', 'AAA')),
  total_pages_tested INTEGER,
  total_issues_found INTEGER NOT NULL DEFAULT 0,
  critical_issues INTEGER NOT NULL DEFAULT 0,
  serious_issues INTEGER NOT NULL DEFAULT 0,
  moderate_issues INTEGER NOT NULL DEFAULT 0,
  minor_issues INTEGER NOT NULL DEFAULT 0,
  passed_criteria INTEGER NOT NULL DEFAULT 0,
  failed_criteria INTEGER NOT NULL DEFAULT 0,
  inapplicable_criteria INTEGER NOT NULL DEFAULT 0,
  report_url TEXT,
  summary_json TEXT NOT NULL DEFAULT '{}',
  conducted_by_uid TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress', 'completed', 'failed', 'cancelled')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_accessibility_audits_time ON accessibility_audits(started_at DESC);

-- Accessibility Issues (detailed findings)
CREATE TABLE IF NOT EXISTS accessibility_issues (
  id TEXT PRIMARY KEY,
  audit_id TEXT NOT NULL,
  wcag_criterion TEXT NOT NULL, -- e.g., "1.1.1", "2.1.1", "4.1.2"
  wcag_level TEXT NOT NULL CHECK(wcag_level IN ('A', 'AA', 'AAA')),
  severity TEXT NOT NULL CHECK(severity IN ('critical', 'serious', 'moderate', 'minor')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  element_selector TEXT, -- CSS selector or XPath
  page_url TEXT,
  component_name TEXT,
  platform TEXT CHECK(platform IN ('web', 'ios', 'android', 'both')),
  code_snippet TEXT,
  recommended_fix TEXT,
  user_impact TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_progress', 'fixed', 'wont_fix', 'false_positive', 'deferred')),
  assigned_to_uid TEXT,
  fixed_at TEXT,
  fixed_by_uid TEXT,
  verification_status TEXT CHECK(verification_status IN ('pending', 'verified', 'failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_accessibility_issues_audit ON accessibility_issues(audit_id, severity, wcag_criterion);
CREATE INDEX IF NOT EXISTS idx_accessibility_issues_status ON accessibility_issues(status, severity, created_at);

-- Inclusive Language Guidelines
CREATE TABLE IF NOT EXISTS inclusive_language_rules (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL, -- regex pattern to match
  replacement TEXT NOT NULL, -- suggested replacement
  category TEXT NOT NULL CHECK(category IN ('gender', 'disability', 'race_ethnicity', 'age', 'lgbtq', 'mental_health', 'socioeconomic', 'general')),
  severity TEXT NOT NULL DEFAULT 'suggestion' CHECK(severity IN ('error', 'warning', 'suggestion')),
  explanation TEXT NOT NULL,
  context_exceptions_json TEXT NOT NULL DEFAULT '[]', -- contexts where rule doesn't apply
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  language TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- User Inclusive Language Feedback
CREATE TABLE IF NOT EXISTS user_inclusive_language_feedback (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK(content_type IN ('profile_bio', 'chat_message', 'event_description', 'circle_description', 'report', 'feedback', 'review')),
  content_id TEXT NOT NULL,
  flagged_text TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  suggested_replacement TEXT NOT NULL,
  user_action TEXT CHECK(user_action IN ('accepted', 'dismissed', 'ignored', 'reported_false_positive')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uilf_uid ON user_inclusive_language_feedback(uid, created_at DESC);

-- Localization Accessibility (RTL, complex scripts, etc.)
CREATE TABLE IF NOT EXISTS locale_accessibility_config (
  locale TEXT PRIMARY KEY,
  rtl INTEGER NOT NULL DEFAULT 0 CHECK(rtl IN (0,1)),
  complex_script INTEGER NOT NULL DEFAULT 0 CHECK(complex_script IN (0,1)), -- Indic, Arabic, etc.
  requires_shaping INTEGER NOT NULL DEFAULT 0 CHECK(requires_shaping IN (0,1)),
  default_font_family TEXT,
  fallback_font_families_json TEXT NOT NULL DEFAULT '[]',
  line_height_multiplier REAL NOT NULL DEFAULT 1.5,
  letter_spacing_multiplier REAL NOT NULL DEFAULT 1.0,
  word_spacing_multiplier REAL NOT NULL DEFAULT 1.0,
  supports_vertical_text INTEGER NOT NULL DEFAULT 0 CHECK(supports_vertical_text IN (0,1)),
  number_system TEXT DEFAULT 'latn', -- latn, arab, deva, thai, etc.
  calendar_system TEXT DEFAULT 'gregory', -- gregory, buddhist, islamic, hebrew, etc.
  first_day_of_week INTEGER NOT NULL DEFAULT 0 CHECK(first_day_of_week BETWEEN 0 AND 6), -- 0=Sunday
  updated_at TEXT NOT NULL
);

-- Assistive Technology Compatibility Testing
CREATE TABLE IF NOT EXISTS at_compatibility_tests (
  id TEXT PRIMARY KEY,
  assistive_technology TEXT NOT NULL, -- 'NVDA', 'JAWS', 'VoiceOver', 'TalkBack', 'Dragon', 'Switch Control', 'Voice Control'
  version TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('windows', 'macos', 'ios', 'android', 'linux')),
  browser TEXT, -- for web
  test_suite TEXT NOT NULL,
  total_tests INTEGER NOT NULL,
  passed INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  skipped INTEGER NOT NULL,
  critical_failures INTEGER NOT NULL DEFAULT 0,
  report_url TEXT,
  tested_by_uid TEXT,
  tested_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'in_progress', 'failed'))
);
CREATE INDEX IF NOT EXISTS idx_at_compat_at_platform ON at_compatibility_tests(assistive_technology, platform, tested_at DESC);

-- Accessibility Training Completion (for staff)
CREATE TABLE IF NOT EXISTS accessibility_training_records (
  uid TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_name TEXT NOT NULL,
  provider TEXT,
  completed_at TEXT NOT NULL,
  expires_at TEXT,
  score REAL CHECK(score BETWEEN 0 AND 100),
  certificate_url TEXT,
  PRIMARY KEY(uid, course_id)
);
CREATE INDEX IF NOT EXISTS idx_atr_uid ON accessibility_training_records(uid, completed_at DESC);
