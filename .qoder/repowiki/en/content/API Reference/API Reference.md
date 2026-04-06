# API Reference

<cite>
**Referenced Files in This Document**
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [verification-draft-store.ts](file://meetzo/src/lib/server/verification-draft-store.ts)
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
This document describes the Meetzo REST APIs for authentication, verification, account management, and billing services. It covers HTTP methods, URL patterns, request/response schemas, authentication requirements, error handling, and operational guidance. The APIs are implemented as Next.js App Router handlers and backed by a local JSON-based store with governance and plan management.

## Project Structure
The API surface is organized under meetzo/src/app/api with feature-based grouping:
- Account: profile updates and state synchronization
- Verification: session lifecycle, draft storage, photo/video submission, and finalization
- Billing: order creation via a third-party provider and payment verification
- Report: premium moderation report submission

```mermaid
graph TB
subgraph "Account"
A1["POST /api/account/profile"]
A2["GET /api/account/state"]
end
subgraph "Verification"
V1["POST /api/verification/session"]
V2["GET /api/verification/session"]
V3["GET /api/verification/draft"]
V4["POST /api/verification/draft"]
V5["DELETE /api/verification/draft"]
V6["POST /api/verification/submit"]
V7["POST /api/verification/finalize"]
end
subgraph "Billing"
B1["POST /api/billing/create-order"]
B2["POST /api/billing/verify-payment"]
end
subgraph "Report"
R1["POST /api/report"]
end
A1 --> |"Updates profile"| Store["meetzo-store.mjs"]
A2 --> |"Returns merged patches"| Store
V1 --> |"Creates session"| Store
V2 --> |"Reads session"| Store
V3 --> |"Reads draft status"| Draft["verification-draft-store.mjs"]
V4 --> |"Writes draft"| Draft
V5 --> |"Clears draft"| Draft
V6 --> |"Verifies media"| Engine["verification-engine.ts"]
V6 --> |"Completes session"| Store
V7 --> |"Verifies media"| Engine
V7 --> |"Completes session"| Store
B1 --> |"Calls provider"| Razorpay["Razorpay SDK"]
B1 --> |"Records order"| Store
B2 --> |"Validates signature"| Store
B2 --> |"Activates plan"| Store
R1 --> |"Records report"| Store
```

**Diagram sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

## Core Components
- Account Management
  - Profile update endpoint accepts a user identifier and a set of changes, validates inputs, and persists normalized profile updates.
  - State synchronization endpoint merges governance and profile patches for a given user.
- Verification
  - Session management creates a secure session with an expiration window and optional QR code generation.
  - Draft storage supports incremental photo/video uploads and retrieval.
  - Submission and finalization endpoints validate session state, run identity checks, and update session and profile state accordingly.
- Billing
  - Order creation integrates with a third-party provider to create orders and records pending orders.
  - Payment verification validates signatures and activates premium plans.
- Reporting
  - Premium moderation reports are validated against allowed reasons and access controls, then recorded with governance thresholds applied.

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

## Architecture Overview
The APIs are thin handlers that validate inputs, enforce access and state rules, delegate to domain libraries for processing, and persist state via a shared store. Governance and plan state are derived from catalog definitions and thresholds.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Session Route"
participant G as "Governance Store"
participant P as "Profile Store"
participant QR as "QRCode"
C->>S : POST /api/verification/session {uid, requestedGender, startedFrom}
S->>G : getUserGovernancePatch(uid)
G-->>S : governancePatch
alt governance allows
S->>P : upsertUserProfilePatch(uid, {gender, updatedAt})
S->>S : createVerificationSession(...)
S->>QR : generate QR code (optional)
S-->>C : {ok, session, pageUrl, qrCodeDataUrl?, qrCodeWarning?}
else blocked
S-->>C : {error} 403
end
```

**Diagram sources**
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)

**Section sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [meetzo-store.mjs:256-317](file://meetzo/src/shared/meetzo-store.mjs#L256-L317)

## Detailed Component Analysis

### Account Management API

#### Profile Updates
- Method: POST
- Path: /api/account/profile
- Request JSON fields:
  - uid: string
  - changes: object (subset of profile fields)
- Response:
  - ok: boolean
  - patch: normalized profile patch
- Validation:
  - Returns 400 if uid or changes are missing.
- Behavior:
  - Normalizes and merges profile changes atomically.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "Profile Route"
participant S as "Profile Store"
C->>H : POST /api/account/profile {uid, changes}
H->>H : validate uid and changes
H->>S : upsertUserProfilePatch(uid, changes)
S-->>H : normalized patch
H-->>C : {ok : true, patch}
```

**Diagram sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:37-104](file://meetzo/src/shared/meetzo-store.mjs#L37-L104)

#### State Synchronization
- Method: GET
- Path: /api/account/state?uid={string}
- Query params:
  - uid: string
- Response:
  - ok: boolean
  - patch: merged governance and profile patches
- Validation:
  - Returns 400 if uid is missing.
- Behavior:
  - Merges governance and profile patches for the user.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "State Route"
participant S as "Governance & Profile Store"
C->>H : GET /api/account/state?uid=...
H->>H : validate uid
H->>S : getUserGovernancePatch(uid)
H->>S : getUserProfilePatch(uid)
S-->>H : governancePatch
S-->>H : profilePatch
H-->>C : {ok : true, patch}
```

**Diagram sources**
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)

**Section sources**
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)

### Verification API

#### Session Management
- Methods: POST, GET
- Paths:
  - POST /api/verification/session
  - GET /api/verification/session?sessionId={string}&uid={string}&token={string}
- POST request fields:
  - uid: string
  - requestedGender: one of allowed values
  - startedFrom: string (default "account")
- POST response:
  - ok: boolean
  - session: session snapshot including token
  - pageUrl: secure URL to verification UI
  - qrCodeDataUrl: optional data URL
  - qrCodeWarning: optional warning
- GET query params:
  - sessionId: string
  - uid: string (when not using token)
  - token: string (when using token)
- Validation:
  - 400 on missing uid or invalid gender.
  - 403 if governance blocks verification.
  - 404 if session not found.
  - 500 if session creation fails.
- Behavior:
  - Creates session with expiration and optional QR code generation.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "Session Route"
participant S as "Verification Store"
C->>H : POST /api/verification/session {uid, requestedGender, startedFrom}
H->>S : getUserGovernancePatch(uid)
H->>S : upsertUserProfilePatch(uid, {gender, updatedAt})
H->>S : createVerificationSession(...)
H-->>C : {ok, session, pageUrl, qrCodeDataUrl?, qrCodeWarning?}
C->>H : GET /api/verification/session?sessionId=...&token=...
H->>S : getVerificationSessionForToken(...)
H-->>C : {ok, session}
```

**Diagram sources**
- [route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [meetzo-store.mjs:287-317](file://meetzo/src/shared/meetzo-store.mjs#L287-L317)
- [meetzo-store.mjs:350-379](file://meetzo/src/shared/meetzo-store.mjs#L350-L379)

**Section sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [meetzo-store.mjs:319-379](file://meetzo/src/shared/meetzo-store.mjs#L319-L379)

#### Draft Storage (Photo/Video)
- Methods: GET, POST, DELETE
- Paths:
  - GET /api/verification/draft?sessionId={string}&token={string}
  - POST /api/verification/draft (multipart/form-data)
  - DELETE /api/verification/draft?sessionId={string}&token={string}
- POST form fields:
  - sessionId: string
  - token: string
  - kind: "photo" or "video"
  - file: File
- Validation:
  - 404 if session not found.
  - 400 if payload invalid or missing required fields.
  - 409 if session not pending.
- Behavior:
  - Stores files per session and returns readiness status.

```mermaid
flowchart TD
Start([Request]) --> Parse["Parse FormData"]
Parse --> Validate{"Session exists<br/>and pending?"}
Validate --> |No| Err["Return 404/409"]
Validate --> |Yes| KindCheck{"kind and file present?"}
KindCheck --> |No| Err400["Return 400"]
KindCheck --> |Yes| Save["Save file to draft store"]
Save --> Done([Return {ok, session, draft}])
```

**Diagram sources**
- [route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [verification-draft-store.ts:65-92](file://meetzo/src/lib/server/verification-draft-store.ts#L65-L92)

**Section sources**
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [verification-draft-store.ts:56-92](file://meetzo/src/lib/server/verification-draft-store.ts#L56-L92)

#### Photo/Video Submission
- Method: POST
- Path: /api/verification/submit
- Form fields:
  - sessionId: string
  - token: string
  - requestedGender: one of allowed values
  - photo: File
  - video: File
- Validation:
  - 400/404/409 as per session state.
  - 400 on verification failure.
  - 500 on unexpected errors.
- Behavior:
  - Verifies identity using configured provider or local engine, updates session and profile.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "Submit Route"
participant E as "Verification Engine"
participant S as "Verification Store"
C->>H : POST /api/verification/submit (multipart)
H->>S : getVerificationSessionForToken(...)
H->>E : verifyIdentityFiles(photo, video)
alt success
H->>S : completeVerificationSession(..., {avatarUrl,...})
S-->>H : {session, profilePatch}
H-->>C : {ok, session, patch}
else failure
H->>S : failVerificationSession(...)
S-->>H : session
H-->>C : {error, session} 400
end
```

**Diagram sources**
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

**Section sources**
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

#### Finalize Session
- Method: POST
- Path: /api/verification/finalize
- Request JSON fields:
  - sessionId: string
  - token: string
  - requestedGender: one of allowed values
- Validation:
  - 400/404/409 as per session state.
  - 400 if draft files missing.
  - 500 on unexpected errors.
- Behavior:
  - Loads draft files, verifies, completes session, and returns merged profile patch.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "Finalize Route"
participant D as "Draft Store"
participant E as "Verification Engine"
participant S as "Verification Store"
C->>H : POST /api/verification/finalize {sessionId, token, requestedGender}
H->>S : getVerificationSessionForToken(...)
H->>D : loadVerificationDraftFiles(sessionId)
H->>E : verifyIdentityFiles(photo, video)
alt success
H->>S : completeVerificationSession(...)
S-->>H : {session, profilePatch}
H-->>C : {ok, session, patch}
else failure
H->>S : failVerificationSession(...)
S-->>H : session
H-->>C : {error, session} 400
end
```

**Diagram sources**
- [route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [verification-draft-store.ts:94-110](file://meetzo/src/lib/server/verification-draft-store.ts#L94-L110)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

**Section sources**
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [verification-draft-store.ts:94-110](file://meetzo/src/lib/server/verification-draft-store.ts#L94-L110)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

### Billing API

#### Create Order
- Method: POST
- Path: /api/billing/create-order
- Request JSON fields:
  - uid: string
  - planId: string (must be a supported premium plan)
- Response:
  - ok: boolean
  - keyId: string (public key)
  - plan: plan definition
  - order: order details from provider
- Validation:
  - 400 if unsupported request or invalid plan.
  - 503 if provider credentials missing.
- Behavior:
  - Creates provider order and records pending order metadata.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "Create Order Route"
participant P as "Provider SDK"
participant S as "Billing Store"
C->>H : POST /api/billing/create-order {uid, planId}
H->>H : validate uid and planId
H->>H : check provider keys
H->>P : create order
P-->>H : order
H->>S : rememberPendingOrder(orderId, meta)
H-->>C : {ok, keyId, plan, order}
```

**Diagram sources**
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [meetzo-governance.mjs:82-88](file://meetzo/src/shared/meetzo-governance.mjs#L82-L88)
- [meetzo-store.mjs:531-545](file://meetzo/src/shared/meetzo-store.mjs#L531-L545)

**Section sources**
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-555](file://meetzo/src/shared/meetzo-store.mjs#L531-L555)

#### Verify Payment
- Method: POST
- Path: /api/billing/verify-payment
- Request JSON fields:
  - uid: string
  - razorpay_order_id: string
  - razorpay_payment_id: string
  - razorpay_signature: string
- Response:
  - ok: boolean
  - message: string
  - patch: public governance patch reflecting plan activation
  - planId: string
- Validation:
  - 400 if payload incomplete or signature mismatch.
  - 503 if provider secret missing.
  - 404 if order lookup fails for user.
- Behavior:
  - Validates HMAC signature and activates premium plan.

```mermaid
sequenceDiagram
participant C as "Client"
participant H as "Verify Payment Route"
participant S as "Billing Store"
C->>H : POST /api/billing/verify-payment {uid, ids, signature}
H->>H : validate fields and keys
H->>S : getPendingOrder(orderId)
H->>H : compute expected signature
alt signature matches
H->>S : activatePremiumPlan(orderId, paymentId)
S-->>H : {state, planId}
H-->>C : {ok, message, patch, planId}
else mismatch
H-->>C : {error} 400
end
```

**Diagram sources**
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

**Section sources**
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

### Reporting API

#### Premium Report Submission
- Method: POST
- Path: /api/report
- Request JSON fields:
  - mode: "text" | "video"
  - reason: allowed reason
  - reporterUid: string
  - targetUid: string
  - details: string (max length)
  - context: string (max length)
- Response:
  - ok: boolean
  - message: string (status summary)
  - review: { action, distinctIdentityReporterCount, totalDistinctReporters }
- Validation:
  - 400 if payload invalid or unsupported type.
  - 403 if reporter does not have access to special reports.
  - 400 on storage errors.
- Behavior:
  - Records report and applies moderation thresholds to governance state.

```mermaid
flowchart TD
Start([Request]) --> Validate["Validate mode, reason, uids"]
Validate --> Access["Check reporter access"]
Access --> |Denied| Err403["Return 403"]
Access --> |Allowed| Record["recordPremiumReport(...)"]
Record --> Apply["applyModerationThresholds(...)"]
Apply --> Update["Update governance and profile if needed"]
Update --> Respond["Return {ok, message, review}"]
```

**Diagram sources**
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

**Section sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

## Dependency Analysis
- Handlers depend on:
  - Shared store for persistence and state reads/writes
  - Governance module for plan catalogs and thresholds
  - Verification engine for identity checks
  - Draft store for temporary media
- Coupling:
  - Handlers are cohesive around single responsibilities.
  - No circular dependencies among handler files.
- External integrations:
  - Provider SDK for billing
  - QR code generation for verification UX
  - FFmpeg and image processing for verification

```mermaid
graph LR
Handler["API Handlers"] --> Store["meetzo-store.mjs"]
Handler --> Governance["meetzo-governance.mjs"]
Handler --> Engine["verification-engine.ts"]
Handler --> Draft["verification-draft-store.ts"]
Billing["Billing Handlers"] --> Provider["Provider SDK"]
```

**Diagram sources**
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)

**Section sources**
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)

## Performance Considerations
- Verification:
  - Media processing is CPU-intensive; ensure adequate resources and consider offloading to a dedicated worker if needed.
  - Local verification uses image signatures and frame extraction; keep media sizes within limits to reduce latency.
- Sessions:
  - Session expiration is enforced proactively; clients should refresh sessions before expiry.
- Store:
  - Writes are serialized via a queue to avoid race conditions; expect bounded throughput suitable for small to medium workloads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Authentication and Authorization
  - Many endpoints require explicit identifiers (uid, token, sessionId). Missing or mismatched identifiers cause 400/404/403 responses.
- Verification
  - If verification fails, check media constraints and provider availability. The engine returns descriptive messages indicating causes like file type, size, or similarity thresholds.
- Billing
  - Signature verification failures indicate tampering or misconfiguration. Ensure provider secrets are set and signatures are computed correctly.
- Store and State
  - If state appears inconsistent, confirm that session status transitions are respected and that drafts are cleared appropriately after completion.

**Section sources**
- [route.ts:33-78](file://meetzo/src/app/api/verification/submit/route.ts#L33-L78)
- [route.ts:16-34](file://meetzo/src/app/api/billing/verify-payment/route.ts#L16-L34)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

## Conclusion
The Meetzo API suite provides a cohesive set of endpoints for account state synchronization, identity verification workflows, premium billing, and moderation reporting. Handlers enforce strict validation, leverage a shared store for state, and integrate with external providers where applicable. Clients should adhere to session lifecycles, respect media constraints, and handle error responses gracefully.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Definitions and Schemas

- Account
  - POST /api/account/profile
    - Request: { uid: string, changes: object }
    - Response: { ok: boolean, patch: object }
  - GET /api/account/state?uid={string}
    - Response: { ok: boolean, patch: object }

- Verification
  - POST /api/verification/session
    - Request: { uid: string, requestedGender: string, startedFrom?: string }
    - Response: { ok: boolean, session: object, pageUrl: string, qrCodeDataUrl?: string, qrCodeWarning?: string }
  - GET /api/verification/session?sessionId={string}&uid={string}&token={string}
    - Response: { ok: boolean, session: object }
  - GET /api/verification/draft?sessionId={string}&token={string}
    - Response: { ok: boolean, session: object, draft: { photoReady: boolean, videoReady: boolean } }
  - POST /api/verification/draft
    - Request: multipart/form-data { sessionId, token, kind, file }
    - Response: { ok: boolean, session: object, draft: object }
  - DELETE /api/verification/draft?sessionId={string}&token={string}
    - Response: { ok: boolean, session: object, draft: { photoReady: false, videoReady: false } }
  - POST /api/verification/submit
    - Request: multipart/form-data { sessionId, token, requestedGender, photo, video }
    - Response: { ok: boolean, session: object, patch: object } or { error: string, session: object }
  - POST /api/verification/finalize
    - Request: { sessionId: string, token: string, requestedGender: string }
    - Response: { ok: boolean, session: object, patch: object } or { error: string, session: object }

- Billing
  - POST /api/billing/create-order
    - Request: { uid: string, planId: string }
    - Response: { ok: boolean, keyId: string, plan: object, order: object }
  - POST /api/billing/verify-payment
    - Request: { uid: string, razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string }
    - Response: { ok: boolean, message: string, patch: object, planId: string }

- Report
  - POST /api/report
    - Request: { mode: "text" | "video", reason: string, reporterUid: string, targetUid: string, details?: string, context?: string }
    - Response: { ok: boolean, message: string, review: { action: string, distinctIdentityReporterCount: number, totalDistinctReporters: number } }

**Section sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [route.ts:28-76](file://meetzo/src/app/api/verification/draft/route.ts#L28-L76)
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)

### Data Models

- UserProfile (selected fields)
  - uid: string
  - fullName: string
  - gender: "woman" | "man" | "non_binary" | "prefer_not_to_say" | null
  - matchPreference: "everyone" | "women" | "men"
  - isVerified: boolean
  - verificationStatus: "unverified" | "failed" | "verified"
  - verificationMethod: string | null
  - verificationNote: string | null
  - verificationConfidence: number | null
  - verificationCompletedAt: string | null
  - verificationPhotoPath: string | null
  - verificationVideoPath: string | null
  - verificationVideoUrl: string | null
  - avatarUrl: string | null
  - avatarLocked: boolean
  - planTier: "free" | "premium_monthly" | "premium_yearly"
  - premiumStatus: "inactive" | "active" | "expired"
  - premiumActivatedAt: string | null
  - premiumExpiresAt: string | null
  - canUseGenderFilter: boolean
  - canUseSpecialReports: boolean
  - moderationStatus: "clear" | "verification_suspended" | "banned"
  - moderationSummary: string | null
  - verificationSuspendedAt: string | null
  - bannedAt: string | null
  - identityReportCount: number
  - identityStrikeCount: number
  - createdAt: string
  - updatedAt: string

- VerificationSessionSnapshot
  - id: string
  - uid: string
  - token?: string
  - requestedGender: "woman" | "man" | "non_binary" | "prefer_not_to_say"
  - status: "pending" | "verified" | "failed" | "expired" | "cancelled"
  - createdAt: string
  - updatedAt: string
  - expiresAt: string
  - completedAt: string | null
  - failureReason: string | null
  - resultMessage: string | null
  - verificationMethod: string | null
  - verificationConfidence: number | null
  - startedFrom: string

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)

### Authentication, Rate Limiting, and Security
- Authentication
  - Handlers commonly require explicit identifiers (uid, sessionId, token) in requests or query parameters. Treat tokens as bearer-like secrets and transmit over HTTPS only.
- Rate Limiting
  - Not implemented in the handlers. Consider adding per-endpoint quotas at the gateway or middleware level.
- Security Considerations
  - Verify payment endpoints compute HMAC signatures server-side using provider secrets.
  - Verification endpoints validate media types and sizes; clients should respect these constraints.
  - Sessions include expiration; clients should refresh before expiry.

**Section sources**
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [verification-engine.ts:234-280](file://meetzo/src/lib/server/verification-engine.ts#L234-L280)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)

### Versioning, Compatibility, and Deprecation
- Versioning
  - No explicit API versioning scheme is present in the handlers or store.
- Backward Compatibility
  - Store normalization functions ensure robustness against partial or evolving payloads.
- Deprecation
  - No deprecation notices are emitted in the current codebase.

**Section sources**
- [meetzo-store.mjs:37-90](file://meetzo/src/shared/meetzo-store.mjs#L37-L90)

### Common Use Cases and Integration Patterns
- Identity Verification Workflow
  - Create a session, optionally generate a QR code, upload photo and video via draft endpoints, then submit or finalize.
- Billing Integration
  - Create an order client-side with the returned public key, collect payment, then verify the payment server-side.
- Moderation Reports
  - Require premium access; validate reasons against allowed lists and ensure reporter/target differ.

**Section sources**
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [route.ts:20-97](file://meetzo/src/app/api/verification/submit/route.ts#L20-L97)
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [route.ts:9-36](file://meetzo/src/app/api/report/route.ts#L9-L36)

### Debugging, Testing, and Monitoring
- Debugging
  - Inspect handler responses for error messages and status codes. Enable logging around store writes and provider calls.
- Testing
  - Unit-test verification engine with synthetic media and edge cases (missing files, wrong types, oversized files).
  - Mock provider responses and test signature verification logic.
- Monitoring
  - Track handler latencies, error rates, and provider call outcomes. Monitor store write queues and verification timeouts.

[No sources needed since this section provides general guidance]