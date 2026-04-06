# Authentication Gates

<cite>
**Referenced Files in This Document**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [chat-access-gate.tsx](file://meetzo/src/components/chat-access-gate.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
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
This document explains the authentication and access control system for the application, focusing on:
- The AuthProvider component that integrates Firebase authentication, manages user sessions, synchronizes user state, and persists profile updates.
- The ChatAccessGate component that enforces access control for chat features and redirects unauthenticated users.
- The authentication flow from login to authenticated access, including token management and session refresh.
- Practical examples of conditional rendering based on authentication state, verification requirements, and premium access levels.
- Integration with the real-time server via socket authentication and the user governance system that governs permissions and moderation states.

## Project Structure
The authentication and access control logic spans several modules:
- Provider and hooks for authentication state and user profile management
- Firebase configuration and initialization
- Real-time socket connection configuration
- Governance and state normalization for premium features and moderation
- API routes for profile and state synchronization
- Verification components that integrate with the governance store

```mermaid
graph TB
subgraph "Client"
L["Root Layout<br/>AuthProvider"]
AP["Auth Provider<br/>auth-provider.tsx"]
CG["Chat Access Gate<br/>chat-access-gate.tsx"]
SJ["Verification Journey<br/>verification-journey.tsx"]
SR["Verification Runner<br/>verification-runner.tsx"]
S["Socket Config<br/>socket.ts"]
end
subgraph "Libraries"
F["Firebase Config<br/>firebase.ts"]
end
subgraph "Server"
P["Profile API<br/>/api/account/profile"]
ST["State API<br/>/api/account/state"]
G["Governance Store<br/>meetzo-store.mjs"]
GOV["Governance Rules<br/>meetzo-governance.mjs"]
end
L --> AP
AP --> F
AP --> P
AP --> ST
AP --> G
CG --> AP
SJ --> G
SR --> G
S --> G
G --> GOV
```

**Diagram sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

**Section sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

## Core Components
- AuthProvider: Provides authentication state, user profile, and persistence across Firebase and Firestore/Server. Handles registration, sign-in, sign-out, profile refresh, and profile updates.
- ChatAccessGate: Renders a friendly gate for unauthenticated users attempting to access chat.
- Firebase integration: Initializes Firebase only when configuration is present and exposes auth/db instances.
- Socket configuration: Resolves real-time server URL and configures socket connection options.
- Governance and store: Normalizes user governance state, computes premium access, and applies moderation thresholds.

**Section sources**
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [chat-access-gate.tsx:6-9](file://meetzo/src/components/chat-access-gate.tsx#L6-L9)
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)
- [socket.ts:6-33](file://meetzo/src/lib/socket.ts#L6-L33)
- [meetzo-governance.mjs:64-154](file://meetzo/src/shared/meetzo-governance.mjs#L64-L154)

## Architecture Overview
The authentication and access control architecture combines:
- Client-side provider managing Firebase auth state and user profile hydration
- Server-side APIs for profile patching and governance/state synchronization
- Local governance store for verification sessions, reports, and premium state
- Real-time socket integration for authenticated connections

```mermaid
sequenceDiagram
participant U as "User"
participant AP as "AuthProvider"
participant FA as "Firebase Auth"
participant FS as "Firestore"
participant SA as "Server API"
participant GS as "Governance Store"
U->>AP : "Mount provider"
AP->>FA : "Initialize auth state listener"
FA-->>AP : "Auth state changed"
AP->>FS : "Read user profile"
AP->>SA : "GET /api/account/state?uid"
SA-->>AP : "Governance + Profile patch"
AP->>GS : "Normalize and merge state"
AP-->>U : "Provide user + profile + loading"
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Detailed Component Analysis

### AuthProvider Component
Authenticates users, hydrates profile data, and keeps state synchronized:
- Initializes Firebase auth persistence and listens to auth state changes
- Reads profile from Firestore and merges server-side governance/state patches
- Exposes registration, sign-in, sign-out, profile refresh, and profile update functions
- Applies timeouts and network safeguards for profile reads/writes

```mermaid
flowchart TD
Start(["Auth State Changed"]) --> CheckAuth["Check Firebase configured"]
CheckAuth --> |No| SetIdle["Set loading=false"]
CheckAuth --> |Yes| ReadProfile["Read Firestore + Server state"]
ReadProfile --> Merge["Merge defaults + Firestore + Server patch"]
Merge --> Normalize["Normalize profile"]
Normalize --> UpdateCtx["Update context state"]
UpdateCtx --> End(["Ready"])
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [route.ts:12-19](file://meetzo/src/app/api/account/state/route.ts#L12-L19)
- [meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)

Key responsibilities and behaviors:
- Session persistence: Sets browser local persistence on auth initialization
- Profile hydration: Concurrently loads Firestore profile and server patch, then normalizes
- Timeout handling: Uses race-based timeouts for network operations
- Profile updates: Merges changes, updates context, and persists to server and Firestore
- Registration/sign-in: Creates user, sets display name, and seeds default profile
- Sign-out: Clears user and profile state

Practical examples of conditional rendering:
- Unauthenticated users see the ChatAccessGate when accessing chat
- Premium features conditionally render based on normalized governance state (e.g., canUseGenderFilter, canUseSpecialReports)

Security considerations:
- Network timeouts prevent hanging requests
- Server-side validation ensures uid and changes are provided for profile updates
- Governance normalization guards against invalid states

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

### ChatAccessGate Component
Enforces access control for chat by gating unauthenticated users:
- Displays a branded gate with sign-in prompt and navigation options
- Intended to be rendered when authentication is required for chat

```mermaid
flowchart TD
Req(["User attempts chat"]) --> IsAuth{"Authenticated?"}
IsAuth --> |Yes| Allow["Proceed to chat"]
IsAuth --> |No| Gate["Render ChatAccessGate"]
```

**Diagram sources**
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

**Section sources**
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

### Firebase Authentication Integration
Initializes Firebase only when environment variables are present:
- Checks that all required keys are defined
- Lazily initializes app and exposes auth/db instances
- Ensures safe usage when configuration is missing

```mermaid
classDiagram
class FirebaseConfig {
+apiKey
+authDomain
+projectId
+messagingSenderId
+appId
+measurementId
}
class FirebaseInit {
+isFirebaseConfigured
+auth
+db
}
FirebaseConfig --> FirebaseInit : "provides env vars"
```

**Diagram sources**
- [firebase.ts:5-26](file://meetzo/src/lib/firebase.ts#L5-L26)

**Section sources**
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)

### Real-Time Socket Integration
Resolves real-time server URL based on environment and host, then configures socket options:
- Auto-connect disabled, supports websocket/polling
- Configurable timeout, reconnection attempts, and delays
- Environment override via NEXT_PUBLIC_SOCKET_URL

```mermaid
flowchart TD
Resolve["Resolve socket URL"] --> Env["Use NEXT_PUBLIC_SOCKET_URL if set"]
Resolve --> Host["Detect localhost or render host"]
Host --> Local["Use http://localhost:3001"]
Host --> Render["Use https://meetzo-realtime.onrender.com"]
Env --> Connect["Configure socket options"]
Local --> Connect
Render --> Connect
```

**Diagram sources**
- [socket.ts:6-33](file://meetzo/src/lib/socket.ts#L6-L33)

**Section sources**
- [socket.ts:6-33](file://meetzo/src/lib/socket.ts#L6-L33)

### User Governance and Premium Access
The governance system defines plan tiers, premium features, and moderation thresholds:
- Plan catalog and premium plan identifiers
- Normalization of governance state with defaults and TTL checks
- Computed flags for premium access (e.g., canUseGenderFilter, canUseSpecialReports)
- Moderation actions based on identity report counts

```mermaid
flowchart TD
Input["Raw governance input"] --> Normalize["normalizeGovernanceState()"]
Normalize --> Active["Compute active subscription"]
Active --> Flags["Set canUseGenderFilter<br/>and canUseSpecialReports"]
Flags --> Output["Normalized governance state"]
```

**Diagram sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

### Verification Integration and Session Management
Verification components interact with the governance store to manage sessions and outcomes:
- Create, finalize, and complete verification sessions
- Fail sessions with reasons and update profile accordingly
- Invalidate verification and reset profile flags
- Apply moderation thresholds based on identity-sensitive reports

```mermaid
sequenceDiagram
participant VR as "Verification Runner/Journey"
participant API as "Verification APIs"
participant GS as "Governance Store"
participant US as "User Profile"
VR->>API : "Create session"
API->>GS : "CreateVerificationSession()"
API-->>VR : "Session with token"
VR->>API : "Submit verification"
API->>GS : "completeVerificationSession()"
GS->>US : "Update profile flags and verification fields"
API-->>VR : "Session result"
VR->>API : "Fail verification (optional)"
API->>GS : "failVerificationSession()"
GS->>US : "Reset verification and flags"
```

**Diagram sources**
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-388](file://meetzo/src/components/verification-journey.tsx#L248-L388)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)

**Section sources**
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-388](file://meetzo/src/components/verification-journey.tsx#L248-L388)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)

## Dependency Analysis
- AuthProvider depends on Firebase auth/db, server APIs, and the governance store
- Governance store encapsulates state transitions and moderation logic
- Socket configuration is independent but intended to be used alongside authenticated sessions
- Verification components depend on governance store for session lifecycle and outcomes

```mermaid
graph LR
AP["AuthProvider"] --> FB["Firebase"]
AP --> APIP["/api/account/profile"]
AP --> APIS["/api/account/state"]
AP --> GS["Governance Store"]
GS --> GOV["Governance Rules"]
SJ["Verification Journey"] --> GS
SR["Verification Runner"] --> GS
S["Socket"] -.-> AP
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

## Performance Considerations
- Network timeouts: Profile reads/writes use race-based timeouts to avoid blocking UI
- Concurrency: Firestore profile and server patch are fetched concurrently during hydration
- Caching: Governance store caches data with a short TTL to reduce disk I/O
- Reconnection: Socket options include exponential backoff and polling fallback for resilience

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Firebase not configured: AuthProvider detects missing configuration and sets loading to false; ensure environment variables are set
- Profile read/write failures: AuthProvider normalizes errors and falls back to default profile; check server API responses and network connectivity
- Verification session errors: Verification components surface user-friendly messages and guide users to retry or return to account
- Socket connection problems: Verify NEXT_PUBLIC_SOCKET_URL and environment; confirm real-time server availability

**Section sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [verification-runner.tsx:219-248](file://meetzo/src/components/verification-runner.tsx#L219-L248)
- [verification-journey.tsx:279-299](file://meetzo/src/components/verification-journey.tsx#L279-L299)
- [socket.ts:6-33](file://meetzo/src/lib/socket.ts#L6-L33)

## Conclusion
The authentication gates combine a robust client-side provider, server-side state synchronization, and a governance-driven access control model. Together with verification workflows and real-time socket configuration, they deliver a secure, responsive, and user-friendly experience. Premium access and moderation states are consistently derived from normalized governance data, ensuring predictable behavior across the application.