-- Keep rejected referral attempts for the fraud/admin ledger while allowing an
-- invitee to retry with another valid friend's code. Active attribution remains
-- unique per invitee, including legacy web referrals.
DROP INDEX IF EXISTS idx_referrals_referred;
CREATE UNIQUE INDEX IF NOT EXISTS idx_referrals_single_attribution
  ON referrals(referred_uid)
  WHERE status <> 'rejected';

CREATE INDEX IF NOT EXISTS idx_referrals_invitee_status
  ON referrals(referred_uid, status, created_at);
