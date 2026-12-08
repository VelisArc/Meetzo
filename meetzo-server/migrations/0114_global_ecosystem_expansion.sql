-- ============================================================
-- Global Industry-Grade Ecosystem Expansion Migration
-- Version: 0114
-- Adds tables for all new modules:
-- ML Pipeline, Content Platform, Social Graph Intelligence,
-- Advanced Monetization, Real-time Collaboration, Developer Platform,
-- Predictive Lifecycle, Advanced Notifications, Global Platform,
-- Accessibility Engine, Advanced Safety Platform
-- ============================================================

-- ============================================================
-- ML PIPELINE & FEATURE STORE
-- ============================================================

CREATE TABLE IF NOT EXISTS feature_definitions (
    name TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('categorical', 'numerical', 'embedding', 'text', 'boolean', 'timestamp')),
    entity_type TEXT NOT NULL CHECK (entity_type IN ('user', 'item', 'interaction', 'session')),
    transformation_json TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    owner TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'deprecated'))
);

CREATE TABLE IF NOT EXISTS feature_vectors (
    entity_id TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    features_json TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (entity_id, entity_type)
);

CREATE TABLE IF NOT EXISTS model_registry (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    task_type TEXT NOT NULL CHECK (task_type IN ('ranking', 'classification', 'regression', 'embedding', 'generation', 'clustering')),
    framework TEXT NOT NULL CHECK (framework IN ('onnx', 'tensorflow', 'pytorch', 'sklearn', 'xgboost', 'lightgbm', 'custom')),
    version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'training' CHECK (status IN ('training', 'staging', 'production', 'archived', 'failed')),
    input_features_json TEXT NOT NULL,
    output_schema_json TEXT NOT NULL,
    metrics_json TEXT NOT NULL,
    config_json TEXT NOT NULL,
    artifact_uri TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deployed_at TEXT,
    ab_test_config_json TEXT
);

CREATE TABLE IF NOT EXISTS training_jobs (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL REFERENCES model_registry(id),
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
    config_json TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    logs_json TEXT NOT NULL DEFAULT '[]',
    metrics_json TEXT,
    started_at TEXT,
    completed_at TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inference_logs (
    request_id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL REFERENCES model_registry(id),
    model_version TEXT NOT NULL,
    entity_id TEXT,
    entity_type TEXT NOT NULL,
    latency_ms INTEGER NOT NULL,
    input_features_json TEXT NOT NULL,
    output_keys_json TEXT NOT NULL,
    timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drift_reports (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL REFERENCES model_registry(id),
    feature_name TEXT NOT NULL,
    drift_type TEXT NOT NULL CHECK (drift_type IN ('data_drift', 'concept_drift', 'prediction_drift')),
    severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    metric TEXT NOT NULL,
    current_value REAL NOT NULL,
    baseline_value REAL NOT NULL,
    threshold REAL NOT NULL,
    detected_at TEXT NOT NULL,
    details_json TEXT NOT NULL
);

-- Indexes for ML Pipeline
CREATE INDEX IF NOT EXISTS idx_feature_definitions_entity_type ON feature_definitions(entity_type);
CREATE INDEX IF NOT EXISTS idx_feature_definitions_status ON feature_definitions(status);
CREATE INDEX IF NOT EXISTS idx_feature_vectors_entity_type ON feature_vectors(entity_type);
CREATE INDEX IF NOT EXISTS idx_feature_vectors_timestamp ON feature_vectors(timestamp);
CREATE INDEX IF NOT EXISTS idx_model_registry_status ON model_registry(status);
CREATE INDEX IF NOT EXISTS idx_model_registry_task_type ON model_registry(task_type);
CREATE INDEX IF NOT EXISTS idx_training_jobs_model_id ON training_jobs(model_id);
CREATE INDEX IF NOT EXISTS idx_training_jobs_status ON training_jobs(status);
CREATE INDEX IF NOT EXISTS idx_inference_logs_model_id ON inference_logs(model_id);
CREATE INDEX IF NOT EXISTS idx_inference_logs_timestamp ON inference_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_drift_reports_model_id ON drift_reports(model_id);
CREATE INDEX IF NOT EXISTS idx_drift_reports_detected_at ON drift_reports(detected_at);

-- ============================================================
-- CONTENT PLATFORM
-- ============================================================

CREATE TABLE IF NOT EXISTS content_items (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES profiles(uid),
    type TEXT NOT NULL CHECK (type IN ('post', 'story', 'review', 'article', 'video', 'audio', 'image', 'poll', 'event_announcement', 'tip', 'paid_content', 'collaborative')),
    title TEXT,
    body TEXT,
    media_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    categories_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected', 'flagged', 'removed', 'archived', 'scheduled')),
    visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'followers', 'private', 'paid', 'circle')),
    circle_id TEXT,
    scheduled_at TEXT,
    published_at TEXT,
    moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected', 'flagged', 'escalated')),
    moderation_details_json TEXT,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    monetization_json TEXT,
    collaborations_json TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 1,
    parent_id TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_likes (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL REFERENCES content_items(id),
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    created_at TEXT NOT NULL,
    UNIQUE(content_id, user_id)
);

CREATE TABLE IF NOT EXISTS content_comments (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL REFERENCES content_items(id),
    author_id TEXT NOT NULL REFERENCES profiles(uid),
    parent_id TEXT REFERENCES content_comments(id),
    body TEXT NOT NULL,
    media_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'deleted', 'flagged')),
    metrics_json TEXT NOT NULL DEFAULT '{}',
    moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_saves (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL REFERENCES content_items(id),
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    created_at TEXT NOT NULL,
    UNIQUE(content_id, user_id)
);

