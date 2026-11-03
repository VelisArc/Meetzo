-- Granular admin console access. Owners stay env-configured (ADMIN_UIDS);
-- admins / managers / viewers are granted at runtime and enforced by the
-- worker's requireRole() on every admin route (viewer = read-only,
-- manager = moderation, admin = full console except team management).

CREATE TABLE IF NOT EXISTS admin_roles (
  uid TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'viewer')),
  email TEXT,
  granted_by TEXT,
  granted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_roles_role ON admin_roles(role);
