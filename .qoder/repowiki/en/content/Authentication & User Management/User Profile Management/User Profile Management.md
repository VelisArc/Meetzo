# User Profile Management

<cite>
**Referenced Files in This Document**
- [profile.ts](file://meetzo/src/types/profile.ts)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [profile-api-route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [state-api-route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [verification-session-api-route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [verification-finalize-api-route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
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
This document explains the user profile management system, covering the UserProfile data model, profile normalization, and dual-persistence strategy. It details the profile schema including verification status, governance levels, premium features tracking, and personal information fields. It also explains the profile lifecycle from creation through updates, including default profile generation, normalization logic, and validation rules. The document covers the dual-persistence approach using both Firestore and server-side storage, synchronization between client and server, and conflict resolution mechanisms. Implementation examples for profile updates, batch operations, and state management across component boundaries are included, along with security considerations, privacy compliance, and performance optimization strategies.

## Project Structure
The profile management system spans TypeScript types, React components, Next.js API routes, and shared server-side storage utilities. Key areas:
- Types define the UserProfile contract and normalization helpers
- Firebase integration enables Firestore reads/writes
- Auth provider orchestrates profile hydration, updates, and persistence
- API routes expose endpoints for profile updates and state synchronization
- Shared store manages server-side state and governance logic

```mermaid
graph TB
subgraph "Client"
AP["Auth Provider<br/>auth-provider.tsx"]
AW["Account Workspace<br/>account-workspace.tsx"]
T["Types & Normalization<br/>profile.ts"]
end
subgraph "Next.js API"
PAPI["Profile PATCH API<br/>profile-api-route.ts"]
SAPI["State Sync API<br/>state-api-route.ts"]
VSAPI["Verification Session API<br/>verification-session-api-route.ts"]
VFAPI["Verification Finalize API<br/>verification-finalize-api-route.ts"]
end
subgraph "Server Storage"
MS["Meetzo Store<br/>meetzo-store.mjs"]
MG["Governance Utils<br/>meetzo-governance.mjs"]
end
subgraph "Data Layer"
FB["Firebase Firestore<br/>firebase.ts"]
end
AP --> PAPI
AP --> SAPI
AP --> FB
AW --> AP
PAPI --> MS
SAPI --> MS
VSAPI --> MS
VFAPI --> MS
MS --> MG
MS --> FB
T --> AP
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile-api-route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state-api-route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [verification-session-api-route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [verification-finalize-api-route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)

**Section sources**
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [profile-api-route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state-api-route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [verification-session-api-route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [verification-finalize-api-route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)

## Core Components
- UserProfile type and normalization: Defines the profile shape, default values, and normalization rules for incoming changes.
- Default profile generator: Creates baseline profile values for new users.
- Persistable profile projection: Produces a subset suitable for storage and transport.
- Firebase integration: Provides Firestore client initialization and configuration checks.
- Auth provider: Orchestrates profile hydration from Firestore and server state, handles updates, and persists changes.
- Server-side store: Manages local JSON-backed store for profiles, governance state, and verification sessions; exposes patch APIs.
- Governance utilities: Normalize and compute governance state, including premium plan status, moderation actions, and feature flags.
- API routes: Expose endpoints for profile PATCH, state sync, and verification session lifecycle.

**Section sources**
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [profile-api-route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state-api-route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

## Architecture Overview
The system uses a dual-persistence strategy:
- Client-side: Firestore for real-time synchronization and offline-friendly reads/writes
- Server-side: Local JSON file store for governance state, verification sessions, and profile patches

Profile synchronization occurs via:
- Initial hydration: Parallel read from Firestore and server state endpoint
- Updates: Client normalizes changes, persists to server via PATCH, and optionally to Firestore
- Governance: Server-side governance normalization and moderation thresholds applied

```mermaid
sequenceDiagram
participant C as "Client"
participant AP as "Auth Provider"
participant SAPI as "State API"
participant PAPI as "Profile PATCH API"
participant MS as "Server Store"
participant FB as "Firestore"
C->>AP : "updateUserProfile(changes)"
AP->>AP : "normalizeProfile({...changes, updatedAt})"
AP->>PAPI : "POST /api/account/profile {uid, changes}"
PAPI->>MS : "upsertUserProfilePatch(uid, changes)"
MS-->>PAPI : "patch"
PAPI-->>AP : "{ok, patch}"
AP->>FB : "setDoc(users/{uid}, toPersistedProfile(profile), {merge : true})"
AP-->>C : "updated profile"
Note over AP,SAPI : "On init, AP also calls GET /api/account/state"
```

**Diagram sources**
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [profile-api-route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:100-123](file://meetzo/src/lib/firebase.ts#L100-L123)

## Detailed Component Analysis

### UserProfile Data Model and Schema
The UserProfile type defines the canonical profile structure, including:
- Personal info: uid, email, fullName, avatar fields
- Gender and match preferences: gender, matchPreference
- Verification: isVerified, verificationStatus, verificationMethod, verificationNote, confidence, timestamps, media paths
- Avatar lock: avatarLocked
- Premium and billing: planTier, premiumStatus, activation/expiry timestamps
- Feature flags derived from governance: canUseGenderFilter, canUseSpecialReports
- Moderation: moderationStatus, moderationSummary, suspension/ban timestamps, identity counters
- Timestamps: createdAt, updatedAt

Validation and defaults:
- Default profile initializes all fields with safe defaults
- Normalization enforces allowed values and sanitizes inputs
- Persistable projection excludes non-storable fields

**Section sources**
- [profile.ts:11-85](file://meetzo/src/types/profile.ts#L11-L85)
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

### Profile Lifecycle: Creation to Updates
- Default profile generation: Called during registration and on first hydrate
- Hydration: Parallel read from Firestore and server state endpoint; normalization merges defaults, server patch, and Firestore data
- Updates: Client-side normalization, immediate UI update, asynchronous persistence to server and optional Firestore
- Conflict resolution: Server-side merge of profile patches; governance normalization ensures consistent state

```mermaid
flowchart TD
Start([User Action]) --> Merge["Normalize Changes<br/>createDefault + merge + sanitize"]
Merge --> Apply["Apply to Local State"]
Apply --> PersistServer["POST /api/account/profile"]
PersistServer --> PersistFirestore{"Firestore enabled?"}
PersistFirestore --> |Yes| WriteFS["setDoc(users/{uid}, merge)"]
PersistFirestore --> |No| SkipFS["Skip Firestore"]
WriteFS --> Done([Done])
SkipFS --> Done
```

**Diagram sources**
- [auth-provider.tsx:229-252](file://meetzo/src/components/auth-provider.tsx#L229-L252)
- [profile-api-route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [firebase.ts:100-123](file://meetzo/src/lib/firebase.ts#L100-L123)

**Section sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [profile.ts:50-85](file://meetzo/src/types/profile.ts#L50-L85)

### Dual-Persistence Strategy and Synchronization
- Firestore persistence: Used for real-time profile data and offline-first behavior
- Server-side store: Maintains governance state, verification sessions, and profile patches
- Synchronization: GET /api/account/state merges server-side profile and governance patches into a single patch for the client
- Conflict handling: Server merges incoming profile changes atomically; governance normalization resolves inconsistent states

```mermaid
sequenceDiagram
participant AP as "Auth Provider"
participant SAPI as "GET /api/account/state"
participant MS as "Server Store"
participant FB as "Firestore"
AP->>FB : "getDoc(users/{uid})"
AP->>SAPI : "fetch state"
SAPI->>MS : "getUserProfilePatch(uid)"
SAPI->>MS : "getUserGovernancePatch(uid)"
MS-->>SAPI : "profilePatch, governancePatch"
SAPI-->>AP : "{ok, patch}"
AP->>AP : "normalizeProfile(default + fbData + serverPatch)"
```

**Diagram sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [state-api-route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:269-277](file://meetzo/src/shared/meetzo-store.mjs#L269-L277)
- [meetzo-store.mjs:265-267](file://meetzo/src/shared/meetzo-store.mjs#L265-L267)

**Section sources**
- [state-api-route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:265-277](file://meetzo/src/shared/meetzo-store.mjs#L265-L277)

### Verification Workflow and Profile Updates
Verification creates a secure session, collects media, and updates profile fields upon completion or failure:
- Session creation: Validates governance, sets gender, generates session with QR code
- Finalization: Runs verification engine, updates session status, and applies profile changes
- Profile updates: Sets verification fields, locks avatar, updates timestamps

```mermaid
sequenceDiagram
participant C as "Client"
participant VSAPI as "POST /api/verification/session"
participant VFAPI as "POST /api/verification/finalize"
participant MS as "Server Store"
participant AP as "Auth Provider"
C->>VSAPI : "Create session {uid, requestedGender}"
VSAPI->>MS : "createVerificationSession"
MS-->>VSAPI : "session + qrCodeDataUrl"
VSAPI-->>C : "{session, qrCodeDataUrl}"
C->>VFAPI : "Finalize {sessionId, token, requestedGender}"
VFAPI->>MS : "completeVerificationSession / failVerificationSession"
MS-->>VFAPI : "{session, profilePatch}"
VFAPI-->>C : "{session, patch}"
C->>AP : "refreshProfile()"
```

**Diagram sources**
- [verification-session-api-route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [verification-finalize-api-route.ts:20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [auth-provider.tsx:206-222](file://meetzo/src/components/auth-provider.tsx#L206-L222)

**Section sources**
- [verification-session-api-route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [verification-finalize-api-route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

### Governance and Premium Features Tracking
Governance utilities manage plan tiers, billing status, moderation thresholds, and derived feature flags:
- Plan catalog and premium detection
- Normalization of governance state with defaults and validation
- Moderation thresholds: automatic suspension and banning based on identity report counts
- Derived flags: canUseGenderFilter and canUseSpecialReports depend on active premium and clear moderation status

```mermaid
flowchart TD
In([Input State]) --> Norm["normalizeGovernanceState()"]
Norm --> CheckSub["Check active subscription"]
CheckSub --> Flags["Set feature flags:<br/>canUseGenderFilter,<br/>canUseSpecialReports"]
Norm --> Thresholds["applyModerationThresholds()"]
Thresholds --> Action{"Action?"}
Action --> |Ban| Ban["Set moderationStatus=banned,<br/>summary, timestamps"]
Action --> |Suspend| Suspend["Set moderationStatus=verification_suspended,<br/>timestamps"]
Action --> |None| Clear["No action"]
Ban --> Out([Normalized State])
Suspend --> Out
Clear --> Out
```

**Diagram sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-233)

### Batch Operations and State Management
- Batch profile updates: Client-side normalization followed by a single PATCH request to the server
- Server-side atomicity: Store operations are wrapped in a write queue to ensure serialized writes
- Governance and verification sessions: Server maintains separate buckets for reports and sessions, enabling batch-like operations per user

Implementation references:
- Profile PATCH endpoint and handler
- Server store write queue and mutation pattern
- Governance state updates and moderation thresholds

**Section sources**
- [profile-api-route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

## Dependency Analysis
The system exhibits layered dependencies:
- Types depend on no external modules
- Auth provider depends on types, Firebase, and API routes
- API routes depend on server store utilities
- Server store depends on governance utilities and filesystem
- Firestore is optional; when not configured, client falls back gracefully

```mermaid
graph LR
T["profile.ts"] --> AP["auth-provider.tsx"]
FB["firebase.ts"] --> AP
PAPI["profile-api-route.ts"] --> MS["meetzo-store.mjs"]
SAPI["state-api-route.ts"] --> MS
VSAPI["verification-session-api-route.ts"] --> MS
VFAPI["verification-finalize-api-route.ts"] --> MS
MS --> MG["meetzo-governance.mjs"]
AP --> PAPI
AP --> SAPI
AP --> FB
```

**Diagram sources**
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile-api-route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state-api-route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [verification-session-api-route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [verification-finalize-api-route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Performance Considerations
- Network timeouts: Client enforces 4.5s timeouts for profile operations to avoid blocking UI
- Parallel hydration: Reads from Firestore and server state run concurrently to minimize latency
- Local caching: Server store caches JSON file contents with TTL to reduce disk I/O
- Atomic writes: Write queue prevents race conditions during concurrent updates
- Conditional Firestore writes: Only performed when Firebase is configured

Recommendations:
- Monitor API latency and adjust timeouts based on deployment
- Consider debouncing frequent profile updates in UI components
- Use optimistic updates with rollback on server errors
- Cache frequently accessed governance state on the client

**Section sources**
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [meetzo-store.mjs:18-35](file://meetzo/src/shared/meetzo-store.mjs#L18-L35)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)

## Troubleshooting Guide
Common issues and resolutions:
- Missing Firebase configuration: When environment variables are absent, Firestore is disabled; client continues using server state
- Profile PATCH failures: Server validates uid and changes; ensure both are present and properly formatted
- Verification session errors: Sessions must be pending; expired sessions are auto-cleared and marked failed
- Governance conflicts: Server normalization ensures consistent state; moderation thresholds trigger automatic actions
- Timeout errors: Client enforces network timeouts; retry logic should be implemented at the UI level

Operational checks:
- Verify environment variables for Firebase
- Confirm API endpoints are reachable
- Inspect server logs for store write errors
- Validate governance thresholds and moderation summaries

**Section sources**
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)
- [profile-api-route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:390-440](file://meetzo/src/shared/meetzo-store.mjs#L390-L440)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Conclusion
The user profile management system combines a robust data model, strict normalization, and a dual-persistence strategy to deliver reliable, scalable profile handling. The client-server architecture leverages Firestore for real-time synchronization and a server-side JSON store for governance and verification workflows. The system enforces validation, derives feature flags from governance, and provides clear pathways for updates, verification, and moderation. With careful attention to performance and error handling, the system supports smooth user experiences while maintaining data integrity and compliance.