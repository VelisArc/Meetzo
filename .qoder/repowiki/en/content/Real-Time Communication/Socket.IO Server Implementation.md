# Socket.IO Server Implementation

<cite>
**Referenced Files in This Document**
- [index.js](file://meetzo/server/index.js)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [package.json](file://meetzo/server/package.json)
- [README.md](file://meetzo/README.md)
- [render.yaml](file://render.yaml)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [text page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [video page.tsx](file://meetzo/src/app/chat/video/page.tsx)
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
This document explains the Socket.IO server implementation powering Meetzo’s real-time text and video chat. It covers server initialization with CORS and transport settings, connection lifecycle and state management, queue management for matching, the matching algorithm separating verified and pending users with gender preferences, practical configuration options, memory monitoring, health endpoints, graceful shutdown, and operational guidance for scaling and stability.

## Project Structure
The real-time server is implemented as a standalone Node.js module under meetzo/server, with a small client library in the Next.js app that connects to it. The server exposes health and stats endpoints and integrates with shared governance and store modules to enforce moderation and profile synchronization.

```mermaid
graph TB
subgraph "Realtime Server"
S["Express app<br/>HTTP server"]
IO["Socket.IO Server"]
Q1["Text Queue (Set)"]
Q2["Video Queue (Set)"]
U["Connected Users Map"]
end
subgraph "Client Apps"
C1["Next.js Text Chat Page"]
C2["Next.js Video Chat Page"]
CLI["Socket Client Library"]
end
subgraph "Shared Services"
G["Governance Module"]
ST["Store Module"]
end
C1 --> CLI
C2 --> CLI
CLI --> IO
IO --> S
IO --> Q1
IO --> Q2
IO --> U
IO --> G
IO --> ST
```

**Diagram sources**
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [text page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [video page.tsx:1-577](file://meetzo/src/app/chat/video/page.tsx#L1-L577)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [README.md:1-113](file://meetzo/README.md#L1-L113)

## Core Components
- Express + HTTP server hosting Socket.IO
- Socket.IO server with CORS, transport, buffer, and ping settings
- In-memory queues for text and video modes
- Connected users registry with profile and filters
- Matching algorithm enforcing verified/pending lanes and gender preferences
- Health and stats endpoints
- Graceful shutdown with signal handling

**Section sources**
- [index.js:25-40](file://meetzo/server/index.js#L25-L40)
- [index.js:42-47](file://meetzo/server/index.js#L42-L47)
- [index.js:82-88](file://meetzo/server/index.js#L82-L88)
- [index.js:218-364](file://meetzo/server/index.js#L218-L364)
- [index.js:555-582](file://meetzo/server/index.js#L555-L582)

## Architecture Overview
The server initializes an HTTP server and wraps it with Socket.IO. It enforces CORS for allowed origins, sets transport protocols, and configures connection state recovery. On connection, clients register profile and filters, join a queue by mode, and are matched with compatible peers. Messages and signaling are routed through rooms. Health and stats endpoints expose runtime metrics.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant SocketLib as "Socket Client"
participant Server as "Socket.IO Server"
participant Store as "Store/Governance"
Client->>SocketLib : "connect()"
SocketLib->>Server : "connect"
Server->>Server : "initialize user state"
Client->>SocketLib : "emit join_queue {mode, profile, filters}"
SocketLib->>Server : "join_queue"
Server->>Store : "getUserGovernancePatch(uid)"
Store-->>Server : "governance patch"
Server->>Store : "getUserProfilePatch(uid)"
Store-->>Server : "profile patch"
Server->>Server : "normalize gender/preference"
Server->>Server : "check moderation block"
Server->>Server : "prune queue"
Server->>Server : "find compatible stranger"
alt "no match"
Server-->>SocketLib : "emit waiting"
else "match found"
Server-->>SocketLib : "emit match_found (two peers)"
end
```

**Diagram sources**
- [index.js:366-504](file://meetzo/server/index.js#L366-L504)
- [meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)
- [meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)

## Detailed Component Analysis

### Server Initialization and Transport Configuration
- CORS: Origin list is loaded from environment; defaults to wildcard when empty. Methods allowed include GET and POST.
- Transports: Both WebSocket and polling are enabled.
- Buffer size: Controlled via environment variable for HTTP payload size.
- Ping interval and timeout: Configurable via environment variables.
- Connection state recovery: Enabled with a maximum disconnection duration and skipping middlewares during recovery.
- Health endpoint: Returns stats payload including queue sizes, connected users, active rooms, memory, and uptime.

Practical configuration options:
- CLIENT_ORIGIN: Comma-separated list of allowed origins
- SOCKET_PING_INTERVAL_MS: Heartbeat interval
- SOCKET_PING_TIMEOUT_MS: Timeout for heartbeat
- SOCKET_MAX_HTTP_BUFFER_SIZE: Max HTTP payload size
- QUEUE_LIMIT_PER_MODE: Per-mode queue cap

**Section sources**
- [index.js:10-16](file://meetzo/server/index.js#L10-L16)
- [index.js:19-23](file://meetzo/server/index.js#L19-L23)
- [index.js:26-40](file://meetzo/server/index.js#L26-L40)
- [index.js:218-364](file://meetzo/server/index.js#L218-L364)
- [README.md:102-106](file://meetzo/README.md#L102-L106)
- [render.yaml:53-62](file://render.yaml#L53-L62)

### Connection Handling and State Management
- On connect, a user object is initialized with:
  - Identity: socket id, room, mode, timestamps
  - Profile: uid, fullName, avatarUrl, gender, verified flag, plan tier, moderation status
  - Filters: preferredGender
- Profile and filters are synchronized from governance and profile stores upon joining the queue.
- Gender normalization ensures allowed values; preference normalization enforces allowed options.
- Moderation block messages prevent entry when accounts are suspended or banned.

```mermaid
flowchart TD
Start(["On connection"]) --> Init["Create user state"]
Init --> Join["join_queue handler"]
Join --> ValidateMode{"mode is text or video?"}
ValidateMode --> |No| ErrMode["emit queue_error"]
ValidateMode --> |Yes| LoadProfile["load governance + profile patches"]
LoadProfile --> Normalize["normalize gender and preference"]
Normalize --> Block{"moderation block?"}
Block --> |Yes| ErrBlock["emit queue_error"]
Block --> |No| Prune["pruneQueue(mode)"]
Prune --> Find["getNextAvailableStranger(mode)"]
Find --> Found{"stranger found?"}
Found --> |No| Enqueue["add to queue and emit waiting"]
Found --> |Yes| Room["create room and join both peers"]
Room --> Match["emit match_found to both"]
```

**Diagram sources**
- [index.js:366-504](file://meetzo/server/index.js#L366-L504)
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)
- [meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)
- [meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)

**Section sources**
- [index.js:366-385](file://meetzo/server/index.js#L366-L385)
- [index.js:409-424](file://meetzo/server/index.js#L409-L424)
- [index.js:62-68](file://meetzo/server/index.js#L62-L68)
- [meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)

### Queue Management System
- Two queues: one for text, one for video, implemented as Sets keyed by socket ids.
- Size limit per mode controlled by environment variable.
- Pruning removes disconnected or invalid entries and peers already in rooms or in a different mode.
- When a match is not immediately found, the client receives a waiting message indicating whether it is verified-only or pending-only depending on the mode and user verification status.

Key behaviors:
- Enqueue when no compatible stranger is found
- Dequeue on leave/disconnect and when a match occurs
- Prune before searching to keep queues healthy

**Section sources**
- [index.js:42-43](file://meetzo/server/index.js#L42-L43)
- [index.js:16-16](file://meetzo/server/index.js#L16)
- [index.js:124-135](file://meetzo/server/index.js#L124-L135)
- [index.js:434-460](file://meetzo/server/index.js#L434-L460)

### Matching Algorithm
Compatibility is determined by:
- Verified vs pending parity: both users must share the same verification state
- Gender preferences: each user’s preferredGender must match the other’s gender
- Bidirectional compatibility: both users must be compatible with each other

```mermaid
flowchart TD
A["currentUser"] --> B["filters.preferredGender"]
C["candidateUser"] --> D["profile.gender"]
B --> E{"compatible?"}
D --> E
A --> F["profile.verified"]
C --> G["candidate.profile.verified"]
F --> H{"verified parity?"}
G --> H
E --> I{"both true?"}
H --> I
I --> |Yes| OK["match"]
I --> |No| Skip["skip candidate"]
```

**Diagram sources**
- [index.js:82-88](file://meetzo/server/index.js#L82-L88)
- [index.js:70-80](file://meetzo/server/index.js#L70-L80)

**Section sources**
- [index.js:82-88](file://meetzo/server/index.js#L82-L88)
- [index.js:70-80](file://meetzo/server/index.js#L70-L80)

### Message and Signal Handling
- Text messages: sanitized to a maximum length and forwarded to the peer in the room.
- Typing indicators: broadcast to the peer.
- WebRTC signaling: bidirectional signaling events are relayed to the peer in the room.

Operational notes:
- Rooms are created per match and peers join the same room id.
- Disconnect cleans up queues, rooms, and user state.

**Section sources**
- [index.js:506-537](file://meetzo/server/index.js#L506-L537)
- [index.js:172-208](file://meetzo/server/index.js#L172-L208)

### Health and Stats Endpoints
- Root page: basic status and queue counts
- /health: JSON with stats payload
- /stats: JSON with stats payload

Stats include:
- textQueue, videoQueue, connectedUsers, activeRooms, queueLimitPerMode, memory snapshot, uptime

**Section sources**
- [index.js:218-364](file://meetzo/server/index.js#L218-L364)
- [index.js:112-122](file://meetzo/server/index.js#L112-L122)
- [index.js:90-98](file://meetzo/server/index.js#L90-L98)
- [index.js:100-110](file://meetzo/server/index.js#L100-L110)

### Graceful Shutdown and Signal Handling
- SIGTERM/SIGINT handlers trigger a controlled shutdown:
  - Broadcast queue_error to all clients
  - Close Socket.IO and HTTP server
  - Exit process with success or fallback timeout

**Section sources**
- [index.js:555-582](file://meetzo/server/index.js#L555-L582)

## Dependency Analysis
- Server depends on:
  - Express for HTTP routing and middleware
  - Socket.IO for real-time bidirectional communication
  - CORS for cross-origin policy
  - Governance and store modules for user state and moderation
- Client depends on:
  - socket.io-client for connection and reconnection
  - React components for UI and signaling in video mode

```mermaid
graph LR
P["package.json"] --> E["Express"]
P --> SIO["Socket.IO"]
P --> C["CORS"]
IDX["index.js"] --> E
IDX --> SIO
IDX --> C
IDX --> GOV["meetzo-governance.mjs"]
IDX --> STORE["meetzo-store.mjs"]
CLI["socket.ts"] --> SIOC["socket.io-client"]
TXT["text page.tsx"] --> CLI
VID["video page.tsx"] --> CLI
```

**Diagram sources**
- [package.json:10-14](file://meetzo/server/package.json#L10-L14)
- [index.js:1-4](file://meetzo/server/index.js#L1-L4)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [text page.tsx:11](file://meetzo/src/app/chat/text/page.tsx#L11)
- [video page.tsx:23](file://meetzo/src/app/chat/video/page.tsx#L23)

**Section sources**
- [package.json:10-14](file://meetzo/server/package.json#L10-L14)
- [index.js:1-4](file://meetzo/server/index.js#L1-L4)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

## Performance Considerations
- Concurrency: Socket.IO handles thousands of concurrent connections efficiently with polling and WebSocket fallback.
- Memory usage: The server maintains in-memory queues and a user registry. Monitor memory via the /health endpoint and adjust queue limits accordingly.
- Scaling: The current implementation is tuned for a single-instance deployment. For sustained 1000+ concurrent users, consider:
  - Paid infrastructure
  - Shared queue and sticky sessions across instances
  - Horizontal scaling with Redis adapter and load balancing
- Queue pruning: Regular pruning prevents stale entries from accumulating and consuming memory.
- Transport tuning: Adjust ping intervals/timeouts and buffer sizes to balance responsiveness and resource usage.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Connection failures:
  - Verify CLIENT_ORIGIN includes your frontend domain(s)
  - Confirm CORS configuration allows your origin
  - Check network connectivity and firewall rules
- Queue overflow:
  - Increase QUEUE_LIMIT_PER_MODE if necessary
  - Monitor /health for queue sizes and consider temporary rate limiting
- Server instability:
  - Review memory snapshots from /health and reduce queue sizes or scale horizontally
  - Ensure graceful shutdown signals are handled (SIGTERM/SIGINT)
- Matching not occurring:
  - Verify both users are in the same mode (text/video)
  - Ensure users are in the same verification lane (verified vs pending)
  - Confirm gender preferences are compatible
- Moderation blocks:
  - If a user is suspended or banned, they receive a queue_error with the block message

**Section sources**
- [index.js:218-364](file://meetzo/server/index.js#L218-L364)
- [index.js:436-439](file://meetzo/server/index.js#L436-L439)
- [meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)

## Conclusion
The Socket.IO server provides a robust foundation for Meetzo’s real-time chat with configurable transport, strict moderation integration, and efficient matching logic. By tuning environment variables, monitoring health endpoints, and implementing graceful shutdown, operators can maintain stability and scalability. For high-load scenarios, consider horizontal scaling with shared state and Redis adapters.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Practical Configuration Options
- CLIENT_ORIGIN: List of allowed origins for CORS
- SOCKET_PING_INTERVAL_MS: Heartbeat interval in milliseconds
- SOCKET_PING_TIMEOUT_MS: Heartbeat timeout in milliseconds
- SOCKET_MAX_HTTP_BUFFER_SIZE: Maximum HTTP payload size
- QUEUE_LIMIT_PER_MODE: Maximum queue size per mode

**Section sources**
- [README.md:102-106](file://meetzo/README.md#L102-L106)
- [render.yaml:53-62](file://render.yaml#L53-L62)

### Health and Stats Payload Fields
- textQueue: Current number of users in the text queue
- videoQueue: Current number of users in the video queue
- connectedUsers: Total connected users
- activeRooms: Count of active chat rooms
- queueLimitPerMode: Maximum queue size per mode
- memory: RSS, heapUsed, heapTotal in MB
- uptime: Process uptime in seconds

**Section sources**
- [index.js:112-122](file://meetzo/server/index.js#L112-L122)
- [index.js:90-98](file://meetzo/server/index.js#L90-L98)