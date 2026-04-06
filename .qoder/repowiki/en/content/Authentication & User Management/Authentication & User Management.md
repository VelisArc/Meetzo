# Authentication & User Management

<cite>
**Referenced Files in This Document**
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [site-header.tsx](file://meetzo/src/components/site-header.tsx)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [page.tsx](file://meetzo/src/app/account/page.tsx)
- [page.tsx](file://meetzo/src/app/verify/[sessionId]/page.tsx)
- [layout.tsx](file://meetzo/src/app/verify/[sessionId]/layout.tsx)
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
This document explains the authentication and user management system built on Firebase Auth and Next.js App Router. It covers Firebase initialization, user session persistence, real-time user state updates, profile synchronization across client and server, and governance-driven permissions. It also documents the AuthProvider component architecture, context-based state management, and practical workflows for registration, login, and profile updates. Integration with Firebase Firestore and the server-side profile store is described, along with security considerations, common issues, and performance optimization strategies.

## Project Structure
The authentication and user management system spans client components, server APIs, and shared governance utilities:
- Firebase configuration and initialization
- AuthProvider managing user and profile state
- Client pages and components consuming the auth context
- Server routes for profile patching and governance state
- Shared governance model for premium features and moderation

```mermaid
graph TB
subgraph "Client"
L["Root Layout<br/>Providers"]
AP["AuthProvider"]
AH["Account Workspace"]
SH["Site Header"]
end
subgraph "Server"
APIP["/api/account/profile"]
APIS["/api/account/state"]
end
subgraph "Shared"
MG["meetzo-governance.mjs"]
MS["meetzo-store.mjs"]
PT["profile.ts"]
end
subgraph "Firebase"
FB["firebase.ts"]
end
L --> AP
AP --> AH
AP --> SH
AH --> APIP
AH --> APIS
APIS --> MS
APIP --> MS
AP --> PT
AP --> MG
AP --> FB
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [account-workspace.tsx:121-800](file://meetzo/src/components/account-workspace.tsx#L121-L800)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)

## Core Components
- Firebase initialization and exports for auth and Firestore
- AuthProvider: context provider for user and profile state, persistence, and actions
- Client workspace and header consuming the auth context
- Server routes for profile patching and governance state retrieval
- Governance model and store for premium features and moderation

Key responsibilities:
- Initialize Firebase only when environment variables are present
- Persist sessions in browser local storage
- Synchronize profile from Firestore and server-side patches
- Expose typed profile schema and normalization helpers
- Enforce governance rules for premium features and moderation

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Architecture Overview
The system integrates Firebase Auth for identity with a dual-source profile model:
- Firestore: user profile snapshots and merges
- Server-side store: profile patches and governance state persisted to a JSON file

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Provider as "AuthProvider"
participant Firebase as "Firebase Auth"
participant Firestore as "Firestore"
participant Server as "Next.js API"
Browser->>Provider : Mount provider
Provider->>Firebase : setPersistence(browserLocalPersistence)
Firebase-->>Provider : onAuthStateChanged(user)
alt user exists
Provider->>Firestore : getDoc(users/{uid})
Provider->>Server : GET /api/account/state?uid={uid}
Server-->>Provider : {patch}
Provider->>Provider : normalizeProfile(default + firestore + server)
Provider-->>Browser : user + profile
else user absent
Provider-->>Browser : null user + profile
end
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

## Detailed Component Analysis

### Firebase Initialization
- Reads environment variables for Firebase config
- Validates presence of required keys
- Initializes Firebase app once and exports auth and db instances
- Returns null if configuration is incomplete

```mermaid
flowchart TD
Start(["Load firebase.ts"]) --> Check["Read env vars"]
Check --> Valid{"All keys present?"}
Valid --> |No| ReturnNull["Export null auth/db"]
Valid --> |Yes| Init["Initialize Firebase app"]
Init --> Export["Export auth + db"]
ReturnNull --> End(["Done"])
Export --> End
```

**Diagram sources**
- [firebase.ts:5-26](file://meetzo/src/lib/firebase.ts#L5-L26)

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

### AuthProvider: Context-Based State Management
Responsibilities:
- Initialize persistence and subscribe to auth state changes
- Load profile from Firestore and server-side patch concurrently
- Normalize and merge profile data
- Provide actions: register, signIn, signOut, refreshProfile, updateUserProfile
- Persist profile changes to both server and Firestore

```mermaid
classDiagram
class AuthProvider {
+user : User | null
+profile : UserProfile | null
+loading : boolean
+isConfigured : boolean
+register(input)
+signIn(input)
+signOutUser()
+refreshProfile()
+updateUserProfile(changes)
}
class UserProfile {
+uid : string
+email : string?
+fullName : string
+gender : ProfileGender?
+matchPreference : MatchPreference
+isVerified : boolean
+verificationStatus : "unverified"|"failed"|"verified"
+planTier : "free"|"premium_monthly"|"premium_yearly"
+premiumStatus : "inactive"|"active"|"expired"
+moderationStatus : "clear"|"verification_suspended"|"banned"
+createdAt : string
+updatedAt : string
}
AuthProvider --> UserProfile : "manages"
```

**Diagram sources**
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

### Real-Time User Status Updates
- Subscribes to Firebase Auth state changes
- On change, sets user, loads profile, and normalizes data
- Handles unauthenticated state by clearing profile and finishing loading

```mermaid
sequenceDiagram
participant Auth as "Firebase Auth"
participant Provider as "AuthProvider"
participant Firestore as "Firestore"
participant Store as "Server Store"
Auth-->>Provider : onAuthStateChanged(user)
alt user changed
Provider->>Firestore : read Firestore profile
Provider->>Store : fetch server patch
Provider->>Provider : merge + normalize
Provider-->>UI : update context
else user null
Provider-->>UI : clear user + profile
end
```

**Diagram sources**
- [auth-provider.tsx:173-198](file://meetzo/src/components/auth-provider.tsx#L173-L198)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)

**Section sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)

### Profile Schema and Normalization
- Defines genders, match preferences, verification statuses, billing plans, premium statuses, and moderation statuses
- Provides default profile creation and normalization to ensure consistent types and defaults
- Exposes a minimal persisted subset for storage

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
enum planTier
enum premiumStatus
enum moderationStatus
string createdAt
string updatedAt
}
```

**Diagram sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

**Section sources**
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

### Governance Model and Premium Features
- Plan catalog and premium plan identifiers
- Moderation thresholds and state transitions
- Normalization of governance state and derived capabilities
- Public governance patch serialization

```mermaid
flowchart TD
Start(["Input governance state"]) --> Normalize["Normalize inputs"]
Normalize --> Active{"Active subscription?"}
Active --> |Yes| Capabilities["Enable premium features"]
Active --> |No| Reset["Reset premium flags"]
Capabilities --> Apply["Apply moderation thresholds"]
Reset --> Apply
Apply --> Output["Normalized governance state"]
```

**Diagram sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

### Server-Side Profile Store and Patches
- JSON-backed store with caching and write queue
- Upserts profile patches and computes normalized results
- Manages verification sessions, premium activation, and moderation actions
- Exposes user governance and profile patches via API

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "Next API"
participant Store as "meetzo-store.mjs"
Client->>API : POST /api/account/profile {uid, changes}
API->>Store : upsertUserProfilePatch(uid, changes)
Store-->>API : {ok, patch}
API-->>Client : {ok, patch}
Client->>API : GET /api/account/state?uid={uid}
API->>Store : getUserProfilePatch(uid)
API->>Store : getUserGovernancePatch(uid)
Store-->>API : {profilePatch, governancePatch}
API-->>Client : {ok, patch}
```

**Diagram sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

### Client Workflows: Registration, Login, and Profile Update
- Registration: creates Firebase user, sets display name, normalizes default profile, persists to server and Firestore
- Login: authenticates via Firebase
- Profile update: merges changes, updates timestamps, persists to server and Firestore

```mermaid
sequenceDiagram
participant UI as "Account Workspace"
participant Provider as "AuthProvider"
participant Firebase as "Firebase Auth"
participant Server as "Server Store"
participant Firestore as "Firestore"
UI->>Provider : register({fullName,email,password})
Provider->>Firebase : createUserWithEmailAndPassword
Firebase-->>Provider : user
Provider->>Firebase : updateProfile(displayName)
Provider->>Server : POST /api/account/profile
Provider->>Firestore : setDoc(users/{uid}, merge)
Provider-->>UI : user + profile
UI->>Provider : signIn({email,password})
Provider->>Firebase : signInWithEmailAndPassword
Firebase-->>Provider : user
Provider-->>UI : user + profile
UI->>Provider : updateUserProfile(changes)
Provider->>Server : POST /api/account/profile
Provider->>Firestore : setDoc(users/{uid}, merge)
Provider-->>UI : updated profile
```

**Diagram sources**
- [account-workspace.tsx:226-242](file://meetzo/src/components/account-workspace.tsx#L226-L242)
- [auth-provider.tsx:254-285](file://meetzo/src/components/auth-provider.tsx#L254-L285)
- [auth-provider.tsx:287-293](file://meetzo/src/components/auth-provider.tsx#L287-L293)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)

**Section sources**
- [account-workspace.tsx:226-242](file://meetzo/src/components/account-workspace.tsx#L226-L242)
- [auth-provider.tsx:254-285](file://meetzo/src/components/auth-provider.tsx#L254-L285)
- [auth-provider.tsx:287-293](file://meetzo/src/components/auth-provider.tsx#L287-L293)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)

### Verification and Identity Workspaces
- Verification session lifecycle: create, poll, and finalize
- QR-based handoff for phone verification
- Moderation and governance impacts on verification availability

```mermaid
sequenceDiagram
participant UI as "Verification Studio"
participant API as "Verification API"
participant Store as "meetzo-store.mjs"
UI->>API : POST /api/verification/session {uid, requestedGender}
API->>Store : createVerificationSession
Store-->>API : {session, pageUrl, qrCodeDataUrl}
API-->>UI : {session, pageUrl, qrCodeDataUrl}
loop Poll until verified/failed/expired
UI->>API : GET /api/verification/session?sessionId&uid
API->>Store : getVerificationSessionForUser
Store-->>API : {session}
API-->>UI : {session}
end
API->>Store : completeVerificationSession / failVerificationSession
Store-->>API : {profilePatch, session}
API-->>UI : {profilePatch, session}
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [identity-verification-studio.tsx:150-182](file://meetzo/src/components/identity-verification-studio.tsx#L150-L182)
- [meetzo-store.mjs:287-317](file://meetzo/src/shared/meetzo-store.mjs#L287-L317)
- [meetzo-store.mjs:390-440](file://meetzo/src/shared/meetzo-store.mjs#L390-L440)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

**Section sources**
- [identity-verification-studio.tsx:1-800](file://meetzo/src/components/identity-verification-studio.tsx#L1-L800)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)

## Dependency Analysis
- AuthProvider depends on Firebase auth and Firestore, profile types, and server routes
- Client pages depend on AuthProvider context
- Server routes depend on the shared store for governance and profile patches
- Governance utilities are consumed by both client and server

```mermaid
graph LR
AP["AuthProvider"] --> FB["firebase.ts"]
AP --> PT["profile.ts"]
AP --> APIP["/api/account/profile"]
AP --> APIS["/api/account/state"]
AH["Account Workspace"] --> AP
AH --> MG["meetzo-governance.mjs"]
APIP --> MS["meetzo-store.mjs"]
APIS --> MS
MS --> MG
```

**Diagram sources**
- [auth-provider.tsx:22-23](file://meetzo/src/components/auth-provider.tsx#L22-L23)
- [account-workspace.tsx:25-28](file://meetzo/src/components/account-workspace.tsx#L25-L28)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts#L3)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts#L3)
- [meetzo-store.mjs:6-12](file://meetzo/src/shared/meetzo-store.mjs#L6-L12)
- [meetzo-governance.mjs:1-12](file://meetzo/src/shared/meetzo-governance.mjs#L1-L12)

**Section sources**
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [account-workspace.tsx:1-805](file://meetzo/src/components/account-workspace.tsx#L1-L805)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

## Performance Considerations
- Concurrency: profile reads from Firestore and server patches are executed concurrently to reduce latency
- Caching: server-side store caches JSON content with TTL to minimize disk I/O
- Write queue: serialized writes prevent race conditions during profile updates
- Network timeouts: explicit timeouts for profile reads/writes to avoid hanging requests
- Persistence: browser local persistence reduces re-authentication friction

Recommendations:
- Monitor network timeouts and adjust for slow connections
- Consider optimistic UI updates for profile saves with rollback on failure
- Debounce frequent profile updates to limit write volume
- Use selective field updates to minimize Firestore write costs

**Section sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [meetzo-store.mjs:200-254](file://meetzo/src/shared/meetzo-store.mjs#L200-L254)

## Troubleshooting Guide
Common issues and resolutions:
- Missing Firebase configuration: provider displays a configuration error; ensure environment variables are set
- Authentication errors: formatted messages for invalid credentials, weak passwords, and in-use emails
- Network timeouts: profile reads/writes enforce timeouts; retry logic recommended
- Governance blocks: moderation status can prevent verification; inform users and guide appeals
- Session expiration: verification sessions expire; prompt users to recreate sessions

Debugging tips:
- Inspect context values (user, profile, loading, isConfigured) in components
- Log server responses from profile and state endpoints
- Verify Firestore security rules permit reads/writes for the user’s UID
- Confirm governance state transitions align with moderation thresholds

**Section sources**
- [account-workspace.tsx:63-83](file://meetzo/src/components/account-workspace.tsx#L63-L83)
- [auth-provider.tsx:52-70](file://meetzo/src/components/auth-provider.tsx#L52-L70)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Conclusion
The authentication and user management system combines Firebase Auth with a robust client-server profile synchronization model. AuthProvider centralizes session persistence, profile loading, and updates, while server routes and a JSON-backed store maintain governance and identity state. The design balances real-time responsiveness with reliability, offering clear pathways for registration, login, profile management, and verification workflows.

## Appendices

### Practical Examples

- User Registration
  - Inputs: full name, email, password
  - Actions: create user, set display name, normalize default profile, persist to server and Firestore
  - Outcome: authenticated user with baseline profile

- User Login
  - Inputs: email, password
  - Actions: authenticate via Firebase
  - Outcome: user and profile loaded from Firestore and server patch

- Profile Update
  - Inputs: partial profile changes
  - Actions: merge changes, update timestamps, persist to server and Firestore
  - Outcome: normalized profile reflecting updates

- Verification Flow
  - Steps: choose gender, create session, open runner (same tab/new tab/QR), upload media, submit, poll status, finalize
  - Outcomes: verified or failed state reflected in profile and governance

**Section sources**
- [auth-provider.tsx:254-285](file://meetzo/src/components/auth-provider.tsx#L254-L285)
- [auth-provider.tsx:287-293](file://meetzo/src/components/auth-provider.tsx#L287-L293)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [account-workspace.tsx:261-308](file://meetzo/src/components/account-workspace.tsx#L261-L308)
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)