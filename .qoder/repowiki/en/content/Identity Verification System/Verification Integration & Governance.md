# Verification Integration & Governance

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [site.ts](file://meetzo/src/lib/site.ts)
- [route.ts (verification/session)](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts (verification/draft)](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts (verification/submit)](file://meetzo/src/app/api/verification/submit/route.ts)
- [route.ts (verification/finalize)](file://meetzo/src/app/api/verification/finalize/route.ts)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
- [README.md](file://meetzo/README.md)
- [wireframe_and_architecture.md](file://meetzo/wireframe_and_architecture.md)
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
This document explains how Meetzo’s verification system integrates with governance and user management. It details how verification status influences user permissions, feature access, and account privileges, and how the verification workflow triggers policy changes and access modifications. It also documents profile updates caused by verification outcomes (including avatar locking, lane access changes, and moderation status updates), the governance integration points, real-time synchronization, policy enforcement, data flow, conflict resolution, user experience impacts, and operational guidance for integration challenges and recovery.

## Project Structure
The verification and governance system spans frontend components, API routes, shared governance utilities, and type definitions. The key areas are:
- Frontend verification experiences: two client components orchestrate the verification journey and runner.
- API routes: session creation, draft storage, submission, and finalization endpoints.
- Shared governance store: manages user governance state, verification sessions, and profile patches.
- Governance model: normalization, thresholds, and moderation actions.
- Types: strongly typed user profiles and verification session snapshots.
- Integrations: Firebase for identity and site config for environment.

```mermaid
graph TB
subgraph "Frontend"
VR["Verification Runner<br/>verification-runner.tsx"]
VJ["Verification Journey<br/>verification-journey.tsx"]
end
subgraph "API Routes"
SES["Session Route<br/>verification/session/route.ts"]
DFT["Draft Route<br/>verification/draft/route.ts"]
SUB["Submit Route<br/>verification/submit/route.ts"]
FIN["Finalize Route<br/>verification/finalize/route.ts"]
end
subgraph "Shared Store & Governance"
MS["Meetzo Store<br/>meetzo-store.mjs"]
MG["Governance Utils<br/>meetzo-governance.mjs"]
end
subgraph "Types & Config"
PT["Profile Types<br/>profile.ts"]
VT["Verification Types<br/>verification.ts"]
FB["Firebase Config<br/>firebase.ts"]
SC["Site Config<br/>site.ts"]
end
VR --> SES
VJ --> DFT
VJ --> FIN
VR --> SUB
SES --> MS
DFT --> MS
SUB --> MS
FIN --> MS
MS --> MG
MS --> PT
MS --> VT
FB --> VR
FB --> VJ
SC --> VR
SC --> VJ
```

**Diagram sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification-journey.tsx:248-991](file://meetzo/src/components/verification-journey.tsx#L248-L991)
- [route.ts (verification/session):36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [route.ts (verification/draft):28-98](file://meetzo/src/app/api/verification/draft/route.ts#L28-L98)
- [route.ts (verification/submit):20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [route.ts (verification/finalize):20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)
- [meetzo-store.mjs:256-666](file://meetzo/src/shared/meetzo-store.mjs#L256-L666)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)

**Section sources**
- [wireframe_and_architecture.md:102-173](file://meetzo/wireframe_and_architecture.md#L102-L173)
- [README.md:1-113](file://meetzo/README.md#L1-L113)

## Core Components
- Governance model and state:
  - Plan tiers, billing statuses, moderation thresholds, and normalization logic define the canonical governance state.
  - Functions compute plan expiry, normalize state, apply moderation thresholds, and produce public governance patches.
- Shared store:
  - Provides CRUD and lifecycle operations for verification sessions, profile patches, and governance state.
  - Ensures atomic persistence via a write queue and in-memory cache with TTL.
- Verification API routes:
  - Session creation validates moderation status and enforces governance constraints.
  - Draft route supports photo/video preparation and previews.
  - Submit and Finalize routes execute verification engine and persist outcomes.
- Frontend components:
  - Verification Runner and Journey guide users through photo/clip capture and result handling, integrating with API routes and session state.

**Section sources**
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [meetzo-store.mjs:256-666](file://meetzo/src/shared/meetzo-store.mjs#L256-L666)
- [route.ts (verification/session):36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [route.ts (verification/draft):28-98](file://meetzo/src/app/api/verification/draft/route.ts#L28-L98)
- [route.ts (verification/submit):20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [route.ts (verification/finalize):20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification-journey.tsx:248-991](file://meetzo/src/components/verification-journey.tsx#L248-L991)

## Architecture Overview
The verification workflow is a stateful pipeline that:
- Creates a secure verification session bound to a user and requested gender.
- Collects a photo and a live clip (or saved clip) via frontend components.
- Submits evidence to backend verification endpoints.
- Persists verification outcomes into the shared store, updating governance state and profile fields.
- Applies moderation thresholds and governance rules to enforce policy changes.

```mermaid
sequenceDiagram
participant U as "User"
participant FE as "Frontend Component"
participant API as "Verification API"
participant STORE as "Meetzo Store"
participant GOV as "Governance Utils"
U->>FE : "Open verification workspace"
FE->>API : "GET /api/verification/session?sessionId&uid&token"
API->>STORE : "getUserGovernancePatch(uid)"
STORE-->>API : "Governance state"
API-->>FE : "Session snapshot"
FE->>API : "POST /api/verification/draft (photo/video)"
API->>STORE : "Save draft files"
FE->>API : "POST /api/verification/submit or /api/verification/finalize"
API->>STORE : "Load verification session"
API->>STORE : "Persist verification outcome"
STORE->>GOV : "Normalize state, apply thresholds"
GOV-->>STORE : "Updated governance state"
STORE-->>API : "Updated session + profile patch"
API-->>FE : "Result + session"
```

**Diagram sources**
- [route.ts (verification/session):36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [route.ts (verification/draft):28-98](file://meetzo/src/app/api/verification/draft/route.ts#L28-L98)
- [route.ts (verification/submit):20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [route.ts (verification/finalize):20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)
- [meetzo-store.mjs:256-666](file://meetzo/src/shared/meetzo-store.mjs#L256-L666)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)

## Detailed Component Analysis

### Governance Model and Policy Enforcement
- Plan catalog and billing:
  - Defines free and premium plans, durations, and descriptions.
  - Computes plan expiry dates and normalizes billing status against active/expired states.
- Moderation thresholds:
  - Suspensions and bans are triggered by identity-sensitive reports and applied consistently across governance state.
- Public governance patch:
  - Normalizes and sanitizes governance state for safe exposure to clients.
- Moderation block messaging:
  - Provides user-facing reasons for access restrictions based on moderation status.

```mermaid
flowchart TD
Start(["Apply Moderation Thresholds"]) --> Read["Read Current Governance State"]
Read --> Compute["Compute Distinct Identity Reporters"]
Compute --> CheckBan{">= Ban Threshold?"}
CheckBan --> |Yes| SetBanned["Set Moderation Status = Banned<br/>Set Verification Suspended At<br/>Set Banned At<br/>Increase Strikes"]
CheckBan --> |No| CheckSuspend{">= Suspend Threshold?"}
CheckSuspend --> |Yes| SetSuspended["Set Moderation Status = Verification Suspended<br/>Set Verification Suspended At"]
CheckSuspend --> |No| Clear["No Action"]
SetBanned --> Normalize["Normalize Governance State"]
SetSuspended --> Normalize
Clear --> Normalize
Normalize --> End(["Return Action + Next State"])
```

**Diagram sources**
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

### Shared Store: Verification Sessions and Outcomes
- Session lifecycle:
  - Creation, retrieval by user or token, expiration handling, and completion/failure transitions.
- Outcome persistence:
  - Successful verification locks avatars, sets verification flags, and updates profile metadata.
  - Failed verification records failure reason and clears video references.
- Governance updates:
  - Activating premium plans merges plan state into governance.
  - Recording premium reports applies moderation thresholds and updates governance and profile accordingly.

```mermaid
sequenceDiagram
participant API as "Verification API"
participant STORE as "Meetzo Store"
participant GOV as "Governance Utils"
API->>STORE : "completeVerificationSession(sessionId, opts)"
STORE->>STORE : "Merge profile patch (isVerified=true, avatarLocked=true, etc.)"
STORE->>GOV : "normalizeGovernanceState()"
GOV-->>STORE : "Normalized state"
STORE-->>API : "{session, profilePatch}"
API->>STORE : "recordPremiumReport(reportInput)"
STORE->>GOV : "applyModerationThresholds(prevState, distinctIdentityReporters)"
GOV-->>STORE : "nextState"
STORE->>STORE : "Merge profile patch (verificationStatus='failed' if action triggers)"
STORE-->>API : "{action, state, totalDistinctReporters, ...}"
```

**Diagram sources**
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-store.mjs:287-530](file://meetzo/src/shared/meetzo-store.mjs#L287-L530)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

### API Routes: Session, Draft, Submit, Finalize
- Session route:
  - Validates moderation status before allowing a new session.
  - Generates QR code and secure links for the verification workspace.
- Draft route:
  - Saves and clears photo/video drafts associated with a session.
- Submit route:
  - Validates session state and uploads photo/video for verification.
- Finalize route:
  - Loads draft files and runs verification engine to finalize the session.

```mermaid
sequenceDiagram
participant FE as "Frontend"
participant SES as "Session Route"
participant DFT as "Draft Route"
participant SUB as "Submit Route"
participant FIN as "Finalize Route"
participant STORE as "Meetzo Store"
FE->>SES : "POST create session"
SES->>STORE : "getUserGovernancePatch(uid)"
SES-->>FE : "session + pageUrl + qrCode"
FE->>DFT : "POST save photo/video draft"
DFT->>STORE : "saveVerificationDraftFile(...)"
DFT-->>FE : "draft status"
FE->>SUB : "POST submit photo/video"
SUB->>STORE : "getVerificationSessionForToken(...)"
SUB->>STORE : "completeVerificationSession(...) or failVerificationSession(...)"
SUB-->>FE : "session + patch"
FE->>FIN : "POST finalize"
FIN->>STORE : "loadVerificationDraftFiles(...)"
FIN->>STORE : "completeVerificationSession(...) or failVerificationSession(...)"
FIN-->>FE : "session + patch"
```

**Diagram sources**
- [route.ts (verification/session):36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [route.ts (verification/draft):28-98](file://meetzo/src/app/api/verification/draft/route.ts#L28-L98)
- [route.ts (verification/submit):20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [route.ts (verification/finalize):20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)

**Section sources**
- [route.ts (verification/session):36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [route.ts (verification/draft):28-98](file://meetzo/src/app/api/verification/draft/route.ts#L28-L98)
- [route.ts (verification/submit):20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [route.ts (verification/finalize):20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)

### Frontend Components: Runner and Journey
- Verification Runner:
  - Guides users through photo capture/upload and live clip recording.
  - Handles camera access, preview mirroring, and submission with timeouts.
- Verification Journey:
  - Multi-step flow with photo, clip, and result screens.
  - Draft saving and automatic finalization when both assets are ready.

```mermaid
flowchart TD
LoadSession["Load Session Snapshot"] --> Photo["Upload or Capture Photo"]
Photo --> Clip["Record or Upload Clip"]
Clip --> Preview["Review Previews"]
Preview --> Submit["Submit to Backend"]
Submit --> Result["Show Result + Auto-Finalize (Journey)"]
```

**Diagram sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification-journey.tsx:248-991](file://meetzo/src/components/verification-journey.tsx#L248-L991)

**Section sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification-journey.tsx:248-991](file://meetzo/src/components/verification-journey.tsx#L248-L991)

### Data Models: Profiles and Verification Sessions
- UserProfile:
  - Captures verification flags, avatar lock, governance fields, and moderation metadata.
- VerificationSessionSnapshot:
  - Encodes session state, timestamps, and verification metadata.

```mermaid
erDiagram
USER_PROFILE {
string uid
string email
string fullName
enum gender
enum matchPreference
boolean isVerified
enum verificationStatus
string verificationMethod
string verificationNote
number verificationConfidence
string verificationCompletedAt
string verificationPhotoPath
string verificationVideoPath
string verificationVideoUrl
string avatarUrl
boolean avatarLocked
enum planTier
enum premiumStatus
string premiumActivatedAt
string premiumExpiresAt
boolean canUseGenderFilter
boolean canUseSpecialReports
enum moderationStatus
string moderationSummary
string verificationSuspendedAt
string bannedAt
number identityReportCount
number identityStrikeCount
string createdAt
string updatedAt
}
VERIFICATION_SESSION_SNAPSHOT {
string id
string uid
string token
enum requestedGender
enum status
string createdAt
string updatedAt
string expiresAt
string completedAt
string failureReason
string resultMessage
string verificationMethod
number verificationConfidence
string startedFrom
}
USER_PROFILE ||--o{ VERIFICATION_SESSION_SNAPSHOT : "associated_with"
```

**Diagram sources**
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)

**Section sources**
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)

## Dependency Analysis
- Frontend depends on:
  - API routes for session management and verification outcomes.
  - Firebase for identity and Firestore for profile persistence.
  - Site configuration for URLs and environment.
- Backend depends on:
  - Shared store for governance and verification state.
  - Governance utils for normalization and threshold enforcement.
  - Verification engine for identity checks.

```mermaid
graph LR
VR["verification-runner.tsx"] --> SES["session/route.ts"]
VJ["verification-journey.tsx"] --> DFT["draft/route.ts"]
VJ --> FIN["finalize/route.ts"]
VR --> SUB["submit/route.ts"]
SES --> MS["meetzo-store.mjs"]
DFT --> MS
SUB --> MS
FIN --> MS
MS --> MG["meetzo-governance.mjs"]
MS --> PT["profile.ts"]
MS --> VT["verification.ts"]
VR --> FB["firebase.ts"]
VJ --> FB
VR --> SC["site.ts"]
VJ --> SC
```

**Diagram sources**
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [verification-journey.tsx:248-991](file://meetzo/src/components/verification-journey.tsx#L248-L991)
- [route.ts (verification/session):36-131](file://meetzo/src/app/api/verification/session/route.ts#L36-L131)
- [route.ts (verification/draft):28-98](file://meetzo/src/app/api/verification/draft/route.ts#L28-L98)
- [route.ts (verification/submit):20-114](file://meetzo/src/app/api/verification/submit/route.ts#L20-L114)
- [route.ts (verification/finalize):20-114](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L114)
- [meetzo-store.mjs:256-666](file://meetzo/src/shared/meetzo-store.mjs#L256-L666)
- [meetzo-governance.mjs:106-233](file://meetzo/src/shared/meetzo-governance.mjs#L106-L233)
- [profile.ts:11-164](file://meetzo/src/types/profile.ts#L11-L164)
- [verification.ts:5-21](file://meetzo/src/types/verification.ts#L5-L21)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)

## Performance Considerations
- Write queue and caching:
  - The store uses a write queue and a short-lived cache to minimize contention and disk I/O during frequent updates.
- Asset limits and normalization:
  - Photos and clips are normalized and capped to reduce upload sizes and improve verification throughput.
- Timeout handling:
  - Submission and finalization requests include explicit timeouts to prevent hanging UIs.
- Moderation thresholds:
  - Thresholds reduce manual moderation overhead while maintaining fairness.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and recovery procedures:
- Session not found or expired:
  - Ensure the secure token is present and the session is pending. Recreate a session if expired.
- Camera or recording not available:
  - Verify browser permissions and supported media types. Use alternative browsers or devices.
- Draft save failures:
  - Confirm both photo and clip are under size limits and properly formatted.
- Verification failures:
  - Review failure reason returned by the backend and retry with corrected assets.
- Governance state not updating:
  - Confirm the user’s moderation status allows session creation and that outcomes are persisted.

Operational references:
- Session creation validates moderation status and returns appropriate errors.
- Draft route supports clearing drafts when needed.
- Submit/Finalize routes handle failures by marking sessions as failed and returning detailed messages.

**Section sources**
- [route.ts (verification/session):54-64](file://meetzo/src/app/api/verification/session/route.ts#L54-L64)
- [route.ts (verification/draft):78-98](file://meetzo/src/app/api/verification/draft/route.ts#L78-L98)
- [route.ts (verification/submit):43-60](file://meetzo/src/app/api/verification/submit/route.ts#L43-L60)
- [route.ts (verification/finalize):37-52](file://meetzo/src/app/api/verification/finalize/route.ts#L37-L52)

## Conclusion
Meetzo’s verification system couples a robust governance model with a seamless user experience. Verification outcomes drive immediate policy changes—unlocking premium features, enabling gender filters, and applying moderation actions—while profile updates ensure avatar locking and consistent state propagation. The API routes and frontend components work together to maintain real-time synchronization and enforce policies reliably.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Impact on User Experience
- Access to chat lanes:
  - Verified users gain access to premium features and filters; governance state determines whether special controls are enabled.
- Premium features:
  - Activation of premium plans updates governance flags and enables advanced moderation and filtering capabilities.
- Community participation:
  - Moderation thresholds protect community standards; users can be suspended or banned based on identity-sensitive reports.

**Section sources**
- [meetzo-governance.mjs:146-147](file://meetzo/src/shared/meetzo-governance.mjs#L146-L147)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

### Integration Examples
- Successful integration scenario:
  - User starts a session, uploads a photo, records a clip, submits, and receives a verified state with avatar locked and governance flags updated.
- Governance-triggered policy change:
  - Repeated identity-sensitive reports lead to suspension or ban; verification status flips to failed and moderation summary is set.

**Section sources**
- [route.ts (verification/submit):80-97](file://meetzo/src/app/api/verification/submit/route.ts#L80-L97)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)