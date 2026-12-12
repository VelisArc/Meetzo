-- Existing suspended and banned accounts must also lose their old sessions.
UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE revoked_at IS NULL AND uid IN (
  SELECT uid FROM profiles WHERE moderation_status IN ('banned', 'suspended')
);

UPDATE profiles SET token_version = COALESCE(token_version, 0) + 1
WHERE moderation_status IN ('banned', 'suspended');

-- Every moderation entry point writes this profile field.
CREATE TRIGGER IF NOT EXISTS revoke_sessions_when_restricted
AFTER UPDATE OF moderation_status, suspended_until ON profiles
WHEN NEW.moderation_status IN ('banned', 'suspended')
  AND (NEW.moderation_status IS NOT OLD.moderation_status OR NEW.suspended_until IS NOT OLD.suspended_until)
BEGIN
  UPDATE profiles SET token_version = COALESCE(token_version, 0) + 1 WHERE uid = NEW.uid;
  UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE uid = NEW.uid AND revoked_at IS NULL;
END;
