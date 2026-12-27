# Notification delivery

Creating an inbox notification and its push or explicitly requested email jobs
uses one database transaction. Deduplicated inbox entries do not create a second
delivery job. Email delivery reloads the recipient and current channel preference
before calling the provider, and uses a stable provider idempotency key.

The ecosystem worker claims jobs with expiring locks and retries provider failures
with backoff. Push retries target only failed installations. Quiet hours defer
push jobs until the next permitted local minute without consuming an attempt.
Safety check-ins bypass quiet hours. The recipient's preferences are rechecked
when a deferred job runs.

Administrators can run `push_notify` and `notification_email` separately from the
ecosystem worker console. Email requires the configured Resend credentials.
Provider idempotency is subject to the provider's retention window, so a crash
after acceptance can still produce a duplicate outside that window.

The focused check is `npm --prefix meetzo-server run test:notification-outbox`.
# Push installation ownership

Each FCM token or web push endpoint belongs to one account at a time.
Registration transfers the provider identity in a database transaction and
clears legacy copies. Other installations remain registered. Delivery checks
ownership again immediately before calling the provider.

Migration 0169 retains the most recently seen registered owner for duplicate
devices. Ambiguous legacy profile tokens are cleared so clients can register
again. Previously submitted provider messages cannot be recalled.

Run `npm run test:push-device-ownership` in the server directory to check
ownership transfer and migration behavior.
