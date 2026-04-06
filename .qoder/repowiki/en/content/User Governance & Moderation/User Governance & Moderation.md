# User Governance & Moderation

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [socket.ts](file://meetzo/src/lib/socket.ts)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/session/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [route.ts](file://meetzo/src/app/api/verification/draft/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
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
This document describes the user governance and moderation system that powers automated moderation and user behavior management. It covers governance architecture, moderation thresholds, user classification levels, feature access controls based on verification status and behavior history, the reporting system (submission, review workflows, and automated triggers), premium feature controls (access restrictions, feature limitations, and revenue-based unlocks), the governance store for state persistence and real-time moderation updates, and audit trail maintenance. It also provides practical moderation scenarios, integration with chat systems for real-time moderation actions, and guidance for balancing automation with human oversight, appeals, and transparency.

## Project Structure
The governance system spans shared libraries, API routes, UI components, and real-time integrations:
- Shared governance and store modules define plans, thresholds, normalization, and persistence.
- API routes expose report submission, verification lifecycle, and account state retrieval.
- UI components integrate reporting and chat experiences with governance state.
- Real-time sockets connect clients to moderation-aware chat flows.

```mermaid
graph TB
subgraph "UI"
Chat["Chat Page<br/>page.tsx"]
ReportDlg["Report Dialog<br/>report-dialog.tsx"]
end
subgraph "API"
ReportAPI["Report API<br/>/api/report/route.ts"]
AccStateAPI["Account State API<br/>/api/account/state/route.ts"]
VerSessionAPI["Verification Session API<br/>/api/verification/session/route.ts"]
VerFinalizeAPI["Verification Finalize API<br/>/api/verification/finalize/route.ts"]
VerDraftAPI["Verification Draft API<br/>/api/verification/draft/route.ts"]
end
subgraph "Shared"
Gov["Governance Library<br/>meetzo-governance.mjs"]
Store["Governance Store<br/>meetzo-store.mjs"]
end
subgraph "Realtime"
Socket["Socket Client<br/>socket.ts"]
end
subgraph "Types"
Types["Profile Types<br/>profile.ts"]
end
Chat --> ReportDlg
ReportDlg --> ReportAPI
Chat --> Socket
AccStateAPI --> Store
VerSessionAPI --> Store
VerFinalizeAPI --> Store
VerDraftAPI --> Store
ReportAPI --> Store
Store --> Gov
Chat --> Types
```

**Diagram sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

## Core Components
- Governance library defines plan catalog, report reasons, moderation thresholds, normalization, and state transitions.
- Governance store persists users, profiles, reports, orders, payments, and verification sessions; exposes mutation and read APIs.
- Report API validates submissions, checks access eligibility, records reports, applies thresholds, and returns moderation outcomes.
- Chat UI integrates governance state to gate access, enable premium reporting, and surface moderation notices.
- Real-time socket integration supports live chat and moderation-aware matchmaking.

Key governance constructs:
- Plan tiers: free, premium monthly, premium yearly.
- Moderation thresholds: suspend and ban trigger counts for identity-sensitive reports.
- Access flags: canUseGenderFilter and canUseSpecialReports derived from subscription and moderation status.
- Moderation statuses: clear, verification_suspended, banned.

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)

