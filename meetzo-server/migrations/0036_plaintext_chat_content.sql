-- New chat rows store application content in a clearly named plaintext
-- column. Keep encrypted_content as a compatibility mirror for older app
-- versions during rollout; both columns are plaintext for new writes.
ALTER TABLE messages ADD COLUMN content TEXT;

-- Existing rows are copied byte-for-byte. Recoverable legacy ciphertext is
-- opened on a participant's device and replaced by the migration websocket
-- event; no database migration can recover a missing private key.
UPDATE messages SET content = encrypted_content WHERE content IS NULL;
