# Moderation Thresholds & Automated Actions

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [report route.ts](file://meetzo/src/app/api/report/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [profile.ts](file://meetzo/src/types/profile.ts)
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
This document explains the moderation thresholds and automated action system for identity-related violations. It covers:
- Threshold configuration for identity moderation
- Automated moderation workflow triggered by premium member reports
- Implementation of the applyModerationThresholds function including state mutation, timestamps, and moderation summary generation
- Practical scenarios such as repeated identity mismatch reports leading to progressive penalties
- Distinction between verification suspension (temporary) and permanent banning
- Identity strike counting and escalation
- Guidelines for adjusting thresholds based on platform metrics and community feedback

## Project Structure
The moderation system spans governance utilities, storage/state management, and the report API:
- Governance constants and state normalization live in meetzo-governance.mjs
- Report ingestion and moderation decisions live in meetzo-store.mjs
- The report API endpoint validates and forwards reports to the store
- Frontend dialog exposes premium reasons that trigger identity moderation
- Types define the governance and verification state shapes

```mermaid
graph TB
subgraph "Frontend"
RD["report-dialog.tsx"]
end
subgraph "Server"
API["report route.ts"]
STORE["meetzo-store.mjs"]
GOV["meetzo-governance.mjs"]
end
subgraph "Types"
PROF["profile.ts"]
VER["verification.ts"]
end
RD --> API
API --> STORE
STORE --> GOV
STORE --> PROF
STORE --> VER
```

**Diagram sources**
- [report route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [meetzo-governance.mjs:56-232](file://meetzo/src/shared/meetzo-governance.mjs#L56-L232)
- [report-dialog.tsx:53-146](file://meetzo/src/components/report-dialog.tsx#L53-L146)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [report route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [meetzo-governance.mjs:56-232](file://meetzo/src/shared/meetzo-governance.mjs#L56-L232)
- [report-dialog.tsx:53-146](file://meetzo/src/components/report-dialog.tsx#L53-L146)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

## Core Components
- Thresholds: suspendDistinctReports (3) and banDistinctReports (5) define the number of distinct premium reporters whose identity-sensitive reasons trigger actions.
- Identity-sensitive reasons: Wrong gender claim, Identity mismatch after verification, Repeated deceptive behavior.
- applyModerationThresholds: Computes the next governance state based on distinct identity reporter count and sets moderation status, timestamps, and strike count.
- recordPremiumReport: Persists the report, computes distinct identity reporters, applies thresholds, updates user state, and optionally resets verification metadata.

Key state fields:
- moderationStatus: clear, verification_suspended, banned
- verificationSuspendedAt: timestamp when suspension starts
- bannedAt: timestamp when account is banned
- identityReportCount: max of current and new distinct identity reporter count
- identityStrikeCount: cumulative escalation level

**Section sources**
- [meetzo-governance.mjs: moderationThresholds:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs: premiumReportReasons:48-52](file://meetzo/src/shared/meetzo-governance.mjs#L48-L52)
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs: recordPremiumReport:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [profile.ts: governance fields:34-42](file://meetzo/src/types/profile.ts#L34-L42)

## Architecture Overview
The moderation workflow:
1. Frontend submits a report via /api/report with a premium reason.
2. API validates inputs and checks reporter access.
3. Store persists the report, filters identity-sensitive reasons, and counts distinct reporters.
4. applyModerationThresholds evaluates thresholds and returns action and next state.
5. Store updates user governance state and, if applicable, resets verification metadata.

```mermaid
sequenceDiagram
participant UI as "report-dialog.tsx"
participant API as "report route.ts"
participant STORE as "meetzo-store.mjs"
participant GOV as "meetzo-governance.mjs"
UI->>API : POST /api/report {mode, reason, reporterUid, targetUid, details, context}
API->>API : validate inputs and reporter access
API->>STORE : recordPremiumReport(...)
STORE->>STORE : persist report bucket
STORE->>STORE : compute distinct identity reporters
STORE->>GOV : applyModerationThresholds(previousState, distinctIdentityReports)
GOV-->>STORE : {action, nextState}
STORE->>STORE : update users[targetUid] = nextState
alt action is suspension or ban
STORE->>STORE : reset verification metadata for target
end
STORE-->>API : {action, state, distinctIdentityReporterCount, totalDistinctReporters}
API-->>UI : response with action and counts
```

**Diagram sources**
- [report route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Detailed Component Analysis

### Threshold Configuration
- suspendDistinctReports: 3
- banDistinctReports: 5
- Identity-sensitive reasons: Wrong gender claim, Identity mismatch after verification, Repeated deceptive behavior

These constants drive the automated moderation decisions.

**Section sources**
- [meetzo-governance.mjs: moderationThresholds:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)
- [meetzo-governance.mjs: premiumReportReasons:48-52](file://meetzo/src/shared/meetzo-governance.mjs#L48-L52)

### applyModerationThresholds Implementation
Behavior:
- Normalize current governance state
- Compute identityReportCount as the max of current and new distinct identity reporter count
- If distinctIdentityReports >= banDistinctReports:
  - Set moderationStatus to banned
  - Set moderationSummary with a standardized message
  - Set verificationSuspendedAt if unset
  - Set bannedAt to current timestamp
  - Set identityStrikeCount to max of current and 2
- Else if distinctIdentityReports >= suspendDistinctReports:
  - Set moderationStatus to verification_suspended
  - Set moderationSummary with a standardized message
  - Set verificationSuspendedAt if unset
  - Clear bannedAt
  - Set identityStrikeCount to max of current and 1
- Return { action, nextState }

Timestamp management:
- Uses current timestamp for bannedAt and deferred verificationSuspendedAt initialization
- Ensures idempotent timestamp assignment by checking presence before setting

State mutation logic:
- Non-destructive updates via spread and Math.max
- Normalization ensures consistent types and defaults

Moderation summary generation:
- Standardized messages for both suspension and banning actions

```mermaid
flowchart TD
Start(["applyModerationThresholds"]) --> Normalize["Normalize currentState"]
Normalize --> InitNext["Initialize nextState with identityReportCount = max(current, distinct)"]
InitNext --> CheckBan{"distinct >= banDistinctReports?"}
CheckBan --> |Yes| Ban["Set moderationStatus=banned<br/>Set moderationSummary<br/>Set verificationSuspendedAt(now if unset)<br/>Set bannedAt=now<br/>Set identityStrikeCount=max(prev,2)"]
CheckBan --> |No| CheckSuspend{"distinct >= suspendDistinctReports?"}
CheckSuspend --> |Yes| Suspend["Set moderationStatus=verification_suspended<br/>Set moderationSummary<br/>Set verificationSuspendedAt(now if unset)<br/>Clear bannedAt<br/>Set identityStrikeCount=max(prev,1)"]
CheckSuspend --> |No| NoAction["Set action='none'"]
Ban --> Return["Return {action='account_banned', nextState}"]
Suspend --> Return2["Return {action='verification_suspended', nextState}"]
NoAction --> Return3["Return {action='none', nextState}"]
```

**Diagram sources**
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Automated Moderation Workflow
End-to-end flow:
- Frontend dialog allows selecting premium reasons that trigger identity moderation
- API enforces allowed modes and reasons and checks reporter access
- Store persists the report and computes distinct identity reporters
- applyModerationThresholds determines action and next state
- Store updates user governance state and resets verification metadata when suspension/ban occurs
- API responds with action and counts

```mermaid
sequenceDiagram
participant Client as "report-dialog.tsx"
participant API as "report route.ts"
participant Store as "meetzo-store.mjs"
participant Gov as "meetzo-governance.mjs"
Client->>API : Submit report
API->>API : Validate inputs and access
API->>Store : recordPremiumReport(...)
Store->>Store : Persist report
Store->>Store : Count distinct identity reporters
Store->>Gov : applyModerationThresholds(...)
Gov-->>Store : {action, nextState}
Store->>Store : Update users[targetUid]=nextState
alt Suspension/Ban
Store->>Store : Reset verification metadata
end
Store-->>API : Result with counts and state
API-->>Client : Response with action and counts
```

**Diagram sources**
- [report-dialog.tsx:53-146](file://meetzo/src/components/report-dialog.tsx#L53-L146)
- [report route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [report-dialog.tsx:53-146](file://meetzo/src/components/report-dialog.tsx#L53-L146)
- [report route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Practical Moderation Scenarios
- Scenario A: 1–2 distinct identity reporters
  - Action: none
  - State: identityReportCount increases; moderationStatus remains clear
- Scenario B: 3 distinct identity reporters
  - Action: verification_suspended
  - State: moderationStatus becomes verification_suspended; verificationSuspendedAt set; identityStrikeCount set to 1
- Scenario C: 4 distinct identity reporters
  - Action: none (still below ban threshold)
  - State: identityReportCount updated; moderationStatus remains verification_suspended
- Scenario D: 5+ distinct identity reporters
  - Action: account_banned
  - State: moderationStatus becomes banned; bannedAt set; verificationSuspendedAt preserved; identityStrikeCount set to 2

Escalation via identity strike counting:
- Strike 1: verification_suspended
- Strike 2: account_banned
- Subsequent violations increase strike count to 2 (if already banned)

Progressive penalties:
- Suspension is temporary; user can appeal and resume verification
- Banning is permanent; account access is closed

**Section sources**
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs: recordPremiumReport:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)

### Distinction Between Suspension and Banning
- Verification suspension (temporary):
  - moderationStatus: verification_suspended
  - verificationSuspendedAt: set
  - bannedAt: cleared
  - identityStrikeCount: 1
  - Moderation summary indicates suspension pending review
- Account banning (permanent):
  - moderationStatus: banned
  - verificationSuspendedAt: set if unset
  - bannedAt: set
  - identityStrikeCount: 2
  - Moderation summary indicates closure after repeated identity-related reports

Block messaging:
- getModerationBlockMessage returns a user-facing message based on moderationStatus

**Section sources**
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-governance.mjs: getModerationBlockMessage:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)

### Identity Strike Counting Mechanism
- identityStrikeCount tracks escalation severity:
  - Incremented to 1 upon first suspension
  - Incremented to 2 upon first ban
  - Subsequent bans keep strike count at 2
- Used to reflect escalation severity and inform moderation summaries

**Section sources**
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### Data Model for Governance and Verification
```mermaid
erDiagram
USER_PROFILE {
string uid
string email
string fullName
enum verificationStatus
boolean isVerified
string verificationNote
string verificationVideoPath
string verificationVideoUrl
enum moderationStatus
string moderationSummary
string verificationSuspendedAt
string bannedAt
number identityReportCount
number identityStrikeCount
}
VERIFICATION_SESSION {
string id
string uid
enum status
string requestedGender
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
USER_PROFILE ||--o{ VERIFICATION_SESSION : "has sessions"
```

**Diagram sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

## Dependency Analysis
- report route.ts depends on:
  - allPremiumReportReasons for allowed reasons
  - getUserGovernancePatch for access checks
  - recordPremiumReport for persistence and moderation
- meetzo-store.mjs depends on:
  - isIdentitySensitiveReason to filter identity-sensitive reports
  - applyModerationThresholds to compute actions
  - normalizeGovernanceState and toPublicGovernancePatch for state handling
  - mergeUserProfilePatch to reset verification metadata when needed
- meetzo-governance.mjs defines:
  - moderationThresholds
  - premiumReportReasons
  - applyModerationThresholds and normalization helpers

```mermaid
graph LR
API["report route.ts"] --> STORE["meetzo-store.mjs"]
STORE --> GOV["meetzo-governance.mjs"]
STORE --> TYPES["profile.ts"]
STORE --> VER["verification.ts"]
API --> GOV
```

**Diagram sources**
- [report route.ts:3-4](file://meetzo/src/app/api/report/route.ts#L3-L4)
- [meetzo-store.mjs:6-12](file://meetzo/src/shared/meetzo-store.mjs#L6-L12)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)

**Section sources**
- [report route.ts:3-4](file://meetzo/src/app/api/report/route.ts#L3-L4)
- [meetzo-store.mjs:6-12](file://meetzo/src/shared/meetzo-store.mjs#L6-L12)
- [meetzo-governance.mjs:56-59](file://meetzo/src/shared/meetzo-governance.mjs#L56-L59)

## Performance Considerations
- Filtering and counting distinct identity reporters:
  - Filter by reason then map to reporter UIDs, then compute Set size
  - Complexity: O(n) over reported items
- State normalization:
  - Ensures consistent types and defaults; minimal overhead
- Store writes:
  - Batched via withStore and write queue; avoid frequent disk writes

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Reports not triggering actions:
  - Verify reason is in premiumReportReasons
  - Ensure reporter has active premium access (canUseSpecialReports)
  - Confirm distinct identity reporter count meets thresholds
- Incorrect timestamps:
  - bannedAt is set only on ban; verificationSuspendedAt is set on suspension or if unset during ban
- State not updating:
  - Check that normalizeGovernanceState is applied to next state
  - Ensure identityReportCount is updated via Math.max
- Verification reset not applied:
  - Occurs only when action is verification_suspended or account_banned
  - Confirms verification metadata is cleared and moderationSummary is set

**Section sources**
- [meetzo-governance.mjs: applyModerationThresholds:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)
- [meetzo-store.mjs: recordPremiumReport:602-666](file://meetzo/src/shared/meetzo-store.mjs#L602-L666)
- [report route.ts:27-36](file://meetzo/src/app/api/report/route.ts#L27-L36)

## Conclusion
The moderation system enforces identity-related policies through configurable thresholds and automated actions. Suspicion triggers verification suspension; severe or repeated violations lead to permanent banning. The implementation preserves idempotency, manages timestamps carefully, and escalates via identity strike counting. Operators can adjust thresholds based on platform metrics and community feedback to balance safety and fairness.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Threshold Adjustment Guidelines
- Monitor:
  - Rate of suspensions vs bans
  - False positive rate for identity-sensitive reports
  - Community feedback and appeals volume
- Adjust thresholds:
  - Increase thresholds to reduce false positives
  - Decrease thresholds to strengthen enforcement
- Validate:
  - Run A/B experiments with different thresholds
  - Track moderation summary effectiveness and user communication

[No sources needed since this section provides general guidance]