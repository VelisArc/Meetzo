# Authentication Flow & State Management

<cite>
**Referenced Files in This Document**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [account-layout.tsx](file://meetzo/src/app/account/layout.tsx)
- [chat-access-gate.tsx](file://meetzo/src/components/chat-access-gate.tsx)
- [profile route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [state route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account page.tsx](file://meetzo/src/app/account/page.tsx)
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
This document explains the authentication flow and state management in the project, centered on the AuthProvider component and context-based state handling. It covers the complete lifecycle from Firebase Auth initialization through user session establishment, profile synchronization, and real-time state updates. It also documents the authentication state machine, context provider pattern, state normalization functions, timeout handling for network operations, and practical examples for authentication guards and protected routes. Finally, it addresses common authentication issues such as session expiration, concurrent login detection, and state synchronization between client and server components.

## Project Structure
The authentication system is built around a single client-side provider that subscribes to Firebase Auth state and maintains normalized user profile state. The provider integrates with Firestore and a Next.js API backend to synchronize profile data and governance state.

```mermaid
graph TB
subgraph "Client"
L["Root Layout<br/>AuthProvider"]
P["AuthProvider<br/>(auth-provider.tsx)"]
U["useAppAuth()<br/>(hook)"]
W["AccountWorkspace<br/>(account-workspace.tsx)"]
G["Chat Access Gate<br/>(chat-access-gate.tsx)"]
end
subgraph "Firebase Services"
F["Firebase Auth<br/>(firebase.ts)"]
FS["Firestore<br/>(firebase.ts)"]
end
subgraph "Next.js API"
PR["Profile API<br/>(/api/account/profile)"]
SR["State API<br/>(/api/account/state)"]
end
subgraph "Server Store"
MS["Meetzo Store<br/>(meetzo-store.mjs)"]
end
L --> P
P --> F
P --> FS
P --> PR
P --> SR
PR --> MS
SR --> MS
W --> U
G --> U
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [profile route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [account-workspace.tsx:121-125](file://meetzo/src/components/account-workspace.tsx#L121-L125)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Core Components
- AuthProvider: Initializes Firebase, subscribes to auth state, normalizes profile data, and exposes authentication actions via context.
- useAppAuth: Hook to consume authentication context and state.
- Firebase integration: Provides auth and Firestore instances conditionally based on environment configuration.
- Profile APIs: Next.js API routes to persist and fetch profile/governance patches.
- Meetzo Store: Server-side store for user governance and profile patches.

Key responsibilities:
- Initialize Firebase and Firestore only when configured.
- Subscribe to Firebase Auth state changes and hydrate profile from Firestore and server state.
- Normalize and merge profile data from multiple sources.
- Expose register, signIn, signOut, refreshProfile, and updateUserProfile actions.
- Enforce timeouts for network operations and handle errors gracefully.

**Section sources**
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:14-26](file://meetzo/src/lib/firebase.ts#L14-L26)
- [profile route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [state route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)

## Architecture Overview
The authentication architecture combines client-side context management with server-side synchronization. The provider listens to Firebase Auth state, reads profile data from Firestore and the server state endpoint, merges and normalizes it, and exposes a cohesive authentication surface to components.

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Provider as "AuthProvider"
participant Firebase as "Firebase Auth"
participant Firestore as "Firestore"
participant Server as "Next.js API"
Browser->>Provider : Mount provider
Provider->>Firebase : onAuthStateChanged()
Firebase-->>Provider : Auth state change
alt Unauthenticated
Provider->>Provider : Clear profile, stop loading
else Authenticated
Provider->>Provider : Set loading=true
Provider->>Firestore : Read user profile
Provider->>Server : GET /api/account/state?uid=...
Server-->>Provider : {patch}
Provider->>Provider : Merge + normalize profile
Provider->>Provider : Set profile, set loading=false
end
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [state route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)

## Detailed Component Analysis

### AuthProvider Component
The AuthProvider initializes Firebase, subscribes to auth state changes, and manages loading, user, and profile state. It performs profile hydration by reading from Firestore and the server state endpoint, merging and normalizing the data, and exposing actions for authentication and profile updates.

```mermaid
flowchart TD
Start(["Mount AuthProvider"]) --> CheckConfig["Check Firebase configured"]
CheckConfig --> |Not configured| SkipInit["Skip init, set loading=false"]
CheckConfig --> |Configured| SetPersistence["Set browser persistence"]
SetPersistence --> Subscribe["onAuthStateChanged()"]
Subscribe --> OnChange{"User changed?"}
OnChange --> |No user| ClearState["Clear profile<br/>Stop loading"]
OnChange --> |Has user| Load["Set loading=true"]
Load --> ReadFirestore["Read Firestore profile"]
ReadFirestore --> ReadServer["GET /api/account/state"]
ReadServer --> Merge["Merge + normalize profile"]
Merge --> UpdateState["Set profile<br/>Stop loading"]
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)

Key behaviors:
- Initialization: Sets browser-local persistence and subscribes to auth state.
- Hydration: Reads Firestore profile and server state patch, merges, and normalizes.
- Actions: register, signIn, signOut, refreshProfile, updateUserProfile.
- Error handling: Gracefully falls back to default profile on read failures.

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)

### Context Provider Pattern
AuthProvider creates a context containing user, profile, loading, configuration status, and actions. Components consume this context via useAppAuth to access authentication state and trigger actions.

```mermaid
classDiagram
class AuthContextValue {
+user
+profile
+loading
+isConfigured
+register()
+signIn()
+signOutUser()
+refreshProfile()
+updateUserProfile()
}
class AuthProvider {
+useState()
+useEffect()
+register()
+signIn()
+signOutUser()
+refreshProfile()
+updateUserProfile()
}
class useAppAuth {
+useContext()
}
AuthProvider --> AuthContextValue : "provides"
useAppAuth --> AuthContextValue : "consumes"
```

**Diagram sources**
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)
- [auth-provider.tsx:305-315](file://meetzo/src/components/auth-provider.tsx#L305-L315)
- [auth-provider.tsx:320-328](file://meetzo/src/components/auth-provider.tsx#L320-L328)

**Section sources**
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)
- [auth-provider.tsx:305-315](file://meetzo/src/components/auth-provider.tsx#L305-L315)
- [auth-provider.tsx:320-328](file://meetzo/src/components/auth-provider.tsx#L320-L328)

### State Normalization Functions
Profile normalization ensures consistent shape and defaults across sources. The system merges Firestore data, server patch, and defaults, then normalizes to a strict UserProfile shape.

```mermaid
flowchart TD
Seed["createDefaultProfile(user)"] --> Merge["Merge sources:<br/>Firestore + Server Patch + Defaults"]
Merge --> Normalize["normalizeProfile(data, user)"]
Normalize --> Output["UserProfile"]
```

**Diagram sources**
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)

**Section sources**
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)

### Timeout Handling for Network Operations
The provider implements two timeout strategies:
- withTimeout: Race-based timeout for Firestore operations.
- AbortController: Request timeout for server profile API calls.

These prevent hanging operations and surface actionable errors.

**Section sources**
- [auth-provider.tsx:56-70](file://meetzo/src/components/auth-provider.tsx#L56-L70)
- [auth-provider.tsx:72-98](file://meetzo/src/components/auth-provider.tsx#L72-L98)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)

### Authentication Guards and Protected Routes
Authentication guards are implemented at the component level. Components check authentication state and either render the authenticated dashboard or a gate component prompting sign-in.

```mermaid
flowchart TD
Enter(["Route Enter"]) --> CheckAuth["Check user + profile"]
CheckAuth --> |Authenticated| RenderDashboard["Render authenticated content"]
CheckAuth --> |Unauthenticated| RenderGate["Render ChatAccessGate"]
```

**Diagram sources**
- [account-workspace.tsx:381-475](file://meetzo/src/components/account-workspace.tsx#L381-L475)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

Practical examples:
- Account layout uses a suspense boundary to show a loading state while hydration occurs.
- ChatAccessGate displays a prompt to sign in or return home when unauthenticated.

**Section sources**
- [account-workspace.tsx:381-475](file://meetzo/src/components/account-workspace.tsx#L381-L475)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [account-layout.tsx:5-24](file://meetzo/src/app/account/layout.tsx#L5-L24)

### Session Persistence Across Browser Reloads
Firebase Auth persistence is set to browser local persistence during initialization. This ensures sessions persist across browser reloads and tabs.

**Section sources**
- [auth-provider.tsx:171](file://meetzo/src/components/auth-provider.tsx#L171)
- [firebase.ts:14-20](file://meetzo/src/lib/firebase.ts#L14-L20)

### Real-time State Updates and Synchronization
- Profile updates are persisted to both Firestore and the server profile API.
- The server state endpoint aggregates governance and profile patches for client consumption.
- Components can refresh profile state to reconcile discrepancies.

**Section sources**
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)
- [profile route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [state route.ts:12-20](file://meetzo/src/app/api/account/state/route.ts#L12-L20)
- [meetzo-store.mjs:269-285](file://meetzo/src/shared/meetzo-store.mjs#L269-L285)

## Dependency Analysis
The authentication system depends on Firebase services and Next.js API routes. The provider orchestrates these dependencies to maintain a consistent client state.

```mermaid
graph LR
AP["AuthProvider"] --> FB["Firebase Auth"]
AP --> FS["Firestore"]
AP --> PR["Profile API"]
AP --> SR["State API"]
PR --> MS["Meetzo Store"]
SR --> MS
CW["AccountWorkspace"] --> UA["useAppAuth"]
G["ChatAccessGate"] --> UA
```

**Diagram sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [profile route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [account-workspace.tsx:121-125](file://meetzo/src/components/account-workspace.tsx#L121-L125)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

**Section sources**
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [profile route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [state route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [account-workspace.tsx:121-125](file://meetzo/src/components/account-workspace.tsx#L121-L125)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

## Performance Considerations
- Parallel hydration: Firestore and server state are fetched concurrently to reduce latency.
- Local persistence: Browser-local persistence minimizes re-authentication overhead.
- Timeout strategies: Both race-based and abort-controller timeouts prevent long-running requests.
- Defensive fallbacks: On read failures, default profiles are used to keep UI responsive.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing Firebase configuration: The provider checks configuration and sets loading to false when not configured. Components should display a configuration error state.
- Network timeouts: Timeout helpers surface errors for Firestore and server requests. Retry logic can be added at the component level.
- Profile desynchronization: Use refreshProfile to reconcile client state with server and Firestore.
- Session expiration: Rely on Firebase Auth’s built-in token refresh; ensure local persistence is enabled.
- Concurrent logins: Firebase handles single session per client; if multiple tabs are used, consider signaling session changes via a shared channel or forcing refresh on auth state changes.

**Section sources**
- [auth-provider.tsx:164-167](file://meetzo/src/components/auth-provider.tsx#L164-L167)
- [auth-provider.tsx:56-70](file://meetzo/src/components/auth-provider.tsx#L56-L70)
- [auth-provider.tsx:206-222](file://meetzo/src/components/auth-provider.tsx#L206-L222)
- [auth-provider.tsx:171](file://meetzo/src/components/auth-provider.tsx#L171)

## Conclusion
The authentication system centers on a robust AuthProvider that initializes Firebase, synchronizes profile state from multiple sources, and exposes a normalized context to components. It implements timeout handling, graceful error recovery, and real-time updates through API integrations. Authentication guards and protected routes are enforced at the component level, ensuring a consistent user experience across browser reloads and session lifecycles.