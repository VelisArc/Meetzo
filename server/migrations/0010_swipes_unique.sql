-- A swipe is a single state per user pair. Without this constraint repeated
-- taps, retries, and multi-device requests create duplicate history rows and
-- make quota accounting unreliable.
DELETE FROM swipes
WHERE id NOT IN (
  SELECT MAX(id) FROM swipes GROUP BY swiper_uid, target_uid
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_swipes_unique_pair
  ON swipes(swiper_uid, target_uid);
