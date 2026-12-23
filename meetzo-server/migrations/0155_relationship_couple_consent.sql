-- Reconcile legacy couple identity columns and make mutual acceptance explicit.
UPDATE couples
SET uid_a = user_a,
    uid_b = user_b,
    updated_at = COALESCE(updated_at, started_at)
WHERE user_a IS NOT NULL AND user_b IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_couples_uid_a_status ON couples(uid_a, status);
CREATE INDEX IF NOT EXISTS idx_couples_uid_b_status ON couples(uid_b, status);

CREATE TABLE IF NOT EXISTS relationship_couple_invitations (
  id TEXT PRIMARY KEY,
  requester_uid TEXT NOT NULL,
  invitee_uid TEXT NOT NULL,
  uid_low TEXT NOT NULL,
  uid_high TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  responded_at TEXT,
  FOREIGN KEY (requester_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  FOREIGN KEY (invitee_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  CHECK(requester_uid <> invitee_uid),
  CHECK(uid_low < uid_high)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_relationship_couple_invites_pending_pair
  ON relationship_couple_invitations(uid_low, uid_high) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_relationship_couple_invites_inbox
  ON relationship_couple_invitations(invitee_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_invites_sent
  ON relationship_couple_invitations(requester_uid, status, created_at DESC);
