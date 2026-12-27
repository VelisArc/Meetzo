# Realtime privacy

Chat, call signaling and typing resolve current match membership and blocks
before authorizing an action. The socket's membership cache is only a hint
for routing receipts. It never grants access.

Presence requests and subscriptions are limited to current unblocked matches.
Responses for other members omit device identifiers and app versions.
Presence and safety settings jointly control online status, last seen and
typing. Hiding read receipts prevents shared read-state writes for new reads.
Changing a visibility setting refreshes connected partners' presence views.

Run `npm run test:realtime-privacy` in the server directory to check live
block and unmatch revocation, visibility settings and HTTP presence filtering.