CREATE TABLE IF NOT EXISTS content_shares (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL REFERENCES content_items(id),
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    platform TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_reports (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL REFERENCES content_items(id),
    reporter_id TEXT NOT NULL REFERENCES profiles(uid),
    reason TEXT NOT NULL CHECK (reason IN ('spam', 'inappropriate', 'harassment', 'hate_speech', 'misinformation', 'copyright', 'illegal', 'self_harm', 'scam', 'other')),
    description TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewing', 'resolved', 'dismissed')),
    moderator_id TEXT,
    resolution TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS creator_profiles (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    display_name TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    categories_json TEXT NOT NULL DEFAULT '[]',
    social_links_json TEXT NOT NULL DEFAULT '{}',
    monetization_enabled INTEGER NOT NULL DEFAULT 0,
    subscription_tiers_json TEXT NOT NULL DEFAULT '[]',
    total_subscribers INTEGER NOT NULL DEFAULT 0,
    monthly_revenue_cents INTEGER NOT NULL DEFAULT 0,
    total_content_count INTEGER NOT NULL DEFAULT 0,
    avg_engagement_rate REAL NOT NULL DEFAULT 0,
    verification_status TEXT NOT NULL DEFAULT 'none' CHECK (verification_status IN ('none', 'pending', 'verified', 'rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cover_image TEXT,
    author_id TEXT NOT NULL REFERENCES profiles(uid),
    content_ids_json TEXT NOT NULL DEFAULT '[]',
    is_public INTEGER NOT NULL DEFAULT 1,
    tags_json TEXT NOT NULL DEFAULT '[]',
    follower_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS moderation_logs (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL REFERENCES content_items(id),
    action TEXT NOT NULL,
    labels_json TEXT NOT NULL DEFAULT '[]',
    confidence REAL NOT NULL,
    reviewer TEXT NOT NULL,
    timestamp TEXT NOT NULL
);

-- Indexes for Content Platform
CREATE INDEX IF NOT EXISTS idx_content_items_author ON content_items(author_id);
CREATE INDEX IF NOT EXISTS idx_content_items_type ON content_items(type);
CREATE INDEX IF NOT EXISTS idx_content_items_status ON content_items(status);
CREATE INDEX IF NOT EXISTS idx_content_items_visibility ON content_items(visibility);
CREATE INDEX IF NOT EXISTS idx_content_items_published ON content_items(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_items_moderation ON content_items(moderation_status);
CREATE INDEX IF NOT EXISTS idx_content_likes_content ON content_likes(content_id);
CREATE INDEX IF NOT EXISTS idx_content_likes_user ON content_likes(user_id);
CREATE INDEX IF NOT EXISTS idx_content_comments_content ON content_comments(content_id);
CREATE INDEX IF NOT EXISTS idx_content_comments_parent ON content_comments(parent_id);
CREATE INDEX IF NOT EXISTS idx_content_comments_author ON content_comments(author_id);
CREATE INDEX IF NOT EXISTS idx_content_saves_content ON content_saves(content_id);
CREATE INDEX IF NOT EXISTS idx_content_saves_user ON content_saves(user_id);
CREATE INDEX IF NOT EXISTS idx_content_shares_content ON content_shares(content_id);
CREATE INDEX IF NOT EXISTS idx_content_reports_content ON content_reports(content_id);
CREATE INDEX IF NOT EXISTS idx_content_reports_reporter ON content_reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_content_collections_author ON content_collections(author_id);

-- ============================================================
-- SOCIAL GRAPH INTELLIGENCE
-- ============================================================

CREATE TABLE IF NOT EXISTS social_edges (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES profiles(uid),
    target_id TEXT NOT NULL REFERENCES profiles(uid),
    type TEXT NOT NULL CHECK (type IN ('follow', 'match', 'message', 'like', 'comment', 'share', 'view_profile', 'meet', 'call', 'gift', 'referral', 'block', 'report')),
    weight REAL NOT NULL DEFAULT 1,
    properties_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(source_id, target_id, type)
);

CREATE TABLE IF NOT EXISTS centrality_scores (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    degree_centrality REAL NOT NULL,
    in_degree_centrality REAL NOT NULL,
    out_degree_centrality REAL NOT NULL,
    betweenness_centrality REAL NOT NULL,
    closeness_centrality REAL NOT NULL,
    eigenvector_centrality REAL NOT NULL,
    page_rank REAL NOT NULL,
    influence_score REAL NOT NULL,
    trust_score REAL NOT NULL,
    computed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS communities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    member_ids_json TEXT NOT NULL DEFAULT '[]',
    size INTEGER NOT NULL,
    density REAL NOT NULL,
    modularity REAL NOT NULL,
    central_nodes_json TEXT NOT NULL DEFAULT '[]',
    topics_json TEXT NOT NULL DEFAULT '[]',
    health_score REAL NOT NULL,
    growth_rate REAL NOT NULL,
    engagement_rate REAL NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS graph_embeddings (
    node_id TEXT NOT NULL,
    node_type TEXT NOT NULL,
    vector_json TEXT NOT NULL,
    dimension INTEGER NOT NULL,
    model_version TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (node_id, model_version)
);

CREATE TABLE IF NOT EXISTS fraud_signals (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    signals_json TEXT NOT NULL DEFAULT '[]',
    risk_score REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'clean' CHECK (status IN ('clean', 'suspicious', 'flagged', 'banned')),
    detected_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_members (
    community_id TEXT NOT NULL REFERENCES communities(id),
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'banned')),
    joined_at TEXT NOT NULL,
    PRIMARY KEY (community_id, user_id)
);

-- Indexes for Social Graph
CREATE INDEX IF NOT EXISTS idx_social_edges_source ON social_edges(source_id);
CREATE INDEX IF NOT EXISTS idx_social_edges_target ON social_edges(target_id);
CREATE INDEX IF NOT EXISTS idx_social_edges_type ON social_edges(type);
CREATE INDEX IF NOT EXISTS idx_social_edges_weight ON social_edges(weight DESC);
CREATE INDEX IF NOT EXISTS idx_centrality_scores_influence ON centrality_scores(influence_score DESC);
CREATE INDEX IF NOT EXISTS idx_centrality_scores_trust ON centrality_scores(trust_score DESC);
CREATE INDEX IF NOT EXISTS idx_graph_embeddings_node ON graph_embeddings(node_id);
CREATE INDEX IF NOT EXISTS idx_fraud_signals_risk ON fraud_signals(risk_score DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_signals_status ON fraud_signals(status);

-- ============================================================
-- ADVANCED MONETIZATION
-- ============================================================

CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('subscription', 'consumable', 'non_consumable', 'virtual_currency', 'digital_good', 'service', 'advertising', 'sponsorship')),
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    billing_interval TEXT CHECK (billing_interval IN ('day', 'week', 'month', 'quarter', 'year')),
    trial_days INTEGER,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    is_active INTEGER NOT NULL DEFAULT 1,
    is_public INTEGER NOT NULL DEFAULT 1,
    tags_json TEXT NOT NULL DEFAULT '[]',
    category TEXT NOT NULL DEFAULT 'general',
    limits_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_tiers (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES products(id),
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    interval TEXT NOT NULL CHECK (interval IN ('day', 'week', 'month', 'quarter', 'year')),
    trial_days INTEGER NOT NULL DEFAULT 0,
    features_json TEXT NOT NULL DEFAULT '[]',
    limits_json TEXT NOT NULL DEFAULT '{}',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    product_id TEXT NOT NULL REFERENCES products(id),
    tier_id TEXT REFERENCES subscription_tiers(id),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'paused', 'expired', 'pending_cancellation')),
    current_period_start TEXT NOT NULL,
    current_period_end TEXT NOT NULL,
    trial_end TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    canceled_at TEXT,
    paused_at TEXT,
    payment_method_id TEXT,
    latest_invoice_id TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    subscription_id TEXT REFERENCES user_subscriptions(id),
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'paid', 'void', 'uncollectible')),
    items_json TEXT NOT NULL DEFAULT '[]',
    subtotal_cents INTEGER NOT NULL,
    tax_cents INTEGER NOT NULL DEFAULT 0,
    discount_cents INTEGER NOT NULL DEFAULT 0,
    total_cents INTEGER NOT NULL,
    paid_at TEXT,
    due_date TEXT NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    next_payment_attempt TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_methods (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    type TEXT NOT NULL CHECK (type IN ('card', 'bank_account', 'wallet', 'apple_pay', 'google_pay', 'paypal', 'crypto')),
    provider TEXT NOT NULL CHECK (provider IN ('stripe', 'razorpay', 'paypal', 'braintree', 'adyen', 'internal')),
    provider_id TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    is_default INTEGER NOT NULL DEFAULT 0,
    is_verified INTEGER NOT NULL DEFAULT 0,
    last_four TEXT,
    brand TEXT,
    expiry_month INTEGER,
    expiry_year INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wallets (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    balance_cents INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    pending_cents INTEGER NOT NULL DEFAULT 0,
    held_cents INTEGER NOT NULL DEFAULT 0,
    lifetime_earned_cents INTEGER NOT NULL DEFAULT 0,
    lifetime_spent_cents INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    type TEXT NOT NULL CHECK (type IN ('credit', 'debit', 'hold', 'release', 'refund', 'payout', 'fee', 'bonus')),
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    balance_after_cents INTEGER NOT NULL,
    description TEXT NOT NULL,
    reference_id TEXT,
    reference_type TEXT,
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed', 'reversed')),
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coupons (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('percentage', 'fixed_amount', 'free_trial', 'free_month')),
    value REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    max_uses INTEGER,
    max_uses_per_user INTEGER NOT NULL DEFAULT 1,
    used_count INTEGER NOT NULL DEFAULT 0,
    valid_from TEXT NOT NULL,
    valid_until TEXT,
    applicable_products_json TEXT NOT NULL DEFAULT '[]',
    applicable_tiers_json TEXT NOT NULL DEFAULT '[]',
    min_amount_cents INTEGER,
    first_purchase_only INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
    id TEXT PRIMARY KEY,
    coupon_id TEXT NOT NULL REFERENCES coupons(id),
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    invoice_id TEXT NOT NULL REFERENCES invoices(id),
    discount_cents INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace_listings (
    id TEXT PRIMARY KEY,
    seller_id TEXT NOT NULL REFERENCES profiles(uid),
    product_id TEXT NOT NULL REFERENCES products(id),
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    category TEXT NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    media_json TEXT NOT NULL DEFAULT '[]',
    inventory INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'sold_out', 'removed')),
    metrics_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace_orders (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES marketplace_listings(id),
    buyer_id TEXT NOT NULL REFERENCES profiles(uid),
    seller_id TEXT NOT NULL REFERENCES profiles(uid),
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price_cents INTEGER NOT NULL,
    total_cents INTEGER NOT NULL,
    fee_cents INTEGER NOT NULL,
    seller_amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'completed', 'cancelled', 'refunded', 'disputed')),
    shipping_address_json TEXT,
    tracking_number TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_campaigns (
    id TEXT PRIMARY KEY,
    advertiser_id TEXT NOT NULL REFERENCES profiles(uid),
    name TEXT NOT NULL,
    objective TEXT NOT NULL CHECK (objective IN ('impressions', 'clicks', 'conversions', 'installs', 'engagement')),
    targeting_json TEXT NOT NULL DEFAULT '{}',
    creative_json TEXT NOT NULL DEFAULT '{}',
    budget_cents INTEGER NOT NULL,
    spent_cents INTEGER NOT NULL DEFAULT 0,
    bid_strategy TEXT NOT NULL CHECK (bid_strategy IN ('cpm', 'cpc', 'cpa', 'maximize_conversions')),
    bid_amount_cents INTEGER,
    schedule_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'active', 'paused', 'completed', 'rejected')),
    metrics_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS regional_pricing (
    product_id TEXT NOT NULL REFERENCES products(id),
    country_code TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    tax_included INTEGER NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 0,
    purchase_power_parity REAL NOT NULL DEFAULT 1,
    effective_date TEXT NOT NULL,
    expiry_date TEXT,
    PRIMARY KEY (product_id, country_code, effective_date)
);

CREATE TABLE IF NOT EXISTS payment_transactions (
    id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES invoices(id),
    payment_method_id TEXT NOT NULL REFERENCES payment_methods(id),
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'pending', 'refunded')),
    error TEXT,
    created_at TEXT NOT NULL
);

