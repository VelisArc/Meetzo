# Reporting System & Categories

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [report route.ts](file://meetzo/src/app/api/report/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [verification session route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [verification submit route.ts](file://meetzo/src/app/api/verification/submit/route.ts)
- [verification finalize route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [verification draft route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [verification-engine.ts](file://meetzo/src/lib/server/verification-engine.ts)
- [verification-draft-store.ts](file://meetzo/src/lib/server/verification-draft-store.ts)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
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
This document explains the reporting system architecture and category management for the platform. It covers:
- Standard and premium reporting categories
- How premium users gain access to additional reporting categories
- The report submission API, including validation, authentication gating, and moderation queue integration
- The report categorization logic that triggers governance actions based on report type and severity
- The end-to-end workflow from submission to moderation review and automated threshold evaluation
- Examples of report handling scenarios and integration with the identity verification system

## Project Structure
The reporting system spans frontend UI, backend API routes, and shared governance/store modules. Key areas:
- Frontend: Report dialog component renders category lists and submits reports
- Backend: API route validates inputs, enforces access control, records reports, and integrates with governance thresholds
- Governance: Defines categories, thresholds, and state transitions
- Store: Persists reports and governances, applies thresholds, and updates user profiles accordingly
- Verification: Provides identity verification context for identity-sensitive reports

```mermaid
graph TB
subgraph "Frontend"
RD["ReportDialog<br/>report-dialog.tsx"]
end
subgraph "Backend API"
RR["Report Route<br/>report/route.ts"]
VS["Verification Session<br/>verification/session/route.ts"]
VSUB["Verification Submit<br/>verification/submit/route.ts"]
VF["Verification Finalize<br/>verification/finalize/route.ts"]
VD["Verification Draft<br/>verification/draft/route.ts"]
end
subgraph "Shared Modules"
MG["Governance<br/>meetzo-governance.mjs"]
MS["Store<br/>meetzo-store.mjs"]
VE["Verification Engine<br/>verification-engine.ts"]
VDS["Draft Store<br/>verification-draft-store.ts"]
end
RD --> RR
RR --> MS
MS --> MG
VSUB --> VE
VF --> VE
VD --> VDS
VS --> MS
```

**Diagram sources**
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [report route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [verification session route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [verification submit route.ts:1-114](file://meetzo/src/app/api/verification/submit/route.ts#L1-L114)
- [verification finalize route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [verification draft route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [verification-engine.ts:1-365](file://meetzo/src/lib/server/verification-engine.ts#L1-L365)
- [verification-draft-store.ts:1-116](file://meetzo/src/lib/server/verification-draft-store.ts#L1-L116)

**Section sources**
- [README.md:1-113](file://meetzo/README.md#L1-L113)

## Core Components
- Reporting categories:
  - Standard reasons: harassment, hate speech, sexual content, spam, suspected underage users, other violations
  - Premium reasons: wrong gender claim, identity mismatch after verification, repeated deceptive behavior
  - Combined list: allPremiumReportReasons includes both standard and premium reasons
- Premium access:
  - Premium users gain access to additional reporting categories via governance state flags
- Moderation thresholds:
  - Thresholds define when identity-related reports trigger suspension or bans
- Store and governance:
  - Store persists reports and governances, applies thresholds, and updates user profiles
  - Governance defines category sets, thresholds, and state normalization

**Section sources**
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

## Architecture Overview
The reporting system integrates:
- Frontend UI that presents category choices and collects extra context
- Backend API that validates inputs, enforces premium access, and records reports
- Store that aggregates reports and applies governance thresholds
- Verification system that provides identity context for identity-sensitive reports

```mermaid
sequenceDiagram
participant U as "User"
participant UI as "ReportDialog"
participant API as "Report Route"
participant Store as "Store.recordPremiumReport"
participant Gov as "Governance.applyModerationThresholds"
participant Prof as "Profile Patch"
U->>UI : "Open report dialog"
UI->>UI : "Render categories (allPremiumReportReasons)"
UI->>API : "POST /api/report {mode, reason, reporterUid, targetUid, details, context}"
API->>API : "Validate payload and allowed modes/reasons"
API->>API : "Check reporter access (canUseSpecialReports)"
API->>Store : "recordPremiumReport(...)"
Store->>Store : "Persist report and compute distinct identity reporters"
Store->>Gov : "applyModerationThresholds(previousState, uniqueIdentityReporterCount)"
Gov-->>Store : "{action, nextState}"
Store->>Prof : "Update profile verification status if action requires"
Store-->>API : "{action, totalDistinctReporters, distinctIdentityReporterCount, state}"
API-->>UI : "Response with action and counts"
UI-->>U : "Show feedback and close dialog"
```

**Diagram sources**
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)
- [report route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Detailed Component Analysis

### Reporting Categories and Access Control
- StandardReportReasons: Harassment or threats, Hate speech or abusive slurs, Sexual content or nudity, Spam, scams, or impersonation, Suspected underage user, Other rule violation
- PremiumReportReasons: Wrong gender claim, Identity mismatch after verification, Repeated deceptive behavior
- allPremiumReportReasons: Combination of standard and premium reasons
- Premium access: Users must have canUseSpecialReports enabled (active premium subscription and clear moderation status) to submit premium reports

```mermaid
flowchart TD
Start(["Load Categories"]) --> Build["Build allPremiumReportReasons"]
Build --> Filter{"Is reason premium?"}
Filter --> |Yes| Premium["Premium identity review signal"]
Filter --> |No| Standard["Standard safety moderation signal"]
Premium --> Access["Access controlled by governance state"]
Standard --> Access
Access --> Submit["Submit report"]
```

**Diagram sources**
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [report-dialog.tsx:124-146](file://meetzo/src/components/report-dialog.tsx#L124-L146)

**Section sources**
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [report-dialog.tsx:124-146](file://meetzo/src/components/report-dialog.tsx#L124-L146)

### Report Submission API
- Request validation:
  - Enforces allowed modes ("text", "video")
  - Enforces allowed reasons from allPremiumReportReasons
  - Requires reporterUid and targetUid
  - Trims and limits details and context lengths
- Authentication and access control:
  - Fetches reporter governance patch and checks canUseSpecialReports
  - Returns 403 if not eligible
- Persistence and moderation integration:
  - Calls recordPremiumReport to persist and evaluate thresholds
  - Logs structured info for observability
  - Returns action outcome and counts

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Report Route"
participant S as "Store"
participant G as "Governance"
C->>R : "POST /api/report"
R->>R : "Validate mode, reason, UIDs, trim details/context"
R->>S : "getUserGovernancePatch(reporterUid)"
S-->>R : "Governance patch"
R->>R : "Check canUseSpecialReports"
alt Not eligible
R-->>C : "403 Premium members only"
else Eligible
R->>S : "recordPremiumReport(...)"
S->>G : "applyModerationThresholds(...)"
G-->>S : "{action, nextState}"
S-->>R : "{action, counts, state}"
R-->>C : "200 with action and counts"
end
```

**Diagram sources**
- [report route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [report route.ts:6-25](file://meetzo/src/app/api/report/route.ts#L6-L25)
- [report route.ts:27-36](file://meetzo/src/app/api/report/route.ts#L27-L36)
- [report route.ts:40-56](file://meetzo/src/app/api/report/route.ts#L40-L56)
- [report route.ts:73-86](file://meetzo/src/app/api/report/route.ts#L73-L86)

### Report Categorization and Moderation Thresholds
- Identity-sensitive reasons:
  - isIdentitySensitiveReason identifies premiumReportReasons
- Threshold evaluation:
  - applyModerationThresholds computes action based on distinct identity reporter count
  - Actions: none, verification_suspended, account_banned
  - Updates moderation status, timestamps, and strike counts
- Profile updates:
  - When action triggers suspension/ban, profile verification status is reset

```mermaid
flowchart TD
A["Record report"] --> B["Collect identity-sensitive reasons"]
B --> C["Count distinct identity reporters"]
C --> D{"Distinct count >= ban threshold?"}
D --> |Yes| E["Action: account_banned<br/>Set moderation status to banned<br/>Set bannedAt and verificationSuspendedAt"]
D --> |No| F{"Distinct count >= suspend threshold?"}
F --> |Yes| G["Action: verification_suspended<br/>Set moderation status to verification_suspended<br/>Set verificationSuspendedAt"]
F --> |No| H["Action: none"]
E --> I["Update profile verification status"]
G --> I
H --> I
```

**Diagram sources**
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs:634-655](file://meetzo/src/shared/meetzo-store.mjs#L634-L655)

**Section sources**
- [meetzo-governance.mjs:90-92](file://meetzo/src/shared/meetzo-governance.mjs#L90-L92)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs:634-655](file://meetzo/src/shared/meetzo-store.mjs#L634-L655)

### Frontend Report Dialog
- Renders allPremiumReportReasons
- Highlights premium identity signals
- Validates premium eligibility before submission
- Submits to /api/report with mode, reason, reporterUid, targetUid, details, context

```mermaid
sequenceDiagram
participant U as "User"
participant D as "ReportDialog"
participant API as "/api/report"
U->>D : "Open dialog"
D->>D : "Load categories and set defaults"
U->>D : "Select reason and add details"
D->>D : "Validate isPremium, reporterUid, targetUid"
D->>API : "POST with report payload"
API-->>D : "Success or error"
D-->>U : "Close on success"
```

**Diagram sources**
- [report-dialog.tsx:19-86](file://meetzo/src/components/report-dialog.tsx#L19-L86)

**Section sources**
- [report-dialog.tsx:29-43](file://meetzo/src/components/report-dialog.tsx#L29-L43)
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)

### Identity Verification Integration
- Verification lifecycle:
  - Create session: POST /api/verification/session
  - Upload drafts: POST /api/verification/draft (photo/video)
  - Submit verification: POST /api/verification/submit
  - Finalize verification: POST /api/verification/finalize
- Identity-sensitive reports:
  - When identity-related reports reach thresholds, moderation actions are applied
  - Profile verification status is reset to reflect moderation outcomes

```mermaid
sequenceDiagram
participant U as "User"
participant VS as "Verification Session"
participant VD as "Verification Draft"
participant VSUB as "Verification Submit/Finalize"
participant Store as "Store"
participant Gov as "Governance"
U->>VS : "Create session"
VS-->>U : "Secure link/token"
U->>VD : "Upload photo/video"
VD-->>U : "Draft status"
U->>VSUB : "Submit/Finalize"
VSUB-->>U : "Session result"
Store->>Gov : "Apply thresholds on identity-sensitive reports"
Gov-->>Store : "Updated governance state"
```

**Diagram sources**
- [verification session route.ts:36-107](file://meetzo/src/app/api/verification/session/route.ts#L36-L107)
- [verification draft route.ts:44-76](file://meetzo/src/app/api/verification/draft/route.ts#L44-L76)
- [verification submit route.ts:20-113](file://meetzo/src/app/api/verification/submit/route.ts#L20-L113)
- [verification finalize route.ts:20-113](file://meetzo/src/app/api/verification/finalize/route.ts#L20-L113)
- [meetzo-store.mjs:634-655](file://meetzo/src/shared/meetzo-store.mjs#L634-L655)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [verification session route.ts:52-64](file://meetzo/src/app/api/verification/session/route.ts#L52-L64)
- [verification submit route.ts:62-97](file://meetzo/src/app/api/verification/submit/route.ts#L62-L97)
- [verification finalize route.ts:54-96](file://meetzo/src/app/api/verification/finalize/route.ts#L54-L96)
- [meetzo-store.mjs:634-655](file://meetzo/src/shared/meetzo-store.mjs#L634-L655)

## Dependency Analysis
- Report route depends on:
  - allPremiumReportReasons for allowed reasons
  - getUserGovernancePatch for access control
  - recordPremiumReport for persistence and threshold evaluation
- Store depends on:
  - isIdentitySensitiveReason to identify identity-sensitive reports
  - applyModerationThresholds to compute actions
  - normalizeGovernanceState for state normalization
- Governance defines:
  - Category sets and thresholds
  - State normalization and access flags

```mermaid
graph LR
RR["Report Route"] --> AR["allPremiumReportReasons"]
RR --> GP["getUserGovernancePatch"]
RR --> RP["recordPremiumReport"]
RP --> IS["isIdentitySensitiveReason"]
RP --> TH["applyModerationThresholds"]
RP --> NG["normalizeGovernanceState"]
IS --> PR["premiumReportReasons"]
TH --> MT["moderationThresholds"]
```

**Diagram sources**
- [report route.ts:3-7](file://meetzo/src/app/api/report/route.ts#L3-L7)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)

**Section sources**
- [report route.ts:3-7](file://meetzo/src/app/api/report/route.ts#L3-L7)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)

## Performance Considerations
- Store operations are serialized via a write queue to prevent race conditions
- Store caching reduces disk reads within a short TTL window
- Verification engine uses temporary directories and cleans up after processing
- Moderation thresholds minimize unnecessary profile writes by batching evaluations

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Unsupported report type:
  - Ensure mode is "text" or "video" and reason is in allPremiumReportReasons
  - Verify reporterUid and targetUid are present and non-empty
- Premium access denied:
  - Confirm reporter has canUseSpecialReports enabled (active premium subscription and clear moderation status)
- Report storage errors:
  - Check for invalid payloads and ensure details/context length limits are respected
- Moderation action feedback:
  - Review response action and counts to understand whether suspension or ban was triggered

**Section sources**
- [report route.ts:23-25](file://meetzo/src/app/api/report/route.ts#L23-L25)
- [report route.ts:29-36](file://meetzo/src/app/api/report/route.ts#L29-L36)
- [report route.ts:49-56](file://meetzo/src/app/api/report/route.ts#L49-L56)

## Conclusion
The reporting system combines a clear category taxonomy with robust access control and automated moderation thresholds. Premium users gain access to additional identity-sensitive categories, and the system applies thresholds to determine governance actions. The integration with the verification system ensures that identity-related reports are handled consistently with verification outcomes, maintaining platform safety and integrity.