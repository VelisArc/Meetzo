# Developer API keys

> Admin console keys (`mz_adm_...`) are a separate platform for staff-only administration. See [ADMIN_API_KEYS.md](ADMIN_API_KEYS.md). The two key types never authenticate each other's routes.

Members can create and revoke developer keys from **App features → Integrations → API keys**. Keys expire after one year by default and are shown only once. Select only the access the integration needs:

- `profile:read` — the member's limited profile view.
- `activity:read` — an activity feed containing action, entity type, and timestamp only.

Each key can make at most 60 requests per minute and 10,000 per day. The response includes `Retry-After` and `X-RateLimit-*` headers.

Use the key as a bearer credential against the read-only, versioned developer API:

```http
GET /api/v1/me
Authorization: Bearer mz_live_<64 lowercase hex characters>
```

`GET /api/v1/me` returns the authenticated member's UID and a small profile view containing their display name, bio, city, country, interests, photos, and profile timestamps. It does not return email, phone, date of birth, exact coordinates, login credentials, or billing data.

`GET /api/v1/me/activity?limit=50&action=profile.updated&before=<cursor>` returns a cursor-paginated activity page and requires the `activity:read` scope. `limit` may be 1-100; `action` is optional. The activity payload omits free-form metadata and entity IDs.

The supported endpoints and scopes are described at `GET /api/v1/openapi.json`.

Key management remains session-authenticated:

- `POST /api/integrations/api-keys` with `{ "name": "My integration", "scopes": ["profile:read"] }` creates a key. `scopes` may include `profile:read`, `activity:read`, or both; omitting it defaults to `profile:read`. `expiresInDays` accepts 30, 90, 180, or 365. The response includes `rawKey` once.
- `GET /api/integrations/api-keys` lists metadata and prefixes only.
- `DELETE /api/integrations/api-keys/:keyId` revokes the key immediately.
- `POST /api/integrations/api-keys/revoke-all` revokes all active keys for the signed-in account.
- `GET /api/integrations/api-keys/:keyId/usage?days=30` returns owner-only daily request totals by endpoint and response category. `days` accepts 7, 30, or 90.

Usage history is retained for 90 days. Meetzo stores only aggregated counts by key, approved endpoint, date, and status code; it does not store API request bodies, query strings, IP addresses, or raw credentials. Usage aggregates are included in the member's account data export and are removed when the owning API key is deleted.

Keys are stored as SHA-256 hashes. They authenticate only `/api/v1/*`; they cannot be used as app sessions or on ordinary account, chat, billing, or mutation routes. Current limits are 10 active keys per account and 10 key creations per day.
