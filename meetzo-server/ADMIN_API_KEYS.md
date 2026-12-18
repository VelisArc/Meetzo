# Admin console API keys

Admin API keys (`mz_adm_...`) are programmatic credentials for the Meetzo admin console API. They are completely separate from member developer keys (`mz_live_...`, see [API_KEYS.md](API_KEYS.md)):

- Admin keys live in `admin_api_keys` and authenticate admin console / standard `/api/*` routes.
- Admin keys **never** authenticate `/api/v1/*`; that surface accepts only `mz_live_...` developer keys.
- Member developer keys **never** authenticate admin routes or ordinary member routes.

Owners and admins manage keys from **Admin → API keys** (`/admin/api-keys`), or directly through the endpoints below.

## Key model

Each key is bound to the admin account that created it (`owner_uid`) and stores two capability fields:

- `role` — the key's declared ceiling: `owner`, `admin`, `manager`, or `viewer`.
- `fullAccess` — complete-access mode. A full-access key always stores `role = "owner"` and acts as a live owner.

The **effective role** used for every permission check is computed on every request:

```text
effective role = lower(owner's live admin role, key's declared role)
```

Role order: `owner` (4) > `admin` (3) > `manager` (2) > `viewer` (1). Legacy `moderator` grants are not a valid key role and are treated conservatively as `viewer` when resolving a live role.

What this means in practice:

- A key acts as its `owner_uid` identity with the key's effective role, not the owner's full role.
- An admin-owned `viewer` key can read admin surfaces the viewer matrix allows and nothing more.
- An owner-owned `admin` key gets the admin matrix, never owner-only actions.
- Demoting or removing the owner's admin grant (`admin_roles` / `ADMIN_UIDS`) changes or rejects the key on the **very next request**.
- A `fullAccess` key only authenticates while its owner is still a live owner (env `ADMIN_UIDS`/`NEXT_PUBLIC_ADMIN_UIDS`, or a live `owner` grant). Demotion or removal rejects it with `401`.
- `role: "owner"` without `fullAccess: true` is rejected (`400`). `fullAccess: true` always stores `role: "owner"`.

## Permissions

Three permission keys are defined in the admin permission matrix under the **Access** group:

| Permission | Owner | Admin | Manager | Viewer | Purpose |
| --- | --- | --- | --- | --- | --- |
| `apiKeys.view` | yes | yes | no | no | List keys, read one key, read usage |
| `apiKeys.manage` | yes | yes | no | no | Create, update, rotate and revoke keys |
| `apiKeys.fullAccess` | yes | no | no | no | Manage complete-access (`fullAccess: true`) keys |

Defaults can be overridden per role through the permission matrix (except `owner`, which is always allowed and not overridable). Granting `apiKeys.fullAccess` to another role is not enough to mint complete-access keys: the caller must also be a **live owner** with effective role `owner`.

Additional capability rules:

- A caller can never assign a declared `role` above their own effective role, on create or update (`403`).
- Non-owner callers (including admin) can update, rotate, or revoke only keys they own (`owner_uid === caller.uid`); owners can manage every key.
- Reads (`GET` list / get / usage) are visible to any caller holding `apiKeys.view`.
- Complete-access keys can only be created, updated (any field, while still full-access), or rotated by an effective owner who is a live owner and holds `apiKeys.fullAccess`. Downgrading one requires sending both a non-owner `role` and `fullAccess: false`.

## Endpoints

All management routes require admin authentication (session or an admin key) and are audit-logged.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/admin/api-keys` | `apiKeys.view` | Lists every key (metadata only). Newest first. |
| `POST` | `/api/admin/api-keys` | `apiKeys.manage` | Creates a key. Returns `rawKey` **once** alongside `key`. |
| `GET` | `/api/admin/api-keys/:id` | `apiKeys.view` | Reads one key's metadata. |
| `PATCH` | `/api/admin/api-keys/:id` | `apiKeys.manage` + ownership | Updates `name`, `role`, `fullAccess`, `expiresInDays`, `rateLimitPerMinute`, `rateLimitPerDay`. Rejected (`409`) once revoked. |
| `DELETE` | `/api/admin/api-keys/:id` | `apiKeys.manage` + ownership | Revokes immediately. Idempotent — revoking an already revoked key returns the same record. |
| `POST` | `/api/admin/api-keys/:id/rotate` | `apiKeys.manage` + ownership | Replaces the secret; returns the new `rawKey` once. Old secret stops working immediately. Rejected (`409`) once revoked. |
| `GET` | `/api/admin/api-keys/:id/usage?days=7` | `apiKeys.view` | Daily usage aggregates for `7`, `30`, or `90` days (default `7`). |

### Create request

```http
POST /api/admin/api-keys
Authorization: Bearer <admin session or mz_adm_ key>
Content-Type: application/json

