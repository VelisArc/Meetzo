# Profile Creation & Normalization

<cite>
**Referenced Files in This Document**
- [profile.ts](file://meetzo/src/types/profile.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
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
This document explains the profile creation and normalization pipeline in the application. It focuses on:
- How initial user profiles are generated from authentication seeds via createDefaultProfile
- How partial profile updates are merged with defaults and validated via normalizeProfile
- The AuthSeed interface and how Firebase authentication data maps to profile initialization
- Field-level normalization logic, including enum validation, type coercion, and default fallbacks
- End-to-end lifecycle from user registration to profile readiness
- Data integrity checks and validation rules applied during normalization

## Project Structure
The profile system spans TypeScript types and functions, React components, and Next.js API routes backed by a local store module:
- Types and normalization logic live in a dedicated type module
- The React provider orchestrates profile reads, writes, and persistence
- API routes expose endpoints to persist and fetch profile patches
- A shared store module normalizes and merges profile changes

```mermaid
graph TB
subgraph "Client"
AP["AuthProvider<br/>React Component"]
TS["Types & Functions<br/>profile.ts"]
end
subgraph "Next.js API"
PRoute["POST /api/account/profile<br/>route.ts"]
SRoute["GET /api/account/state<br/>route.ts"]
end
subgraph "Shared Store"
Store["meetzo-store.mjs"]
end
subgraph "External Services"
FB["Firebase Auth & Firestore"]
end
AP --> TS
AP --> PRoute
AP --> SRoute
PRoute --> Store
SRoute --> Store
AP --> FB
```

**Diagram sources**
- [auth-provider.tsx:158-274](file://meetzo/src/components/auth-provider.tsx#L158-L274)
- [profile.ts:50-163](file://meetzo/src/types/profile.ts#L50-L163)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

**Section sources**
- [profile.ts:50-163](file://meetzo/src/types/profile.ts#L50-L163)
- [auth-provider.tsx:158-274](file://meetzo/src/components/auth-provider.tsx#L158-L274)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

## Core Components
- AuthSeed: Minimal authentication data passed to profile creators
- createDefaultProfile: Produces a fully initialized UserProfile with safe defaults
- normalizeProfile: Merges partial updates with defaults and enforces strict validation
- toPersistedProfile: Extracts a minimal subset suitable for persistence
- AuthProvider: Orchestrates profile lifecycle in the client
- API routes: Persist and fetch profile patches
- Shared store: Normalizes and merges profile patches

**Section sources**
- [profile.ts:44-85](file://meetzo/src/types/profile.ts#L44-L85)
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:37-90](file://meetzo/src/shared/meetzo-store.mjs#L37-L90)

## Architecture Overview
The profile lifecycle integrates Firebase authentication, client-side normalization, and server-backed persistence:

```mermaid
sequenceDiagram
participant U as "User"
participant C as "AuthProvider"
participant F as "Firebase Auth/Firestore"
participant APIP as "POST /api/account/profile"
participant APIS as "GET /api/account/state"
participant S as "meetzo-store.mjs"
U->>C : "Register/sign in"
C->>F : "Auth operations"
C->>C : "createDefaultProfile(user)"
C->>APIS : "Fetch server patch"
APIS-->>C : "{ patch }"
C->>C : "normalizeProfile({defaults, serverPatch, localUpdates})"
C->>APIP : "Persist changes"
APIP->>S : "upsertUserProfilePatch(uid, changes)"
S-->>APIP : "Normalized patch"
APIP-->>C : "{ ok, patch }"
C->>F : "Write to Firestore (merge)"
C-->>U : "Ready profile"
```

**Diagram sources**
- [auth-provider.tsx:254-274](file://meetzo/src/components/auth-provider.tsx#L254-L274)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)

## Detailed Component Analysis

### AuthSeed and Authentication Mapping
- AuthSeed carries the essential authentication identifiers used to bootstrap profiles:
  - uid: Unique user identifier
  - email: Email address (nullable)
  - displayName: Optional display name (nullable)
- These fields are propagated into the profile’s uid and email, while displayName is used to prefill fullName.

**Section sources**
- [profile.ts:44-48](file://meetzo/src/types/profile.ts#L44-L48)
- [auth-provider.tsx:254-274](file://meetzo/src/components/auth-provider.tsx#L254-L274)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

### createDefaultProfile: Initial Profile Generation
- Purpose: Construct a fully populated UserProfile from AuthSeed with safe defaults
- Behavior:
  - uid and email are copied from the AuthSeed
  - fullName is trimmed displayName or empty string
  - All nullable fields default to null
  - Flags and booleans default to false
  - Enum-like fields default to safe baseline values
  - Timestamps createdAt and updatedAt are set to the current ISO string
- Defaults summary:
  - Gender: null
  - Match preference: everyone
  - Verified flags: false
  - Verification status: unverified
  - Avatar locked: false
  - Plan tier: free
  - Premium status: inactive
  - Moderation status: clear
  - Identity counters: 0
  - All timestamps: current ISO string

**Section sources**
- [profile.ts:50-85](file://meetzo/src/types/profile.ts#L50-L85)

### normalizeProfile: Merge, Validate, and Sanitize
- Purpose: Merge partial updates with defaults and enforce strict validation
- Strategy:
  - Base profile is derived from createDefaultProfile(user)
  - Spread incoming partial data on top of base
  - Override immutable fields (uid, email) from AuthSeed
  - Field-specific normalization:
    - fullName: string or fallback to base
    - gender: enum validation against profileGenders or fallback
    - matchPreference: enum validation against matchPreferences or fallback
    - isVerified, avatarLocked, canUseGenderFilter, canUseSpecialReports: coerced to boolean
    - verificationStatus: allow verified or failed; otherwise fallback
    - planTier: allow premium_monthly or premium_yearly; otherwise fallback
    - premiumStatus: allow active or expired; otherwise fallback
    - premiumActivatedAt/premiumExpiresAt/verificationCompletedAt/verificationSuspendedAt/bannedAt/createdAt/updatedAt: require string or fallback
    - moderationStatus: allow verification_suspended or banned; otherwise fallback
    - moderationSummary: string or fallback
    - identityReportCount/identityStrikeCount: finite number or 0
- Outcome: A fully normalized UserProfile guaranteed to conform to type constraints

```mermaid
flowchart TD
Start(["normalizeProfile(data, user)"]) --> Base["Create base from createDefaultProfile(user)"]
Base --> Merge["Spread incoming data on top of base"]
Merge --> Override["Override uid/email from user"]
Override --> Fields["Normalize each field:<br/>- fullName: string or base<br/>- gender: enum or null<br/>- matchPreference: enum or 'everyone'<br/>- isVerified: boolean<br/>- verificationStatus: 'verified'/'failed' or base<br/>- avatarLocked: boolean<br/>- planTier: enum or 'free'<br/>- premiumStatus: enum or 'inactive'<br/>- premium* and timestamps: string or base<br/>- moderationStatus: enum or 'clear'<br/>- moderationSummary: string or null<br/>- identity counters: finite or 0"]
Fields --> Return(["Return normalized UserProfile"])
```

**Diagram sources**
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)

**Section sources**
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)

### toPersistedProfile: Persistence Subset
- Purpose: Extract a minimal subset of the profile suitable for persistence
- Includes: uid, email, fullName, gender, matchPreference, isVerified, verification fields, avatar fields, timestamps
- Excludes: internal counters and governance-only fields

**Section sources**
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

### Client Lifecycle: Registration to Ready Profile
- Registration:
  - Create user with Firebase Auth
  - Optionally update displayName
  - Build profile with createDefaultProfile and override fullName from form input
  - Set user and profile in context
- Profile read:
  - Fetch Firestore profile (if exists) and server patch
  - Merge defaults, Firestore data, and server patch
  - Normalize to a single UserProfile
- Updates:
  - Merge partial changes with current profile and normalize
  - Persist to server and Firestore
  - Update context state

```mermaid
sequenceDiagram
participant R as "Register Flow"
participant C as "AuthProvider"
participant F as "Firebase"
participant API as "POST /api/account/profile"
participant FS as "Firestore"
R->>F : "createUserWithEmailAndPassword"
R->>F : "updateProfile(displayName)"
R->>C : "normalizeProfile({defaults, fullName})"
C-->>R : "Set user & profile"
C->>FS : "Seed Firestore with toPersistedProfile(default)"
C->>API : "Persist changes"
API-->>C : "OK"
```

**Diagram sources**
- [auth-provider.tsx:254-274](file://meetzo/src/components/auth-provider.tsx#L254-L274)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)

**Section sources**
- [auth-provider.tsx:254-274](file://meetzo/src/components/auth-provider.tsx#L254-L274)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)

### Server Patching and Governance Coexistence
- Server patch endpoint:
  - Accepts uid and changes
  - Upserts a normalized profile patch via meetzo-store.mjs
- State endpoint:
  - Returns combined profile and governance patches for the user
- Local store normalization:
  - Ensures only allowed fields and types are persisted
  - Maintains createdAt and updatedAt semantics

```mermaid
sequenceDiagram
participant C as "AuthProvider"
participant API as "GET /api/account/state"
participant S as "meetzo-store.mjs"
C->>API : "GET /api/account/state?uid=..."
API->>S : "getUserProfilePatch(uid)"
S-->>API : "Normalized profile patch"
API-->>C : "{ patch }"
C->>C : "normalizeProfile({defaults, serverPatch, localUpdates})"
```

**Diagram sources**
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:269-277](file://meetzo/src/shared/meetzo-store.mjs#L269-L277)
- [meetzo-store.mjs:37-90](file://meetzo/src/shared/meetzo-store.mjs#L37-L90)

**Section sources**
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:269-277](file://meetzo/src/shared/meetzo-store.mjs#L269-L277)
- [meetzo-store.mjs:37-90](file://meetzo/src/shared/meetzo-store.mjs#L37-L90)

## Dependency Analysis
- Types module depends on:
  - profileGenders and matchPreferences arrays for enum validation
  - AuthSeed interface for user inputs
- AuthProvider depends on:
  - Types module for createDefaultProfile and normalizeProfile
  - API routes for persistence and state fetching
  - Firebase for user and Firestore operations
- API routes depend on:
  - meetzo-store.mjs for upsert and retrieval of profile patches
- meetzo-store.mjs depends on:
  - Local file-backed store for persistence
  - normalizeProfilePatch for sanitization

```mermaid
graph LR
TS["profile.ts"] --> AP["auth-provider.tsx"]
TS --> PRoute["POST /api/account/profile/route.ts"]
TS --> SRoute["GET /api/account/state/route.ts"]
AP --> PRoute
AP --> SRoute
PRoute --> Store["meetzo-store.mjs"]
SRoute --> Store
AP --> FB["firebase.ts"]
```

**Diagram sources**
- [profile.ts:50-163](file://meetzo/src/types/profile.ts#L50-L163)
- [auth-provider.tsx:158-274](file://meetzo/src/components/auth-provider.tsx#L158-L274)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [profile.ts:50-163](file://meetzo/src/types/profile.ts#L50-L163)
- [auth-provider.tsx:158-274](file://meetzo/src/components/auth-provider.tsx#L158-L274)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Performance Considerations
- Minimizing redundant writes:
  - Use toPersistedProfile to limit payload size
  - Batch updates and avoid frequent network calls
- Efficient normalization:
  - Keep validation logic O(n) per field; avoid repeated conversions
- Network timeouts:
  - Apply conservative timeouts for Firestore and API calls
- Caching:
  - Reuse normalized results when inputs are unchanged

## Troubleshooting Guide
Common issues and resolutions:
- Missing uid or changes in persistence:
  - The profile endpoint validates presence of uid and changes; ensure both are provided
- Unexpected field types:
  - normalizeProfile coerces booleans and numeric counters; verify inputs are strings or numbers when applicable
- Enum mismatches:
  - Only allowed enum values are accepted; invalid values fall back to defaults
- Empty or missing displayName:
  - fullName defaults to empty string; ensure to trim inputs before normalization
- Timestamp inconsistencies:
  - updatedAt must be a string; ensure it is set on every update
- Server patch not applied:
  - Confirm state endpoint returns a patch; otherwise defaults are used

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)

## Conclusion
The profile system establishes a robust, type-safe foundation for user profiles:
- AuthSeed cleanly maps to initial profiles
- createDefaultProfile ensures a complete baseline
- normalizeProfile rigorously validates and coerces updates
- Persistence and state endpoints maintain data integrity
Together, these components deliver predictable behavior across registration, updates, and runtime usage.