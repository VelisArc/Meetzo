-- remove passport (location spoofing) system entirely:
-- profiles must always show from their real GPS location, no fake locations
ALTER TABLE profiles DROP COLUMN passport_city;
ALTER TABLE profiles DROP COLUMN passport_lat;
ALTER TABLE profiles DROP COLUMN passport_lon;
ALTER TABLE profiles DROP COLUMN passport_expires_at;