-- Indexes for Monetization
CREATE INDEX IF NOT EXISTS idx_products_type ON products(type);
CREATE INDEX IF NOT EXISTS idx_subscription_tiers_product ON subscription_tiers(product_id);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user ON user_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status ON user_subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_due_date ON invoices(due_date);
CREATE INDEX IF NOT EXISTS idx_payment_methods_user ON payment_methods(user_id);
CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_user ON coupon_redemptions(user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_seller ON marketplace_listings(seller_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_status ON marketplace_listings(status);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer ON marketplace_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_seller ON marketplace_orders(seller_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_status ON marketplace_orders(status);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_advertiser ON ad_campaigns(advertiser_id);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status ON ad_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_regional_pricing_product ON regional_pricing(product_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_invoice ON payment_transactions(invoice_id);

-- ============================================================
-- REAL-TIME COLLABORATION
-- ============================================================

CREATE TABLE IF NOT EXISTS collaboration_sessions (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('document', 'date_plan', 'itinerary', 'profile', 'whiteboard', 'playlist', 'gallery', 'voting', 'decision', 'checklist', 'budget')),
    title TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES profiles(uid),
    participants_json TEXT NOT NULL DEFAULT '[]',
    document_json TEXT NOT NULL DEFAULT '{}',
    settings_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended', 'archived')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    ended_at TEXT
);

CREATE TABLE IF NOT EXISTS voting_sessions (
    id TEXT PRIMARY KEY,
    collaboration_id TEXT NOT NULL REFERENCES collaboration_sessions(id),
    question TEXT NOT NULL,
    options_json TEXT NOT NULL DEFAULT '[]',
    settings_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled')),
    results_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    ended_at TEXT
);

CREATE TABLE IF NOT EXISTS collaborative_tasks (
    id TEXT PRIMARY KEY,
    collaboration_id TEXT NOT NULL REFERENCES collaboration_sessions(id),
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    assignee_id TEXT REFERENCES profiles(uid),
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'done', 'blocked')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    due_date TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    dependencies_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Indexes for Collaboration
CREATE INDEX IF NOT EXISTS idx_collab_sessions_owner ON collaboration_sessions(owner_id);
CREATE INDEX IF NOT EXISTS idx_collab_sessions_status ON collaboration_sessions(status);
CREATE INDEX IF NOT EXISTS idx_voting_sessions_collab ON voting_sessions(collaboration_id);
CREATE INDEX IF NOT EXISTS idx_collab_tasks_collab ON collaborative_tasks(collaboration_id);
CREATE INDEX IF NOT EXISTS idx_collab_tasks_assignee ON collaborative_tasks(assignee_id);

-- ============================================================
-- DEVELOPER PLATFORM
-- ============================================================

CREATE TABLE IF NOT EXISTS developer_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES profiles(uid),
    organization_name TEXT,
    website TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
    tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'starter', 'professional', 'enterprise')),
    billing_email TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    developer_id TEXT NOT NULL REFERENCES developer_accounts(id),
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
    scopes_json TEXT NOT NULL DEFAULT '[]',
    rate_limit_json TEXT NOT NULL DEFAULT '{}',
    quota_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired', 'suspended')),
    last_used_at TEXT,
    expires_at TEXT,
    ip_whitelist_json TEXT NOT NULL DEFAULT '[]',
    referrer_whitelist_json TEXT NOT NULL DEFAULT '[]',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
    id TEXT PRIMARY KEY,
    developer_id TEXT NOT NULL REFERENCES developer_accounts(id),
    api_key_id TEXT NOT NULL REFERENCES api_keys(id),
    url TEXT NOT NULL,
    events_json TEXT NOT NULL DEFAULT '[]',
    secret TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'failed', 'disabled')),
    retry_policy_json TEXT NOT NULL DEFAULT '{}',
    headers_json TEXT NOT NULL DEFAULT '{}',
    filter_json TEXT,
    stats_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id TEXT PRIMARY KEY,
    webhook_id TEXT NOT NULL REFERENCES webhook_endpoints(id),
    event_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    attempt INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed', 'retrying')),
    response_status INTEGER,
    response_body TEXT,
    error TEXT,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    next_retry_at TEXT,
    created_at TEXT NOT NULL,
    delivered_at TEXT
);

