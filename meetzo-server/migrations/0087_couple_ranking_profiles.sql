ALTER TABLE couple_ranking_opt_in ADD COLUMN share_profile INTEGER NOT NULL DEFAULT 0 CHECK(share_profile IN (0, 1));

CREATE TABLE couple_ranking_signal_days (
  space_id TEXT NOT NULL REFERENCES couple_spaces(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('match','chat')),
  PRIMARY KEY (space_id, day, kind)
);

CREATE TRIGGER couple_ranking_outside_match AFTER INSERT ON matches BEGIN
  INSERT OR IGNORE INTO couple_ranking_signal_days(space_id, day, kind)
  SELECT s.id, substr(NEW.created_at, 1, 10), 'match'
  FROM couple_spaces s WHERE s.status = 'active' AND s.match_id <> NEW.id
    AND EXISTS (SELECT 1 FROM couple_ranking_opt_in o JOIN json_each(CASE WHEN json_valid(NEW.users) THEN NEW.users ELSE '[]' END) u ON o.uid = u.value WHERE o.space_id = s.id)
    AND (SELECT count(*) FROM couple_ranking_opt_in o WHERE o.space_id = s.id AND julianday(o.joined_at) <= julianday(NEW.created_at)) = 2;
END;

CREATE TRIGGER couple_ranking_outside_chat AFTER INSERT ON messages BEGIN
  INSERT OR IGNORE INTO couple_ranking_signal_days(space_id, day, kind)
  SELECT s.id, substr(NEW.timestamp, 1, 10), 'chat'
  FROM couple_ranking_opt_in member JOIN couple_spaces s ON s.id = member.space_id
  WHERE member.uid = NEW.sender_uid AND s.status = 'active' AND s.match_id <> NEW.match_id
    AND (SELECT count(*) FROM couple_ranking_opt_in o WHERE o.space_id = s.id AND julianday(o.joined_at) <= julianday(NEW.timestamp)) = 2;
END;
