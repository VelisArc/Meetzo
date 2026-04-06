# Governance Architecture & State Management

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [index.js](file://meetzo/server/index.js)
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

## Introduction
This document explains the governance architecture and state management system that governs user access, premium subscriptions, moderation enforcement, and feature gating. It covers the base governance state schema, normalization rules, state transitions, persistence and audit capabilities, and integration points with billing, verification, and reporting systems. It also documents how state changes propagate to clients via the realtime service.

## Project Structure
The governance system spans shared utilities, API routes, and a realtime server:
- Shared governance utilities define plans, thresholds, state schema, normalization, and state mutation helpers.
- The in-memory store persists governance state to disk and exposes transactional mutation APIs.
- API routes orchestrate billing, verification, and reporting flows that mutate governance state.
- A Socket.IO server delivers real-time updates to connected clients.

```mermaid
graph TB
subgraph "Client"
UI["React Components<br/>and Pages"]
SocketClient["Socket Client<br/>(socket.ts)"]
end
subgraph "Next.js API Routes"
AccountState["GET /api/account/state"]
BillingCreate["POST /api/billing/create-order"]
BillingVerify["POST /api/billing/verify-payment"]
ReportAPI["POST /api/report"]
VerifSession["POST /api/verification/session<br/>GET /api/verification/session"]
VerifFinalize["POST /api/verification/finalize"]
end
subgraph "Shared Utilities"
Gov["meetzo-governance.mjs"]
Store["meetzo-store.mjs"]
end
subgraph "Realtime Server"
Realtime["Socket.IO Server<br/>(index.js)"]
end
UI --> AccountState
UI --> BillingCreate
UI --> ReportAPI
UI --> VerifSession
UI --> VerifFinalize
AccountState --> Store
BillingCreate --> Store
BillingVerify --> Store
ReportAPI --> Store
VerifSession --> Store
VerifFinalize --> Store
Store --> Gov
SocketClient --> Realtime
Realtime --> UI
```

**Diagram sources**
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)

## Core Components
- Base governance state schema defines plan tier, billing status, premium activation/expiry timestamps, moderation status and summary, feature access flags, identity counters, and audit fields.
- Plan catalog enumerates free and premium tiers with metadata for billing cycles and descriptions.
- Moderation thresholds drive automatic state transitions for identity-sensitive reports.
- Normalization ensures consistent state across sources and prevents invalid states.
- Store provides transactional persistence, caching, and mutation APIs for governance and related entities.

