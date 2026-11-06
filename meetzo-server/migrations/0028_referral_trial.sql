-- 0028 — referral trial: two verified friends = one free month of Premium.
--
-- The old referral program only rewarded bonus likes and trusted a code with
-- no record of who invited whom. That cannot support a premium reward: a second
-- Gmail account on the same phone would be enough to farm it. This migration
-- adds the audit trail (referrals), the one-per-account/one-per-device reward
-- ledger (referral_rewards), and the device graph used to spot accounts that
-- share one handset (profile_devices).
--
-- Nothing here stores a raw IP address or a raw mailbox in the fraud columns:
-- both are one-way HMAC digests written by src/server/referral.ts.

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_uid TEXT NOT NULL,
  referred_uid TEXT NOT NULL,
  code TEXT NOT NULL,
  -- pending: new account has not finished its profile yet.
  -- qualified: counted toward the two-invite threshold.
  -- review: a human has to clear it before it counts.
  -- rejected: a hard fraud/eligibility rule failed; never counts.
  -- legacy: a pre-0028 referred_by row, kept for history, never counts.
  status TEXT NOT NULL DEFAULT 'pending',
  reason TEXT,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_flags TEXT NOT NULL DEFAULT '[]',
  invitee_email_hash TEXT,
  invitee_device_id TEXT,
  invitee_ip_hash TEXT,
  referrer_device_id TEXT,
  referrer_ip_hash TEXT,
  platform TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  qualified_at TEXT,
  rejected_at TEXT,
  reward_id TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_referrals_referred ON referrals(referred_uid);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_uid, status);
CREATE INDEX IF NOT EXISTS idx_referrals_device ON referrals(invitee_device_id);
CREATE INDEX IF NOT EXISTS idx_referrals_created ON referrals(created_at);

CREATE TABLE IF NOT EXISTS referral_rewards (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  -- trial_2_invites is the only kind today; the column leaves room for future
  -- campaigns without a second table.
  kind TEXT NOT NULL,
  threshold INTEGER NOT NULL,
  granted_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  seen_at TEXT,
  UNIQUE(uid, kind)
);

CREATE INDEX IF NOT EXISTS idx_referral_rewards_expiry ON referral_rewards(expires_at);

CREATE TABLE IF NOT EXISTS profile_devices (
  uid TEXT NOT NULL,
  device_id TEXT NOT NULL,
  platform TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  PRIMARY KEY (uid, device_id)
);

CREATE INDEX IF NOT EXISTS idx_profile_devices_device ON profile_devices(device_id);

-- A deleted account loses its rows, but the fraud signal must survive it:
-- otherwise "delete the account and make it again" would reset the
-- one-reward-per-device rule. This table keeps only a one-way digest of the
-- device id, with no uid and an expiry, so it cannot be tied back to a person.
CREATE TABLE IF NOT EXISTS referral_device_flags (
  device_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  flagged_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Signal columns on profiles. These are never writable through the generic
-- profile POST path (PROFILE_COLUMNS is a whitelist and does not include them).
ALTER TABLE profiles ADD COLUMN last_ip_hash TEXT;
ALTER TABLE profiles ADD COLUMN last_device_id TEXT;
ALTER TABLE profiles ADD COLUMN last_platform TEXT;

-- Canonical mailbox, so a.b+meetzo@gmail.com and ab@gmail.com are the same
-- person. SQLite has no regex, but this CASE covers the aliases that matter.
ALTER TABLE profiles ADD COLUMN email_canonical TEXT;

UPDATE profiles
SET email_canonical = CASE
  WHEN lower(email) LIKE '%@gmail.com' OR lower(email) LIKE '%@googlemail.com' THEN
    replace(
      CASE
        WHEN instr(substr(lower(email), 1, instr(lower(email), '@') - 1), '+') > 0
        THEN substr(lower(email), 1, instr(substr(lower(email), 1, instr(lower(email), '@') - 1), '+') - 1)
        ELSE substr(lower(email), 1, instr(lower(email), '@') - 1)
      END,
      '.', ''
    ) || '@gmail.com'
  ELSE lower(trim(email))
END
WHERE email IS NOT NULL AND trim(email) != '';

CREATE TRIGGER IF NOT EXISTS trg_profiles_email_canonical_insert
AFTER INSERT ON profiles
WHEN NEW.email IS NOT NULL AND trim(NEW.email) != ''
BEGIN
  UPDATE profiles
  SET email_canonical = CASE
    WHEN lower(NEW.email) LIKE '%@gmail.com' OR lower(NEW.email) LIKE '%@googlemail.com' THEN
      replace(
        CASE
          WHEN instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') > 0
          THEN substr(lower(NEW.email), 1, instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') - 1)
          ELSE substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1)
        END,
        '.', ''
      ) || '@gmail.com'
    ELSE lower(trim(NEW.email))
  END
  WHERE uid = NEW.uid;
END;

-- Only a change to `email` re-fires this trigger; writing email_canonical from
-- inside it does not, so there is no recursion.
CREATE TRIGGER IF NOT EXISTS trg_profiles_email_canonical_update
AFTER UPDATE OF email ON profiles
WHEN NEW.email IS NOT NULL AND trim(NEW.email) != ''
BEGIN
  UPDATE profiles
  SET email_canonical = CASE
    WHEN lower(NEW.email) LIKE '%@gmail.com' OR lower(NEW.email) LIKE '%@googlemail.com' THEN
      replace(
        CASE
          WHEN instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') > 0
          THEN substr(lower(NEW.email), 1, instr(substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1), '+') - 1)
          ELSE substr(lower(NEW.email), 1, instr(lower(NEW.email), '@') - 1)
        END,
        '.', ''
      ) || '@gmail.com'
    ELSE lower(trim(NEW.email))
  END
  WHERE uid = NEW.uid;
END;

-- Existing referred_by values predate the trial. Keep them as history but do
-- not let them count toward a reward that was never promised.
INSERT OR IGNORE INTO referrals (
  id, referrer_uid, referred_uid, code, status, reason, risk_flags,
  platform, created_at, updated_at
)
SELECT
  lower(hex(randomblob(16))),
  referrer.uid,
  invitee.uid,
  invitee.referred_by,
  'legacy',
  'pre_trial_program',
  '[]',
  'web',
  COALESCE(invitee.created_at, datetime('now')),
  COALESCE(invitee.updated_at, datetime('now'))
FROM profiles invitee
JOIN profiles referrer ON referrer.referral_code = invitee.referred_by
WHERE invitee.referred_by IS NOT NULL AND trim(invitee.referred_by) != '';