CREATE TABLE IF NOT EXISTS api_documentation (
    id TEXT PRIMARY KEY,
    version TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    openapi_spec TEXT NOT NULL,
    is_public INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sdk_packages (
    id TEXT PRIMARY KEY,
    language TEXT NOT NULL CHECK (language IN ('typescript', 'kotlin', 'swift', 'python', 'go', 'rust', 'dart')),
    version TEXT NOT NULL,
    download_url TEXT NOT NULL,
    changelog TEXT NOT NULL DEFAULT '',
    dependencies_json TEXT NOT NULL DEFAULT '{}',
    min_api_version TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS marketplace_integrations (
    id TEXT PRIMARY KEY,
    developer_id TEXT NOT NULL REFERENCES developer_accounts(id),
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    logo_url TEXT,
    category TEXT NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    pricing_json TEXT NOT NULL DEFAULT '{}',
    auth_type TEXT NOT NULL CHECK (auth_type IN ('api_key', 'oauth2', 'none')),
    oauth_config_json TEXT,
    endpoints_json TEXT NOT NULL DEFAULT '[]',
    documentation_url TEXT,
    support_url TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'published', 'rejected', 'deprecated')),
    rating REAL NOT NULL DEFAULT 0,
    review_count INTEGER NOT NULL DEFAULT 0,
    install_count INTEGER NOT NULL DEFAULT 0,
    revenue_share REAL NOT NULL DEFAULT 0.3,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_usage_logs (
    id TEXT PRIMARY KEY,
    api_key_id TEXT NOT NULL REFERENCES api_keys(id),
    developer_id TEXT NOT NULL REFERENCES developer_accounts(id),
    endpoint TEXT NOT NULL,
    method TEXT NOT NULL,
    status_code INTEGER NOT NULL,
    latency_ms INTEGER NOT NULL,
    request_size INTEGER NOT NULL DEFAULT 0,
    response_size INTEGER NOT NULL DEFAULT 0,
    ip_address TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    timestamp TEXT NOT NULL
);

-- Indexes for Developer Platform
CREATE INDEX IF NOT EXISTS idx_developer_accounts_user ON developer_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_developer ON webhook_endpoints(developer_id);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_api_key ON webhook_endpoints(api_key_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_status ON webhook_deliveries(status);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_next_retry ON webhook_deliveries(next_retry_at);
CREATE INDEX IF NOT EXISTS idx_marketplace_integrations_developer ON marketplace_integrations(developer_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_integrations_status ON marketplace_integrations(status);
CREATE INDEX IF NOT EXISTS idx_api_usage_logs_api_key ON api_usage_logs(api_key_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_logs_developer ON api_usage_logs(developer_id);
CREATE INDEX IF NOT EXISTS idx_api_usage_logs_timestamp ON api_usage_logs(timestamp);

-- ============================================================
-- PREDICTIVE LIFECYCLE
-- ============================================================

CREATE TABLE IF NOT EXISTS user_predictions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    prediction_type TEXT NOT NULL CHECK (prediction_type IN ('churn_7d', 'churn_30d', 'churn_90d', 'ltv_30d', 'ltv_90d', 'ltv_lifetime', 'upgrade_probability', 'engagement_score', 'reactivation_probability', 'viral_potential', 'payment_failure_risk')),
    score REAL NOT NULL,
    percentile REAL NOT NULL,
    risk_segment TEXT NOT NULL CHECK (risk_segment IN ('very_low', 'low', 'medium', 'high', 'very_high', 'critical')),
    confidence REAL NOT NULL,
    features_json TEXT NOT NULL DEFAULT '[]',
    model_version TEXT NOT NULL,
    predicted_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    predicted_churn_date TEXT,
    recommended_actions_json TEXT,
    estimated_value_at_risk INTEGER,
    predicted_ltv_cents INTEGER,
    confidence_interval_json TEXT,
    revenue_components_json TEXT,
    target_tier TEXT,
    estimated_upgrade_value_cents INTEGER,
    time_to_upgrade_days INTEGER,
    recommended_offers_json TEXT
);

CREATE TABLE IF NOT EXISTS intervention_campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    target_segment TEXT NOT NULL CHECK (target_segment IN ('very_low', 'low', 'medium', 'high', 'very_high', 'critical')),
    prediction_types_json TEXT NOT NULL DEFAULT '[]',
    actions_json TEXT NOT NULL DEFAULT '[]',
    schedule_json TEXT NOT NULL DEFAULT '{}',
    ab_test_config_json TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'completed', 'archived')),
    metrics_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_performance (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    prediction_type TEXT NOT NULL,
    metrics_json TEXT NOT NULL,
    feature_importance_json TEXT NOT NULL DEFAULT '[]',
    evaluated_at TEXT NOT NULL,
    data_period_start TEXT NOT NULL,
    data_period_end TEXT NOT NULL
);

-- Indexes for Predictive Lifecycle
CREATE INDEX IF NOT EXISTS idx_user_predictions_user ON user_predictions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_predictions_type ON user_predictions(prediction_type);
CREATE INDEX IF NOT EXISTS idx_user_predictions_model ON user_predictions(model_version);
CREATE INDEX IF NOT EXISTS idx_user_predictions_predicted ON user_predictions(predicted_at);
CREATE INDEX IF NOT EXISTS idx_intervention_campaigns_status ON intervention_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_model_performance_model ON model_performance(model_id);

-- ============================================================
-- ADVANCED NOTIFICATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS notification_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('match', 'message', 'like', 'system', 'marketing', 'security', 'billing', 'social', 'event', 'reminder', 'achievement', 'recommendation', 'safety', 'verification')),
    channels_json TEXT NOT NULL DEFAULT '[]',
    subject TEXT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    html_body TEXT,
    data_schema_json TEXT NOT NULL DEFAULT '{}',
    localization_json TEXT NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected', 'archived')),
    approved_by TEXT,
    approved_at TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    template_id TEXT NOT NULL REFERENCES notification_templates(id),
    category TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent', 'critical')),
    channels_json TEXT NOT NULL DEFAULT '[]',
    data_json TEXT NOT NULL DEFAULT '{}',
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    html_body TEXT,
    subject TEXT,
    action_url TEXT,
    action_label TEXT,
    image_url TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'sent', 'delivered', 'failed', 'read', 'dismissed', 'archived')),
    scheduled_at TEXT,
    sent_at TEXT,
    delivered_at TEXT,
    read_at TEXT,
    dismissed_at TEXT,
    action_clicked_at TEXT,
    delivery_attempts_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    global_enabled INTEGER NOT NULL DEFAULT 1,
    channels_json TEXT NOT NULL DEFAULT '{}',
    categories_json TEXT NOT NULL DEFAULT '{}',
    quiet_hours_json TEXT NOT NULL DEFAULT '{}',
    frequency_caps_json TEXT NOT NULL DEFAULT '{}',
    locale TEXT NOT NULL DEFAULT 'en',
    timezone TEXT NOT NULL DEFAULT 'UTC',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_batches (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    template_id TEXT NOT NULL REFERENCES notification_templates(id),
    audience_json TEXT NOT NULL DEFAULT '{}',
    schedule_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'completed', 'failed', 'cancelled')),
    metrics_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ab_test_notifications (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    template_id TEXT NOT NULL REFERENCES notification_templates(id),
    variants_json TEXT NOT NULL DEFAULT '[]',
    audience_json TEXT NOT NULL DEFAULT '{}',
    metrics_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'running', 'completed', 'stopped')),
    winner_variant_id TEXT,
    confidence REAL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS in_app_notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    notification_id TEXT NOT NULL REFERENCES notifications(id),
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ab_test_notifications_status ON ab_test_notifications(status);
CREATE INDEX IF NOT EXISTS idx_in_app_notifications_user ON in_app_notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_in_app_notifications_read ON in_app_notifications(read);

