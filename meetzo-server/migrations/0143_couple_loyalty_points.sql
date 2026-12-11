CREATE TABLE IF NOT EXISTS couple_ranking_signal_events (
  space_id TEXT NOT NULL REFERENCES couple_spaces(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('match', 'friend')),
  event_at TEXT NOT NULL,
  PRIMARY KEY (space_id, kind, event_id)
);

CREATE INDEX IF NOT EXISTS idx_couple_ranking_signal_events_window
  ON couple_ranking_signal_events(space_id, kind, event_at);

CREATE TRIGGER IF NOT EXISTS couple_ranking_outside_match_event AFTER INSERT ON matches BEGIN
  INSERT OR IGNORE INTO couple_ranking_signal_events(space_id, event_id, kind, event_at)
  SELECT s.id, NEW.id, 'match', NEW.created_at
  FROM couple_spaces s
  WHERE s.status = 'active' AND s.match_id <> NEW.id
    AND (SELECT count(*)
         FROM couple_ranking_opt_in o
         JOIN couple_members cm ON cm.space_id = o.space_id AND cm.uid = o.uid AND cm.consent = 'accepted'
         WHERE o.space_id = s.id AND julianday(o.joined_at) <= julianday(NEW.created_at)) = 2
    AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(NEW.users) THEN NEW.users ELSE '[]' END) u
      JOIN couple_ranking_opt_in o ON o.space_id = s.id AND o.uid = u.value
      WHERE julianday(o.joined_at) <= julianday(NEW.created_at)
    );
END;

CREATE TRIGGER IF NOT EXISTS couple_ranking_outside_friend_insert AFTER INSERT ON friend_connections
WHEN NEW.status = 'accepted' BEGIN
  INSERT OR IGNORE INTO couple_ranking_signal_events(space_id, event_id, kind, event_at)
  SELECT s.id, NEW.id, 'friend', COALESCE(NEW.responded_at, NEW.updated_at, NEW.created_at, NEW.initiated_at)
  FROM couple_spaces s
  WHERE s.status = 'active'
    AND (SELECT count(*)
         FROM couple_ranking_opt_in o
         JOIN couple_members cm ON cm.space_id = o.space_id AND cm.uid = o.uid AND cm.consent = 'accepted'
         WHERE o.space_id = s.id
           AND julianday(o.joined_at) <= julianday(COALESCE(NEW.responded_at, NEW.updated_at, NEW.created_at, NEW.initiated_at))) = 2
    AND (
      COALESCE(NEW.requester_uid, NEW.uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
      OR COALESCE(NEW.addressee_uid, NEW.friend_uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
    )
    AND NOT (
      COALESCE(NEW.requester_uid, NEW.uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
      AND COALESCE(NEW.addressee_uid, NEW.friend_uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
    );
END;

CREATE TRIGGER IF NOT EXISTS couple_ranking_outside_friend_accept AFTER UPDATE OF status ON friend_connections
WHEN NEW.status = 'accepted' AND OLD.status <> 'accepted' BEGIN
  INSERT OR IGNORE INTO couple_ranking_signal_events(space_id, event_id, kind, event_at)
  SELECT s.id, NEW.id, 'friend', COALESCE(NEW.responded_at, NEW.updated_at, NEW.created_at, NEW.initiated_at)
  FROM couple_spaces s
  WHERE s.status = 'active'
    AND (SELECT count(*)
         FROM couple_ranking_opt_in o
         JOIN couple_members cm ON cm.space_id = o.space_id AND cm.uid = o.uid AND cm.consent = 'accepted'
         WHERE o.space_id = s.id
           AND julianday(o.joined_at) <= julianday(COALESCE(NEW.responded_at, NEW.updated_at, NEW.created_at, NEW.initiated_at))) = 2
    AND (
      COALESCE(NEW.requester_uid, NEW.uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
      OR COALESCE(NEW.addressee_uid, NEW.friend_uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
    )
    AND NOT (
      COALESCE(NEW.requester_uid, NEW.uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
      AND COALESCE(NEW.addressee_uid, NEW.friend_uid) IN (SELECT uid FROM couple_members WHERE space_id = s.id)
    );
END;
