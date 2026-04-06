# Compliance & Legal Framework

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [page.tsx](file://meetzo/src/app/community-guidelines/page.tsx)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [site.ts](file://meetzo/src/lib/site.ts)
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [page.tsx](file://meetzo/src/app/trust-center/page.tsx)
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
This document explains the compliance and legal framework embedded in the governance system. It focuses on:
- Moderation block messaging for banned and suspended accounts
- Moderation summary generation for transparency in automated decision-making
- Compliance reporting capabilities: audit trail maintenance, moderation action logging, and user appeal processes
- Integration with legal requirements for content moderation, user protection, and age verification
- Appeal workflow for users who believe they were incorrectly moderated and escalation paths for serious violations
- Data retention policies for moderation records and anonymization processes for compliance reporting
- Guidelines for maintaining compliance with regional regulations and industry standards while preserving user privacy and due process rights

## Project Structure
The governance and compliance system spans shared governance utilities, a local store for persistence, API endpoints for moderation and verification, UI components for user-facing actions, and legal policy pages that define the regulatory context.

```mermaid
graph TB
subgraph "Shared Governance"
G["meetzo-governance.mjs"]
S["meetzo-store.mjs"]
end
subgraph "API Layer"
R["/api/report/route.ts"]
VS["/api/verification/session/route.ts"]
VD["/api/verification/draft/route.ts"]
VF["/api/verification/finalize/route.ts"]
VSUB["/api/verification/submit/route.ts"]
end
subgraph "UI Layer"
RD["report-dialog.tsx"]
end
subgraph "Legal & Policy"
CG["community-guidelines/page.tsx"]
SAF["safety/page.tsx"]
PRIV["privacy/page.tsx"]
TERM["terms/page.tsx"]
TRUST["trust-center/page.tsx"]
DATA["data-requests/page.tsx"]
SITE["site.ts"]
end
G --> S
S --> R
S --> VS
S --> VD
S --> VF
S --> VSUB
RD --> R
CG --> R
SAF --> R
PRIV --> R
TERM --> R
TRUST --> R
DATA --> R
SITE --> R
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [page.tsx](file://meetzo/src/app/community-guidelines/page.tsx)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [page.tsx](file://meetzo/src/app/trust-center/page.tsx)
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [page.tsx](file://meetzo/src/app/community-guidelines/page.tsx)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [page.tsx](file://meetzo/src/app/trust-center/page.tsx)
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

## Core Components
- Governance model and thresholds: defines moderation statuses, thresholds for enforcement, and normalization/validation of governance state.
- Store and persistence: local JSON-backed store for users, profiles, reports, orders, payments, and verification sessions; provides atomic operations and caching.
- Moderation API: validates premium reports, enforces thresholds, updates governance state, and logs moderation actions.
- Verification APIs: manage verification sessions, drafts, and completion/failure, integrating with governance state.
- User-facing UI: guided reporting dialog with reason selection and submission.
- Legal and policy pages: community guidelines, safety center, privacy, terms, trust center, and data requests.

Key responsibilities:
- Enforce moderation thresholds and produce user-facing block messages.
- Generate moderation summaries for transparency.
- Maintain audit trails and moderation action logs.
- Support appeals via privacy and data requests processes.
- Align with age verification and child safety requirements.
- Define data retention and anonymization for compliance reporting.

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [page.tsx](file://meetzo/src/app/trust-center/page.tsx)
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)

## Architecture Overview
The governance system integrates UI, API, and persistence to enforce moderation and verification workflows while maintaining legal alignment.

```mermaid
sequenceDiagram
participant U as "User"
participant UI as "ReportDialog"
participant API as "Report API"
participant Store as "Governance Store"
participant Gov as "Governance Utils"
U->>UI : "Open Report Dialog"
UI->>U : "Render reasons and context"
U->>UI : "Submit report"
UI->>API : "POST /api/report"
API->>Store : "recordPremiumReport(...)"
Store->>Gov : "applyModerationThresholds(...)"
Gov-->>Store : "{action, nextState}"
Store-->>API : "{action, state, counts}"
API-->>UI : "{message, review}"
UI-->>U : "Show user-facing message"
```

**Diagram sources**
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

## Detailed Component Analysis

### Moderation Block Message System
- Purpose: Provide clear, user-facing notifications when accounts are banned or verification is suspended.
- Implementation:
  - Normalizes governance state and checks moderation status.
  - Returns a concise block message for banned accounts.
  - Returns a concise block message for verification suspension.
- User impact: Users see actionable guidance to contact support for appeals.

```mermaid
flowchart TD
Start(["Normalize Governance State"]) --> CheckBanned{"Is moderationStatus 'banned'?"}
CheckBanned --> |Yes| BanMsg["Return ban message"]
CheckBanned --> |No| CheckSuspended{"Is moderationStatus 'verification_suspended'?"}
CheckSuspended --> |Yes| SuspendMsg["Return suspension message"]
CheckSuspended --> |No| NoBlock["Return null"]
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Moderation Summary Generation
- Purpose: Provide transparent summaries for automated moderation decisions.
- Implementation:
  - Generates moderationSummary when thresholds trigger suspension or ban.
  - Includes strike counts and timestamps for auditability.
- Transparency: Summaries inform users of why enforcement occurred and guide appeals.

```mermaid
flowchart TD
Entry(["Apply Thresholds"]) --> DistinctGE{"Distinct identity reports >= threshold?"}
DistinctGE --> |Yes| Action{"Which threshold?"}
Action --> |>= ban| SetBan["Set status 'banned', summary, bannedAt, strike >= 2"]
Action --> |>= suspend| SetSuspend["Set status 'verification_suspended', summary, verificationSuspendedAt, strike >= 1"]
DistinctGE --> |No| Clear["No action"]
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Compliance Reporting Capabilities
- Audit trail maintenance:
  - Local store persists users, profiles, reports, orders, payments, and verification sessions.
  - Caching and atomic write queues ensure consistency.
- Moderation action logging:
  - Report API logs incoming reports and outcomes to console with metadata.
  - Governance state updates include timestamps and moderationSummary for traceability.
- User appeal processes:
  - Privacy and data requests pages define how users can submit access, deletion, correction, and related requests.
  - Abuse and privacy emails are provided for escalation.

```mermaid
sequenceDiagram
participant API as "Report API"
participant Store as "Local Store"
participant Log as "Console Logger"
API->>Store : "Persist report and compute thresholds"
Store-->>API : "Return {action, state, counts}"
API->>Log : "Log receivedAt, reporterUid, targetUid, mode, reason, details, context, action, distinctIdentityReporterCount"
```

**Diagram sources**
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)

**Section sources**
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

### Age Verification Compliance and Legal Integration
- Age requirement: Platform is for 18+; verification sessions are gated by governance state.
- Verification lifecycle:
  - Session creation with secure token and QR code support.
  - Draft upload and finalization with backend identity verification.
  - Completion or failure updates governance and profile state.
- Child safety escalation:
  - Safety and community guidelines emphasize reporting suspected minors and escalation to authorities where required.

```mermaid
sequenceDiagram
participant U as "User"
participant API as "Verification Session API"
participant Store as "Governance Store"
participant Verify as "Verification Engine"
U->>API : "POST /api/verification/session"
API->>Store : "createVerificationSession(...)"
Store-->>API : "session with token"
API-->>U : "Secure link and optional QR code"
U->>Verify : "Submit photo + video"
Verify-->>API : "Result {success, confidence, method}"
alt Success
API->>Store : "completeVerificationSession(...)"
Store-->>API : "Updated profile and session"
API-->>U : "Success with avatar"
else Failure
API->>Store : "failVerificationSession(...)"
Store-->>API : "Failed session"
API-->>U : "Failure with reason"
end
```

**Diagram sources**
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)

**Section sources**
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [page.tsx](file://meetzo/src/app/community-guidelines/page.tsx)

### Appeal Workflow and Escalation Paths
- Appeals via privacy/data requests:
  - Users can submit access, deletion, correction, and related requests through privacy channels.
  - Guidance includes verification steps, response timing, and when requests may be limited.
- Escalation for serious violations:
  - Safety and terms pages indicate escalation to emergency responders, legal authorities, or other appropriate parties for urgent safety, child safety, or credible violence risks.
- Email contacts:
  - Abuse and privacy emails are provided for urgent and non-urgent matters respectively.

```mermaid
flowchart TD
Start(["User submits request"]) --> Type{"Type of request?"}
Type --> |Access/Deletion/Correction| Privacy["Email privacy@meetzo.online"]
Type --> |Urgent safety/concern| Abuse["Email abuse@meetzo.online"]
Privacy --> Verify["Verification and response per policy"]
Abuse --> Escalate["Escalation as needed"]
```

**Diagram sources**
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

### Data Retention Policies and Anonymization
- Retention approach:
  - Keep information only as long as reasonably necessary for operations, safety, fraud prevention, legal compliance, or troubleshooting.
  - Retain smaller sets longer where necessary for repeat abuse investigations, legal claims, or documenting safety decisions.
- Anonymization and minimization:
  - Privacy policy emphasizes minimal data collection, no intentional long-term storage of live chat transcripts or recordings, and deletion of verification drafts after review.
- Regional alignment:
  - Privacy policy aligns with GDPR/UK GDPR and California privacy rights expectations, including access, deletion, correction, and opt-out where applicable.

**Section sources**
- [page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [page.tsx](file://meetzo/src/app/trust-center/page.tsx)

### Guidelines for Regional Compliance and Due Process
- Legal foundation:
  - Terms define acceptable use, moderation, and reporting escalation.
  - Community guidelines and safety center communicate expectations and safety practices.
- Due process and transparency:
  - Moderation summaries and audit logs support transparency.
  - Appeals and data requests processes provide avenues for users to challenge or obtain data.
- Age and child safety:
  - Strict 18+ policy and explicit escalation pathways for suspected minors and child exploitation.

**Section sources**
- [page.tsx](file://meetzo/src/app/terms/page.tsx)
- [page.tsx](file://meetzo/src/app/community-guidelines/page.tsx)
- [page.tsx](file://meetzo/src/app/safety/page.tsx)
- [page.tsx](file://meetzo/src/app/trust-center/page.tsx)

## Dependency Analysis
The governance utilities are central, consumed by the store and APIs. The UI depends on governance state to gate premium reporting and display moderation summaries.

```mermaid
graph LR
Gov["meetzo-governance.mjs"] --> Store["meetzo-store.mjs"]
Store --> ReportAPI["/api/report/route.ts"]
Store --> VerifSessionAPI["/api/verification/session/route.ts"]
Store --> VerifDraftAPI["/api/verification/draft/route.ts"]
Store --> VerifFinalizeAPI["/api/verification/finalize/route.ts"]
Store --> VerifSubmitAPI["/api/verification/submit/route.ts"]
ReportUI["report-dialog.tsx"] --> ReportAPI
Policies["Legal & Policy Pages"] --> ReportAPI
Site["site.ts"] --> ReportAPI
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

## Performance Considerations
- Local store caching reduces disk I/O for frequent reads.
- Write queue serializes writes to prevent corruption and ensure consistency.
- Moderation thresholds minimize repeated computation by focusing on distinct identity reporters.
- Console logging for moderation actions is lightweight and suitable for audit trails.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Report submission errors:
  - Validate payload and permissions; ensure reporter has active premium access and distinct identity-sensitive reason.
  - Review console logs for moderation action outcomes.
- Verification session problems:
  - Confirm session status is pending and token matches.
  - Ensure both photo and video are provided for finalization.
- Governance state inconsistencies:
  - Normalize governance state before applying thresholds or displaying block messages.
- Appeals and data requests:
  - Follow verification steps and include sufficient context for privacy/data requests.
  - Use appropriate email channels for urgency.

**Section sources**
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [page.tsx](file://meetzo/src/app/data-requests/page.tsx)

## Conclusion
The governance and compliance system integrates moderation thresholds, user-facing notifications, audit logging, and verification workflows with legal policy pages and data request processes. It supports transparency, due process, and regional compliance while minimizing data retention and emphasizing user safety and privacy.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices
- Email contacts for compliance:
  - Abuse: abuse@meetzo.online
  - Privacy: privacy@meetzo.online
  - Support: support@meetzo.online

**Section sources**
- [site.ts](file://meetzo/src/lib/site.ts)