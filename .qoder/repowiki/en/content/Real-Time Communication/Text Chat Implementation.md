# Text Chat Implementation

<cite>
**Referenced Files in This Document**
- [page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [index.js](file://meetzo/server/index.js)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [chat-access-gate.tsx](file://meetzo/src/components/chat-access-gate.tsx)
- [profile-avatar.tsx](file://meetzo/src/components/profile-avatar.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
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

## Introduction
This document explains the text chat implementation with a focus on real-time messaging, queue management, and user experience. It covers the chat UI, message input handling, real-time broadcasting, queue joining and waiting, match confirmation, typing indicators, stranger notifications, and integration with user profiles and verification status. It also includes practical examples, performance considerations, and troubleshooting guidance.

## Project Structure
The text chat feature spans the frontend React page, Socket.IO client configuration, and the backend Socket.IO server. Authentication and user profiles are integrated via a context provider and server-side governance.

```mermaid
graph TB
subgraph "Frontend"
UI["Text Chat Page<br/>page.tsx"]
SocketClient["Socket Client<br/>socket.ts"]
Auth["Auth Provider<br/>auth-provider.tsx"]
Gate["Access Gate<br/>chat-access-gate.tsx"]
Avatar["Profile Avatar<br/>profile-avatar.tsx"]
Report["Report Dialog<br/>report-dialog.tsx"]
end
subgraph "Backend"
Server["Socket.IO Server<br/>index.js"]
Store["Governance & Profiles<br/>meetzo-store.mjs"]
end
UI --> SocketClient
UI --> Auth
UI --> Gate
UI --> Avatar
UI --> Report
SocketClient --> Server
Server --> Store
```

**Diagram sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [chat-access-gate.tsx:1-40](file://meetzo/src/components/chat-access-gate.tsx#L1-L40)
- [profile-avatar.tsx:1-31](file://meetzo/src/components/profile-avatar.tsx#L1-L31)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [chat-access-gate.tsx:1-40](file://meetzo/src/components/chat-access-gate.tsx#L1-L40)
- [profile-avatar.tsx:1-31](file://meetzo/src/components/profile-avatar.tsx#L1-L31)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Core Components
- Text chat page orchestrates UI state, user actions, Socket.IO events, and rendering.
- Socket client configures connection strategy and transport.
- Backend server manages queues, rooms, and real-time events.
- Auth provider supplies user and profile data to the UI.
- Governance and profile store support moderation and user metadata.

Key responsibilities:
- Real-time messaging: send/receive messages, typing indicators, stranger notifications.
- Queue management: join queue, waiting room, match confirmation.
- UI integration: profile avatar, verification badge, match info, report dialog.

**Section sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)

## Architecture Overview
The system uses Socket.IO for real-time communication. The frontend connects to the backend, joins a text queue, waits for a compatible match, and exchanges messages in a room. The backend enforces compatibility rules and emits events for UI updates.

```mermaid
sequenceDiagram
participant Browser as "Text Chat Page<br/>page.tsx"
participant Socket as "Socket Client<br/>socket.ts"
participant Server as "Socket.IO Server<br/>index.js"
Browser->>Socket : connect()
Browser->>Server : emit "join_queue" {mode : "text", profile, filters}
Server-->>Browser : emit "waiting" {message}
Server-->>Browser : emit "match_found" {roomId, stranger}
Browser->>Server : emit "send_message" {text}
Server-->>Browser : emit "receive_message" {text}
Browser->>Server : emit "typing"
Server-->>Browser : emit "stranger_typing"
Browser->>Server : emit "next"
Server-->>Browser : emit "stranger_disconnected"
```

**Diagram sources**
- [page.tsx:98-235](file://meetzo/src/app/chat/text/page.tsx#L98-L235)
- [socket.ts:24-32](file://meetzo/src/lib/socket.ts#L24-L32)
- [index.js:387-548](file://meetzo/server/index.js#L387-L548)

## Detailed Component Analysis

### Text Chat UI and State Management
Responsibilities:
- Manage chat status: idle, searching, connected.
- Track messages, input, typing indicator, and active match.
- Integrate with Socket.IO events for real-time updates.
- Render waiting screen, chat bubbles, typing dots, and footer controls.

Key UI elements:
- Header: verification lane badge, status label, match info with avatar.
- Messages area: system messages, sent/received messages, typing indicators.
- Footer: Next button, input field, send button, preference selector, report button.

State and effects:
- Establishes Socket.IO listeners and cleans them up on unmount.
- Scrolls to bottom when messages change.
- Clears typing indicator on disconnect/connect errors.

Practical examples:
- Message formatting: messages are rendered as aligned bubbles with sender differentiation.
- Character limit: outgoing messages are truncated to 2000 characters server-side.
- Real-time updates: incoming messages append immediately; typing toggles a 1.8s timer.

**Section sources**
- [page.tsx:14-49](file://meetzo/src/app/chat/text/page.tsx#L14-L49)
- [page.tsx:98-235](file://meetzo/src/app/chat/text/page.tsx#L98-L235)
- [page.tsx:237-253](file://meetzo/src/app/chat/text/page.tsx#L237-L253)
- [page.tsx:255-261](file://meetzo/src/app/chat/text/page.tsx#L255-L261)
- [page.tsx:303-313](file://meetzo/src/app/chat/text/page.tsx#L303-L313)
- [page.tsx:315-496](file://meetzo/src/app/chat/text/page.tsx#L315-L496)

### Socket.IO Client Configuration
Responsibilities:
- Resolve the realtime endpoint based on environment and host.
- Configure transport, timeouts, reconnection, and polling fallback.

Behavior:
- Uses WebSocket and HTTP long-polling.
- Auto-connect is disabled; the UI triggers connection when needed.
- Reconnection policy retries with exponential backoff.

**Section sources**
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)

### Backend Queue and Room Management
Responsibilities:
- Maintain separate queues per mode (text/video).
- Enforce compatibility rules: verified lanes vs pending lanes, gender preferences.
- Create rooms and broadcast match confirmation to both parties.
- Handle disconnections and pruning of stale queue entries.

Compatibility logic:
- Users must share verification status.
- Gender filter respects user preference and platform capability.
- Queue pruning removes disconnected or mismatched sockets.

Room lifecycle:
- On match: assign unique room ID, join both clients, emit match confirmation.
- On disconnect: notify peer, clear room and mode.

**Section sources**
- [index.js:42-88](file://meetzo/server/index.js#L42-L88)
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)
- [index.js:172-208](file://meetzo/server/index.js#L172-L208)
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)

### Real-Time Event Handling
Frontend handlers:
- Waiting: update status text while queued.
- Match found: set connected status, display stranger info, show welcome message.
- Receive message: append to chat history.
- Stranger disconnected: reset UI and append system message.
- Typing: show typing indicator with 1.8s timeout.
- Connect error/disconnect/queue error: update status and reset state.

Backend handlers:
- Join queue: validate mode, fetch governance and profile, enqueue or match.
- Send message: truncate to 2000 chars and forward to peer.
- Typing: notify peer.
- Next: leave current chat and clear mode.
- Disconnect: cleanup queues and rooms.

**Section sources**
- [page.tsx:105-187](file://meetzo/src/app/chat/text/page.tsx#L105-L187)
- [index.js:506-548](file://meetzo/server/index.js#L506-L548)

### Message Sending Mechanism and Formatting
- Frontend: trims input, validates connected status, emits send event, appends to UI immediately.
- Backend: truncates text to 2000 characters, forwards to peer room.

Practical examples:
- Character limit enforcement occurs server-side to prevent oversized payloads.
- Immediate UI update provides responsive feedback; backend ensures eventual consistency.

**Section sources**
- [page.tsx:241-253](file://meetzo/src/app/chat/text/page.tsx#L241-L253)
- [index.js:506-521](file://meetzo/server/index.js#L506-L521)

### Typing Indicators and Stranger Notifications
- Frontend: shows animated dots when peer is typing; clears after 1.8s.
- Backend: broadcasts typing event to peer when received.

Integration:
- Typing events are only emitted when in a connected room.
- Disconnection resets typing state.

**Section sources**
- [page.tsx:166-173](file://meetzo/src/app/chat/text/page.tsx#L166-L173)
- [index.js:523-529](file://meetzo/server/index.js#L523-L529)

### Queue Joining, Waiting Room, and Match Confirmation
- Join queue: sends mode, profile, and filters; server resolves governance and profile.
- Waiting: server emits waiting messages with lane-specific text.
- Match confirmation: server creates room, joins both peers, emits match_found to both.

Lane behavior:
- Verified lane: matches only verified users.
- Pending lane: matches signed-in users without verification.

**Section sources**
- [page.tsx:70-96](file://meetzo/src/app/chat/text/page.tsx#L70-L96)
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)

### Integration with User Profiles and Verification Status
- Auth provider supplies user and normalized profile to the chat page.
- Profile types define match preferences and capabilities (e.g., gender filter).
- Backend derives verification status from governance and profile patches.
- UI displays verification badge and match meta based on lane and verification.

**Section sources**
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [index.js:409-424](file://meetzo/server/index.js#L409-L424)
- [page.tsx:303-313](file://meetzo/src/app/chat/text/page.tsx#L303-L313)

### Report Dialog Integration
- During a live match, users can submit reports with context derived from recent messages.
- Premium users receive special reporting channels; submission triggers server-side moderation logic.

**Section sources**
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)
- [page.tsx:485-494](file://meetzo/src/app/chat/text/page.tsx#L485-L494)

## Dependency Analysis
```mermaid
graph LR
Page["Text Chat Page<br/>page.tsx"] --> SocketLib["Socket Client<br/>socket.ts"]
Page --> AuthProv["Auth Provider<br/>auth-provider.tsx"]
Page --> GateComp["Access Gate<br/>chat-access-gate.tsx"]
Page --> AvatarComp["Profile Avatar<br/>profile-avatar.tsx"]
Page --> ReportComp["Report Dialog<br/>report-dialog.tsx"]
SocketLib --> Server["Socket.IO Server<br/>index.js"]
Server --> Store["Governance & Profiles<br/>meetzo-store.mjs"]
```

**Diagram sources**
- [page.tsx:1-12](file://meetzo/src/app/chat/text/page.tsx#L1-L12)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [chat-access-gate.tsx:1-40](file://meetzo/src/components/chat-access-gate.tsx#L1-L40)
- [profile-avatar.tsx:1-31](file://meetzo/src/components/profile-avatar.tsx#L1-L31)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

**Section sources**
- [page.tsx:1-12](file://meetzo/src/app/chat/text/page.tsx#L1-L12)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)
- [auth-provider.tsx:1-329](file://meetzo/src/components/auth-provider.tsx#L1-L329)
- [chat-access-gate.tsx:1-40](file://meetzo/src/components/chat-access-gate.tsx#L1-L40)
- [profile-avatar.tsx:1-31](file://meetzo/src/components/profile-avatar.tsx#L1-L31)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Performance Considerations
- Message throughput: server truncates messages to 2000 characters to cap payload size.
- Memory usage: server tracks connected users and queues; stats endpoint exposes memory metrics.
- Real-time sync: Socket.IO reconnection and polling fallback improve resilience.
- Queue limits: enforced per mode to avoid overload.
- UI responsiveness: immediate local UI updates for send/typing reduce perceived latency.

Recommendations:
- Monitor queue sizes and memory snapshots via /stats and /health endpoints.
- Consider pagination or message eviction for long chat sessions.
- Optimize image rendering for avatars to reduce layout thrashing.

**Section sources**
- [index.js:112-122](file://meetzo/server/index.js#L112-L122)
- [index.js:506-521](file://meetzo/server/index.js#L506-L521)
- [README.md:99-113](file://meetzo/README.md#L99-L113)

## Troubleshooting Guide
Common issues and resolutions:
- Cannot reach realtime server: check NEXT_PUBLIC_SOCKET_URL and environment; verify DNS resolution.
- Queue error: server may be full or unsupported mode; retry after a delay.
- Connect error/disconnect: UI shows retry prompts; ensure reconnection is enabled.
- No typing indicator: ensure both peers are in the same room and typing event is emitted.
- Message not delivered: verify room membership and that send_message is emitted after connecting.

Operational checks:
- Health endpoint: GET /health for status and metrics.
- Stats endpoint: GET /stats for queue sizes and memory usage.

**Section sources**
- [page.tsx:175-198](file://meetzo/src/app/chat/text/page.tsx#L175-L198)
- [index.js:355-364](file://meetzo/server/index.js#L355-L364)
- [README.md:99-113](file://meetzo/README.md#L99-L113)

## Conclusion
The text chat implementation integrates a robust real-time layer with queue-based matching, strict compatibility rules, and a polished UI. The frontend handles user actions and Socket.IO events seamlessly, while the backend enforces moderation and governance constraints. With clear error handling, performance tuning, and operational endpoints, the system supports reliable real-time messaging and scalable queue management.