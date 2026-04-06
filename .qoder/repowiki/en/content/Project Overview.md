# Project Overview

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [wireframe_and_architecture.md](file://wireframe_and_architecture.md)
- [server/index.js](file://server/index.js)
- [src/lib/firebase.ts](file://src/lib/firebase.ts)
- [src/lib/socket.ts](file://src/lib/socket.ts)
- [src/lib/face-verification.ts](file://src/lib/face-verification.ts)
- [src/shared/meetzo-governance.mjs](file://src/shared/meetzo-governance.mjs)
- [src/shared/meetzo-store.mjs](file://src/shared/meetzo-store.mjs)
- [src/app/api/verification/session/route.ts](file://src/app/api/verification/session/route.ts)
- [src/app/api/billing/create-order/route.ts](file://src/app/api/billing/create-order/route.ts)
- [src/app/page.tsx](file://src/app/page.tsx)
- [src/components/chat-access-gate.tsx](file://src/components/chat-access-gate.tsx)
- [src/app/layout.tsx](file://src/app/layout.tsx)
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
Meetzo is a verified random chat platform designed to deliver secure, instant connections with identity verification. It combines a modern Next.js frontend with a Socket.IO-powered real-time backend to enable seamless text and video matching. The platform differentiates itself through:
- Verified vs pending matching lanes to improve trust and reduce risk
- Dual-lane architecture that separates verified and pending users
- Premium subscription model with transparent billing via Razorpay
- Identity verification workflows integrated into the account experience
- Strong moderation and governance controls managed centrally

This overview introduces the platform’s purpose, high-level architecture, and key value propositions for both stakeholders and developers.

## Project Structure
The repository is organized into:
- Frontend (Next.js app) under meetzo/src/app and related UI libraries
- Real-time backend (Express + Socket.IO) under meetzo/server
- Shared governance and persistence logic under meetzo/src/shared
- Utility libraries for Firebase, Socket.IO client, and face verification under meetzo/src/lib
- Deployment and architecture guidance under meetzo/ and at the repository root

```mermaid
graph TB
subgraph "Frontend (Next.js)"
FE_App["src/app/*"]
FE_Lib["src/lib/*"]
FE_Shared["src/shared/*"]
end
subgraph "Realtime Backend (Socket.IO)"
BE_Server["server/index.js"]
end
subgraph "External Integrations"
Ext_Firebase["Firebase Auth + Firestore"]
Ext_Razorpay["Razorpay Billing"]
Ext_FaceAPI["face-api.js models"]
end
FE_App --> FE_Lib
FE_App --> FE_Shared
FE_App --> BE_Server
FE_Lib --> Ext_Firebase
FE_Lib --> Ext_Razorpay
FE_Lib --> Ext_FaceAPI
BE_Server --> Ext_Firebase
BE_Server --> Ext_FaceAPI
```

**Diagram sources**
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [README.md:1-113](file://README.md#L1-L113)
- [package.json:1-45](file://package.json#L1-L45)
- [wireframe_and_architecture.md:1-173](file://wireframe_and_architecture.md#L1-L173)

## Core Components
- Verified identity workflow: Secure, step-based identity verification integrated into the account experience, producing verified/pending states tracked in governance and persisted in the local store.
- Dual-lane matching: Separate queues and rooms for verified and pending users to maintain trust and reduce risk.
- Premium features: Subscription tiers unlock advanced controls, gender filters, and special reporting.
- Real-time engine: Socket.IO server manages queues, compatibility checks, and room creation.
- Moderation and governance: Centralized state machine governs plan tier, moderation status, and thresholds for actions like suspension or banning.

**Section sources**
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)
- [server/index.js:1-582](file://server/index.js#L1-L582)

## Architecture Overview
Meetzo’s architecture blends a modern frontend with a dedicated real-time backend:
- Next.js frontend handles routing, UI, and client integrations for Firebase, Socket.IO, and Razorpay.
- Socket.IO server maintains waiting queues per mode (text/video), enforces compatibility rules, and creates rooms for matched pairs.
- Firebase provides identity and profile storage; face-api.js powers local identity verification.
- Governance and store modules centralize subscription state, moderation thresholds, and verification sessions.

```mermaid
graph TB
subgraph "Client"
UI["Next.js App<br/>UI + Routing"]
SocketClient["socket.io-client"]
FirebaseClient["Firebase SDK"]
FaceVerifier["face-api.js"]
end
subgraph "Realtime Service"
SocketServer["Socket.IO Server<br/>Queues + Rooms"]
end
subgraph "Backend Services"
VerifyAPI["Verification API<br/>create/finalize session"]
BillingAPI["Billing API<br/>create-order"]
end
subgraph "Data"
Firestore["Firebase Firestore"]
Governance["Governance Store<br/>in-memory JSON cache"]
end
UI --> SocketClient
UI --> FirebaseClient
UI --> FaceVerifier
SocketClient --> SocketServer
VerifyAPI --> Firestore
VerifyAPI --> Governance
BillingAPI --> Firestore
SocketServer --> Governance
SocketServer --> Firestore
```

**Diagram sources**
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

## Detailed Component Analysis

### Verified Identity Workflow
The identity workflow is step-based and account-centric:
- Users initiate a verification session via the backend API, which creates a session with a token and secure link.
- The frontend guides users through uploading a photo and recording a live clip.
- Local face verification compares descriptors to determine a match confidence.
- On success, the session is marked verified; on failure, it is marked failed with a reason.
- Profile and governance states reflect verification outcomes.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant API as "Verification API"
participant Store as "Governance Store"
participant Verifier as "Local Face Verifier"
Client->>API : POST /api/verification/session (uid, requestedGender)
API->>Store : createVerificationSession(uid, requestedGender)
API-->>Client : {session, pageUrl, qrCode}
Client->>Verifier : upload photo + record live clip
Verifier-->>Client : {success, distances, message}
Client->>API : POST /api/verification/finalize (sessionId, result)
API->>Store : completeVerificationSession(sessionId, result)
API-->>Client : {profilePatch, session}
```

**Diagram sources**
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/shared/meetzo-store.mjs:287-509](file://src/shared/meetzo-store.mjs#L287-L509)
- [src/lib/face-verification.ts:128-180](file://src/lib/face-verification.ts#L128-L180)

**Section sources**
- [src/app/api/verification/session/route.ts:1-131](file://src/app/api/verification/session/route.ts#L1-L131)
- [src/shared/meetzo-store.mjs:287-509](file://src/shared/meetzo-store.mjs#L287-L509)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)

### Dual-Lane Matching System
Meetzo separates matching into verified and pending lanes:
- Queues are maintained per mode (text/video).
- Compatibility checks enforce verified vs pending parity and optional gender preferences.
- Room creation is immediate upon successful pair matching.

```mermaid
flowchart TD
Start(["User joins queue"]) --> ModeCheck{"Mode: text or video?"}
ModeCheck --> |text| TextQueue["Add to text queue"]
ModeCheck --> |video| VidQueue["Add to video queue"]
TextQueue --> FindPairText{"Compatible stranger found?"}
VidQueue --> FindPairVid{"Compatible stranger found?"}
FindPairText --> |No| WaitText["Emit waiting state"]
FindPairText --> |Yes| CreateRoomText["Create room and emit match_found"]
FindPairVid --> |No| WaitVid["Emit waiting state"]
FindPairVid --> |Yes| CreateRoomVid["Create room and emit match_found"]
```

**Diagram sources**
- [server/index.js:42-170](file://server/index.js#L42-L170)
- [server/index.js:387-504](file://server/index.js#L387-L504)

**Section sources**
- [server/index.js:1-582](file://server/index.js#L1-L582)

### Premium Subscription Model
Meetzo offers transparent premium plans with billing handled by Razorpay:
- Plan catalog defines free, monthly, and yearly tiers with pricing and descriptions.
- Billing API validates plan IDs, constructs orders, and records pending orders.
- Governance state reflects active subscriptions and moderation status.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant Billing as "Billing API"
participant Razorpay as "Razorpay"
participant Store as "Governance Store"
Client->>Billing : POST /api/billing/create-order (uid, planId)
Billing->>Razorpay : create order
Razorpay-->>Billing : {order}
Billing->>Store : rememberPendingOrder(orderId, meta)
Billing-->>Client : {keyId, plan, order}
Client->>Store : activatePremiumPlan(orderId, paymentId)
Store-->>Client : {state : public governance patch}
```

**Diagram sources**
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:557-600](file://src/shared/meetzo-store.mjs#L557-L600)

**Section sources**
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:557-600](file://src/shared/meetzo-store.mjs#L557-L600)

### Moderation and Governance Controls
Central governance manages plan tiers, moderation status, and thresholds:
- Normalization ensures consistent state across requests.
- Thresholds trigger suspensions or bans based on identity-sensitive reports.
- Public patches expose safe fields for client consumption.

```mermaid
flowchart TD
Init["Load user state"] --> Normalize["Normalize governance state"]
Normalize --> CheckSub{"Active premium?"}
CheckSub --> |Yes| AllowFilters["Enable gender filters + special reports"]
CheckSub --> |No| DenyFilters["Disable premium features"]
Reports["Collect reports"] --> Distinct["Count distinct reporters"]
Distinct --> Threshold{">= threshold?"}
Threshold --> |Yes| Action["Apply moderation action<br/>suspend/ban"]
Threshold --> |No| Continue["Continue with current state"]
```

**Diagram sources**
- [src/shared/meetzo-governance.mjs:106-154](file://src/shared/meetzo-governance.mjs#L106-L154)
- [src/shared/meetzo-governance.mjs:181-218](file://src/shared/meetzo-governance.mjs#L181-L218)
- [src/shared/meetzo-store.mjs:602-665](file://src/shared/meetzo-store.mjs#L602-L665)

**Section sources**
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:602-665](file://src/shared/meetzo-store.mjs#L602-L665)

### Frontend Integration Highlights
- Authentication and identity: Firebase SDK initialized from environment variables; client-side gate prevents unauthenticated chat access.
- Real-time connectivity: Socket.IO client resolves URLs based on environment and hostnames.
- Face verification: Client loads face-api.js models and performs descriptor comparisons locally.

**Section sources**
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)
- [src/components/chat-access-gate.tsx:1-40](file://src/components/chat-access-gate.tsx#L1-L40)

## Dependency Analysis
Technology stack and relationships:
- Next.js 16 with React 19, TypeScript, TailwindCSS, and Framer Motion for UI.
- Socket.IO client for real-time communication; Express + Socket.IO server for matchmaking.
- Firebase Auth + Firestore for identity and profile storage.
- Razorpay for billing with INR plans.
- face-api.js for local identity verification.

```mermaid
graph LR
Next["Next.js App"] --> SocketIO["socket.io-client"]
Next --> Firebase["Firebase SDK"]
Next --> Razorpay["Razorpay SDK"]
Next --> FaceAPI["face-api.js"]
SocketIO --> Server["Socket.IO Server"]
Server --> Firebase
Server --> Governance["Governance Store"]
```

**Diagram sources**
- [package.json:14-32](file://package.json#L14-L32)
- [src/lib/socket.ts:1-33](file://src/lib/socket.ts#L1-L33)
- [src/lib/firebase.ts:1-26](file://src/lib/firebase.ts#L1-L26)
- [src/lib/face-verification.ts:1-180](file://src/lib/face-verification.ts#L1-L180)
- [server/index.js:1-582](file://server/index.js#L1-L582)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [package.json:1-45](file://package.json#L1-L45)
- [README.md:5-12](file://README.md#L5-L12)

## Performance Considerations
- Realtime scaling: The current single-instance realtime service is tuned for modest concurrency; sustained high loads require paid infrastructure and possibly shared queues or sticky sessions.
- Queue limits: Per-mode queue limits prevent overload and ensure fair allocation.
- Client-side verification: Local face verification reduces server load and improves privacy.
- Caching: Governance store caches state to minimize disk I/O.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common operational and configuration issues:
- Realtime domain resolution: Until the custom websocket domain is configured, keep NEXT_PUBLIC_SOCKET_URL pointing at the Render realtime URL.
- Environment variables: Ensure Firebase and Razorpay credentials are set; missing keys cause verification or billing failures.
- Queue saturation: If the queue limit is reached, users receive an error and should retry later.
- Moderation blocks: Users with “banned” or “verification_suspended” status cannot start new sessions.

**Section sources**
- [README.md:108-113](file://README.md#L108-L113)
- [src/app/api/billing/create-order/route.ts:19-24](file://src/app/api/billing/create-order/route.ts#L19-L24)
- [server/index.js:436-439](file://server/index.js#L436-L439)
- [src/shared/meetzo-governance.mjs:220-232](file://src/shared/meetzo-governance.mjs#L220-L232)

## Conclusion
Meetzo reimagines random chat by combining verified identity, dual-lane matching, and a premium-first model. Its architecture balances developer productivity (Next.js) with real-time responsiveness (Socket.IO), while integrating Firebase and Razorpay for identity and billing. The governance and store modules centralize moderation and subscription logic, enabling scalable, transparent operations.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Practical Examples
- Verified vs pending matching: Verified users are matched only with other verified users; pending users remain in separate lanes until they complete verification.
- Premium features: Subscribers gain gender filters and special reporting; moderation thresholds apply to identity-sensitive reasons.
- Example flows:
  - Start chat: Users sign in, choose mode, and join the appropriate queue; verified users wait in verified lanes.
  - Verification: Users create a session, upload a photo, record a live clip, and receive a result; profile and governance update accordingly.
  - Billing: Users select a plan, create an order via Razorpay, and activate premium features upon payment confirmation.

**Section sources**
- [src/app/page.tsx:21-81](file://src/app/page.tsx#L21-L81)
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:287-509](file://src/shared/meetzo-store.mjs#L287-L509)
- [src/app/api/billing/create-order/route.ts:1-64](file://src/app/api/billing/create-order/route.ts#L1-L64)

### Technology Stack Summary
- Frontend: Next.js 16, React 19, TypeScript, TailwindCSS, Framer Motion
- Realtime: Socket.IO (client/server)
- Identity: Firebase Auth + Firestore
- Payments: Razorpay
- Verification: face-api.js (local)
- Backend: Node.js, Express

**Section sources**
- [README.md:5-12](file://README.md#L5-L12)
- [package.json:14-32](file://package.json#L14-L32)

### Deployment Topology
- Web service: Next.js app serving the frontend
- Realtime service: Socket.IO server for matchmaking
- Domains: Custom domains for web and websocket endpoints
- Render Blueprint: Preconfigured deployment topology

**Section sources**
- [README.md:56-113](file://README.md#L56-L113)
- [wireframe_and_architecture.md:102-173](file://wireframe_and_architecture.md#L102-L173)

### Business Model Differentiation
- Verified lanes: Verified users enjoy higher-quality matches and premium controls.
- Premium tiers: Transparent monthly/yearly plans with strong moderation and governance.
- Identity-first: Verification is optional but unlocks verified lanes and premium features.
- Moderation thresholds: Automated enforcement of moderation actions for identity-sensitive reports.

**Section sources**
- [src/shared/meetzo-governance.mjs:1-233](file://src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:602-665](file://src/shared/meetzo-store.mjs#L602-L665)
- [src/app/page.tsx:21-81](file://src/app/page.tsx#L21-L81)