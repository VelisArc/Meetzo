# Identity Verification System

<cite>
**Referenced Files in This Document**
- [face-verification.ts](file://meetzo/src/lib/face-verification.ts)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [session/route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [submit/route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [draft/route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [finalize/route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [verification-draft-store.ts](file://meetzo/src/lib/server/verification-draft-store.ts)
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
9. [Privacy and Compliance](#privacy-and-compliance)
10. [Conclusion](#conclusion)

## Introduction
This document explains the identity verification system with a focus on the multi-factor verification workflow and face recognition implementation. It covers the complete journey from gender selection through photo upload, live video recording, and face analysis using face-api.js models. It also documents verification session management (creation, state tracking, and timeout handling), face recognition technology integration (model loading, caching, and accuracy optimization), the verification runner component (real-time camera access and image processing pipeline), practical verification scenarios, error handling for poor lighting conditions, retry mechanisms, governance integration for verification status updates and feature access control, privacy considerations, and troubleshooting guides.

## Project Structure
The verification system spans client-side React components, Next.js API routes, and server-side verification logic. Key areas:
- Client-side UI and camera/video pipeline: verification-runner.tsx, identity-verification-studio.tsx
- Face recognition and image processing: face-verification.ts
- Session management and governance: meetzo-store.mjs, meetzo-governance.mjs
- API endpoints: session, submit, draft, finalize routes
- Server-side verification engine: verification-engine.ts, verification-draft-store.ts
- Types: verification.ts

```mermaid
graph TB
subgraph "Client"
VR["Verification Runner<br/>verification-runner.tsx"]
IVS["Verification Studio<br/>identity-verification-studio.tsx"]
FV["Face Utils<br/>face-verification.ts"]
end
subgraph "Next.js API"
SES["Session Route<br/>session/route.ts"]
SUB["Submit Route<br/>submit/route.ts"]
DRA["Draft Route<br/>draft/route.ts"]
FIN["Finalize Route<br/>finalize/route.ts"]
end
subgraph "Server"
VE["Verification Engine<br/>verification-engine.ts"]
VDS["Draft Store<br/>verification-draft-store.ts"]
MS["Meetzo Store<br/>meetzo-store.mjs"]
MG["Governance<br/>meetzo-governance.mjs"]
end
VR --> SES
VR --> SUB
VR --> FV
IVS --> SES
IVS --> DRA
IVS --> FIN
SUB --> VE
DRA --> VDS
FIN --> VE
SES --> MS
SUB --> MS
DRA --> MS
FIN --> MS
MS --> MG
```

**Diagram sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [session/route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [submit/route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [draft/route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [finalize/route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [session/route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [submit/route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [draft/route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [finalize/route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

## Core Components
- Verification Runner: Manages the end-to-end verification flow, camera access, photo normalization, live clip capture/upload, and submission to backend.
- Face Recognition Utilities: Handles face-api.js model loading, descriptor extraction, and frame analysis for local verification.
- Session Management: Creates, validates, and tracks verification sessions with expiration and governance checks.
- Governance Integration: Enforces access control and moderation status during session creation and verification.
- Server Verification Engine: Performs cloud or local verification using FFmpeg and image similarity metrics.
- Draft Store: Supports staged photo/video uploads for later finalization.

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [meetzo-store.mjs:290-379](file://meetzo/src/shared/meetzo-store.mjs#L290-L379)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [verification-draft-store.ts:56-116](file://meetzo/src/lib/server/verification-draft-store.ts#L56-L116)

## Architecture Overview
The system follows a client-first approach with secure session links and server-side verification. The client handles camera/video capture and preprocessing, while the server performs robust verification using either external providers or local media similarity.

```mermaid
sequenceDiagram
participant U as "User"
participant IVS as "Verification Studio"
participant VR as "Verification Runner"
participant API as "API Routes"
participant ENG as "Verification Engine"
participant STORE as "Meetzo Store"
U->>IVS : Select gender and create session
IVS->>API : POST /api/verification/session
API->>STORE : Create session and QR
API-->>IVS : {session, pageUrl, qrCodeDataUrl}
U->>VR : Open secure link with token
VR->>API : GET /api/verification/session
API->>STORE : Load session by token
API-->>VR : {session}
U->>VR : Upload photo / capture live photo
U->>VR : Record or upload live clip
VR->>API : POST /api/verification/submit
API->>ENG : verifyIdentityFiles(photo, video)
ENG-->>API : {success, message, bestDistance, avatarDataUrl}
API->>STORE : Complete/Fail session and update profile
API-->>VR : {session, patch}
VR-->>U : Verification result and next steps
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [verification-runner.tsx:219-248](file://meetzo/src/components/verification-runner.tsx#L219-L248)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)

## Detailed Component Analysis

### Verification Runner Component
The runner orchestrates the entire verification journey:
- Session loading via secure token
- Gender selection synchronization
- Camera initialization and live photo capture
- Live clip recording with MediaRecorder and preview
- Photo normalization and upload preparation
- Submission with timeouts and error handling
- Real-time status updates and user feedback

Key capabilities:
- Camera facing mode switching and restart
- Browser capability checks (getUserMedia, MediaRecorder)
- Photo normalization to JPEG with constrained dimensions
- Video MIME type detection and extension mapping
- Submission timeout (45 seconds) and graceful error messaging

```mermaid
flowchart TD
Start([Open Runner]) --> LoadSession["Fetch session by token"]
LoadSession --> Ready{"Session ready?"}
Ready --> |No| ShowError["Show error and exit"]
Ready --> |Yes| CaptureOrUpload["Upload photo or capture live photo"]
CaptureOrUpload --> RecordOrUploadClip["Record clip or upload clip"]
RecordOrUploadClip --> Submit["Submit to backend with timeout"]
Submit --> Result{"Success?"}
Result --> |Yes| Verified["Mark verified and refresh profile"]
Result --> |No| Failed["Fail session with reason"]
Verified --> End([Done])
Failed --> End
```

**Diagram sources**
- [verification-runner.tsx:219-598](file://meetzo/src/components/verification-runner.tsx#L219-L598)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)

### Face Recognition and Image Processing
The face recognition utilities provide:
- Lazy loading of face-api.js models (tiny face detector, landmarks, recognition)
- Descriptor extraction from images and video frames
- Frame sampling from uploaded videos
- Distance calculation and threshold-based matching
- Robustness against missing detections and low-quality frames

```mermaid
flowchart TD
Init(["Init face-api"]) --> LoadModels["Load models from /models"]
LoadModels --> DetectFace["Detect single face with landmarks"]
DetectFace --> ExtractDesc["Extract descriptor"]
ExtractDesc --> Frames["Sample frames from video"]
Frames --> Compare["Compare descriptors"]
Compare --> Threshold{"Distance <= threshold?"}
Threshold --> |Yes| Success["Verification success"]
Threshold --> |No| Retry["Prompt retry with better lighting"]
```

**Diagram sources**
- [face-verification.ts:28-179](file://meetzo/src/lib/face-verification.ts#L28-L179)

**Section sources**
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)

### Session Management and Expiration
Sessions are created with a token and 30-minute lifetime. The system enforces:
- Governance checks (moderation status)
- Token-based access for runners
- Automatic expiration and status updates
- Persistent state with JSON-backed store and in-memory cache

```mermaid
stateDiagram-v2
[*] --> Pending
Pending --> Verified : "Successful match"
Pending --> Failed : "Mismatch or error"
Pending --> Expired : "Expires after 30 min"
Verified --> [*]
Failed --> [*]
Expired --> [*]
```

**Diagram sources**
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [session/route.ts:52-75](file://meetzo/src/app/api/verification/session/route.ts#L52-L75)

**Section sources**
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)
- [session/route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)

### Server-Side Verification Engine
The engine supports external provider verification and falls back to local similarity:
- Validates file types and sizes
- Attempts external provider if configured
- Uses FFmpeg to extract frames and computes perceptual signatures
- Applies thresholds and returns avatar data URL on success

```mermaid
flowchart TD
Receive([Receive photo + video]) --> External{"External provider configured?"}
External --> |Yes| CallExt["Call external endpoint with timeout"]
CallExt --> ExtOK{"Success?"}
ExtOK --> |Yes| ReturnExt["Return external result"]
ExtOK --> |No| Local["Proceed to local verification"]
External --> |No| Local
Local --> Normalize["Normalize photo and frames"]
Normalize --> Similarity["Compute signature distances"]
Similarity --> Threshold{"Best distance <= threshold?"}
Threshold --> |Yes| Success["Return success with avatar"]
Threshold --> |No| Fail["Return failure"]
```

**Diagram sources**
- [verification-engine.ts:119-365](file://meetzo/src/lib/server/verification-engine.ts#L119-L365)

**Section sources**
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)

### Draft Store for Staged Uploads
Supports saving and retrieving staged photo/video files for later finalization:
- Sanitized session directories
- MIME-type mapping based on extension
- Atomic replacement and cleanup

**Section sources**
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)

### Governance Integration
The system integrates with governance to:
- Block verification for suspended/banned accounts
- Unlock premium features based on plan status
- Apply moderation actions based on identity reports

**Section sources**
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [session/route.ts:52-64](file://meetzo/src/app/api/verification/session/route.ts#L52-L64)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

## Dependency Analysis
The verification system exhibits layered dependencies:
- Client components depend on API routes and face utilities
- API routes depend on the verification engine and store
- The store depends on governance for access control
- The engine optionally depends on external providers and FFmpeg

```mermaid
graph LR
VR["verification-runner.tsx"] --> API["API routes"]
IVS["identity-verification-studio.tsx"] --> API
FV["face-verification.ts"] --> VR
API --> VE["verification-engine.ts"]
API --> MS["meetzo-store.mjs"]
MS --> MG["meetzo-governance.mjs"]
VE --> VDS["verification-draft-store.ts"]
```

**Diagram sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)
- [session/route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [submit/route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

## Performance Considerations
- Model loading: face-api.js models are loaded once and reused across runs to minimize latency.
- Image normalization: Photos are resized and flattened to reduce computation overhead.
- Video frame extraction: FFmpeg extracts a fixed number of frames at controlled resolution and FPS.
- Caching: In-memory cache for store reads reduces disk I/O.
- Timeouts: Client submission timeout prevents hanging requests; server-side external provider timeout avoids resource starvation.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Camera permissions denied: Prompt user to enable camera access; suggest restarting camera and trying again.
- Recording failed or empty clip: Ensure MediaRecorder support; record a clip with sufficient duration and quality.
- Photo too large or unsupported: Re-encode as JPG/PNG/WebP; ensure dimensions and file size under limits.
- Poor lighting or face not detected: Request better lighting and centered face; retry with clearer images.
- Model loading failures: Verify model URLs and network connectivity; ensure models are served from /models.
- Network connectivity problems: Retry submission; check external provider endpoint availability.
- Session expired: Create a new secure link; sessions expire after 30 minutes.

**Section sources**
- [verification-runner.tsx:291-405](file://meetzo/src/components/verification-runner.tsx#L291-L405)
- [verification-engine.ts:119-187](file://meetzo/src/lib/server/verification-engine.ts#L119-L187)

## Privacy and Compliance
- Temporary storage: Raw photo and video are removed after backend review per session data handling statement.
- Access control: Sessions require secure tokens; governance blocks suspended/banned accounts.
- Data retention: Profiles and sessions are persisted in a JSON store; governance governs moderation and feature access.
- Biometric handling: The system emphasizes photo and live clip matching without explicit biometric template persistence in the shown code paths.

**Section sources**
- [identity-verification-studio.tsx:792-796](file://meetzo/src/components/identity-verification-studio.tsx#L792-L796)
- [session/route.ts:52-64](file://meetzo/src/app/api/verification/session/route.ts#L52-L64)
- [meetzo-store.mjs:106-188](file://meetzo/src/shared/meetzo-store.mjs#L106-L188)

## Conclusion
The identity verification system combines a robust client-side workflow with secure session management and a flexible server-side verification engine. It supports both external provider verification and local similarity checks, with strong governance integration and clear privacy practices. The modular design enables scalability, maintainability, and compliance with moderation and access control requirements.