**Section sources**
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-store.mjs:20-27](file://meetzo/src/shared/meetzo-store.mjs#L20-L27)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)

## Architecture Overview
The governance system is composed of:
- State definition and normalization in the governance module.
- Persistence and mutation in the store module backed by a JSON file.
- API orchestration for billing, verification, and reporting that mutate governance state.
- Realtime delivery of governance patches to clients.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "Next.js API Route"
participant Store as "meetzo-store.mjs"
participant Gov as "meetzo-governance.mjs"
participant RT as "Socket.IO Server"
Client->>API : Request governance patch
API->>Store : getUserGovernancePatch(uid)
Store->>Gov : normalizeGovernanceState(state)
Gov-->>Store : normalized state
Store-->>API : normalized patch
API-->>Client : {ok, patch}
Note over Client,RT : Realtime updates
Store->>RT : Emit governance change event
RT-->>Client : Push governance patch
```

**Diagram sources**
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:256-267](file://meetzo/src/shared/meetzo-store.mjs#L256-L267)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)

## Detailed Component Analysis

### Base Governance State Schema
The base governance state includes:
- Plan tier and billing status with activation and expiry timestamps
- Feature access flags for gender filtering and special reports
- Moderation status and summary, plus timestamps for suspension and banning
- Identity counters and audit trail fields for last payment/order and purchase timestamp

```mermaid
erDiagram
GOVERNANCE_STATE {
string planTier
string premiumStatus
string premiumActivatedAt
string premiumExpiresAt
boolean canUseGenderFilter
boolean canUseSpecialReports
string moderationStatus
string moderationSummary
string verificationSuspendedAt
string bannedAt
number identityReportCount
number identityStrikeCount
string lastPaymentId
string lastOrderId
string lastPlanPurchaseAt
}
```

**Diagram sources**
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)

**Section sources**
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)

### State Normalization and Consistency
Normalization ensures:
- Defaults for missing fields
- Validation of plan tier, billing status, and moderation status against allowed sets
- Type coercion for timestamps and numeric counters
- Active subscription detection based on billing status, plan type, and expiry
- Derived feature access flags based on active subscription and moderation status
- Conformance to premium plan constraints

```mermaid
flowchart TD
Start(["normalizeGovernanceState(input)"]) --> MergeDefaults["Merge defaults with input"]
MergeDefaults --> ValidateEnums["Validate enums:<br/>planTier, premiumStatus, moderationStatus"]
ValidateEnums --> CoerceTypes["Coerce timestamps and counters"]
CoerceTypes --> ActiveSub["Compute active subscription"]
ActiveSub --> Flags["Set derived flags:<br/>canUseGenderFilter, canUseSpecialReports"]
Flags --> PremiumConform["Ensure premium-only billing status"]
PremiumConform --> End(["Return normalized state"])
```

**Diagram sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

### State Transition Logic: Moderation Enforcement
Automatic moderation transitions are driven by identity-sensitive report counts:
- Thresholds trigger suspension or banning
- Moderation summary and timestamps are set
- Identity strike counters are incremented
- Profile verification status is invalidated when moderation actions occur

```mermaid
flowchart TD
Entry(["applyModerationThresholds(currentState, distinctReports)"]) --> Normalize["normalizeGovernanceState(currentState)"]
Normalize --> Compute["Compute action based on thresholds"]
Compute --> Ban{">= ban threshold?"}
Ban --> |Yes| SetBan["Set moderationStatus=banned,<br/>set moderationSummary,<br/>set verificationSuspendedAt/bannedAt,<br/>increment identityStrikeCount"]
Ban --> |No| Suspend{">= suspend threshold?"}
Suspend --> |Yes| SetSuspend["Set moderationStatus=verification_suspended,<br/>set moderationSummary,<br/>set verificationSuspendedAt,<br/>clear bannedAt,<br/>increment identityStrikeCount"]
Suspend --> |No| NoAction["No moderation action"]
SetBan --> NormalizeOut["normalizeGovernanceState(nextState)"]
SetSuspend --> NormalizeOut
NoAction --> NormalizeOut
NormalizeOut --> Return(["Return {action, nextState}"])
```

**Diagram sources**
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Governance Store Implementation
The store module:
- Persists governance state and related entities to a JSON file
- Provides transactional mutation via a write queue to avoid race conditions
- Caches recent reads for performance
- Exposes getters for governance patches and profile patches
- Orchestrates billing activation, report recording, and verification lifecycle

```mermaid
classDiagram
class GovernanceStore {
+getUserGovernanceState(uid)
+getUserGovernancePatch(uid)
+getUserProfilePatch(uid)
+upsertUserProfilePatch(uid, patch)
+rememberPendingOrder(orderId, meta)
+getPendingOrder(orderId)
+activatePremiumPlan(orderId, paymentId)
+recordPremiumReport(input)
+createVerificationSession(input)
+getVerificationSessionForUser(id, uid)
+getVerificationSessionForToken(id, token)
+completeVerificationSession(id, options)
+failVerificationSession(id, options)
+invalidateUserVerification(uid, reason)
}
class GovernanceUtils {
+normalizeGovernanceState(input)
+buildActivatedPlanState(planId, meta)
+applyModerationThresholds(state, reports)
+calculatePlanExpiry(planId, activatedAt)
+toPublicGovernancePatch(input)
}
GovernanceStore --> GovernanceUtils : "uses"
```

**Diagram sources**
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [meetzo-governance.mjs:106-232](file://meetzo/src/shared/meetzo-governance.mjs#L106-L232)

**Section sources**
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

### Subscription Activation Workflow
Activation occurs after successful payment verification:
- Lookup pending order and previous governance state
- Build activated plan state with derived expiry and audit fields
- Persist state, mark order as paid, and append payment record
- Return normalized governance patch

```mermaid
sequenceDiagram
participant Client as "Client"
participant Verify as "verify-payment route"
participant Store as "meetzo-store.mjs"
participant Gov as "meetzo-governance.mjs"
Client->>Verify : Submit payment signature
Verify->>Store : getPendingOrder(orderId)
Verify->>Store : activatePremiumPlan(orderId, paymentId)
Store->>Store : normalize previous state
Store->>Gov : buildActivatedPlanState(planId, meta)
Gov-->>Store : activated state
Store->>Store : persist users, orders, payments
Store-->>Verify : {uid, planId, state}
Verify-->>Client : {ok, patch}
```

**Diagram sources**
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

**Section sources**
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

### Moderation Report Recording
Premium members can submit reports that trigger moderation thresholds:
- Validate payload and access rights
- Record report and compute distinct identity reporters
- Apply thresholds to derive action and next state
- Invalidate verification status when moderation actions occur
- Return action outcome and governance patch

```mermaid
sequenceDiagram
participant Client as "Client"
participant Report as "report route"
participant Store as "meetzo-store.mjs"
participant Gov as "meetzo-governance.mjs"
Client->>Report : POST report
Report->>Store : getUserGovernancePatch(reporterUid)
Report->>Store : recordPremiumReport(input)
Store->>Store : normalize target state
Store->>Gov : applyModerationThresholds(state, reports)
Gov-->>Store : {action, nextState}
Store->>Store : update users, invalidate verification if needed
Store-->>Report : {action, state}
Report-->>Client : {ok, review}
```

**Diagram sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Verification Lifecycle and Governance Effects
Verification affects governance state:
- Session creation validates moderation status and writes governance patch
- Finalization either completes verification (setting verified flags) or fails (setting failed flags)
- Both outcomes update profile state and may cascade to governance effects

```mermaid
sequenceDiagram
participant Client as "Client"
participant Session as "verification-session route"
participant Finalize as "verification-finalize route"
participant Store as "meetzo-store.mjs"
Client->>Session : POST create session
Session->>Store : getUserGovernancePatch(uid)
Session->>Store : createVerificationSession(...)
Store-->>Session : session with token
Session-->>Client : {session}
Client->>Finalize : POST finalize
Finalize->>Store : getVerificationSessionForToken(...)
alt success
Finalize->>Store : completeVerificationSession(...)
Store-->>Finalize : {session, profilePatch}
else failure
Finalize->>Store : failVerificationSession(...)
Store-->>Finalize : session
end
Finalize-->>Client : {ok, session, patch?}
```

**Diagram sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:290-509](file://meetzo/src/shared/meetzo-store.mjs#L290-L509)

**Section sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:290-509](file://meetzo/src/shared/meetzo-store.mjs#L290-L509)

### Real-time Updates and Client Synchronization
The realtime server:
- Exposes a Socket.IO server for connection and room management
- Emits governance changes to clients upon state mutations
- Provides health and operational metrics
- Supports graceful restarts and reconnection

```mermaid
sequenceDiagram
participant Store as "meetzo-store.mjs"
participant RT as "Socket.IO Server"
participant Client as "Client"
Store->>RT : Emit governance change event
RT-->>Client : Push governance patch
Client->>RT : Connect/disconnect/reconnect
RT-->>Client : Stats and queue info
```

**Diagram sources**
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

**Section sources**
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

## Dependency Analysis
The governance system exhibits clear separation of concerns:
- Governance utilities depend on constants and pure functions
- Store depends on governance utilities for normalization and state building
- API routes depend on store for mutations and on governance for access checks
- Realtime server depends on governance utilities for moderation messages

```mermaid
graph LR
Gov["meetzo-governance.mjs"] --> Store["meetzo-store.mjs"]
Store --> APIRoutes["Next.js API Routes"]
Store --> Realtime["Socket.IO Server"]
APIRoutes --> Client["Client"]
Realtime --> Client
```

**Diagram sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [index.js:1-581](file://meetzo/server/index.js#L1-L581)

## Performance Considerations
- Store caching: Reads are cached for a short TTL to reduce disk I/O.
- Write queue: Ensures serialized writes to prevent race conditions.
- JSON persistence: Lightweight and deterministic, suitable for small-to-medium workloads.
- Realtime scalability: Current deployment targets a single instance; scaling requires infrastructure and sticky sessions.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Payment verification failures: Validate signature computation and ensure secret keys are configured.
- Pending order not found: Confirm order ID exists and belongs to the requesting user.
- Report submission errors: Ensure reporter has active premium access and payload conforms to allowed modes and reasons.
- Verification session not found: Confirm session ID/token pairing and active status.
- Realtime connectivity: Check environment variables for socket URL and CORS origins.

**Section sources**
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

## Conclusion
The governance architecture centers on a robust, normalized state model with clear thresholds and derivations. The store provides reliable persistence and atomic mutations, while API routes coordinate billing, verification, and reporting workflows. Real-time updates ensure immediate effect application across clients. Together, these components form a cohesive system for managing user access, enforcing moderation, and maintaining audit trails.