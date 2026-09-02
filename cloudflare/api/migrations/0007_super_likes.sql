-- Super likes quota tracking:
-- Free tier: 1 super like per 24 hours
-- Paid plans (weekly/monthly/yearly): 5 super likes per 7 days
ALTER TABLE profiles ADD COLUMN super_likes_remaining INTEGER DEFAULT 1;
ALTER TABLE profiles ADD COLUMN super_likes_reset TEXT;
