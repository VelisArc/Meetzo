# Session Security & Persistence

<cite>
**Referenced Files in This Document**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [state.route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [profile.route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [session.route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [finalize.route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [submit.route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [site.ts](file://meetzo/src/lib/site.ts)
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
This document focuses on session security and persistence mechanisms for secure authentication state management and user session protection. It covers:
- Browser local persistence configuration and Firebase Auth lifecycle
- Session timeout handling and automatic logout behavior
- Automatic re-authentication flows and session cleanup
- Security measures including CSRF protection posture, session token management, and secure cookie handling
- Timeout strategies for network operations and error handling for authentication failures
- Graceful degradation when authentication services are unavailable
- Best practices for client-side authentication, attack vectors, and compliance considerations

## Project Structure
The authentication and session-related logic spans client-side providers, Firebase configuration, server APIs, and a local store for identity verification sessions.

```mermaid
graph TB
subgraph "Client"
L["Root Layout<br/>AuthProvider"]
AP["Auth Provider<br/>auth-provider.tsx"]
FP["Firebase Config<br/>firebase.ts"]
PR["Profile Types<br/>profile.ts"]
end
subgraph "Server APIs"
SSTATE["GET /api/account/state<br/>state.route.ts"]
SPRF["POST /api/account/profile<br/>profile.route.ts"]
VSESS["POST/GET /api/verification/session<br/>session.route.ts"]
VFNL["POST /api/verification/finalize<br/>finalize.route.ts"]
VSUB["POST /api/verification/submit<br/>submit.route.ts"]
end
subgraph "Local Store"
MS["Meetzo Store<br/>meetzo-store.mjs"]
end
L --> AP
AP --> FP
AP --> SSTATE
AP --> SPRF
AP --> MS
VSESS --> MS
VFNL --> MS
VSUB --> MS
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [state.route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [profile.route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [session.route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [finalize.route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [submit.route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [meetzo-store.mjs:190-254](file://meetzo/src/shared/meetzo-store.mjs#L190-L254)

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Core Components
- Authentication Provider: Manages Firebase Auth state, local persistence, profile synchronization, and network timeouts.
- Firebase Configuration: Centralizes Firebase initialization and availability checks.
- Local Store: Provides in-memory caching and filesystem-backed persistence for verification sessions and user state.
- Server APIs: Expose endpoints to synchronize profile patches and manage identity verification sessions.

Key responsibilities:
- Configure browser local persistence for Firebase Auth
- Fetch and merge profile patches from Firestore and server
- Enforce per-operation timeouts for network calls
- Provide safe update and refresh mechanisms for user profiles
- Manage verification sessions with secure tokens and expiration

**Section sources**
- [auth-provider.tsx:171](file://meetzo/src/components/auth-provider.tsx#L171)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [auth-provider.tsx:206-252](file://meetzo/src/components/auth-provider.tsx#L206-L252)
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)
- [meetzo-store.mjs:190-254](file://meetzo/src/shared/meetzo-store.mjs#L190-L254)

## Architecture Overview
The system integrates Firebase Auth for authentication with a hybrid profile storage model:
- Client reads profile from Firestore and server endpoint concurrently
- Updates are persisted locally and asynchronously to Firestore and server
- Verification sessions are managed server-side with secure tokens and expiration

```mermaid
sequenceDiagram
participant U as "User"
participant AP as "Auth Provider"
participant FB as "Firebase Auth"
participant FS as "Firestore"
participant API as "Server APIs"
U->>AP : "Mount provider"
AP->>FB : "setPersistence(browserLocal)"
AP->>FB : "onAuthStateChanged()"
FB-->>AP : "User state change"
AP->>FS : "Read profile doc"
AP->>API : "GET /api/account/state?uid=..."
AP-->>U : "Provide user + profile"
U->>AP : "updateUserProfile(changes)"
AP->>API : "POST /api/account/profile"
AP->>FS : "Write profile doc (merge)"
AP-->>U : "Updated profile"
```

**Diagram sources**
- [auth-provider.tsx:171](file://meetzo/src/components/auth-provider.tsx#L171)
- [auth-provider.tsx:173-198](file://meetzo/src/components/auth-provider.tsx#L173-L198)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [state.route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [profile.route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)

## Detailed Component Analysis

### Authentication Provider and Local Persistence
- Sets browser local persistence for Firebase Auth to maintain session across tabs and reloads.
- Subscribes to auth state changes and synchronizes profile data from Firestore and server.
- Implements per-operation timeouts for all network calls to avoid hanging UI.
- Provides safe update and refresh functions for user profiles with optimistic UI updates.

Security and resilience:
- Uses AbortController and manual timers to enforce timeouts on fetch calls.
- Gracefully handles missing auth configuration by disabling loading and proceeding safely.
- On sign out, clears user and profile state.

```mermaid
flowchart TD
Start(["Auth Provider Mount"]) --> CheckFB["Check Firebase configured"]
CheckFB --> |No| DisableLoading["Set loading=false<br/>Proceed"]
CheckFB --> |Yes| SetPersistence["setPersistence(browserLocal)"]
SetPersistence --> Subscribe["onAuthStateChanged()"]
Subscribe --> UserChange{"User present?"}
UserChange --> |No| ClearState["Clear profile<br/>Set loading=false"]
UserChange --> |Yes| LoadProfile["Concurrent read:<br/>Firestore profile + Server state"]
LoadProfile --> MergeProfile["Normalize + merge defaults"]
MergeProfile --> Done(["Provide user + profile"])
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)

**Section sources**
- [auth-provider.tsx:171](file://meetzo/src/components/auth-provider.tsx#L171)
- [auth-provider.tsx:173-198](file://meetzo/src/components/auth-provider.tsx#L173-L198)
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [auth-provider.tsx:72-98](file://meetzo/src/components/auth-provider.tsx#L72-L98)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)
- [auth-provider.tsx:206-222](file://meetzo/src/components/auth-provider.tsx#L206-L222)
- [auth-provider.tsx:295-303](file://meetzo/src/components/auth-provider.tsx#L295-L303)

### Firebase Configuration and Availability
- Centralized Firebase config with environment variables.
- Guards against partial configuration by checking required keys.
- Exposes initialized auth and Firestore instances only when configured.

Best practices:
- Keep sensitive keys in environment variables.
- Initialize once and reuse across components.

**Section sources**
- [firebase.ts:5-26](file://meetzo/src/lib/firebase.ts#L5-L26)

### Profile Types and Normalization
- Defines the UserProfile interface and default creation logic.
- Normalizes incoming profile data to ensure type safety and consistent defaults.
- Provides a subset of fields suitable for persistence.

Security and correctness:
- Validates enums and numeric fields to prevent invalid writes.
- Ensures immutable timestamps and consistent defaults.

**Section sources**
- [profile.ts:11-127](file://meetzo/src/types/profile.ts#L11-L127)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

### Server-Side Profile Synchronization
- GET /api/account/state returns a merged patch combining profile and governance state for a given uid.
- POST /api/account/profile persists profile changes server-side and returns the resulting patch.

Resilience:
- GET gracefully returns empty patch on errors.
- POST validates presence of uid and changes.

**Section sources**
- [state.route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [profile.route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)

### Identity Verification Sessions and Token Management
Verification sessions are created server-side with secure tokens and lifetimes. They are validated via token or user context and expire automatically.

```mermaid
sequenceDiagram
participant C as "Client"
participant API as "POST /api/verification/session"
participant MS as "Meetzo Store"
participant QR as "QR Generator"
C->>API : "Create session {uid, requestedGender}"
API->>MS : "Upsert profile gender"
API->>MS : "createVerificationSession"
MS-->>API : "{id, token, expiresAt}"
API->>QR : "Generate QR code (optional)"
API-->>C : "{session, pageUrl, qrCodeDataUrl}"
Note over API,MS : "Session stored with token and expiry"
```

Validation and lifecycle:
- GET /api/verification/session supports retrieval by token or user.
- Sessions marked expired if TTL exceeded.
- Finalization endpoints accept token-validated submissions and update state accordingly.

```mermaid
flowchart TD
Create["POST /api/verification/session"] --> Store["Store session with token + expiry"]
Store --> Validate["GET /api/verification/session?<br/>sessionId&token or uid"]
Validate --> Expired{"Has expired?"}
Expired --> |Yes| MarkExpired["Mark status=expired"]
Expired --> |No| Active["Allow verification flow"]
Active --> Submit["POST /api/verification/submit or /finalize"]
Submit --> Complete["completeVerificationSession or failVerificationSession"]
Complete --> UpdateProfile["Merge profile patch"]
```

**Diagram sources**
- [session.route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [session.route.ts:109-130](file://meetzo/src/app/api/verification/session/route.ts#L109-L130)
- [meetzo-store.mjs:290-317](file://meetzo/src/shared/meetzo-store.mjs#L290-L317)
- [meetzo-store.mjs:350-379](file://meetzo/src/shared/meetzo-store.mjs#L350-L379)
- [meetzo-store.mjs:173-188](file://meetzo/src/shared/meetzo-store.mjs#L173-L188)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)

**Section sources**
- [session.route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [session.route.ts:109-130](file://meetzo/src/app/api/verification/session/route.ts#L109-L130)
- [meetzo-store.mjs:173-188](file://meetzo/src/shared/meetzo-store.mjs#L173-L188)
- [meetzo-store.mjs:290-317](file://meetzo/src/shared/meetzo-store.mjs#L290-L317)
- [meetzo-store.mjs:350-379](file://meetzo/src/shared/meetzo-store.mjs#L350-L379)
- [finalize.route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit.route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)

### Timeout Strategies and Error Handling
- Per-operation timeout pattern wraps fetch and Firestore operations to prevent indefinite waits.
- Network timeouts are enforced via AbortController and manual timers.
- Errors during profile reads or writes are caught and handled gracefully, falling back to defaults.

Graceful degradation:
- If auth is not configured, loading completes immediately.
- If server/network calls fail, UI remains responsive and profile defaults are used.

**Section sources**
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [auth-provider.tsx:72-98](file://meetzo/src/components/auth-provider.tsx#L72-L98)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)
- [auth-provider.tsx:163-167](file://meetzo/src/components/auth-provider.tsx#L163-L167)

### Secure Cookie Handling and CSRF Protection
- The client does not directly manage HTTP-only cookies for session tokens.
- Verification flows rely on short-lived tokens passed via URL parameters or form fields.
- CSRF protection posture:
  - Token-based verification endpoints require both sessionId and token.
  - Token validation ensures only authorized clients can finalize or submit verification.
  - No reliance on cookies for session continuity; tokens are transported via request bodies or URLs.

Recommendations:
- For future cookie-based sessions, ensure SameSite, Secure, and HttpOnly flags.
- Implement CSRF tokens for state-changing forms and enforce origin/referer checks.

**Section sources**
- [session.route.ts:109-130](file://meetzo/src/app/api/verification/session/route.ts#L109-L130)
- [finalize.route.ts:26-52](file://meetzo/src/app/api/verification/finalize/route.ts#L26-L52)
- [submit.route.ts:33-59](file://meetzo/src/app/api/verification/submit/route.ts#L33-L59)

### Automatic Logout Mechanisms
- On sign out, the provider clears user and profile state and calls Firebase signOut.
- Auth state subscription ensures UI reflects logged-out state promptly.

**Section sources**
- [auth-provider.tsx:295-303](file://meetzo/src/components/auth-provider.tsx#L295-L303)

### Implementation Examples
- Secure session validation: Use token-based retrieval endpoints to validate session state before allowing verification actions.
- Automatic re-authentication flows: Rely on Firebase Auth’s onAuthStateChanged to restore session state after reloads; local persistence ensures continuity.
- Session cleanup procedures: After verification completion or failure, clear draft files and update session status; ensure expired sessions are marked and surfaced to users.

**Section sources**
- [session.route.ts:109-130](file://meetzo/src/app/api/verification/session/route.ts#L109-L130)
- [finalize.route.ts:99-112](file://meetzo/src/app/api/verification/finalize/route.ts#L99-L112)
- [submit.route.ts:99-112](file://meetzo/src/app/api/verification/submit/route.ts#L99-L112)

## Dependency Analysis
```mermaid
graph LR
AP["auth-provider.tsx"] --> FP["firebase.ts"]
AP --> SSTATE["state.route.ts"]
AP --> SPRF["profile.route.ts"]
AP --> PR["profile.ts"]
AP --> MS["meetzo-store.mjs"]
VSESS["session.route.ts"] --> MS
VFNL["finalize.route.ts"] --> MS
VSUB["submit.route.ts"] --> MS
```

**Diagram sources**
- [auth-provider.tsx:22-24](file://meetzo/src/components/auth-provider.tsx#L22-L24)
- [state.route.ts:3](file://meetzo/src/app/api/account/state/route.ts#L3)
- [profile.route.ts:3](file://meetzo/src/app/api/account/profile/route.ts#L3)
- [session.route.ts:11](file://meetzo/src/app/api/verification/session/route.ts#L11)
- [finalize.route.ts:12](file://meetzo/src/app/api/verification/finalize/route.ts#L12)
- [submit.route.ts:8](file://meetzo/src/app/api/verification/submit/route.ts#L8)

**Section sources**
- [auth-provider.tsx:22-24](file://meetzo/src/components/auth-provider.tsx#L22-L24)
- [state.route.ts:3](file://meetzo/src/app/api/account/state/route.ts#L3)
- [profile.route.ts:3](file://meetzo/src/app/api/account/profile/route.ts#L3)
- [session.route.ts:11](file://meetzo/src/app/api/verification/session/route.ts#L11)
- [finalize.route.ts:12](file://meetzo/src/app/api/verification/finalize/route.ts#L12)
- [submit.route.ts:8](file://meetzo/src/app/api/verification/submit/route.ts#L8)

## Performance Considerations
- Concurrent profile reads: Client performs concurrent reads from Firestore and server to reduce latency.
- Local caching: In-memory cache with TTL reduces repeated disk I/O for the local store.
- Timeouts: Per-operation timeouts prevent UI stalls and improve responsiveness under network variability.
- Asynchronous writes: Persisting updates to server and Firestore happens after UI updates to minimize perceived latency.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Authentication not configured: UI proceeds without auth; check environment variables and initialization.
- Network timeouts: Operations abort after timeout; retry or check connectivity.
- Verification session not found: Ensure both sessionId and token are provided; verify session ownership.
- Session expired: Client should prompt user to create a new secure link; server marks sessions expired automatically.
- Profile save failures: Client falls back to defaults; check server endpoints and network.

**Section sources**
- [auth-provider.tsx:163-167](file://meetzo/src/components/auth-provider.tsx#L163-L167)
- [auth-provider.tsx:52-70](file://meetzo/src/components/auth-provider.tsx#L52-L70)
- [session.route.ts:114-124](file://meetzo/src/app/api/verification/session/route.ts#L114-L124)
- [meetzo-store.mjs:173-188](file://meetzo/src/shared/meetzo-store.mjs#L173-L188)

## Conclusion
The system achieves secure, resilient authentication and session management through:
- Browser local persistence for seamless session continuity
- Robust timeout enforcement and graceful degradation
- Token-based verification sessions with automatic expiration
- Hybrid profile storage with concurrent reads and asynchronous writes
- Strong separation of concerns between client, server, and local store

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Compliance and Best Practices Checklist
- Data minimization: Only persist necessary profile fields.
- Privacy by design: Avoid storing raw IPs; use hashed identifiers for moderation.
- Consent and transparency: Provide clear privacy and terms pages.
- Secure transport: Enforce HTTPS and secure headers.
- Least privilege: Restrict access to verification endpoints using token validation.

**Section sources**
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)