# Architecture Overview

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [server/index.js](file://server/index.js)
- [src/lib/socket.ts](file://src/lib/socket.ts)
- [src/lib/firebase.ts](file://src/lib/firebase.ts)
- [src/components/auth-provider.tsx](file://src/components/auth-provider.tsx)
- [src/app/layout.tsx](file://src/app/layout.tsx)
- [src/shared/meetzo-governance.mjs](file://src/shared/meetzo-governance.mjs)
- [src/shared/meetzo-store.mjs](file://src/shared/meetzo-store.mjs)
- [src/lib/face-verification.ts](file://src/lib/face-verification.ts)
- [src/app/api/verification/session/route.ts](file://src/app/api/verification/session/route.ts)
- [src/app/api/verification/finalize/route.ts](file://src/app/api/verification/finalize/route.ts)
- [src/app/api/billing/create-order/route.ts](file://src/app/api/billing/create-order/route.ts)
- [src/app/api/billing/verify-payment/route.ts](file://src/app/api/billing/verify-payment/route.ts)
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
This document describes the Meetzo system architecture with a focus on the high-level design combining the Next.js frontend, the Socket.IO real-time service, Firebase authentication and database, and external services such as Razorpay and optional face verification providers. It explains the microservices-like separation between the web and realtime services, architectural patterns (Provider pattern for state management and Factory pattern for component creation), dual-lane matching logic, real-time communication protocols, and data flow patterns. It also outlines infrastructure requirements, deployment topology, scalability considerations, security boundaries, and cross-cutting concerns such as authentication, real-time event handling, and data synchronization.

## Project Structure
Meetzo is organized into:
- Frontend (Next.js App):
  - Pages, layouts, and UI components under src/app and src/components
  - Shared state and governance logic under src/shared
  - Utility libraries for Firebase, Socket.IO client, and face verification under src/lib
- Realtime service (Express + Socket.IO):
  - A dedicated server process serving matchmaking and signaling under server/index.js

```mermaid
graph TB
subgraph "Web Frontend (Next.js)"
A["src/app/*<br/>Pages & UI"]
B["src/components/*<br/>UI Components"]
C["src/lib/*<br/>Firebase, SocketIO client, Face-verification"]
D["src/shared/*<br/>Governance & Store"]
end
subgraph "Realtime Service (Socket.IO)"
E["server/index.js<br/>Express + Socket.IO server"]
end
subgraph "External Services"
F["Firebase Auth + Firestore"]
G["Razorpay"]
H["Optional Face Verification Provider"]
end
A --> C
B --> C
C --> F
C --> G
C --> H
C --> E
D --> F
D --> G
D --> H
```

**Diagram sources**
- [src/app/layout.tsx:118-131](file://src/app/layout.tsx#L118-L131)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [README.md:1-113](file://README.md#L1-L113)
- [package.json:1-45](file://package.json#L1-L45)

## Core Components
- Next.js Web Application
  - Authentication lifecycle via Firebase Auth and Firestore
  - UI components and pages for account, billing, verification, and chat
  - Client-side Socket.IO integration for real-time matching and events
- Socket.IO Realtime Service
  - Dual-lane matching queues for text and video modes
  - Room-based peer-to-peer signaling and message relay
  - Health and statistics endpoints
- Shared Governance and Store
  - Plan tiers, moderation thresholds, and governance state normalization
  - Local persistence store for verification sessions, orders, and reports
- External Integrations
  - Firebase for identity and profile storage
  - Razorpay for premium billing
  - Optional external face verification provider for InsightFace/ArcFace-style verification

**Section sources**
- [src/components/auth-provider.tsx:1-329](file://src/components/auth-provider.tsx#L1-L329)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

## Architecture Overview
Meetzo follows a microservices-like architecture:
- Web service (Next.js) handles UI, authentication, billing, and verification orchestration
- Realtime service (Express + Socket.IO) handles matchmaking, rooms, and signaling
- Shared governance and store modules coordinate state across services
- External integrations (Firebase, Razorpay, optional face verification provider) provide identity, payments, and verification capabilities

```mermaid
graph TB
U["User Browser"]
W["Next.js Web App<br/>src/app/*, src/components/*"]
S["Socket.IO Realtime Server<br/>server/index.js"]
FB["Firebase Auth + Firestore"]
RP["Razorpay"]
FV["Face Verification Provider"]
U --> W
W --> FB
W --> RP
W --> FV
W --> S
S --> FB
S --> RP
S --> FV
```

**Diagram sources**
- [src/app/layout.tsx:118-131](file://src/app/layout.tsx#L118-L131)
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

## Detailed Component Analysis

### Authentication and State Management (Provider Pattern)
The frontend uses a React Provider pattern to manage authentication state and profile data:
- Firebase Auth drives user lifecycle (register, sign-in, sign-out)
- Firestore persists user profiles
- Server-side profile patches are fetched and merged to maintain consistency
- The AuthProvider encapsulates user, profile, loading state, and actions

```mermaid
sequenceDiagram
participant Client as "Browser"
participant Auth as "AuthProvider"
participant FB as "Firebase Auth/Firestore"
participant API as "Next.js API"
Client->>Auth : Initialize provider
Auth->>FB : onAuthStateChanged()
FB-->>Auth : User state
Auth->>API : GET /api/account/state?uid
API-->>Auth : {patch}
Auth->>FB : Read Firestore profile
FB-->>Auth : Profile data
Auth-->>Client : {user, profile, loading}
```

**Diagram sources**
- [src/components/auth-provider.tsx:158-329](file://src/components/auth-provider.tsx#L158-L329)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)

**Section sources**
- [src/components/auth-provider.tsx:1-329](file://src/components/auth-provider.tsx#L1-L329)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/app/layout.tsx:118-131](file://src/app/layout.tsx#L118-L131)

### Real-Time Matching and Communication (Socket.IO)
The realtime service implements a dual-lane matching system:
- Separate queues for text and video modes
- Compatibility checks based on verification status, gender preferences, and governance state
- Room-based peer-to-peer signaling and message relay
- Health and stats endpoints for monitoring

```mermaid
sequenceDiagram
participant Client as "Browser"
participant IO as "Socket.IO Client"
participant RT as "Realtime Server"
participant Store as "Shared Store"
Client->>IO : connect()
IO->>RT : join_queue {mode, profile, filters}
RT->>Store : getUserGovernancePatch(uid)
Store-->>RT : {patch}
RT->>RT : compatibility check
alt Found match
RT-->>IO : match_found {roomId, stranger}
IO-->>Client : join room and start chat
else No match
RT-->>IO : waiting {message}
end
Client->>IO : send_message / typing / webrtc_signal
IO->>RT : forward to room
RT-->>IO : receive_message / stranger_typing / webrtc_signal
```

**Diagram sources**
- [server/index.js:366-548](file://server/index.js#L366-L548)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)

**Section sources**
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)

### Identity Verification Workflow
The verification flow uses a session-based approach with local media similarity checks and optional external provider integration:
- Session creation with QR/page link generation
- Draft upload of photo and live video
- Local face verification using face-api.js
- Finalization with session completion or failure

```mermaid
flowchart TD
Start(["Start Verification"]) --> Create["Create Session<br/>POST /api/verification/session"]
Create --> Photo["Upload Photo"]
Photo --> Video["Record Live Clip"]
Video --> Finalize["Finalize Session<br/>POST /api/verification/finalize"]
Finalize --> Verify["Local Media Similarity Check"]
Verify --> Success{"Match Threshold Met?"}
Success --> |Yes| Complete["Complete Session<br/>Update Profile & Governance"]
Success --> |No| Fail["Fail Session<br/>Set Status & Notes"]
Complete --> End(["Done"])
Fail --> End
```

**Diagram sources**
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/app/api/verification/finalize/route.ts:1-114](file://src/app/api/verification/finalize/route.ts#L1-L114)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/app/api/verification/finalize/route.ts:1-114](file://src/app/api/verification/finalize/route.ts#L1-L114)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)

### Billing and Premium Activation
Billing integrates with Razorpay:
- Order creation generates a Razorpay order and stores a pending order
- Payment verification validates signatures and activates the premium plan
- Governance state updates reflect plan activation and expiration

```mermaid
sequenceDiagram
participant Client as "Browser"
participant API as "Next.js API"
participant RP as "Razorpay"
Client->>API : POST /api/billing/create-order {uid, planId}
API->>RP : Create order
RP-->>API : {order}
API-->>Client : {keyId, order, plan}
Client->>API : POST /api/billing/verify-payment {order,payment,signature}
API->>API : Verify signature
API->>API : activatePremiumPlan(orderId, paymentId)
API-->>Client : {ok, patch, planId}
```

**Diagram sources**
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)
- [src/app/api/billing/verify-payment/route.ts:1-45](file://src/app/api/billing/verify-payment/route.ts#L1-L45)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)
- [src/app/api/billing/verify-payment/route.ts:1-45](file://src/app/api/billing/verify-payment/route.ts#L1-L45)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)

### Component Creation Patterns (Factory Pattern)
The frontend creates components dynamically based on user state and routing:
- Dynamic page rendering for verification steps
- Conditional UI based on governance state (e.g., gender filters)
- Factory-style resolution of Socket.IO URLs and model loading for face verification

```mermaid
classDiagram
class AuthProvider {
+register(input)
+signIn(input)
+signOutUser()
+refreshProfile()
+updateUserProfile(changes)
}
class SocketClient {
+connect()
+joinQueue(mode, profile, filters)
+sendMessage(data)
+on(event, handler)
}
class FaceVerification {
+verifyUploadedIdentity(photo, video)
}
class VerificationRoutes {
+POST /api/verification/session
+POST /api/verification/finalize
}
class BillingRoutes {
+POST /api/billing/create-order
+POST /api/billing/verify-payment
}
AuthProvider --> SocketClient : "uses"
AuthProvider --> VerificationRoutes : "calls"
AuthProvider --> BillingRoutes : "calls"
SocketClient --> VerificationRoutes : "indirectly used"
FaceVerification --> VerificationRoutes : "local similarity"
```

**Diagram sources**
- [src/components/auth-provider.tsx:1-329](file://src/components/auth-provider.tsx#L1-L329)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/app/api/verification/finalize/route.ts:1-114](file://src/app/api/verification/finalize/route.ts#L1-L114)
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)
- [src/app/api/billing/verify-payment/route.ts:1-45](file://src/app/api/billing/verify-payment/route.ts#L1-L45)

## Dependency Analysis
- Frontend depends on:
  - Firebase SDK for auth and Firestore
  - Socket.IO client for real-time connectivity
  - Shared governance and store modules for state
  - External services for billing and verification
- Realtime service depends on:
  - Socket.IO server
  - Shared governance and store modules
  - Environment variables for CORS, buffer sizes, and queue limits

```mermaid
graph LR
FE["Frontend (Next.js)"] --> FB["Firebase"]
FE --> IO["Socket.IO Client"]
FE --> RP["Razorpay"]
FE --> FV["Face Verification Provider"]
IO --> RS["Realtime Server"]
RS --> SG["Shared Governance"]
RS --> SS["Shared Store"]
SG --> SS
```

**Diagram sources**
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

## Performance Considerations
- Realtime scaling
  - Current deployment targets a single-instance realtime service; sustained 1000+ concurrent users typically require paid infrastructure, load testing, and shared queue/sticky-session architecture
  - Tune ping intervals/timeouts and HTTP buffer sizes via environment variables
- Frontend responsiveness
  - Debounce user actions (typing, sending messages)
  - Lazy-load face verification models and images/videos
- Storage and caching
  - Local store caching with TTL minimizes disk I/O
  - Firestore reads/writes are rate-limited; batch operations where possible
- Network reliability
  - Socket.IO reconnection/backoff settings improve resilience
  - API timeouts prevent hanging requests

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Realtime service health
  - Use GET /health and GET /stats endpoints to inspect queue sizes, connected users, memory, and uptime
- Authentication issues
  - Verify Firebase configuration and persistence settings
  - Check profile sync between Firestore and server patches
- Billing verification failures
  - Confirm signature validation and pending order lookup
- Verification failures
  - Ensure sufficient face detection confidence and frame extraction
  - Validate provider configuration for external verification

**Section sources**
- [server/index.js:218-364](file://server/index.js#L218-L364)
- [src/components/auth-provider.tsx:158-329](file://src/components/auth-provider.tsx#L158-L329)
- [src/app/api/billing/verify-payment/route.ts:1-45](file://src/app/api/billing/verify-payment/route.ts#L1-L45)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)

## Conclusion
Meetzo’s architecture cleanly separates concerns between a Next.js web application and a dedicated Socket.IO realtime service, with shared governance and store modules coordinating state. The system leverages Firebase for identity, Razorpay for billing, and optional external face verification providers. The dual-lane matching system, Provider pattern for state management, and Factory-style component creation enable a scalable and maintainable design. Production deployments should consider paid infrastructure, load testing, and sticky-session architectures for sustained concurrency.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Deployment Topology and Infrastructure
- Recommended services:
  - meetzo-web: serves the Next.js app
  - meetzo-realtime: serves Socket.IO matchmaking
- Domains:
  - meetzo.online for web
  - ws.meetzo.online for realtime
- Environment variables:
  - Web service: Firebase keys, Razorpay keys, Socket URL
  - Realtime service: CLIENT_ORIGIN, ping/timeout buffers, queue limits

**Section sources**
- [README.md:56-113](file://README.md#L56-L113)

### Security Boundaries
- Cross-origin isolation:
  - Configure CLIENT_ORIGIN on the realtime service to restrict origins
- Transport security:
  - Use HTTPS for all endpoints and enforce TLS
- Data protection:
  - Limit exposure of internal state; expose only sanitized governance patches
- Authentication:
  - Enforce UID-based ownership for verification sessions and billing operations

**Section sources**
- [server/index.js:10-40](file://server/index.js#L10-L40)
- [src/shared/meetzo-governance.mjs:156-158](file://src/shared/meetzo-governance.mjs#L156-L158)