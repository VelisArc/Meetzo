-- Keep the upcoming event feed ordered and seekable as the event history grows.
CREATE INDEX IF NOT EXISTS idx_community_events_discovery
  ON community_events(status, starts_at, id, ends_at);

CREATE INDEX IF NOT EXISTS idx_community_events_circle_discovery
  ON community_events(circle_id, status, starts_at, id, ends_at);