-- ============================================================
-- GLOBAL PLATFORM
-- ============================================================

CREATE TABLE IF NOT EXISTS localized_content (
    key TEXT NOT NULL,
    namespace TEXT NOT NULL,
    translations_json TEXT NOT NULL DEFAULT '{}',
    context TEXT,
    plural_forms_json TEXT NOT NULL DEFAULT '{}',
    variables_json TEXT NOT NULL DEFAULT '[]',
    last_updated TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    PRIMARY KEY (key, namespace)
);

CREATE TABLE IF NOT EXISTS translation_jobs (
    id TEXT PRIMARY KEY,
    source_language TEXT NOT NULL,
    target_languages_json TEXT NOT NULL DEFAULT '[]',
    content_keys_json TEXT NOT NULL DEFAULT '[]',
    namespace TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('human', 'machine', 'hybrid')),
    machine_provider TEXT CHECK (machine_provider IN ('google', 'deepl', 'azure', 'aws')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'review', 'completed', 'failed')),
    assigned_to TEXT,
    quality_score REAL,
    created_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS regional_pricing_config (
    product_id TEXT NOT NULL REFERENCES products(id),
    country_code TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    tax_included INTEGER NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 0,
    purchase_power_parity REAL NOT NULL DEFAULT 1,
    effective_date TEXT NOT NULL,
    expiry_date TEXT,
    PRIMARY KEY (product_id, country_code, effective_date)
);

