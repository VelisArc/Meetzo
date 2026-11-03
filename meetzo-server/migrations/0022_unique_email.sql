-- 0022 — one person, one account (normalise email identity).
--
-- Profiles were matched with a case-sensitive `email = ?`. Google returns the
-- address as the owner typed it into their account, while the OTP/password
-- paths lowercase it, so `User@gmail.com` (Google) and `user@gmail.com` (OTP)
-- could each get their own row: the phone filled one account and the PC
-- sign-in opened the other and asked for the details all over again.
--
-- Stored addresses are normalised here and every handler now queries
-- `lower(email)`, with the INSERTs guarded against an existing row.
--
-- Deliberately NOT a UNIQUE index: a legacy database that already holds two
-- rows for one mailbox would fail this migration and take the API down at
-- boot. Normalisation plus guarded inserts gives the same guarantee without
-- that risk; a hard constraint can be added after an audited de-duplication.

UPDATE profiles
   SET email = lower(email)
 WHERE email IS NOT NULL
   AND email <> lower(email);

CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON profiles (lower(email));
