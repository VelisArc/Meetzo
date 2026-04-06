# Verification Components

<cite>
**Referenced Files in This Document**
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [face-verification.ts](file://meetzo/src/lib/face-verification.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [layout.tsx](file://meetzo/src/app/verify/[sessionId]/layout.tsx)
- [page.tsx](file://meetzo/src/app/verify/[sessionId]/page.tsx)
- [photo/page.tsx](file://meetzo/src/app/verify/[sessionId]/photo/page.tsx)
- [clip/page.tsx](file://meetzo/src/app/verify/[sessionId]/clip/page.tsx)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
</cite>

## Update Summary
**Changes Made**
- Enhanced VerificationJourney component documentation with camera auto-start functionality (500ms delay)
- Added unified interface design details for consistent camera experiences across photo and clip steps
- Documented face guides and integrated control overlays for better user positioning
- Updated error handling improvements and user feedback mechanisms
- Added camera auto-start feature with 500ms delay implementation details
- Documented face positioning guides and visual feedback systems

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
This document explains the identity verification system with a focus on three frontend components and their integration with backend verification APIs:
- IdentityVerificationStudio: orchestrates secure session creation, camera availability detection, and live status monitoring.
- VerificationJourney: a step-by-step wizard for photo capture/upload and live clip capture/upload, with camera controls and real-time feedback.
- VerificationRunner: a streamlined, self-contained verification flow for completing submission after session initialization.

It also documents face-api.js integration for local verification checks, session state management, and UX/UI patterns for accessibility and user experience.

## Project Structure
The verification system spans Next.js app routes, client components, and server-side API handlers:
- App routing under /verify/[sessionId] renders the verification pages and applies a privacy-aware layout.
- Client components implement the UI and workflows for identity setup, journey steps, and runner submission.
- Server routes manage session lifecycle, draft storage, finalization, and submission.

```mermaid
graph TB
subgraph "App Routing"
L["/verify/[sessionId]/layout.tsx"]
P["/verify/[sessionId]/page.tsx"]
PH["/verify/[sessionId]/photo/page.tsx"]
C["/verify/[sessionId]/clip/page.tsx"]
end
subgraph "Client Components"
S["IdentityVerificationStudio"]
J["VerificationJourney"]
R["VerificationRunner"]
F["face-verification (local checks)"]
end
subgraph "Server Routes"
SES["/api/verification/session"]
DRA["/api/verification/draft"]
FIN["/api/verification/finalize"]
SUB["/api/verification/submit"]
end
L --> P --> PH --> J
L --> P --> C --> J
S --> SES
J --> DRA
J --> FIN
R --> SUB
R --> F
SES --> DRA
DRA --> FIN
FIN --> SUB
```

**Diagram sources**
- [layout.tsx:14-49](file://meetzo/src/app/verify/[sessionId]/layout.tsx#L14-L49)
- [page.tsx:12-17](file://meetzo/src/app/verify/[sessionId]/page.tsx#L12-L17)
- [photo/page.tsx:9-12](file://meetzo/src/app/verify/[sessionId]/photo/page.tsx#L9-L12)
- [clip/page.tsx:9-12](file://meetzo/src/app/verify/[sessionId]/clip/page.tsx#L9-L12)
- [identity-verification-studio.tsx:348-400](file://meetzo/src/components/identity-verification-studio.tsx#L348-L400)
- [verification-journey.tsx:284-299](file://meetzo/src/components/verification-journey.tsx#L284-L299)
- [verification-runner.tsx:563-598](file://meetzo/src/components/verification-runner.tsx#L563-L598)
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)

**Section sources**
- [layout.tsx:1-50](file://meetzo/src/app/verify/[sessionId]/layout.tsx#L1-L50)
- [page.tsx:1-18](file://meetzo/src/app/verify/[sessionId]/page.tsx#L1-L18)
- [photo/page.tsx:1-13](file://meetzo/src/app/verify/[sessionId]/photo/page.tsx#L1-L13)
- [clip/page.tsx:1-13](file://meetzo/src/app/verify/[sessionId]/clip/page.tsx#L1-L13)

## Core Components
- IdentityVerificationStudio
  - Purpose: Create and manage a secure verification session, mirror session state, and provide live status polling.
  - Key capabilities: Gender selection, secure link generation, QR code rendering, session refresh, and workspace cleanup.
  - Integration: Calls server session endpoint and polls for updates; stores session snapshot locally.

- VerificationJourney
  - Purpose: Multi-step wizard guiding users through photo and clip steps with camera controls and previews.
  - Key capabilities: Photo upload/capture, live clip recording, preview mirroring, draft persistence, automatic finalization, and camera auto-start functionality.
  - Integration: Uses draft endpoints to persist intermediate assets and triggers finalization when ready.

- VerificationRunner
  - Purpose: Self-contained flow for completing verification after session initialization.
  - Key capabilities: Camera capture, live clip recording, upload fallback, preview mirroring, and secure submission.
  - Integration: Submits photo and video to backend and displays session outcome.

- Local Face Verification (face-verification)
  - Purpose: Optional local checks using face-api.js to compare static photo and live frames.
  - Key capabilities: Model loading, face detection, landmark extraction, descriptor comparison, and distance thresholds.

**Section sources**
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [verification-journey.tsx:248-1144](file://meetzo/src/components/verification-journey.tsx#L248-L1144)
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [face-verification.ts:28-179](file://meetzo/src/lib/face-verification.ts#L28-L179)

## Architecture Overview
The verification architecture combines a privacy-first frontend with server-managed sessions and optional local checks.

```mermaid
sequenceDiagram
participant U as "User"
participant Studio as "IdentityVerificationStudio"
participant Server as "Verification API"
participant Runner as "VerificationRunner/Journey"
U->>Studio : "Select gender and create secure session"
Studio->>Server : "POST /api/verification/session"
Server-->>Studio : "{session, pageUrl, qrCodeDataUrl}"
Studio-->>U : "Display secure link and QR"
U->>Runner : "Open session link"
Runner->>Server : "GET /api/verification/session"
Server-->>Runner : "{session}"
U->>Runner : "Upload photo / capture live photo"
U->>Runner : "Record live clip / upload clip"
Runner->>Server : "POST /api/verification/submit"
Server-->>Runner : "{session : verified/failed/expired}"
Runner-->>U : "Show result and status"
```

**Diagram sources**
- [identity-verification-studio.tsx:348-400](file://meetzo/src/components/identity-verification-studio.tsx#L348-L400)
- [verification-runner.tsx:228-248](file://meetzo/src/components/verification-runner.tsx#L228-L248)
- [verification-runner.tsx:563-598](file://meetzo/src/components/verification-runner.tsx#L563-L598)

## Detailed Component Analysis

### IdentityVerificationStudio
- Responsibilities
  - Gender selection and identity details persistence.
  - Secure session creation via server endpoint with timeout protection.
  - Live polling of session status and auto-refresh of profile upon completion.
  - Clipboard copy and QR code rendering for phone handoff.
  - Workspace cleanup and error/status messaging.

- Camera Access and Handoff
  - Detects camera capability and adapts UI guidance accordingly.
  - Generates QR code and secure link for phone continuation.

- Real-Time Feedback
  - Polls backend for session updates at intervals.
  - Updates UI cards reflecting gender, session state, and review status.

- Privacy and Storage
  - Stores minimal session snapshot in localStorage keyed by user ID.
  - Clears stored session when none is active.

```mermaid
flowchart TD
Start(["User opens IdentityVerificationStudio"]) --> Gender["Select gender"]
Gender --> Create["Create secure session"]
Create --> Created{"Session created?"}
Created --> |Yes| Show["Show secure link and QR"]
Created --> |No| Error["Show error message"]
Show --> Poll["Poll session status"]
Poll --> Status["Update UI cards"]
Status --> Poll
Error --> End(["Stop"])
Poll --> End
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [identity-verification-studio.tsx:154-182](file://meetzo/src/components/identity-verification-studio.tsx#L154-L182)

**Section sources**
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)

### VerificationJourney
- Responsibilities
  - Step-by-step navigation: photo → clip → result.
  - Camera initialization, preview mirroring, and facing mode switching.
  - Photo normalization and clip recording with size/type constraints.
  - Draft persistence for photo and video, and automatic finalization.
  - **Enhanced**: Camera auto-start functionality with 500ms delay when entering photo or clip steps.

- Camera and Recording
  - Starts camera with constraints and handles facing mode changes.
  - Records up to 3.2 seconds clips with MediaRecorder and MIME type detection.
  - Mirrors previews for front/rear camera parity.
  - **Enhanced**: Unified interface design with consistent camera controls across steps.

- **Camera Auto-Start Feature**
  - Automatically initializes camera when users enter photo or clip verification steps after a 500ms delay.
  - Prevents unnecessary camera activation when users navigate away quickly.
  - Improves performance by avoiding premature camera initialization.

- **Unified Interface Design**
  - Consistent camera preview container across photo and clip steps.
  - Integrated control overlays with camera switching, capture/recording, and preview controls.
  - Visual face guides for better positioning during photo capture.
  - Symmetrical button layouts for intuitive user interaction.

- **Face Guides and Visual Feedback**
  - Circular face guide overlay during camera preview for optimal positioning.
  - Real-time status indicators showing camera readiness and recording state.
  - Progress indicators and visual feedback for user actions.

- Draft Management
  - Saves photo/video drafts via multipart form to backend.
  - Loads session and draft state on mount and updates UI accordingly.

- Finalization
  - Automatically triggers finalization when both photo and clip are ready.
  - Shows busy state and result messages from backend.

```mermaid
sequenceDiagram
participant U as "User"
participant J as "VerificationJourney"
participant API as "Draft/Finalize API"
U->>J : "Enter photo step"
J->>J : "Auto-start camera after 500ms delay"
J->>API : "POST /api/verification/draft (photo)"
API-->>J : "{draft, session}"
U->>J : "Enter clip step"
J->>J : "Auto-start camera after 500ms delay"
J->>API : "POST /api/verification/draft (video)"
API-->>J : "{draft, session}"
J->>API : "POST /api/verification/finalize"
API-->>J : "{session : pending/verified/failed}"
```

**Diagram sources**
- [verification-journey.tsx:446-454](file://meetzo/src/components/verification-journey.tsx#L446-L454)
- [verification-journey.tsx:440-466](file://meetzo/src/components/verification-journey.tsx#L440-L466)
- [verification-journey.tsx:351-388](file://meetzo/src/components/verification-journey.tsx#L351-L388)

**Section sources**
- [verification-journey.tsx:248-1144](file://meetzo/src/components/verification-journey.tsx#L248-L1144)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)

### VerificationRunner
- Responsibilities
  - Single-page verification flow after session initialization.
  - Camera capture and live clip recording with preview mirroring.
  - Upload fallback for clip when recording is unavailable.
  - Submission of photo and clip to backend with timeout protection.

- Preview and Mirroring
  - Mirrors previews for front-facing camera to improve UX.
  - Revokes object URLs on unmount to prevent memory leaks.

- Submission Flow
  - Validates readiness (photo + clip), normalizes MIME types, and submits.
  - Displays success/failure states and instructs next actions.

```mermaid
sequenceDiagram
participant U as "User"
participant R as "VerificationRunner"
participant API as "Submit API"
U->>R : "Upload photo or capture live"
U->>R : "Record or upload clip"
R->>API : "POST /api/verification/submit"
API-->>R : "{session : verified/failed/expired}"
R-->>U : "Show result and status"
```

**Diagram sources**
- [verification-runner.tsx:563-598](file://meetzo/src/components/verification-runner.tsx#L563-L598)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)

### Local Face Verification with face-api.js
- Model Loading
  - Lazily loads TinyFaceDetector, Landmarks68Tiny, and Recognition networks.
  - Loads models from public models directory.

- Frame Extraction
  - Extracts evenly spaced frames from the live clip video blob.
  - Requires minimum duration for reliable analysis.

- Descriptor Comparison
  - Computes descriptors for the uploaded photo and sampled frames.
  - Calculates Euclidean distances and determines matches based on thresholds.

- Integration Notes
  - Can be used alongside backend verification for pre-checks.
  - Provides immediate feedback for retry guidance.

```mermaid
flowchart TD
Start(["User uploads photo and records clip"]) --> Load["Load face-api models"]
Load --> DetectPhoto["Detect face in photo"]
DetectPhoto --> Frames["Extract frames from clip"]
Frames --> DetectFrames["Detect faces in frames"]
DetectFrames --> Compare["Compare descriptors"]
Compare --> Threshold{"Match threshold met?"}
Threshold --> |Yes| Success["Local verification OK"]
Threshold --> |No| Retry["Prompt retry with better lighting"]
```

**Diagram sources**
- [face-verification.ts:28-44](file://meetzo/src/lib/face-verification.ts#L28-L44)
- [face-verification.ts:128-179](file://meetzo/src/lib/face-verification.ts#L128-L179)

**Section sources**
- [face-verification.ts:1-180](file://meetzo/src/lib/face-verification.ts#L1-L180)

## Dependency Analysis
- Frontend-to-Backend Contracts
  - IdentityVerificationStudio ↔ /api/verification/session: creates and refreshes sessions.
  - VerificationJourney ↔ /api/verification/draft: persists photo/video drafts.
  - VerificationJourney ↔ /api/verification/finalize: runs backend comparison.
  - VerificationRunner ↔ /api/verification/submit: finalizes and submits verification.

- Data Types
  - VerificationSessionSnapshot defines the shape of session state across components.

```mermaid
classDiagram
class VerificationSessionSnapshot {
+string id
+string uid
+string token
+string requestedGender
+string status
+string createdAt
+string updatedAt
+string expiresAt
+string completedAt
+string failureReason
+string resultMessage
+string verificationMethod
+number verificationConfidence
+string startedFrom
}
class IdentityVerificationStudio
class VerificationJourney
class VerificationRunner
class FaceVerification
IdentityVerificationStudio --> VerificationSessionSnapshot : "reads/writes"
VerificationJourney --> VerificationSessionSnapshot : "reads/writes"
VerificationRunner --> VerificationSessionSnapshot : "reads/writes"
FaceVerification --> VerificationSessionSnapshot : "optional local checks"
```

**Diagram sources**
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)
- [identity-verification-studio.tsx:74-75](file://meetzo/src/components/identity-verification-studio.tsx#L74-L75)
- [verification-journey.tsx:259-260](file://meetzo/src/components/verification-journey.tsx#L259-L260)
- [verification-runner.tsx:172-173](file://meetzo/src/components/verification-runner.tsx#L172-L173)
- [face-verification.ts:5-11](file://meetzo/src/lib/face-verification.ts#L5-L11)

**Section sources**
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)

## Performance Considerations
- Camera and Recording
  - Uses MediaRecorder with supported MIME types and stops recording after a fixed duration to limit resource usage.
  - Mirrors previews only when necessary to avoid unnecessary reflows.
  - **Enhanced**: Camera auto-start with 500ms delay prevents unnecessary camera initialization.

- Photo Normalization
  - Resizes images to a normalized edge length and converts to JPEG to reduce upload sizes while preserving quality.

- Local Model Loading
  - Loads face-api.js models once per session and reuses them to minimize repeated network overhead.

- Polling and Timeouts
  - Polls session status at intervals and applies request timeouts to avoid hanging UI.

- **Enhanced**: Unified interface design reduces redundant UI elements and improves rendering performance.

## Troubleshooting Guide
- Camera Access Denied
  - Symptoms: Error prompts when starting camera or recording.
  - Resolution: Ensure browser allows camera access; restart camera and retry.

- Session Not Active
  - Symptoms: Errors indicating session expired or inactive.
  - Resolution: Return to identity workspace and create a new secure session.

- File Size Limits
  - Symptoms: Errors when uploading photos or clips exceeding limits.
  - Resolution: Use smaller images/videos or improve compression before upload.

- Recording Issues
  - Symptoms: Recording fails or produces empty clips.
  - Resolution: Use a supported browser, ensure adequate lighting, and record a shorter clip.

- Local Verification Failures
  - Symptoms: Local face match fails despite good quality inputs.
  - Resolution: Retake photos/clips with better lighting and centered face positioning.

- **Enhanced**: Camera Auto-Start Issues
  - Symptoms: Camera doesn't start automatically when entering photo/clip steps.
  - Resolution: Check browser permissions, ensure 500ms delay isn't interrupted by navigation, and verify camera availability.

- **Enhanced**: Unified Interface Problems
  - Symptoms: Inconsistent camera controls or visual feedback across steps.
  - Resolution: Clear browser cache, ensure JavaScript is enabled, and check for CSS conflicts.

**Section sources**
- [verification-journey.tsx:401-438](file://meetzo/src/components/verification-journey.tsx#L401-L438)
- [verification-runner.tsx:291-325](file://meetzo/src/components/verification-runner.tsx#L291-L325)
- [face-verification.ts:85-87](file://meetzo/src/lib/face-verification.ts#L85-L87)

## Conclusion
The verification system provides a robust, privacy-focused workflow spanning secure session creation, guided multi-step capture, and backend-driven finalization. The enhanced VerificationJourney component now features camera auto-start functionality, unified interface design, face guides, and integrated controls that significantly improve user experience. Optional local face verification enhances user feedback, while careful resource management ensures responsive UX across devices. The modular architecture supports incremental improvements and future enhancements.

## Appendices

### Backend API Endpoints
- POST /api/verification/session
  - Purpose: Create a secure verification session and return pageUrl and optional QR code.
  - Inputs: uid, requestedGender, startedFrom.
  - Outputs: session, pageUrl, qrCodeDataUrl, qrCodeWarning.

- GET /api/verification/session
  - Purpose: Fetch current session state by sessionId and token.

- POST /api/verification/draft
  - Purpose: Persist photo or video draft; returns updated draft and session.

- POST /api/verification/finalize
  - Purpose: Trigger backend comparison when both photo and clip are ready.

- POST /api/verification/submit
  - Purpose: Submit photo and clip for final verification and return outcome.

**Section sources**
- [identity-verification-studio.tsx:348-400](file://meetzo/src/components/identity-verification-studio.tsx#L348-L400)
- [verification-journey.tsx:284-299](file://meetzo/src/components/verification-journey.tsx#L284-L299)
- [verification-runner.tsx:563-598](file://meetzo/src/components/verification-runner.tsx#L563-L598)

### Accessibility and UX Patterns
- Keyboard Navigation: Buttons and inputs are focusable and operable via keyboard.
- Screen Reader Support: Status messages and errors are announced via accessible text.
- Visual Feedback: Busy indicators, progress cards, and color-coded states communicate status clearly.
- Camera Mirroring: Mirrors front camera preview to improve usability and reduce confusion.
- **Enhanced**: Face Guides: Visual circular guides help users position their face correctly during capture.
- **Enhanced**: Unified Controls: Consistent camera controls across all verification steps improve learnability.

**Section sources**
- [verification-journey.tsx:718-725](file://meetzo/src/components/verification-journey.tsx#L718-L725)
- [verification-runner.tsx:799-806](file://meetzo/src/components/verification-runner.tsx#L799-L806)

### Camera Auto-Start Implementation Details
- **Trigger Conditions**: Camera auto-start activates when users enter photo or clip verification steps
- **Delay Mechanism**: 500ms delay prevents premature camera initialization during quick navigation
- **Safety Checks**: Camera only starts if browser has camera access, camera is not already active, and no preview is currently displayed
- **Cleanup**: Auto-start timers are properly cleaned up when components unmount
- **User Experience**: Seamless camera activation without manual intervention improves verification flow

**Section sources**
- [verification-journey.tsx:446-454](file://meetzo/src/components/verification-journey.tsx#L446-L454)

### Unified Interface Design Features
- **Consistent Layout**: Both photo and clip steps use identical preview containers with standardized dimensions
- **Integrated Controls**: Camera switching, capture/recording, and preview controls are positioned consistently across steps
- **Visual Guides**: Circular face positioning guides provide clear targeting instructions during photo capture
- **Control Overlays**: Non-intrusive overlays provide essential controls while maintaining focus on the preview area
- **Symmetrical Design**: Control buttons are arranged symmetrically for intuitive interaction patterns

**Section sources**
- [verification-journey.tsx:714-835](file://meetzo/src/components/verification-journey.tsx#L714-L835)
- [verification-journey.tsx:878-1057](file://meetzo/src/components/verification-journey.tsx#L878-L1057)