## Architecture Overview
The system separates concerns across libraries, APIs, UI, and real-time channels:
- Libraries encapsulate domain logic (plans, thresholds, normalization).
- Store manages persistence and concurrency-safe mutations via a write queue.
- APIs validate inputs, enforce access rules, and orchestrate governance transitions.
- UI reads governance patches to drive feature availability and messaging.
- Real-time sockets coordinate chat flows and moderation-aware matching.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant Chat as "Chat UI<br/>page.tsx"
participant API as "Report API<br/>/api/report/route.ts"
participant Store as "Governance Store<br/>meetzo-store.mjs"
participant Gov as "Governance Lib<br/>meetzo-governance.mjs"
Client->>Chat : "Open chat"
Chat->>API : "POST /api/report"
API->>Store : "getUserGovernancePatch(reporterUid)"
Store-->>API : "Governance patch"
API->>API : "Validate mode/reason/access"
API->>Store : "recordPremiumReport(...)"
Store->>Gov : "applyModerationThresholds(...)"
Gov-->>Store : "{action,nextState}"
Store-->>API : "{action,totalDistinctReporters,...}"
API-->>Client : "{ok,message,review}"
```

**Diagram sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Detailed Component Analysis

### Governance Library: Plans, Thresholds, and Normalization
- Plan catalog defines free tier and premium plans with pricing, cycles, and descriptions.
- Report reasons split into standard and premium categories; premium reasons are identity-sensitive.
- Moderation thresholds define minimum distinct reporters to trigger suspension and ban.
- Normalization ensures consistent state shape, coerces types, derives access flags, and resolves subscription expiry.
- Threshold application computes action and next state based on unique identity-sensitive reporters.
- Block messaging surfaces moderation status outcomes.

```mermaid
flowchart TD
Start(["Normalize Input"]) --> Coerce["Coerce types and defaults"]
Coerce --> ActiveSub{"Active premium subscription?"}
ActiveSub --> |Yes| FlagsOn["Enable gender filter and special reports"]
ActiveSub --> |No| FlagsOff["Disable flags"]
FlagsOn --> Expiry{"Subscription expired?"}
Expiry --> |Yes| StatusInactive["Set premiumStatus to inactive/expired"]
Expiry --> |No| Ready["Ready"]
FlagsOff --> Ready
Ready --> Apply["Apply thresholds on identity-sensitive reporters"]
Apply --> Action{"Action?"}
Action --> |Ban| SetBanned["Set moderationStatus=banned,<br/>set bannedAt, summary, strike count"]
Action --> |Suspend| SetSuspended["Set moderationStatus=verification_suspended,<br/>set verificationSuspendedAt, summary, strike count"]
Action --> |None| Keep["Keep current state"]
SetBanned --> End(["Normalized State"])
SetSuspended --> End
Keep --> End
```

**Diagram sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

### Governance Store: Persistence and Concurrency
- Persistent store keys include users, profiles, reports, pending orders, payments, and verification sessions.
- Concurrency control uses a write queue to serialize store mutations and cache TTL for fast reads.
- Utilities include profile patch normalization, verification session creation and completion, and premium plan activation.
- Report recording aggregates per-target buckets, deduplicates identity-sensitive reporters, applies thresholds, and updates user state and profile accordingly.

```mermaid
classDiagram
class GovernanceStore {
+readStore(fresh)
+writeStore(nextStore)
+withStore(mutator)
+getUserGovernanceState(uid)
+getUserGovernancePatch(uid)
+getUserProfilePatch(uid)
+upsertUserProfilePatch(uid, patch)
+createVerificationSession(input)
+getVerificationSessionForUser(id,uid)
+getVerificationSessionForToken(id,token)
+failVerificationSession(id,options)
+completeVerificationSession(id,options)
+invalidateUserVerification(uid,reason)
+rememberPendingOrder(orderId,meta)
+getPendingOrder(orderId)
+activatePremiumPlan(orderId,paymentId)
+recordPremiumReport(input)
}
class GovernanceLib {
+normalizeGovernanceState(input)
+applyModerationThresholds(state,count)
+buildActivatedPlanState(planId,meta)
+calculatePlanExpiry(planId,activatedAt)
+isIdentitySensitiveReason(reason)
}
GovernanceStore --> GovernanceLib : "uses"
```

**Diagram sources**
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

**Section sources**
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)

### Reporting System: Submission, Review, and Automated Triggers
- Report API enforces allowed modes and reasons, validates reporter/target UIDs, and checks reporter access via governance patch.
- On successful submission, the store records the report, computes unique identity-sensitive reporters, applies thresholds, and returns action outcome and counts.
- UI component renders premium reasons, collects optional context, and posts to the API endpoint.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "ReportDialog<br/>report-dialog.tsx"
participant API as "POST /api/report"
participant Store as "recordPremiumReport"
participant Gov as "applyModerationThresholds"
User->>UI : "Select reason, add context"
UI->>API : "Fetch /api/report {mode,reason,reporterUid,targetUid,context}"
API->>Store : "Record report"
Store->>Gov : "Compute thresholds"
Gov-->>Store : "{action,nextState}"
Store-->>API : "{action,totalDistinctReporters,distinctIdentityReporterCount,state}"
API-->>UI : "{ok,message,review}"
```

