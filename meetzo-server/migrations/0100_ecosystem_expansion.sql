-- Ecosystem Expansion Migration
-- Creates all tables for the new modules

-- ============================================================================
-- AI MATCHING ENGINE
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_embeddings (
    uid TEXT PRIMARY KEY,
    embedding TEXT NOT NULL,
    version INTEGER DEFAULT 1,
    updated_at TEXT NOT NULL,
    model_version TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
    uid TEXT PRIMARY KEY,
    age_range TEXT NOT NULL DEFAULT '{"min":18,"max":99}',
    distance_km INTEGER DEFAULT 50,
    genders TEXT NOT NULL DEFAULT '[]',
    relationship_goals TEXT NOT NULL DEFAULT '[]',
    deal_breakers TEXT NOT NULL DEFAULT '[]',
    must_haves TEXT NOT NULL DEFAULT '[]',
    weight_factors TEXT NOT NULL DEFAULT '{"appearance":0.2,"personality":0.3,"values":0.2,"lifestyle":0.2,"location":0.1}',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS swipe_feedback (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    target_uid TEXT NOT NULL,
    action TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    match_result TEXT,
    conversation_started INTEGER DEFAULT 0,
    conversation_length INTEGER DEFAULT 0,
    date_occurred INTEGER DEFAULT 0,
    relationship_formed INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_swipe_feedback_uid ON swipe_feedback(uid);
CREATE INDEX IF NOT EXISTS idx_swipe_feedback_target ON swipe_feedback(target_uid);
CREATE INDEX IF NOT EXISTS idx_swipe_feedback_timestamp ON swipe_feedback(timestamp);

CREATE TABLE IF NOT EXISTS matching_model_metrics (
    id TEXT PRIMARY KEY,
    model_version TEXT NOT NULL,
    accuracy REAL NOT NULL,
    precision REAL NOT NULL,
    recall REAL NOT NULL,
    f1_score REAL NOT NULL,
    auc REAL NOT NULL,
    training_samples INTEGER NOT NULL,
    trained_at TEXT NOT NULL,
    feature_importance TEXT NOT NULL
);

-- ============================================================================
-- PRESENCE SYSTEM
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_presence (
    uid TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'offline',
    last_active TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT 'web',
    device_id TEXT NOT NULL,
    app_version TEXT NOT NULL,
    custom_status TEXT,
    show_online INTEGER DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS presence_subscriptions (
    uid TEXT NOT NULL,
    target_uid TEXT NOT NULL,
    subscribed_at TEXT NOT NULL,
    notify_on_online INTEGER DEFAULT 1,
    notify_on_offline INTEGER DEFAULT 1,
    notify_on_typing INTEGER DEFAULT 1,
    PRIMARY KEY (uid, target_uid)
);

CREATE TABLE IF NOT EXISTS presence_config (
    uid TEXT PRIMARY KEY,
    show_online_status INTEGER DEFAULT 1,
    show_last_seen INTEGER DEFAULT 1,
    show_typing_indicator INTEGER DEFAULT 1,
    auto_away_minutes INTEGER DEFAULT 5,
    busy_mode_enabled INTEGER DEFAULT 0,
    invisible_mode INTEGER DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_events (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    event_type TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    metadata TEXT,
    platform TEXT NOT NULL,
    device_id TEXT NOT NULL,
    session_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_events_uid ON activity_events(uid);
CREATE INDEX IF NOT EXISTS idx_activity_events_timestamp ON activity_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_activity_events_type ON activity_events(event_type);

-- ============================================================================
-- GROUP CHAT & COMMUNITIES
-- ============================================================================

CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL,
    avatar_url TEXT,
    banner_url TEXT,
    owner_id TEXT NOT NULL,
    member_count INTEGER DEFAULT 0,
    max_members INTEGER DEFAULT 500,
    is_public INTEGER DEFAULT 1,
    is_discoverable INTEGER DEFAULT 1,
    requires_approval INTEGER DEFAULT 0,
    category TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    rules TEXT,
    welcome_message TEXT,
    settings TEXT NOT NULL DEFAULT '{}',
    is_deleted INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_activity_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_groups_owner ON groups(owner_id);
CREATE INDEX IF NOT EXISTS idx_groups_type ON groups(type);
CREATE INDEX IF NOT EXISTS idx_groups_category ON groups(category);
CREATE INDEX IF NOT EXISTS idx_groups_public ON groups(is_public);
CREATE INDEX IF NOT EXISTS idx_groups_activity ON groups(last_activity_at);

CREATE TABLE IF NOT EXISTS group_channels (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL DEFAULT 'channel',
    position INTEGER DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_channels_group ON group_channels(group_id);

CREATE TABLE IF NOT EXISTS group_members (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    joined_at TEXT NOT NULL,
    invited_by TEXT,
    nickname TEXT,
    is_muted INTEGER DEFAULT 0,
    muted_until TEXT,
    notifications TEXT NOT NULL DEFAULT 'all',
    last_read_at TEXT NOT NULL,
    last_read_message_id TEXT,
    unread_count INTEGER DEFAULT 0,
    mention_count INTEGER DEFAULT 0,
    is_pinned INTEGER DEFAULT 0,
    custom_settings TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
    UNIQUE(group_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_group_members_uid ON group_members(uid);
CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_members_role ON group_members(role);

CREATE TABLE IF NOT EXISTS group_messages (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    content TEXT NOT NULL,
    media_urls TEXT NOT NULL DEFAULT '[]',
    media_meta TEXT NOT NULL DEFAULT '{}',
    reply_to_id TEXT,
    forward_from_id TEXT,
    thread_id TEXT,
    thread_reply_count INTEGER DEFAULT 0,
    is_pinned INTEGER DEFAULT 0,
    is_edited INTEGER DEFAULT 0,
    edited_at TEXT,
    is_deleted INTEGER DEFAULT 0,
    deleted_at TEXT,
    deleted_by TEXT,
    reactions TEXT NOT NULL DEFAULT '[]',
    mentions TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_messages_group ON group_messages(group_id);
CREATE INDEX IF NOT EXISTS idx_group_messages_thread ON group_messages(thread_id);
CREATE INDEX IF NOT EXISTS idx_group_messages_sender ON group_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_group_messages_created ON group_messages(created_at);

CREATE TABLE IF NOT EXISTS group_threads (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    root_message_id TEXT NOT NULL,
    title TEXT,
    participant_count INTEGER DEFAULT 0,
    message_count INTEGER DEFAULT 0,
    last_message_at TEXT NOT NULL,
    is_archived INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_threads_group ON group_threads(group_id);

CREATE TABLE IF NOT EXISTS group_polls (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    question TEXT NOT NULL,
    options TEXT NOT NULL,
    allow_multiple INTEGER DEFAULT 0,
    is_anonymous INTEGER DEFAULT 0,
    ends_at TEXT,
    total_votes INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS poll_votes (
    id TEXT PRIMARY KEY,
    poll_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    option_ids TEXT NOT NULL,
    voted_at TEXT NOT NULL,
    UNIQUE(poll_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON poll_votes(poll_id);

CREATE TABLE IF NOT EXISTS group_invites (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL,
    max_uses INTEGER DEFAULT 100,
    uses INTEGER DEFAULT 0,
    expires_at TEXT,
    is_revoked INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_invites_code ON group_invites(code);

CREATE TABLE IF NOT EXISTS group_events (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    location TEXT,
    latitude REAL,
    longitude REAL,
    max_attendees INTEGER,
    rsvp_required INTEGER DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_events_group ON group_events(group_id);
CREATE INDEX IF NOT EXISTS idx_group_events_start ON group_events(start_time);

CREATE TABLE IF NOT EXISTS event_rsvps (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    status TEXT NOT NULL,
    responded_at TEXT NOT NULL,
    UNIQUE(event_id, uid)
);

-- ============================================================================
-- LIVE STREAMING
-- ============================================================================

CREATE TABLE IF NOT EXISTS streams (
    id TEXT PRIMARY KEY,
    stream_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    type TEXT NOT NULL DEFAULT 'public',
    status TEXT NOT NULL DEFAULT 'scheduled',
    owner_id TEXT NOT NULL,
    co_hosts TEXT NOT NULL DEFAULT '[]',
    scheduled_at TEXT,
    started_at TEXT,
    ended_at TEXT,
    duration INTEGER DEFAULT 0,
    viewer_count INTEGER DEFAULT 0,
    peak_viewers INTEGER DEFAULT 0,
    total_views INTEGER DEFAULT 0,
    thumbnail_url TEXT,
    recording_url TEXT,
    hls_url TEXT,
    dash_url TEXT,
    ingest_url TEXT NOT NULL,
    chat_enabled INTEGER DEFAULT 1,
    donations_enabled INTEGER DEFAULT 1,
    moderation_settings TEXT NOT NULL DEFAULT '{}',
    settings TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_streams_owner ON streams(owner_id);
CREATE INDEX IF NOT EXISTS idx_streams_status ON streams(status);
CREATE INDEX IF NOT EXISTS idx_streams_category ON streams(category);
CREATE INDEX IF NOT EXISTS idx_streams_started ON streams(started_at);

CREATE TABLE IF NOT EXISTS stream_viewers (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    joined_at TEXT NOT NULL,
    left_at TEXT,
    watch_time INTEGER DEFAULT 0,
    quality TEXT NOT NULL DEFAULT 'auto',
    platform TEXT NOT NULL DEFAULT 'web',
    is_subscriber INTEGER DEFAULT 0,
    is_moderator INTEGER DEFAULT 0,
    is_vip INTEGER DEFAULT 0,
    UNIQUE(stream_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_stream_viewers_stream ON stream_viewers(stream_id);
CREATE INDEX IF NOT EXISTS idx_stream_viewers_uid ON stream_viewers(uid);

CREATE TABLE IF NOT EXISTS stream_chat (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    username TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'text',
    metadata TEXT NOT NULL DEFAULT '{}',
    is_deleted INTEGER DEFAULT 0,
    deleted_by TEXT,
    deleted_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stream_chat_stream ON stream_chat(stream_id);
CREATE INDEX IF NOT EXISTS idx_stream_chat_created ON stream_chat(created_at);

CREATE TABLE IF NOT EXISTS stream_donations (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    donor_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    message TEXT,
    is_anonymous INTEGER DEFAULT 0,
    payment_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'completed',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stream_donations_stream ON stream_donations(stream_id);

CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    subscriber_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at TEXT NOT NULL,
    renews_at TEXT NOT NULL,
    cancelled_at TEXT,
    payment_method_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_stream ON subscriptions(stream_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_subscriber ON subscriptions(subscriber_id);

CREATE TABLE IF NOT EXISTS stream_clips (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    start_time REAL NOT NULL,
    end_time REAL NOT NULL,
    duration REAL NOT NULL,
    thumbnail_url TEXT,
    video_url TEXT NOT NULL,
    view_count INTEGER DEFAULT 0,
    is_published INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stream_clips_stream ON stream_clips(stream_id);

CREATE TABLE IF NOT EXISTS stream_schedules (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    scheduled_at TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    is_recurring INTEGER DEFAULT 0,
    recurrence_rule TEXT,
    reminder_enabled INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stream_schedules_owner ON stream_schedules(owner_id);
CREATE INDEX IF NOT EXISTS idx_stream_schedules_scheduled ON stream_schedules(scheduled_at);

CREATE TABLE IF NOT EXISTS stream_raids (
    id TEXT PRIMARY KEY,
    from_stream_id TEXT NOT NULL,
    to_stream_id TEXT NOT NULL,
    raider_count INTEGER NOT NULL,
    initiated_at TEXT NOT NULL,
    completed_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
);

-- ============================================================================
-- MARKETPLACE & CREATOR ECONOMY
-- ============================================================================

CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    category TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    price INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    compare_at_price INTEGER,
    images TEXT NOT NULL DEFAULT '[]',
    videos TEXT NOT NULL DEFAULT '[]',
    thumbnail_url TEXT,
    inventory TEXT NOT NULL DEFAULT '{}',
    variants TEXT NOT NULL DEFAULT '[]',
    digital_assets TEXT NOT NULL DEFAULT '[]',
    seo TEXT NOT NULL DEFAULT '{}',
    settings TEXT NOT NULL DEFAULT '{}',
    stats TEXT NOT NULL DEFAULT '{}',
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_creator ON products(creator_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_products_type ON products(type);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    buyer_id TEXT NOT NULL,
    items TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    shipping INTEGER NOT NULL,
    discount INTEGER NOT NULL,
    total INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'pending',
    payment_id TEXT,
    payment_method TEXT,
    shipping_address TEXT,
    billing_address TEXT,
    notes TEXT,
    metadata TEXT,
    fulfilled_at TEXT,
    cancelled_at TEXT,
    refunded_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    order_id TEXT,
    user_id TEXT NOT NULL,
    creator_id TEXT,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'pending',
    description TEXT NOT NULL,
    fee INTEGER NOT NULL DEFAULT 0,
    net_amount INTEGER NOT NULL,
    metadata TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_creator ON transactions(creator_id);
CREATE INDEX IF NOT EXISTS idx_transactions_order ON transactions(order_id);

CREATE TABLE IF NOT EXISTS payouts (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'pending',
    method TEXT NOT NULL,
    account_details TEXT NOT NULL DEFAULT '{}',
    transactions TEXT NOT NULL DEFAULT '[]',
    fee INTEGER NOT NULL DEFAULT 0,
    net_amount INTEGER NOT NULL,
    processed_at TEXT,
    failed_reason TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payouts_creator ON payouts(creator_id);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status);

CREATE TABLE IF NOT EXISTS creator_profiles (
    uid TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    bio TEXT NOT NULL,
    avatar_url TEXT,
    banner_url TEXT,
    website TEXT,
    social_links TEXT NOT NULL DEFAULT '{}',
    categories TEXT NOT NULL DEFAULT '[]',
    is_verified INTEGER DEFAULT 0,
    verification_tier TEXT NOT NULL DEFAULT 'none',
    stats TEXT NOT NULL DEFAULT '{}',
    payout_settings TEXT NOT NULL DEFAULT '{}',
    affiliate_program TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS affiliates (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    affiliate_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    commission_rate REAL NOT NULL,
    custom_links TEXT NOT NULL DEFAULT '[]',
    stats TEXT NOT NULL DEFAULT '{}',
    joined_at TEXT NOT NULL,
    UNIQUE(creator_id, affiliate_id)
);

CREATE INDEX IF NOT EXISTS idx_affiliates_affiliate ON affiliates(affiliate_id);

CREATE TABLE IF NOT EXISTS coupons (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL,
    value REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    min_order_amount INTEGER,
    max_discount INTEGER,
    usage_limit INTEGER NOT NULL,
    usage_count INTEGER DEFAULT 0,
    per_user_limit INTEGER DEFAULT 1,
    applies_to TEXT NOT NULL DEFAULT 'all',
    target_ids TEXT NOT NULL DEFAULT '[]',
    starts_at TEXT NOT NULL,
    expires_at TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);

CREATE TABLE IF NOT EXISTS coupon_usage (
    id TEXT PRIMARY KEY,
    coupon_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    used_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    buyer_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    images TEXT NOT NULL DEFAULT '[]',
    is_verified_purchase INTEGER DEFAULT 1,
    is_anonymous INTEGER DEFAULT 0,
    helpful_count INTEGER DEFAULT 0,
    unhelpful_count INTEGER DEFAULT 0,
    creator_response TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_reviews_buyer ON reviews(buyer_id);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    asker_id TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT,
    answered_by TEXT,
    answered_at TEXT,
    is_public INTEGER DEFAULT 1,
    upvotes INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_questions_product ON questions(product_id);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    parent_id TEXT,
    image_url TEXT,
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    product_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    product_ids TEXT NOT NULL DEFAULT '[]',
    is_public INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collections_creator ON collections(creator_id);

-- ============================================================================
-- EXPERIMENTATION PLATFORM
-- ============================================================================

CREATE TABLE IF NOT EXISTS experiments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    hypothesis TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    variants TEXT NOT NULL,
    targeting TEXT NOT NULL DEFAULT '{}',
    allocation TEXT NOT NULL DEFAULT '{}',
    metrics TEXT NOT NULL,
    schedule TEXT NOT NULL DEFAULT '{}',
    statistical_config TEXT NOT NULL DEFAULT '{}',
    results TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_experiments_owner ON experiments(owner_id);
CREATE INDEX IF NOT EXISTS idx_experiments_status ON experiments(status);

CREATE TABLE IF NOT EXISTS experiment_assignments (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    assigned_at TEXT NOT NULL,
    attributes TEXT NOT NULL DEFAULT '{}',
    UNIQUE(experiment_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_experiment_assignments_exp ON experiment_assignments(experiment_id);

CREATE TABLE IF NOT EXISTS experiment_events (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    event_name TEXT NOT NULL,
    event_value REAL,
    event_properties TEXT NOT NULL DEFAULT '{}',
    timestamp TEXT NOT NULL,
    session_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_experiment_events_exp ON experiment_events(experiment_id);

CREATE TABLE IF NOT EXISTS feature_flags (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL DEFAULT 'boolean',
    default_value TEXT NOT NULL,
    variants TEXT NOT NULL DEFAULT '[]',
    targeting TEXT NOT NULL DEFAULT '{}',
    environments TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    owner_id TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiment_segments (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    name TEXT NOT NULL,
    definition TEXT NOT NULL,
    size INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holdback_experiments (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    holdback_percentage REAL NOT NULL,
    holdback_variant_id TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT,
    is_active INTEGER DEFAULT 1
);

-- ============================================================================
-- ADMIN ANALYTICS
-- ============================================================================

CREATE TABLE IF NOT EXISTS metric_definitions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    sql TEXT NOT NULL,
    parameters TEXT NOT NULL DEFAULT '[]',
    default_time_range TEXT NOT NULL,
    dimensions TEXT NOT NULL DEFAULT '[]',
    unit TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL DEFAULT 'number',
    owner_id TEXT NOT NULL,
    is_system INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS metric_aggregates (
    id TEXT PRIMARY KEY,
    metric_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    granularity TEXT NOT NULL,
    value REAL NOT NULL,
    dimensions TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(metric_id, timestamp, granularity, dimensions)
);

CREATE INDEX IF NOT EXISTS idx_metric_aggregates_metric ON metric_aggregates(metric_id);
CREATE INDEX IF NOT EXISTS idx_metric_aggregates_timestamp ON metric_aggregates(timestamp);

CREATE TABLE IF NOT EXISTS cohort_analyses (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    definition TEXT NOT NULL,
    periods TEXT NOT NULL,
    retention_curve TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS funnel_analyses (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    steps TEXT NOT NULL,
    conversion_rates TEXT NOT NULL,
    drop_off_rates TEXT NOT NULL,
    median_time_to_convert REAL NOT NULL,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_segments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    definition TEXT NOT NULL,
    size INTEGER DEFAULT 0,
    growth_rate REAL DEFAULT 0,
    metrics TEXT NOT NULL DEFAULT '{}',
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    metric_id TEXT NOT NULL,
    condition TEXT NOT NULL,
    severity TEXT NOT NULL,
    channels TEXT NOT NULL DEFAULT '[]',
    is_active INTEGER DEFAULT 1,
    cooldown_minutes INTEGER DEFAULT 60,
    last_triggered TEXT,
    trigger_count INTEGER DEFAULT 0,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_events (
    id TEXT PRIMARY KEY,
    alert_id TEXT NOT NULL,
    metric_value REAL NOT NULL,
    threshold REAL NOT NULL,
    severity TEXT NOT NULL,
    message TEXT NOT NULL,
    acknowledged INTEGER DEFAULT 0,
    acknowledged_by TEXT,
    acknowledged_at TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_events_alert ON alert_events(alert_id);
CREATE INDEX IF NOT EXISTS idx_alert_events_created ON alert_events(created_at);

CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL,
    schedule TEXT,
    format TEXT NOT NULL,
    metrics TEXT NOT NULL DEFAULT '[]',
    dimensions TEXT NOT NULL DEFAULT '[]',
    filters TEXT NOT NULL DEFAULT '{}',
    recipients TEXT NOT NULL DEFAULT '[]',
    owner_id TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    last_run_at TEXT,
    next_run_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_runs (
    id TEXT PRIMARY KEY,
    report_id TEXT NOT NULL,
    status TEXT NOT NULL,
    format TEXT NOT NULL,
    file_url TEXT,
    error TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    row_count INTEGER
);

-- ============================================================================
-- EVENT STREAMING
-- ============================================================================

CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    category TEXT NOT NULL,
    source TEXT NOT NULL,
    user_id TEXT,
    session_id TEXT,
    timestamp TEXT NOT NULL,
    payload TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}',
    schema_version INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS event_schemas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    schema TEXT NOT NULL,
    required_fields TEXT NOT NULL DEFAULT '[]',
    deprecated INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(event_type, version)
);

CREATE TABLE IF NOT EXISTS streams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL,
    config TEXT NOT NULL DEFAULT '{}',
    partitions INTEGER DEFAULT 1,
    retention_hours INTEGER DEFAULT 168,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stream_processors (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    input_streams TEXT NOT NULL DEFAULT '[]',
    output_streams TEXT NOT NULL DEFAULT '[]',
    logic TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT '{}',
    config TEXT NOT NULL DEFAULT '{}',
    is_running INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS real_time_dashboards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    owner_id TEXT NOT NULL,
    is_public INTEGER DEFAULT 0,
    widgets TEXT NOT NULL DEFAULT '[]',
    refresh_interval INTEGER DEFAULT 5000,
    time_range TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stream_alert_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    stream_id TEXT NOT NULL,
    condition TEXT NOT NULL,
    severity TEXT NOT NULL,
    channels TEXT NOT NULL DEFAULT '[]',
    cooldown INTEGER DEFAULT 300,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stream_alert_events (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL,
    stream_id TEXT NOT NULL,
    value REAL NOT NULL,
    threshold REAL NOT NULL,
    severity TEXT NOT NULL,
    message TEXT NOT NULL,
    context TEXT NOT NULL DEFAULT '{}',
    acknowledged INTEGER DEFAULT 0,
    acknowledged_by TEXT,
    acknowledged_at TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    stream_id TEXT NOT NULL,
    filters TEXT NOT NULL DEFAULT '{}',
    delivery TEXT NOT NULL DEFAULT 'websocket',
    webhook_url TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS event_replays (
    id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    filters TEXT,
    speed REAL DEFAULT 1,
    output_stream TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    progress INTEGER DEFAULT 0,
    events_processed INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
);

-- ============================================================================
-- SECURITY & FRAUD DETECTION
-- ============================================================================

CREATE TABLE IF NOT EXISTS security_events (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    session_id TEXT,
    ip TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    device_fingerprint TEXT,
    event_type TEXT NOT NULL,
    risk_score INTEGER DEFAULT 0,
    threat_level TEXT NOT NULL DEFAULT 'low',
    action_taken TEXT NOT NULL DEFAULT 'allow',
    details TEXT NOT NULL DEFAULT '{}',
    metadata TEXT NOT NULL DEFAULT '{}',
    timestamp TEXT NOT NULL,
    resolved INTEGER DEFAULT 0,
    resolved_by TEXT,
    resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id);
CREATE INDEX IF NOT EXISTS idx_security_events_ip ON security_events(ip);
CREATE INDEX IF NOT EXISTS idx_security_events_timestamp ON security_events(timestamp);

CREATE TABLE IF NOT EXISTS device_fingerprints (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    fingerprint TEXT NOT NULL UNIQUE,
    components TEXT NOT NULL,
    confidence INTEGER NOT NULL,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    seen_count INTEGER DEFAULT 1,
    is_trusted INTEGER DEFAULT 0,
    trust_score INTEGER DEFAULT 0,
    labels TEXT NOT NULL DEFAULT '[]',
    metadata TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_device_fingerprints_user ON device_fingerprints(user_id);
CREATE INDEX IF NOT EXISTS idx_device_fingerprints_fp ON device_fingerprints(fingerprint);

CREATE TABLE IF NOT EXISTS user_risk_profiles (
    user_id TEXT PRIMARY KEY,
    overall_risk_score INTEGER DEFAULT 10,
    risk_level TEXT NOT NULL DEFAULT 'low',
    factors TEXT NOT NULL DEFAULT '[]',
    trusted_devices TEXT NOT NULL DEFAULT '[]',
    suspicious_activities TEXT NOT NULL DEFAULT '[]',
    verification_status TEXT NOT NULL DEFAULT '{"email":0,"phone":0,"identity":0,"address":0,"payment":0,"level":"unverified"}',
    account_age INTEGER DEFAULT 0,
    last_risk_update TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suspicious_activities (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    severity TEXT NOT NULL,
    description TEXT NOT NULL,
    detected_at TEXT NOT NULL,
    resolved INTEGER DEFAULT 0,
    action_taken TEXT,
    resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_suspicious_activities_user ON suspicious_activities(user_id);

CREATE TABLE IF NOT EXISTS fraud_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL,
    severity TEXT NOT NULL,
    conditions TEXT NOT NULL DEFAULT '[]',
    action TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    priority INTEGER DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS compliance_records (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    framework TEXT NOT NULL,
    event_type TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    legal_basis TEXT NOT NULL,
    processed_by TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    retention_expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_compliance_records_user ON compliance_records(user_id);

CREATE TABLE IF NOT EXISTS data_subject_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    request_details TEXT NOT NULL DEFAULT '{}',
    response_details TEXT,
    requested_at TEXT NOT NULL,
    completed_at TEXT,
    assigned_to TEXT
);

CREATE INDEX IF NOT EXISTS idx_dsr_user ON data_subject_requests(user_id);

CREATE TABLE IF NOT EXISTS security_audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    actor_type TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    old_values TEXT,
    new_values TEXT,
    ip TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    result TEXT NOT NULL,
    risk_score INTEGER DEFAULT 10,
    timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON security_audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON security_audit_logs(timestamp);

CREATE TABLE IF NOT EXISTS threat_intelligence_feeds (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    type TEXT NOT NULL,
    format TEXT NOT NULL,
    api_key TEXT,
    update_interval INTEGER NOT NULL,
    is_active INTEGER DEFAULT 1,
    last_updated TEXT,
    stats TEXT NOT NULL DEFAULT '{}',
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS threat_indicators (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    source TEXT NOT NULL,
    confidence INTEGER NOT NULL,
    description TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_threat_indicators_type_val ON threat_indicators(type, value);

-- ============================================================================
-- AI CONTENT GENERATION & MODERATION
-- ============================================================================

CREATE TABLE IF NOT EXISTS generated_content (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    prompt TEXT NOT NULL,
    content TEXT NOT NULL,
    model TEXT NOT NULL,
    tone TEXT,
    parameters TEXT NOT NULL DEFAULT '{}',
    metadata TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'generated',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_generated_content_user ON generated_content(user_id);
CREATE INDEX IF NOT EXISTS idx_generated_content_type ON generated_content(type);
CREATE INDEX IF NOT EXISTS idx_generated_content_status ON generated_content(status);

CREATE TABLE IF NOT EXISTS moderation_results (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL,
    user_id TEXT NOT NULL,
    action TEXT NOT NULL,
    categories TEXT NOT NULL DEFAULT '[]',
    confidence REAL NOT NULL,
    reasoning TEXT NOT NULL,
    flagged_segments TEXT NOT NULL DEFAULT '[]',
    safety_scores TEXT NOT NULL DEFAULT '{}',
    requires_human_review INTEGER DEFAULT 0,
    auto_action_taken INTEGER DEFAULT 0,
    processed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_moderation_results_content ON moderation_results(content_id);
CREATE INDEX IF NOT EXISTS idx_moderation_results_user ON moderation_results(user_id);

CREATE TABLE IF NOT EXISTS moderation_queue (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL,
    content TEXT NOT NULL,
    user_id TEXT NOT NULL,
    reporter_id TEXT,
    priority TEXT NOT NULL DEFAULT 'normal',
    status TEXT NOT NULL DEFAULT 'pending',
    assigned_to TEXT,
    ai_result TEXT,
    human_decision TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_moderation_queue_status ON moderation_queue(status);
CREATE INDEX IF NOT EXISTS idx_moderation_queue_priority ON moderation_queue(priority);

CREATE TABLE IF NOT EXISTS moderation_warnings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_policies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    patterns TEXT NOT NULL DEFAULT '[]',
    keywords TEXT NOT NULL DEFAULT '[]',
    action TEXT NOT NULL,
    threshold REAL NOT NULL DEFAULT 0.7,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS icebreakers (
    id TEXT PRIMARY KEY,
    question TEXT NOT NULL,
    category TEXT NOT NULL,
    tone TEXT NOT NULL,
    target_audience TEXT NOT NULL DEFAULT '["all"]',
    effectiveness REAL DEFAULT 50,
    usage_count INTEGER DEFAULT 0,
    created_by TEXT NOT NULL DEFAULT 'ai',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS date_ideas (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    location_type TEXT NOT NULL,
    budget TEXT NOT NULL,
    duration INTEGER NOT NULL,
    seasonality TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    ai_generated INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_models (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    provider TEXT NOT NULL,
    model_id TEXT NOT NULL,
    api_key TEXT NOT NULL,
    endpoint TEXT,
    parameters TEXT NOT NULL DEFAULT '{}',
    capabilities TEXT NOT NULL DEFAULT '[]',
    cost_per_token TEXT NOT NULL DEFAULT '{}',
    rate_limit TEXT NOT NULL DEFAULT '{}',
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- ============================================================================
-- COMPOSITE INDEXES FOR PERFORMANCE
-- ============================================================================

-- Security events composite indexes
CREATE INDEX IF NOT EXISTS idx_security_events_user_type ON security_events(user_id, event_type);
CREATE INDEX IF NOT EXISTS idx_security_events_ip_time ON security_events(ip, timestamp);

-- Device fingerprints composite
CREATE INDEX IF NOT EXISTS idx_device_fingerprints_user_trust ON device_fingerprints(user_id, is_trusted);

-- Group messages composite
CREATE INDEX IF NOT EXISTS idx_group_messages_group_created ON group_messages(group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_messages_thread_created ON group_messages(thread_id, created_at);

-- Stream chat composite
CREATE INDEX IF NOT EXISTS idx_stream_chat_stream_created ON stream_chat(stream_id, created_at DESC);

-- Generated content composite
CREATE INDEX IF NOT EXISTS idx_generated_content_user_type_status ON generated_content(user_id, type, status);

-- Moderation queue composite
CREATE INDEX IF NOT EXISTS idx_moderation_queue_status_priority ON moderation_queue(status, priority);

-- ============================================================================
-- TRIGGERS FOR UPDATED_AT
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS trigger_user_presence_updated
AFTER UPDATE ON user_presence
BEGIN
    UPDATE user_presence SET updated_at = datetime('now') WHERE uid = NEW.uid;
END;

CREATE TRIGGER IF NOT EXISTS trigger_presence_config_updated
AFTER UPDATE ON presence_config
BEGIN
    UPDATE presence_config SET updated_at = datetime('now') WHERE uid = NEW.uid;
END;

CREATE TRIGGER IF NOT EXISTS trigger_groups_updated
AFTER UPDATE ON groups
BEGIN
    UPDATE groups SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_group_members_updated
AFTER UPDATE ON group_members
BEGIN
    UPDATE group_members SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_streams_updated
AFTER UPDATE ON streams
BEGIN
    UPDATE streams SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_products_updated
AFTER UPDATE ON products
BEGIN
    UPDATE products SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_orders_updated
AFTER UPDATE ON orders
BEGIN
    UPDATE orders SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_creator_profiles_updated
AFTER UPDATE ON creator_profiles
BEGIN
    UPDATE creator_profiles SET updated_at = datetime('now') WHERE uid = NEW.uid;
END;

CREATE TRIGGER IF NOT EXISTS trigger_fraud_rules_updated
AFTER UPDATE ON fraud_rules
BEGIN
    UPDATE fraud_rules SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_content_policies_updated
AFTER UPDATE ON content_policies
BEGIN
    UPDATE content_policies SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_ai_models_updated
AFTER UPDATE ON ai_models
BEGIN
    UPDATE ai_models SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trigger_moderation_queue_updated
AFTER UPDATE ON moderation_queue
BEGIN
    UPDATE moderation_queue SET updated_at = datetime('now') WHERE id = NEW.id;
END;
