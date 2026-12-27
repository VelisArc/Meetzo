# Chat delivery

The web client stores unacknowledged messages in its account-scoped local
outbox. The authenticated application replays eligible messages across all
conversations when the socket reconnects and periodically while connected.
Each retry preserves the original message ID and reply reference. The server
uses the ID to make repeated submissions idempotent.

Replay is paced and coordinated across tabs where Web Locks is available.
Messages older than seven days and permanently rejected messages remain
available for explicit action in their conversation. Acknowledged entries are
removed from local storage. Signing out stops replay for that session.
