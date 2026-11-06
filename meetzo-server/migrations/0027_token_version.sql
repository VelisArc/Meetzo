-- 0027 — revocable sessions.
--
-- Refresh tokens were stateless: a token stolen before a password reset stayed
-- valid for its full 30-day life, and every protected request silently minted a
-- fresh access token from it. A per-account version, embedded in both tokens
-- and compared on every use, makes a password reset kick every older session
-- out without a session table.
--
-- Existing rows start at 0, and tokens issued before this migration carry no
-- version (treated as 0), so deploying this does not sign anyone out.

ALTER TABLE profiles ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
