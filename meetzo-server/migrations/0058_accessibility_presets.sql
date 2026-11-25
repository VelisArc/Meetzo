-- Seed accessibility presets that map only to settings implemented by the
-- web and mobile runtime. Applying a preset persists settings for the signed-in
-- member; no provider-backed capability is represented as active here.
INSERT OR IGNORE INTO accessibility_presets
  (key, name, description, icon, category, settings_json, is_default, created_at, updated_at)
VALUES
  ('high_contrast', 'High contrast', 'Increase text and control contrast throughout Meetzo.', 'contrast', 'vision',
   '{"high_contrast_mode":1,"focus_indicator_style":"thick","preset_profile":"low_vision"}', 1,
   '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('motion_comfort', 'Motion comfort', 'Reduce movement and transitions throughout Meetzo.', 'motion', 'seizure',
   '{"reduced_motion":1,"reduced_transparency":1,"preset_profile":"photosensitive"}', 1,
   '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('reading_mode', 'Reading mode', 'Increase text size and line spacing for easier reading.', 'book-open', 'cognitive',
   '{"reading_mode":1,"font_scale":1.15,"preset_profile":"cognitive"}', 1,
   '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z');
