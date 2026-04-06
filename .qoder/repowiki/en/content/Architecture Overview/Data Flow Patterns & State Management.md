# Data Flow Patterns & State Management

<cite>
**Referenced Files in This Document**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [page.tsx](file://meetzo/src/app/page.tsx)
- [session route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [submit route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [finalize route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [draft route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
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
This document explains the data flow patterns and state management architecture in Meetzo. It focuses on centralized state via React Context Providers, user profiles and verification states, governance data flow, real-time synchronization patterns, event-driven workflows for verification sessions, and state consistency mechanisms across distributed components. It also covers caching strategies, persistence patterns, error handling, rollback semantics, and data integrity guarantees.

## Project Structure
Meetzo’s frontend is a Next.js application with a strict separation of concerns:
- Frontend providers and UI components manage user session and profile state.
- API routes orchestrate verification workflows and governance updates.
- Shared stores encapsulate persistent state for verification sessions and governance.
- Server-side verification engine performs media comparisons and returns outcomes.

```mermaid
graph TB
subgraph "Frontend"
L["Root Layout<br/>AuthProvider"]
AP["Auth Provider<br/>Context"]
VR["Verification Runner<br/>UI"]
VJ["Verification Journey<br/>UI"]
end
subgraph "API Layer"
SAPI["Session API"]
DAPI["Draft API"]
FAPI["Finalize API"]
SUBAPI["Submit API"]
end
subgraph "Shared State"
STORE["Meetzo Store<br/>Persistent JSON"]
GOV["Governance Utils"]
end
subgraph "Server-Side"
VERENG["Verification Engine"]
end
L --> AP
AP --> VR
AP --> VJ
VR --> SAPI
VJ --> DAPI
SAPI --> STORE
DAPI --> STORE
FAPI --> STORE
SUBAPI --> STORE
SAPI --> GOV
DAPI --> GOV
FAPI --> VERENG
SUBAPI --> VERENG
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-797](file://meetzo/src/components/verification-journey.tsx#L248-L797)
- [session route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)

## Core Components
- Authentication and Profile Provider: Centralizes user session, profile hydration, and profile updates across Firebase and server state.
- Verification Runner and Journey: Drive the verification workflow with progressive steps, media capture, and submission.
- Verification APIs: Manage session creation, draft storage, finalization, and submission.
- Shared Store: Persistent JSON store for users, profiles, verification sessions, orders, payments, and reports.
- Governance Utilities: Normalize and compute moderation and plan states.

Key responsibilities:
- Auth Provider reads and normalizes profile data from Firestore and server state, merges local changes, persists to server and Firestore, and exposes a reactive context.
- Verification components coordinate with API routes to manage session lifecycle and media drafts.
- Shared store ensures atomic updates and cache coherency for verification and governance data.
- Governance utilities enforce thresholds and derive derived permissions.

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-797](file://meetzo/src/components/verification-journey.tsx#L248-L797)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)

## Architecture Overview
The system follows a layered pattern:
- UI layer: React components using Context for state.
- API layer: Next.js routes handling verification workflows.
- Shared state layer: Local JSON store with cache TTL and serialized mutations.
- Server verification: Optional cloud provider or local media similarity.
- Governance layer: Threshold-based moderation and plan state computation.

```mermaid
sequenceDiagram
participant U as "User"
participant R as "Verification Runner"
participant API as "Verification API"
participant ST as "Meetzo Store"
participant ENG as "Verification Engine"
U->>R : "Open verification link"
R->>API : "GET /verification/session?sessionId&token"
API->>ST : "Read session by token"
ST-->>API : "Session snapshot"
API-->>R : "Session + pageUrl"
U->>R : "Upload photo + record clip"
R->>API : "POST /verification/submit"
API->>ENG : "Verify photo + video"
ENG-->>API : "Result {success, distance}"
API->>ST : "Complete/Fail session + update profile"
ST-->>API : "Updated session + profile patch"
API-->>R : "{session, patch}"
R-->>U : "Show result"
```

**Diagram sources**
- [verification-runner.tsx:228-244](file://meetzo/src/components/verification-runner.tsx#L228-L244)
- [session route.ts:109-130](file://meetzo/src/app/api/verification/session/route.ts#L109-L130)
- [submit route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

## Detailed Component Analysis

### Authentication and Profile State (React Context Provider)
- Reads user from Firebase Auth and hydrates profile from Firestore and server state.
- Merges local changes, persists to server and Firestore, and exposes loading, user, and profile state.
- Uses timeouts and abort signals to guard network operations.

```mermaid
sequenceDiagram
participant UI as "UI Component"
participant AP as "Auth Provider"
participant FB as "Firebase Auth/Firestore"
participant SRV as "Server State API"
UI->>AP : "useAppAuth()"
AP->>FB : "onAuthStateChanged"
FB-->>AP : "User"
AP->>FB : "getDoc(userDoc)"
AP->>SRV : "GET /api/account/state?uid"
SRV-->>AP : "Patch"
AP-->>UI : "{user, profile, loading}"
UI->>AP : "updateUserProfile(changes)"
AP->>SRV : "POST /api/account/profile"
AP->>FB : "setDoc(userDoc, merged)"
FB-->>AP : "OK"
AP-->>UI : "Updated profile"
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)

### Verification Session Lifecycle and State Machine
Verification sessions follow a deterministic state machine:
- States: pending → verified | failed | expired | cancelled.
- Transitions: created → pending; upon submission/finalization → verified or failed; expiration sets status to expired.

```mermaid
stateDiagram-v2
[*] --> Pending
Pending --> Verified : "Success"
Pending --> Failed : "Failure"
Pending --> Expired : "Exceeded TTL"
Pending --> Cancelled : "Explicit cancel"
Verified --> [*]
Failed --> [*]
Expired --> [*]
Cancelled --> [*]
```

**Diagram sources**
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

### Event-Driven Data Flow for Verification Workflows
- Progressive journey: Photo → Clip → Result.
- Draft API stores media per session; Finalize API compares media and transitions session state.
- Submit API validates inputs, invokes verification engine, and writes outcomes atomically.

```mermaid
sequenceDiagram
participant U as "User"
participant VJ as "Verification Journey"
participant DAPI as "Draft API"
participant FAPI as "Finalize API"
participant ST as "Meetzo Store"
participant ENG as "Verification Engine"
U->>VJ : "Open step"
VJ->>DAPI : "POST draft (photo/clip)"
DAPI->>ST : "Save draft file"
ST-->>DAPI : "Draft status"
DAPI-->>VJ : "Draft status"
U->>VJ : "Proceed to Result"
VJ->>FAPI : "POST finalize"
FAPI->>ST : "Load draft files"
FAPI->>ENG : "Compare photo + frames"
ENG-->>FAPI : "Result"
FAPI->>ST : "Complete/Fail session + profile"
ST-->>FAPI : "Updated session + patch"
FAPI-->>VJ : "{session, patch}"
```

**Diagram sources**
- [verification-journey.tsx:440-465](file://meetzo/src/components/verification-journey.tsx#L440-L465)
- [draft route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [finalize route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

**Section sources**
- [verification-journey.tsx:440-465](file://meetzo/src/components/verification-journey.tsx#L440-L465)
- [draft route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [finalize route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

### Real-Time State Synchronization Patterns
- Socket client is configured to auto-connect with retries and polling fallback.
- Environment-aware URL resolution for local development and production hosting.
- Real-time events can be integrated at the socket layer; current codebase demonstrates connection setup and transport configuration.

```mermaid
flowchart TD
Start(["Resolve Socket URL"]) --> EnvCheck{"Env Host?"}
EnvCheck --> |localhost/127.0.0.1| Local["Use localhost URL"]
EnvCheck --> |.onrender.com| Render["Use Render URL"]
EnvCheck --> |other| Configured["Use NEXT_PUBLIC_SOCKET_URL or Render URL"]
Local --> Connect["io(url, options)"]
Render --> Connect
Configured --> Connect
Connect --> Auto["autoConnect=false"]
Connect --> Transports["transports=['websocket','polling']"]
Connect --> Retry["reconnection with delays"]
```

**Diagram sources**
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)

**Section sources**
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)

### Governance Data Flow and Moderation Workflows
- Normalizes governance state and computes derived capabilities (e.g., gender filters, special reports).
- Applies moderation thresholds based on distinct identity reports; updates moderation status and related timestamps.
- Builds activated plan state from order metadata and derives public patches for clients.

```mermaid
flowchart TD
A["Incoming Report"] --> B["Normalize Governance State"]
B --> C{"Distinct Identity Reports >= threshold?"}
C --> |>= ban| D["Set 'banned' + summary + strike count++"]
C --> |>= suspend| E["Set 'verification_suspended' + summary + strike count++"]
C --> |< suspend| F["No change"]
D --> G["Derive canUse* flags"]
E --> G
F --> G
G --> H["Return nextState + action"]
```

**Diagram sources**
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Caching Strategies, Persistence, and Consistency
- Local JSON store with in-memory cache and TTL to reduce disk I/O.
- Write queue enforces atomicity: operations are serialized to avoid race conditions.
- Profile normalization and verification session normalization ensure consistent shapes across the system.
- Server-side verification engine supports external provider or local similarity checks.

```mermaid
flowchart TD
Read["readStore({ fresh })"] --> CacheCheck{"Cache stale?"}
CacheCheck --> |No| Clone["Clone cached store"]
CacheCheck --> |Yes| Load["Load from .meetzo-governance.json"]
Load --> Normalize["Normalize store fields"]
Normalize --> Cache["Update cache + timestamp"]
Clone --> Return["Return store"]
Mutate["withStore(mutator)"] --> Queue["Serialize via writeQueue"]
Queue --> FreshRead["readStore({ fresh: true })"]
FreshRead --> Apply["Apply mutator -> nextStore"]
Apply --> Persist["writeStore(nextStore)"]
Persist --> Done["Resolve operation"]
```

**Diagram sources**
- [meetzo-store.mjs:200-254](file://meetzo/src/shared/meetzo-store.mjs#L200-L254)

**Section sources**
- [meetzo-store.mjs:200-254](file://meetzo/src/shared/meetzo-store.mjs#L200-L254)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

## Dependency Analysis
- UI depends on Auth Provider for user and profile state.
- Verification components depend on API routes for session management and media handling.
- API routes depend on shared store for atomic updates and governance utilities for moderation computations.
- Verification engine is decoupled and can be externalized or replaced.

```mermaid
graph LR
UI["UI Components"] --> AP["Auth Provider"]
AP --> FS["Firebase/Firestore"]
AP --> SRVAPI["Server State API"]
VR["Verification Runner"] --> SAPI["Session API"]
VJ["Verification Journey"] --> DAPI["Draft API"]
SAPI --> STORE["Meetzo Store"]
DAPI --> STORE
FAPI["Finalize API"] --> STORE
SUBAPI["Submit API"] --> STORE
FAPI --> VERENG["Verification Engine"]
SUBAPI --> VERENG
STORE --> GOV["Governance Utils"]
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-797](file://meetzo/src/components/verification-journey.tsx#L248-L797)
- [session route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-797](file://meetzo/src/components/verification-journey.tsx#L248-L797)
- [session route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

## Performance Considerations
- Use cache TTL to minimize disk reads for governance and profile data.
- Serialize writes via the store’s write queue to avoid contention and redundant writes.
- Normalize and validate inputs early in API routes to fail fast and reduce downstream work.
- Prefer external verification provider when available; fall back to local similarity checks with appropriate timeouts.
- Limit media sizes and optimize uploads to reduce latency and server load.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Session not found or expired: Verify token and session ID; check expiration logic and ensure clients refresh state.
- Verification failures: Inspect media constraints and engine logs; confirm provider availability and timeouts.
- Profile persistence errors: Validate network timeouts and abort signals; ensure server and Firestore writes succeed.
- Moderation blocks: Check governance thresholds and derived flags; review report counts and summaries.

**Section sources**
- [session route.ts:118-130](file://meetzo/src/app/api/verification/session/route.ts#L118-L130)
- [submit route.ts:49-60](file://meetzo/src/app/api/verification/submit/route.ts#L49-L60)
- [finalize route.ts:41-52](file://meetzo/src/app/api/verification/finalize/route.ts#L41-L52)
- [auth-provider.tsx:72-98](file://meetzo/src/components/auth-provider.tsx#L72-L98)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Conclusion
Meetzo’s state management combines React Context for UI state, a robust shared store for persistent verification and governance data, and event-driven verification workflows orchestrated by API routes. The system emphasizes atomic updates, cache-aware reads, and clear state machines for verification sessions. Real-time synchronization is prepared via a configurable socket client, and moderation workflows ensure data integrity and consistency across distributed components.