# Verification Workflow & Process

<cite>
**Referenced Files in This Document**
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
- [session/route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [draft/route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [finalize/route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [submit/route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [verification.ts](file://meetzo/src/types/verification.ts)
</cite>

## Update Summary
**Changes Made**
- Enhanced camera initialization documentation to reflect the new two-step initialization flow
- Updated camera preview rendering consistency improvements
- Added detailed explanation of timing issues resolution in camera preview display
- Updated troubleshooting guide with camera-related issues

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
This document explains the complete identity verification workflow and process in Meetzo. It covers the multi-step journey from gender selection through secure session creation, photo and live video capture, backend verification, and final review. It also documents the available verification routes (same-device flow, phone handoff, direct upload), the implementation of the verification studio and runner components, user interface interactions, state management, and integration with backend APIs. Practical examples, failure points, retry mechanisms, and troubleshooting guidance are included to help users and developers navigate the system effectively.

**Updated** Enhanced camera initialization process with improved video element rendering consistency and two-step initialization flow to resolve timing issues in camera preview display during identity verification.

## Project Structure
The verification system spans frontend components and backend APIs:
- Frontend components:
  - Identity Verification Studio: manages identity details, secure session lifecycle, and status monitoring.
  - Verification Runner: single-page runner for photo and clip capture/upload and submission.
  - Verification Journey: step-by-step wizard for draft-based verification (photo → clip → result).
- Backend APIs:
  - Session management: create, refresh, and validate sessions.
  - Draft storage: save and retrieve photo/video drafts during the journey.
  - Finalization: compare photo and clip and finalize verification.
  - Submission: submit photo and clip directly to backend verification.
- Supporting libraries:
  - Verification engine: performs face verification via external provider or local media comparison.
  - Store: persists verification sessions and profile updates.

```mermaid
graph TB
subgraph "Frontend"
Studio["Identity Verification Studio<br/>(/src/components/identity-verification-studio.tsx)"]
Runner["Verification Runner<br/>(/src/components/verification-runner.tsx)"]
Journey["Verification Journey<br/>(/src/components/verification-journey.tsx)"]
end
subgraph "Backend APIs"
API_Session["Session API<br/>(/src/app/api/verification/session/route.ts)"]
API_Draft["Draft API<br/>(/src/app/api/verification/draft/route.ts)"]
API_Finalize["Finalize API<br/>(/src/app/api/verification/finalize/route.ts)"]
API_Submit["Submit API<br/>(/src/app/api/verification/submit/route.ts)"]
end
subgraph "Supporting Libraries"
Engine["Verification Engine<br/>(/src/lib/server/verification-engine.ts)"]
Store["Meetzo Store<br/>(/src/shared/meetzo-store.mjs)"]
end
Studio --> API_Session
Studio --> API_Session
Runner --> API_Session
Runner --> API_Submit
Journey --> API_Draft
Journey --> API_Finalize
API_Session --> Store
API_Draft --> Store
API_Finalize --> Engine
API_Submit --> Engine
API_Session --> Engine
```

**Diagram sources**
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-990](file://meetzo/src/components/verification-journey.tsx#L248-L990)
- [session/route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)

**Section sources**
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-990](file://meetzo/src/components/verification-journey.tsx#L248-L990)
- [session/route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)

## Core Components
- Identity Verification Studio
  - Allows users to select gender, save identity details, create a secure verification session, and manage session state.
  - Provides same-device and phone handoff routes, and displays live status updates.
- Verification Runner
  - Single-page runner for capturing a live photo or uploading a saved photo, recording a live clip or uploading a saved clip, and submitting to backend verification.
- Verification Journey
  - Step-by-step wizard (photo → clip → result) with draft persistence and automatic finalization.
- Backend APIs
  - Session: create, refresh, and validate sessions.
  - Draft: save and retrieve photo/video drafts.
  - Finalize: compare photo and clip and finalize verification.
  - Submit: submit photo and clip directly to backend verification.
- Verification Engine
  - Performs verification via external provider or local media comparison with thresholds and avatar generation.
- Store
  - Manages verification sessions, governance, and profile updates.

**Section sources**
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [verification-journey.tsx:248-990](file://meetzo/src/components/verification-journey.tsx#L248-L990)
- [session/route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)

## Architecture Overview
The verification workflow integrates frontend components with backend APIs and a verification engine. Sessions are created securely, linked to a private URL or QR code, and managed through polling or step-based journeys. Photos and clips are processed locally or via external providers, then compared to produce a result.

```mermaid
sequenceDiagram
participant User as "User"
participant Studio as "Identity Verification Studio"
participant Runner as "Verification Runner"
participant Journey as "Verification Journey"
participant API_Session as "Session API"
participant API_Submit as "Submit API"
participant API_Draft as "Draft API"
participant API_Finalize as "Finalize API"
participant Engine as "Verification Engine"
participant Store as "Meetzo Store"
User->>Studio : Select gender and save details
Studio->>API_Session : POST create session
API_Session->>Store : Persist session
API_Session-->>Studio : {session, pageUrl, qrCodeDataUrl}
Studio-->>User : Secure link and QR code
User->>Runner : Open private link and capture/upload photo
Runner->>Runner : Capture live photo or upload saved photo
Runner->>Runner : Record live clip or upload saved clip
Runner->>API_Submit : Submit photo + video
API_Submit->>Engine : Verify photo + clip
Engine-->>API_Submit : Result
API_Submit->>Store : Complete or fail session
API_Submit-->>Runner : {session, patch}
User->>Journey : Open step-by-step wizard
Journey->>API_Draft : Save photo draft
Journey->>API_Draft : Save clip draft
Journey->>API_Finalize : Finalize verification
API_Finalize->>Engine : Compare photo + clip
Engine-->>API_Finalize : Result
API_Finalize->>Store : Complete or fail session
API_Finalize-->>Journey : {session, patch}
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)
- [verification-journey.tsx:333-388](file://meetzo/src/components/verification-journey.tsx#L333-L388)
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)

## Detailed Component Analysis

### Identity Verification Studio
- Purpose: Central hub for identity details, secure session creation, and status monitoring.
- Key capabilities:
  - Gender selection and saving identity details.
  - Creating a secure session with optional QR code generation.
  - Managing session lifecycle (refresh, clear workspace).
  - Polling session status and triggering profile refresh upon completion.
- State management:
  - Tracks selected gender, session snapshot, page URL, QR code, and UI states (saving, creating, refreshing).
  - Persists session data in localStorage for continuity.
- User interactions:
  - Buttons for creating a fresh link, copying the link, opening in current/new tab, and clearing workspace.
  - Displays progress cards for gender, session, and review.
- Backend integration:
  - Calls session API for creation and refresh.
  - Uses polling to update status while the tab is visible.

```mermaid
flowchart TD
Start(["User opens Studio"]) --> GenderSelect["Select gender"]
GenderSelect --> SaveDetails["Save identity details"]
SaveDetails --> CreateSession["Create secure session"]
CreateSession --> ShowLink["Display page URL and QR code"]
ShowLink --> PollStatus["Poll session status"]
PollStatus --> Verified{"Status verified?"}
Verified --> |Yes| RefreshProfile["Refresh profile"]
Verified --> |No| Continue["Continue verification"]
```

**Diagram sources**
- [identity-verification-studio.tsx:276-400](file://meetzo/src/components/identity-verification-studio.tsx#L276-L400)
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [meetzo-store.mjs:319-379](file://meetzo/src/shared/meetzo-store.mjs#L319-L379)

**Section sources**
- [identity-verification-studio.tsx:66-400](file://meetzo/src/components/identity-verification-studio.tsx#L66-L400)
- [session/route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [meetzo-store.mjs:287-379](file://meetzo/src/shared/meetzo-store.mjs#L287-L379)

### Verification Runner
- Purpose: Single-page runner for photo and clip capture/upload and submission.
- Key capabilities:
  - Photo capture from camera or upload, with normalization and size checks.
  - Live clip recording with constraints and preview.
  - Submission to backend verification with timeout handling.
- State management:
  - Tracks session, photo and video files, camera state, recording state, and submission state.
  - Handles browser capability detection (camera access, recorder support).
- User interactions:
  - Start camera, capture live photo, switch camera, record clip, upload saved clip, and submit.
- Backend integration:
  - Loads session via token, submits photo and video, and receives session updates.

```mermaid
sequenceDiagram
participant Runner as "Verification Runner"
participant API_Session as "Session API"
participant API_Submit as "Submit API"
participant Engine as "Verification Engine"
participant Store as "Meetzo Store"
Runner->>API_Session : Load session by token
Runner->>Runner : Capture/Upload photo
Runner->>Runner : Record/Upload clip
Runner->>API_Submit : Submit {sessionId, token, requestedGender, photo, video}
API_Submit->>Engine : Verify photo + clip
Engine-->>API_Submit : Result
API_Submit->>Store : Update session status
API_Submit-->>Runner : {session, patch}
```

**Diagram sources**
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

**Section sources**
- [verification-runner.tsx:164-598](file://meetzo/src/components/verification-runner.tsx#L164-L598)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

### Verification Journey
- Purpose: Step-by-step wizard for draft-based verification (photo → clip → result).
- Key capabilities:
  - Draft photo and clip uploads with normalization and size checks.
  - Automatic finalization when both steps are ready.
  - Camera controls and preview for photo and clip.
- State management:
  - Tracks draft readiness, camera state, previews, and busy states.
  - Triggers finalization automatically when conditions are met.
- Backend integration:
  - Saves drafts via draft API and finalizes via finalize API.

**Enhanced** The camera initialization process now uses a two-step flow to resolve timing issues in camera preview display. The system first sets the camera as ready, then waits for the next render cycle before playing the video, ensuring consistent video element rendering across different browsers and devices.

```mermaid
flowchart TD
Photo["Photo Step"] --> Clip["Clip Step"]
Clip --> Ready{"Both drafts ready?"}
Ready --> |Yes| Finalize["Auto-finalize via Finalize API"]
Ready --> |No| Wait["Wait for drafts"]
Finalize --> Result["Show result and next steps"]
subgraph "Enhanced Camera Initialization Flow"
StartCam["startCamera() called"] --> SetReady["Set cameraReady = true"]
SetReady --> SchedulePlay["Schedule video play in next render cycle"]
SchedulePlay --> PlayVideo["Play video with srcObject"]
PlayVideo --> Ready["Camera ready with consistent preview"]
end
```

**Diagram sources**
- [verification-journey.tsx:248-990](file://meetzo/src/components/verification-journey.tsx#L248-L990)
- [verification-journey.tsx:401-444](file://meetzo/src/components/verification-journey.tsx#L401-L444)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)

**Section sources**
- [verification-journey.tsx:248-990](file://meetzo/src/components/verification-journey.tsx#L248-L990)
- [verification-journey.tsx:401-444](file://meetzo/src/components/verification-journey.tsx#L401-L444)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)

### Backend APIs and Data Model
- Session API
  - POST: Creates a session, updates user profile with gender, generates page URL and optional QR code.
  - GET: Retrieves session by token or user.
- Draft API
  - GET: Returns session and draft status.
  - POST: Saves photo or video draft.
  - DELETE: Clears draft session.
- Finalize API
  - POST: Compares photo and clip, updates session status, and patches profile.
- Submit API
  - POST: Submits photo and video directly to backend verification.
- Verification Engine
  - Verifies via external provider or local media comparison with thresholds and avatar generation.
- Store
  - Manages verification sessions, governance, and profile updates with expiration and status transitions.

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
class MeetzoStore {
+createVerificationSession()
+getVerificationSessionForToken()
+getVerificationSessionForUser()
+failVerificationSession()
+completeVerificationSession()
}
class VerificationEngine {
+verifyIdentityFiles()
}
VerificationSessionSnapshot --> MeetzoStore : "persisted by"
VerificationEngine --> MeetzoStore : "updates status"
```

**Diagram sources**
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

**Section sources**
- [session/route.ts:36-130](file://meetzo/src/app/api/verification/session/route.ts#L36-L130)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)

## Dependency Analysis
- Frontend-to-backend dependencies:
  - Studio depends on Session API for creation and refresh.
  - Runner depends on Session API for loading and Submit API for verification.
  - Journey depends on Draft API for saving drafts and Finalize API for finalization.
- Backend dependencies:
  - Session API depends on Store for persistence and QR code generation.
  - Draft API depends on Store for draft status and file storage.
  - Finalize and Submit APIs depend on Verification Engine for comparison and avatar generation.
- Data model:
  - VerificationSessionSnapshot defines the session structure and status lifecycle.

```mermaid
graph TB
Studio["Studio"] --> API_Session["Session API"]
Runner["Runner"] --> API_Session
Runner --> API_Submit["Submit API"]
Journey["Journey"] --> API_Draft["Draft API"]
Journey --> API_Finalize["Finalize API"]
API_Session --> Store["Meetzo Store"]
API_Draft --> Store
API_Finalize --> Engine["Verification Engine"]
API_Submit --> Engine
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)
- [verification-journey.tsx:333-388](file://meetzo/src/components/verification-journey.tsx#L333-L388)
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

**Section sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)
- [verification-journey.tsx:333-388](file://meetzo/src/components/verification-journey.tsx#L333-L388)
- [session/route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [draft/route.ts:28-97](file://meetzo/src/app/api/verification/draft/route.ts#L28-L97)
- [finalize/route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [submit/route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [meetzo-store.mjs:287-509](file://meetzo/src/shared/meetzo-store.mjs#L287-L509)
- [verification-engine.ts:234-364](file://meetzo/src/lib/server/verification-engine.ts#L234-L364)

## Performance Considerations
- Session lifetime: Sessions expire after a fixed duration; ensure timely completion or renewal.
- File size limits: Photos and clips are constrained to prevent excessive processing overhead.
- Browser capabilities: Detect camera and recorder availability to avoid unnecessary errors.
- Polling intervals: Status polling avoids redundant requests and reduces server load.
- Local normalization: Photos are normalized to reduce upload sizes and improve comparison performance.
- **Enhanced** Camera initialization optimization: Two-step initialization flow ensures consistent video element rendering, reducing timing issues and improving user experience across different browsers and devices.

## Troubleshooting Guide
Common issues and resolutions:
- Session creation failures
  - Cause: Blocked account or invalid gender selection.
  - Resolution: Verify governance status and select a valid gender before creating a session.
- Session refresh failures
  - Cause: Missing or invalid session ID/UID/token.
  - Resolution: Ensure correct parameters and re-fetch session state.
- Camera access denied
  - Cause: Browser permissions or unsupported environment.
  - Resolution: Allow camera access or use a supported browser/device.
- **Enhanced** Camera preview timing issues
  - Cause: Browser timing inconsistencies in video element rendering.
  - Resolution: The system now uses a two-step initialization flow - first setting camera ready, then scheduling video playback in the next render cycle to ensure consistent preview display.
- Recording failures
  - Cause: Recorder not supported or empty clip.
  - Resolution: Use a supported browser or upload a saved clip.
- Photo preparation errors
  - Cause: Unsupported file type or oversized file.
  - Resolution: Use JPG/PNG/WebP under 20 MB; the system normalizes to 8 MB.
- Verification timeouts
  - Cause: External provider delay or server-side processing.
  - Resolution: Retry after a few seconds; ensure network stability.
- Browser compatibility
  - Cause: Missing MediaRecorder or camera APIs.
  - Resolution: Use a modern browser with camera and recording support.

**Section sources**
- [session/route.ts:52-64](file://meetzo/src/app/api/verification/session/route.ts#L52-L64)
- [verification-runner.tsx:291-325](file://meetzo/src/components/verification-runner.tsx#L291-L325)
- [verification-runner.tsx:327-405](file://meetzo/src/components/verification-runner.tsx#L327-L405)
- [verification-runner.tsx:447-487](file://meetzo/src/components/verification-runner.tsx#L447-L487)
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)
- [verification-engine.ts:179-187](file://meetzo/src/lib/server/verification-engine.ts#L179-L187)
- [verification-journey.tsx:424-437](file://meetzo/src/components/verification-journey.tsx#L424-L437)

## Conclusion
The verification workflow in Meetzo combines a user-friendly frontend with robust backend APIs and a flexible verification engine. Users can choose between same-device and phone-handoff flows, capture or upload photos and clips, and receive immediate feedback through status updates and final results. The system enforces clear boundaries around session lifetimes, file sizes, and browser capabilities, while providing resilient retry mechanisms and comprehensive error handling.

**Enhanced** The recent camera initialization improvements ensure more reliable and consistent video preview display across different browsers and devices, resolving timing issues that could previously cause inconsistent camera preview behavior during identity verification processes.