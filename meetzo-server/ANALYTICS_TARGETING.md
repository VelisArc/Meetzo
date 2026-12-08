# Analytics audience targeting

The admin analytics API supports reusable dynamic segments and uses the same
filter schema for experiment eligibility. Filter fields are allowlisted by the
server; values are always bound as SQL parameters.

## Dynamic segments

Create a dynamic segment with `POST /api/admin/analytics/segments`:

```json
{
  "key": "recent-premium",
  "name": "Recently active premium members",
  "isDynamic": true,
  "definition": {
    "logic": "and",
    "filters": [
      { "field": "premiumStatus", "operator": "eq", "value": "active" },
      { "field": "activeWithinDays", "operator": "within_days", "value": 30 }
    ]
  }
}
```

`GET /api/admin/analytics/segments/schema` returns the supported fields and
operators. The server computes membership when a dynamic segment is created or
its definition changes, and the ecosystem worker refreshes due segments every
six hours. Refreshes are claimed in the database so multiple API processes do
not replace the same segment membership at once. The segment list exposes its
refresh status, last computed time, estimated size, and error code.

Use `PUT /api/admin/analytics/segments/:segmentId` to update `name`,
`description`, or `definition`. Use
`POST /api/admin/analytics/segments/:segmentId/refresh` to request an immediate
refresh. Static segment membership remains managed through
`POST /api/admin/analytics/segments/:segmentId/members`.

## Filter contract

Every dynamic definition contains one to twenty filters and uses `logic` of
`and` or `or` (default `and`). Supported fields:

| Field | Operators | Value |
| --- | --- | --- |
| `age` | `eq`, `gte`, `lte`, `between` | Integer 18–100; `between` uses `[min, max]` |
| `city` | `eq`, `in` | Text up to 100 characters; `in` takes an array |
| `verified` | `eq` | Boolean |
| `premiumStatus` | `eq`, `in` | Text up to 40 characters |
| `planTier` | `eq`, `in` | Text up to 40 characters |
| `joinedWithinDays` | `within_days` | Integer 1–3650 |
| `activeWithinDays` | `within_days` | Integer 1–3650 |
| `hasPhotos` | `eq` | Boolean |

## Experiment targeting

Experiment `targeting` keeps its existing `percentage` and `audience: "all"`
options. It can now include the reusable filter definition and up to twenty
segment IDs or keys:

```json
{
  "percentage": 50,
  "audience": "all",
  "filters": {
    "logic": "and",
    "filters": [
      { "field": "age", "operator": "gte", "value": 25 },
      { "field": "verified", "operator": "eq", "value": true }
    ]
  },
  "segments": ["recent-premium"]
}
```

The filters and segment membership are combined with `AND`; entries in the
`segments` list are combined with `OR`. Users outside targeting receive an
`outside_targeting` assignment response and are not added to experiment results.
Assignments already issued remain stable if a member later leaves a segment.
