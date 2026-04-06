# Verification Session Management

<cite>
**Referenced Files in This Document**
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [verification-draft-store.ts](file://meetzo/src/lib/server/verification-draft-store.ts)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [layout.tsx](file://meetzo/src/app/verify/[sessionId]/layout.tsx)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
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
This document describes the verification session management system used to orchestrate identity verification workflows. It covers the session lifecycle from creation to expiration, backend API implementation, session data structures, polling and refresh mechanisms, offline recovery, security controls, and integration with the frontend verification studio and runner. It also provides best practices, error handling guidance, and troubleshooting steps for common issues.

## Project Structure
The verification system spans frontend components, backend API routes, a local in-memory store with disk persistence, and server-side verification utilities:
- Frontend
  - Identity Verification Studio: manages session creation, polling, and UI state
  - Verification Runner: handles media capture/upload, submission, and status updates
- Backend
  - Session API: creates and retrieves sessions, validates requests, and enforces governance
  - Submission API: processes uploaded media and triggers verification
  - Finalization API: performs backend review and updates state
  - Store: persists sessions and profiles locally
  - Verification Engine: performs face verification via external provider or local similarity checks
  - Draft Store: manages temporary media files during verification

```mermaid
graph TB
subgraph "Frontend"
Studio["IdentityVerificationStudio<br/>Session creation & polling"]
Runner["VerificationRunner<br/>Media capture & submission"]
Layout["VerificationLayout<br/>Page shell"]
end
subgraph "Backend"
SessionAPI["/api/verification/session<br/>POST/GET"]
SubmitAPI["/api/verification/submit<br/>POST"]
FinalizeAPI["/api/verification/finalize<br/>POST"]
Store["meetzo-store.mjs<br/>Session & profile store"]
Draft["verification-draft-store.ts<br/>Temp media files"]
Engine["verification-engine.ts<br/>Verification engine"]
end
Studio --> |"Fetch/Poll"| SessionAPI
Studio --> |"Create session"| SessionAPI
Runner --> |"Load session"| SessionAPI
Runner --> |"Submit files"| SubmitAPI
SubmitAPI --> |"Verify"| Engine
SubmitAPI --> |"Update state"| Store
FinalizeAPI --> |"Backend review"| Engine
FinalizeAPI --> |"Update state"| Store
Store --> |"Read/write"| Draft
Layout --> Runner
```

**Diagram sources**
- [identity-verification-studio.tsx:154-182](file://meetzo/src/components/identity-verification-studio.tsx#L154-L182)
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:287-379](file://meetzo/src/shared/meetzo-store.mjs#L287-L379)
- [verification-draft-store.ts:94-115](file://meetzo/src/lib/server/verification-draft-store.ts#L94-L115)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [layout.tsx:14-49](file://meetzo/src/app/verify/[sessionId]/layout.tsx#L14-L49)

**Section sources**
- [route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [identity-verification-studio.tsx:64-182](file://meetzo/src/components/identity-verification-studio.tsx#L64-L182)
- [verification-runner.tsx:164-248](file://meetzo/src/components/verification-runner.tsx#L164-L248)
- [meetzo-store.mjs:17-188](file://meetzo/src/shared/meetzo-store.mjs#L17-L188)

## Core Components
- Session API: Creates secure sessions with unique identifiers and tokens, validates governance, and returns a page URL and optional QR code
- Session Store: Normalizes, persists, and refreshes sessions; enforces expiration and updates status
- Verification Runner: Loads session by token, captures/loads media, submits to backend, and displays results
- Verification Engine: Validates media constraints and performs verification via external provider or local similarity
- Draft Store: Manages temporary photo/video files for verification
- Governance Controls: Prevents session creation for blocked or suspended accounts

**Section sources**
- [route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [verification-runner.tsx:164-248](file://meetzo/src/components/verification-runner.tsx#L164-L248)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [verification-draft-store.ts:94-115](file://meetzo/src/lib/server/verification-draft-store.ts#L94-L115)

## Architecture Overview
The system uses a token-authenticated private session model:
- Creation: POST to session API generates a session with a unique id and token, sets an expiration, and returns a page URL
- Access: GET retrieves session by either uid+sessionId or sessionId+token
- Runner: Uses token to load session and submit media
- Verification: Backend verifies media and updates session and profile state
- Persistence: Local JSON store with TTL caching and atomic writes

```mermaid
sequenceDiagram
participant Client as "Client Browser"
participant Studio as "IdentityVerificationStudio"
participant API as "Session API"
participant Store as "Session Store"
participant Runner as "VerificationRunner"
participant Submit as "Submission API"
participant Engine as "Verification Engine"
Client->>Studio : "Open studio"
Studio->>API : "POST /api/verification/session {uid, gender}"
API->>Store : "createVerificationSession()"
Store-->>API : "{id, token, expiresAt}"
API-->>Studio : "{session, pageUrl, qrCode}"
Studio->>Runner : "Open pageUrl"
Runner->>API : "GET /api/verification/session {sessionId, token}"
API->>Store : "getVerificationSessionForToken()"
Store-->>API : "Session snapshot"
API-->>Runner : "{session}"
Runner->>Submit : "POST /api/verification/submit {sessionId, token, photo, video}"
Submit->>Engine : "verifyIdentityFiles()"
Engine-->>Submit : "Result {success, distance, avatar}"
Submit->>Store : "completeVerificationSession()/failVerificationSession()"
Store-->>Submit : "Updated session + profile patch"
Submit-->>Runner : "{session, patch}"
Runner-->>Client : "Show result"
```

**Diagram sources**
- [route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [meetzo-store.mjs:287-379](file://meetzo/src/shared/meetzo-store.mjs#L287-L379)
- [verification-runner.tsx:228-247](file://meetzo/src/components/verification-runner.tsx#L228-L247)
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

## Detailed Component Analysis

### Session Lifecycle and Data Model
- Creation
  - Request validated: uid present, gender allowed
  - Governance checked: moderation status must be clear
  - Session persisted with id, token, status pending, and expiration
  - Page URL constructed with token; optional QR code generated
- Retrieval
  - GET supports two modes: uid+sessionId or sessionId+token
  - Store ensures freshness and applies expiration if needed
- Expiration
  - Sessions older than lifetime are marked expired with failure reason and completed timestamp
- Status Updates
  - On successful verification: status verified, avatar locked, profile updated
  - On failure: status failed, failure reason recorded

```mermaid
flowchart TD
Start([Session Created]) --> Pending["Status: pending<br/>ExpiresAt set"]
Pending --> Active{"Active & Not Expired?"}
Active --> |Yes| Poll["Client polls status"]
Active --> |No| Expire["Mark expired<br/>Failure reason set"]
Poll --> Update["Store refreshes if needed"]
Update --> Pending
Pending --> Verified{"Verification Result?"}
Verified --> |Success| Complete["Status verified<br/>Profile updated<br/>Avatar locked"]
Verified --> |Failure| Fail["Status failed<br/>Failure reason set"]
Expire --> End([End])
Complete --> End
Fail --> End
```

**Diagram sources**
- [meetzo-store.mjs:17-188](file://meetzo/src/shared/meetzo-store.mjs#L17-L188)
- [meetzo-store.mjs:287-379](file://meetzo/src/shared/meetzo-store.mjs#L287-L379)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

### Backend API Implementation
- Session Creation (POST)
  - Validates uid and gender
  - Checks governance (clear)
  - Upserts profile gender
  - Creates session with token and expiration
  - Returns session, pageUrl, optional QR code
- Session Retrieval (GET)
  - Supports token or uid+sessionId
  - Returns session snapshot or 404

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "Session API"
participant Store as "Session Store"
participant QR as "QR Generator"
Client->>API : "POST {uid, requestedGender, startedFrom}"
API->>Store : "getUserGovernancePatch(uid)"
Store-->>API : "Governance status"
API->>Store : "upsertUserProfilePatch(uid, gender)"
API->>Store : "createVerificationSession()"
Store-->>API : "{id, token, expiresAt}"
API->>QR : "Generate QR (optional)"
API-->>Client : "{session, pageUrl, qrCodeDataUrl}"
```

**Diagram sources**
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [meetzo-store.mjs:287-317](file://meetzo/src/shared/meetzo-store.mjs#L287-L317)

**Section sources**
- [route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [meetzo-store.mjs:287-317](file://meetzo/src/shared/meetzo-store.mjs#L287-L317)

### Session Polling Mechanism and Automatic Refresh
- Studio polls every 3 seconds when session status is pending and the document is visible
- Fetches session by sessionId and uid
- Updates local state and triggers profile refresh upon completion
- Uses cache-control no-store to bypass caches

```mermaid
sequenceDiagram
participant Studio as "IdentityVerificationStudio"
participant API as "Session API"
loop Every 3 seconds
Studio->>API : "GET /api/verification/session?sessionId=&uid="
API-->>Studio : "{session}"
Studio->>Studio : "Update state"
end
```

**Diagram sources**
- [identity-verification-studio.tsx:154-182](file://meetzo/src/components/identity-verification-studio.tsx#L154-L182)

**Section sources**
- [identity-verification-studio.tsx:154-182](file://meetzo/src/components/identity-verification-studio.tsx#L154-L182)

### Offline Session Recovery
- Studio persists session state to localStorage keyed by uid
- On mount, reads cached session, pageUrl, and QR code
- Clears cache when no session data remains
- Runner loads session via token from URL params

```mermaid
flowchart TD
Load["Mount Studio"] --> ReadCache["Read localStorage by uid"]
ReadCache --> HasData{"Has cached session?"}
HasData --> |Yes| Apply["Apply session/pageUrl/qr to state"]
HasData --> |No| Idle["No cached data"]
Apply --> Run["Run polling"]
Idle --> Run
Run --> Persist["Write to localStorage on change"]
Persist --> End([Idle until next mount])
```

**Diagram sources**
- [identity-verification-studio.tsx:97-139](file://meetzo/src/components/identity-verification-studio.tsx#L97-L139)
- [verification-runner.tsx:164-248](file://meetzo/src/components/verification-runner.tsx#L164-L248)

**Section sources**
- [identity-verification-studio.tsx:97-139](file://meetzo/src/components/identity-verification-studio.tsx#L97-L139)
- [verification-runner.tsx:164-248](file://meetzo/src/components/verification-runner.tsx#L164-L248)

### Session Security and Access Controls
- Token-based access: GET by token or uid+sessionId
- Governance checks prevent blocked/suspended users from starting sessions
- Session expiration prevents reuse after lifetime elapses
- Submission validates media types and sizes and rejects invalid payloads
- Verification uses external provider if configured, otherwise local similarity checks

```mermaid
flowchart TD
Start([Request]) --> Validate["Validate uid/gender/token"]
Validate --> |Invalid| Reject["400/403"]
Validate --> |Valid| CheckGov["Check governance status"]
CheckGov --> |Blocked/Suspended| Reject
CheckGov --> |Clear| Proceed["Proceed"]
Proceed --> VerifyMedia["Verify media constraints"]
VerifyMedia --> |Invalid| Reject
VerifyMedia --> |Valid| Verify["External or local verification"]
Verify --> Update["Update session & profile"]
Update --> Done([Done])
```

**Diagram sources**
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

**Section sources**
- [route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

### Frontend Integration: Studio and Runner
- Studio
  - Saves gender, creates secure session, copies/open links, polls status, clears workspace
  - Integrates QR code generation and localStorage caching
- Runner
  - Loads session by token, captures/records video, uploads photo and clip
  - Submits to backend and displays results; stops camera and cleans up resources

```mermaid
sequenceDiagram
participant Studio as "Studio"
participant Runner as "Runner"
participant API as "Session API"
participant Submit as "Submit API"
Studio->>API : "POST create session"
API-->>Studio : "pageUrl, token"
Studio->>Runner : "Open pageUrl"
Runner->>API : "GET load session by token"
Runner->>Submit : "POST submit {photo, video}"
Submit-->>Runner : "{session, patch}"
Runner-->>Studio : "Status updated"
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [verification-runner.tsx:228-247](file://meetzo/src/components/verification-runner.tsx#L228-L247)
- [route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)

**Section sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [verification-runner.tsx:228-247](file://meetzo/src/components/verification-runner.tsx#L228-L247)

## Dependency Analysis
- Types define session snapshots and statuses
- Store encapsulates normalization, persistence, and expiration logic
- Engine and Draft Store handle media processing and temporary files
- Socket library configures real-time connectivity (not used in session lifecycle in the examined files)

```mermaid
graph LR
Types["verification.ts"] --> Store["meetzo-store.mjs"]
Types --> Runner["verification-runner.tsx"]
Studio["identity-verification-studio.tsx"] --> Types
Studio --> Store
Runner --> Types
Runner --> Engine["verification-engine.ts"]
Engine --> Draft["verification-draft-store.ts"]
Store --> Draft
Socket["socket.ts"] -.-> Studio
```

**Diagram sources**
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [verification-runner.tsx:164-248](file://meetzo/src/components/verification-runner.tsx#L164-L248)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [verification-draft-store.ts:94-115](file://meetzo/src/lib/server/verification-draft-store.ts#L94-L115)
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)

**Section sources**
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [verification-runner.tsx:164-248](file://meetzo/src/components/verification-runner.tsx#L164-L248)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [verification-draft-store.ts:94-115](file://meetzo/src/lib/server/verification-draft-store.ts#L94-L115)
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)

## Performance Considerations
- Polling interval: 3 seconds balances responsiveness with server load
- Cache-control no-store avoids stale session data during polling
- Media constraints: enforce file size limits and acceptable types to reduce processing overhead
- Temporary files: drafts are cleaned up after verification to avoid disk accumulation
- Verification engine: uses external provider when configured to offload CPU-intensive tasks

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Session not found
  - Ensure correct sessionId and token combination
  - Confirm session has not expired
- Governance blocked
  - Blocked or suspended accounts cannot create sessions
- Connection timeouts
  - Studio and Runner enforce request timeouts; retry after a delay
- Session conflicts
  - Use token-based retrieval to avoid cross-user access
- Data synchronization issues
  - Polling updates status; ensure document visibility conditions are met
- Media errors
  - Verify file types and sizes; use supported formats and sizes per engine constraints

**Section sources**
- [route.ts:114-129](file://meetzo/src/app/api/verification/session/route.ts#L114-L129)
- [route.ts:26-51](file://meetzo/src/app/api/verification/submit/route.ts#L26-L51)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [identity-verification-studio.tsx:390-399](file://meetzo/src/components/identity-verification-studio.tsx#L390-L399)
- [verification-runner.tsx:589-598](file://meetzo/src/components/verification-runner.tsx#L589-L598)

## Conclusion
The verification session management system provides a secure, poll-driven workflow with token-based access, governance enforcement, and robust media handling. Its modular design separates concerns between frontend UX, backend APIs, and server-side verification, enabling reliable identity verification with clear state transitions and strong safeguards against misuse.