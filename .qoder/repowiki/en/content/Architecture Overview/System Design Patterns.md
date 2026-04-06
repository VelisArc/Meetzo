# System Design Patterns

<cite>
**Referenced Files in This Document**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [face-verification.ts](file://meetzo/src/lib/face-verification.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [server/index.js](file://meetzo/server/index.js)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [verification/session/route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [verification/submit/route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [account/state/route.ts](file://meetzo/src/app/api/account/state/route.ts)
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
This document analyzes the system design patterns implemented across the Meetzo platform. It focuses on:
- Provider Pattern for state management across authentication, verification, and real-time components
- Factory Pattern for dynamic component creation
- Observer Pattern for real-time updates
- Strategy Pattern for verification methods and matching algorithms
- Repository Pattern for data persistence
- Singleton Pattern for shared services like governance and socket connections

The goal is to explain how these patterns improve modularity, maintainability, and extensibility, along with their selection rationale, trade-offs, and performance implications.

## Project Structure
The platform is a Next.js application with a dedicated server module for real-time matchmaking and a shared data layer for governance and persistence. Key areas:
- Frontend React components and providers
- Shared governance and store modules
- Real-time server with Socket.IO
- API routes for verification and account state
- Utility libraries for Firebase and face verification

```mermaid
graph TB
subgraph "Client"
AP["Auth Provider<br/>auth-provider.tsx"]
IVS["Verification Studio<br/>identity-verification-studio.tsx"]
VR["Verification Runner<br/>verification-runner.tsx"]
FV["Face Verification Utils<br/>face-verification.ts"]
FB["Firebase Config<br/>firebase.ts"]
SK["Socket Client<br/>socket.ts"]
end
subgraph "Shared"
MG["Governance Module<br/>meetzo-governance.mjs"]
MS["Store Module<br/>meetzo-store.mjs"]
VT["Types: Profile & Verification<br/>profile.ts, verification.ts"]
end
subgraph "Server"
RT["Realtime Server<br/>server/index.js"]
APIVS["API: Verification Session<br/>verification/session/route.ts"]
APIS["API: Verification Submit<br/>verification/submit/route.ts"]
APIS2["API: Account State<br/>account/state/route.ts"]
end
AP --> FB
IVS --> APIVS
VR --> APIS
VR --> FV
AP --> MS
IVS --> MS
VR --> MS
MS --> MG
AP --> VT
IVS --> VT
VR --> VT
SK --> RT
APIS2 --> MS
```

**Diagram sources**
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [identity-verification-studio.tsx:1-852](file://meetzo/src/components/identity-verification-studio.tsx#L1-L852)
- [verification-runner.tsx:1-905](file://meetzo/src/components/verification-runner.tsx#L1-L905)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [server/index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [verification/session/route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [verification/submit/route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [account/state/route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

**Section sources**
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [server/index.js:1-582](file://meetzo/server/index.js#L1-L582)

## Core Components
- Authentication Provider: Centralizes auth state, profile hydration, and persistence via Firebase and server endpoints.
- Governance Module: Encapsulates plan catalog, moderation thresholds, and state normalization for governance decisions.
- Store Module: Provides a repository-like abstraction for user profiles, verification sessions, orders, and payments with atomic operations and caching.
- Realtime Server: Implements a matching engine with queues and rooms, broadcasting events to clients.
- Verification Pipeline: Orchestrates session creation, media submission, and backend verification with a pluggable strategy for verification methods.
- Socket Client: Provides a singleton socket connection with environment-aware URL resolution and robust reconnection policies.

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [meetzo-governance.mjs:82-154](file://meetzo/src/shared/meetzo-governance.mjs#L82-L154)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [server/index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [verification/session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [verification/submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)

## Architecture Overview
The system follows a layered architecture:
- Presentation Layer: React components and providers manage UI state and user interactions.
- Application Layer: API routes orchestrate domain workflows (verification, account state).
- Domain Layer: Governance and store modules encapsulate business rules and persistence.
- Infrastructure Layer: Realtime server, Firebase, and socket client provide cross-cutting services.

```mermaid
graph TB
UI["UI Components<br/>Auth, Verification, Realtime"] --> API["API Routes<br/>Next.js App Router"]
API --> DOMAIN["Domain Modules<br/>Governance & Store"]
DOMAIN --> INFRA["Infrastructure<br/>Firebase, Socket Client"]
API --> RT["Realtime Server<br/>Socket.IO"]
RT --> UI
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [verification/session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [verification/submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [meetzo-governance.mjs:82-154](file://meetzo/src/shared/meetzo-governance.mjs#L82-L154)
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)
- [server/index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Detailed Component Analysis

### Provider Pattern: Authentication and Account State
The Auth Provider centralizes authentication state and profile hydration. It:
- Subscribes to Firebase auth state changes
- Hydrates profile from Firestore and server state concurrently
- Normalizes and persists profile updates
- Exposes a context for downstream components

```mermaid
sequenceDiagram
participant C as "Client App"
participant P as "AuthProvider"
participant FA as "Firebase Auth"
participant FS as "Firestore"
participant SRV as "Server API"
C->>P : Initialize provider
P->>FA : onAuthStateChanged()
FA-->>P : User state
P->>FS : Read user profile
P->>SRV : GET /api/account/state?uid
FS-->>P : Profile snapshot
SRV-->>P : Governance + Profile patch
P-->>C : {user, profile, loading}
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [account/state/route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [account/state/route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)

### Repository Pattern: Data Persistence
The Store Module acts as a repository for user profiles, verification sessions, orders, and payments. It:
- Ensures atomic operations via a write queue
- Caches data in memory with TTL
- Normalizes and sanitizes inputs
- Persists to a JSON file with structured cloning

```mermaid
flowchart TD
Start(["withStore(mutator)"]) --> Lock["Acquire write lock"]
Lock --> Read["Read store from disk/cache"]
Read --> Mutate["Apply mutator to store"]
Mutate --> Write["Write store to disk"]
Write --> Unlock["Release write lock"]
Unlock --> End(["Return result"])
```

**Diagram sources**
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [meetzo-store.mjs:200-232](file://meetzo/src/shared/meetzo-store.mjs#L200-L232)

**Section sources**
- [meetzo-store.mjs:200-254](file://meetzo/src/shared/meetzo-store.mjs#L200-L254)

### Strategy Pattern: Verification Methods and Matching Algorithms
Verification methods are encapsulated behind a strategy-like interface:
- Local face verification strategy: Uses face-api.js descriptors and Euclidean distance thresholds
- Backend review strategy: Delegated to server-side verification pipeline

Matching algorithms in the realtime server:
- Gender compatibility checks
- Preference-based filtering
- Verified vs pending user pairing rules

```mermaid
flowchart TD
Sess["Verification Session Created"] --> Detect["Detect faces in photo/video"]
Detect --> Dist["Compute descriptor distances"]
Dist --> Threshold{"Best distance<br/>and frame counts<br/>within thresholds?"}
Threshold --> |Yes| Verified["Mark session verified<br/>and update profile"]
Threshold --> |No| Failed["Mark session failed<br/>with reason"]
Verified --> Notify["Notify UI and update state"]
Failed --> Notify
```

**Diagram sources**
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)
- [verification/submit/route.ts:62-97](file://meetzo/src/app/api/verification/submit/route.ts#L62-L97)
- [server/index.js:82-88](file://meetzo/server/index.js#L82-L88)

**Section sources**
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)
- [verification/submit/route.ts:62-97](file://meetzo/src/app/api/verification/submit/route.ts#L62-L97)
- [server/index.js:82-88](file://meetzo/server/index.js#L82-L88)

### Observer Pattern: Real-Time Updates
The realtime server broadcasts events to connected clients:
- Queue waiting and match found notifications
- Typing indicators
- WebRTC signaling
- Stranger disconnection events

```mermaid
sequenceDiagram
participant U1 as "User A"
participant IO as "Socket.IO Server"
participant U2 as "User B"
U1->>IO : join_queue(mode, profile, filters)
IO-->>U1 : waiting(...)
IO->>IO : find compatible stranger
IO-->>U1 : match_found(roomId, stranger)
IO-->>U2 : match_found(roomId, stranger)
U1->>IO : send_message/receive_message
U1->>IO : typing/stranger_typing
U1->>IO : webrtc_signal/webrtc_signal
U1->>IO : disconnect
IO-->>U2 : stranger_disconnected
```

**Diagram sources**
- [server/index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [server/index.js:506-547](file://meetzo/server/index.js#L506-L547)

**Section sources**
- [server/index.js:387-547](file://meetzo/server/index.js#L387-L547)

### Factory Pattern: Dynamic Component Creation
Dynamic component creation occurs in:
- Verification Runner: Creates camera streams, records video, and prepares uploads
- Verification Studio: Builds secure links and QR codes for sessions
- Realtime Server: Dynamically creates room identifiers and manages queues

```mermaid
classDiagram
class VerificationRunner {
+startCamera()
+recordClip()
+capturePhotoFromCamera()
+submitVerification()
}
class VerificationStudio {
+createSecureSession()
+refreshSessionStatus()
+copyPrivateLink()
}
class RealtimeServer {
+getNextAvailableStranger()
+buildStatsPayload()
}
VerificationRunner --> "creates" MediaStream
VerificationStudio --> "creates" SecureLink
RealtimeServer --> "creates" RoomId
```

**Diagram sources**
- [verification-runner.tsx:291-405](file://meetzo/src/components/verification-runner.tsx#L291-L405)
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [server/index.js:463-470](file://meetzo/server/index.js#L463-L470)

**Section sources**
- [verification-runner.tsx:291-405](file://meetzo/src/components/verification-runner.tsx#L291-L405)
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [server/index.js:463-470](file://meetzo/server/index.js#L463-L470)

### Singleton Pattern: Shared Services
Singleton-like behavior is implemented for:
- Socket Client: A single initialized socket instance with environment-aware URL resolution
- Firebase Auth/DB: Conditional initialization and reuse of the Firebase app instance

```mermaid
graph LR
SC["socket.ts<br/>export socket"] --> App["Client Apps"]
FB["firebase.ts<br/>export auth/db"] --> App
App --> |"uses"| SC
App --> |"uses"| FB
```

**Diagram sources**
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [firebase.ts:22-25](file://meetzo/src/lib/firebase.ts#L22-L25)

**Section sources**
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [firebase.ts:22-25](file://meetzo/src/lib/firebase.ts#L22-L25)

### Governance and Moderation State
The Governance Module defines:
- Plan catalog and premium plan identifiers
- Moderation thresholds and actions
- State normalization and public patches
- Moderation block messages

```mermaid
flowchart TD
Input["Raw governance input"] --> Normalize["normalizeGovernanceState()"]
Normalize --> ActiveSub{"Active subscription?"}
ActiveSub --> |Yes| Flags["Set canUseGenderFilter/canUseSpecialReports"]
ActiveSub --> |No| ResetFlags["Reset premium flags"]
Flags --> Apply["applyModerationThresholds()"]
ResetFlags --> Apply
Apply --> Action{"Threshold reached?"}
Action --> |Ban| Ban["Set moderationStatus=banned"]
Action --> |Suspend| Suspend["Set verification_suspended"]
Action --> |None| None["No action"]
Ban --> Output["Normalized state"]
Suspend --> Output
None --> Output
```

**Diagram sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Dependency Analysis
Key dependencies and relationships:
- UI components depend on shared governance and store modules
- API routes depend on the store and governance modules
- Realtime server depends on governance and store for user state
- Socket client depends on environment variables for URL resolution

```mermaid
graph TB
AP["auth-provider.tsx"] --> MS["meetzo-store.mjs"]
AP --> VT["profile.ts"]
IVS["identity-verification-studio.tsx"] --> MS
IVS --> VT
VR["verification-runner.tsx"] --> MS
VR --> FV["face-verification.ts"]
APIVS["verification/session/route.ts"] --> MS
APIS["verification/submit/route.ts"] --> MS
APIS2["account/state/route.ts"] --> MS
RT["server/index.js"] --> MS
RT --> MG["meetzo-governance.mjs"]
SK["socket.ts"] --> RT
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [identity-verification-studio.tsx:160-182](file://meetzo/src/components/identity-verification-studio.tsx#L160-L182)
- [verification-runner.tsx:228-248](file://meetzo/src/components/verification-runner.tsx#L228-L248)
- [verification/session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [verification/submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [account/state/route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [server/index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [meetzo-governance.mjs:82-154](file://meetzo/src/shared/meetzo-governance.mjs#L82-L154)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)

**Section sources**
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [server/index.js:387-504](file://meetzo/server/index.js#L387-L504)

## Performance Considerations
- Write Queue: The store’s write queue serializes persistence operations to prevent race conditions and reduce disk contention.
- Caching: In-memory cache with TTL reduces frequent disk reads for governance and profile data.
- Realtime Scaling: Socket.IO configuration includes ping intervals, timeouts, and connection state recovery to handle network variability.
- Media Processing: Frontend media optimization (normalization, compression) reduces upload sizes and improves verification throughput.
- API Timeouts: Client-side timeouts for profile reads/writes and verification requests prevent hanging UI states.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and mitigations:
- Authentication state not hydrating: Verify Firebase configuration and ensure onAuthStateChanged subscriptions are active.
- Profile updates not persisting: Check write queue errors and ensure withStore is used for mutations.
- Verification session failures: Validate gender selection, session status, and media constraints.
- Realtime matching delays: Confirm queue limits, pruning logic, and user moderation status.
- Socket connection drops: Review reconnection attempts and ping settings.

**Section sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [verification/session/route.ts:114-129](file://meetzo/src/app/api/verification/session/route.ts#L114-L129)
- [verification/submit/route.ts:49-60](file://meetzo/src/app/api/verification/submit/route.ts#L49-L60)
- [server/index.js:124-135](file://meetzo/server/index.js#L124-L135)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)

## Conclusion
Meetzo’s architecture leverages well-known design patterns to achieve a modular, maintainable, and extensible system:
- Provider Pattern centralizes state and simplifies component communication
- Repository Pattern encapsulates persistence concerns
- Strategy Pattern enables flexible verification and matching logic
- Observer Pattern powers real-time interactions
- Factory Pattern supports dynamic component creation
- Singleton Pattern ensures consistent shared services

These choices balance developer productivity, runtime performance, and operational reliability while keeping the system adaptable to future enhancements.