**Diagram sources**
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)

### Premium Feature Controls: Access Restrictions and Revenue Unlock
- Governance flags derive from subscription and moderation status:
  - canUseGenderFilter: active premium and clear moderation.
  - canUseSpecialReports: active premium and clear moderation.
- Premium plans unlock stronger controls and reporting channels.
- Account state API merges profile and governance patches for client-side feature gating.

```mermaid
flowchart TD
A["Read governance patch"] --> B{"Premium active and not expired?"}
B --> |Yes| C["canUseGenderFilter = true"]
B --> |No| D["canUseGenderFilter = false"]
C --> E{"Moderation clear?"}
E --> |Yes| F["canUseSpecialReports = true"]
E --> |No| G["canUseSpecialReports = false"]
D --> H["Skip premium flags"]
```

**Diagram sources**
- [meetzo-governance.mjs:134-154](file://meetzo/src/shared/meetzo-governance.mjs#L134-L154)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

**Section sources**
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

### Verification Lifecycle and Moderation Integration
- Verification session creation requires a valid gender selection and clear moderation status; sessions carry tokens and expiration.
- Draft upload stores photo/video for later verification; finalize endpoint runs identity checks and completes or fails the session.
- On moderation-triggering outcomes, profiles are updated to reflect verification status and notes.

```mermaid
sequenceDiagram
participant User as "User"
participant VerAPI as "Verification Session API"
participant DraftAPI as "Verification Draft API"
participant FinalAPI as "Verification Finalize API"
participant Store as "meetzo-store.mjs"
User->>VerAPI : "POST create session"
VerAPI-->>User : "session + secure link"
User->>DraftAPI : "Upload photo/video"
DraftAPI-->>User : "draft status"
User->>FinalAPI : "POST finalize"
FinalAPI->>Store : "completeVerificationSession/failVerificationSession"
Store-->>FinalAPI : "session + profile patch"
FinalAPI-->>User : "result"
```

**Diagram sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)