-- Indexes for Global Platform
CREATE INDEX IF NOT EXISTS idx_localized_content_namespace ON localized_content(namespace);
CREATE INDEX IF NOT EXISTS idx_translation_jobs_status ON translation_jobs(status);
CREATE INDEX IF NOT EXISTS idx_regional_pricing_config_product ON regional_pricing_config(product_id);

-- ============================================================
-- ACCESSIBILITY ENGINE
-- ============================================================

CREATE TABLE IF NOT EXISTS accessibility_profiles (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    disabilities_json TEXT NOT NULL DEFAULT '[]',
    assistive_technologies_json TEXT NOT NULL DEFAULT '[]',
    preferences_json TEXT NOT NULL DEFAULT '{}',
    customizations_json TEXT NOT NULL DEFAULT '{}',
    last_assessed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accessibility_audits (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL CHECK (target_type IN ('page', 'component', 'flow', 'api')),
    target_id TEXT NOT NULL,
    standard TEXT NOT NULL CHECK (standard IN ('wcag_2_2_a', 'wcag_2_2_aa', 'wcag_2_2_aaa', 'section_508', 'en_301_549', 'ada', 'bitv_2_0')),
    scanner TEXT NOT NULL DEFAULT 'axe_core' CHECK (scanner IN ('axe_core', 'custom', 'manual')),
    violations_json TEXT NOT NULL DEFAULT '[]',
    passes_json TEXT NOT NULL DEFAULT '[]',
    incomplete_json TEXT NOT NULL DEFAULT '[]',
    inapplicable_json TEXT NOT NULL DEFAULT '[]',
    score REAL NOT NULL,
    timestamp TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS alternative_formats (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('document', 'image', 'video', 'audio', 'page')),
    format TEXT NOT NULL CHECK (format IN ('braille', 'large_print', 'audio', 'daisy', 'epub', 'sign_language', 'plain_text', 'high_contrast', 'simplified', 'easy_read')),
    language TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'processing', 'ready', 'failed', 'delivered')),
    download_url TEXT,
    requested_by TEXT NOT NULL REFERENCES profiles(uid),
    requested_at TEXT NOT NULL,
    completed_at TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_alternative_formats_source ON alternative_formats(source_id, source_type);
