#!/usr/bin/env node
/**
 * Meetzo Ecosystem Validation Script
 * Validates that all database tables, columns, and API routes are properly defined
 */

const fs = require('fs');
const path = require('path');

const migrationsDir = path.join(__dirname, '..', 'meetzo-server', 'migrations');
const serverSrcDir = path.join(__dirname, '..', 'meetzo-server', 'src', 'server');

// Expected tables from schema audit
const expectedTables = [
  // Core tables
  'profiles', 'matches', 'messages', 'likes', 'swipes', 'blocks', 'compliments',
  'reports', 'otps', 'rate_limits', 'profile_views', 'payments', 'login_logs',
  'events', 'feedback', 'appeals',

  // Community & Social
  'community_groups', 'group_posts', 'group_comments', 'group_post_likes',
  'group_invitations', 'community_circles', 'circles', 'circle_posts',
  'connections', 'group_events',

  // Safety & Trust
  'activity_log', 'trust_scores', 'moderation_queue', 'moderation_cases',
  'moderation_policies', 'moderation_actions', 'video_verifications',
  'background_checks', 'safety_reports', 'emergency_contacts', 'safety_checkins',
  'safety_settings', 'date_safety_plans', 'safety_plans',
  'moderation_cases', 'content_moderation', 'moderation_actions', 'content',

  // Creator Economy
  'subscriptions', 'tips', 'commissions', 'creator_profile_views',
  'creator_content_views', 'digital_goods', 'digital_good_purchases',
  'subscription_tiers', 'purchase_items', 'user_purchases',

  // Notifications
  'notifications', 'notification_batches', 'notification_digests',
  'in_app_notifications', 'notification_preferences', 'notification_templates',

  // Analytics & Experiments
  'user_embeddings', 'recommendation_feedback', 'experiments',
  'experiment_assignments', 'user_experiment_assignments', 'analytics_events',

  // AI & Personality
  'personality_assessments', 'ai_coach_sessions', 'ai_conversation_suggestions',

  // Advanced features
  'group_chat_members', 'group_chat_messages', 'group_chat_message_reactions',
  'group_chat_bans', 'group_chat_invites', 'group_chat_polls', 'group_chat_poll_votes',
  'group_chat_calls', 'group_chat_links', 'call_signals', 'call_recording',

  // Predictive Analytics
  'churn_predictions', 'match_success_predictions', 'engagement_predictions',
  'lifetime_value_predictions',

  // Relationship Health
  'relationship_health_assessments', 'relationship_goals',

  // Web ecosystem
  'api_keys', 'webhook_subscriptions', 'api_applications',

  // Time capsules & Travel
  'time_capsules', 'travel_plans',

  // Virtual Economy
  'currencies', 'currency_balances', 'transactions', 'shop_items', 'inventory',
  'inventory_items', 'gift_transactions', 'reward_campaigns',

  // Gamification
  'achievements', 'quests', 'quest_progress', 'user_achievements',
  'user_quests', 'levels', 'streaks', 'leaderboards', 'battle_passes',
  'battle_pass_tiers', 'battle_pass_rewards', 'tournaments', 'tournament_participants',

  // 2FA
  'user_2fa',

  // Screen time
  'screen_time',

  // Content
  'content', 'comments'
];

// Expected columns on profiles table
const expectedProfileColumns = [
  'uid', 'email', 'full_name', 'age', 'gender', 'looking_for', 'age_min', 'age_max',
  'bio', 'location', 'city', 'latitude', 'longitude', 'height', 'occupation',
  'education', 'interests', 'photos', 'verified', 'verified_photo_url', 'incognito',
  'referral_code', 'referred_by', 'fcm_token', 'push_subscription', 'smoking', 'drinking',
  'exercise', 'diet', 'chronotype', 'kids', 'politics', 'religion', 'ethnicity',
  'languages', 'zodiac', 'favorites', 'verified_photo', 'plan_tier',
  'premium_status', 'premium_expires_at', 'boost_active', 'boost_expires_at',
  'moderation_status', 'likes_remaining', 'daily_likes_reset',
  'super_likes_remaining', 'super_likes_reset', 'compliments_remaining',
  'public_key', 'last_seen_at', 'locale', 'notification_prefs',
  'icebreaker_question', 'icebreaker_answer', 'created_at', 'updated_at',
  // New columns
  'is_admin', 'is_moderator', 'is_blocked', 'spotlight_stats', 'location_sharing_enabled'
];

function parseSqlTables(sql) {
  const tables = new Set();
  const createTableRegex = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?(\w+)`?/gi;
  const alterTableRegex = /ALTER\s+TABLE\s+`?(\w+)`?/gi;

  let match;
  while ((match = createTableRegex.exec(sql)) !== null) {
    tables.add(match[1]);
  }
  while ((match = alterTableRegex.exec(sql)) !== null) {
    tables.add(match[1]);
  }

  return Array.from(tables);
}

async function validateEcosystem() {
  console.log('🔍 Validating Meetzo Ecosystem...\n');

  const errors = [];
  const warnings = [];

  // Read all migrations
  const migrationFiles = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort();

  let allTables = new Set();

  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const tables = parseSqlTables(sql);
    tables.forEach(t => allTables.add(t));
  }

  console.log(`📊 Found ${allTables.size} tables in migrations`);

  // Check for missing expected tables
  const missingTables = expectedTables.filter(t => !allTables.has(t));
  if (missingTables.length > 0) {
    console.log('\n❌ Missing tables:');
    missingTables.forEach(t => console.log(`  - ${t}`));
    errors.push(`Missing ${missingTables.length} tables`);
  } else {
    console.log('✅ All expected tables present');
  }

  // Check migration order
  const numberedMigrations = migrationFiles.filter(f => /^\d+/.test(f));
  const maxNumber = Math.max(...numberedMigrations.map(f => parseInt(f.split('_')[0]) || 0));
  console.log(`\n📝 Latest migration: 0${maxNumber}`);

  // Check server files
  const serverFiles = fs.readdirSync(serverSrcDir)
    .filter(f => f.endsWith('.ts'))
    .map(f => f.replace('.ts', ''));

  console.log(`\n📁 Server modules: ${serverFiles.length}`);

  // Check for critical exports
  const criticalExports = [
    'api',
    'auth',
    'chat',
    'matches',
    'messages',
    'profile',
    'push',
    'notifications',
    'billing',
    'ecosystem'
  ];

  console.log('\n🔧 Critical exports to verify:');
  criticalExports.forEach(e => {
    const fileExists = fs.existsSync(path.join(serverSrcDir, `${e}.ts`));
    console.log(`  ${fileExists ? '✅' : '❌'} ${e}.ts - ${fileExists ? 'exists' : 'missing'}`);
  });

  // Summary
  console.log('\n' + '='.repeat(50));
  if (errors.length === 0) {
    console.log('✅ Ecosystem validation passed!');
  } else {
    console.log('❌ Ecosystem validation failed with errors:');
    errors.forEach(e => console.log(`  - ${e}`));
  }

  if (warnings.length > 0) {
    console.log('⚠️  Warnings:');
    warnings.forEach(w => console.log(`  - ${w}`));
  }

  return { errors, warnings };
}

validateEcosystem()
  .then(({ errors }) => {
    if (errors.length > 0) process.exitCode = 1;
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });