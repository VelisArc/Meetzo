-- Meetzo Travel/Dating Mode System
-- Complete travel mode with location-based discovery, trip planning, and local matching

-- Travel Plans (user's upcoming trips)
CREATE TABLE IF NOT EXISTS travel_plans (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  destination_city TEXT NOT NULL,
  destination_country TEXT NOT NULL,
  destination_latitude REAL,
  destination_longitude REAL,
  start_date TEXT NOT NULL, -- ISO date
  end_date TEXT NOT NULL, -- ISO date
  timezone TEXT,
  title TEXT, -- e.g., "Business trip to Tokyo", "Vacation in Bali"
  description TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'active', 'completed', 'cancelled')),
  visibility TEXT NOT NULL DEFAULT 'matches' CHECK(visibility IN ('public', 'matches', 'close_friends', 'private')),
  looking_for TEXT NOT NULL DEFAULT 'dates' CHECK(looking_for IN ('dates', 'friends', 'networking', 'events', 'local_guide', 'any')),
  budget_range TEXT, -- 'budget', 'moderate', 'luxury', 'any'
  interests_json TEXT NOT NULL DEFAULT '[]', -- activities interested in
  accommodation_type TEXT, -- 'hotel', 'hostel', 'airbnb', 'friend', 'unknown'
  accommodation_area TEXT, -- neighborhood/area staying in
  is_flexible_dates INTEGER NOT NULL DEFAULT 0 CHECK(is_flexible_dates IN (0,1)),
  flexible_days_before INTEGER DEFAULT 0,
  flexible_days_after INTEGER DEFAULT 0,
  notify_matches INTEGER NOT NULL DEFAULT 1 CHECK(notify_matches IN (0,1)),
  show_on_profile INTEGER NOT NULL DEFAULT 1 CHECK(show_on_profile IN (0,1)),
  match_count INTEGER NOT NULL DEFAULT 0,
  message_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_travel_plans_uid ON travel_plans(uid, status, start_date);
CREATE INDEX IF NOT EXISTS idx_travel_plans_destination ON travel_plans(destination_city, destination_country, status, start_date);
CREATE INDEX IF NOT EXISTS idx_travel_plans_active ON travel_plans(status, start_date, end_date) WHERE status IN ('planned', 'active');
CREATE INDEX IF NOT EXISTS idx_travel_plans_visibility ON travel_plans(visibility, status) WHERE status = 'active';

-- Travel Plan Interests (activities user wants to do)
CREATE TABLE IF NOT EXISTS travel_plan_interests (
  id TEXT PRIMARY KEY,
  travel_plan_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('food', 'nightlife', 'culture', 'outdoor', 'shopping', 'wellness', 'adventure', 'history', 'art', 'music', 'sports', 'learning', 'volunteering', 'photography', 'other')),
  interest TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 1 AND 5), -- 1=low, 5=high
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tpi_plan ON travel_plan_interests(travel_plan_id, priority DESC);

-- Travel Plan Companions (who user is traveling with)
CREATE TABLE IF NOT EXISTS travel_plan_companions (
  id TEXT PRIMARY KEY,
  travel_plan_id TEXT NOT NULL,
  companion_uid TEXT, -- if companion is on Meetzo
  companion_name TEXT, -- if not on Meetzo
  companion_type TEXT NOT NULL DEFAULT 'friend' CHECK(companion_type IN ('friend', 'partner', 'family', 'colleague', 'solo')),
  relationship TEXT, -- how they know each other
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(travel_plan_id, companion_uid)
);
CREATE INDEX IF NOT EXISTS idx_tpc_plan ON travel_plan_companions(travel_plan_id);

-- Travel Matches (connections made through travel mode)
CREATE TABLE IF NOT EXISTS travel_matches (
  id TEXT PRIMARY KEY,
  travel_plan_id TEXT NOT NULL,
  local_uid TEXT NOT NULL, -- user in destination
  visitor_uid TEXT NOT NULL, -- user traveling
  match_type TEXT NOT NULL DEFAULT 'date' CHECK(match_type IN ('date', 'friend', 'guide', 'event_buddy', 'networking')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'expired', 'met', 'connected')),
  initiated_by TEXT NOT NULL CHECK(initiated_by IN ('visitor', 'local')),
  message TEXT, -- initial message
  meetup_plan_json TEXT, -- {proposed_time, proposed_place, activity, confirmed}
  compatibility_score REAL,
  compatibility_factors_json TEXT, -- {interests, vibe, logistics}
  matched_at TEXT NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT,
  met_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(travel_plan_id, local_uid, visitor_uid)
);
CREATE INDEX IF NOT EXISTS idx_tm_plan ON travel_matches(travel_plan_id, status, matched_at DESC);
CREATE INDEX IF NOT EXISTS idx_tm_local ON travel_matches(local_uid, status, matched_at DESC);
CREATE INDEX IF NOT EXISTS idx_tm_visitor ON travel_matches(visitor_uid, status, matched_at DESC);
CREATE INDEX IF NOT EXISTS idx_tm_active ON travel_matches(status, matched_at DESC) WHERE status IN ('pending', 'accepted');

-- Travel Match Messages (chat within travel match)
CREATE TABLE IF NOT EXISTS travel_match_messages (
  id TEXT PRIMARY KEY,
  travel_match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  content TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'text' CHECK(content_type IN ('text', 'image', 'location', 'voice', 'place_suggestion', 'itinerary_share')),
  media_url TEXT,
  media_metadata_json TEXT,
  place_data_json TEXT, -- for place suggestions
  is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN (0,1)),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tmm_match ON travel_match_messages(travel_match_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tmm_sender ON travel_match_messages(sender_uid, created_at DESC);

-- Travel Recommendations (local users recommending places)
CREATE TABLE IF NOT EXISTS travel_recommendations (
  id TEXT PRIMARY KEY,
  author_uid TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  place_name TEXT NOT NULL,
  place_type TEXT NOT NULL CHECK(place_type IN ('restaurant', 'cafe', 'bar', 'club', 'museum', 'park', 'landmark', 'shopping', 'market', 'activity', 'tour', 'hidden_gem', 'viewpoint', 'beach', 'hiking', 'other')),
  address TEXT,
  latitude REAL,
  longitude REAL,
  google_place_id TEXT,
  description TEXT,
  best_for_json TEXT NOT NULL DEFAULT '[]', -- ['dates', 'solo', 'groups', 'work', 'romantic', 'budget', 'luxury']
  price_level INTEGER CHECK(price_level BETWEEN 1 AND 4), -- 1=$, 2=$$, 3=$$$, 4=$$$$
  best_time TEXT, -- 'morning', 'afternoon', 'evening', 'late_night', 'any'
  days_open_json TEXT, -- ['mon', 'tue', ...]
  hours_json TEXT, -- {mon: {open: '09:00', close: '22:00'}, ...}
  photos_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  rating REAL,
  review_count INTEGER DEFAULT 0,
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK(is_verified IN (0,1)),
  verified_by_uid TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft', 'published', 'archived', 'flagged')),
  view_count INTEGER NOT NULL DEFAULT 0,
  save_count INTEGER NOT NULL DEFAULT 0,
  share_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tr_city ON travel_recommendations(city, country, status, place_type);
CREATE INDEX IF NOT EXISTS idx_tr_author ON travel_recommendations(author_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tr_type ON travel_recommendations(place_type, status, rating DESC);
CREATE INDEX IF NOT EXISTS idx_tr_verified ON travel_recommendations(is_verified, status) WHERE is_verified = 1;

-- Travel Recommendation Saves
CREATE TABLE IF NOT EXISTS travel_recommendation_saves (
  id TEXT PRIMARY KEY,
  recommendation_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  travel_plan_id TEXT, -- which trip this is for
  collection_name TEXT, -- user's collection name
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(recommendation_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_trs_rec ON travel_recommendation_saves(recommendation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_trs_uid ON travel_recommendation_saves(uid, created_at DESC);

-- Travel Recommendation Reviews
CREATE TABLE IF NOT EXISTS travel_recommendation_reviews (
  id TEXT PRIMARY KEY,
  recommendation_id TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  content TEXT,
  photos_json TEXT DEFAULT '[]',
  visit_date TEXT,
  visit_type TEXT CHECK(visit_type IN ('date', 'solo', 'friends', 'work', 'family')),
  would_recommend INTEGER NOT NULL DEFAULT 1 CHECK(would_recommend IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_trr_rec ON travel_recommendation_reviews(recommendation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trr_author ON travel_recommendation_reviews(author_uid, created_at DESC);

-- Travel Events (local events for travelers)
CREATE TABLE IF NOT EXISTS travel_events (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  event_type TEXT NOT NULL CHECK(event_type IN ('social', 'cultural', 'music', 'food', 'outdoor', 'sports', 'learning', 'networking', 'dating', 'festival', 'workshop', 'tour', 'meetup', 'other')),
  start_at TEXT NOT NULL,
  end_at TEXT,
  timezone TEXT,
  venue_name TEXT,
  venue_address TEXT,
  latitude REAL,
  longitude REAL,
  google_place_id TEXT,
  organizer_uid TEXT,
  organizer_type TEXT CHECK(organizer_type IN ('user', 'venue', 'promoter', 'community', 'official')),
  capacity INTEGER,
  current_attendees INTEGER DEFAULT 0,
  price_cents INTEGER DEFAULT 0, -- 0 = free
  currency TEXT DEFAULT 'USD',
  ticket_url TEXT,
  image_url TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_recurring INTEGER NOT NULL DEFAULT 0 CHECK(is_recurring IN (0,1)),
  recurrence_rule TEXT, -- RRULE format
  target_audience TEXT CHECK(target_audience IN ('locals', 'travelers', 'everyone', 'singles', 'couples', 'professionals', 'students')),
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft', 'published', 'cancelled', 'completed', 'sold_out')),
  view_count INTEGER NOT NULL DEFAULT 0,
  rsvp_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_te_city ON travel_events(city, country, status, start_at);
CREATE INDEX IF NOT EXISTS idx_te_date ON travel_events(start_at, status);
CREATE INDEX IF NOT EXISTS idx_te_type ON travel_events(event_type, status, start_at);
CREATE INDEX IF NOT EXISTS idx_te_organizer ON travel_events(organizer_uid, status);

-- Travel Event RSVPs
CREATE TABLE IF NOT EXISTS travel_event_rsvps (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  travel_plan_id TEXT, -- linked travel plan
  status TEXT NOT NULL DEFAULT 'going' CHECK(status IN ('going', 'interested', 'not_going', 'waitlist')),
  guests INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(event_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_ter_event ON travel_event_rsvps(event_id, status);
CREATE INDEX IF NOT EXISTS idx_ter_uid ON travel_event_rsvps(uid, status, created_at DESC);

-- Travel Itineraries (shared trip plans)
CREATE TABLE IF NOT EXISTS travel_itineraries (
  id TEXT PRIMARY KEY,
  travel_plan_id TEXT NOT NULL,
  day_number INTEGER NOT NULL, -- 1, 2, 3...
  date TEXT NOT NULL, -- ISO date
  title TEXT,
  items_json TEXT NOT NULL DEFAULT '[]', -- [{time, type, place_id, place_name, address, lat, lng, duration, notes, transport}]
  is_shared INTEGER NOT NULL DEFAULT 0 CHECK(is_shared IN (0,1)),
  share_token TEXT UNIQUE, -- for public sharing
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(travel_plan_id, day_number)
);
CREATE INDEX IF NOT EXISTS idx_ti_plan ON travel_itineraries(travel_plan_id, day_number);

-- Travel Safety Check-ins
CREATE TABLE IF NOT EXISTS travel_safety_checkins (
  id TEXT PRIMARY KEY,
  travel_plan_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  checkin_type TEXT NOT NULL DEFAULT 'scheduled' CHECK(checkin_type IN ('scheduled', 'manual', 'emergency', 'arrival', 'departure')),
  status TEXT NOT NULL DEFAULT 'safe' CHECK(status IN ('safe', 'need_help', 'emergency', 'missed')),
  latitude REAL,
  longitude REAL,
  accuracy_meters REAL,
  address TEXT,
  battery_level INTEGER,
  network_type TEXT,
  note TEXT,
  emergency_contacts_notified INTEGER NOT NULL DEFAULT 0 CHECK(emergency_contacts_notified IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tsc_plan ON travel_safety_checkins(travel_plan_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tsc_uid ON travel_safety_checkins(uid, created_at DESC);

-- Travel Preferences (user's travel dating preferences)
CREATE TABLE IF NOT EXISTS travel_preferences (
  uid TEXT PRIMARY KEY,
  auto_activate_on_travel INTEGER NOT NULL DEFAULT 0 CHECK(auto_activate_on_travel IN (0,1)),
  default_looking_for TEXT NOT NULL DEFAULT 'dates' CHECK(default_looking_for IN ('dates', 'friends', 'networking', 'events', 'local_guide', 'any')),
  default_visibility TEXT NOT NULL DEFAULT 'matches' CHECK(default_visibility IN ('public', 'matches', 'close_friends', 'private')),
  notify_local_matches INTEGER NOT NULL DEFAULT 1 CHECK(notify_local_matches IN (0,1)),
  notify_traveler_matches INTEGER NOT NULL DEFAULT 1 CHECK(notify_traveler_matches IN (0,1)),
  show_home_city INTEGER NOT NULL DEFAULT 1 CHECK(show_home_city IN (0,1)),
  min_trip_duration_days INTEGER NOT NULL DEFAULT 1 CHECK(min_trip_duration_days BETWEEN 1 AND 365),
  max_trip_duration_days INTEGER NOT NULL DEFAULT 30 CHECK(max_trip_duration_days BETWEEN 1 AND 365),
  preferred_cities_json TEXT NOT NULL DEFAULT '[]', -- cities user frequently visits
  blocked_cities_json TEXT NOT NULL DEFAULT '[]', -- cities to exclude
  language_preference TEXT DEFAULT 'local', -- 'local', 'english', 'any'
  meetup_preferences_json TEXT NOT NULL DEFAULT '{}', -- {public_places_only: true, video_chat_first: false, share_location: true}
  safety_features_json TEXT NOT NULL DEFAULT '{}', -- {checkin_interval_hours: 24, emergency_contacts: [], share_location_with_matches: true}
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Travel Mode Analytics
CREATE TABLE IF NOT EXISTS travel_mode_analytics (
  uid TEXT PRIMARY KEY,
  total_trips INTEGER NOT NULL DEFAULT 0,
  total_matches INTEGER NOT NULL DEFAULT 0,
  total_messages INTEGER NOT NULL DEFAULT 0,
  total_meetups INTEGER NOT NULL DEFAULT 0,
  cities_visited_json TEXT NOT NULL DEFAULT '[]',
  countries_visited_json TEXT NOT NULL DEFAULT '[]',
  avg_match_response_time_hours REAL,
  match_to_meetup_rate REAL,
  favorite_match_type TEXT,
  longest_trip_days INTEGER DEFAULT 0,
  shortest_trip_days INTEGER DEFAULT 0,
  total_travel_days INTEGER DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Local Guide Applications (users wanting to be guides)
CREATE TABLE IF NOT EXISTS local_guide_applications (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  languages_json TEXT NOT NULL DEFAULT '[]',
  specialties_json TEXT NOT NULL DEFAULT '[]', -- ['food', 'history', 'nightlife', 'hidden_gems', 'outdoor', 'culture', 'shopping', 'photography']
  experience_years INTEGER DEFAULT 0,
  bio TEXT,
  hourly_rate_cents INTEGER, -- 0 = free/tips only
  currency TEXT DEFAULT 'USD',
  availability_json TEXT NOT NULL DEFAULT '{}', -- {weekdays: [], weekends: [], time_ranges: []}
  max_group_size INTEGER DEFAULT 4,
  offers_virtual_tours INTEGER NOT NULL DEFAULT 0 CHECK(offers_virtual_tours IN (0,1)),
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
  verified_by_uid TEXT,
  verified_at TEXT,
  rejection_reason TEXT,
  rating REAL DEFAULT 0,
  review_count INTEGER DEFAULT 0,
  completed_tours INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(uid, city, country)
);
CREATE INDEX IF NOT EXISTS idx_lga_city ON local_guide_applications(city, country, verification_status);
CREATE INDEX IF NOT EXISTS idx_lga_uid ON local_guide_applications(uid);

-- Local Guide Bookings
CREATE TABLE IF NOT EXISTS local_guide_bookings (
  id TEXT PRIMARY KEY,
  guide_application_id TEXT NOT NULL,
  traveler_uid TEXT NOT NULL,
  travel_plan_id TEXT,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL, -- HH:MM in local time
  duration_hours REAL NOT NULL,
  meeting_point TEXT,
  meeting_lat REAL,
  meeting_lng REAL,
  itinerary_json TEXT, -- planned activities
  total_price_cents INTEGER NOT NULL,
  currency TEXT DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested', 'confirmed', 'completed', 'cancelled_by_traveler', 'cancelled_by_guide', 'no_show')),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending', 'paid', 'refunded', 'failed')),
  payment_id TEXT,
  special_requests TEXT,
  guide_notes TEXT,
  traveler_rating INTEGER CHECK(traveler_rating BETWEEN 1 AND 5),
  traveler_review TEXT,
  guide_rating INTEGER CHECK(guide_rating BETWEEN 1 AND 5),
  guide_review TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_lgb_guide ON local_guide_bookings(guide_application_id, status, date);
CREATE INDEX IF NOT EXISTS idx_lgb_traveler ON local_guide_bookings(traveler_uid, status, date);
CREATE INDEX IF NOT EXISTS idx_lgb_plan ON local_guide_bookings(travel_plan_id, status);

-- Travel Groups (group travel coordination)
CREATE TABLE IF NOT EXISTS travel_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  creator_uid TEXT NOT NULL,
  destination_city TEXT NOT NULL,
  destination_country TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  max_members INTEGER NOT NULL DEFAULT 8 CHECK(max_members BETWEEN 2 AND 20),
  member_count INTEGER NOT NULL DEFAULT 1,
  visibility TEXT NOT NULL DEFAULT 'invite_only' CHECK(visibility IN ('public', 'invite_only', 'private')),
  status TEXT NOT NULL DEFAULT 'forming' CHECK(status IN ('forming', 'confirmed', 'active', 'completed', 'cancelled')),
  budget_range TEXT CHECK(budget_range IN ('budget', 'moderate', 'luxury', 'mixed')),
  group_type TEXT NOT NULL DEFAULT 'friends' CHECK(group_type IN ('friends', 'singles', 'couples', 'professionals', 'interest_based', 'mixed')),
  looking_for TEXT NOT NULL DEFAULT 'activities' CHECK(looking_for IN ('activities', 'dates', 'networking', 'events', 'everything')),
  shared_budget_cents INTEGER,
  shared_expenses_json TEXT DEFAULT '[]',
  chat_group_id TEXT, -- link to group_chat
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tg_dest ON travel_groups(destination_city, destination_country, status, start_date);
CREATE INDEX IF NOT EXISTS idx_tg_creator ON travel_groups(creator_uid, status);
CREATE INDEX IF NOT EXISTS idx_tg_visibility ON travel_groups(visibility, status);

-- Travel Group Members
CREATE TABLE IF NOT EXISTS travel_group_members (
  id TEXT PRIMARY KEY,
  travel_group_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('organizer', 'co_organizer', 'member')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited', 'confirmed', 'declined', 'left', 'removed')),
  joined_at TEXT,
  contribution_cents INTEGER DEFAULT 0,
  preferences_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(travel_group_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_tgm_group ON travel_group_members(travel_group_id, status);
CREATE INDEX IF NOT EXISTS idx_tgm_uid ON travel_group_members(uid, status);

-- Triggers for travel analytics
CREATE TRIGGER IF NOT EXISTS travel_analytics_update_after_plan_insert AFTER INSERT ON travel_plans BEGIN
  INSERT OR IGNORE INTO travel_mode_analytics (uid, updated_at) VALUES (NEW.uid, NEW.created_at);
  UPDATE travel_mode_analytics SET
    total_trips = total_trips + 1,
    cities_visited_json = json_insert(COALESCE(cities_visited_json, '[]'), '$[#]', NEW.destination_city),
    countries_visited_json = json_insert(COALESCE(countries_visited_json, '[]'), '$[#]', NEW.destination_country),
    updated_at = datetime('now')
  WHERE uid = NEW.uid;
END;

CREATE TRIGGER IF NOT EXISTS travel_analytics_update_after_match AFTER INSERT ON travel_matches BEGIN
  INSERT OR IGNORE INTO travel_mode_analytics (uid, updated_at) VALUES (NEW.local_uid, NEW.matched_at);
  INSERT OR IGNORE INTO travel_mode_analytics (uid, updated_at) VALUES (NEW.visitor_uid, NEW.matched_at);
  UPDATE travel_mode_analytics SET
    total_matches = total_matches + 1,
    updated_at = datetime('now')
  WHERE uid = NEW.local_uid OR uid = NEW.visitor_uid;
END;

CREATE TRIGGER IF NOT EXISTS travel_plan_update_match_count AFTER INSERT ON travel_matches BEGIN
  UPDATE travel_plans SET match_count = match_count + 1 WHERE id = NEW.travel_plan_id;
END;

CREATE TRIGGER IF NOT EXISTS travel_match_update_message_count AFTER INSERT ON travel_match_messages BEGIN
  UPDATE travel_matches SET 
    message_count = (SELECT COUNT(*) FROM travel_match_messages WHERE travel_match_id = NEW.travel_match_id),
    updated_at = datetime('now')
  WHERE id = NEW.travel_match_id;
END;
