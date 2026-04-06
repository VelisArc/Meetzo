# Real-Time Communication

<cite>
**Referenced Files in This Document**
- [server/index.js](file://meetzo/server/index.js)
- [src/lib/socket.ts](file://meetzo/src/lib/socket.ts)
- [src/app/chat/text/page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [src/app/chat/video/page.tsx](file://meetzo/src/app/chat/video/page.tsx)
- [src/components/chat-access-gate.tsx](file://meetzo/src/components/chat-access-gate.tsx)
- [src/types/profile.ts](file://meetzo/src/types/profile.ts)
- [src/shared/meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [src/shared/meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [server/package.json](file://meetzo/server/package.json)
- [package.json](file://meetzo/package.json)
- [README.md](file://meetzo/README.md)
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
This document explains the real-time communication system powering Meetzo’s text and video chat. It covers the Socket.IO server implementation, dual-lane matching architecture (verified vs pending), queue management, room creation, event broadcasting, user state synchronization, and the chat access gate. It also documents the integration with WebRTC for video calling, including signaling, peer connection establishment, and media stream handling. Finally, it provides performance considerations, scaling strategies, and troubleshooting guidance for connection issues, matching failures, and real-time communication problems.

## Project Structure
The real-time system spans two parts:
- Frontend React application (Next.js) with client-side Socket.IO integration and UI for text and video chat.
- Socket.IO server that manages queues, matching, rooms, and broadcasting events.

```mermaid
graph TB
subgraph "Frontend"
FE_Text["Text Chat Page<br/>src/app/chat/text/page.tsx"]
FE_Video["Video Chat Page<br/>src/app/chat/video/page.tsx"]
FE_Client["Socket Client<br/>src/lib/socket.ts"]
FE_Gate["Chat Access Gate<br/>src/components/chat-access-gate.tsx"]
end
subgraph "Realtime Server"
IO_Server["Socket.IO Server<br/>meetzo/server/index.js"]
end
subgraph "Shared"
Types["Types & Options<br/>src/types/profile.ts"]
Governance["Governance & Store<br/>src/shared/meetzo-governance.mjs<br/>src/shared/meetzo-store.mjs"]
end
FE_Text --> FE_Client
FE_Video --> FE_Client
FE_Client --> IO_Server
FE_Gate --> FE_Text
FE_Gate --> FE_Video
IO_Server --> Governance
IO_Server --> Types
```

**Diagram sources**
- [server/index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [src/lib/socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [src/app/chat/text/page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [src/app/chat/video/page.tsx:1-577](file://meetzo/src/app/chat/video/page.tsx#L1-L577)
- [src/components/chat-access-gate.tsx:1-40](file://meetzo/src/components/chat-access-gate.tsx#L1-L40)
- [src/types/profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [src/shared/meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [src/shared/meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [README.md:1-113](file://meetzo/README.md#L1-L113)
- [server/package.json:1-16](file://meetzo/server/package.json#L1-L16)
- [package.json:1-45](file://meetzo/package.json#L1-L45)

## Core Components
- Socket.IO Server: Manages connected users, queues, matching, rooms, and event broadcasting.
- Client Socket Integration: Resolves environment-based URLs and configures transport and reconnection.
- Text Chat UI: Handles queue join, waiting, matching, message sending, typing indicators, and disconnection.
- Video Chat UI: Adds WebRTC signaling, peer connection setup, media streams, and controls for mute/video.
- Chat Access Gate: Enforces sign-in and moderation status before allowing chat access.
- Governance and Store: Provides governance patches, profile patches, and moderation thresholds used during matching.

**Section sources**
- [server/index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [src/lib/socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)
- [src/app/chat/text/page.tsx:98-235](file://meetzo/src/app/chat/text/page.tsx#L98-L235)
- [src/app/chat/video/page.tsx:232-337](file://meetzo/src/app/chat/video/page.tsx#L232-L337)
- [src/components/chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [src/shared/meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)
- [src/shared/meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)

## Architecture Overview
The system uses a dual-lane matching model:
- Verified lane: Users with verified identities.
- Pending lane: Signed-in users without verified identity.
Matching occurs within the same mode (text or video) and respects gender preferences and moderation status.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant Socket as "Socket.IO Server"
participant Store as "Governance/Store"
participant Room as "Room"
Client->>Socket : "join_queue" {mode, profile, filters}
Socket->>Store : "getUserGovernancePatch(uid)"
Store-->>Socket : "Governance patch"
Socket->>Store : "getUserProfilePatch(uid)"
Store-->>Socket : "Profile patch"
Socket->>Socket : "normalize gender/preference"
Socket->>Socket : "check moderation block"
alt Queue limit reached
Socket-->>Client : "queue_error"
else Found match
Socket->>Room : "create room"
Socket->>Client : "match_found" (initiator=true/false)
else No match
Socket->>Socket : "add to waitingQueueText/waitingQueueVideo"
Socket-->>Client : "waiting"
end
```

**Diagram sources**
- [server/index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [src/shared/meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)
- [src/shared/meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)

## Detailed Component Analysis

### Socket.IO Server Implementation
Key responsibilities:
- Connection lifecycle: initialize user state, prune queues, handle disconnects.
- Queue management: maintain separate sets for text and video modes, enforce limits.
- Matching: compatible user discovery, room creation, and broadcast.
- Event handling: message sending, typing indicators, WebRTC signaling, and next actions.
- Stats and health: expose queue sizes, connected users, active rooms, and memory metrics.

```mermaid
flowchart TD
Start(["Connection"]) --> InitUser["Initialize user state"]
InitUser --> JoinQueue["join_queue"]
JoinQueue --> Validate["Validate mode/profile/filters"]
Validate --> FetchPatches["Fetch governance & profile patches"]
FetchPatches --> Normalize["Normalize gender & preference"]
Normalize --> BlockCheck{"Moderation block?"}
BlockCheck --> |Yes| QueueError["Emit queue_error"]
BlockCheck --> |No| ModeCheck{"Mode text or video?"}
ModeCheck --> |Invalid| QueueError
ModeCheck --> |Valid| LimitCheck{"Queue limit reached?"}
LimitCheck --> |Yes| QueueError
LimitCheck --> |No| FindMatch["getNextAvailableStranger"]
FindMatch --> Found{"Match found?"}
Found --> |Yes| CreateRoom["Create room & join both clients"]
CreateRoom --> BroadcastMatch["Broadcast match_found to both"]
Found --> |No| AddQueue["Add to waiting queue"]
AddQueue --> Waiting["Emit waiting"]
BroadcastMatch --> End(["Idle"])
Waiting --> End
QueueError --> End
```

**Diagram sources**
- [server/index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [server/index.js:137-170](file://meetzo/server/index.js#L137-L170)
- [server/index.js:42-44](file://meetzo/server/index.js#L42-L44)

**Section sources**
- [server/index.js:42-44](file://meetzo/server/index.js#L42-L44)
- [server/index.js:124-135](file://meetzo/server/index.js#L124-L135)
- [server/index.js:137-170](file://meetzo/server/index.js#L137-L170)
- [server/index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [server/index.js:506-537](file://meetzo/server/index.js#L506-L537)
- [server/index.js:544-548](file://meetzo/server/index.js#L544-L548)

### Dual-Lane Matching Architecture
- Verified vs Pending lanes: Determined by profile verification status.
- Gender preference filtering: Controlled by governance flags and user settings.
- Compatibility check: Ensures both users’ verification lanes and preferences match.

```mermaid
classDiagram
class User {
+string id
+string room
+string mode
+object profile
+object filters
}
class Server {
+Set waitingQueueText
+Set waitingQueueVideo
+Map connectedUsers
+areUsersCompatible(a,b) bool
+getNextAvailableStranger(mode, currentId) User
}
Server --> User : "manages"
```

**Diagram sources**
- [server/index.js:42-48](file://meetzo/server/index.js#L42-L48)
- [server/index.js:82-88](file://meetzo/server/index.js#L82-L88)
- [server/index.js:137-170](file://meetzo/server/index.js#L137-L170)

**Section sources**
- [server/index.js:62-68](file://meetzo/server/index.js#L62-L68)
- [server/index.js:70-80](file://meetzo/server/index.js#L70-L80)
- [server/index.js:82-88](file://meetzo/server/index.js#L82-L88)
- [src/types/profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

### Queue Management for Text and Video Modes
- Separate queues per mode using Sets for O(1) insert/remove.
- Pruning removes disconnected or invalid entries.
- Limits enforced per mode via environment variable.

```mermaid
flowchart TD
QInit["Initialize waitingQueueText & waitingQueueVideo"] --> Join["join_queue"]
Join --> Limit{"size >= limit?"}
Limit --> |Yes| Error["queue_error"]
Limit --> |No| Prune["pruneQueue(mode)"]
Prune --> Iterate["iterate queue"]
Iterate --> Check{"valid candidate?"}
Check --> |No| Remove["delete from queue"]
Check --> |Yes| Compatible{"compatible?"}
Compatible --> |No| Iterate
Compatible --> |Yes| Match["return candidate"]
```

**Diagram sources**
- [server/index.js:42-44](file://meetzo/server/index.js#L42-L44)
- [server/index.js:124-135](file://meetzo/server/index.js#L124-L135)
- [server/index.js:137-170](file://meetzo/server/index.js#L137-L170)

**Section sources**
- [server/index.js:16-16](file://meetzo/server/index.js#L16-L16)
- [server/index.js:124-135](file://meetzo/server/index.js#L124-L135)
- [server/index.js:436-439](file://meetzo/server/index.js#L436-L439)

### Room Creation Logic
- Unique room identifiers generated per match.
- Both clients join the same room and receive match details.
- Disconnection leaves the room and notifies the other client.

```mermaid
sequenceDiagram
participant S as "Server"
participant U1 as "User 1"
participant U2 as "User 2"
participant R as "Room"
S->>R : "create room"
S->>U1 : "join room"
S->>U2 : "join room"
S->>U1 : "match_found {roomId, initiator : true}"
S->>U2 : "match_found {roomId, initiator : false}"
Note over U1,U2 : "Messaging via room broadcast"
U1-->>S : "disconnect"
S->>R : "leave room"
S->>U2 : "stranger_disconnected"
```

**Diagram sources**
- [server/index.js:463-500](file://meetzo/server/index.js#L463-L500)
- [server/index.js:172-208](file://meetzo/server/index.js#L172-L208)

**Section sources**
- [server/index.js:463-500](file://meetzo/server/index.js#L463-L500)
- [server/index.js:172-208](file://meetzo/server/index.js#L172-L208)

### Socket.IO Events and Broadcasting
- Client emits: join_queue, send_message, typing, webrtc_signal, next.
- Server broadcasts: waiting, match_found, receive_message, stranger_typing, stranger_disconnected, queue_error.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Server"
C->>S : "send_message {text}"
S->>C : "to(room) receive_message"
C->>S : "typing"
S->>C : "to(room) stranger_typing"
C->>S : "webrtc_signal {data}"
S->>C : "to(room) webrtc_signal"
```

**Diagram sources**
- [server/index.js:506-537](file://meetzo/server/index.js#L506-L537)
- [src/app/chat/text/page.tsx:241-261](file://meetzo/src/app/chat/text/page.tsx#L241-L261)
- [src/app/chat/video/page.tsx:277-281](file://meetzo/src/app/chat/video/page.tsx#L277-L281)

**Section sources**
- [server/index.js:506-537](file://meetzo/server/index.js#L506-L537)
- [src/app/chat/text/page.tsx:139-147](file://meetzo/src/app/chat/text/page.tsx#L139-L147)
- [src/app/chat/text/page.tsx:166-173](file://meetzo/src/app/chat/text/page.tsx#L166-L173)
- [src/app/chat/video/page.tsx:277-281](file://meetzo/src/app/chat/video/page.tsx#L277-L281)

### Chat Access Gate Mechanism
- Prevents unauthenticated or moderated users from accessing chat.
- Redirects to account or home depending on context.

```mermaid
flowchart TD
Start(["Render Chat Page"]) --> CheckAuth{"user & profile present?"}
CheckAuth --> |No| Gate["Show ChatAccessGate"]
CheckAuth --> |Yes| CheckMod{"moderationStatus == clear?"}
CheckMod --> |No| Gate
CheckMod --> |Yes| Proceed["Proceed to chat"]
```

**Diagram sources**
- [src/app/chat/text/page.tsx:281-301](file://meetzo/src/app/chat/text/page.tsx#L281-L301)
- [src/app/chat/video/page.tsx:349-369](file://meetzo/src/app/chat/video/page.tsx#L349-L369)
- [src/components/chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

**Section sources**
- [src/app/chat/text/page.tsx:281-301](file://meetzo/src/app/chat/text/page.tsx#L281-L301)
- [src/app/chat/video/page.tsx:349-369](file://meetzo/src/app/chat/video/page.tsx#L349-L369)
- [src/components/chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

### Text Chat Queue System, Typing Indicators, and Message Broadcasting
- Queue join payload includes mode, filters, and profile.
- Waiting messages reflect lane and preference.
- Typing indicator uses a timeout to clear state.
- Message length is truncated server-side before broadcasting.

```mermaid
sequenceDiagram
participant UI as "Text UI"
participant S as "Server"
UI->>S : "join_queue {mode : 'text', filters, profile}"
S-->>UI : "waiting {message}"
UI->>S : "typing"
S-->>UI : "stranger_typing"
UI->>S : "send_message {text}"
S-->>UI : "receive_message {text}"
```

**Diagram sources**
- [src/app/chat/text/page.tsx:70-96](file://meetzo/src/app/chat/text/page.tsx#L70-L96)
- [server/index.js:506-537](file://meetzo/server/index.js#L506-L537)
- [src/app/chat/text/page.tsx:166-173](file://meetzo/src/app/chat/text/page.tsx#L166-L173)
- [src/app/chat/text/page.tsx:241-261](file://meetzo/src/app/chat/text/page.tsx#L241-L261)

**Section sources**
- [src/app/chat/text/page.tsx:70-96](file://meetzo/src/app/chat/text/page.tsx#L70-L96)
- [server/index.js:514-517](file://meetzo/server/index.js#L514-L517)
- [src/app/chat/text/page.tsx:166-173](file://meetzo/src/app/chat/text/page.tsx#L166-L173)

### WebRTC Integration for Video Calling
- Uses simple-peer for signaling and peer connection.
- Signals emitted via webrtc_signal and handled by the other peer.
- Local and remote streams attached to video elements.
- Mute and video toggles adjust tracks on the local stream.

```mermaid
sequenceDiagram
participant UI as "Video UI"
participant Peer as "simple-peer"
participant S as "Server"
UI->>Peer : "new Peer({initiator, stream})"
Peer->>S : "signal -> emit webrtc_signal"
S-->>UI : "webrtc_signal -> peer.signal()"
Peer-->>UI : "stream -> attach remote video"
UI->>Peer : "destroy on disconnect/error"
```

**Diagram sources**
- [src/app/chat/video/page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [server/index.js:531-537](file://meetzo/server/index.js#L531-L537)
- [src/app/chat/video/page.tsx:277-281](file://meetzo/src/app/chat/video/page.tsx#L277-L281)

**Section sources**
- [src/app/chat/video/page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [server/index.js:531-537](file://meetzo/server/index.js#L531-L537)
- [src/app/chat/video/page.tsx:191-209](file://meetzo/src/app/chat/video/page.tsx#L191-L209)

### Practical Examples

#### Example: Verified Text Match
- Lane: Verified
- Behavior: Only verified users are matched; waiting message reflects verified-only lane.
- Outcome: On match_found, UI shows stranger details and clears typing state.

**Section sources**
- [src/app/chat/text/page.tsx:30-34](file://meetzo/src/app/chat/text/page.tsx#L30-L34)
- [src/app/chat/text/page.tsx:118-137](file://meetzo/src/app/chat/text/page.tsx#L118-L137)

#### Example: Pending Video Match
- Lane: Pending
- Behavior: Requires camera/microphone; waiting message reflects pending-lane requirement.
- Outcome: On match_found, peer connection established with local stream.

**Section sources**
- [src/app/chat/video/page.tsx:40-44](file://meetzo/src/app/chat/video/page.tsx#L40-L44)
- [src/app/chat/video/page.tsx:256-275](file://meetzo/src/app/chat/video/page.tsx#L256-L275)

#### Example: Queue Position Tracking
- When no match is found, the server adds the user to the appropriate queue and emits waiting with contextual messaging.
- UI displays current status and allows “Next” to restart the search.

**Section sources**
- [server/index.js:443-461](file://meetzo/server/index.js#L443-L461)
- [src/app/chat/text/page.tsx:105-108](file://meetzo/src/app/chat/text/page.tsx#L105-L108)
- [src/app/chat/video/page.tsx:237-245](file://meetzo/src/app/chat/video/page.tsx#L237-L245)

#### Example: Room Management Operations
- On disconnect, the server removes the user from queues and rooms and notifies the other client.
- Mode reset ensures subsequent searches operate in the correct mode.

**Section sources**
- [server/index.js:172-208](file://meetzo/server/index.js#L172-L208)
- [server/index.js:544-548](file://meetzo/server/index.js#L544-L548)

## Dependency Analysis
- Frontend depends on socket.io-client and simple-peer for real-time and WebRTC.
- Server depends on express and socket.io for HTTP and WebSocket handling.
- Shared governance and store modules provide normalized state and moderation logic used by the server.

```mermaid
graph LR
FE["Frontend (Next.js)"] --> SocketIO["socket.io-client"]
FE --> SimplePeer["simple-peer"]
FE --> Types["profile.ts"]
FE --> Governance["meetzo-governance.mjs"]
FE --> Store["meetzo-store.mjs"]
Server["Socket.IO Server"] --> Express["express"]
Server --> SocketIO
Server --> Governance
Server --> Store
```

**Diagram sources**
- [package.json:14-32](file://meetzo/package.json#L14-L32)
- [server/package.json:10-13](file://meetzo/server/package.json#L10-L13)
- [src/types/profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [src/shared/meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [src/shared/meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)

**Section sources**
- [package.json:14-32](file://meetzo/package.json#L14-L32)
- [server/package.json:10-13](file://meetzo/server/package.json#L10-L13)
- [src/shared/meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [src/shared/meetzo-store.mjs:256-277](file://meetzo/src/shared/meetzo-store.mjs#L256-L277)

## Performance Considerations
- Concurrency and memory:
  - Queues are implemented as Sets for efficient insertion/removal.
  - Periodic pruning removes stale entries to prevent memory bloat.
  - Stats endpoint exposes memory usage and active rooms for monitoring.
- Buffer sizing:
  - maxHttpBufferSize controls payload size for Socket.IO.
- Scaling:
  - Current deployment targets a single-instance setup; sustained high concurrency typically requires sticky sessions and shared queue architecture.
- Environment tuning:
  - pingInterval and pingTimeout configure heartbeat behavior.
  - QUEUE_LIMIT_PER_MODE caps queue growth.

**Section sources**
- [server/index.js:13-16](file://meetzo/server/index.js#L13-L16)
- [server/index.js:26-40](file://meetzo/server/index.js#L26-L40)
- [server/index.js:90-98](file://meetzo/server/index.js#L90-L98)
- [README.md:108-113](file://meetzo/README.md#L108-L113)

## Troubleshooting Guide
- Connection issues:
  - Verify NEXT_PUBLIC_SOCKET_URL resolves to the correct realtime domain.
  - Check CORS origins and client configuration.
- Matching failures:
  - Ensure user is authenticated and moderation status is clear.
  - Confirm gender preferences and verification lane compatibility.
- Real-time communication problems:
  - Inspect queue_error events and waiting messages for context.
  - Validate that both peers are in the same room and receiving signals.
- Server health:
  - Use /health and /stats endpoints to monitor queue sizes, connected users, and memory.

**Section sources**
- [src/components/chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [src/app/chat/text/page.tsx:182-187](file://meetzo/src/app/chat/text/page.tsx#L182-L187)
- [src/app/chat/video/page.tsx:297-302](file://meetzo/src/app/chat/video/page.tsx#L297-L302)
- [server/index.js:218-364](file://meetzo/server/index.js#L218-L364)

## Conclusion
Meetzo’s real-time system combines a dual-lane matching model with robust Socket.IO event handling and WebRTC signaling. The server enforces governance and moderation constraints, maintains efficient queues, and synchronizes user states across rooms. The frontend integrates seamlessly with these primitives to deliver responsive text and video chat experiences. For high-scale deployments, consider sticky sessions and shared queues to manage sustained concurrency effectively.

## Appendices

### Environment Variables
- CLIENT_ORIGIN: Allowed origins for CORS.
- SOCKET_PING_INTERVAL_MS, SOCKET_PING_TIMEOUT_MS: Heartbeat configuration.
- SOCKET_MAX_HTTP_BUFFER_SIZE: Payload size limit.
- QUEUE_LIMIT_PER_MODE: Maximum queue size per mode.

**Section sources**
- [README.md:102-106](file://meetzo/README.md#L102-L106)
- [server/index.js:13-16](file://meetzo/server/index.js#L13-L16)