-- Compliments quota tracking for consumable packs
ALTER TABLE profiles ADD COLUMN compliments_remaining INTEGER DEFAULT 0;
