# Component Interactions & Data Flow

<cite>
**Referenced Files in This Document**
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [site.ts](file://meetzo/src/lib/site.ts)
- [index.js](file://meetzo/server/index.js)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [session.route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [draft.route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [submit.route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [finalize.route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [state.route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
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
This document explains how Meetzo orchestrates user identity, real-time chat, and identity verification through a cohesive stack. It focuses on:
- Hierarchical data flow from Firebase Authentication through the AuthProvider context to UI components
- Real-time synchronization via Socket.IO between client components and the server
- Bidirectional communication patterns for verification sessions, chat queues, and user state updates
- Event-driven architecture, state propagation, and data consistency strategies
- Cross-component communication via context providers, event emitters, and shared state

## Project Structure
The application is a Next.js frontend with a companion Socket.IO server. The frontend uses:
- Firebase for authentication and Firestore for per-user profile storage
- A React context provider (AuthProvider) to centralize user and profile state
- Shared state maintained in a local store module for verification and governance
- Socket.IO for real-time matchmaking and chat signaling

```mermaid
graph TB
subgraph "Frontend (Next.js)"
L["layout.tsx<br/>Root layout wraps children with AuthProvider"]
A["auth-provider.tsx<br/>AuthProvider manages auth + profile state"]
F["firebase.ts<br/>Firebase config + auth/db instances"]
S["socket.ts<br/>Socket client config"]
VJ["verification-journey.tsx<br/>Draft-based verification UI"]
VR["verification-runner.tsx<br/>Direct submission verification UI"]
APIV1["/api/verification/session/route.ts"]
APIV2["/api/verification/draft/route.ts"]
APIV3["/api/verification/submit/route.ts"]
APIV4["/api/verification/finalize/route.ts"]
APIS["/api/account/state/route.ts"]
STORE["meetzo-store.mjs<br/>In-memory store + FS persistence"]
end
subgraph "Server (Socket.IO)"
SRV["server/index.js<br/>Socket.IO server + queues"]
end
L --> A
A --> F
A --> STORE
A --> APIS
VJ --> APIV2
VJ --> APIV4
VR --> APIV1
VR --> APIV3
S --> SRV
A --> S
APIV1 --> STORE
APIV2 --> STORE
APIV3 --> STORE
APIV4 --> STORE
APIS --> STORE
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [verification-journey.tsx:279-398](file://meetzo/src/components/verification-journey.tsx#L279-L398)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [session.route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft.route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [state.route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Core Components
- Firebase and Firestore: Provide authentication and per-user profile persistence.
- AuthProvider: Centralizes user, profile, and loading state; synchronizes with backend patches and persists profile updates.
- Socket.IO Client: Connects to the realtime server for chat matchmaking and signaling.
- Verification UIs: Two complementary flows—draft-based journey and direct runner—interact with verification APIs.
- Server-side Store: Manages verification sessions, governance, and profile patches.
- Socket.IO Server: Maintains queues, matches users, and emits events for chat.

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Architecture Overview
The system follows an event-driven pattern:
- Frontend initializes AuthProvider at the root, hydrating user and profile state from Firebase and the backend.
- Components subscribe to context and Socket.IO events to react to state changes.
- Verification flows update the shared store and propagate changes to UI and backend.
- Real-time server enforces compatibility rules and emits match events.

```mermaid
sequenceDiagram
participant U as "User"
participant UI as "UI Component"
participant AP as "AuthProvider"
participant FB as "Firebase/Firestore"
participant BE as "Next.js API Routes"
participant ST as "meetzo-store.mjs"
participant RT as "Socket.IO Server"
U->>UI : "Navigate to app"
UI->>AP : "Read user/profile from context"
AP->>FB : "Listen to auth state"
FB-->>AP : "User snapshot"
AP->>BE : "GET /api/account/state?uid=..."
BE->>ST : "Load governance + profile patches"
ST-->>BE : "Patch"
BE-->>AP : "Patch"
AP->>AP : "Normalize + merge profile"
AP-->>UI : "Provide user/profile"
UI->>RT : "Join queue / send messages"
RT-->>UI : "Match found / typing / signals"
```

**Diagram sources**
- [layout.tsx:123-129](file://meetzo/src/app/layout.tsx#L123-L129)
- [auth-provider.tsx:173-198](file://meetzo/src/components/auth-provider.tsx#L173-L198)
- [state.route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)

## Detailed Component Analysis

### Authentication and Profile Hydration (Firebase -> AuthProvider -> UI)
- Firebase initialization and auth/db instances are guarded by environment configuration.
- AuthProvider subscribes to Firebase Auth state, reads Firestore and backend patches, merges them, and exposes user/profile to consumers.
- Profile updates are persisted to both backend and Firestore with timeouts and concurrency safeguards.

```mermaid
sequenceDiagram
participant FB as "Firebase Auth"
participant AP as "AuthProvider"
participant FS as "Firestore"
participant API as "Next.js API"
participant UI as "Components"
FB-->>AP : "onAuthStateChanged(user)"
AP->>FS : "getDoc(users/{uid})"
AP->>API : "GET /api/account/state?uid"
API-->>AP : "{patch}"
AP->>AP : "normalizeProfile(default + fs + patch)"
AP-->>UI : "user, profile, loading=false"
UI->>AP : "updateUserProfile(changes)"
AP->>API : "POST /api/account/profile"
AP->>FS : "setDoc(users/{uid}, merge)"
AP-->>UI : "updated profile"
```

**Diagram sources**
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [auth-provider.tsx:206-252](file://meetzo/src/components/auth-provider.tsx#L206-L252)
- [state.route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)

**Section sources**
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [auth-provider.tsx:206-252](file://meetzo/src/components/auth-provider.tsx#L206-L252)
- [state.route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)

### Real-Time Chat Matching and Signaling (Socket.IO)
- The Socket.IO client resolves the server URL based on environment and hostname.
- The server maintains separate queues for text and video, prunes stale entries, and matches compatible users.
- Events include queue join, waiting, match found, message send/receive, typing, and WebRTC signaling.

```mermaid
sequenceDiagram
participant C as "Client Socket"
participant S as "Socket.IO Server"
participant Q as "Queues"
participant R as "Room"
C->>S : "join_queue {mode, profile, filters}"
S->>S : "Load governance + profile patches"
S->>Q : "Add to queue (prune if stale)"
S->>Q : "Find compatible stranger"
alt "Found match"
S->>R : "Create room"
S-->>C : "match_found {initiator : true}"
S-->>Other : "match_found {initiator : false}"
else "No match"
S-->>C : "waiting {message}"
end
C->>S : "send_message / typing / webrtc_signal"
S-->>Other : "receive_message / stranger_typing / webrtc_signal"
C->>S : "next / disconnect"
S->>Q : "Remove from queue"
S->>R : "Leave room"
```

**Diagram sources**
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)
- [index.js:387-548](file://meetzo/server/index.js#L387-L548)

**Section sources**
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)
- [index.js:387-548](file://meetzo/server/index.js#L387-L548)

### Identity Verification Flows
There are two complementary flows:
- Draft-based journey: Save photo/video drafts, then finalize verification via backend.
- Direct runner: Start a session, capture/upload media, and submit directly.

Both flows coordinate with the shared store to create/update verification sessions and persist outcomes.

```mermaid
sequenceDiagram
participant U as "User"
participant VR as "Verification Runner"
participant VJ as "Verification Journey"
participant API1 as "POST /api/verification/session"
participant API2 as "POST /api/verification/draft"
participant API3 as "POST /api/verification/submit"
participant API4 as "POST /api/verification/finalize"
participant ST as "meetzo-store.mjs"
U->>VR : "Start verification"
VR->>API1 : "Create session {uid, gender}"
API1->>ST : "createVerificationSession"
ST-->>API1 : "session {id, token}"
API1-->>VR : "{session, pageUrl}"
U->>VJ : "Upload photo/record clip"
VJ->>API2 : "Save draft (photo/video)"
API2->>ST : "saveVerificationDraftFile"
VJ->>API4 : "Finalize (loads drafts)"
API4->>ST : "verifyIdentityFiles"
API4-->>VJ : "{session, patch}"
U->>VR : "Submit"
VR->>API3 : "Submit {photo, video, gender}"
API3->>ST : "verifyIdentityFiles"
API3-->>VR : "{session, patch}"
```

**Diagram sources**
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:279-398](file://meetzo/src/components/verification-journey.tsx#L279-L398)
- [session.route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft.route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:289-509](file://meetzo/src/shared/meetzo-store.mjs#L289-L509)

**Section sources**
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:279-398](file://meetzo/src/components/verification-journey.tsx#L279-L398)
- [session.route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft.route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:289-509](file://meetzo/src/shared/meetzo-store.mjs#L289-L509)

### Data Models and Types
- UserProfile: Defines profile shape, defaults, normalization, and persistence mapping.
- VerificationSessionSnapshot: Captures session lifecycle and outcome fields.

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
string createdAt
string updatedAt
}
VERIFICATION_SESSION_SNAPSHOT {
string id
string uid
string token
enum requestedGender
enum status
string createdAt
string updatedAt
string expiresAt
string completedAt
string failureReason
string resultMessage
string verificationMethod
number verificationConfidence
string startedFrom
}
```

**Diagram sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

## Dependency Analysis
- AuthProvider depends on Firebase and the backend state endpoint to hydrate and persist profile data.
- Verification components depend on API routes that interact with the shared store for session creation, draft management, and verification outcomes.
- Socket.IO client depends on environment configuration to connect to the correct server.
- The Socket.IO server depends on the shared store for governance and profile data during queue joins.

```mermaid
graph LR
AP["AuthProvider"] --> FB["Firebase"]
AP --> APISTATE["/api/account/state"]
AP --> SOCKET["socket.ts"]
VR["Verification Runner"] --> APIS1["/api/verification/session"]
VR --> APIS3["/api/verification/submit"]
VJ["Verification Journey"] --> APIS2["/api/verification/draft"]
VJ --> APIS4["/api/verification/finalize"]
APIS1 --> STORE["meetzo-store.mjs"]
APIS2 --> STORE
APIS3 --> STORE
APIS4 --> STORE
SOCKET --> SRV["server/index.js"]
SRV --> STORE
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [session.route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft.route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [session.route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft.route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:256-665](file://meetzo/src/shared/meetzo-store.mjs#L256-L665)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Performance Considerations
- Auth hydration uses concurrent reads to Firestore and backend state to minimize latency.
- Profile updates employ timeouts and non-blocking writes to avoid blocking UI.
- Socket.IO server enforces queue limits and pruning to prevent memory growth.
- Verification flows cap file sizes and use streaming uploads to reduce memory pressure.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Authentication not hydrating:
  - Verify Firebase configuration environment variables and that the app initializes Firebase only when configured.
  - Confirm the backend state endpoint responds with a patch for the given uid.
- Profile updates not persisting:
  - Check network timeouts and ensure the backend profile endpoint is reachable.
  - Confirm Firestore permissions allow merging documents for the user.
- Real-time matching delays:
  - Inspect queue sizes and pruning behavior on the server.
  - Ensure clients emit keepalive and reconnect on disconnect.
- Verification failures:
  - Validate that both photo and video are present for finalize.
  - Confirm the requested gender is one of the allowed values.
  - Check server logs for verification engine errors.

**Section sources**
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)
- [auth-provider.tsx:52-70](file://meetzo/src/components/auth-provider.tsx#L52-L70)
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)
- [finalize.route.ts:54-62](file://meetzo/src/app/api/verification/finalize/route.ts#L54-L62)
- [session.route.ts:42-48](file://meetzo/src/app/api/verification/session/route.ts#L42-L48)

## Conclusion
Meetzo’s architecture integrates Firebase authentication, a React context provider, a shared in-memory store, and a Socket.IO server to deliver a seamless, event-driven experience. The AuthProvider ensures consistent user and profile state across components, while the verification flows and real-time server maintain bidirectional communication and data consistency. The design emphasizes modularity, scalability, and resilience through timeouts, pruning, and explicit state transitions.