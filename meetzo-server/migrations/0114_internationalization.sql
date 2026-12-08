-- Internationalization (i18n) System
-- Locales, translations, glossary, localized content

CREATE TABLE IF NOT EXISTS locales (
  code TEXT PRIMARY KEY, -- BCP 47: en-US, ar-SA, zh-CN
  name TEXT NOT NULL, -- English name
  native_name TEXT NOT NULL, -- Name in the language itself
  direction TEXT NOT NULL CHECK(direction IN ('ltr','rtl')),
  scripts TEXT NOT NULL DEFAULT '[]', -- JSON array: Latn, Arab, Hans, etc.
  regions TEXT NOT NULL DEFAULT '[]', -- JSON array of country codes
  fallback TEXT NOT NULL, -- Fallback locale code
  plural_rules TEXT NOT NULL DEFAULT '[]', -- JSON array of plural rules
  date_formats TEXT NOT NULL DEFAULT '{}', -- JSON date format config
  number_formats TEXT NOT NULL DEFAULT '{}', -- JSON number format config
  currency_formats TEXT NOT NULL DEFAULT '{}', -- JSON currency format config
  units TEXT NOT NULL DEFAULT 'metric' CHECK(units IN ('metric','imperial','both')),
  week_start INTEGER NOT NULL DEFAULT 0 CHECK(week_start IN (0,1,6)), -- 0=Sun, 1=Mon, 6=Sat
  first_week_of_year INTEGER NOT NULL DEFAULT 1 CHECK(first_week_of_year IN (1,2)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0,1)),
  completion_rate INTEGER NOT NULL DEFAULT 0 CHECK(completion_rate BETWEEN 0 AND 100),
  last_updated TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_locales_active ON locales(is_active, is_default DESC, completion_rate DESC);

CREATE TABLE IF NOT EXISTS translation_keys (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL, -- namespaced: feature.component.element
  namespace TEXT NOT NULL,
  context TEXT,
  description TEXT,
  category TEXT NOT NULL CHECK(category IN ('ui','content','notification','email','legal','marketing','system','accessibility')),
  platform TEXT NOT NULL DEFAULT 'all' CHECK(platform IN ('web','android','ios','all')),
  max_length INTEGER,
  variables TEXT NOT NULL DEFAULT '[]', -- JSON array
  screenshots TEXT NOT NULL DEFAULT '[]', -- JSON array
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  is_plural INTEGER NOT NULL DEFAULT 0 CHECK(is_plural IN (0,1)),
  plural_forms TEXT NOT NULL DEFAULT '{}', -- JSON object
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_translation_keys_namespace ON translation_keys(namespace, key);
CREATE INDEX IF NOT EXISTS idx_translation_keys_category ON translation_keys(category, platform);
CREATE INDEX IF NOT EXISTS idx_translation_keys_tags ON translation_keys(tags);

CREATE TABLE IF NOT EXISTS translations (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL,
  locale TEXT NOT NULL,
  value TEXT NOT NULL,
  plural_values TEXT NOT NULL DEFAULT '{}', -- JSON: category -> translation
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_review','approved','rejected','needs_update')),
  translated_by TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  previous_value TEXT,
  context_notes TEXT,
  quality_score INTEGER NOT NULL DEFAULT 0 CHECK(quality_score BETWEEN 0 AND 100),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (key_id) REFERENCES translation_keys(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_translations_key_locale ON translations(key_id, locale);
CREATE INDEX IF NOT EXISTS idx_translations_locale_status ON translations(locale, status);
CREATE INDEX IF NOT EXISTS idx_translations_translator ON translations(translated_by, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_translations_key_locale ON translations(key_id, locale);

CREATE TABLE IF NOT EXISTS glossary (
  id TEXT PRIMARY KEY,
  source_term TEXT NOT NULL,
  target_term TEXT NOT NULL,
  locale TEXT NOT NULL,
  part_of_speech TEXT NOT NULL CHECK(part_of_speech IN ('noun','verb','adjective','adverb','phrase','acronym')),
  definition TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('approved','pending','rejected')),
  case_sensitive INTEGER NOT NULL DEFAULT 0 CHECK(case_sensitive IN (0,1)),
  exact_match INTEGER NOT NULL DEFAULT 1 CHECK(exact_match IN (0,1)),
  forbidden INTEGER NOT NULL DEFAULT 0 CHECK(forbidden IN (0,1)), -- If 1, source term should not be used
  created_by TEXT NOT NULL,
  approved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_glossary_locale ON glossary(locale, source_term);
CREATE INDEX IF NOT EXISTS idx_glossary_status ON glossary(status, locale);
CREATE UNIQUE INDEX IF NOT EXISTS uq_glossary_term_locale ON glossary(source_term, locale);

CREATE TABLE IF NOT EXISTS localized_content (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL CHECK(content_type IN ('article','faq','help','legal','marketing','notification','email','push','onboarding','profile_field')),
  source_id TEXT NOT NULL,
  locale TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  seo TEXT NOT NULL DEFAULT '{}', -- JSON: title, description, keywords
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Translation projects for workflow management
CREATE TABLE IF NOT EXISTS translation_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_locale TEXT NOT NULL,
  target_locales TEXT NOT NULL DEFAULT '[]', -- JSON array
  keys TEXT NOT NULL DEFAULT '[]', -- JSON array of key IDs
  status TEXT NOT NULL DEFAULT 'planning' CHECK(status IN ('planning','in_progress','review','completed','archived')),
  assignees TEXT NOT NULL DEFAULT '{}', -- JSON: locale -> user IDs
  due_date TEXT,
  progress TEXT NOT NULL DEFAULT '{}', -- JSON: locale -> percentage
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_translation_projects_status ON translation_projects(status, due_date);
