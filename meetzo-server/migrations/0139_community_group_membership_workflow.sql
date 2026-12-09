-- Community-group membership is separate from group-chat membership. The old
-- shared table belongs to the group-chat schema and has incompatible required
-- columns and foreign keys.
CREATE TABLE IF NOT EXISTS community_group_members (
  group_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'moderator', 'member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'banned', 'left')),
  joined_at TEXT NOT NULL,
  invited_by TEXT,
  notifications_enabled INTEGER NOT NULL DEFAULT 1 CHECK (notifications_enabled IN (0, 1)),
  last_read_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (group_id, uid),
  FOREIGN KEY (group_id) REFERENCES community_groups(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_group_members_uid
  ON community_group_members (uid, status);
CREATE INDEX IF NOT EXISTS idx_community_group_members_group_status
  ON community_group_members (group_id, status, joined_at);

-- Preserve any valid community memberships written by an older deployment;
-- unrelated group-chat rows are excluded by the community_groups join and the
-- membership-state filter.
INSERT OR IGNORE INTO community_group_members (
  group_id, uid, role, status, joined_at, invited_by,
  notifications_enabled, last_read_at, updated_at
)
SELECT gm.group_id, gm.uid,
       CASE WHEN gm.role IN ('owner', 'admin', 'moderator', 'member') THEN gm.role ELSE 'member' END,
       gm.status, COALESCE(gm.joined_at, cg.created_at), gm.invited_by,
       CASE WHEN CAST(gm.notifications_enabled AS INTEGER) = 0 THEN 0 ELSE 1 END,
       gm.last_read_at, COALESCE(gm.updated_at, gm.joined_at, cg.created_at)
FROM group_members gm
JOIN community_groups cg ON cg.id = gm.group_id
WHERE gm.status IN ('active', 'pending', 'banned', 'left')
  AND EXISTS (SELECT 1 FROM profiles p WHERE p.uid = gm.uid);

-- Every group owner is an active member, including groups whose old membership
-- insert failed because it targeted the group-chat table.
INSERT INTO community_group_members (
  group_id, uid, role, status, joined_at, invited_by,
  notifications_enabled, last_read_at, updated_at
)
SELECT id, owner_uid, 'owner', 'active', created_at, NULL, 1, NULL, updated_at
FROM community_groups
WHERE 1
ON CONFLICT (group_id, uid) DO UPDATE SET
  role = 'owner', status = 'active', invited_by = NULL,
  updated_at = excluded.updated_at;

UPDATE community_groups
SET member_count = (
  SELECT COUNT(*) FROM community_group_members m
  WHERE m.group_id = community_groups.id AND m.status = 'active'
);

CREATE TRIGGER IF NOT EXISTS trg_community_group_member_insert_count
AFTER INSERT ON community_group_members
WHEN NEW.status = 'active'
BEGIN
  UPDATE community_groups
  SET member_count = member_count + 1, updated_at = NEW.updated_at
  WHERE id = NEW.group_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_community_group_member_delete_count
AFTER DELETE ON community_group_members
WHEN OLD.status = 'active'
BEGIN
  UPDATE community_groups
  SET member_count = MAX(0, member_count - 1), updated_at = datetime('now')
  WHERE id = OLD.group_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_community_group_member_status_count
AFTER UPDATE OF status ON community_group_members
WHEN OLD.status <> NEW.status AND (OLD.status = 'active' OR NEW.status = 'active')
BEGIN
  UPDATE community_groups
  SET member_count = CASE
        WHEN NEW.status = 'active' THEN member_count + 1
        ELSE MAX(0, member_count - 1)
      END,
      updated_at = NEW.updated_at
  WHERE id = NEW.group_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_community_group_member_capacity_insert
BEFORE INSERT ON community_group_members
WHEN NEW.status = 'active' AND EXISTS (
  SELECT 1 FROM community_groups g
  WHERE g.id = NEW.group_id AND g.member_count >= g.max_members
)
BEGIN
  SELECT RAISE(ABORT, 'community_group_full');
END;

CREATE TRIGGER IF NOT EXISTS trg_community_group_member_capacity_update
BEFORE UPDATE OF status ON community_group_members
WHEN OLD.status <> 'active' AND NEW.status = 'active' AND EXISTS (
  SELECT 1 FROM community_groups g
  WHERE g.id = NEW.group_id AND g.member_count >= g.max_members
)
BEGIN
  SELECT RAISE(ABORT, 'community_group_full');
END;

CREATE TRIGGER IF NOT EXISTS trg_community_group_capacity_update
BEFORE UPDATE OF max_members ON community_groups
WHEN NEW.max_members < member_count
BEGIN
  SELECT RAISE(ABORT, 'community_group_full');
END;
