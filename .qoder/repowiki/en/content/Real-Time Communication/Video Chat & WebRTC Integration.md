# Video Chat & WebRTC Integration

<cite>
**Referenced Files in This Document**
- [page.tsx](file://meetzo/src/app/chat/video/page.tsx)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [index.js](file://meetzo/server/index.js)
- [package.json](file://meetzo/package.json)
- [server/package.json](file://meetzo/server/package.json)
- [render.yaml](file://render.yaml)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [wireframe_and_architecture.md](file://wireframe_and_architecture.md)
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
This document explains the video chat system and WebRTC integration in the Meetzo project, focusing on peer-to-peer communication setup. It covers the video chat interface, camera and microphone access handling, real-time media streaming, signaling via Socket.IO, peer connection establishment, ICE candidate exchange, offer/answer negotiation, and media stream management. Practical examples illustrate configuration, signaling messages, and stream handling, along with integration details for room management and user pairing. Common issues and troubleshooting steps address camera/microphone access, network connectivity, and WebRTC negotiation errors.

## Project Structure
The video chat feature spans the frontend React application and a dedicated Socket.IO signaling server:
- Frontend: Next.js application with a dedicated video chat page that manages media devices, signaling, and peer connections.
- Signaling server: Node.js server using Socket.IO to manage queues, rooms, and forward signaling messages between peers.

```mermaid
graph TB
subgraph "Frontend (Next.js)"
VC["Video Chat Page<br/>page.tsx"]
SocketClient["Socket Client<br/>socket.ts"]
SimplePeer["Simple Peer Wrapper<br/>simple-peer"]
end
subgraph "Signaling Server (Node.js)"
Express["Express Server"]
SocketIO["Socket.IO Server"]
Queue["Matching Queue<br/>Video/Pending lanes"]
Room["Room Management"]
end
VC --> SocketClient
SocketClient --> SocketIO
VC --> SimplePeer
SimplePeer --> SocketClient
SocketIO --> Queue
SocketIO --> Room
```

**Diagram sources**
- [page.tsx:1-577](file://meetzo/src/app/chat/video/page.tsx#L1-L577)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)

**Section sources**
- [page.tsx:1-577](file://meetzo/src/app/chat/video/page.tsx#L1-L577)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [index.js:1-582](file://meetzo/server/index.js#L1-L582)

## Core Components
- Video Chat Page: Orchestrates media device access, Socket.IO signaling, and WebRTC peer connection lifecycle.
- Socket Client: Manages connection to the signaling server with environment-aware URL resolution and reconnection policies.
- Signaling Server: Implements queue-based matching, room creation, and forwarding of signaling messages between peers.

Key responsibilities:
- Media acquisition and toggling (camera/mic).
- Room-based pairing and status updates.
- Forwarding of WebRTC signaling messages.
- Graceful disconnection and cleanup.

**Section sources**
- [page.tsx:36-337](file://meetzo/src/app/chat/video/page.tsx#L36-L337)
- [socket.ts:6-32](file://meetzo/src/lib/socket.ts#L6-L32)
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)

## Architecture Overview
The system uses a hybrid approach:
- Socket.IO handles room-based pairing and signaling message relay.
- WebRTC peer connections establish direct media streams between matched users.
- The signaling server acts as a message broker, not as a media relay.

```mermaid
sequenceDiagram
participant Client as "Video Chat Page"
participant Signaling as "Socket.IO Server"
participant Peer as "Remote Peer"
Client->>Client : "getUserMedia(video, audio)"
Client->>Signaling : "join_queue(mode, filters, profile)"
Signaling-->>Client : "waiting(message)"
Signaling-->>Peer : "match_found(initiator=false, stranger)"
Peer->>Peer : "setupPeer(initiator=true, stream)"
Peer->>Signaling : "webrtc_signal(offer)"
Signaling-->>Client : "webrtc_signal(offer)"
Client->>Client : "peer.signal(offer)"
Client->>Peer : "webrtc_signal(answer)"
Signaling-->>Peer : "webrtc_signal(answer)"
Peer->>Peer : "peer.signal(answer)"
Client->>Client : "peer.on('stream', remoteStream)"
Peer->>Peer : "peer.on('stream', remoteStream)"
```

**Diagram sources**
- [page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [index.js:531-537](file://meetzo/server/index.js#L531-L537)

**Section sources**
- [page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)

## Detailed Component Analysis

### Video Chat UI and Controls
The video chat page implements:
- Status states: idle, requesting, searching, connected.
- Local and remote video rendering with controlled mirroring and overlays.
- User controls: mute/unmute, turn camera on/off, move to next match, and gender preference selection.
- Connection status indicators and match metadata display.

```mermaid
flowchart TD
Start(["User enters video chat"]) --> RequestMedia["Request camera and microphone"]
RequestMedia --> MediaGranted{"Permission granted?"}
MediaGranted --> |No| PermissionDenied["Show permission prompt"]
MediaGranted --> |Yes| JoinQueue["Join video queue"]
JoinQueue --> Waiting["Show waiting status"]
Waiting --> MatchFound["Receive match_found"]
MatchFound --> SetupPeer["Initialize Simple Peer"]
SetupPeer --> Negotiate["Negotiate offer/answer"]
Negotiate --> Connected["Connected with remote stream"]
Connected --> Controls["Toggle mute/camera, next match"]
Controls --> Disconnected["End or disconnect"]
Disconnected --> Start
```

**Diagram sources**
- [page.tsx:140-163](file://meetzo/src/app/chat/video/page.tsx#L140-L163)
- [page.tsx:232-337](file://meetzo/src/app/chat/video/page.tsx#L232-L337)

**Section sources**
- [page.tsx:36-337](file://meetzo/src/app/chat/video/page.tsx#L36-L337)

### Media Device Access and Stream Management
- Camera and microphone access are requested via the browser’s MediaDevices API.
- Local stream is attached to the local video element and passed to the peer constructor.
- Audio/video tracks can be toggled live to mute/unmute or disable/enable the camera.
- Streams are stopped and tracks disabled on cleanup.

Implementation highlights:
- Ensuring local stream availability before initiating pairing.
- Attaching the stream to the local video element.
- Toggling track enabled state for audio/video.
- Cleanup on unmount and disconnect.

**Section sources**
- [page.tsx:125-138](file://meetzo/src/app/chat/video/page.tsx#L125-L138)
- [page.tsx:191-209](file://meetzo/src/app/chat/video/page.tsx#L191-L209)
- [page.tsx:332-336](file://meetzo/src/app/chat/video/page.tsx#L332-L336)

### WebRTC Signaling and Peer Connection
- The client initializes a Simple Peer instance with the local stream and sets up signal/event handlers.
- On peer signal events, signaling data is emitted to the server.
- Incoming signaling messages are forwarded to the peer instance.
- Remote stream events update the remote video element.
- Error handling triggers cleanup and resets the UI.

```mermaid
classDiagram
class VideoChatPage {
+ensureLocalStream()
+startMediaAndMatch()
+moveToNextMatch()
+toggleMute()
+toggleVideo()
+handlePreferenceChange()
+setupPeer(initiator, stream)
+destroyPeer()
}
class SimplePeer {
+signal(data)
+on("signal")
+on("stream")
+on("close")
+on("error")
+destroy()
}
class SocketClient {
+emit(event, data)
+on(event, handler)
+off(event, handler)
+connect()
+disconnect()
}
VideoChatPage --> SimplePeer : "creates and manages"
VideoChatPage --> SocketClient : "emits/forwards signaling"
SimplePeer --> SocketClient : "emits signaling"
```

**Diagram sources**
- [page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [page.tsx:277-281](file://meetzo/src/app/chat/video/page.tsx#L277-L281)

**Section sources**
- [page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [page.tsx:277-281](file://meetzo/src/app/chat/video/page.tsx#L277-L281)

### Signaling Server: Room Management and Message Relay
The server maintains:
- Separate queues for text and video modes.
- Compatibility checks for verification status and gender preferences.
- Room creation upon successful pairing and forwarding of signaling messages.

Key behaviors:
- Accepts join_queue with mode, filters, and profile data.
- Validates user governance and moderation status.
- Matches compatible users and creates a room.
- Forwards webrtc_signal messages to the paired peer.
- Emits queue-related events and handles disconnects.

```mermaid
flowchart TD
JoinQueue["join_queue(payload)"] --> Validate["Validate mode, uid, filters"]
Validate --> QueueAdd["Add to waiting queue"]
QueueAdd --> FindPair{"Find compatible pair?"}
FindPair --> |No| Waiting["Emit waiting"]
FindPair --> |Yes| CreateRoom["Create room and join both sockets"]
CreateRoom --> EmitMatch["Emit match_found to both"]
EmitMatch --> SignalRelay["webrtc_signal relay"]
SignalRelay --> PeerSignal["Deliver signal to peer"]
```

**Diagram sources**
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [index.js:531-537](file://meetzo/server/index.js#L531-L537)

**Section sources**
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [index.js:531-537](file://meetzo/server/index.js#L531-L537)

### Gender Preference and Matching Filters
The UI exposes a selector for gender-based matching preferences, backed by profile types and server-side normalization:
- Options include “Everyone”, “Women”, and “Men”.
- Server enforces allowed preferences and validates compatibility across both users.

**Section sources**
- [profile.ts:159-163](file://meetzo/src/types/profile.ts#L159-L163)
- [page.tsx:428-439](file://meetzo/src/app/chat/video/page.tsx#L428-L439)
- [index.js:62-88](file://meetzo/server/index.js#L62-L88)

## Dependency Analysis
External libraries and integrations:
- Frontend dependencies include React, Socket.IO client, and Simple Peer for WebRTC.
- Server depends on Express and Socket.IO for signaling and room management.
- Environment configuration resolves the signaling endpoint and applies production tuning.

```mermaid
graph LR
Frontend["Next.js App<br/>page.tsx"] --> SocketIOClient["socket.io-client"]
Frontend --> SimplePeer["simple-peer"]
Frontend --> Types["Typescript Types"]
Server["Node.js Server<br/>index.js"] --> Express["express"]
Server --> SocketIOServer["socket.io"]
Config["Environment<br/>render.yaml"] --> Frontend
Config --> Server
```

**Diagram sources**
- [package.json:14-31](file://meetzo/package.json#L14-L31)
- [server/package.json:10-13](file://meetzo/server/package.json#L10-L13)
- [render.yaml:19-62](file://render.yaml#L19-L62)

**Section sources**
- [package.json:14-31](file://meetzo/package.json#L14-L31)
- [server/package.json:10-13](file://meetzo/server/package.json#L10-L13)
- [render.yaml:19-62](file://render.yaml#L19-L62)

## Performance Considerations
- Media constraints: Request minimal necessary resolution and enable echo cancellation and noise suppression via browser defaults.
- ICE trickle: Enabled in Simple Peer to reduce connection time.
- Buffer sizes and timeouts: Server-side buffer limits and ping intervals tuned for stability.
- Room cleanup: Automatic removal of disconnected users from queues and rooms.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Camera and Microphone Access Issues
Symptoms:
- Permission prompt appears repeatedly.
- UI shows permission denied message.

Common causes:
- Browser permissions blocked or revoked.
- HTTPS required for camera/mic access in production.
- Multiple tabs blocking device access.

Resolution steps:
- Re-grant permissions in browser settings.
- Ensure the site is served over HTTPS.
- Close other tabs using camera/mic.
- Restart the browser if necessary.

**Section sources**
- [page.tsx:140-163](file://meetzo/src/app/chat/video/page.tsx#L140-L163)

### Network Connectivity Problems
Symptoms:
- Cannot connect to signaling server.
- Frequent disconnects or queue errors.

Common causes:
- Unstable internet or firewall restrictions.
- Incorrect signaling URL configuration.
- Server health issues.

Resolution steps:
- Verify NEXT_PUBLIC_SOCKET_URL matches the deployed realtime domain.
- Check server health endpoints for status and stats.
- Confirm allowed origins and CORS configuration on the server.

**Section sources**
- [socket.ts:6-22](file://meetzo/src/lib/socket.ts#L6-L22)
- [render.yaml:19-20](file://render.yaml#L19-L20)
- [index.js:10-23](file://meetzo/server/index.js#L10-L23)

### WebRTC Negotiation and ICE Failures
Symptoms:
- Connection drops during negotiation.
- No remote video after pairing.

Common causes:
- NAT traversal issues without STUN/TURN.
- ICE candidate exchange delays or failures.
- Unsupported codecs or constraints.

Resolution steps:
- Enable ICE trickle (already enabled).
- Ensure both peers are in the same room and receiving signals.
- Verify that signaling messages are being relayed and applied.
- Test with different browsers and networks.

**Section sources**
- [page.tsx:91-123](file://meetzo/src/app/chat/video/page.tsx#L91-L123)
- [index.js:531-537](file://meetzo/server/index.js#L531-L537)

### Room and Pairing Issues
Symptoms:
- Stuck in waiting state.
- Cannot find matches despite queue presence.

Common causes:
- Gender preference mismatch.
- Verification lane mismatch.
- Queue limit reached.

Resolution steps:
- Adjust gender preference to “Everyone” if needed.
- Verify verification status alignment.
- Reduce queue pressure or wait for capacity.

**Section sources**
- [index.js:137-170](file://meetzo/server/index.js#L137-L170)
- [index.js:436-460](file://meetzo/server/index.js#L436-L460)

## Conclusion
The Meetzo video chat system integrates React-based UI, Socket.IO signaling, and Simple Peer WebRTC to deliver a peer-to-peer video experience. The frontend manages media access, UI states, and signaling relaying, while the backend coordinates matching, rooms, and message forwarding. Proper configuration of environment variables, understanding of signaling flows, and robust error handling ensure reliable operation across diverse network conditions.