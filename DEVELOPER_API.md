# Meetzo Developer API

The developer API is a small, read-only surface for a member's own data. It is separate from the app API: a developer key cannot authenticate chat, discovery, billing, account settings, or any write route.

## Create and manage a key

In the signed-in app, open **Settings → Integrations → API Keys**. A key is shown only in the create response; copy it when it is issued. Meetzo stores only its SHA-256 digest. Keys expire after one year by default; API clients can request 30, 90, 180, or 365 days. Each account can keep at most ten unexpired active keys.

Create a key through the signed-in API when requesting an optional scope:

```http
POST /api/integrations/api-keys
Authorization: Bearer <Meetzo session access token>
Content-Type: application/json

{"name":"Personal dashboard","scopes":["profile:read","activity:read"],"expiresInDays":90}
```

Supported scopes are `profile:read` and `activity:read`. Omitting `scopes` grants only `profile:read`. The app-managed key screen also uses that least-privilege default. List keys with `GET /api/integrations/api-keys`, revoke one with `DELETE /api/integrations/api-keys/{keyId}`, or revoke all active keys with `POST /api/integrations/api-keys/revoke-all`.

## Authenticate requests

Send the key in the standard bearer header from a trusted server. Do not embed it in a public website or mobile binary.

```http
GET /api/v1/me
Authorization: Bearer mz_live_<key>
```

The API origin is `https://api.meetzo.online`. A successful profile response contains a minimized view of the owner profile; it excludes exact coordinates, contact details, credentials, and other members' data.

## Endpoints

| Method | Path | Required scope | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/openapi.json` | Any active key | OpenAPI 3.1 description of this surface |
| `GET` | `/api/v1/me` | `profile:read` | Read the key owner's minimized profile |
| `GET` | `/api/v1/me/activity` | `activity:read` | Read a privacy-filtered activity page |

The activity endpoint accepts `limit` (1–100, default 50), `action`, and `before`. Responses include `nextCursor`; pass it as `before` to continue. Activity output omits network addresses, user-agent strings, entity IDs, and arbitrary metadata.

## Quotas and errors

Keys are limited to 60 requests per minute and 10,000 per rolling 24-hour window. Each response includes `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `X-RateLimit-Daily-Limit`, `X-RateLimit-Daily-Remaining`, and `X-RateLimit-Daily-Reset`. Browser clients can read these headers through the API's CORS response. `429` responses include `Retry-After`.

- `401`: missing, invalid, revoked, or expired key.
- `403`: the key lacks the endpoint scope or the endpoint is outside the allowlist.
- `429`: a per-minute or daily quota was reached.
- `503`: the API could not check key validity or quota safely.

New developer endpoints must be added to the method/path scope allowlist and the OpenAPI document. Keys are intentionally rejected from all other `/api/*` routes.

Admin console API keys (`mz_adm_...`) are a separate credential type for the staff admin API and are documented in [`meetzo-server/ADMIN_API_KEYS.md`](meetzo-server/ADMIN_API_KEYS.md). They never authenticate `/api/v1/*`, just as `mz_live_...` developer keys never authenticate admin or ordinary member routes.
