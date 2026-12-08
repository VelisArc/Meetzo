-- 0135_schema_reconciliation.sql
-- Additive reconciliation of the tables/columns the server code prepares
-- against but that no earlier migration created. Generated from the static
-- SQL audit; every statement is additive (CREATE TABLE IF NOT EXISTS /
-- ADD COLUMN) and keeps existing data untouched.

-- Some expansion migrations declare FOREIGN KEY (uid) REFERENCES users(uid).
-- Meetzo keeps member identity in `profiles`; this compatibility table only
-- exists so those foreign keys resolve. `uid` must be the parent key.
CREATE TABLE IF NOT EXISTS "users" (
  "uid" TEXT PRIMARY KEY,
  "id" TEXT
);

CREATE TABLE IF NOT EXISTS "crisis_alerts" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "safe_meetings" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT,
  "match_id" TEXT,
  "meeting_id" TEXT,
  "status" TEXT,
  "planned_at" TEXT,
  "started_at" TEXT,
  "ended_at" TEXT,
  "location" TEXT,
  "check_ins" TEXT,
  "emergency_contacts" TEXT,
  "safety_features" TEXT,
  "alerts" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "catfish_detections" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT,
  "target_user_id" TEXT,
  "status" TEXT,
  "risk_score" REAL,
  "indicators" TEXT,
  "reverse_image_search" TEXT,
  "consistency_checks" TEXT,
  "behavioral_analysis" TEXT,
  "recommendation" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "stalking_prevention" (
  "id" TEXT PRIMARY KEY,
  "victim_id" TEXT,
  "stalker_id" TEXT,
  "status" TEXT,
  "indicators" TEXT,
  "risk_level" REAL,
  "interventions" TEXT,
  "protective_order" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "admin_users" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "dating_concierges" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT,
  "name" TEXT,
  "personality" TEXT,
  "mode" TEXT,
  "capabilities" TEXT,
  "preferences" TEXT,
  "learning_data" TEXT,
  "active_tasks" INTEGER,
  "completed_tasks" INTEGER,
  "stats" TEXT,
  "is_active" INTEGER,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "concierge_tasks" (
  "id" TEXT PRIMARY KEY,
  "concierge_id" TEXT,
  "type" TEXT,
  "title" TEXT,
  "description" TEXT,
  "status" TEXT,
  "priority" TEXT,
  "input" TEXT,
  "output" TEXT,
  "result" TEXT,
  "requires_confirmation" TEXT,
  "confirmed_at" TEXT,
  "confirmed_by" TEXT,
  "scheduled_for" TEXT,
  "started_at" TEXT,
  "completed_at" TEXT,
  "error" TEXT,
  "retry_count" REAL,
  "metadata" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "match_analyses" (
  "match_id" TEXT,
  "user_id" TEXT,
  "other_user_id" TEXT,
  "compatibility_score" REAL,
  "dimensions" TEXT,
  "strengths" TEXT,
  "challenges" TEXT,
  "conversation_topics" TEXT,
  "red_flags" TEXT,
  "green_flags" TEXT,
  "recommended_approach" TEXT,
  "date_ideas" TEXT,
  "conversation_starters" TEXT,
  "questions_to_ask" TEXT,
  "boundary_considerations" TEXT,
  "long_term_potential" TEXT,
  "confidence" TEXT,
  "analysis_version" TEXT,
  "created_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "user_interests" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "profile_analyses" (
  "uid" TEXT,
  "overall_score" REAL,
  "completeness" TEXT,
  "quality_score" REAL,
  "attractiveness_score" REAL,
  "trust_score" REAL,
  "categories_json" TEXT,
  "recommendations_json" TEXT,
  "strengths_json" TEXT,
  "weaknesses_json" TEXT,
  "analyzed_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "app_sessions" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "live_translation_sessions" (
  "session_id" TEXT,
  "conversation_id" TEXT,
  "participants" TEXT,
  "status" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "settings" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "user_translation_preferences" (
  "user_id" TEXT,
  "preferences" TEXT,
  "updated_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "user_translation_glossary" (
  "user_id" TEXT,
  "source_term" TEXT,
  "target_term" TEXT,
  "target_lang" TEXT,
  "created_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "translation_usage" (
  "user_id" TEXT,
  "conversation_id" TEXT,
  "source_lang" TEXT,
  "target_lang" TEXT,
  "char_count" REAL,
  "quality_score" REAL,
  "model_used" TEXT,
  "processing_time_ms" TEXT,
  "created_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "follows" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "digital_content" (
  "id" TEXT PRIMARY KEY,
  "creator_id" TEXT,
  "title" TEXT,
  "description" TEXT,
  "type" TEXT,
  "status" TEXT,
  "tags" TEXT,
  "category" TEXT,
  "language" TEXT,
  "price" REAL,
  "currency" TEXT,
  "files" TEXT,
  "preview" TEXT,
  "thumbnail_url" TEXT,
  "license" TEXT,
  "seo" TEXT,
  "stats" TEXT,
  "moderation" TEXT,
  "scheduling" TEXT,
  "collaborations" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "published_at" TEXT
);

CREATE TABLE IF NOT EXISTS "subscribers" (
  "id" TEXT PRIMARY KEY,
  "creator_id" TEXT,
  "user_id" TEXT,
  "tier_id" TEXT,
  "status" TEXT,
  "started_at" TEXT,
  "current_period_start" TEXT,
  "current_period_end" TEXT,
  "trial_ends_at" TEXT,
  "cancelled_at" TEXT,
  "pause_reason" TEXT,
  "payment_method_id" TEXT,
  "auto_renew" TEXT,
  "metadata" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "affiliate_clicks" (
  "id" TEXT PRIMARY KEY,
  "affiliate_id" TEXT,
  "creator_id" TEXT,
  "content_id" TEXT,
  "tier_id" TEXT,
  "clicked_at" TEXT,
  "converted_at" TEXT,
  "conversion_type" TEXT,
  "conversion_value" TEXT,
  "commission" TEXT,
  "status" TEXT,
  "ip_hash" TEXT,
  "user_agent" TEXT,
  "referrer" TEXT,
  "utm_params" TEXT
);

CREATE TABLE IF NOT EXISTS "merchandise_products" (
  "id" TEXT PRIMARY KEY,
  "creator_id" TEXT,
  "title" TEXT,
  "description" TEXT,
  "type" TEXT,
  "provider" TEXT,
  "provider_product_id" TEXT,
  "variants" TEXT,
  "designs" TEXT,
  "pricing" TEXT,
  "stats" TEXT,
  "status" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "webhooks" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "url" TEXT,
  "secret" TEXT,
  "events_json" TEXT,
  "status" TEXT,
  "retry_count" REAL,
  "max_retries" TEXT,
  "retry_delay_ms" TEXT,
  "timeout_ms" TEXT,
  "headers_json" TEXT,
  "filter_json" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "oauth_auth_codes" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "user_id" TEXT,
  "code_hash" TEXT,
  "redirect_uri" TEXT,
  "scopes_json" TEXT,
  "code_challenge" TEXT,
  "code_challenge_method" TEXT,
  "expires_at" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "oauth_tokens" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "user_id" TEXT,
  "access_token_hash" TEXT,
  "refresh_token_hash" TEXT,
  "scopes_json" TEXT,
  "token_type" TEXT,
  "expires_at" TEXT,
  "refresh_expires_at" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "api_quotas" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "api_usage_metrics" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "api_key_id" TEXT,
  "endpoint" TEXT,
  "method" TEXT,
  "status_code" TEXT,
  "response_time_ms" TEXT,
  "request_size" TEXT,
  "response_size" TEXT,
  "user_id" TEXT,
  "ip" TEXT,
  "user_agent" TEXT,
  "timestamp" TEXT
);

CREATE TABLE IF NOT EXISTS "marketplace_apps" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "name" TEXT,
  "tagline" TEXT,
  "description" TEXT,
  "long_description" TEXT,
  "logo_url" TEXT,
  "screenshots_json" TEXT,
  "video_url" TEXT,
  "category" TEXT,
  "tags_json" TEXT,
  "pricing" TEXT,
  "price" REAL,
  "currency" TEXT,
  "billing_period" TEXT,
  "features_json" TEXT,
  "requirements_json" TEXT,
  "permissions_json" TEXT,
  "support_url" TEXT,
  "docs_url" TEXT,
  "status" TEXT,
  "installs" TEXT,
  "active_users" INTEGER,
  "rating" REAL,
  "review_count" REAL,
  "revenue" TEXT,
  "churn_rate" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "submitted_at" TEXT
);

CREATE TABLE IF NOT EXISTS "marketplace_installs" (
  "id" TEXT PRIMARY KEY,
  "app_id" TEXT,
  "user_id" TEXT,
  "application_id" TEXT,
  "status" TEXT,
  "installed_at" TEXT,
  "config_json" TEXT
);

CREATE TABLE IF NOT EXISTS "sandbox_environments" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "name" TEXT,
  "base_url" TEXT,
  "api_key_id" TEXT,
  "mock_data_json" TEXT,
  "is_active" INTEGER,
  "expires_at" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "developer_notifications" (
  "id" TEXT PRIMARY KEY,
  "application_id" TEXT,
  "type" TEXT,
  "title" TEXT,
  "message" TEXT,
  "data_json" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "push_notification_queue" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "mentorship_sessions" (
  "id" TEXT PRIMARY KEY,
  "mentor_uid" TEXT,
  "mentee_uid" TEXT,
  "type" TEXT,
  "status" TEXT,
  "scheduled_for" TEXT,
  "duration_minutes" REAL,
  "platform" TEXT,
  "notes" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "user_integrations" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT,
  "integration_id" TEXT,
  "status" TEXT,
  "config" TEXT,
  "credentials" TEXT,
  "webhook_subscriptions" TEXT,
  "usage" REAL,
  "installed_at" TEXT,
  "updated_at" TEXT,
  "last_sync_at" TEXT,
  "last_error_at" TEXT,
  "last_error" TEXT,
  "auto_sync_enabled" TEXT,
  "sync_interval_ms" TEXT
);

CREATE TABLE IF NOT EXISTS "sandboxes" (
  "id" TEXT PRIMARY KEY,
  "integration_id" TEXT,
  "user_id" TEXT,
  "name" TEXT,
  "base_url" TEXT,
  "api_key" TEXT,
  "config" TEXT,
  "mock_data" TEXT,
  "is_active" INTEGER,
  "expires_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "analytics_buffer" (
  "id" TEXT PRIMARY KEY,
  "event_name" TEXT,
  "event_data" TEXT,
  "timestamp" TEXT,
  "session_id" TEXT,
  "user_id" TEXT,
  "synced" TEXT
);

CREATE TABLE IF NOT EXISTS "device_registry" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "offline_entities" (
  "id" TEXT PRIMARY KEY,
  "entity_type" TEXT,
  "entity_data" TEXT,
  "version" TEXT,
  "checksum" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "synced_at" TEXT,
  "is_dirty" INTEGER,
  "is_deleted" INTEGER,
  "sync_priority" TEXT,
  "device_id" TEXT,
  "metadata" TEXT
);

CREATE TABLE IF NOT EXISTS "local_versions" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "search_index" (
  "id" TEXT PRIMARY KEY,
  "entity_type" TEXT,
  "entity_id" TEXT,
  "searchable_text" TEXT,
  "tags" TEXT,
  "metadata" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "ml_models" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT,
  "type" TEXT,
  "version" TEXT,
  "status" TEXT,
  "algorithm" TEXT,
  "framework" TEXT,
  "features" TEXT,
  "target" TEXT,
  "hyperparameters" TEXT,
  "metrics" TEXT,
  "training_data" TEXT,
  "deployment" TEXT,
  "monitoring" TEXT,
  "explainability" TEXT,
  "tags" TEXT,
  "created_by" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "deployed_at" TEXT,
  "deprecated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "user_prediction_profiles" (
  "user_id" TEXT,
  "predictions" TEXT,
  "scores" TEXT,
  "segments" TEXT,
  "risk_flags" TEXT,
  "opportunities" TEXT,
  "last_updated" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feature_entities" (
  "name" TEXT,
  "description" TEXT,
  "join_keys" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feature_views" (
  "name" TEXT,
  "entity" TEXT,
  "features" TEXT,
  "source" TEXT,
  "ttl" TEXT,
  "online" TEXT,
  "tags" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "event_attendees" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "relationship_milestones" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "verifications" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "safety_alerts" (
  "id" TEXT PRIMARY KEY,
  "uid" TEXT,
  "type" TEXT,
  "severity" TEXT,
  "message" TEXT,
  "location_json" TEXT,
  "metadata_json" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "date_check_ins" (
  "id" TEXT PRIMARY KEY,
  "plan_id" TEXT,
  "uid" TEXT,
  "scheduled_at" TEXT,
  "status" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "emergency_alerts" (
  "id" TEXT PRIMARY KEY,
  "uid" TEXT,
  "trigger_type" TEXT,
  "location_json" TEXT,
  "message" TEXT,
  "contacted_uids_json" TEXT,
  "status" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "hashtags" (
  "id" TEXT PRIMARY KEY,
  "tag" TEXT,
  "normalized_tag" TEXT,
  "post_count" REAL,
  "last_used_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "feed_algorithm_signals" (
  "uid" TEXT,
  "signal_type" TEXT,
  "target_type" TEXT,
  "target_id" TEXT,
  "weight" REAL,
  "metadata_json" TEXT,
  "created_at" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_posts" (
  "id" TEXT PRIMARY KEY,
  "author_uid" TEXT,
  "content" TEXT,
  "content_type" TEXT,
  "media_urls_json" TEXT,
  "media_metadata_json" TEXT,
  "link_metadata_json" TEXT,
  "poll_data_json" TEXT,
  "location_json" TEXT,
  "visibility" TEXT,
  "circle_id" TEXT,
  "close_friends_only" TEXT,
  "allow_comments" TEXT,
  "allow_shares" TEXT,
  "allow_reactions" TEXT,
  "language" TEXT,
  "hashtags_json" TEXT,
  "mentions_json" TEXT,
  "topics_json" TEXT,
  "status" TEXT,
  "scheduled_at" TEXT,
  "published_at" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "feed_post_views" (
  "post_id" TEXT,
  "uid" TEXT,
  "viewed_at" TEXT,
  "source" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_post_reactions" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_post_shares" (
  "id" TEXT PRIMARY KEY,
  "post_id" TEXT,
  "author_uid" TEXT,
  "share_type" TEXT,
  "quote_content" TEXT,
  "quote_media_urls_json" TEXT,
  "visibility" TEXT,
  "original_post_id" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "feed_post_bookmarks" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_post_comments" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_comment_reactions" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_topics" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "topic_follows" (
  "uid" TEXT,
  "topic_id" TEXT,
  "followed_at" TEXT,
  "notifications_enabled" TEXT,
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_preferences" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "feed_posts_fts" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "spotlight_placements" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "voice_messages" (
  "id" TEXT PRIMARY KEY,
  "match_id" TEXT,
  "sender_uid" TEXT,
  "duration" REAL,
  "audio_url" TEXT,
  "waveform_url" TEXT,
  "file_size" TEXT,
  "mime_type" TEXT,
  "bitrate" TEXT,
  "sample_rate" TEXT,
  "channels" TEXT,
  "encryption_key" TEXT,
  "iv" TEXT,
  "is_ephemeral" INTEGER,
  "ephemeral_duration" REAL,
  "viewed_by_json" TEXT,
  "reactions_json" TEXT,
  "replies_json" TEXT,
  "metadata_json" TEXT,
  "status" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "video_messages" (
  "id" TEXT PRIMARY KEY,
  "match_id" TEXT,
  "sender_uid" TEXT,
  "duration" REAL,
  "video_url" TEXT,
  "thumbnail_url" TEXT,
  "preview_url" TEXT,
  "file_size" TEXT,
  "mime_type" TEXT,
  "width" TEXT,
  "height" TEXT,
  "bitrate" TEXT,
  "frame_rate" TEXT,
  "codec" TEXT,
  "has_audio" INTEGER,
  "encryption_key" TEXT,
  "iv" TEXT,
  "is_ephemeral" INTEGER,
  "ephemeral_duration" REAL,
  "viewed_by_json" TEXT,
  "reactions_json" TEXT,
  "replies_json" TEXT,
  "metadata_json" TEXT,
  "status" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "call_sessions" (
  "id" TEXT PRIMARY KEY,
  "type" TEXT,
  "initiator_uid" TEXT,
  "participants_json" TEXT,
  "match_id" TEXT,
  "group_id" TEXT,
  "status" TEXT,
  "signaling_server" TEXT,
  "ice_servers_json" TEXT,
  "recording_consent" TEXT,
  "avg_bitrate" TEXT,
  "avg_latency" TEXT,
  "avg_jitter" TEXT,
  "packet_loss" TEXT,
  "resolution_changes" TEXT,
  "reconnections" TEXT,
  "quality_score" REAL,
  "metadata_json" TEXT,
  "created_at" TEXT,
  "updated_at" TEXT
);

CREATE TABLE IF NOT EXISTS "transcription_jobs" (
  "id" TEXT PRIMARY KEY,
  "message_id" TEXT,
  "message_type" TEXT,
  "status" TEXT,
  "language" TEXT,
  "created_at" TEXT
);

CREATE TABLE IF NOT EXISTS "voice_video_settings" (
  "id" TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS "message_playbacks" (
  "id" TEXT PRIMARY KEY,
  "message_id" TEXT,
  "message_type" TEXT,
  "user_id" TEXT,
  "playback_duration" REAL,
  "completion_rate" TEXT,
  "started_at" TEXT,
  "completed_at" TEXT
);

CREATE TABLE IF NOT EXISTS "telegram_updates" (
  "id" TEXT PRIMARY KEY
);

ALTER TABLE "accessibility_audits" ADD COLUMN "target_type" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "standard" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "passes_json" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "target_id" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "timestamp" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "scanner" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "violations_json" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "incomplete_json" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "inapplicable_json" TEXT;
ALTER TABLE "accessibility_audits" ADD COLUMN "score" REAL;
ALTER TABLE "accessibility_audits" ADD COLUMN "metadata_json" TEXT;
ALTER TABLE "notifications" ADD COLUMN "user_id" TEXT;
ALTER TABLE "notifications" ADD COLUMN "channels_json" TEXT;
ALTER TABLE "notifications" ADD COLUMN "delivery_attempts_json" TEXT;
ALTER TABLE "notifications" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "notifications" ADD COLUMN "type" TEXT;
ALTER TABLE "notifications" ADD COLUMN "data_json" TEXT;
ALTER TABLE "notifications" ADD COLUMN "channels" TEXT;
ALTER TABLE "notifications" ADD COLUMN "action_url" TEXT;
ALTER TABLE "notifications" ADD COLUMN "channel_status" TEXT;
ALTER TABLE "notifications" ADD COLUMN "dismissed_at" TEXT;
ALTER TABLE "notifications" ADD COLUMN "data" TEXT;
ALTER TABLE "notifications" ADD COLUMN "channel" TEXT;
ALTER TABLE "notifications" ADD COLUMN "variables" TEXT;
ALTER TABLE "notifications" ADD COLUMN "scheduled_at" TEXT;
ALTER TABLE "notifications" ADD COLUMN "sent_at" TEXT;
ALTER TABLE "notifications" ADD COLUMN "retry_count" REAL;
ALTER TABLE "notifications" ADD COLUMN "html_body" TEXT;
ALTER TABLE "notifications" ADD COLUMN "action_text" TEXT;
ALTER TABLE "notifications" ADD COLUMN "max_retries" TEXT;
ALTER TABLE "notifications" ADD COLUMN "metadata" TEXT;
ALTER TABLE "notifications" ADD COLUMN "tracking_id" TEXT;
ALTER TABLE "notifications" ADD COLUMN "subject" TEXT;
ALTER TABLE "notifications" ADD COLUMN "grouping_key" TEXT;
ALTER TABLE "notifications" ADD COLUMN "action_label" TEXT;
ALTER TABLE "security_events" ADD COLUMN "uid" TEXT;
ALTER TABLE "security_events" ADD COLUMN "type" TEXT;
ALTER TABLE "security_events" ADD COLUMN "metadata_json" TEXT;
ALTER TABLE "security_events" ADD COLUMN "created_at" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "scopes" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "rotated_at" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "active" INTEGER;
ALTER TABLE "api_keys" ADD COLUMN "application_id" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "status" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "user_id" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "prefix" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "rate_limit" REAL;
ALTER TABLE "api_keys" ADD COLUMN "key_preview" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "allowed_ips" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "quota_limit" REAL;
ALTER TABLE "api_keys" ADD COLUMN "allowed_domains" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "quota_used" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "usage_count" REAL;
ALTER TABLE "api_keys" ADD COLUMN "quota_reset_at" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "created_by" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "ip_whitelist_json" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "referrer_whitelist_json" TEXT;
ALTER TABLE "api_keys" ADD COLUMN "allowed_endpoints_json" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "id" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "percentage" REAL;
ALTER TABLE "feature_flags" ADD COLUMN "targeted_users" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "start_date" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "type" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "feature_flags" ADD COLUMN "is_archived" INTEGER;
ALTER TABLE "feature_flags" ADD COLUMN "category" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "default_value" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "end_date" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "conditions" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "variants" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "targeting_rules" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "dependencies" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "targeting" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "conflicts" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "rollout_percentage" REAL;
ALTER TABLE "feature_flags" ADD COLUMN "environments" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "owner_id" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "tags" TEXT;
ALTER TABLE "feature_flags" ADD COLUMN "expires_at" TEXT;
ALTER TABLE "experiments" ADD COLUMN "key" TEXT;
ALTER TABLE "experiments" ADD COLUMN "enabled" INTEGER;
ALTER TABLE "experiments" ADD COLUMN "start_date" TEXT;
ALTER TABLE "experiments" ADD COLUMN "flag_key" TEXT;
ALTER TABLE "experiments" ADD COLUMN "end_date" TEXT;
ALTER TABLE "experiments" ADD COLUMN "model_id" TEXT;
ALTER TABLE "experiments" ADD COLUMN "assignment" TEXT;
ALTER TABLE "experiments" ADD COLUMN "analysis_method" TEXT;
ALTER TABLE "experiments" ADD COLUMN "ab_test_id" TEXT;
ALTER TABLE "experiments" ADD COLUMN "minimum_sample_size" TEXT;
ALTER TABLE "experiments" ADD COLUMN "confidence_level" REAL;
ALTER TABLE "experiments" ADD COLUMN "success_criteria" TEXT;
ALTER TABLE "experiments" ADD COLUMN "tracking" TEXT;
ALTER TABLE "experiments" ADD COLUMN "artifacts" TEXT;
ALTER TABLE "experiments" ADD COLUMN "created_by" TEXT;
ALTER TABLE "experiment_assignments" ADD COLUMN "variant_key" TEXT;
ALTER TABLE "experiment_assignments" ADD COLUMN "user_id" TEXT;
ALTER TABLE "experiment_assignments" ADD COLUMN "id" TEXT;
ALTER TABLE "experiment_assignments" ADD COLUMN "experiment_key" TEXT;
ALTER TABLE "experiment_assignments" ADD COLUMN "attributes" TEXT;
ALTER TABLE "api_usage" ADD COLUMN "uid" TEXT;
ALTER TABLE "community_groups" ADD COLUMN "tags_json" TEXT;
ALTER TABLE "group_members" ADD COLUMN "status" TEXT;
ALTER TABLE "group_members" ADD COLUMN "notifications_enabled" TEXT;
ALTER TABLE "group_invitations" ADD COLUMN "responded_at" TEXT;
ALTER TABLE "circle_posts" ADD COLUMN "media_urls_json" TEXT;
ALTER TABLE "circle_posts" ADD COLUMN "viewer_uids_json" TEXT;
ALTER TABLE "circle_posts" ADD COLUMN "is_ephemeral" INTEGER;
ALTER TABLE "circle_posts" ADD COLUMN "expires_at" TEXT;
ALTER TABLE "gamification_badges" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "gamification_badges" ADD COLUMN "name" TEXT;
ALTER TABLE "gamification_badges" ADD COLUMN "rarity" TEXT;
ALTER TABLE "gamification_badges" ADD COLUMN "description" TEXT;
ALTER TABLE "gamification_badges" ADD COLUMN "points" REAL;
ALTER TABLE "gamification_badges" ADD COLUMN "category" TEXT;
ALTER TABLE "gamification_badges" ADD COLUMN "icon" TEXT;
ALTER TABLE "user_badges" ADD COLUMN "id" TEXT;
ALTER TABLE "user_badges" ADD COLUMN "progress" REAL;
ALTER TABLE "user_levels" ADD COLUMN "uid" TEXT;
ALTER TABLE "user_levels" ADD COLUMN "current_level" REAL;
ALTER TABLE "user_levels" ADD COLUMN "total_points" REAL;
ALTER TABLE "user_levels" ADD COLUMN "points_to_next_level" REAL;
ALTER TABLE "streaks" ADD COLUMN "streak_type" TEXT;
ALTER TABLE "streaks" ADD COLUMN "id" TEXT;
ALTER TABLE "streaks" ADD COLUMN "last_activity_date" TEXT;
ALTER TABLE "challenges" ADD COLUMN "start_date" TEXT;
ALTER TABLE "challenges" ADD COLUMN "title" TEXT;
ALTER TABLE "challenges" ADD COLUMN "target_value" TEXT;
ALTER TABLE "challenges" ADD COLUMN "reward_points" REAL;
ALTER TABLE "challenges" ADD COLUMN "end_date" TEXT;
ALTER TABLE "products" ADD COLUMN "name" TEXT;
ALTER TABLE "products" ADD COLUMN "rejection_reason" TEXT;
ALTER TABLE "products" ADD COLUMN "views" TEXT;
ALTER TABLE "products" ADD COLUMN "price_cents" REAL;
ALTER TABLE "products" ADD COLUMN "billing_interval" TEXT;
ALTER TABLE "products" ADD COLUMN "trial_days" REAL;
ALTER TABLE "products" ADD COLUMN "metadata_json" TEXT;
ALTER TABLE "products" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "products" ADD COLUMN "is_public" INTEGER;
ALTER TABLE "products" ADD COLUMN "tags_json" TEXT;
ALTER TABLE "products" ADD COLUMN "limits_json" TEXT;
ALTER TABLE "wallet_transactions" ADD COLUMN "user_id" TEXT;
ALTER TABLE "wallet_transactions" ADD COLUMN "amount_cents" REAL;
ALTER TABLE "wallet_transactions" ADD COLUMN "balance_after_cents" REAL;
ALTER TABLE "wallet_transactions" ADD COLUMN "status" TEXT;
ALTER TABLE "coupons" ADD COLUMN "max_uses" TEXT;
ALTER TABLE "coupons" ADD COLUMN "used_count" REAL;
ALTER TABLE "coupons" ADD COLUMN "max_uses_per_user" TEXT;
ALTER TABLE "coupons" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "coupons" ADD COLUMN "valid_from" TEXT;
ALTER TABLE "coupons" ADD COLUMN "valid_until" TEXT;
ALTER TABLE "coupons" ADD COLUMN "applicable_products_json" TEXT;
ALTER TABLE "coupons" ADD COLUMN "applicable_tiers_json" TEXT;
ALTER TABLE "coupons" ADD COLUMN "min_amount_cents" REAL;
ALTER TABLE "coupons" ADD COLUMN "first_purchase_only" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "channels_json" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "status" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "html_body" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "push_payload" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "title" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "approved_by" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "default_locale" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "translations" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "data_schema_json" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "approved_at" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "localization_json" TEXT;
ALTER TABLE "notification_templates" ADD COLUMN "tags_json" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "user_id" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "global_enabled" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "global_prefs" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "global_opt_out" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "categories" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "channels_json" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "channel_prefs" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_enabled" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_start" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "categories_json" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "category_prefs" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_end" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_timezone" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "quiet_hours_json" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "template_prefs" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "locale" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "frequency_caps_json" TEXT;
ALTER TABLE "notification_preferences" ADD COLUMN "timezone" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "name" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "metrics_json" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "template_id" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "completed_at" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "audience_json" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "user_ids" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "schedule_json" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "variables" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "channels" TEXT;
ALTER TABLE "notification_batches" ADD COLUMN "priority" TEXT;
ALTER TABLE "profiles" ADD COLUMN "status" TEXT;
ALTER TABLE "profiles" ADD COLUMN "locked_reason" TEXT;
ALTER TABLE "profiles" ADD COLUMN "suspended_reason" TEXT;
ALTER TABLE "profiles" ADD COLUMN "terminated_reason" TEXT;
ALTER TABLE "profiles" ADD COLUMN "phone" TEXT;
ALTER TABLE "profiles" ADD COLUMN "notifications_enabled" TEXT;
ALTER TABLE "profiles" ADD COLUMN "country" TEXT;
ALTER TABLE "profiles" ADD COLUMN "avatar_url" TEXT;
ALTER TABLE "profiles" ADD COLUMN "is_verified" INTEGER;
ALTER TABLE "profiles" ADD COLUMN "photo_url" TEXT;
ALTER TABLE "profiles" ADD COLUMN "is_premium" INTEGER;
ALTER TABLE "profiles" ADD COLUMN "is_private" INTEGER;
ALTER TABLE "profiles" ADD COLUMN "ip_address" TEXT;
ALTER TABLE "profiles" ADD COLUMN "locked_at" TEXT;
ALTER TABLE "profiles" ADD COLUMN "terminated_at" TEXT;
ALTER TABLE "profiles" ADD COLUMN "account_recovery_key" TEXT;
ALTER TABLE "profiles" ADD COLUMN "region" TEXT;
ALTER TABLE "identity_verifications" ADD COLUMN "user_id" TEXT;
ALTER TABLE "identity_verifications" ADD COLUMN "documents" TEXT;
ALTER TABLE "identity_verifications" ADD COLUMN "checks" TEXT;
ALTER TABLE "identity_verifications" ADD COLUMN "score" REAL;
ALTER TABLE "identity_verifications" ADD COLUMN "rejection_reason" TEXT;
ALTER TABLE "identity_verifications" ADD COLUMN "metadata" TEXT;
ALTER TABLE "background_checks" ADD COLUMN "user_id" TEXT;
ALTER TABLE "background_checks" ADD COLUMN "check_types_json" TEXT;
ALTER TABLE "background_checks" ADD COLUMN "check_types" TEXT;
ALTER TABLE "background_checks" ADD COLUMN "results" TEXT;
ALTER TABLE "background_checks" ADD COLUMN "overall_status" TEXT;
ALTER TABLE "background_checks" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "reporter_id" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "reported_user_id" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "priority" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "evidence_urls_json" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "resolved_at" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "match_id" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "title" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "category" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "subcategory" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "triaged_at" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "evidence_json" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "investigated_at" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "actions_taken" TEXT;
ALTER TABLE "safety_reports" ADD COLUMN "metadata" TEXT;
ALTER TABLE "moderation_cases" ADD COLUMN "report_id" TEXT;
ALTER TABLE "moderation_cases" ADD COLUMN "moderator_id" TEXT;
ALTER TABLE "moderation_cases" ADD COLUMN "evidence_reviewed" TEXT;
ALTER TABLE "moderation_cases" ADD COLUMN "notes" TEXT;
ALTER TABLE "moderation_cases" ADD COLUMN "decision" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "user_id" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "created_at" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "type" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "severity" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "source" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "trigger_data" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "status" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "interventions" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "resources_provided" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "escalated_to" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "resolved_at" TEXT;
ALTER TABLE "crisis_alerts" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "user_id" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "overall_score" REAL;
ALTER TABLE "trust_scores" ADD COLUMN "factors" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "tier" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "percentile" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "trend" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "last_calculated" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "next_calculation" TEXT;
ALTER TABLE "trust_scores" ADD COLUMN "restrictions" TEXT;
ALTER TABLE "safety_resources" ADD COLUMN "is_emergency" INTEGER;
ALTER TABLE "date_safety_plans" ADD COLUMN "user_id" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "check_ins_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "uid" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "title" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "start_time" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "location" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "meeting_time" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "date_details_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "date_id" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "estimated_end_time" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "emergency_contacts_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "latitude" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "trusted_contact_ids_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "safe_word" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "longitude" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "check_in_times_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "share_location_with_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "end_time" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "emergency_plan" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "trusted_contacts_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "transportation_details" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "check_in_intervals_json" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "notes" TEXT;
ALTER TABLE "date_safety_plans" ADD COLUMN "emergency_action" TEXT;
ALTER TABLE "profile_prompt_answers" ADD COLUMN "question" TEXT;
ALTER TABLE "profile_prompt_answers" ADD COLUMN "question_id" TEXT;
ALTER TABLE "profile_prompt_answers" ADD COLUMN "answer" TEXT;
ALTER TABLE "messages" ADD COLUMN "created_at" TEXT;
ALTER TABLE "messages" ADD COLUMN "has_media" INTEGER;
ALTER TABLE "messages" ADD COLUMN "conversation_id" TEXT;
ALTER TABLE "messages" ADD COLUMN "type" TEXT;
ALTER TABLE "icebreakers" ADD COLUMN "question" TEXT;
ALTER TABLE "icebreakers" ADD COLUMN "tone" TEXT;
ALTER TABLE "icebreakers" ADD COLUMN "target_audience" TEXT;
ALTER TABLE "icebreakers" ADD COLUMN "effectiveness" TEXT;
ALTER TABLE "icebreakers" ADD COLUMN "usage_count" REAL;
ALTER TABLE "icebreakers" ADD COLUMN "created_by" TEXT;
ALTER TABLE "ai_models" ADD COLUMN "quality" TEXT;
ALTER TABLE "ai_models" ADD COLUMN "cost_per_token_input" TEXT;
ALTER TABLE "users" ADD COLUMN "suspended" TEXT;
ALTER TABLE "users" ADD COLUMN "banned" TEXT;
ALTER TABLE "users" ADD COLUMN "email_verified" TEXT;
ALTER TABLE "users" ADD COLUMN "ban_reason" TEXT;
ALTER TABLE "users" ADD COLUMN "must_reset_password" TEXT;
ALTER TABLE "users" ADD COLUMN "requires_verification" TEXT;
ALTER TABLE "users" ADD COLUMN "suspension_reason" TEXT;
ALTER TABLE "users" ADD COLUMN "created_at" TEXT;
ALTER TABLE "admin_users" ADD COLUMN "uid" TEXT;
ALTER TABLE "dating_coach_sessions" ADD COLUMN "uid" TEXT;
ALTER TABLE "dating_coach_sessions" ADD COLUMN "session_type" TEXT;
ALTER TABLE "dating_coach_sessions" ADD COLUMN "satisfaction_rating" REAL;
ALTER TABLE "dating_coach_sessions" ADD COLUMN "topic" TEXT;
ALTER TABLE "dating_coach_sessions" ADD COLUMN "context_payload" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "session_id" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "uid" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "category_scores" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "strengths" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "growth_areas" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "actionable_tips" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "ai_summary" TEXT;
ALTER TABLE "profile_reviews" ADD COLUMN "created_at" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "session_id" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "uid" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "message_text" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "emotional_tone" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "attachment_signals" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "improvement_suggestions" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "analysis_payload" TEXT;
ALTER TABLE "message_analyses" ADD COLUMN "created_at" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "session_id" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "uid" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "conversation_starters" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "topics_to_explore" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "topics_to_avoid" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "preparation_checklist" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "mindset_reminders" TEXT;
ALTER TABLE "date_prep_plans" ADD COLUMN "created_at" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "session_id" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "uid" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "guidance" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "exercises" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "resources" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "follow_up_scheduled_at" TEXT;
ALTER TABLE "relationship_advice" ADD COLUMN "created_at" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "session_id" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "uid" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "personalized_advice" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "daily_practices" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "warning_signs" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "professional_help_guidance" TEXT;
ALTER TABLE "breakup_support" ADD COLUMN "created_at" TEXT;
ALTER TABLE "coach_session_feedback" ADD COLUMN "uid" TEXT;
ALTER TABLE "coach_session_feedback" ADD COLUMN "comment" TEXT;
ALTER TABLE "ai_coach_insights" ADD COLUMN "is_read" INTEGER;
ALTER TABLE "ai_coach_insights" ADD COLUMN "uid" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "user_id" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "uid_a" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "uid_b" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "title" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "status" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "planner_uid" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "match_id" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "planned_date" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "description" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "type" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "planned_time" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "accepted_at" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "date_time" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "venue_type" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "timezone" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "budget_range" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "duration_minutes" REAL;
ALTER TABLE "date_plans" ADD COLUMN "ai_suggestions" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "backup_venues" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "itinerary" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "activities" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "budget" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "preparation" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "conversation_starters" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "outfit_suggestions" TEXT;
ALTER TABLE "swipes" ADD COLUMN "uid" TEXT;
ALTER TABLE "matches" ADD COLUMN "matched_uid" TEXT;
ALTER TABLE "matches" ADD COLUMN "uid" TEXT;
ALTER TABLE "matches" ADD COLUMN "unmatch_reason" TEXT;
ALTER TABLE "user_interests" ADD COLUMN "interest" TEXT;
ALTER TABLE "user_interests" ADD COLUMN "uid" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "age_range" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "key" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "distance_km" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "value" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "genders" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "user_id" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "relationship_goals" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "deal_breakers" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "must_haves" TEXT;
ALTER TABLE "user_preferences" ADD COLUMN "weight_factors" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "uid" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "extraversion" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "agreeableness" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "conscientiousness" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "neuroticism" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "openness" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "attachment_style" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "love_language_primary" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "love_language_secondary" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "communication_style" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "conflict_style" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "mbti_type" TEXT;
ALTER TABLE "profile_stats" ADD COLUMN "response_rate_percent" REAL;
ALTER TABLE "profile_stats" ADD COLUMN "profile_completion_percent" REAL;
ALTER TABLE "trusted_contacts" ADD COLUMN "uid" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "contact_uid" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "added_at" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "is_primary" INTEGER;
ALTER TABLE "trusted_contacts" ADD COLUMN "contact_name" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "verified" INTEGER;
ALTER TABLE "trusted_contacts" ADD COLUMN "contact_phone" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "status" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "nickname" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "contact_email" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "verified_at" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "relationship" TEXT;
ALTER TABLE "trusted_contacts" ADD COLUMN "can_view_location" INTEGER;
ALTER TABLE "trusted_contacts" ADD COLUMN "can_receive_alerts" INTEGER;
ALTER TABLE "ai_coaching_sessions" ADD COLUMN "type" TEXT;
ALTER TABLE "ai_coaching_sessions" ADD COLUMN "messages" TEXT;
ALTER TABLE "ai_coaching_sessions" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "ai_coaching_sessions" ADD COLUMN "context" TEXT;
ALTER TABLE "ai_coaching_sessions" ADD COLUMN "insights" TEXT;
ALTER TABLE "ai_coaching_sessions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "push_devices" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "circle_members" ADD COLUMN "user_id" TEXT;
ALTER TABLE "content_likes" ADD COLUMN "user_id" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "user_id" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "categories_json" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "social_links_json" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "id" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "creator_profiles" ADD COLUMN "category" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "subscriber_count" REAL;
ALTER TABLE "creator_profiles" ADD COLUMN "monthly_earnings" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "monetization_enabled" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "subscription_tiers_json" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "handle" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "settings" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "total_subscribers" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "tagline" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "monthly_revenue_cents" REAL;
ALTER TABLE "creator_profiles" ADD COLUMN "tier" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "total_content_count" REAL;
ALTER TABLE "creator_profiles" ADD COLUMN "verification_status" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "avg_engagement_rate" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "verification_badges" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "expertise" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "languages" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "location" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "timezone" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "monetization" TEXT;
ALTER TABLE "creator_profiles" ADD COLUMN "joined_at" TEXT;
ALTER TABLE "transactions" ADD COLUMN "platform_fee" TEXT;
ALTER TABLE "transactions" ADD COLUMN "creator_share" TEXT;
ALTER TABLE "transactions" ADD COLUMN "related_id" TEXT;
ALTER TABLE "transactions" ADD COLUMN "related_type" TEXT;
ALTER TABLE "transactions" ADD COLUMN "payment_processor" TEXT;
ALTER TABLE "transactions" ADD COLUMN "payment_processor_id" TEXT;
ALTER TABLE "transactions" ADD COLUMN "fees" TEXT;
ALTER TABLE "transactions" ADD COLUMN "tax" TEXT;
ALTER TABLE "transactions" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "payouts" ADD COLUMN "period_start" TEXT;
ALTER TABLE "payouts" ADD COLUMN "period_end" TEXT;
ALTER TABLE "payouts" ADD COLUMN "fees" TEXT;
ALTER TABLE "payouts" ADD COLUMN "tax_withheld" TEXT;
ALTER TABLE "payouts" ADD COLUMN "destination" TEXT;
ALTER TABLE "payouts" ADD COLUMN "failure_reason" TEXT;
ALTER TABLE "payouts" ADD COLUMN "completed_at" TEXT;
ALTER TABLE "payouts" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "brand_deals" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "brand_deals" ADD COLUMN "brand_id" TEXT;
ALTER TABLE "brand_deals" ADD COLUMN "contract" TEXT;
ALTER TABLE "brand_deals" ADD COLUMN "performance" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "views_count" REAL;
ALTER TABLE "marketplace_listings" ADD COLUMN "seller_uid" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "content_id" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "condition" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "merchandise_id" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "price" REAL;
ALTER TABLE "marketplace_listings" ADD COLUMN "type" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "location" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "tags" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "images" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "featured" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "quantity" REAL;
ALTER TABLE "marketplace_listings" ADD COLUMN "featured_until" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "sales_count" REAL;
ALTER TABLE "marketplace_listings" ADD COLUMN "view_count" REAL;
ALTER TABLE "marketplace_listings" ADD COLUMN "conversion_rate" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "seo" TEXT;
ALTER TABLE "marketplace_listings" ADD COLUMN "promotions" TEXT;
ALTER TABLE "creator_content" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "creator_content" ADD COLUMN "content_type" TEXT;
ALTER TABLE "creator_content" ADD COLUMN "tier_required" TEXT;
ALTER TABLE "creator_content" ADD COLUMN "is_scheduled" INTEGER;
ALTER TABLE "subscriptions" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "subscriptions" ADD COLUMN "user_id" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "uid" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "filters" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "tier_id" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "delivery" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "webhook_url" TEXT;
ALTER TABLE "subscriptions" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "tips" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "tips" ADD COLUMN "uid" TEXT;
ALTER TABLE "creator_revenue" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "creator_revenue" ADD COLUMN "source" TEXT;
ALTER TABLE "creator_analytics_cache" ADD COLUMN "creator_id" TEXT;
ALTER TABLE "creator_analytics_cache" ADD COLUMN "date" TEXT;
ALTER TABLE "date_debriefs" ADD COLUMN "uid" TEXT;
ALTER TABLE "date_debriefs" ADD COLUMN "overall_rating" REAL;
ALTER TABLE "date_debriefs" ADD COLUMN "chemistry_rating" REAL;
ALTER TABLE "date_debriefs" ADD COLUMN "conversation_rating" REAL;
ALTER TABLE "date_debriefs" ADD COLUMN "connection_rating" REAL;
ALTER TABLE "date_debriefs" ADD COLUMN "feedback" TEXT;
ALTER TABLE "date_debriefs" ADD COLUMN "highlights" TEXT;
ALTER TABLE "date_debriefs" ADD COLUMN "red_flags" TEXT;
ALTER TABLE "date_debriefs" ADD COLUMN "ai_insights" TEXT;
ALTER TABLE "date_debriefs" ADD COLUMN "is_shared" INTEGER;
ALTER TABLE "api_applications" ADD COLUMN "website_url" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "client_id" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "rate_limit_tier" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "team_members_json" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "client_secret_hash" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "rejected_at" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "redirect_uris_json" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "custom_rate_limit" REAL;
ALTER TABLE "api_applications" ADD COLUMN "rejection_reason" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "scopes_json" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "type" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "allowed_origins_json" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "webhook_url" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "webhook_secret" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "webhook_events_json" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "api_version" TEXT;
ALTER TABLE "api_applications" ADD COLUMN "terms_accepted" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "webhook_id" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "error" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "user_integration_id" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "event_id" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "payload" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "headers" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "response_headers" TEXT;
ALTER TABLE "webhook_deliveries" ADD COLUMN "duration_ms" TEXT;
ALTER TABLE "webhooks" ADD COLUMN "last_triggered_at" TEXT;
ALTER TABLE "webhooks" ADD COLUMN "last_failure_at" TEXT;
ALTER TABLE "webhooks" ADD COLUMN "failure_count" REAL;
ALTER TABLE "webhooks" ADD COLUMN "last_success_at" TEXT;
ALTER TABLE "webhooks" ADD COLUMN "success_count" REAL;
ALTER TABLE "oauth_auth_codes" ADD COLUMN "used_at" TEXT;
ALTER TABLE "oauth_tokens" ADD COLUMN "revoked_at" TEXT;
ALTER TABLE "sdk_packages" ADD COLUMN "is_official" INTEGER;
ALTER TABLE "api_documentation" ADD COLUMN "is_published" INTEGER;
ALTER TABLE "circles" ADD COLUMN "category" TEXT;
ALTER TABLE "circles" ADD COLUMN "member_count" REAL;
ALTER TABLE "circles" ADD COLUMN "activity_score" REAL;
ALTER TABLE "profile_devices" ADD COLUMN "is_active" INTEGER;
ALTER TABLE "profile_devices" ADD COLUMN "os_version" TEXT;
ALTER TABLE "profile_devices" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "profile_devices" ADD COLUMN "app_version" TEXT;
ALTER TABLE "community_events" ADD COLUMN "host_name" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "title" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "description" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "venue" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "latitude" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "suggested_date" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "longitude" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "deadline" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "preferences" TEXT;
ALTER TABLE "meetup_proposals" ADD COLUMN "reminder_settings" TEXT;
ALTER TABLE "safety_incidents" ADD COLUMN "evidence" TEXT;
ALTER TABLE "events" ADD COLUMN "event_type" TEXT;
ALTER TABLE "events" ADD COLUMN "category" TEXT;
ALTER TABLE "events" ADD COLUMN "source" TEXT;
ALTER TABLE "events" ADD COLUMN "user_id" TEXT;
ALTER TABLE "events" ADD COLUMN "session_id" TEXT;
ALTER TABLE "events" ADD COLUMN "timestamp" TEXT;
ALTER TABLE "events" ADD COLUMN "payload" TEXT;
ALTER TABLE "events" ADD COLUMN "metadata" TEXT;
ALTER TABLE "events" ADD COLUMN "schema_version" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "user_id" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "variant_id" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "event_name" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "event_value" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "event_properties" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "timestamp" TEXT;
ALTER TABLE "experiment_events" ADD COLUMN "session_id" TEXT;
ALTER TABLE "analytics_events" ADD COLUMN "properties" TEXT;
ALTER TABLE "analytics_events" ADD COLUMN "user_id" TEXT;
ALTER TABLE "analytics_events" ADD COLUMN "duration_seconds" REAL;
ALTER TABLE "analytics_events" ADD COLUMN "created_at" TEXT;
ALTER TABLE "group_chat_members" ADD COLUMN "group_id" TEXT;
ALTER TABLE "group_chats" ADD COLUMN "chat_type" TEXT;
ALTER TABLE "group_chats" ADD COLUMN "owner_uid" TEXT;
ALTER TABLE "group_chats" ADD COLUMN "is_private" INTEGER;
ALTER TABLE "group_chats" ADD COLUMN "settings" TEXT;
ALTER TABLE "user_presence" ADD COLUMN "last_seen" TEXT;
ALTER TABLE "user_presence" ADD COLUMN "current_activity" TEXT;
ALTER TABLE "user_presence" ADD COLUMN "current_group_id" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "id" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "content_type" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "source_id" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "locale" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "title" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "body" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "metadata" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "seo" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "created_at" TEXT;
ALTER TABLE "localized_content" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "follows" ADD COLUMN "follower_uid" TEXT;
ALTER TABLE "follows" ADD COLUMN "following_uid" TEXT;
ALTER TABLE "follows" ADD COLUMN "target_uid" TEXT;
ALTER TABLE "follows" ADD COLUMN "status" TEXT;
ALTER TABLE "follows" ADD COLUMN "created_at" TEXT;
ALTER TABLE "live_streams" ADD COLUMN "viewer_count" REAL;
ALTER TABLE "live_stream_chat" ADD COLUMN "uid" TEXT;
ALTER TABLE "live_stream_chat" ADD COLUMN "is_moderated" INTEGER;
ALTER TABLE "live_stream_gifts" ADD COLUMN "gift_type" TEXT;
ALTER TABLE "live_stream_gifts" ADD COLUMN "amount" REAL;
ALTER TABLE "live_stream_viewers" ADD COLUMN "id" TEXT;
ALTER TABLE "live_stream_viewers" ADD COLUMN "uid" TEXT;
ALTER TABLE "orders" ADD COLUMN "total_price" REAL;
ALTER TABLE "marketplace_orders" ADD COLUMN "buyer_uid" TEXT;
ALTER TABLE "marketplace_orders" ADD COLUMN "seller_uid" TEXT;
ALTER TABLE "marketplace_orders" ADD COLUMN "unit_price" REAL;
ALTER TABLE "marketplace_orders" ADD COLUMN "total_price" REAL;
ALTER TABLE "marketplace_orders" ADD COLUMN "currency" TEXT;
ALTER TABLE "marketplace_orders" ADD COLUMN "shipping_address" TEXT;
ALTER TABLE "feature_definitions" ADD COLUMN "tags" TEXT;
ALTER TABLE "notification_deliveries" ADD COLUMN "success" TEXT;
ALTER TABLE "notification_deliveries" ADD COLUMN "error" TEXT;
ALTER TABLE "notification_deliveries" ADD COLUMN "timestamp" TEXT;
ALTER TABLE "in_app_notifications" ADD COLUMN "title" TEXT;
ALTER TABLE "in_app_notifications" ADD COLUMN "read_at" TEXT;
ALTER TABLE "in_app_notifications" ADD COLUMN "body" TEXT;
ALTER TABLE "in_app_notifications" ADD COLUMN "data" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "device_id" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "device_name" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "platform" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "app_version" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "os_version" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "registered_at" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "last_seen_at" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "is_primary" INTEGER;
ALTER TABLE "device_registry" ADD COLUMN "capabilities" TEXT;
ALTER TABLE "device_registry" ADD COLUMN "sync_enabled" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "device_id" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "entity_type" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "entity_id" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "version" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "timestamp" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "checksum" TEXT;
ALTER TABLE "local_versions" ADD COLUMN "data" TEXT;
ALTER TABLE "load_tests" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "cohort_analyses" ADD COLUMN "size" TEXT;
ALTER TABLE "cohort_analyses" ADD COLUMN "metrics" TEXT;
ALTER TABLE "cohort_analyses" ADD COLUMN "revenue_curve" TEXT;
ALTER TABLE "cohort_analyses" ADD COLUMN "engagement_curve" TEXT;
ALTER TABLE "cohort_analyses" ADD COLUMN "compared_to" TEXT;
ALTER TABLE "cohort_analyses" ADD COLUMN "generated_at" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "description" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "hypothesis" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "status" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "type" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "results" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "schedule" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "created_by" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "started_at" TEXT;
ALTER TABLE "ab_tests" ADD COLUMN "completed_at" TEXT;
ALTER TABLE "churn_predictions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "match_predictions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "revenue_forecasts" ADD COLUMN "forecast_date" TEXT;
ALTER TABLE "engagement_predictions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "ltv_predictions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "ab_test_predictions" ADD COLUMN "experiment_id" TEXT;
ALTER TABLE "ab_test_predictions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "revenue_events" ADD COLUMN "source" TEXT;
ALTER TABLE "revenue_events" ADD COLUMN "currency" TEXT;
ALTER TABLE "invoices" ADD COLUMN "price_cents" REAL;
ALTER TABLE "user_embeddings" ADD COLUMN "user_id" TEXT;
ALTER TABLE "user_embeddings" ADD COLUMN "vector" TEXT;
ALTER TABLE "recommendation_feedback" ADD COLUMN "user_id" TEXT;
ALTER TABLE "recommendation_feedback" ADD COLUMN "recommendation_id" TEXT;
ALTER TABLE "recommendation_feedback" ADD COLUMN "surface" TEXT;
ALTER TABLE "recommendation_feedback" ADD COLUMN "timestamp" TEXT;
ALTER TABLE "expansion_referrals" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "expansion_referral_rewards" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "couples" ADD COLUMN "uid_a" TEXT;
ALTER TABLE "couples" ADD COLUMN "uid_b" TEXT;
ALTER TABLE "couples" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "relationship_health" ADD COLUMN "couple_id" TEXT;
ALTER TABLE "relationship_health" ADD COLUMN "assessment_date" TEXT;
ALTER TABLE "relationship_health" ADD COLUMN "communication_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "trust_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "intimacy_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "conflict_resolution_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "shared_values_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "support_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "fun_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "growth_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "overall_score" REAL;
ALTER TABLE "relationship_health" ADD COLUMN "notes" TEXT;
ALTER TABLE "conflict_events" ADD COLUMN "uid" TEXT;
ALTER TABLE "conflict_events" ADD COLUMN "repair_attempt" TEXT;
ALTER TABLE "conflict_events" ADD COLUMN "created_at" TEXT;
ALTER TABLE "intimacy_checkins" ADD COLUMN "uid" TEXT;
ALTER TABLE "intimacy_checkins" ADD COLUMN "intimacy_type" TEXT;
ALTER TABLE "intimacy_checkins" ADD COLUMN "notes" TEXT;
ALTER TABLE "relationship_goals" ADD COLUMN "milestone" TEXT;
ALTER TABLE "checkin_sessions" ADD COLUMN "uid" TEXT;
ALTER TABLE "checkin_sessions" ADD COLUMN "frequency" TEXT;
ALTER TABLE "checkin_sessions" ADD COLUMN "questions" TEXT;
ALTER TABLE "checkin_sessions" ADD COLUMN "ratings" TEXT;
ALTER TABLE "checkin_sessions" ADD COLUMN "action_items" TEXT;
ALTER TABLE "relationship_insights" ADD COLUMN "uid" TEXT;
ALTER TABLE "relationship_insights" ADD COLUMN "is_read" INTEGER;
ALTER TABLE "relationship_insights" ADD COLUMN "insight_type" TEXT;
ALTER TABLE "relationship_insights" ADD COLUMN "content" TEXT;
ALTER TABLE "relationship_insights" ADD COLUMN "strength" TEXT;
ALTER TABLE "relationship_insights" ADD COLUMN "action_suggested" TEXT;
ALTER TABLE "relationship_insights" ADD COLUMN "expires_at" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "match_id" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "target_date" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "type" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "title" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "description" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "significance" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "status" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "created_at" TEXT;
ALTER TABLE "relationship_milestones" ADD COLUMN "created_by" TEXT;
ALTER TABLE "moderation_actions" ADD COLUMN "uid" TEXT;
ALTER TABLE "video_verifications" ADD COLUMN "video_url" TEXT;
ALTER TABLE "video_verifications" ADD COLUMN "submitted_at" TEXT;
ALTER TABLE "video_verifications" ADD COLUMN "reviewed_at" TEXT;
ALTER TABLE "video_verifications" ADD COLUMN "liveness_checks_json" TEXT;
ALTER TABLE "video_verifications" ADD COLUMN "reviewed_by" TEXT;
ALTER TABLE "video_verifications" ADD COLUMN "confidence_score" REAL;
ALTER TABLE "safety_alerts" ADD COLUMN "acknowledged_at" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "uid" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "verification_score" REAL;
ALTER TABLE "safety_scores" ADD COLUMN "dimensions_json" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "behavior_score" REAL;
ALTER TABLE "safety_scores" ADD COLUMN "risk_flags_json" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "community_score" REAL;
ALTER TABLE "safety_scores" ADD COLUMN "last_calculated" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "accountability_score" REAL;
ALTER TABLE "safety_scores" ADD COLUMN "version" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "flags_json" TEXT;
ALTER TABLE "safety_scores" ADD COLUMN "calculated_at" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "uid" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "submitted_at" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "documents_json" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "selfie_url" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "video_url" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "expires_at" TEXT;
ALTER TABLE "verification_requests" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "date_check_ins" ADD COLUMN "checked_in_at" TEXT;
ALTER TABLE "date_check_ins" ADD COLUMN "location_json" TEXT;
ALTER TABLE "date_check_ins" ADD COLUMN "note" TEXT;
ALTER TABLE "date_check_ins" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "emergency_alerts" ADD COLUMN "resolved_at" TEXT;
ALTER TABLE "emergency_alerts" ADD COLUMN "resolved_by" TEXT;
ALTER TABLE "sessions" ADD COLUMN "user_id" TEXT;
ALTER TABLE "stories" ADD COLUMN "author_uid" TEXT;
ALTER TABLE "stories" ADD COLUMN "moderation_status" TEXT;
ALTER TABLE "stories" ADD COLUMN "close_friends_only" TEXT;
ALTER TABLE "stories" ADD COLUMN "highlight_ids" TEXT;
ALTER TABLE "stories" ADD COLUMN "stats" TEXT;
ALTER TABLE "stories" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "stories" ADD COLUMN "content_type" TEXT;
ALTER TABLE "stories" ADD COLUMN "allow_replies" TEXT;
ALTER TABLE "stories" ADD COLUMN "type" TEXT;
ALTER TABLE "stories" ADD COLUMN "media_thumbnail_url" TEXT;
ALTER TABLE "stories" ADD COLUMN "text_content" TEXT;
ALTER TABLE "stories" ADD COLUMN "media_metadata_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "font_style" TEXT;
ALTER TABLE "stories" ADD COLUMN "background_gradient" TEXT;
ALTER TABLE "stories" ADD COLUMN "music_track" TEXT;
ALTER TABLE "stories" ADD COLUMN "font_family" TEXT;
ALTER TABLE "stories" ADD COLUMN "poll_options" TEXT;
ALTER TABLE "stories" ADD COLUMN "mentions_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "question_prompt" TEXT;
ALTER TABLE "stories" ADD COLUMN "hashtags_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "link_url" TEXT;
ALTER TABLE "stories" ADD COLUMN "location_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "link_preview" TEXT;
ALTER TABLE "stories" ADD COLUMN "poll_data_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "custom_viewers" TEXT;
ALTER TABLE "stories" ADD COLUMN "question_data_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "mentions" TEXT;
ALTER TABLE "stories" ADD COLUMN "countdown_data_json" TEXT;
ALTER TABLE "stories" ADD COLUMN "location" TEXT;
ALTER TABLE "stories" ADD COLUMN "link_data_json" TEXT;
ALTER TABLE "story_views" ADD COLUMN "id" TEXT;
ALTER TABLE "story_views" ADD COLUMN "author_uid" TEXT;
ALTER TABLE "story_views" ADD COLUMN "view_duration" REAL;
ALTER TABLE "story_views" ADD COLUMN "view_duration_ms" TEXT;
ALTER TABLE "story_views" ADD COLUMN "reacted" TEXT;
ALTER TABLE "story_views" ADD COLUMN "reaction_emoji" TEXT;
ALTER TABLE "story_views" ADD COLUMN "replied" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "author_uid" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "content" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "type" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "content_type" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "media_metadata_json" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "reaction_emoji" TEXT;
ALTER TABLE "story_replies" ADD COLUMN "status" TEXT;
ALTER TABLE "stories" ADD COLUMN "circle_id" TEXT;
ALTER TABLE "stories" ADD COLUMN "is_highlight" INTEGER DEFAULT 0;
ALTER TABLE "stories" ADD COLUMN "highlight_id" TEXT;
ALTER TABLE "stories" ADD COLUMN "allow_shares" INTEGER DEFAULT 1;
ALTER TABLE "stories" ADD COLUMN "selected_uids_json" TEXT DEFAULT '[]';
ALTER TABLE "stories" ADD COLUMN "deleted_reason" TEXT;
ALTER TABLE "story_highlights" ADD COLUMN "author_uid" TEXT;
ALTER TABLE "story_highlights" ADD COLUMN "is_visible" INTEGER;
ALTER TABLE "story_highlights" ADD COLUMN "cover_story_id" TEXT;
ALTER TABLE "story_highlights" ADD COLUMN "name" TEXT;
ALTER TABLE "story_highlights" ADD COLUMN "story_ids" TEXT;
ALTER TABLE "story_highlights" ADD COLUMN "view_count" INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_stories_author ON stories(author_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_circle ON stories(circle_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_stories_highlight ON stories(author_uid, is_highlight, highlight_id, created_at DESC) WHERE is_highlight = 1;
CREATE INDEX IF NOT EXISTS idx_sv_author ON story_views(author_uid, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_sr_author ON story_replies(author_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sh_author ON story_highlights(author_uid, is_visible, created_at DESC);
ALTER TABLE "friend_connections" ADD COLUMN "uid" TEXT;
ALTER TABLE "friend_connections" ADD COLUMN "friend_uid" TEXT;
ALTER TABLE "friend_connections" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "friend_connections" ADD COLUMN "created_at" TEXT;
ALTER TABLE "friend_connections" ADD COLUMN "initiated_by" TEXT;
ALTER TABLE "social_circles" ADD COLUMN "circle_type" TEXT;
ALTER TABLE "social_circles" ADD COLUMN "tags" TEXT;
ALTER TABLE "social_circles" ADD COLUMN "is_public" INTEGER;
ALTER TABLE "circle_memberships" ADD COLUMN "uid" TEXT;
ALTER TABLE "social_activities" ADD COLUMN "actor_uid" TEXT;
ALTER TABLE "social_activities" ADD COLUMN "target_type" TEXT;
ALTER TABLE "social_activities" ADD COLUMN "circle_id" TEXT;
ALTER TABLE "social_activities" ADD COLUMN "target_id" TEXT;
ALTER TABLE "social_activities" ADD COLUMN "metadata" TEXT;
ALTER TABLE "friend_recommendations" ADD COLUMN "recommended_uid" TEXT;
ALTER TABLE "friend_recommendations" ADD COLUMN "algorithm" TEXT;
ALTER TABLE "friend_recommendations" ADD COLUMN "created_at" TEXT;
ALTER TABLE "group_activities" ADD COLUMN "host_uid" TEXT;
ALTER TABLE "group_activities" ADD COLUMN "capacity" TEXT;
ALTER TABLE "group_activities" ADD COLUMN "metadata" TEXT;
ALTER TABLE "activity_rsvps" ADD COLUMN "uid" TEXT;
ALTER TABLE "activity_rsvps" ADD COLUMN "rsvp_status" TEXT;
ALTER TABLE "event_attendees" ADD COLUMN "event_id" TEXT;
ALTER TABLE "event_attendees" ADD COLUMN "user_id" TEXT;
ALTER TABLE "event_attendees" ADD COLUMN "status" TEXT;
ALTER TABLE "profile_views" ADD COLUMN "id" TEXT;
ALTER TABLE "profile_views" ADD COLUMN "profile_uid" TEXT;
ALTER TABLE "profile_views" ADD COLUMN "view_type" TEXT;
ALTER TABLE "profile_views" ADD COLUMN "created_at" TEXT;
ALTER TABLE "profile_views" ADD COLUMN "source" TEXT;
ALTER TABLE "spotlight_analytics" ADD COLUMN "feature_id" TEXT;
ALTER TABLE "spotlight_analytics" ADD COLUMN "date" TEXT;
ALTER TABLE "spotlight_placements" ADD COLUMN "profile_uid" TEXT;
ALTER TABLE "spotlight_placements" ADD COLUMN "cost_coins" REAL;
ALTER TABLE "spotlight_placements" ADD COLUMN "created_at" TEXT;
ALTER TABLE "spotlight_placements" ADD COLUMN "cost_premium" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "packet_loss" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "session_id" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "mos_score" REAL;
ALTER TABLE "call_quality_metrics" ADD COLUMN "participant_uid" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "bitrate" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "latency" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "jitter" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "frame_rate" TEXT;
ALTER TABLE "call_quality_metrics" ADD COLUMN "cpu_usage" REAL;
ALTER TABLE "call_quality_metrics" ADD COLUMN "memory_usage" REAL;
ALTER TABLE "virtual_currencies" ADD COLUMN "code" TEXT;
ALTER TABLE "virtual_currencies" ADD COLUMN "decimals" TEXT;
ALTER TABLE "virtual_currencies" ADD COLUMN "display_order" TEXT;
ALTER TABLE "user_subscriptions" ADD COLUMN "uid" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "from_uid" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "to_uid" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "status" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "item_id" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "opened_at" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "quantity" REAL;
ALTER TABLE "gift_transactions" ADD COLUMN "animation_played" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "currency_id" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "price_paid" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "message" TEXT;
ALTER TABLE "gift_transactions" ADD COLUMN "is_anonymous" INTEGER;
ALTER TABLE "subscription_tiers" ADD COLUMN "display_order" TEXT;
ALTER TABLE "subscription_tiers" ADD COLUMN "currency_allowances" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "event_type" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "current_participants" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "category" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "tags" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "start_time" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "end_time" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "timezone" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "max_participants" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "is_public" INTEGER;
ALTER TABLE "virtual_events" ADD COLUMN "requires_approval" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "entry_fee_credits" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "min_age" REAL;
ALTER TABLE "virtual_events" ADD COLUMN "max_age" REAL;
ALTER TABLE "virtual_events" ADD COLUMN "gender_preference" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "location" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "thumbnail_url" TEXT;
ALTER TABLE "virtual_events" ADD COLUMN "settings" TEXT;
ALTER TABLE "voice_messages" ADD COLUMN "viewed_at" TEXT;
ALTER TABLE "video_messages" ADD COLUMN "viewed_at" TEXT;
ALTER TABLE "message_replies" ADD COLUMN "parent_message_type" TEXT;
ALTER TABLE "message_replies" ADD COLUMN "user_id" TEXT;
ALTER TABLE "message_replies" ADD COLUMN "content" TEXT;
ALTER TABLE "call_sessions" ADD COLUMN "started_at" TEXT;
ALTER TABLE "call_sessions" ADD COLUMN "ended_at" TEXT;
ALTER TABLE "call_sessions" ADD COLUMN "connected_at" TEXT;
ALTER TABLE "call_sessions" ADD COLUMN "ended_reason" TEXT;
ALTER TABLE "call_sessions" ADD COLUMN "duration" REAL;
ALTER TABLE "transcription_jobs" ADD COLUMN "result_json" TEXT;
ALTER TABLE "transcription_jobs" ADD COLUMN "error" TEXT;
ALTER TABLE "transcription_jobs" ADD COLUMN "completed_at" TEXT;
ALTER TABLE "translation_jobs" ADD COLUMN "message_id" TEXT;
ALTER TABLE "translation_jobs" ADD COLUMN "result" TEXT;
ALTER TABLE "translation_jobs" ADD COLUMN "error" TEXT;
ALTER TABLE "translation_jobs" ADD COLUMN "message_type" TEXT;
ALTER TABLE "translation_jobs" ADD COLUMN "target_language" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "user_id" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "auto_play_voice" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "auto_play_video" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "auto_download_wifi" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "auto_download_mobile" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "transcription_enabled" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "translation_enabled" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "default_transcription_language" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "default_translation_language" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "ephemeral_default_duration" REAL;
ALTER TABLE "voice_video_settings" ADD COLUMN "encryption_enabled" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "quality" TEXT;
ALTER TABLE "app_sessions" ADD COLUMN "uid" TEXT;
ALTER TABLE "app_sessions" ADD COLUMN "created_at" TEXT;
ALTER TABLE "api_quotas" ADD COLUMN "application_id" TEXT;
ALTER TABLE "api_quotas" ADD COLUMN "api_key_id" TEXT;
ALTER TABLE "api_quotas" ADD COLUMN "period" TEXT;
ALTER TABLE "api_quotas" ADD COLUMN "reset_at" TEXT;
ALTER TABLE "verifications" ADD COLUMN "uid" TEXT;
ALTER TABLE "api_quotas" ADD COLUMN "limit" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "api_quotas" ADD COLUMN "used" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "api_quotas" ADD COLUMN "created_at" TEXT;
ALTER TABLE "api_quotas" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "gifts" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "transportation" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "accessibility" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "weather_plan" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "reminders" TEXT;
ALTER TABLE "date_plans" ADD COLUMN "shared_with_match" INTEGER;
ALTER TABLE "date_plans" ADD COLUMN "match_feedback" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "values_priority" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "lifestyle_tags" TEXT;
ALTER TABLE "personality_assessments" ADD COLUMN "completed_at" TEXT;
ALTER TABLE "stories" ADD COLUMN "hashtags" TEXT;
ALTER TABLE "stories" ADD COLUMN "stickers" TEXT;
ALTER TABLE "stories" ADD COLUMN "replies_enabled" INTEGER DEFAULT 1;
ALTER TABLE "stories" ADD COLUMN "reactions_enabled" INTEGER DEFAULT 1;
ALTER TABLE "stories" ADD COLUMN "archived" INTEGER DEFAULT 0;
ALTER TABLE "follows" ADD COLUMN "is_close_friend" INTEGER DEFAULT 0;
ALTER TABLE "voice_video_settings" ADD COLUMN "noise_suppression" INTEGER DEFAULT 1;
ALTER TABLE "voice_video_settings" ADD COLUMN "echo_cancellation" INTEGER DEFAULT 1;
ALTER TABLE "voice_video_settings" ADD COLUMN "auto_gain_control" INTEGER DEFAULT 1;
ALTER TABLE "voice_video_settings" ADD COLUMN "created_at" TEXT;
ALTER TABLE "voice_video_settings" ADD COLUMN "updated_at" TEXT;
ALTER TABLE "profiles" ADD COLUMN "deleted_at" TEXT;
ALTER TABLE "profiles" ADD COLUMN "premium_tier" TEXT DEFAULT 'free';
ALTER TABLE "profiles" ADD COLUMN "upgraded_at" TEXT;
ALTER TABLE "push_notification_queue" ADD COLUMN "status" TEXT DEFAULT 'pending';
ALTER TABLE "telegram_updates" ADD COLUMN "processed" INTEGER DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_uid ON admin_users(uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_creator_profiles_id ON creator_profiles(id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_api_quotas_unique ON api_quotas(application_id, api_key_id, period, reset_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_personality_assessments_uid ON personality_assessments(uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_analyses_uid ON profile_analyses(uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_creator_uid_tier ON subscriptions(creator_id, uid, tier_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_date_debriefs_plan_uid ON date_debriefs(date_plan_id, uid);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_predictions_unique ON user_predictions(user_id, prediction_type, model_version);
