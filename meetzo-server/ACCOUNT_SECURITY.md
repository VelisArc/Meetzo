# Account security operations

TOTP enrollment stores the pending and active secret encrypted with AES-256-GCM.
Configure `TOTP_ENCRYPTION_KEY` in production. The server can also use
`INTERNAL_SECRET` when the dedicated key is absent. Preserve the key across
deployments and backups. Changing it makes existing secrets unreadable until
members enroll again.

Password sign-in creates a five-minute, single-use challenge when TOTP is
enabled. A successful verification completes the challenge. Account token
versions are checked before a session is issued. Google sign-in follows the
separate identity contract in `AUTHENTICATION_CONTRACT.md`.

Backup codes are shown at enrollment or regeneration and stored as hashes.
Verification removes a matching hash conditionally, so concurrent requests
cannot consume the same code. Five failed verifications lock the account's
second-factor checks for 15 minutes. Regenerating backup codes invalidates the
previous set.

Members can retrieve their combined login and security history through
`GET /api/auth/security/events`, using `limit` (1–100) and a nonnegative
`offset`. The feed orders both sources together before applying pagination.
Events exclude passwords, tokens and message content.
The web account-security settings page and Android privacy controls expose
the history. Android loads additional pages on demand. Enrollment setup keys
and recovery codes are held in the web page's memory while displayed.

Revoking a device closes its live chat sockets on the handling server.
Other instances check the session against the database before sending or
accepting frames. Revoking other devices preserves the caller's session.

Run `npm --prefix meetzo-server run test:account-security` for the local
single-use, lockout and combined-history checks. Provider sign-in and live
deployment configuration require separate environment verification.

## Scheduled deletion and support

Members can cancel a scheduled deletion during the first 30 days after
signing in. After that window and before the scheduled erasure date,
sign-in can issue a 15-minute proof limited to requesting support. The
web and Android password sign-in flows submit it to
`POST /api/account/reactivation-support`. Google browser sign-in returns
to the web sign-in page with the proof in the URL fragment.

The endpoint checks the account's current token version and deletion
deadline, limits requests, and creates or returns an open account ticket
in the existing support queue. It does not restore access. An authorized
administrator can cancel deletion from the account drawer after reviewing
the request. The ecosystem trust console provides the conversation, a member
drawer and a paginated open-ticket queue. Ticket updates and deletion
cancellation remain separate staff actions. Expired proofs require another
sign-in.

Staff replies to accounts still pending deletion are queued for transactional
email, since those members cannot access the inbox. Delivery uses the existing
notification email worker and its retry and dead-letter handling. Configure
the transactional mail provider for delivery. Replies are sent to the
account's current email address.

Run `npm --prefix meetzo-server run test:reactivation-support` for the
local purpose, replay and token-version checks.
