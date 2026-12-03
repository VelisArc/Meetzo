-- Spotlight lifetime totals count a person once per session, even when a
-- session crosses UTC midnight. Rebuild the ledgers so databases that applied
-- an earlier per-day key adopt the same contract as new installations.

CREATE TABLE spotlight_exposures_unique (
  session_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  utc_day    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, viewer_uid),
  FOREIGN KEY(session_id) REFERENCES spotlight_sessions(id) ON DELETE CASCADE
);

INSERT INTO spotlight_exposures_unique(session_id,viewer_uid,utc_day,created_at)
SELECT session_id,viewer_uid,MIN(utc_day),MIN(created_at)
FROM spotlight_exposures
GROUP BY session_id,viewer_uid;

DROP TABLE spotlight_exposures;
ALTER TABLE spotlight_exposures_unique RENAME TO spotlight_exposures;
CREATE INDEX IF NOT EXISTS idx_spotlight_exposures_viewer
  ON spotlight_exposures(viewer_uid,created_at DESC);

CREATE TABLE spotlight_taps_unique (
  session_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  utc_day    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, viewer_uid),
  FOREIGN KEY(session_id) REFERENCES spotlight_sessions(id) ON DELETE CASCADE
);

INSERT INTO spotlight_taps_unique(session_id,viewer_uid,utc_day,created_at)
SELECT session_id,viewer_uid,MIN(utc_day),MIN(created_at)
FROM spotlight_taps
GROUP BY session_id,viewer_uid;

DROP TABLE spotlight_taps;
ALTER TABLE spotlight_taps_unique RENAME TO spotlight_taps;
CREATE INDEX IF NOT EXISTS idx_spotlight_taps_viewer
  ON spotlight_taps(viewer_uid,created_at DESC);

UPDATE spotlight_sessions
SET impressions=(SELECT COUNT(*) FROM spotlight_exposures e WHERE e.session_id=spotlight_sessions.id),
    taps=(SELECT COUNT(*) FROM spotlight_taps t WHERE t.session_id=spotlight_sessions.id);
