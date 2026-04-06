# Authentication API

<cite>
**Referenced Files in This Document**
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [README.md](file://meetzo/README.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)
10. [Appendices](#appendices)

## Introduction
This document provides comprehensive API documentation for Meetzo’s authentication and account management endpoints, focusing on:
- POST /api/account/profile: User profile updates
- POST /api/account/state: User state synchronization

It covers request/response schemas, error handling, authentication requirements, rate limiting considerations, security notes, and practical client integration patterns.

## Project Structure
The relevant API endpoints are located under Next.js App Router routes:
- POST /api/account/profile → [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- GET /api/account/state → [route.ts](file://meetzo/src/app/api/account/state/route.ts)

These endpoints delegate to shared server-side stores and governance utilities:
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)

Client-side integration is handled by:
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)

```mermaid
graph TB
subgraph "Client"
UI["React Components<br/>AuthProvider"]
end
subgraph "Next.js API Routes"
R1["POST /api/account/profile<br/>profile/route.ts"]
R2["GET /api/account/state<br/>state/route.ts"]
end
subgraph "Server Store"
S1["meetzo-store.mjs"]
S2["meetzo-governance.mjs"]
T1["profile.ts"]
end
UI --> |"Fetches state"| R2
UI --> |"Updates profile"| R1
R1 --> S1
R2 --> S1
S1 --> S2
S1 --> T1
```

**Diagram sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:269-285](file://meetzo/src/shared/meetzo-store.mjs#L269-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:269-285](file://meetzo/src/shared/meetzo-store.mjs#L269-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

## Core Components
- POST /api/account/profile
  - Purpose: Upserts a user profile patch from client-provided changes.
  - Request body: { uid: string, changes: object }
  - Response: { ok: true, patch: object }
  - Validation: uid and changes are required; otherwise returns 400 with error message.
  - Persistence: Delegates to upsertUserProfilePatch(uid, changes).

- GET /api/account/state
  - Purpose: Returns a merged governance and profile patch for a given uid.
  - Query param: uid (required)
  - Response: { ok: true, patch: object }
  - Validation: uid is required; otherwise returns 400 with error message.
  - Merging: Combines getUserProfilePatch(uid) and getUserGovernancePatch(uid).

**Section sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-store.mjs:269-285](file://meetzo/src/shared/meetzo-store.mjs#L269-L285)
- [meetzo-store.mjs:265-267](file://meetzo/src/shared/meetzo-store.mjs#L265-L267)

## Architecture Overview
The API endpoints are thin wrappers around a local JSON-backed store with normalization and merging logic. Governance state and profile patches are normalized independently and then merged for state synchronization.

```mermaid
sequenceDiagram
participant C as "Client"
participant P as "POST /api/account/profile"
participant S as "upsertUserProfilePatch"
participant FS as "JSON Store"
C->>P : POST /api/account/profile {uid, changes}
P->>P : Validate uid and changes
alt Invalid input
P-->>C : 400 {error}
else Valid input
P->>S : upsertUserProfilePatch(uid, changes)
S->>FS : Read store, merge patch, write store
FS-->>S : New patch
S-->>P : patch
P-->>C : 200 {ok, patch}
end
```

**Diagram sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

```mermaid
sequenceDiagram
participant C as "Client"
participant G as "GET /api/account/state"
participant S as "getUser* patches"
participant FS as "JSON Store"
C->>G : GET /api/account/state?uid=...
G->>G : Validate uid
alt Invalid uid
G-->>C : 400 {error}
else Valid uid
G->>S : getUserGovernancePatch(uid)
G->>S : getUserProfilePatch(uid)
S->>FS : Read store
FS-->>S : Patches
S-->>G : Merge governance + profile
G-->>C : 200 {ok, patch}
end
```

**Diagram sources**
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)

## Detailed Component Analysis

### POST /api/account/profile
- Endpoint: POST /api/account/profile
- Purpose: Apply partial profile changes for a user and return the resulting normalized patch.
- Request body schema
  - uid: string (required)
  - changes: object (required)
    - Acceptable keys include: fullName, gender, matchPreference, isVerified, verificationStatus, verificationMethod, verificationNote, verificationConfidence, verificationCompletedAt, verificationPhotoPath, verificationVideoPath, verificationVideoUrl, avatarUrl, avatarLocked, createdAt, updatedAt.
    - Values are validated and normalized; unsupported keys are ignored.
- Response format
  - 200 OK: { ok: true, patch: object } where patch is the normalized profile patch.
  - 400 Bad Request: { error: string } when uid or changes are missing.
- Error handling
  - Missing uid or changes results in immediate 400.
  - Internal errors during persistence are surfaced as generic failures; clients should retry with backoff.
- Security considerations
  - No explicit authentication middleware is present in the route; ensure your deployment enforces authentication upstream (e.g., CDN, proxy, or Next.js middleware).
  - Validate and sanitize all inputs; the server normalizes only a subset of fields.
- Rate limiting
  - Not implemented in the route; consider adding rate limiting at the ingress or using a service-level quota.

```mermaid
flowchart TD
Start(["POST /api/account/profile"]) --> ReadBody["Read JSON body"]
ReadBody --> Validate["Validate uid and changes"]
Validate --> |Missing| Err400["Return 400 with error"]
Validate --> |Present| Normalize["Normalize changes"]
Normalize --> Upsert["upsertUserProfilePatch(uid, changes)"]
Upsert --> Write["Merge into store and write"]
Write --> Ok["Return {ok: true, patch}"]
```

**Diagram sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:37-90](file://meetzo/src/shared/meetzo-store.mjs#L37-L90)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

**Section sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:37-90](file://meetzo/src/shared/meetzo-store.mjs#L37-L90)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

### GET /api/account/state
- Endpoint: GET /api/account/state
- Purpose: Fetch the latest governance and profile patches for a user and merge them into a single patch object.
- Query parameters
  - uid: string (required)
- Response format
  - 200 OK: { ok: true, patch: object }
  - 400 Bad Request: { error: string } when uid is missing.
- Data structure
  - Governance patch: Normalized governance state (plan tier, billing status, moderation status, counts, timestamps).
  - Profile patch: Normalized profile fields (e.g., fullName, gender, verification flags, avatar state).
  - Merge: profile fields override any governance fields with overlapping keys.
- Error handling
  - Missing uid returns 400.
  - Missing store entries produce empty patches; merged result remains safe.
- Conflict resolution
  - Last-write-wins semantics via mergeUserProfilePatch; profile changes take precedence over governance defaults.
- Security considerations
  - No explicit authentication middleware in the route; enforce authentication upstream.
- Rate limiting
  - Not implemented; consider ingress-level throttling.

```mermaid
flowchart TD
Start(["GET /api/account/state?uid=..."]) --> GetUid["Extract uid"]
GetUid --> |Empty| Err400["Return 400 with error"]
GetUid --> Load["Load governance and profile patches"]
Load --> Merge["Merge profile over governance"]
Merge --> Ok["Return {ok: true, patch}"]
```

**Diagram sources**
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

### Client Integration Patterns
- Profile updates
  - Client calls POST /api/account/profile with { uid, changes }.
  - Changes should be derived from the normalized profile shape to ensure compatibility.
- State synchronization
  - Client calls GET /api/account/state?uid=... to fetch merged state.
  - Client merges the returned patch into the local profile model.
- Example flows
  - Registration: After Firebase registration, client persists default profile and optionally syncs state.
  - Real-time updates: Client can poll or subscribe to state changes and reconcile locally.

**Section sources**
- [auth-provider.tsx:72-98](file://meetzo/src/components/auth-provider.tsx#L72-L98)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

## Dependency Analysis
- Route dependencies
  - POST /api/account/profile depends on upsertUserProfilePatch and normalizeProfilePatch.
  - GET /api/account/state depends on getUserGovernancePatch and getUserProfilePatch.
- Store internals
  - JSON-backed store with read/write caching and a write queue to serialize mutations.
  - Normalization ensures only supported fields are persisted and coerced to valid types.
- Governance normalization
  - Enforces valid enums and derives derived flags (e.g., canUseGenderFilter) based on plan and moderation status.

```mermaid
graph LR
R1["POST route"] --> U["upsertUserProfilePatch"]
R2["GET route"] --> GP["getUserGovernancePatch"]
R2 --> PP["getUserProfilePatch"]
U --> N1["normalizeProfilePatch"]
U --> FS["JSON Store"]
GP --> NG["normalizeGovernanceState"]
PP --> NP["normalizeProfilePatch"]
NG --> FS
NP --> FS
```

**Diagram sources**
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts#L3)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts#L3)
- [meetzo-store.mjs:265-285](file://meetzo/src/shared/meetzo-store.mjs#L265-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [meetzo-store.mjs:265-285](file://meetzo/src/shared/meetzo-store.mjs#L265-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Performance Considerations
- Store latency
  - Reads/writes are file-based with a small in-memory cache TTL; expect sub-50ms operations for typical payloads.
- Concurrency
  - A write queue serializes store mutations to avoid race conditions.
- Recommendations
  - Batch frequent updates client-side and debounce network calls.
  - Use state polling intervals appropriate to UX needs; consider WebSockets for real-time updates if available.
  - Monitor disk I/O and consider moving to an in-memory store or database for high-throughput deployments.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- 400 Bad Request on profile update
  - Cause: Missing uid or changes in request body.
  - Resolution: Ensure both fields are present and changes is a non-empty object.
- 400 Bad Request on state sync
  - Cause: Missing uid query parameter.
  - Resolution: Provide a valid uid.
- Network timeouts in client
  - Symptoms: Fetch calls to /api/account/* fail with timeout.
  - Resolution: Increase client timeout or retry with exponential backoff; verify server availability.
- Authentication issues
  - Symptom: Endpoints appear unprotected.
  - Resolution: Enforce authentication at the gateway or via Next.js middleware; do not rely solely on client-side checks.
- Rate limiting
  - Symptom: Frequent 429 or degraded performance.
  - Resolution: Implement rate limiting at the ingress or use a service-level quota.

**Section sources**
- [route.ts:10-12](file://meetzo/src/app/api/account/profile/route.ts#L10-L12)
- [route.ts:8-10](file://meetzo/src/app/api/account/state/route.ts#L8-L10)
- [auth-provider.tsx:56-70](file://meetzo/src/components/auth-provider.tsx#L56-L70)

## Conclusion
The authentication and account management endpoints provide a minimal, file-backed store for profile and governance state. They offer predictable normalization and merging semantics, enabling robust client integrations. For production, add authentication enforcement, rate limiting, and consider migrating to a persistent database for scalability.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Definitions

- POST /api/account/profile
  - Request: { uid: string, changes: object }
  - Response: 200 { ok: true, patch: object }, 400 { error: string }
  - Notes: Changes are normalized; unsupported keys are ignored.

- GET /api/account/state
  - Query: uid (required)
  - Response: 200 { ok: true, patch: object }, 400 { error: string }
  - Notes: Merges profile over governance; last-write-wins semantics.

**Section sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)

### Data Models

```mermaid
erDiagram
USER_PROFILE {
string uid
string email
string fullName
enum gender
enum matchPreference
boolean isVerified
enum verificationStatus
string verificationMethod
string verificationNote
number verificationConfidence
string verificationCompletedAt
string verificationPhotoPath
string verificationVideoPath
string verificationVideoUrl
string avatarUrl
boolean avatarLocked
string createdAt
string updatedAt
}
GOVERNANCE_STATE {
enum planTier
enum premiumStatus
string premiumActivatedAt
string premiumExpiresAt
boolean canUseGenderFilter
boolean canUseSpecialReports
enum moderationStatus
string moderationSummary
string verificationSuspendedAt
string bannedAt
number identityReportCount
number identityStrikeCount
string lastPaymentId
string lastOrderId
string lastPlanPurchaseAt
}
USER_PROFILE ||--|| GOVERNANCE_STATE : "managed by"
```

**Diagram sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)

### Client Implementation Guidelines
- Use AuthProvider to manage user and profile lifecycle.
- Persist changes via POST /api/account/profile and synchronize state via GET /api/account/state.
- Respect normalization rules; send only supported fields.
- Implement retries and timeouts on the client.

**Section sources**
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

### Security and Deployment Notes
- Authentication: Not enforced in routes; add middleware or gateway protection.
- Environment: Review environment variables and deployment topology per project documentation.
- Realtime: Separate realtime service exists; integrate with care for authentication and CORS.

**Section sources**
- [README.md:33-52](file://meetzo/README.md#L33-L52)
- [README.md:56-113](file://meetzo/README.md#L56-L113)