# Service Boundaries & Integration Points

<cite>
**Referenced Files in This Document**
- [package.json](file://meetzo/package.json)
- [next.config.ts](file://meetzo/next.config.ts)
- [render.yaml](file://render.yaml)
- [wireframe_and_architecture.md](file://wireframe_and_architecture.md)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [face-verification.ts](file://meetzo/src/lib/face-verification.ts)
- [index.js](file://meetzo/server/index.js)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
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
This document defines the service boundaries and integration points for the Meetzo system. It separates the Next.js frontend service, the Socket.IO real-time service, and external API integrations (Firebase, face-api.js, and Razorpay). It also documents API gateway patterns for internal service communication, security boundaries, authentication flows across service boundaries, and data protection measures. Finally, it outlines deployment topology, load balancing considerations, and scaling strategies for each service component.

## Project Structure
The Meetzo project is organized into:
- Frontend service (Next.js) under meetzo/
- Real-time service (Express + Socket.IO) under meetzo/server/
- Shared business logic and persistence under meetzo/src/shared/
- Client-side libraries for Firebase, Socket.IO, and face verification under meetzo/src/lib/

```mermaid
graph TB
subgraph "Frontend Service (Next.js)"
FE_Next["Next.js App<br/>meetzo/src/app/*"]
FE_Lib["Client Libraries<br/>meetzo/src/lib/*"]
FE_Shared["Shared Store/Governance<br/>meetzo/src/shared/*"]
end
subgraph "Realtime Service (Socket.IO)"
RT_Index["Express + Socket.IO Server<br/>meetzo/server/index.js"]
end
subgraph "External Integrations"
EX_Firebase["Firebase Auth/DB"]
EX_FaceAPI["face-api.js Models"]
EX_Razorpay["Razorpay Payments"]
end
FE_Next --> FE_Lib
FE_Next --> FE_Shared
FE_Lib --> EX_Firebase
FE_Lib --> EX_FaceAPI
FE_Next --> RT_Index
FE_Next --> EX_Razorpay
RT_Index --> FE_Shared
```

**Diagram sources**
- [render.yaml:1-63](file://render.yaml#L1-L63)
- [package.json:14-32](file://meetzo/package.json#L14-L32)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)

**Section sources**
- [render.yaml:1-63](file://render.yaml#L1-L63)
- [package.json:14-32](file://meetzo/package.json#L14-L32)

## Core Components
- Next.js Frontend Service
  - Provides the UI, client-side libraries, and API routes for account, billing, verification, and reporting.
  - Uses Firebase for authentication and Firestore for database access.
  - Uses face-api.js for local identity verification.
  - Uses Socket.IO client to connect to the real-time service.
  - Exposes API routes under /api/*.

- Socket.IO Real-time Service
  - Express server hosting Socket.IO for text and video matchmaking.
  - Implements queueing, compatibility matching, and signaling for WebRTC.
  - Serves health and stats endpoints.

- Shared Business Logic
  - meetzo-store.mjs: In-memory store persisted to a JSON file with concurrency control and caching.
  - meetzo-governance.mjs: Plan catalog, moderation thresholds, and governance state normalization.

- External Integrations
  - Firebase: Authentication and Firestore initialization and exports.
  - face-api.js: Local face detection and recognition for identity verification.
  - Razorpay: Payment creation and verification.

**Section sources**
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)

## Architecture Overview
The system follows a clear separation of concerns:
- Frontend service handles UI, client-side verification, and API requests.
- Real-time service manages matchmaking, queues, and signaling.
- Shared store mediates state transitions and persistence for verification and billing.
- External integrations are encapsulated in dedicated modules.

```mermaid
graph TB
Client["Browser (Next.js App)"]
API["Next.js API Routes (/api/*)"]
Store["Shared Store (meetzo-store.mjs)"]
Gov["Governance (meetzo-governance.mjs)"]
RT["Socket.IO Server (meetzo/server/index.js)"]
Client --> API
API --> Store
API --> Gov
Client --> RT
RT --> Store
```

**Diagram sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)

## Detailed Component Analysis

### Next.js Frontend Service
- Responsibilities
  - Hosts UI pages and components.
  - Manages client-side authentication via Firebase.
  - Performs local face verification using face-api.js.
  - Connects to the real-time service via Socket.IO client.
  - Exposes API routes for account, billing, verification, and reporting.

- Security and Headers
  - Enforces strict security headers including Referrer-Policy, X-Content-Type-Options, X-Frame-Options, Permissions-Policy, and Strict-Transport-Security.

- API Gateway Patterns
  - Internal API routes under /api/* act as the frontend’s gateway to backend services and external APIs.
  - Routes delegate to shared store and governance modules for state and policy decisions.

- Integration Points
  - Firebase: Authentication and Firestore initialization.
  - face-api.js: Local verification pipeline.
  - Socket.IO client: Real-time connectivity.
  - Razorpay: Payment orchestration.

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Next as "Next.js API"
participant Store as "meetzo-store.mjs"
participant Gov as "meetzo-governance.mjs"
Browser->>Next : POST /api/verification/session
Next->>Gov : getUserGovernancePatch(uid)
Next->>Store : createVerificationSession(...)
Next-->>Browser : {session, pageUrl, qrCodeDataUrl}
```

**Diagram sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [meetzo-store.mjs:287-317](file://meetzo/src/shared/meetzo-store.mjs#L287-L317)
- [meetzo-governance.mjs:256-267](file://meetzo/src/shared/meetzo-governance.mjs#L256-L267)

**Section sources**
- [next.config.ts:1-41](file://meetzo/next.config.ts#L1-L41)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

### Socket.IO Real-time Service
- Responsibilities
  - Manages two queues (text and video) and matches compatible users.
  - Emits events for message sending, typing indicators, and WebRTC signaling.
  - Provides health and stats endpoints for monitoring.

- Scalability and Resilience
  - Configurable ping intervals/timeouts and buffer sizes.
  - Graceful shutdown handling with SIGTERM/SIGINT.
  - Connection state recovery to minimize disruption during disconnections.

```mermaid
sequenceDiagram
participant Client as "Browser"
participant RT as "Socket.IO Server"
participant Store as "meetzo-store.mjs"
Client->>RT : join_queue {mode, profile, filters}
RT->>Store : getUserGovernancePatch(uid)
RT->>Store : getUserProfilePatch(uid)
RT-->>Client : match_found {roomId, stranger}
Client->>RT : send_message
RT-->>Client : receive_message
Client->>RT : webrtc_signal
RT-->>Client : webrtc_signal
```

**Diagram sources**
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)

**Section sources**
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [render.yaml:38-63](file://render.yaml#L38-L63)

### Shared Store and Governance
- Responsibilities
  - Persist and manage user profiles, verification sessions, pending orders, payments, and reports.
  - Normalize governance state and enforce moderation thresholds.
  - Provide atomic operations with write queuing and cache TTL.

- Data Protection
  - Store is persisted to a JSON file with structured cloning and controlled writes.
  - No sensitive data is logged in API responses.

```mermaid
flowchart TD
Start(["Store Operation"]) --> Read["Read Store (cache/TTL)"]
Read --> Mutate["Apply Mutation"]
Mutate --> Write["Write Store (atomic)"]
Write --> Cache["Update Cache"]
Cache --> End(["Done"])
```

**Diagram sources**
- [meetzo-store.mjs:200-254](file://meetzo/src/shared/meetzo-store.mjs#L200-L254)

**Section sources**
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

### External Integrations

#### Firebase Integration
- Purpose: Authentication and Firestore initialization.
- Configuration: Environment variables for API keys and project identifiers.
- Usage: Exported auth and db instances for frontend components and API routes.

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
class FirebaseExports {
+auth
+db
}
FirebaseConfig --> FirebaseExports : "initializeApp()"
```

**Diagram sources**
- [firebase.ts:5-26](file://meetzo/src/lib/firebase.ts#L5-L26)

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [render.yaml:21-36](file://render.yaml#L21-L36)

#### face-api.js Integration
- Purpose: Local face detection and recognition for identity verification.
- Behavior: Loads models from public assets, extracts descriptors from images and video frames, computes distances, and returns verification results.

```mermaid
flowchart TD
A["Upload Photo + Live Clip"] --> B["Load face-api.js models"]
B --> C["Detect face in photo"]
C --> D["Extract descriptor"]
D --> E["Extract frames from video"]
E --> F["Detect faces in frames"]
F --> G["Compute distances"]
G --> H{"Success threshold met?"}
H --> |Yes| I["Verification success"]
H --> |No| J["Verification failure"]
```

**Diagram sources**
- [face-verification.ts:28-179](file://meetzo/src/lib/face-verification.ts#L28-L179)

**Section sources**
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)

#### Razorpay Integration
- Purpose: Payment orchestration for premium plans.
- Behavior: Creates orders with plan details and stores pending orders; verifies signatures and activates plans upon successful payment.

```mermaid
sequenceDiagram
participant Client as "Browser"
participant API as "Next.js API"
participant Razorpay as "Razorpay"
participant Store as "meetzo-store.mjs"
Client->>API : POST /api/billing/create-order
API->>Razorpay : orders.create({...})
API->>Store : rememberPendingOrder(orderId, meta)
API-->>Client : {keyId, order}
Client->>API : POST /api/billing/verify-payment
API->>Store : getPendingOrder(orderId)
API->>API : verify HMAC signature
API->>Store : activatePremiumPlan(orderId, paymentId)
API-->>Client : {ok, patch}
```

**Diagram sources**
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

**Section sources**
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [render.yaml:33-36](file://render.yaml#L33-L36)

### API Routes and Service Boundaries
- Account Profile Route
  - Updates user profile patches via shared store.
- Billing Routes
  - Create Order: interacts with Razorpay and shared store.
  - Verify Payment: validates signature and activates plan.
- Verification Routes
  - Session: creates verification sessions and generates secure links.
  - Draft/Finalize/Submit: manage draft files and run verification engine.
- Report Route
  - Records premium reports and applies moderation thresholds.

```mermaid
graph LR
A["/api/account/profile"] --> S["meetzo-store.mjs"]
B["/api/billing/create-order"] --> Z["Razorpay"]
B --> S
C["/api/billing/verify-payment"] --> S
D["/api/verification/session"] --> S
E["/api/verification/draft"] --> S
F["/api/verification/finalize"] --> S
G["/api/verification/submit"] --> S
H["/api/report"] --> S
```

**Diagram sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

## Dependency Analysis
- Internal Dependencies
  - Frontend API routes depend on shared store and governance modules.
  - Real-time service depends on shared store for user and session state.
- External Dependencies
  - Firebase SDK for auth and Firestore.
  - face-api.js for local verification.
  - Razorpay SDK for payments.
  - Socket.IO client for real-time connectivity.

```mermaid
graph TB
Next["Next.js API Routes"] --> Store["meetzo-store.mjs"]
Next --> Gov["meetzo-governance.mjs"]
Next --> Firebase["firebase.ts"]
Next --> Face["face-verification.ts"]
Next --> Socket["socket.ts"]
RT["Socket.IO Server"] --> Store
RT --> Gov
```

**Diagram sources**
- [package.json:14-32](file://meetzo/package.json#L14-L32)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)

**Section sources**
- [package.json:14-32](file://meetzo/package.json#L14-L32)

## Performance Considerations
- Frontend
  - Security headers reduce risk and improve transport security.
  - Client-side model loading occurs once per session; ensure model assets are cached.
- Real-time
  - Queue limits and ping timeouts prevent overload.
  - Connection state recovery reduces churn during transient disconnects.
- Shared Store
  - Write queue prevents race conditions; cache TTL balances freshness and performance.
- Scaling
  - Horizontal scaling of the Next.js service is supported by Render.
  - Real-time service can scale horizontally with sticky sessions or a shared state store.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Socket.IO Connectivity
  - Verify NEXT_PUBLIC_SOCKET_URL and CLIENT_ORIGIN are set correctly.
  - Check health endpoint for stats and queue sizes.
- Authentication
  - Ensure Firebase environment variables are present and valid.
- Payments
  - Confirm RAZORPAY_KEY_SECRET is set and signatures match.
- Verification
  - Validate session tokens and statuses before submitting drafts or finalizing.
- Reports
  - Ensure reporter has active premium access to submit special reports.

**Section sources**
- [render.yaml:14-36](file://render.yaml#L14-L36)
- [render.yaml:53-62](file://render.yaml#L53-L62)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

## Conclusion
Meetzo’s architecture cleanly separates the Next.js frontend, the Socket.IO real-time service, and external integrations. API routes act as internal gateways, delegating to shared store and governance modules. Security headers, environment-based configuration, and explicit integration boundaries help maintain robustness and scalability. Deployment on Render supports independent scaling of the web and real-time services.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Deployment Topology and Scaling Strategies
- Services
  - meetzo-web: Next.js frontend, exposed via domain with health check.
  - meetzo-realtime: Socket.IO server, separate domain for WebSocket traffic.
- Load Balancing
  - Render’s managed load balancer distributes traffic across instances.
- Scaling
  - Frontend: Scale replicas based on traffic; leverage CDN and caching.
  - Realtime: Scale horizontally; ensure session affinity or shared state for recovery.
- Observability
  - Health and stats endpoints for monitoring queue sizes, memory, and uptime.

**Section sources**
- [render.yaml:1-63](file://render.yaml#L1-L63)