CREATE INDEX IF NOT EXISTS idx_alternative_formats_requested_by ON alternative_formats(requested_by);
CREATE INDEX IF NOT EXISTS idx_alternative_formats_status ON alternative_formats(status);

-- ============================================================
-- ADVANCED SAFETY PLATFORM
-- ============================================================

CREATE TABLE IF NOT EXISTS safety_analyses (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL CHECK (content_type IN ('text', 'image', 'video', 'audio', 'profile', 'message', 'transaction')),
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    categories_json TEXT NOT NULL DEFAULT '[]',
    overall_risk TEXT NOT NULL CHECK (overall_risk IN ('none', 'low', 'medium', 'high', 'critical', 'emergency')),
    confidence REAL NOT NULL,
    actions_json TEXT NOT NULL DEFAULT '[]',
    reasoning TEXT NOT NULL,
    model_version TEXT NOT NULL,
    analyzed_at TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS user_safety_profiles (
    user_id TEXT PRIMARY KEY REFERENCES profiles(uid),
    trust_score INTEGER NOT NULL DEFAULT 50,
    risk_level TEXT NOT NULL DEFAULT 'none' CHECK (risk_level IN ('none', 'low', 'medium', 'high', 'critical', 'emergency')),
    verification_status_json TEXT NOT NULL DEFAULT '{}',
    verification_types_json TEXT NOT NULL DEFAULT '[]',
    safety_flags_json TEXT NOT NULL DEFAULT '[]',
    behavioral_baseline_json TEXT NOT NULL DEFAULT '{}',
    incident_history_json TEXT NOT NULL DEFAULT '[]',
    restrictions_json TEXT NOT NULL DEFAULT '[]',
    last_assessed_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS safety_reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL REFERENCES profiles(uid),
    reported_user_id TEXT NOT NULL REFERENCES profiles(uid),
    category TEXT NOT NULL CHECK (category IN ('harassment', 'hate_speech', 'violence', 'sexual_content', 'child_safety', 'self_harm', 'suicide', 'eating_disorder', 'scam', 'fraud', 'identity_theft', 'catfishing', 'romance_scam', 'financial_fraud', 'money_laundering', 'prohibited_items', 'illegal_activities', 'terrorism', 'extremism', 'misinformation', 'doxxing', 'revenge_porn', 'stalking', 'impersonation', 'spam', 'phishing', 'malware')),
    description TEXT NOT NULL,
    evidence_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'triaged', 'investigating', 'resolved', 'dismissed')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical', 'emergency')),
    assigned_to TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS safety_resources (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('harassment', 'hate_speech', 'violence', 'sexual_content', 'child_safety', 'self_harm', 'suicide', 'eating_disorder', 'scam', 'fraud', 'identity_theft', 'catfishing', 'romance_scam', 'financial_fraud', 'money_laundering', 'prohibited_items', 'illegal_activities', 'terrorism', 'extremism', 'misinformation', 'doxxing', 'revenge_porn', 'stalking', 'impersonation', 'spam', 'phishing', 'malware', 'general')),
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('hotline', 'website', 'article', 'video', 'tool', 'organization')),
    url TEXT,
    phone TEXT,
    regions_json TEXT NOT NULL DEFAULT '[]',
    languages_json TEXT NOT NULL DEFAULT '[]',
    available_24h INTEGER NOT NULL DEFAULT 0,
    is_emergency INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS date_safety_plans (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    match_id TEXT REFERENCES profiles(uid),
    date_details_json TEXT NOT NULL DEFAULT '{}',
    check_ins_json TEXT NOT NULL DEFAULT '[]',
    emergency_contacts_json TEXT NOT NULL DEFAULT '[]',
    safe_word TEXT,
    share_location_with_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'completed', 'cancelled', 'emergency')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS safety_escalations (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES profiles(uid),
    report_id TEXT REFERENCES safety_reports(id),
    analysis_json TEXT,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'resolved', 'closed')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS authority_reports (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES profiles(uid),
    analysis_json TEXT NOT NULL,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'acknowledged', 'investigating', 'closed'))
);

-- Indexes for Safety Platform
CREATE INDEX IF NOT EXISTS idx_safety_analyses_user ON safety_analyses(user_id);
CREATE INDEX IF NOT EXISTS idx_safety_analyses_content ON safety_analyses(content_id, content_type);
CREATE INDEX IF NOT EXISTS idx_safety_analyses_risk ON safety_analyses(overall_risk);
CREATE INDEX IF NOT EXISTS idx_user_safety_profiles_trust ON user_safety_profiles(trust_score);
CREATE INDEX IF NOT EXISTS idx_user_safety_profiles_risk ON user_safety_profiles(risk_level);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reporter ON safety_reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reported ON safety_reports(reported_user_id);
CREATE INDEX IF NOT EXISTS idx_safety_reports_status ON safety_reports(status);
CREATE INDEX IF NOT EXISTS idx_safety_escalations_user ON safety_escalations(user_id);
CREATE INDEX IF NOT EXISTS idx_authority_reports_user ON authority_reports(user_id);

-- Migration tracking
INSERT OR IGNORE INTO _cf_migrations (name) VALUES ('0114_global_ecosystem_expansion.sql');
