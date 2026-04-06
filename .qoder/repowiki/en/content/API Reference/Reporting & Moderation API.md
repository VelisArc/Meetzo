# Reporting & Moderation API

<cite>
**Referenced Files in This Document**
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [text-chat-page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [video-chat-page.tsx](file://meetzo/src/app/chat/video/page.tsx)
- [community-guidelines.tsx](file://meetzo/src/app/community-guidelines/page.tsx)
- [profile-types.ts](file://meetzo/src/types/profile.ts)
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
This document describes Meetzo’s user reporting and moderation system API, focusing on the POST /api/report endpoint. It explains report submission, supported report reasons, moderation thresholds, governance integration, and the moderation workflow triggered by premium member reports. It also covers request/response schemas, security considerations, and integration patterns with the user governance system.

## Project Structure
The reporting API is implemented as a Next.js App Router API route backed by a local governance and store module. The frontend integrates the reporting UI into chat experiences and validates access permissions before allowing submissions.

```mermaid
graph TB
Client["Client App<br/>ReportDialog"] --> API["/api/report<br/>route.ts"]
API --> Store["recordPremiumReport()<br/>meetzo-store.mjs"]
Store --> Governance["applyModerationThresholds()<br/>meetzo-governance.mjs"]
Store --> FS[".meetzo-governance.json<br/>persisted store"]
ChatText["Chat Text Page<br/>text-chat-page.tsx"] --> Client
ChatVideo["Chat Video Page<br/>video-chat-page.tsx"] --> Client
```

**Diagram sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [text-chat-page.tsx:485-494](file://meetzo/src/app/chat/text/page.tsx#L485-L494)
- [video-chat-page.tsx:565-573](file://meetzo/src/app/chat/video/page.tsx#L565-L573)

**Section sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [text-chat-page.tsx:485-494](file://meetzo/src/app/chat/text/page.tsx#L485-L494)
- [video-chat-page.tsx:565-573](file://meetzo/src/app/chat/video/page.tsx#L565-L573)

## Core Components
- POST /api/report: Validates inputs, checks premium access, records the report, applies moderation thresholds, and returns a review summary.
- Governance module: Defines report reasons, thresholds, and moderation actions.
- Store module: Persists reports and governances, computes moderation outcomes, and updates user profiles accordingly.
- Frontend integration: ReportDialog renders the reporting UI and submits to /api/report.

Key responsibilities:
- Validate report payload and access eligibility.
- Enforce identity-sensitive reason thresholds.
- Track distinct reporters and enforce moderation actions.
- Return actionable feedback to clients.

**Section sources**
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-governance.mjs:39-59](file://meetzo/src/shared/meetzo-governance.mjs#L39-L59)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

## Architecture Overview
The reporting flow is request-driven and stateless at the API boundary, with persistent state managed locally.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "/api/report"
participant S as "recordPremiumReport()"
participant G as "applyModerationThresholds()"
participant P as "Profile Update"
C->>R : "POST /api/report {mode, reason, reporterUid, targetUid, details, context}"
R->>R : "Validate inputs and access"
R->>S : "recordPremiumReport(...)"
S->>S : "Persist report"
S->>G : "Compute thresholds on distinct identity-sensitive reporters"
G-->>S : "{action, nextState}"
S->>P : "Update profile verification status if action warrants"
S-->>R : "{action, distinctIdentityReporterCount, totalDistinctReporters, state}"
R-->>C : "JSON {ok, message, review}"
```

**Diagram sources**
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Detailed Component Analysis

### POST /api/report Endpoint
Purpose:
- Accepts a report from a premium member against a target user.
- Validates inputs and access.
- Records the report and evaluates moderation thresholds.
- Returns a concise message and review summary.

Request schema:
- mode: "text" | "video"
- reason: one of the supported reasons
- reporterUid: string (non-empty)
- targetUid: string (non-empty)
- details: string (trimmed, max length enforced)
- context: string (trimmed, max length enforced)

Response schema:
- ok: boolean
- message: string (human-readable outcome)
- review: object
  - action: "none" | "verification_suspended" | "account_banned"
  - distinctIdentityReporterCount: number
  - totalDistinctReporters: number

Behavior highlights:
- Access control: only users with active premium access can submit reports.
- Identity-sensitive reasons: only certain reasons increase moderation thresholds.
- Moderation actions: thresholds trigger suspension or ban depending on distinct reporter counts.

Common outcomes:
- "Report received. Multiple premium-member reports are required before identity enforcement changes."
- "Report submitted. That identity verification is now suspended pending review."
- "Report submitted. Repeated identity-related feedback has now closed that account."

**Section sources**
- [route.ts:16-25](file://meetzo/src/app/api/report/route.ts#L16-L25)
- [route.ts:27-36](file://meetzo/src/app/api/report/route.ts#L27-L36)
- [route.ts:40-56](file://meetzo/src/app/api/report/route.ts#L40-L56)
- [route.ts:73-86](file://meetzo/src/app/api/report/route.ts#L73-L86)

### Report Reasons and Moderation Thresholds
Supported reasons:
- Standard reasons (non-identity-sensitive): harassment, hate speech, sexual content, spam, suspected underage, other rule violation.
- Premium reasons (identity-sensitive): wrong gender claim, identity mismatch after verification, repeated deceptive behavior.

Thresholds:
- suspendDistinctReports: 3
- banDistinctReports: 5

Only identity-sensitive reasons contribute to distinct reporter counts for moderation thresholds.

**Section sources**
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs:90-92](file://meetzo/src/shared/meetzo-governance.mjs#L90-L92)

### Moderation Workflow Integration
The store module:
- Persists each report keyed by target user and reporter.
- Computes distinct identity-sensitive reporters.
- Applies thresholds to derive moderation action and next state.
- Updates user profile verification status when warranted.

Outcomes:
- action: "none" | "verification_suspended" | "account_banned"
- nextState: normalized governance state reflecting moderation decisions
- Profile update: verification cleared and notes set when suspension/ban occurs

**Section sources**
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Frontend Integration and User Experience
The ReportDialog:
- Presents available reasons and allows adding extra context.
- Requires premium access and active verified match to enable submission.
- Submits to /api/report and handles errors gracefully.

Integration in chat:
- Text and video chat pages embed ReportDialog and pass context/mode.
- On successful submission, the UI transitions to a new match or refreshes state.

**Section sources**
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)
- [text-chat-page.tsx:485-494](file://meetzo/src/app/chat/text/page.tsx#L485-L494)
- [video-chat-page.tsx:565-573](file://meetzo/src/app/chat/video/page.tsx#L565-L573)

### Request Validation and Security
Validation performed by the API:
- Ensures JSON payload and object shape.
- Validates mode and reason against allowed sets.
- Trims and caps lengths for details and context.
- Rejects self-reports and missing identifiers.
- Checks premium access eligibility before recording.

Security considerations:
- Access gating prevents non-premium users from submitting reports.
- Self-reporting is rejected to prevent abuse.
- Inputs are sanitized and truncated to limit data growth.

**Section sources**
- [route.ts:10-25](file://meetzo/src/app/api/report/route.ts#L10-L25)
- [route.ts:27-36](file://meetzo/src/app/api/report/route.ts#L27-L36)
- [meetzo-store.mjs:612-618](file://meetzo/src/shared/meetzo-store.mjs#L612-L618)

### Data Models and Governance State
Governance state fields used by moderation:
- moderationStatus: "clear" | "verification_suspended" | "banned"
- verificationSuspendedAt, bannedAt: timestamps
- identityReportCount, identityStrikeCount: counters
- canUseSpecialReports: access flag for premium reporting

Profile fields affected by moderation:
- isVerified, verificationStatus, verificationNote
- verificationPhotoPath, verificationVideoPath, verificationVideoUrl

**Section sources**
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)
- [meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)
- [profile-types.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

## Architecture Overview

```mermaid
classDiagram
class ReportAPI {
+POST /api/report
-validateInputs()
-checkPremiumAccess()
-recordReport()
}
class StoreModule {
+recordPremiumReport()
+getUserGovernanceState()
+mergeUserProfilePatch()
}
class GovernanceModule {
+allPremiumReportReasons
+moderationThresholds
+applyModerationThresholds()
+normalizeGovernanceState()
}
ReportAPI --> StoreModule : "uses"
StoreModule --> GovernanceModule : "uses"
```

**Diagram sources**
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:39-59](file://meetzo/src/shared/meetzo-governance.mjs#L39-L59)

## Detailed Component Analysis

### POST /api/report Flow
```mermaid
flowchart TD
Start(["Request Received"]) --> Parse["Parse JSON body"]
Parse --> Valid{"Valid JSON object?"}
Valid --> |No| Err400["Return 400 Invalid payload"]
Valid --> |Yes| Extract["Extract mode, reason, UIDs, details, context"]
Extract --> Validate["Validate mode/reason and UIDs"]
Validate --> Allowed{"Allowed mode/reason and UIDs?"}
Allowed --> |No| Err400B["Return 400 Unsupported report type"]
Allowed --> |Yes| Access["Check premium access for reporter"]
Access --> CanReport{"Can submit reports?"}
CanReport --> |No| Err403["Return 403 Premium access required"]
CanReport --> |Yes| Record["recordPremiumReport(...)"]
Record --> Result{"Success?"}
Result --> |No| Err400C["Return 400 Error message"]
Result --> |Yes| BuildResp["Build response with review summary"]
BuildResp --> Log["Log structured info"]
Log --> Done(["Return 200 JSON"])
```

**Diagram sources**
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)

### Moderation Thresholds and Actions
```mermaid
flowchart TD
Enter(["Distinct identity-sensitive reporters"]) --> Check3{">= 5?"}
Check3 --> |Yes| Ban["Action: account_banned<br/>Set moderationStatus=banned<br/>Clear verification"]
Check3 --> |No| Check2{">= 3?"}
Check2 --> |Yes| Suspend["Action: verification_suspended<br/>Set moderationStatus=verification_suspended<br/>Clear verification"]
Check2 --> |No| None["Action: none"]
Ban --> Exit(["Return next state"])
Suspend --> Exit
None --> Exit
```

**Diagram sources**
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Frontend ReportDialog Integration
```mermaid
sequenceDiagram
participant U as "User"
participant D as "ReportDialog"
participant A as "/api/report"
participant S as "Store"
U->>D : "Open dialog"
D->>D : "Render reasons and context field"
U->>D : "Select reason and enter details"
D->>A : "POST {mode, reason, reporterUid, targetUid, details, context}"
A->>S : "recordPremiumReport(...)"
S-->>A : "{action, counts, state}"
A-->>D : "{ok, message, review}"
D-->>U : "Show success and close"
```

**Diagram sources**
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)
- [route.ts:57-86](file://meetzo/src/app/api/report/route.ts#L57-L86)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

## Dependency Analysis
- route.ts depends on:
  - allPremiumReportReasons for allowed reasons
  - getUserGovernancePatch and recordPremiumReport for access and persistence
- recordPremiumReport depends on:
  - isIdentitySensitiveReason to compute thresholds
  - applyModerationThresholds to derive actions
  - normalizeGovernanceState and toPublicGovernancePatch for state normalization
- Frontend pages depend on:
  - ReportDialog for UI and submission
  - Active match context and premium access flags

Potential circular dependencies:
- None observed among the reported files.

External dependencies:
- Local filesystem-backed store persists governance state.

**Section sources**
- [route.ts:3-4](file://meetzo/src/app/api/report/route.ts#L3-L4)
- [meetzo-store.mjs:6-12](file://meetzo/src/shared/meetzo-store.mjs#L6-L12)
- [text-chat-page.tsx:485-494](file://meetzo/src/app/chat/text/page.tsx#L485-L494)
- [video-chat-page.tsx:565-573](file://meetzo/src/app/chat/video/page.tsx#L565-L573)

## Performance Considerations
- Input sanitization and truncation reduce storage overhead.
- Local store caching minimizes disk reads/writes.
- Moderation computation is O(n) over reports per target, with small constant factors.
- Recommendations:
  - Monitor distinct reporter counts and consider indexing targets for frequent queries.
  - Rate-limit submissions per reporter to mitigate abuse.
  - Consider asynchronous moderation processing for heavy loads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 400 Invalid report payload: Ensure JSON body is present and well-formed.
- 400 Unsupported report type: Verify mode and reason are allowed and UIDs are non-empty.
- 403 Premium access required: Confirm the reporter has active premium access and moderation status is clear.
- 400 Unable to store this report right now: Inspect server logs for underlying store errors.
- No moderation action despite multiple reports: Only identity-sensitive reasons count toward thresholds.

Operational tips:
- Review logged entries for structured report metadata.
- Confirm thresholds align with intended moderation behavior.
- Validate that profile verification is cleared when suspension/ban actions occur.

**Section sources**
- [route.ts:12-14](file://meetzo/src/app/api/report/route.ts#L12-L14)
- [route.ts:23-25](file://meetzo/src/app/api/report/route.ts#L23-L25)
- [route.ts:29-35](file://meetzo/src/app/api/report/route.ts#L29-L35)
- [route.ts:49-55](file://meetzo/src/app/api/report/route.ts#L49-L55)
- [meetzo-store.mjs:643-655](file://meetzo/src/shared/meetzo-store.mjs#L643-L655)

## Conclusion
The reporting and moderation system centers on a simple, validated API endpoint that enforces premium access, tracks identity-sensitive reports, and applies configurable thresholds to moderate user accounts. The frontend integrates reporting directly into chat experiences, while the backend maintains a local governance store to persist state and drive moderation actions.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Definition: POST /api/report
- Method: POST
- Path: /api/report
- Content-Type: application/json
- Request body fields:
  - mode: "text" | "video"
  - reason: string (one of allowed reasons)
  - reporterUid: string (non-empty)
  - targetUid: string (non-empty)
  - details: string (optional, trimmed, max length enforced)
  - context: string (optional, trimmed, max length enforced)
- Responses:
  - 200 OK: { ok: true, message: string, review: { action, distinctIdentityReporterCount, totalDistinctReporters } }
  - 400 Bad Request: { error: string }
  - 403 Forbidden: { error: string }

**Section sources**
- [route.ts:16-21](file://meetzo/src/app/api/report/route.ts#L16-L21)
- [route.ts:73-86](file://meetzo/src/app/api/report/route.ts#L73-L86)

### Report Categories and Severity Indicators
- Standard reasons (non-identity-sensitive):
  - Harassment or threats
  - Hate speech or abusive slurs
  - Sexual content or nudity
  - Spam, scams, or impersonation
  - Suspected underage user
  - Other rule violation
- Premium reasons (identity-sensitive):
  - Wrong gender claim
  - Identity mismatch after verification
  - Repeated deceptive behavior

Severity and enforcement:
- Identity-sensitive reasons increase moderation thresholds.
- Non-identity-sensitive reasons inform standard safety moderation signals.

**Section sources**
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [meetzo-governance.mjs:90-92](file://meetzo/src/shared/meetzo-governance.mjs#L90-L92)

### Moderation Thresholds and Outcomes
- Thresholds:
  - suspendDistinctReports: 3
  - banDistinctReports: 5
- Outcomes:
  - "none": no moderation action
  - "verification_suspended": verification temporarily suspended
  - "account_banned": account banned and verification cleared

**Section sources**
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Example Workflows
- Normal reporting flow:
  - User selects reason and enters details in ReportDialog.
  - Client posts to /api/report.
  - Server validates and records the report.
  - Threshold evaluation determines action and response message.
- Escalation flow:
  - Multiple premium members submit identity-sensitive reasons against the same target.
  - Distinct reporter count reaches threshold, triggering suspension or ban.
  - Profile verification is cleared and moderation summary recorded.

**Section sources**
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)
- [route.ts:57-86](file://meetzo/src/app/api/report/route.ts#L57-L86)
- [meetzo-store.mjs:633-665](file://meetzo/src/shared/meetzo-store.mjs#L633-L665)

### Security and Privacy Considerations
- Access control: only premium members with active access can submit reports.
- Abuse prevention: self-reporting is rejected; false or abusive reporting may lead to moderation action.
- Data handling: inputs are trimmed and truncated; moderation summaries are persisted with governance state.
- Privacy: moderation actions update verification status and notes; ensure logs do not expose sensitive user data.

**Section sources**
- [route.ts:27-36](file://meetzo/src/app/api/report/route.ts#L27-L36)
- [route.ts:612-618](file://meetzo/src/shared/meetzo-store.mjs#L612-L618)
- [community-guidelines.tsx:67-78](file://meetzo/src/app/community-guidelines/page.tsx#L67-L78)