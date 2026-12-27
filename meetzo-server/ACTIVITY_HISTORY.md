# Account activity history

The privacy settings history and its 30-day summary read the same
`account_activity` records. Both clients use the authenticated account's
history endpoint, which accepts `action`, `limit`, `cursor`, and `offset`.
Use the returned `nextCursor` to load the next page while `hasMore` is true.
The cursor keeps pages stable when new events arrive. Older clients can continue
to use offsets. The summary
uses the same action categories and covers the preceding 30 days.

Successful sign-ins, session revocations on sign-out, profile changes, new
likes, matches, sent messages, and captured payments write category-only
events. Message and payment events use a hashed identity to deduplicate
retries. Activity recording is best effort and never changes the outcome of
the underlying action. Message bodies, payment details, and other members'
identifiers are excluded from new records. Older records may contain device
or network information and are included in the account's data export.

The history is not a complete audit of every product action. It is visible
only to the authenticated account. The data export includes its records and
the account-deletion workflow removes them.

Run `npm --prefix meetzo-server run test:activity-history` from the repository
root for the focused isolation, filtering, pagination, and replay checks.
