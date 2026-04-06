# Identity Verification API

<cite>
**Referenced Files in This Document**
- [session/route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [draft/route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [finalize/route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [submit/route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [face-verification.ts](file://meetzo/src/lib/face-verification.ts)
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
This document provides comprehensive API documentation for Meetzo’s identity verification system. It covers the session lifecycle, draft storage, finalization, and submission endpoints. It also explains session state transitions, error handling patterns, security considerations, session timeouts, and integration with the face recognition pipeline.

## Project Structure
The verification API is implemented as Next.js routes under the application router. Each endpoint resides in its own route module:
- Session management: POST/GET /api/verification/session
- Draft handling: GET/POST/DELETE /api/verification/draft
- Finalization: POST /api/verification/finalize
- Submission: POST /api/verification/submit

```mermaid
graph TB
subgraph "Verification API Routes"
S["POST/GET /api/verification/session"]
D["GET/POST/DELETE /api/verification/draft"]
F["POST /api/verification/finalize"]
SUB["POST /api/verification/submit"]
end
subgraph "Shared Services"
MS["meetzo-store.mjs<br/>Session CRUD, state transitions"]
VT["verification.ts<br/>Session types & statuses"]
end
subgraph "Client-Side Verification"
FV["face-verification.ts<br/>Face detection & matching"]
end
S --> MS
D --> MS
F --> MS
SUB --> MS
F --> FV
SUB --> FV
MS --> VT
```

**Diagram sources**
- [session/route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [draft/route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [finalize/route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [submit/route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)

**Section sources**
- [session/route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [draft/route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [finalize/route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [submit/route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)

## Core Components
- Session lifecycle: creation, retrieval, expiration, completion, and failure.
- Draft storage: temporary photo/video uploads during verification preparation.
- Finalization: server-side identity verification using face recognition.
- Submission: direct upload and verification without draft persistence.
- Types and statuses: strongly typed session snapshots and allowed statuses.

Key responsibilities:
- Session endpoint validates gender selection, checks governance, persists gender, creates a session with a secure token, and optionally generates a QR code for the verification page.
- Draft endpoint manages per-session photo/video drafts, ensuring only active sessions accept updates.
- Finalize endpoint loads drafts, runs verification, clears drafts, and completes or fails the session accordingly.
- Submit endpoint performs verification against provided files and completes or fails the session.

**Section sources**
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:288-509](file://meetzo/src/shared/meetzo-store.mjs#L288-L509)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)

## Architecture Overview
The verification system integrates client-side face recognition with server-side session management and state transitions.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Session Route"
participant MS as "meetzo-store.mjs"
participant QR as "QR Generator"
participant D as "Draft Route"
participant V as "Verification Engine"
C->>S : POST /api/verification/session {uid, requestedGender, startedFrom}
S->>MS : getUserGovernancePatch(uid)
MS-->>S : governance
S->>MS : upsertUserProfilePatch(uid, {gender})
S->>MS : createVerificationSession({uid, requestedGender, startedFrom})
MS-->>S : session {id, token, expiresAt}
S->>QR : generate QR code (optional)
QR-->>S : qrCodeDataUrl or warning
S-->>C : {ok, session, pageUrl, qrCodeDataUrl, qrCodeWarning}
C->>D : POST /api/verification/draft {sessionId, token, kind=photo|video, file}
D->>MS : getVerificationSessionForToken(sessionId, token)
MS-->>D : session
D->>MS : saveVerificationDraftFile(sessionId, kind, file)
D-->>C : {ok, session, draft}
C->>F : POST /api/verification/finalize {sessionId, token, requestedGender}
F->>MS : getVerificationSessionForToken(...)
MS-->>F : session
F->>MS : loadVerificationDraftFiles(sessionId)
F->>V : verifyIdentityFiles(photo, video)
V-->>F : result
alt success
F->>MS : completeVerificationSession(...)
MS-->>F : {session, patch}
F-->>C : {ok, session, patch}
else failure
F->>MS : failVerificationSession(...)
MS-->>F : session
F-->>C : {error, session}
end
```

**Diagram sources**
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft/route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:288-509](file://meetzo/src/shared/meetzo-store.mjs#L288-L509)
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)

## Detailed Component Analysis

### GET/POST /api/verification/session
Purpose:
- Create a new verification session bound to a user ID and requested gender.
- Optionally generate a QR code pointing to the verification page with token query parameter.
- Retrieve session details via GET using either token or user-bound lookup.

Behavior highlights:
- Validates presence of uid and requestedGender from request body.
- Checks governance moderation status; blocks if banned or verification is suspended.
- Upserts user profile gender prior to session creation.
- Creates session with a secure token and 30-minute expiry.
- On success, returns session snapshot, page URL, optional QR code, and warnings.

Security and validation:
- Gender must be one of the allowed values.
- Missing uid or invalid gender yields 400.
- Governance checks yield 403 when blocked.

Session expiration:
- Expiry is enforced server-side; expired sessions are marked “expired” with a failure reason.

Example request/response (paths):
- Request: POST body fields include uid, requestedGender, startedFrom.
- Response: ok, session snapshot, pageUrl, optional qrCodeDataUrl, optional qrCodeWarning.

**Section sources**
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [meetzo-store.mjs:17-18](file://meetzo/src/shared/meetzo-store.mjs#L17-L18)
- [meetzo-store.mjs:288-317](file://meetzo/src/shared/meetzo-store.mjs#L288-L317)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)

### POST /api/verification/draft
Purpose:
- Save or clear draft photo/video files for an active verification session.
- Retrieve current draft readiness status.

Behavior highlights:
- Reads multipart/form-data to extract sessionId, token, kind, and file.
- Validates session existence and active status; rejects non-pending sessions.
- Supports three operations:
  - GET: returns session and draft readiness.
  - POST: saves a draft file (kind must be photo or video).
  - DELETE: clears all draft files for the session.

Validation and errors:
- Missing or invalid form payload yields 400.
- Session not found yields 404.
- Non-pending session yields 409.

Draft kinds:
- Only photo and video are accepted; others are rejected.

**Section sources**
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [meetzo-store.mjs:350-379](file://meetzo/src/shared/meetzo-store.mjs#L350-L379)

### POST /api/verification/finalize
Purpose:
- Complete a verification session by loading saved drafts, running identity verification, and updating session and profile state.

Behavior highlights:
- Validates sessionId and token; ensures requestedGender is allowed.
- Loads draft files; requires both photo and video.
- Invokes verification engine; on success:
  - Completes session and merges profile patch.
  - Returns session and profile patch.
- On failure:
  - Fails session with reason and confidence.
  - Returns error and session snapshot.

Error handling:
- Missing or invalid inputs: 400.
- Session not found: 404.
- Non-pending session: 409.
- Verification failures: 400 with error and session.
- Unexpected errors: 500 with error and failed session.

**Section sources**
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [meetzo-store.mjs:390-440](file://meetzo/src/shared/meetzo-store.mjs#L390-L440)

### POST /api/verification/submit
Purpose:
- Submit verification data directly without persisting drafts.

Behavior highlights:
- Validates multipart/form-data for sessionId, token, requestedGender, photo, and video.
- Ensures session is pending.
- Runs verification engine; on success:
  - Completes session and merges profile patch.
  - Returns session and profile patch.
- On failure:
  - Fails session with reason and confidence.
  - Returns error and session snapshot.

Error handling:
- Missing or invalid inputs: 400.
- Session not found: 404.
- Non-pending session: 409.
- Verification failures: 400 with error and session.
- Unexpected errors: 500 with error and failed session.

**Section sources**
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [meetzo-store.mjs:390-440](file://meetzo/src/shared/meetzo-store.mjs#L390-L440)

### Session State Transitions
Allowed statuses and transitions:
- pending → verified or failed or expired or cancelled.
- verified: terminal.
- failed: terminal.
- expired: terminal.
- cancelled: terminal.

Server-enforced expiration:
- Pending sessions older than 30 minutes are marked expired with a failure reason and completion timestamp.

```mermaid
stateDiagram-v2
[*] --> pending
pending --> verified : "success"
pending --> failed : "failure"
pending --> expired : "30 min timeout"
pending --> cancelled : "manual"
verified --> [*]
failed --> [*]
expired --> [*]
cancelled --> [*]
```

**Diagram sources**
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)

**Section sources**
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)

### Request/Response Schemas

- POST /api/verification/session
  - Request body:
    - uid: string (required)
    - requestedGender: "woman" | "man" | "non_binary" | "prefer_not_to_say" (required)
    - startedFrom: string (optional, defaults to "account")
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot
    - pageUrl: string
    - qrCodeDataUrl: string | null
    - qrCodeWarning: string | null

- GET /api/verification/session
  - Query params:
    - sessionId: string (required)
    - uid: string (optional)
    - token: string (optional)
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot

- GET /api/verification/draft
  - Query params:
    - sessionId: string (required)
    - token: string (required)
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot
    - draft: { photoReady: boolean, videoReady: boolean }

- POST /api/verification/draft
  - Form fields:
    - sessionId: string (required)
    - token: string (required)
    - kind: "photo" | "video" (required)
    - file: File (required)
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot
    - draft: { photoReady: boolean, videoReady: boolean }

- DELETE /api/verification/draft
  - Query params:
    - sessionId: string (required)
    - token: string (required)
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot
    - draft: { photoReady: false, videoReady: false }

- POST /api/verification/finalize
  - Request body:
    - sessionId: string (required)
    - token: string (required)
    - requestedGender: "woman" | "man" | "non_binary" | "prefer_not_to_say" (required)
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot
    - patch: ProfilePatch (on success)

- POST /api/verification/submit
  - Form fields:
    - sessionId: string (required)
    - token: string (required)
    - requestedGender: "woman" | "man" | "non_binary" | "prefer_not_to_say" (required)
    - photo: File (required)
    - video: File (required)
  - Response:
    - ok: boolean
    - session: VerificationSessionSnapshot
    - patch: ProfilePatch (on success)

Notes:
- VerificationSessionSnapshot fields include id, uid, token (when applicable), requestedGender, status, timestamps, expiry, and verification metadata.
- ProfilePatch fields include verification-related flags and metadata merged into the user profile upon successful completion.

**Section sources**
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)

### Integration Patterns with Face Recognition
- Client-side verification pipeline:
  - Loads face-api.js models and extracts descriptors from uploaded photo and sampled frames from the live video.
  - Computes distances and determines a match threshold.
- Server-side verification pipeline:
  - Receives photo and video blobs, computes descriptors, and compares distances.
  - Returns success/failure with bestDistance and matchedFrames count.

```mermaid
flowchart TD
Start(["Upload Photo + Live Video"]) --> LoadModels["Load face-api.js models"]
LoadModels --> DetectPhoto["Detect face in photo"]
DetectPhoto --> ExtractPhotoDesc["Extract descriptor"]
ExtractPhotoDesc --> RecordFrames["Sample frames from video"]
RecordFrames --> DetectFrames["Detect faces in frames"]
DetectFrames --> ExtractFrameDesc["Extract descriptors"]
ExtractFrameDesc --> Compare["Compute distances"]
Compare --> Threshold{"Match threshold met?"}
Threshold --> |Yes| Success["Verification success"]
Threshold --> |No| Failure["Verification failure"]
Success --> End(["Return result"])
Failure --> End
```

**Diagram sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)

**Section sources**
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)

### Security Considerations
- Secure token binding: All sensitive operations require a valid sessionId and token.
- Governance checks: Sessions are blocked if the account is banned or verification is suspended.
- Session lifetime: Sessions expire after 30 minutes; expired sessions cannot be finalized or submitted.
- Gender validation: Gender must be one of the allowed values; otherwise rejected.
- Draft isolation: Drafts are associated with a session ID and validated before finalization.

**Section sources**
- [session/route.ts:42-64](file://meetzo/src/app/api/verification/session/route.ts#L42-L64)
- [draft/route.ts:51-67](file://meetzo/src/app/api/verification/draft/route.ts#L51-L67)
- [finalize/route.ts:26-52](file://meetzo/src/app/api/verification/finalize/route.ts#L26-L52)
- [submit/route.ts:27-60](file://meetzo/src/app/api/verification/submit/route.ts#L27-L60)
- [meetzo-store.mjs:17-18](file://meetzo/src/shared/meetzo-store.mjs#L17-L18)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)

### Session Timeout Policies
- Session lifetime: 30 minutes from creation.
- Expiration enforcement: Pending sessions are checked for expiry; expired sessions are marked with failure reason and completion timestamp.

**Section sources**
- [meetzo-store.mjs:17-18](file://meetzo/src/shared/meetzo-store.mjs#L17-L18)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)

### Retry Mechanisms
- Draft endpoint supports clearing and resubmitting files for the same session while it remains pending.
- Finalize requires both photo and video; resubmitting missing files via draft endpoint before finalization is recommended.
- Submission endpoint can be retried until the session becomes non-pending or expires.

**Section sources**
- [draft/route.ts:78-97](file://meetzo/src/app/api/verification/draft/route.ts#L78-L97)
- [finalize/route.ts:54-62](file://meetzo/src/app/api/verification/finalize/route.ts#L54-L62)
- [submit/route.ts:49-60](file://meetzo/src/app/api/verification/submit/route.ts#L49-L60)

## Dependency Analysis
The verification endpoints depend on shared session management and governance utilities. The face recognition logic is split between client and server.

```mermaid
graph LR
A["session/route.ts"] --> B["meetzo-store.mjs"]
C["draft/route.ts"] --> B
D["finalize/route.ts"] --> B
E["submit/route.ts"] --> B
D --> F["face-verification.ts"]
E --> F
B --> G["verification.ts"]
```

**Diagram sources**
- [session/route.ts:1-12](file://meetzo/src/app/api/verification/session/route.ts#L1-L12)
- [draft/route.ts:1-8](file://meetzo/src/app/api/verification/draft/route.ts#L1-L8)
- [finalize/route.ts:1-12](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L12)
- [submit/route.ts:1-8](file://meetzo/src/app/api/verification/submit/route.ts#L1-L8)
- [meetzo-store.mjs:1-12](file://meetzo/src/shared/meetzo-store.mjs#L1-L12)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)
- [face-verification.ts:1-1](file://meetzo/src/lib/face-verification.ts#L1-L1)

**Section sources**
- [session/route.ts:1-12](file://meetzo/src/app/api/verification/session/route.ts#L1-L12)
- [draft/route.ts:1-8](file://meetzo/src/app/api/verification/draft/route.ts#L1-L8)
- [finalize/route.ts:1-12](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L12)
- [submit/route.ts:1-8](file://meetzo/src/app/api/verification/submit/route.ts#L1-L8)
- [meetzo-store.mjs:1-12](file://meetzo/src/shared/meetzo-store.mjs#L1-L12)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)
- [face-verification.ts:1-1](file://meetzo/src/lib/face-verification.ts#L1-L1)

## Performance Considerations
- Session creation and retrieval are lightweight; QR generation is optional and may fail gracefully.
- Draft storage and verification involve file I/O and face recognition; avoid unnecessary retries.
- Verification thresholds and frame sampling impact latency; tune parameters carefully.
- Use the draft endpoint to stage files incrementally to reduce finalization attempts.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 400 Bad Request:
  - Missing uid or invalid gender in session creation.
  - Missing form fields or invalid gender in draft/submit/finalize.
- 403 Forbidden:
  - Account is banned or verification is suspended.
- 404 Not Found:
  - Session not found for the given sessionId/token combination.
- 409 Conflict:
  - Session is not pending (already verified, failed, expired, or cancelled).
- 500 Internal Server Error:
  - Unexpected failure during finalization; session is failed and reason is returned.

Operational tips:
- Ensure the session is pending before attempting finalization or submission.
- Verify that both photo and video are present for finalization.
- Confirm that the secure token matches the session ID.

**Section sources**
- [session/route.ts:42-64](file://meetzo/src/app/api/verification/session/route.ts#L42-L64)
- [draft/route.ts:51-67](file://meetzo/src/app/api/verification/draft/route.ts#L51-L67)
- [finalize/route.ts:37-52](file://meetzo/src/app/api/verification/finalize/route.ts#L37-L52)
- [submit/route.ts:45-60](file://meetzo/src/app/api/verification/submit/route.ts#L45-L60)

## Conclusion
Meetzo’s identity verification API provides a robust, secure, and extensible framework for managing verification sessions. It supports flexible workflows via draft staging and direct submission, enforces governance and session policies, and integrates a reliable face recognition pipeline. By following the documented endpoints, schemas, and operational guidelines, integrators can build resilient verification experiences with clear error handling and predictable state transitions.