{
  "name": "CI deploy bot",
  "role": "admin",
  "fullAccess": false,
  "expiresInDays": 90,
  "rateLimitPerMinute": 120,
  "rateLimitPerDay": 10000
}
```

- `name` is required, 3–100 characters.
- `role` defaults to `viewer` and must be one of `owner`, `admin`, `manager`, `viewer`.
- `fullAccess` defaults to `false`. When `true`, the stored role becomes `owner`.
- `expiresInDays` is optional (`null`/omitted means no expiry); when provided it must be an integer `1..3650`.
- `rateLimitPerMinute` and `rateLimitPerDay` default to `120` and `10000`; each must be an integer `1..1000000`.

The `201` response contains `{ "key": { ...metadata... }, "rawKey": "mz_adm_<64 hex>" }`. The `rawKey` is never returned again. `PATCH` accepts the same fields except `name` is only validated when supplied, and `expiresInDays: null` clears an existing expiry.

### Usage response

```json
{
  "keyId": "…",
  "days": 7,
  "fromDate": "2026-12-11",
  "toDate": "2026-12-18",
  "totals": { "requests": 42, "errors": 3 },
  "usage": [
    {
      "date": "2026-12-18",
      "method": "GET",
      "path": "/api/admin/api-keys/:id/usage",
      "statusCode": 200,
      "requestCount": 2,
      "lastRequestAt": "2026-12-18T10:11:12.000Z"
    }
  ]
}
```

Usage is stored as daily counters keyed by `(key, UTC date, method, normalized path, status code)`. Normalization collapses UUIDs, long opaque identifiers (24+ characters) and long numeric identifiers (8+ digits) to `:id`. No request bodies, query strings, IP addresses, raw keys or hashes are stored.

## Authenticating requests with an admin key

Send the raw key either as a bearer credential or in the `X-API-Key` header:

```http
GET /api/admin/overview
Authorization: Bearer mz_adm_<64 lowercase hex characters>
```

```http
GET /api/admin/overview
X-API-Key: mz_adm_<64 lowercase hex characters>
```

Behavior:

- An admin-key attempt takes precedence over any session credential on the same request.
- A malformed, unknown, revoked, expired, orphaned, demoted-past-`fullAccess`, or rate-limited key fails closed (`401` / `429`); it never falls back to the session.
- Unknown/malformed keys respond `401` (`"Invalid admin API key"`); expired keys respond `401` (`"Admin API key has expired"`); keys whose owner lost the required live role or whose full-access owner is no longer an owner respond `401` (`"Admin API key is no longer valid"`).
- Successful requests are attributed to `owner_uid` (with `provider: "admin_api_key"` in the request user context), and the key's effective role flows through every admin guard (`requireAdminAccess`, `requirePermission`, `requireRole`, `isAdminUser`, `getAdminRole` and the admin module guards).
- Requests rejected at the management layer with `403` still count in usage with status `403`.

## Rate limits and errors

Each key has its own per-minute and per-day budgets (default `120`/minute and `10,000`/24-hour window). When a budget is exhausted the API responds:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: <seconds>
```

Rules are enforced against a database-backed bucket keyed by the key id, so they hold across server instances sharing the database. A `429` response is recorded in usage with status `429`.

Common errors:

- `400` — invalid JSON/field values, `role: "owner"` without `fullAccess`, or invalid `days`/`expiresInDays`/limits.
- `401` — missing/invalid/expired/revoked/rate-orphaned admin key attempt.
- `403` — caller lacks `apiKeys.view`/`apiKeys.manage`/`apiKeys.fullAccess`, role above the caller's effective role, complete-access without live-owner caller, or mutation of another owner's key.
- `404` — unknown key id.
- `409` — update or rotation of a revoked key.
- `429` — per-minute or daily key rate limit reached; see `Retry-After`.

## Storage, auditing and secrecy

- Raw keys use the format `mz_adm_<64 lowercase hex>` (256 bits of entropy). Only the SHA-256 hash is stored in `admin_api_keys.key_hash`; the stored prefix (`mz_adm_` + first 8 hex characters) is non-secret display metadata.
- No management response ever includes `key_hash` or the stored hash; `rawKey` appears only in the `POST /api/admin/api-keys` and `POST /api/admin/api-keys/:id/rotate` responses.
- Every create, update, rotate and revoke writes an `admin_audit_log` row with `targetType: "admin_api_key"`, action `api_key.create` / `api_key.update` / `api_key.rotate` / `api_key.revoke`, and a JSON detail containing `name`, `role`, `fullAccess` and `expiresAt`. Calls made using an admin key append ` via key <prefix>`; raw secrets and hashes are never written to audit details.
- Schema: migration [`0152_admin_api_keys.sql`](migrations/0152_admin_api_keys.sql) (`admin_api_keys`, `admin_api_key_usage_daily`).
