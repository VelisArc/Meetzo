# Profile Persistence & Synchronization

<cite>
**Referenced Files in This Document**
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [index.js](file://meetzo/server/index.js)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [package.json](file://meetzo/package.json)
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
This document explains the profile persistence and synchronization mechanisms in the application. It covers the dual-persistence strategy that combines Firestore database storage with a server-side state store and API endpoints. It documents the toPersistedProfile function that prepares profiles for database storage by filtering out sensitive or computed fields, details the profile API endpoints, and describes state synchronization between client and server, including conflict resolution and optimistic updates. Real-time synchronization patterns using Socket.IO are also covered, along with examples of update workflows, batch operations, error handling strategies, and performance optimization techniques.

## Project Structure
The profile system spans client-side React components, Next.js API routes, a server-side state store, and a real-time server powered by Socket.IO. The key areas are:
- Client-side profile lifecycle and persistence: [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- Types and normalization utilities: [profile.ts](file://meetzo/src/types/profile.ts)
- Firebase integration: [firebase.ts](file://meetzo/src/lib/firebase.ts)
- Server-side profile API: [route.ts](file://meetzo/src/app/api/account/profile/route.ts), [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- Server-side state store: [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- Real-time server: [index.js](file://meetzo/server/index.js)
- Real-time client connector: [socket.ts](file://meetzo/src/lib/socket.ts)
- Governance and plan state: [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

```mermaid
graph TB
subgraph "Client"
AP["Auth Provider<br/>(auth-provider.tsx)"]
TYPES["Types & Utils<br/>(profile.ts)"]
FIRE["Firebase<br/>(firebase.ts)"]
SOCK["Socket Client<br/>(socket.ts)"]
UI["Account Workspace<br/>(account-workspace.tsx)"]
end
subgraph "Next.js API"
API_PROFILE["POST /api/account/profile<br/>(route.ts)"]
API_STATE["GET /api/account/state<br/>(route.ts)"]
end
subgraph "Server"
STORE["Server Store<br/>(meetzo-store.mjs)"]
GOV["Governance<br/>(meetzo-governance.mjs)"]
RT_SERVER["Realtime Server<br/>(index.js)"]
end
FIRE --> AP
TYPES --> AP
AP --> API_PROFILE
AP --> API_STATE
API_PROFILE --> STORE
API_STATE --> STORE
STORE --> GOV
AP --> SOCK
SOCK --> RT_SERVER
UI --> AP
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Core Components
- Dual-persistence strategy:
  - Firestore: per-user profile documents for immediate reads/writes and offline-friendly caching.
  - Server-side state store: JSON-backed store that persists normalized profile patches and governs user state.
- toPersistedProfile: a selector function that extracts only the fields suitable for Firestore storage, excluding sensitive or computed fields.
- Profile API endpoints:
  - POST /api/account/profile: Upserts a profile patch for a given uid.
  - GET /api/account/state: Returns a combined governance and profile patch for a given uid.
- Client synchronization:
  - Optimistic updates: UI reflects changes immediately upon user actions.
  - Conflict resolution: Server merges incoming changes with stored state; client normalizes and reconciles on refresh.
- Real-time synchronization:
  - Socket.IO server maintains queues and rooms; client connects via socket.ts and participates in matchmaking flows.

**Section sources**
- [auth-provider.tsx:72-156](file://meetzo/src/components/auth-provider.tsx#L72-L156)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Architecture Overview
The profile lifecycle integrates client-side optimistic updates with server-side persistence and reconciliation. Firestore ensures fast reads/writes and offline resilience; the server-side store centralizes normalization, merging, and governance state. Real-time synchronization complements profile updates by enabling immediate peer communication.

```mermaid
sequenceDiagram
participant UI as "UI Component<br/>(account-workspace.tsx)"
participant Auth as "Auth Provider<br/>(auth-provider.tsx)"
participant API as "Next.js API<br/>(route.ts)"
participant Store as "Server Store<br/>(meetzo-store.mjs)"
participant DB as "Firestore<br/>(firebase.ts)"
participant RT as "Realtime Server<br/>(index.js)"
UI->>Auth : "updateUserProfile(changes)"
Auth->>Auth : "normalizeProfile(...) + set optimistic state"
Auth->>API : "POST /api/account/profile {uid, changes}"
API->>Store : "upsertUserProfilePatch(uid, changes)"
Store-->>API : "normalized patch"
API-->>Auth : "{ok, patch}"
Auth->>DB : "setDoc(users/{uid}, toPersistedProfile(...), {merge})"
Auth-->>UI : "updated profile"
Note over Auth,DB : "Firestore write is fire-and-forget after optimistic UI update"
UI->>RT : "join_queue / send_message / typing"
RT-->>UI : "match_found / receive_message / stranger_typing"
```

**Diagram sources**
- [account-workspace.tsx:244-259](file://meetzo/src/components/account-workspace.tsx#L244-L259)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Detailed Component Analysis

### toPersistedProfile Function
Purpose:
- Prepare a profile payload suitable for Firestore storage by selecting only persisted-safe fields and excluding sensitive or computed data.

Behavior highlights:
- Selects core identity and verification fields appropriate for long-term storage.
- Excludes fields that are derived, internal, or sensitive (e.g., moderation timestamps, counters, or plan metadata not intended for public storage).
- Returns a partial profile shape validated against the user profile type.

```mermaid
flowchart TD
Start(["Call toPersistedProfile(profile)"]) --> Build["Initialize result object"]
Build --> AddUID["Add uid"]
AddUID --> AddEmail["Add email"]
AddEmail --> AddName["Add fullName"]
AddName --> AddDemographics["Add gender, matchPreference"]
AddDemographics --> AddVerification["Add verification fields"]
AddVerification --> AddMedia["Add avatarUrl, avatarLocked"]
AddMedia --> AddTimestamps["Add createdAt, updatedAt"]
AddTimestamps --> Done(["Return filtered profile"])
```

**Diagram sources**
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

**Section sources**
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

### Client-Side Profile Lifecycle
Responsibilities:
- Read profile from Firestore and server-side patch in parallel during initialization.
- Normalize and merge defaults, Firestore data, and server patch into a single UserProfile.
- On updates, compute optimistic state, persist to server via POST /api/account/profile, and sync to Firestore.

Key flows:
- Registration and initial seeding:
  - Normalize default profile, persist to server, and seed Firestore with toPersistedProfile.
- Update profile:
  - Merge changes with current profile, set optimistic UI state, persist to server, and optionally persist to Firestore.

```mermaid
sequenceDiagram
participant C as "Client"
participant F as "Firestore"
participant S as "Server Store"
participant A as "API /api/account/profile"
C->>F : "getDoc(users/{uid})"
C->>A : "GET /api/account/state?uid={uid}"
A->>S : "getUserProfilePatch(uid)"
S-->>A : "patch"
A-->>C : "{patch}"
C->>C : "normalizeProfile(default + firestore + server)"
C->>A : "POST /api/account/profile {uid, changes}"
A->>S : "upsertUserProfilePatch(uid, changes)"
S-->>A : "normalized patch"
A-->>C : "{ok, patch}"
C->>F : "setDoc(users/{uid}, toPersistedProfile(updated))"
```

**Diagram sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

### Server-Side Profile API Endpoints
- POST /api/account/profile
  - Validates uid and changes.
  - Calls upsertUserProfilePatch to merge and normalize changes.
  - Returns normalized patch for client reconciliation.
- GET /api/account/state
  - Fetches governance and profile patches for a uid.
  - Merges them into a single patch returned to the client.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "Next.js API"
participant Store as "Server Store"
Client->>API : "POST /api/account/profile {uid, changes}"
API->>API : "validate uid and changes"
API->>Store : "upsertUserProfilePatch(uid, changes)"
Store-->>API : "normalized patch"
API-->>Client : "{ok, patch}"
Client->>API : "GET /api/account/state?uid={uid}"
API->>Store : "getUserProfilePatch(uid)"
Store-->>API : "profile patch"
API->>Store : "getUserGovernancePatch(uid)"
Store-->>API : "governance patch"
API-->>Client : "{ok, patch : {...profile, ...governance}}"
```

**Diagram sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:269-285](file://meetzo/src/shared/meetzo-store.mjs#L269-L285)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:269-285](file://meetzo/src/shared/meetzo-store.mjs#L269-L285)

### Server-Side State Store and Normalization
- mergeUserProfilePatch:
  - Merges previous and incoming changes, preserving createdAt and setting updatedAt.
  - Ensures createdAt is preserved from existing state.
- normalizeProfilePatch:
  - Whitelists allowed fields and validates types for safe persistence.
- withStore:
  - Serializes writes to avoid race conditions; caches store for short TTL.

```mermaid
flowchart TD
Start(["mergeUserProfilePatch(uid, patch)"]) --> Prev["Normalize previous patch"]
Prev --> Merge["Merge previous + incoming + timestamps"]
Merge --> Write["Write to store.profiles[uid]"]
Write --> Return(["Return next patch"])
```

**Diagram sources**
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)

**Section sources**
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)
- [meetzo-store.mjs:240-254](file://meetzo/src/shared/meetzo-store.mjs#L240-L254)

### Real-Time Synchronization with Socket.IO
- Client:
  - Resolves socket URL based on environment and host; configures transports, timeouts, and reconnection.
- Server:
  - Maintains connected users, waiting queues, and rooms.
  - Validates user profiles and governance state before allowing queue participation.
  - Emits events for matches, messages, typing, and WebRTC signaling.

```mermaid
sequenceDiagram
participant Client as "Client Socket<br/>(socket.ts)"
participant Server as "Socket.IO Server<br/>(index.js)"
Client->>Server : "connect"
Client->>Server : "join_queue {mode, profile, filters}"
Server->>Server : "normalize profile + filters"
Server->>Server : "check governance block"
alt "blocked"
Server-->>Client : "queue_error"
else "allowed"
Server->>Server : "add to queue or pair"
Server-->>Client : "waiting / match_found"
end
Client->>Server : "send_message / typing / webrtc_signal"
Server-->>Client : "receive_message / stranger_typing / webrtc_signal"
```

**Diagram sources**
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

**Section sources**
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

### Conflict Resolution and Optimistic Updates
- Optimistic updates:
  - UI sets local state immediately upon user actions.
- Server merges:
  - Incoming changes are normalized and merged with stored state; createdAt preserved, updatedAt updated.
- Client reconciliation:
  - On successful server response, client may re-normalize to ensure consistency.
- Real-time conflicts:
  - Real-time events are additive; server-side logic prevents incompatible pairing and enforces moderation blocks.

```mermaid
flowchart TD
OptUpd["Optimistic UI Update"] --> Persist["Persist to Server"]
Persist --> Merge["Server Merge & Normalize"]
Merge --> FirestoreWrite["Firestore Write (fire-and-forget)"]
Merge --> Notify["Notify Client (if applicable)"]
Notify --> Reconcile["Client Re-normalize"]
```

**Diagram sources**
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

### Examples of Profile Update Workflows
- Single-field update:
  - User changes display name; client computes optimistic profile, persists to server, and syncs to Firestore.
- Batch-like updates:
  - Multiple settings changes are merged locally and sent as a single patch to the server endpoint.
- Real-time impact:
  - Updated profile fields (e.g., avatarUrl, gender) influence real-time matching preferences and messaging.

**Section sources**
- [account-workspace.tsx:244-259](file://meetzo/src/components/account-workspace.tsx#L244-L259)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)

## Dependency Analysis
- Client depends on:
  - Firebase SDK for Firestore operations.
  - Socket.IO client for real-time connectivity.
  - Next.js API routes for server-side persistence.
- Server depends on:
  - Express and Socket.IO for real-time orchestration.
  - Local JSON store for normalized profile and governance state.
  - Governance utilities for plan and moderation logic.

```mermaid
graph LR
UI["auth-provider.tsx"] --> API["route.ts (profile/state)"]
API --> STORE["meetzo-store.mjs"]
UI --> FIRE["firebase.ts"]
UI --> SOCK["socket.ts"]
SOCK --> RT["index.js"]
STORE --> GOV["meetzo-governance.mjs"]
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)

**Section sources**
- [package.json:14-31](file://meetzo/package.json#L14-L31)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Performance Considerations
- Parallel reads:
  - Client reads Firestore profile and server patch concurrently to minimize latency.
- Short-lived cache:
  - Server store caches JSON store with a small TTL to reduce disk I/O.
- Fire-and-forget writes:
  - Firestore writes occur after optimistic UI updates to reduce perceived latency.
- Transport selection:
  - Socket.IO client prefers WebSocket with polling fallback and configurable reconnection.
- Queue pruning:
  - Realtime server prunes disconnected or mismatched users from queues to maintain responsiveness.

**Section sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [meetzo-store.mjs:200-232](file://meetzo/src/shared/meetzo-store.mjs#L200-L232)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [index.js:124-135](file://meetzo/server/index.js#L124-L135)

## Troubleshooting Guide
Common issues and remedies:
- Missing Firebase configuration:
  - If Firebase is not configured, client falls back to default profiles and skips Firestore operations.
- Network timeouts:
  - Client applies timeouts to Firestore and server requests; failures are handled gracefully by reverting to defaults.
- Server-side validation errors:
  - API endpoints return 400 if uid or changes are missing; client should guard inputs.
- Real-time queue errors:
  - Server emits queue_error with a descriptive message; client should surface and retry as needed.
- Governance blocks:
  - Realtime join is denied if moderation status requires it; client should inform the user.

**Section sources**
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)
- [auth-provider.tsx:56-70](file://meetzo/src/components/auth-provider.tsx#L56-L70)
- [route.ts:10-12](file://meetzo/src/app/api/account/profile/route.ts#L10-L12)
- [index.js:426-429](file://meetzo/server/index.js#L426-L429)

## Conclusion
The profile system employs a robust dual-persistence model: Firestore for immediate, resilient reads/writes and a server-side store for normalized, governed state. The toPersistedProfile function ensures safe, minimal persistence to Firestore. Client-side optimistic updates improve responsiveness, while server-side merges and governance logic provide consistency and safety. Real-time synchronization via Socket.IO enhances user experience by enabling immediate peer interactions. Together, these patterns deliver a scalable, performant, and user-friendly profile lifecycle.