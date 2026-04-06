# Face Recognition Technology

<cite>
**Referenced Files in This Document**
- [face-verification.ts](file://meetzo/src/lib/face-verification.ts)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [submit.route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [session.route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [package.json](file://meetzo/package.json)
- [README.md](file://meetzo/README.md)
- [verification.ts](file://meetzo/src/types/verification.ts)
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
This document explains the face recognition technology implemented in the project. It covers the integration with face-api.js, model loading and caching, on-device face detection and recognition, landmark extraction, and the comparison pipeline used for identity verification. It also documents the server-side verification engine, including local media similarity and optional cloud provider integration, and describes the verification workflow from session creation to submission and results.

## Project Structure
The face recognition implementation spans client-side and server-side modules:
- Client-side: a reusable verification library handles model initialization, face detection, landmarks, descriptors, and frame extraction from live video.
- Runner UI: a guided verification flow that captures or uploads a photo, records a short live clip, and submits to the backend.
- Backend: a verification engine that validates inputs, optionally delegates to an external provider, and falls back to a local media similarity approach.

```mermaid
graph TB
subgraph "Client"
VR["Verification Runner<br/>UI"]
FV["Face Verification Library"]
end
subgraph "Server"
API_SUBMIT["/api/verification/submit"]
API_SESSION["/api/verification/session"]
ENGINE["Verification Engine"]
end
VR --> FV
VR --> API_SUBMIT
API_SUBMIT --> ENGINE
API_SESSION --> VR
```

**Diagram sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [face-verification.ts:128-180](file://meetzo/src/lib/face-verification.ts#L128-L180)
- [submit.route.ts:20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [session.route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [face-verification.ts:128-180](file://meetzo/src/lib/face-verification.ts#L128-L180)
- [submit.route.ts:20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [session.route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

## Core Components
- Face Verification Library: Loads face-api.js models, detects faces, extracts landmarks and descriptors, and compares uploaded and live frames.
- Verification Runner: Provides UI for capturing or uploading a photo, recording a short live clip, and submitting to the backend.
- Verification Engine: Validates inputs, optionally calls an external provider, and otherwise computes a similarity score between a normalized photo and extracted video frames.

Key implementation specifics:
- Model loading and caching: face-api.js models are loaded once and reused across runs.
- Frame analysis: Live video is sampled at multiple timestamps to extract frames for comparison.
- Confidence scoring: Euclidean distance between face descriptors determines match quality; thresholds govern pass/fail decisions.
- Threshold settings: Descriptor distance threshold and frame acceptance criteria are defined in the client library.

**Section sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [face-verification.ts:59-69](file://meetzo/src/lib/face-verification.ts#L59-L69)
- [face-verification.ts:71-126](file://meetzo/src/lib/face-verification.ts#L71-L126)
- [face-verification.ts:128-180](file://meetzo/src/lib/face-verification.ts#L128-L180)
- [verification-engine.ts:17-21](file://meetzo/src/lib/server/verification-engine.ts#L17-L21)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

## Architecture Overview
The verification workflow integrates client-side face-api.js processing with a server-side verification engine. The client prepares and uploads assets; the server validates, optionally delegates to a cloud provider, and falls back to a local similarity check.

```mermaid
sequenceDiagram
participant U as "User"
participant VR as "Verification Runner"
participant FV as "Face Verification Library"
participant API as "/api/verification/submit"
participant ENG as "Verification Engine"
U->>VR : "Upload photo / capture live photo"
U->>VR : "Record live clip"
VR->>FV : "Prepare descriptors and frames"
VR->>API : "Submit {sessionId, token, requestedGender, photo, video}"
API->>ENG : "verifyIdentityFiles(photo, video)"
ENG-->>API : "Verification result {success, message, bestDistance}"
API-->>VR : "Session updated"
VR-->>U : "Show verification outcome"
```

**Diagram sources**
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)
- [face-verification.ts:128-180](file://meetzo/src/lib/face-verification.ts#L128-L180)
- [submit.route.ts:20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

## Detailed Component Analysis

### Face Verification Library
Responsibilities:
- Load face-api.js models once and cache them.
- Detect a single face in images and videos, with landmarks and descriptors.
- Extract multiple frames from a live video clip.
- Compute descriptor distances and derive a match decision.

Implementation highlights:
- Model loading: Uses face-api.js TinyFaceDetector, faceLandmark68TinyNet, and faceRecognitionNet.
- Detection options: Configures input size and score threshold for robust detection.
- Frame extraction: Samples evenly spaced timestamps from the video to produce frames.
- Comparison: Computes Euclidean distance between descriptors; aggregates per-frame distances and selects the best match.

```mermaid
flowchart TD
Start(["verifyUploadedIdentity"]) --> LoadModels["Load face-api.js models"]
LoadModels --> DetectPhoto["Detect face in uploaded photo"]
DetectPhoto --> PhotoOK{"Descriptor found?"}
PhotoOK --> |No| FailPhoto["Return failure: no face in photo"]
PhotoOK --> |Yes| ExtractFrames["Extract N frames from live clip"]
ExtractFrames --> CompareFrames["Compute descriptor distances"]
CompareFrames --> Aggregate["Find best distance and count matches"]
Aggregate --> Decide{"Match threshold met?"}
Decide --> |Yes| Success["Return success with distances and best match"]
Decide --> |No| Fail["Return failure: insufficient match"]
```

**Diagram sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [face-verification.ts:59-69](file://meetzo/src/lib/face-verification.ts#L59-L69)
- [face-verification.ts:71-126](file://meetzo/src/lib/face-verification.ts#L71-L126)
- [face-verification.ts:128-180](file://meetzo/src/lib/face-verification.ts#L128-L180)

**Section sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [face-verification.ts:59-69](file://meetzo/src/lib/face-verification.ts#L59-L69)
- [face-verification.ts:71-126](file://meetzo/src/lib/face-verification.ts#L71-L126)
- [face-verification.ts:128-180](file://meetzo/src/lib/face-verification.ts#L128-L180)

### Verification Runner UI
Responsibilities:
- Accept a secure session token and session ID.
- Normalize and optimize the uploaded photo.
- Capture a live photo from camera or upload a saved image.
- Record a short live clip or upload a saved video.
- Submit files to the backend and display results.

Key behaviors:
- Browser capability checks for camera and recording.
- File size limits and normalization for photos and videos.
- Preview of recorded clips and mirrored previews for front camera.
- Submission with timeout protection.

```mermaid
sequenceDiagram
participant R as "Runner UI"
participant C as "Camera"
participant V as "Video Recorder"
participant S as "Submit Handler"
R->>C : "Start camera"
R->>C : "Capture live photo"
R->>R : "Normalize and preview photo"
R->>V : "Record live clip"
R->>R : "Preview and mirror clip"
R->>S : "Submit {photo, video, sessionId, token}"
```

**Diagram sources**
- [verification-runner.tsx:291-325](file://meetzo/src/components/verification-runner.tsx#L291-L325)
- [verification-runner.tsx:407-445](file://meetzo/src/components/verification-runner.tsx#L407-L445)
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)

### Verification Engine (Server)
Responsibilities:
- Validate input files and sizes.
- Optionally delegate to an external provider via environment configuration.
- Otherwise compute a similarity score between a normalized photo and extracted video frames.
- Produce a structured result including success, message, best distance, and avatar data URL.

Local similarity approach:
- Normalize the photo to a fixed size and format.
- Extract multiple frames from the video using FFmpeg.
- Build signatures from normalized photo and frames.
- Compute pixel-wise distance and track the best match against a similarity threshold.

```mermaid
flowchart TD
Start(["verifyIdentityFiles"]) --> Validate["Validate inputs and sizes"]
Validate --> Provider{"External provider configured?"}
Provider --> |Yes| CallExt["Call external provider"]
CallExt --> ExtOK{"Success?"}
ExtOK --> |Yes| ReturnExt["Return provider result"]
ExtOK --> |No| Fallback["Proceed to local similarity"]
Provider --> |No| Fallback
Fallback --> NormalizePhoto["Normalize photo"]
NormalizePhoto --> ExtractFrames["Extract frames via FFmpeg"]
ExtractFrames --> Compare["Compare photo vs frames"]
Compare --> Threshold{"Best distance <= threshold?"}
Threshold --> |Yes| Success["Return success with avatar data URL"]
Threshold --> |No| Fail["Return failure"]
```

**Diagram sources**
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [verification-engine.ts:119-187](file://meetzo/src/lib/server/verification-engine.ts#L119-L187)
- [verification-engine.ts:189-232](file://meetzo/src/lib/server/verification-engine.ts#L189-L232)
- [verification-engine.ts:91-104](file://meetzo/src/lib/server/verification-engine.ts#L91-L104)

**Section sources**
- [verification-engine.ts:17-21](file://meetzo/src/lib/server/verification-engine.ts#L17-L21)
- [verification-engine.ts:119-187](file://meetzo/src/lib/server/verification-engine.ts#L119-L187)
- [verification-engine.ts:189-232](file://meetzo/src/lib/server/verification-engine.ts#L189-L232)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

### API Routes
- Session Route: Creates a secure verification session, generates a page URL and optional QR code, and returns session metadata.
- Submit Route: Validates the payload, invokes the verification engine, updates session state, and returns the result.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Session Route"
participant SUB as "Submit Route"
participant E as "Engine"
C->>S : "POST /api/verification/session {uid, requestedGender, startedFrom}"
S-->>C : "{session, pageUrl, qrCodeDataUrl}"
C->>SUB : "POST /api/verification/submit {sessionId, token, requestedGender, photo, video}"
SUB->>E : "verifyIdentityFiles"
E-->>SUB : "{success, message, bestDistance}"
SUB-->>C : "{session, patch}"
```

**Diagram sources**
- [session.route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [submit.route.ts:20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)

**Section sources**
- [session.route.ts:36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [submit.route.ts:20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)

## Dependency Analysis
- Client-side dependencies:
  - face-api.js: Provides TinyFaceDetector, faceLandmark68TinyNet, and faceRecognitionNet.
  - React and Next.js: UI framework and routing.
- Server-side dependencies:
  - ffmpeg-static: Extracts frames from videos.
  - sharp: Normalizes images and builds signatures.
  - Node.js runtime: Required for server-side processing.

```mermaid
graph LR
P["package.json"] --> FA["face-api.js"]
P --> FF["ffmpeg-static"]
P --> SH["sharp"]
subgraph "Client"
FV["face-verification.ts"]
end
subgraph "Server"
ENG["verification-engine.ts"]
end
FV --> FA
ENG --> FF
ENG --> SH
```

**Diagram sources**
- [package.json:14-32](file://meetzo/package.json#L14-L32)
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [verification-engine.ts:6-8](file://meetzo/src/lib/server/verification-engine.ts#L6-L8)

**Section sources**
- [package.json:14-32](file://meetzo/package.json#L14-L32)
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [verification-engine.ts:6-8](file://meetzo/src/lib/server/verification-engine.ts#L6-L8)

## Performance Considerations
- On-device processing:
  - face-api.js models are loaded once and reused, minimizing repeated network overhead.
  - Frame sampling reduces computational load by processing a subset of video frames.
- Server-side processing:
  - FFmpeg extraction and sharp normalization are CPU-bound; ensure adequate resources for concurrent verifications.
  - Similarity threshold tuning balances false positives/negatives; adjust based on deployment metrics.
- Privacy:
  - All uploaded media is processed locally in the browser and on the server; the UI indicates that raw media is removed after backend review.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Model loading failures:
  - Ensure the face-api.js models are served from the expected paths and are accessible.
  - Verify that the model loading promise resolves without errors.
- Poor recognition accuracy:
  - Improve lighting and centering during capture.
  - Use higher-quality photos and shorter, well-lit clips.
- Video or photo preparation errors:
  - Confirm file types and sizes adhere to limits.
  - Re-record or re-upload with clearer visuals.
- External provider unavailability:
  - Check environment variables for provider endpoint and API key.
  - Retry submission if the provider times out.

**Section sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [verification-engine.ts:119-187](file://meetzo/src/lib/server/verification-engine.ts#L119-L187)
- [verification-engine.ts:234-365](file://meetzo/src/lib/server/verification-engine.ts#L234-L365)
- [README.md:33-54](file://meetzo/README.md#L33-L54)

## Conclusion
The implementation combines client-side face-api.js processing with a robust server-side verification engine. It supports both local descriptor-based matching and optional cloud provider integration, enabling flexible deployments. The UI provides a guided experience for capturing or uploading assets, and the backend enforces validation and produces deterministic results.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Model Loading and Caching Strategies
- Models loaded once and reused:
  - TinyFaceDetector, faceLandmark68TinyNet, faceRecognitionNet are fetched from the public models directory.
  - A singleton promise ensures models are initialized only once.

**Section sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)

### Face Detection and Landmark Recognition
- Detection:
  - Single-face detection with configurable input size and score threshold.
  - Landmarks and descriptors are extracted for subsequent comparison.
- Landmarks:
  - 68-point facial landmarks enable precise alignment and descriptor computation.

**Section sources**
- [face-verification.ts:59-69](file://meetzo/src/lib/face-verification.ts#L59-L69)

### Comparison Methods and Threshold Settings
- Descriptor comparison:
  - Euclidean distance between face descriptors determines match quality.
  - Best distance and frame counts are tracked; a minimum number of acceptable matches is required.
- Local similarity fallback:
  - Pixel-wise distance between normalized photo and video frames; threshold governs pass/fail.

**Section sources**
- [face-verification.ts:146-168](file://meetzo/src/lib/face-verification.ts#L146-L168)
- [verification-engine.ts:91-104](file://meetzo/src/lib/server/verification-engine.ts#L91-L104)
- [verification-engine.ts:345-352](file://meetzo/src/lib/server/verification-engine.ts#L345-L352)

### Integration with Verification Workflow
- Session lifecycle:
  - Sessions are created with a secure token and page URL; clients poll for updates.
- Submission and results:
  - After successful upload and processing, the backend updates session status and returns a result message.

**Section sources**
- [session.route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [submit.route.ts:62-97](file://meetzo/src/app/api/verification/submit/route.ts#L62-L97)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

### Model Files Purpose
- face_landmark_68_tiny: Provides facial landmark detection for precise alignment.
- face_recognition: Computes compact face descriptors for identity comparison.
- tiny_face_detector: Detects faces in images and videos with small footprint.

Note: The repository does not include model files in the public directory; they are loaded from the configured URI.

**Section sources**
- [face-verification.ts:33-37](file://meetzo/src/lib/face-verification.ts#L33-L37)

### Examples and Limitations
- Successful scenario:
  - Clear photo and a well-lit, centered live clip with sufficient motion produce a confident match.
- Limitations:
  - Accuracy depends on lighting, pose, and device camera quality.
  - Descriptor thresholds may require adjustment for different demographics or environments.

[No sources needed since this section provides general guidance]