-- A provider token or browser endpoint belongs to one signed-in account.
-- Keep the most recently registered owner when historical rows overlap.
DELETE FROM push_devices WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY kind, CASE WHEN kind='fcm' THEN token
        WHEN json_valid(token) THEN json_extract(token,'$.endpoint') END
      ORDER BY last_seen_at DESC, updated_at DESC, id DESC
    ) AS position
    FROM push_devices
    WHERE kind='fcm' OR json_type(CASE WHEN json_valid(token) THEN token ELSE '{}' END,'$.endpoint')='text'
  ) WHERE position>1
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_device_provider_identity
  ON push_devices(kind, CASE WHEN kind='fcm' THEN token
    WHEN json_valid(token) THEN json_extract(token,'$.endpoint') END)
  WHERE kind='fcm' OR json_type(CASE WHEN json_valid(token) THEN token ELSE '{}' END,'$.endpoint')='text';

-- Legacy profile tokens have no reliable registration timestamp. Discard
-- ambiguous copies and let clients register again.
UPDATE profiles SET fcm_token=NULL WHERE fcm_token IS NOT NULL AND (
  fcm_token IN (SELECT token FROM push_devices WHERE kind='fcm') OR
  fcm_token IN (SELECT fcm_token FROM profiles WHERE fcm_token IS NOT NULL GROUP BY fcm_token HAVING COUNT(*)>1)
);
UPDATE profiles SET push_subscription=NULL WHERE json_valid(push_subscription) AND (
  json_extract(push_subscription,'$.endpoint') IN (
    SELECT json_extract(token,'$.endpoint') FROM push_devices WHERE kind='web' AND json_valid(token)
  ) OR json_extract(push_subscription,'$.endpoint') IN (
    SELECT json_extract(push_subscription,'$.endpoint') FROM profiles WHERE json_valid(push_subscription)
    GROUP BY json_extract(push_subscription,'$.endpoint') HAVING COUNT(*)>1
  )
);
CREATE INDEX IF NOT EXISTS idx_profiles_push_fcm_token ON profiles(fcm_token) WHERE fcm_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_push_web_endpoint ON profiles(
  CASE WHEN json_valid(push_subscription) THEN json_extract(push_subscription,'$.endpoint') END
) WHERE push_subscription IS NOT NULL;
