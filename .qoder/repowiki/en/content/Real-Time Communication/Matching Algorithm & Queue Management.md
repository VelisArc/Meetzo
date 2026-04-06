# Matching Algorithm & Queue Management

<cite>
**Referenced Files in This Document**
- [index.js](file://meetzo/server/index.js)
- [text/page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [video/page.tsx](file://meetzo/src/app/chat/video/page.tsx)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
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
10. [Appendices](#appendices)

## Introduction
This document explains the dual-lane matching algorithm and queue management system powering Meetzo’s real-time chat. It covers:
- Separation logic between verified and pending users
- Dual-mode queues for text and video
- Compatibility matching considering verification status, gender preferences, and user filters
- Queue pruning and maintenance
- Next-available stranger selection and room assignment
- Practical examples, user preference handling, queue limits, overflow messaging, and edge cases
- Performance and scalability guidance

## Project Structure
The matching engine resides in the backend server and integrates with frontend chat pages and shared governance/store modules.

```mermaid
graph TB
subgraph "Server"
S["Socket.IO Server<br/>index.js"]
Q["Queues<br/>Set per mode"]
U["User Registry<br/>Map socketId -> user"]
end
subgraph "Frontend"
T["Text Chat Page<br/>text/page.tsx"]
V["Video Chat Page<br/>video/page.tsx"]
end
subgraph "Shared"
G["Governance & Reports<br/>meetzo-governance.mjs"]
P["User Store & Sessions<br/>meetzo-store.mjs"]
Y["Types & Options<br/>profile.ts"]
end
T --> |join_queue| S
V --> |join_queue| S
S --> |pruneQueue| Q
S --> |getNextAvailableStranger| Q
S --> |emit match_found| T
S --> |emit match_found| V
S --> |read governance/profile| G
S --> |read/write store| P
G --> |canUseGenderFilter| Y
```

**Diagram sources**
- [index.js:366-548](file://meetzo/server/index.js#L366-L548)
- [text/page.tsx:182-221](file://meetzo/src/app/chat/text/page.tsx#L182-L221)
- [video/page.tsx:165-218](file://meetzo/src/app/chat/video/page.tsx#L165-L218)
- [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)
- [profile.ts:152-163](file://meetzo/src/types/profile.ts#L152-L163)

**Section sources**
- [index.js:16-44](file://meetzo/server/index.js#L16-L44)
- [text/page.tsx:182-221](file://meetzo/src/app/chat/text/page.tsx#L182-L221)
- [video/page.tsx:165-218](file://meetzo/src/app/chat/video/page.tsx#L165-L218)
- [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)
- [profile.ts:152-163](file://meetzo/src/types/profile.ts#L152-L163)

## Core Components
- Dual queues: one for text and one for video, implemented as Sets keyed by socket identifiers.
- User registry: a Map linking socket IDs to user profiles and filters.
- Compatibility matcher: ensures both users share verification status and mutual gender preference.
- Pruning: removes disconnected, invalid, or mismatched users from queues.
- Room assignment: creates a unique room ID and joins both matched peers.

Key implementation references:
- Queues and helpers: [index.js:42-60](file://meetzo/server/index.js#L42-L60)
- Compatibility logic: [index.js:82-88](file://meetzo/server/index.js#L82-L88)
- Pruning: [index.js:124-135](file://meetzo/server/index.js#L124-L135)
- Next-available selection: [index.js:137-170](file://meetzo/server/index.js#L137-L170)
- Room assignment and emit: [index.js:463-500](file://meetzo/server/index.js#L463-L500)

**Section sources**
- [index.js:42-88](file://meetzo/server/index.js#L42-L88)
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)
- [index.js:463-500](file://meetzo/server/index.js#L463-L500)

## Architecture Overview
The system separates matching by mode and lane (verified vs pending). Users join queues with normalized profile and filter data, then either pair immediately or wait.

```mermaid
sequenceDiagram
participant C as "Client (Text/Video)"
participant S as "Socket.IO Server"
participant Q as "Mode Queue"
participant M as "Matcher"
participant R as "Room"
C->>S : join_queue(mode, profile, filters)
S->>S : normalize profile & filters<br/>check moderation & plan
alt Queue not full
S->>Q : add socketId
S-->>C : waiting(message)
else Queue full
S-->>C : queue_error(full)
end
S->>M : getNextAvailableStranger(mode, current)
M->>Q : pruneQueue(mode)
M->>Q : scan candidates
alt Compatible pair found
M-->>S : stranger
S->>R : create roomId
S-->>C : match_found(initiator=true/false)
else No pair
S-->>C : waiting(...)
end
```

**Diagram sources**
- [index.js:387-504](file://meetzo/server/index.js#L387-L504)
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)
- [index.js:463-500](file://meetzo/server/index.js#L463-L500)

## Detailed Component Analysis

### Verified vs Pending Lane Separation
- Lane is derived from the user’s verification status combined with governance moderation status.
- Matching enforces both users to be in the same lane (both verified or both pending).
- Gender filters are only available to premium subscribers who are cleared for verification.

Implementation highlights:
- Verified determination: [index.js:411](file://meetzo/server/index.js#L411)
- Gender filter availability: [index.js:423](file://meetzo/server/index.js#L423)
- Compatibility check: [index.js:84](file://meetzo/server/index.js#L84)

**Section sources**
- [index.js:411-424](file://meetzo/server/index.js#L411-L424)
- [index.js:84](file://meetzo/server/index.js#L84)
- [meetzo-governance.mjs:146-147](file://meetzo/src/shared/meetzo-governance.mjs#L146-L147)

### Dual-Mode Queues (Text and Video)
- Separate Set-based queues per mode.
- Queue size checked against a configurable limit.
- On join, user is placed into the appropriate queue and optionally receives a waiting message.

References:
- Queue declarations: [index.js:42-44](file://meetzo/server/index.js#L42-L44)
- Queue getters: [index.js:49-51](file://meetzo/server/index.js#L49-L51)
- Join flow and queue limit: [index.js:434-439](file://meetzo/server/index.js#L434-L439)
- Waiting messages: [index.js:446-459](file://meetzo/server/index.js#L446-L459)

**Section sources**
- [index.js:42-51](file://meetzo/server/index.js#L42-L51)
- [index.js:434-459](file://meetzo/server/index.js#L434-L459)

### Compatibility Matching Function
The matcher validates:
- Both users in the same verification lane
- Mutual gender preference compatibility
- Candidate is still in the same mode and not already matched

References:
- Preference normalization: [index.js:66-68](file://meetzo/server/index.js#L66-L68)
- Preference check: [index.js:70-80](file://meetzo/server/index.js#L70-L80)
- Compatibility: [index.js:82-88](file://meetzo/server/index.js#L82-L88)

```mermaid
flowchart TD
Start(["Start match check"]) --> GetCurr["Load current user"]
GetCurr --> Prune["Prune queue for mode"]
Prune --> Loop{"Scan candidates"}
Loop --> |Invalid/Matched/Mode mismatch| Skip["Remove from queue"] --> Loop
Loop --> |Valid candidate| CheckCompat["Check compatibility"]
CheckCompat --> |Not compatible| Loop
CheckCompat --> |Compatible| Pair["Pair users"]
Pair --> End(["Return stranger"])
```

**Diagram sources**
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)
- [index.js:82-88](file://meetzo/server/index.js#L82-L88)

**Section sources**
- [index.js:66-88](file://meetzo/server/index.js#L66-L88)
- [index.js:124-170](file://meetzo/server/index.js#L124-L170)

### Queue Pruning Mechanism
Pruning removes users who:
- Are missing from the user registry
- Are disconnected
- Are already matched (in a room)
- Changed mode

References:
- Pruning logic: [index.js:124-135](file://meetzo/server/index.js#L124-L135)

**Section sources**
- [index.js:124-135](file://meetzo/server/index.js#L124-L135)

### Next Available Stranger Selection and Room Assignment
- If no pair is found, the user is added to the queue and notified to wait.
- If a pair is found, rooms are created and both users are emitted match events.

References:
- Selection and pairing: [index.js:441-500](file://meetzo/server/index.js#L441-L500)
- Room creation and join: [index.js:463-475](file://meetzo/server/index.js#L463-L475)

**Section sources**
- [index.js:441-500](file://meetzo/server/index.js#L441-L500)

### User Experience Messaging During Wait Periods
- Text chat UI reacts to waiting and match events, displaying lane-specific messages and system prompts.
- Video chat UI supports “Next” to move to the next match and re-join the queue.

References:
- Waiting and match messages (text): [text/page.tsx:105-137](file://meetzo/src/app/chat/text/page.tsx#L105-L137)
- Disconnect and error messaging (text): [text/page.tsx:182-221](file://meetzo/src/app/chat/text/page.tsx#L182-L221)
- Next and re-join (video): [video/page.tsx:165-189](file://meetzo/src/app/chat/video/page.tsx#L165-L189)

**Section sources**
- [text/page.tsx:105-137](file://meetzo/src/app/chat/text/page.tsx#L105-L137)
- [text/page.tsx:182-221](file://meetzo/src/app/chat/text/page.tsx#L182-L221)
- [video/page.tsx:165-189](file://meetzo/src/app/chat/video/page.tsx#L165-L189)

### Queue Limit Enforcement and Overflow Handling
- Configurable per-mode queue limit via environment variable.
- If the queue is at capacity, the server emits a queue_error with a friendly message.

References:
- Limit constant: [index.js:16](file://meetzo/server/index.js#L16)
- Enforcement: [index.js:436-439](file://meetzo/server/index.js#L436-L439)

**Section sources**
- [index.js:16](file://meetzo/server/index.js#L16)
- [index.js:436-439](file://meetzo/server/index.js#L436-L439)

### Edge Cases and Maintenance Procedures
- Self-matching prevention: candidate is skipped if socketId equals current.
- Incompatible combinations: handled by compatibility checks.
- Disconnected users: removed by pruning.
- Mode mismatches: pruned when a user switches mode.
- Maintenance: periodic stats and health endpoints expose queue sizes and memory.

References:
- Self-check and loop: [index.js:147-151](file://meetzo/server/index.js#L147-L151)
- Pruning conditions: [index.js:131-133](file://meetzo/server/index.js#L131-L133)
- Health/stats: [index.js:355-364](file://meetzo/server/index.js#L355-L364)

**Section sources**
- [index.js:147-151](file://meetzo/server/index.js#L147-L151)
- [index.js:131-133](file://meetzo/server/index.js#L131-L133)
- [index.js:355-364](file://meetzo/server/index.js#L355-L364)

### Practical Examples
- Verified text match: both users verified; waiting message reflects verified lane; system message explains verified status.
- Pending video match: camera access required; waiting message indicates pending requirement.
- Premium-compatible filtering: when enabled, waiting messages reflect premium-compatible matches.

References:
- Verified/pending messages: [index.js:446-459](file://meetzo/server/index.js#L446-L459)
- Frontend messages: [text/page.tsx:119-136](file://meetzo/src/app/chat/text/page.tsx#L119-L136)

**Section sources**
- [index.js:446-459](file://meetzo/server/index.js#L446-L459)
- [text/page.tsx:119-136](file://meetzo/src/app/chat/text/page.tsx#L119-L136)

## Dependency Analysis
The server depends on governance and store modules to derive user eligibility and plan permissions, and on Socket.IO for transport and room management.

```mermaid
graph LR
I["index.js"] --> G["meetzo-governance.mjs"]
I --> S["meetzo-store.mjs"]
I --> T["text/page.tsx"]
I --> V["video/page.tsx"]
G --> P["profile.ts"]
```

**Diagram sources**
- [index.js:6-7](file://meetzo/server/index.js#L6-L7)
- [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)
- [profile.ts:152-163](file://meetzo/src/types/profile.ts#L152-L163)

**Section sources**
- [index.js:6-7](file://meetzo/server/index.js#L6-L7)
- [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)
- [meetzo-store.mjs:256-285](file://meetzo/src/shared/meetzo-store.mjs#L256-L285)
- [profile.ts:152-163](file://meetzo/src/types/profile.ts#L152-L163)

## Performance Considerations
- Queue pruning runs on each selection to avoid scanning stale entries.
- Using Set for queues and Map for user registry yields efficient insert/remove and lookup.
- Memory snapshots and stats endpoints help monitor resource usage.
- Recommendations:
  - Monitor queue sizes and prune frequency to maintain O(n) selection scans.
  - Consider rate-limiting join attempts to prevent stampedes.
  - Offload long-running tasks to background workers if scaling beyond single-process.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Queue full: server emits queue_error; client displays friendly retry message.
- Moderation block: server emits queue_error with block reason; client gates access accordingly.
- Disconnection: server cleans user state and removes from queues; client shows reconnect prompt.
- No match found: server emits waiting; client updates UI with lane-specific messaging.

References:
- Full queue handling: [index.js:436-439](file://meetzo/server/index.js#L436-L439)
- Moderation gating: [index.js:426-429](file://meetzo/server/index.js#L426-L429)
- Disconnect handling: [index.js:544-547](file://meetzo/server/index.js#L544-L547)
- Waiting messages: [index.js:446-459](file://meetzo/server/index.js#L446-L459)

**Section sources**
- [index.js:436-439](file://meetzo/server/index.js#L436-L439)
- [index.js:426-429](file://meetzo/server/index.js#L426-L429)
- [index.js:544-547](file://meetzo/server/index.js#L544-L547)
- [index.js:446-459](file://meetzo/server/index.js#L446-L459)

## Conclusion
Meetzo’s matching system cleanly separates verified and pending lanes, supports dual queues for text and video, and enforces compatibility across verification status and gender preferences. Robust pruning, clear user messaging, and queue limits ensure a smooth user experience. The modular design around governance and store enables scalable enhancements for future features.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Appendix A: Environment and Limits
- QUEUE_LIMIT_PER_MODE: configurable queue cap per mode.
- Ping intervals and timeouts for Socket.IO.
- Max HTTP buffer size for binary payloads.

References:
- [index.js:16](file://meetzo/server/index.js#L16)
- [index.js:26-40](file://meetzo/server/index.js#L26-L40)

**Section sources**
- [index.js:16](file://meetzo/server/index.js#L16)
- [index.js:26-40](file://meetzo/server/index.js#L26-L40)

### Appendix B: Governance and Filters
- Plan tiers and premium capabilities.
- Gender filter enablement based on plan and moderation status.
- Gender and preference options for UI.

References:
- Governance normalization: [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)
- Options for UI: [profile.ts:152-163](file://meetzo/src/types/profile.ts#L152-L163)

**Section sources**
- [meetzo-governance.mjs:106-158](file://meetzo/src/shared/meetzo-governance.mjs#L106-L158)
- [profile.ts:152-163](file://meetzo/src/types/profile.ts#L152-L163)

### Appendix C: Architecture Notes
- The repository’s architecture document outlines Redis-backed queues and signaling for large-scale deployments. The current implementation uses in-memory structures suitable for smaller scale.

References:
- [wireframe_and_architecture.md:106-121](file://wireframe_and_architecture.md#L106-L121)

**Section sources**
- [wireframe_and_architecture.md:106-121](file://wireframe_and_architecture.md#L106-L121)