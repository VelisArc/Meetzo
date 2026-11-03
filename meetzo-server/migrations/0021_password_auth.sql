-- Password authentication.
--
-- Only a salted scrypt hash is stored — never a plaintext or reversible
-- password. The format is `scrypt$N$r$p$salt$hash`; parameters are stored with
-- each row so the cost factor can be raised later without invalidating users.
ALTER TABLE profiles ADD COLUMN password_hash TEXT;
ALTER TABLE profiles ADD COLUMN password_updated_at TEXT;
