# Firebase Integration

<cite>
**Referenced Files in This Document**
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [README.md](file://meetzo/README.md)
- [package.json](file://meetzo/package.json)
- [next.config.ts](file://meetzo/next.config.ts)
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
This document explains the Firebase integration in the project, covering configuration, initialization, and authentication setup. It details how Firebase Auth and Firestore are initialized using environment variables, how authentication state is managed with onAuthStateChanged, how browser local persistence is configured, and how user sessions are automatically rehydrated. It also covers the integration patterns with Next.js App Router, security considerations, error handling strategies, debugging techniques, performance optimizations, and fallback mechanisms when Firebase is unavailable.

## Project Structure
The Firebase integration centers around a small set of modules:
- Firebase configuration and initialization in a dedicated library module
- An authentication provider that wraps the app and manages user state and profile hydration
- Next.js App Router integration via the root layout
- Profile data model and normalization utilities
- API routes that serve as a server-side profile store and governance patches
- Shared store utilities implementing a local JSON-backed store for governance and profile patches

```mermaid
graph TB
subgraph "Next.js App Router"
L["Root Layout<br/>layout.tsx"]
end
subgraph "Authentication Layer"
AP["Auth Provider<br/>auth-provider.tsx"]
CTX["React Context<br/>AuthContext"]
end
subgraph "Firebase Layer"
FL["Firebase Library<br/>firebase.ts"]
AUTH["Firebase Auth"]
DB["Firestore"]
end
subgraph "API Routes"
STATER["GET /api/account/state<br/>route.ts"]
PROF["POST /api/account/profile<br/>route.ts"]
end
subgraph "Shared Store"
STORE["Local JSON Store<br/>meetzo-store.mjs"]
end
subgraph "Types"
PT["Profile Types<br/>profile.ts"]
end
L --> AP
AP --> CTX
AP --> FL
FL --> AUTH
FL --> DB
AP --> STATER
AP --> PROF
AP --> STORE
AP --> PT
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Core Components
- Firebase configuration and initialization:
  - Reads public Firebase config from environment variables and initializes the Firebase app only if all required keys are present.
  - Exposes auth and db instances for downstream consumers.
- Authentication provider:
  - Wraps the app to manage authentication state, profile hydration, and persistence.
  - Uses onAuthStateChanged to reactively update user and profile state.
  - Persists user sessions in browser local storage.
  - Provides registration, sign-in, sign-out, profile refresh, and profile updates.
- Next.js App Router integration:
  - The root layout renders the AuthProvider so all pages inherit authentication state.
- Profile model and normalization:
  - Defines the user profile shape and provides helpers to create defaults, normalize partials, and convert to persisted form.
- API routes and shared store:
  - Server-side endpoints expose profile and governance patches for the authenticated user.
  - A local JSON-backed store persists governance and profile changes when Firestore is unavailable.

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Architecture Overview
The authentication lifecycle integrates Firebase Auth with Firestore and server-side storage. On app startup, the AuthProvider sets persistence and subscribes to authentication state changes. When a user signs in, the provider hydrates profile data from Firestore and the server, merges them, and normalizes the result into a consistent UserProfile. Updates are persisted to both Firestore and the server endpoint, with timeouts and fallbacks to ensure resilience.

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Layout as "Root Layout<br/>layout.tsx"
participant Provider as "AuthProvider<br/>auth-provider.tsx"
participant FirebaseLib as "Firebase Library<br/>firebase.ts"
participant Auth as "Firebase Auth"
participant Firestore as "Firestore"
participant APIState as "GET /api/account/state"
participant APIProfile as "POST /api/account/profile"
participant Store as "Local JSON Store<br/>meetzo-store.mjs"
Browser->>Layout : Load app
Layout->>Provider : Render AuthProvider
Provider->>FirebaseLib : Import auth/db
FirebaseLib-->>Provider : auth, db (or null if unconfigured)
Provider->>Auth : setPersistence(browserLocalPersistence)
Provider->>Auth : onAuthStateChanged(handler)
Note over Provider,Auth : Auth state change triggers handler
Provider->>Auth : Get current user
Provider->>Firestore : Read user profile doc
Firestore-->>Provider : Snapshot or missing
Provider->>APIState : Fetch server-side profile patch
APIState-->>Provider : Patch object
Provider->>Store : Upsert profile patch (server-side)
Store-->>Provider : Persisted patch
Provider->>Provider : Normalize and merge profile
Provider-->>Browser : Update context {user, profile, loading}
Provider->>Firestore : Write profile (merge)
Provider->>APIProfile : Save profile to server
APIProfile-->>Provider : Acknowledgement
```

**Diagram sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [auth-provider.tsx:158-318](file://meetzo/src/components/auth-provider.tsx#L158-L318)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Detailed Component Analysis

### Firebase Configuration and Initialization
- Environment variables:
  - Public keys are read from NEXT_PUBLIC_* environment variables.
  - The project’s README documents the required environment variables for local and Render deployments.
- Initialization guard:
  - The Firebase app is initialized only if all required keys are truthy.
  - If any key is missing, auth and db are set to null, signaling unconfigured state.
- SDK modules:
  - Imports firebase/app, firebase/auth, and firebase/firestore.
  - Exposes isFirebaseConfigured, auth, and db for consumers.

Security considerations:
- Only public keys are exposed via NEXT_PUBLIC_*.
- Private keys (e.g., service accounts) are not loaded client-side.

**Section sources**
- [firebase.ts:5-25](file://meetzo/src/lib/firebase.ts#L5-L25)
- [README.md:33-52](file://meetzo/README.md#L33-L52)
- [README.md:79-98](file://meetzo/README.md#L79-L98)

### Authentication State Management with onAuthStateChanged
- Persistence:
  - Sets browser local persistence to enable automatic session rehydration across browser reloads.
- Listener:
  - Subscribes to onAuthStateChanged to receive user state changes.
  - Updates user and profile state, and toggles loading appropriately.
- Graceful degradation:
  - If Firebase is not configured, loading is set to false immediately.

```mermaid
flowchart TD
Start(["AuthProvider mount"]) --> CheckConfig["Check auth and isFirebaseConfigured"]
CheckConfig --> |Not configured| SkipInit["Set loading=false and return"]
CheckConfig --> |Configured| SetPersistence["setPersistence(browserLocalPersistence)"]
SetPersistence --> Subscribe["onAuthStateChanged(handler)"]
Subscribe --> OnChange{"User changed?"}
OnChange --> |No| Done["Idle"]
OnChange --> |Yes| SetLoading["Set loading=true"]
SetLoading --> Hydrate["Read profile from Firestore + Server"]
Hydrate --> Normalize["Normalize and merge profile"]
Normalize --> UpdateCtx["Update context {user, profile}"]
UpdateCtx --> ClearLoading["Set loading=false"]
ClearLoading --> Done
```

**Diagram sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)

**Section sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)

### Browser Local Persistence and Automatic Rehydration
- Persistence is set to browser local storage, enabling automatic rehydration of the user session after page reloads.
- The provider subscribes to onAuthStateChanged to reflect the restored user state.

**Section sources**
- [auth-provider.tsx:171](file://meetzo/src/components/auth-provider.tsx#L171)

### Profile Hydration and Normalization
- Hydration strategy:
  - Reads Firestore document for the user profile.
  - Falls back to a default profile if the document does not exist.
  - Concurrently fetches server-side profile patches and merges them.
- Normalization:
  - Ensures consistent types and defaults using a normalization function.
  - Converts the final profile to a persisted shape for storage.
- Fallbacks:
  - If Firestore is unavailable, the default profile is used.
  - Network timeouts are handled with race-based timeouts.

```mermaid
flowchart TD
Start(["Hydrate Profile"]) --> ReadFS["Read Firestore 'users/{uid}'"]
ReadFS --> Exists{"Document exists?"}
Exists --> |Yes| Merge["Merge with server patch"]
Exists --> |No| Seed["Seed default profile and write to Firestore"]
Seed --> Merge
Merge --> Normalize["Normalize profile"]
Normalize --> Persist["Persist to server endpoint"]
Persist --> Done(["Return UserProfile"])
```

**Diagram sources**
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)

**Section sources**
- [auth-provider.tsx:100-156](file://meetzo/src/components/auth-provider.tsx#L100-L156)
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)

### Registration, Sign-In, and Sign-Out
- Registration:
  - Creates a user with email/password, optionally updates display name, normalizes and persists profile locally and remotely, and seeds Firestore if needed.
- Sign-In:
  - Authenticates the user with email/password.
- Sign-Out:
  - Clears the local user and profile state.

Error handling:
- Registration and sign-in throw descriptive errors when Firebase is not configured.
- Timeout utilities wrap network operations to avoid hanging UI.

**Section sources**
- [auth-provider.tsx:254-303](file://meetzo/src/components/auth-provider.tsx#L254-L303)

### Next.js App Router Integration
- The root layout renders the AuthProvider at the top level, ensuring all pages have access to authentication state and profile data via the context.

**Section sources**
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)

### Security Rules Implications
- Access control:
  - Firestore security rules should restrict reads/writes to the authenticated user’s document under the “users” collection.
  - The provider writes to users/{uid}, so rules must permit authenticated access for the current user.
- Recommendations:
  - Enforce field-level validation and sanitization.
  - Limit sensitive fields and consider server-side mutation for critical updates.
  - Use Firestore transactions or batch writes for atomic profile updates when applicable.

[No sources needed since this section provides general guidance]

### Practical Examples of Firebase Configuration in Different Environments
- Local development:
  - Populate NEXT_PUBLIC_* variables in .env.local as documented in the README.
- Render deployment:
  - Set environment variables in the Render dashboard for the web service.
- Production hardening:
  - Ensure only public keys are exposed client-side.
  - Configure appropriate CORS and domain restrictions in Firebase Console.

**Section sources**
- [README.md:33-52](file://meetzo/README.md#L33-L52)
- [README.md:79-98](file://meetzo/README.md#L79-L98)

### Error Handling Strategies for Authentication Failures
- Error mapping:
  - The codebase includes a helper to map common Firebase Auth error codes to user-friendly messages.
- Provider-level guards:
  - Throws explicit errors when attempting to register/sign in while Firebase is not configured.
- Network resilience:
  - Uses timeout utilities to prevent long hangs during profile reads/writes.

**Section sources**
- [auth-provider.tsx:254-303](file://meetzo/src/components/auth-provider.tsx#L254-L303)

### Debugging Techniques for Firebase Connectivity Issues
- Environment verification:
  - Confirm NEXT_PUBLIC_* variables are present and correct.
- Initialization diagnostics:
  - Check isFirebaseConfigured and whether auth/db are null.
- Network diagnostics:
  - Inspect timeout logs and error messages from profile read/write operations.
- Server-side checks:
  - Verify API endpoints for state and profile routes are reachable and returning expected payloads.

**Section sources**
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)

## Dependency Analysis
- Firebase SDK:
  - firebase/app, firebase/auth, firebase/firestore are imported and initialized conditionally.
- App dependencies:
  - The project depends on the Firebase JS SDK per package.json.
- Internal dependencies:
  - AuthProvider depends on Firebase library, profile types, and server API routes.
  - API routes depend on the shared store for persistence.

```mermaid
graph LR
Pkg["package.json<br/>firebase: ^12.x"] --> Lib["firebase.ts"]
Lib --> Auth["firebase/auth"]
Lib --> Firestore["firebase/firestore"]
AP["auth-provider.tsx"] --> Lib
AP --> Types["profile.ts"]
AP --> APIState["GET /api/account/state"]
AP --> APIProfile["POST /api/account/profile"]
APIState --> Store["meetzo-store.mjs"]
APIProfile --> Store
```

**Diagram sources**
- [package.json:19](file://meetzo/package.json#L19)
- [firebase.ts:1-3](file://meetzo/src/lib/firebase.ts#L1-L3)
- [auth-provider.tsx:22](file://meetzo/src/components/auth-provider.tsx#L22)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [package.json:19](file://meetzo/package.json#L19)
- [firebase.ts:1-3](file://meetzo/src/lib/firebase.ts#L1-L3)
- [auth-provider.tsx:22](file://meetzo/src/components/auth-provider.tsx#L22)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Performance Considerations
- Lazy initialization:
  - Firebase app is initialized only when all required keys are present, avoiding unnecessary initialization overhead.
- Concurrency:
  - Profile hydration uses Promise.all to concurrently read Firestore and server patches.
- Timeouts:
  - Network operations are wrapped with timeouts to prevent UI stalls.
- Persistence:
  - Local persistence avoids repeated sign-ins on reloads.
- Caching:
  - The shared store caches recent reads for a short TTL to reduce disk I/O.

**Section sources**
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)
- [auth-provider.tsx:150-156](file://meetzo/src/components/auth-provider.tsx#L150-L156)
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [meetzo-store.mjs:200-232](file://meetzo/src/shared/meetzo-store.mjs#L200-L232)

## Troubleshooting Guide
- Firebase not configured:
  - Symptoms: loading remains false, auth/db are null.
  - Actions: verify NEXT_PUBLIC_* environment variables are set and correct.
- Authentication failures:
  - Symptoms: error messages for invalid credentials, weak password, or email already in use.
  - Actions: map error codes to user-friendly messages and guide users accordingly.
- Network timeouts:
  - Symptoms: profile read/write timeouts.
  - Actions: increase timeout thresholds cautiously, ensure API endpoints are healthy, and monitor latency.
- Server-side persistence:
  - Symptoms: profile changes not reflected across sessions.
  - Actions: confirm API endpoints are reachable and the local store is writable.

**Section sources**
- [firebase.ts:14-25](file://meetzo/src/lib/firebase.ts#L14-L25)
- [auth-provider.tsx:62-83](file://meetzo/src/components/auth-provider.tsx#L62-L83)
- [auth-provider.tsx:50-70](file://meetzo/src/components/auth-provider.tsx#L50-L70)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:190-238](file://meetzo/src/shared/meetzo-store.mjs#L190-L238)

## Conclusion
The Firebase integration in this project is intentionally minimal and robust: it conditionally initializes Firebase with public keys, manages authentication state with onAuthStateChanged and local persistence, and hydrates user profiles from Firestore and server-side storage. The design emphasizes resilience through timeouts, graceful fallbacks, and clear separation of concerns between client-side auth, Firestore, and server endpoints. Following the outlined security and performance recommendations will help maintain a reliable and scalable authentication layer.

## Appendices

### Environment Variables Reference
- Required public keys:
  - NEXT_PUBLIC_FIREBASE_API_KEY
  - NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
  - NEXT_PUBLIC_FIREBASE_PROJECT_ID
  - NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
  - NEXT_PUBLIC_FIREBASE_APP_ID
  - NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID

**Section sources**
- [README.md:33-52](file://meetzo/README.md#L33-L52)
- [README.md:79-98](file://meetzo/README.md#L79-L98)

### Next.js Security Headers Context
- While not specific to Firebase, the project applies strict security headers at the framework level, complementing client-side Firebase configuration.

**Section sources**
- [next.config.ts:3-24](file://meetzo/next.config.ts#L3-L24)