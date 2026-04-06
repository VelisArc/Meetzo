# Deployment & Operations

<cite>
**Referenced Files in This Document**
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)
- [meetzo/package.json](file://meetzo/package.json)
- [meetzo/next.config.ts](file://meetzo/next.config.ts)
- [meetzo/src/lib/socket.ts](file://meetzo/src/lib/socket.ts)
- [meetzo/README.md](file://meetzo/README.md)
- [meetzo/src/lib/firebase.ts](file://meetzo/src/lib/firebase.ts)
- [meetzo/src/app/api/billing/create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [meetzo/src/app/api/billing/verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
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
This document provides production-grade deployment and operations guidance for Meetzo. It explains the Render Blueprint configuration, recommended service topology (separate web and realtime services), environment setup, custom domain mapping, production requirements (Node.js versions, memory, performance tuning), and operational procedures including deployment workflows, rollbacks, monitoring, scaling, security, maintenance, and troubleshooting.

## Project Structure
Meetzo is organized into:
- A Next.js frontend application under meetzo/
- A Socket.IO realtime service under meetzo/server/
- A Render Blueprint configuration at the repository root (render.yaml)
- Operational documentation and deployment notes in README.md

```mermaid
graph TB
subgraph "Repository Root"
RY["render.yaml"]
end
subgraph "Web Application (meetzo/) "
PKG["package.json<br/>Node.js 22.x"]
NEXT["next.config.ts<br/>Security Headers"]
APP["Next.js App"]
end
subgraph "Realtime Service (meetzo/server)"
SRV["index.js<br/>Express + Socket.IO"]
end
RY --> |"Defines services"| PKG
RY --> |"Defines services"| SRV
APP --> |"Uses"| PKG
APP --> |"CORS origins"| SRV
APP --> |"Security headers"| NEXT
```

**Diagram sources**
- [render.yaml](file://render.yaml)
- [meetzo/package.json](file://meetzo/package.json)
- [meetzo/next.config.ts](file://meetzo/next.config.ts)
- [meetzo/server/index.js](file://meetzo/server/index.js)

**Section sources**
- [render.yaml](file://render.yaml)
- [meetzo/package.json](file://meetzo/package.json)
- [meetzo/next.config.ts](file://meetzo/next.config.ts)
- [meetzo/server/index.js](file://meetzo/server/index.js)

## Core Components
- Web service (meetzo-web): Serves the Next.js application, configured via render.yaml and next.config.ts.
- Realtime service (meetzo-realtime): Serves Socket.IO matchmaking, configured via render.yaml and index.js.
- Environment variables: Managed in render.yaml for both services and consumed by the applications.
- Security headers: Applied by Next.js to harden HTTP responses.
- Client socket resolver: Selects the appropriate Socket.IO endpoint based on environment and host.

**Section sources**
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)
- [meetzo/next.config.ts](file://meetzo/next.config.ts)
- [meetzo/src/lib/socket.ts](file://meetzo/src/lib/socket.ts)

## Architecture Overview
The production architecture separates concerns across two Render services:
- Web service: Hosts the Next.js frontend and static assets, enforces security headers, and integrates with Firebase and payment APIs.
- Realtime service: Hosts the Socket.IO server for text and video matchmaking, with configurable CORS origins and queue limits.

```mermaid
graph TB
Client["Browser (Next.js App)"]
Web["Render Web Service<br/>meetzo-web"]
RT["Render Realtime Service<br/>meetzo-realtime"]
CORS["CORS Policy<br/>CLIENT_ORIGIN"]
Health["Health Endpoint<br/>/health"]
Stats["Stats Endpoint<br/>/stats"]
Client --> |HTTPS| Web
Client --> |Socket.IO| RT
Web --> |Fetch| RT
RT --> Health
RT --> Stats
RT --> CORS
```

**Diagram sources**
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)

**Section sources**
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)

## Detailed Component Analysis

### Render Blueprint Configuration (render.yaml)
- Two services are defined:
  - meetzo-web: Next.js app, Node runtime, custom domain mapping, environment variables for site URL, Socket.IO URL, Firebase, and Razorpay.
  - meetzo-realtime: Socket.IO server, Node runtime, custom domain mapping, CORS origins, ping/timeout/buffer sizing, and queue limit per mode.
- Build and start commands are tailored to each service’s root directory.
- Health checks are defined for both services.

Operational implications:
- Separate services enable independent scaling and deployment.
- Realtime service uses environment variables to configure CORS origins and connection behavior.
- Secret variables are marked as non-synced to prevent exposure in logs.

**Section sources**
- [render.yaml](file://render.yaml)

### Realtime Service Implementation (Socket.IO Server)
Key behaviors:
- CORS policy is dynamically configured from CLIENT_ORIGIN, allowing optional wildcard fallback.
- Transport protocols include WebSocket and polling; buffer sizes and ping intervals are tunable.
- Connection state recovery allows short disconnections to resume seamlessly.
- Queue management supports text and video modes with per-mode limits.
- Health and stats endpoints expose operational metrics.

```mermaid
sequenceDiagram
participant Client as "Browser"
participant Web as "Web Service"
participant RT as "Realtime Service"
participant IO as "Socket.IO Server"
Client->>Web : "Load Next.js App"
Web->>RT : "Fetch /health (optional)"
RT-->>Web : "{ ok : true, ... }"
Client->>IO : "Connect via socket.io-client"
IO-->>Client : "Connection established"
Client->>IO : "join_queue(mode, profile, filters)"
IO-->>Client : "match_found(roomId, stranger)"
Client->>IO : "send_message/receive_message"
IO-->>Client : "Receive messages"
Client->>IO : "disconnect"
IO-->>Client : "Graceful shutdown on SIGTERM/SIGINT"
```

**Diagram sources**
- [meetzo/server/index.js](file://meetzo/server/index.js)
- [meetzo/src/lib/socket.ts](file://meetzo/src/lib/socket.ts)

**Section sources**
- [meetzo/server/index.js](file://meetzo/server/index.js)

### Frontend Security Headers (Next.js)
Security headers applied include Referrer-Policy, X-Content-Type-Options, X-Frame-Options, Permissions-Policy, and Strict-Transport-Security. These headers protect against common web vulnerabilities and enforce secure transport.

**Section sources**
- [meetzo/next.config.ts](file://meetzo/next.config.ts)

### Environment Variable Management
- Web service variables include site URL, Socket.IO URL, Firebase keys, and Razorpay keys.
- Realtime service variables include NODE_ENV, CLIENT_ORIGIN, ping/timeout/buffer sizes, and queue limits.
- Secrets are marked as non-synced to avoid logging sensitive values.

Practical guidance:
- Populate secrets in the Render dashboard after initial blueprint creation.
- Ensure CLIENT_ORIGIN matches the web domain(s) and Render web service URL during development.

**Section sources**
- [render.yaml](file://render.yaml)

### Service Orchestration and Domain Mapping
- Web service domain: meetzo.online
- Realtime service domain: ws.meetzo.online
- DNS updates are required; the README notes that ws.meetzo.online may not resolve immediately and advises keeping NEXT_PUBLIC_SOCKET_URL pointing to the Render realtime URL until DNS is fully active.

**Section sources**
- [render.yaml](file://render.yaml)
- [meetzo/README.md](file://meetzo/README.md)

### Production Node.js Version and Memory Allocation
- The web app declares Node.js 22.x compatibility.
- Realtime service runs on Node.js with a default port binding to $PORT.
- Memory snapshots and stats endpoints are exposed for monitoring.

Recommendations:
- Pin Node.js to a supported 22.x version in production.
- Monitor RSS and heap usage via /stats and adjust instance plans accordingly.

**Section sources**
- [meetzo/package.json](file://meetzo/package.json)
- [meetzo/server/index.js](file://meetzo/server/index.js)

### Payment Integration and Security
- Billing endpoints require NEXT_PUBLIC_RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.
- Order creation and payment verification endpoints validate signatures and pending orders.

Operational notes:
- Ensure RAZORPAY_KEY_SECRET is set as a secret variable.
- Verify payment callbacks and signatures in production.

**Section sources**
- [meetzo/src/app/api/billing/create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [meetzo/src/app/api/billing/verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)

## Dependency Analysis
- The web app depends on Next.js and consumes Firebase and Socket.IO configuration from environment variables.
- The realtime service depends on Express, HTTP server, Socket.IO, and CORS.
- The Socket.IO client selects the endpoint based on environment and host.

```mermaid
graph LR
Web["Web Service"]
Realtime["Realtime Service"]
SocketClient["Socket.IO Client"]
Firebase["Firebase Config"]
Payments["Razorpay Keys"]
Web --> SocketClient
SocketClient --> Realtime
Web --> Firebase
Web --> Payments
```

**Diagram sources**
- [meetzo/src/lib/socket.ts](file://meetzo/src/lib/socket.ts)
- [meetzo/src/lib/firebase.ts](file://meetzo/src/lib/firebase.ts)
- [meetzo/server/index.js](file://meetzo/server/index.js)

**Section sources**
- [meetzo/src/lib/socket.ts](file://meetzo/src/lib/socket.ts)
- [meetzo/src/lib/firebase.ts](file://meetzo/src/lib/firebase.ts)
- [meetzo/server/index.js](file://meetzo/server/index.js)

## Performance Considerations
- Realtime tuning parameters:
  - Ping interval and timeout define keepalive behavior.
  - HTTP buffer size controls message payload capacity.
  - Per-mode queue limit prevents overload.
- Monitoring endpoints:
  - /health returns operational status and stats.
  - /stats returns queue sizes, connected users, active rooms, memory, and uptime.
- Recommendations:
  - Use /stats to track queue growth and memory usage.
  - Scale the realtime service to a paid plan for sustained 1000+ concurrent users.
  - Consider sticky sessions or shared queues for horizontal scaling beyond free tier.

**Section sources**
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)

## Troubleshooting Guide
Common issues and resolutions:
- Realtime domain not resolving:
  - Keep NEXT_PUBLIC_SOCKET_URL pointing to the Render realtime URL until ws.meetzo.online resolves.
- CORS errors:
  - Ensure CLIENT_ORIGIN includes the web domain and Render web service URL.
- Health check failures:
  - Confirm healthCheckPath and service readiness.
- Payment failures:
  - Verify NEXT_PUBLIC_RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set and valid.
- Graceful shutdown:
  - The realtime service emits a queue error and closes connections on SIGTERM/SIGINT.

**Section sources**
- [meetzo/README.md](file://meetzo/README.md)
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)

## Conclusion
Meetzo’s production deployment relies on a clear separation between the Next.js web service and the Socket.IO realtime service, orchestrated via Render Blueprint. By configuring environment variables, custom domains, and security headers, and by monitoring queue sizes and memory usage, teams can operate a reliable, secure, and scalable platform. For sustained high concurrency, upgrade to paid infrastructure and implement sticky sessions or shared queues.

## Appendices

### Deployment Workflow (Render)
- Push repository to a Git provider.
- In Render, create a new Blueprint pointing to the repository root.
- Fill secret-only variables in the Render dashboard.
- Add custom domains:
  - meetzo.online on the web service.
  - ws.meetzo.online on the realtime service.
- Update DNS as instructed by Render and verify both domains.

**Section sources**
- [meetzo/README.md](file://meetzo/README.md)
- [render.yaml](file://render.yaml)

### Rollback Procedures
- Use Render’s revision history to revert to a previous successful build.
- For the realtime service, rolling back may interrupt active matches; coordinate with users and monitor /health and /stats.

**Section sources**
- [render.yaml](file://render.yaml)
- [meetzo/server/index.js](file://meetzo/server/index.js)

### Monitoring Setup
- Health: GET /health on the realtime service.
- Stats: GET /stats on the realtime service.
- Browser console and network tabs for real-time connectivity.
- Next.js logs and Render logs for application-level insights.

**Section sources**
- [meetzo/server/index.js](file://meetzo/server/index.js)

### Scaling Considerations
- Horizontal scaling:
  - Sticky sessions or shared queues are recommended for production beyond free tier.
  - Load test to validate queue and memory behavior.
- Vertical scaling:
  - Upgrade the realtime service plan to increase CPU/memory.
- Load balancing:
  - Use Render’s managed routing; ensure CLIENT_ORIGIN covers all frontends.

**Section sources**
- [meetzo/README.md](file://meetzo/README.md)
- [render.yaml](file://render.yaml)

### Security Configuration
- HTTPS enforced via Strict-Transport-Security.
- CORS controlled by CLIENT_ORIGIN for the realtime service.
- Secrets stored as non-synced environment variables.
- Payment security handled by validating signatures and pending orders.

**Section sources**
- [meetzo/next.config.ts](file://meetzo/next.config.ts)
- [render.yaml](file://render.yaml)
- [meetzo/src/app/api/billing/verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)

### Maintenance Procedures
- Updates:
  - Trigger redeployments via Render Blueprint; monitor /health and /stats post-deploy.
- Backups:
  - Back up Firestore and any persistent state; treat realtime queues as ephemeral.
- Performance monitoring:
  - Track queue sizes, memory usage, and active rooms; alert on anomalies.

**Section sources**
- [meetzo/server/index.js](file://meetzo/server/index.js)