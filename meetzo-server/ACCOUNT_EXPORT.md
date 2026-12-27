# Account exports

Members can request JSON or CSV in the web and Android privacy settings. A request
creates a short-lived download authorization for that member. The download reads
current account data when opened, and expires after seven days.

The clients request `GET /api/me/data-export/:id/download?complete=true`. The server
streams the selected format in pages of 500 records. JSON includes an
`exportManifest` with per-collection counts and the `live-paginated` consistency
mode. CSV uses `collection,record` columns, with each record encoded as JSON.
Exports are live reads, so changes during a download can affect the results.
A failed query terminates the download. Retry it from export history.

Older clients can continue using the download endpoint without `complete=true`.
That response retains the existing per-collection limits and reports truncated
collections in its manifest. Both paths require account ownership and enforce
export rate limits. Secrets such as session tokens, API key hashes and chat
key material are excluded.

Run the focused regression with `npm --prefix meetzo-server run test:account-export`
from the repository root. It migrates a temporary database and checks paginated
JSON and CSV output.
