-- Rewind validates the viewer's newest swipe before deleting a pass. Keep the
-- ordered lookup bounded as swipe history grows.
CREATE INDEX IF NOT EXISTS idx_swipes_swiper_latest
  ON swipes(swiper_uid, created_at DESC, target_uid DESC);