**Section sources**
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [meetzo-store.mjs:390-509](file://meetzo/src/shared/meetzo-store.mjs#L390-L509)

### Chat Integration: Real-Time Moderation Actions
- Chat UI connects via socket, reads governance state, and gates access based on moderation status.
- Premium reporting is enabled when canUseSpecialReports is true; UI surfaces a report button during live matches.
- Socket events manage queueing, matching, and messaging; moderation holds prevent chat access.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Chat as "Text Chat<br/>page.tsx"
participant Socket as "socket.ts"
participant API as "Account State API"
Client->>Chat : "Load page"
Chat->>API : "GET /api/account/state?uid"
API-->>Chat : "Governance + Profile patch"
Chat->>Socket : "connect + join_queue"
Socket-->>Chat : "match_found/waiting/disconnect events"
Chat->>Socket : "send_message/typing"
Chat-->>Client : "Render moderation notices and gating"
```

**Diagram sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

**Section sources**
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)

### Practical Moderation Scenarios
- Spam detection: Standard report reasons include spam/scams/impersonation; threshold logic applies to identity-sensitive reports; UI warns against false reporting.
- Inappropriate content reporting: Standard reasons cover harassment, hate speech, sexual content; premium reasons signal identity mismatches; moderation actions escalate with repeated identity-sensitive reports.
- User restriction enforcement: Thresholds trigger verification suspension or account ban; block messages inform users; UI gates chat access until status clears.

**Section sources**
- [meetzo-governance.mjs:39-59](file://meetzo/src/shared/meetzo-governance.mjs#L39-L59)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [page.tsx:294-301](file://meetzo/src/app/chat/text/page.tsx#L294-L301)

### Extending the Governance System
- Add new moderation rules by introducing new thresholds or reason categories in the governance library and updating the store’s aggregation logic.
- Introduce new premium features by adding flags in governance normalization and exposing them via account state.
- Extend reporting reasons by expanding the reason sets and ensuring API validation remains aligned.
- Add new access controls by deriving flags from plan tiers and moderation status and gating UI components accordingly.

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

## Dependency Analysis
The governance store depends on the governance library for normalization and threshold logic. The report API depends on both store and governance. Chat UI depends on account state API and socket integration. Verification APIs depend on the store for session and profile updates.

```mermaid
graph LR
GovLib["meetzo-governance.mjs"] --> Store["meetzo-store.mjs"]
Store --> ReportAPI["/api/report/route.ts"]
Store --> VerSessionAPI["/api/verification/session/route.ts"]
Store --> VerDraftAPI["/api/verification/draft/route.ts"]
Store --> VerFinalizeAPI["/api/verification/finalize/route.ts"]
Store --> AccStateAPI["/api/account/state/route.ts"]
ReportAPI --> ChatUI["chat/text/page.tsx"]
ChatUI --> Socket["socket.ts"]
ChatUI --> Types["profile.ts"]
```

**Diagram sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-98](file://meetzo/src/app/api/verification/draft/route.ts#L1-L98)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [page.tsx:1-498](file://meetzo/src/app/chat/text/page.tsx#L1-L498)

## Performance Considerations
- Store caching reduces disk I/O with a short TTL; ensure cache invalidation aligns with mutation boundaries.
- Write queue prevents race conditions during concurrent writes; batch related mutations when possible.
- Real-time socket connections should be reused; avoid reconnect storms by handling disconnect events gracefully.
- Normalize and coerce inputs early to minimize downstream errors and retries.

## Troubleshooting Guide
Common issues and resolutions:
- Report submission errors: Verify allowed modes and reasons, ensure reporter and target UIDs are present and distinct, and confirm reporter access via governance patch.
- Moderation status blocking chat: Check governance patch moderationStatus; clear holds or appeal as indicated by block messages.
- Verification session failures: Confirm session status is pending, required files are uploaded, and finalize endpoint receives valid inputs.
- Real-time connectivity: Ensure socket URL resolution and transport settings; handle connect_error and disconnect events in UI.

**Section sources**
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [meetzo-governance.mjs:220-232](file://meetzo/src/shared/meetzo-governance.mjs#L220-L232)
- [route.ts:1-131](file://meetzo/src/app/api/verification/session/route.ts#L1-L131)
- [route.ts:1-114](file://meetzo/src/app/api/verification/finalize/route.ts#L1-L114)
- [socket.ts:1-33](file://meetzo/src/lib/socket.ts#L1-L33)

## Conclusion
The governance system blends automated moderation thresholds with premium feature controls and a robust persistence layer. It gates access based on verification and behavior history, enables real-time moderation actions in chat, and maintains audit trails through normalized state and report records. By extending reason sets, thresholds, and flags, teams can evolve moderation policies while preserving transparency and user control.

## Appendices

### Data Model Overview
```mermaid
erDiagram
USERS {
string uid PK
string planTier
string premiumStatus
string premiumActivatedAt
string premiumExpiresAt
boolean canUseGenderFilter
boolean canUseSpecialReports
string moderationStatus
string moderationSummary
string verificationSuspendedAt
string bannedAt
number identityReportCount
number identityStrikeCount
string lastPaymentId
string lastOrderId
string lastPlanPurchaseAt
}
PROFILES {
string uid PK
string gender
string matchPreference
boolean isVerified
string verificationStatus
string verificationMethod
string verificationNote
number verificationConfidence
string verificationCompletedAt
string verificationPhotoPath
string verificationVideoPath
string verificationVideoUrl
string avatarUrl
boolean avatarLocked
string createdAt
string updatedAt
}
REPORTS {
string reporterUid
string targetUid
string mode
string reason
string details
string context
string updatedAt
}
PAYMENTS {
string uid
string planId
string orderId
string paymentId
number amount
string paidAt
}
VERIFICATION_SESSIONS {
string id PK
string uid
string token
string requestedGender
string status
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
USERS ||--o{ REPORTS : "targets"
USERS ||--o{ PAYMENTS : "paid_by"
USERS ||--o{ VERIFICATION_SESSIONS : "owns"
PROFILES ||--|| USERS : "matches"
```

**Diagram sources**
- [meetzo-store.mjs:20-27](file://meetzo/src/shared/meetzo-store.mjs#L20-L27)
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)