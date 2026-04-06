# Premium Features & Access Controls

<cite>
**Referenced Files in This Document**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [finalize/route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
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
This document explains the premium feature access control system and feature unlocking mechanisms. It covers the plan catalog, feature flags, billing integration, governance normalization, and moderation thresholds. It also documents how subscriptions are activated, how plan expiration is calculated, and how automatic downgrades occur when subscriptions expire. Finally, it provides examples of premium feature activation and deactivation during the subscription lifecycle.

## Project Structure
The premium feature system spans shared governance utilities, persistent store helpers, frontend components, and API routes for billing and reporting.

```mermaid
graph TB
subgraph "Shared Utilities"
G["meetzo-governance.mjs"]
S["meetzo-store.mjs"]
end
subgraph "Frontend"
AW["account-workspace.tsx"]
RD["report-dialog.tsx"]
end
subgraph "API Routes"
CO["/api/billing/create-order/route.ts"]
VP["/api/billing/verify-payment/route.ts"]
RP["/api/report/route.ts"]
VF["/api/verification/finalize/route.ts"]
end
subgraph "Types"
PT["profile.ts"]
end
AW --> CO
AW --> VP
RD --> RP
CO --> G
VP --> S
RP --> S
VF --> S
S --> G
PT --> G
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [finalize/route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [finalize/route.ts](file://meetzo/src/app/api/verification/finalize/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)

## Core Components
- Plan catalog defines three tiers: free, premium_monthly, and premium_yearly. Each plan includes metadata such as label, amount, currency, billing cycle, and duration in days.
- Feature flags:
  - canUseGenderFilter: Enables gender preference filtering in matchmaking.
  - canUseSpecialReports: Enables premium-only reporting reasons and actions.
- Governance state normalization enforces:
  - Active subscription requires premium_status = "active", a premium plan tier, a valid premium_expiresAt in the future, and moderation_status = "clear".
  - Automatic downgrade to "expired" when a premium subscription’s expiration date passes.
  - Automatic reset of premium_status to "inactive" when switching away from premium plans.
- Plan expiration calculation adds plan.durationDays to the activation date.
- Build activated plan state initializes a user’s governance state upon successful payment verification.

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)

## Architecture Overview
The premium feature lifecycle integrates billing, governance, and moderation:

```mermaid
sequenceDiagram
participant U as "User"
participant FE as "Frontend"
participant APIB as "Billing API"
participant APIC as "Create Order"
participant APIV as "Verify Payment"
participant STORE as "meetzo-store.mjs"
participant GOV as "meetzo-governance.mjs"
U->>FE : Select premium plan
FE->>APIB : POST /api/billing/create-order
APIC-->>FE : {order, keyId, plan}
FE->>APIB : POST /api/billing/verify-payment
APIV->>STORE : activatePremiumPlan(orderId, paymentId)
STORE->>GOV : buildActivatedPlanState(planId, meta)
GOV-->>STORE : normalized governance state
STORE-->>APIV : {state}
APIV-->>FE : {message, patch}
```

**Diagram sources**
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

## Detailed Component Analysis

### Plan Catalog and Feature Sets
- free: Free forever access with identity verification available; gender filters and premium reporting remain locked.
- premium_monthly: 30-day cycle; unlocks gender filters, premium reporting, and enhanced account controls.
- premium_yearly: 365-day cycle; same premium controls with a lower effective yearly price.

Feature flags:
- canUseGenderFilter: True only when active subscription AND moderation_status = "clear".
- canUseSpecialReports: True only when active subscription AND moderation_status = "clear".

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Governance Normalization and Feature Availability
Normalization ensures consistent governance state and derives feature flags:
- Active subscription check: premium_status == "active" AND planTier is premium AND premiumExpiresAt exists AND in the future.
- Downgrade logic: if not active and premium_status was "active", set to "expired" for premium plans; otherwise "inactive".
- Feature flags: both flags depend on active subscription and clear moderation status.

```mermaid
flowchart TD
Start(["Normalize Governance State"]) --> Defaults["Apply defaults and normalize inputs"]
Defaults --> ActiveCheck["Compute activeSubscription"]
ActiveCheck --> ExpiredCheck{"Was premium_status 'active' but inactive now?"}
ExpiredCheck --> |Yes| SetExpired["Set premium_status = 'expired' (if premium plan) or 'inactive'"]
ExpiredCheck --> |No| KeepStatus["Keep premium_status"]
SetExpired --> Flags["Set canUseGenderFilter = active && moderationStatus == 'clear'<br/>Set canUseSpecialReports = active && moderationStatus == 'clear'"]
KeepStatus --> Flags
Flags --> PremiumTierCheck{"Is planTier not premium?"}
PremiumTierCheck --> |Yes| ResetStatus["Set premium_status = 'inactive'"]
PremiumTierCheck --> |No| Done(["Normalized"])
ResetStatus --> Done
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Plan Expiration Calculation and Automatic Downgrade
- Expiration computed by adding plan.durationDays to the activation date.
- On subsequent reads, if premium_status is "active" but premiumExpiresAt is in the past, it is automatically downgraded to "expired" (for premium plans) or "inactive".

```mermaid
flowchart TD
A["Activation Date"] --> B["Add plan.durationDays"]
B --> C["Set premiumExpiresAt"]
C --> D["On read: parse premiumExpiresAt"]
D --> E{"premiumExpiresAt > now?"}
E --> |Yes| F["premium_status remains 'active'"]
E --> |No| G["Set premium_status = 'expired' (premium plan) or 'inactive'"]
```

**Diagram sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Build Activated Plan State
- Initializes a user’s governance state upon successful payment verification.
- Sets planTier, premiumStatus, premiumActivatedAt, premiumExpiresAt, and moderation fields based on prior state and meta.

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)

### Frontend Integration: Membership and Reporting
- Membership page allows selecting premium_monthly or premium_yearly.
- Billing flow creates an order via /api/billing/create-order and verifies payment via /api/billing/verify-payment.
- Report dialog exposes premium-only reasons and requires isPremium to submit.

```mermaid
sequenceDiagram
participant FE as "Frontend"
participant CO as "Create Order"
participant VP as "Verify Payment"
participant ST as "Store"
participant GV as "Governance"
FE->>CO : POST {uid, planId}
CO-->>FE : {order, keyId, plan}
FE->>VP : POST {razorpay_*}
VP->>ST : activatePremiumPlan(orderId, paymentId)
ST->>GV : buildActivatedPlanState(planId, meta)
GV-->>ST : normalized state
ST-->>VP : {state}
VP-->>FE : {message, patch}
```

**Diagram sources**
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

**Section sources**
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Premium Reporting and Moderation Thresholds
- Premium-only reasons are enforced at the API boundary.
- Reports are recorded per target user; distinct identity reporters are counted.
- Thresholds trigger moderation actions:
  - suspendDistinctReports: triggers verification suspension.
  - banDistinctReports: triggers account ban.
- When moderation actions occur, governance state updates and profile verification status may be invalidated.

```mermaid
flowchart TD
Start(["Record Premium Report"]) --> Validate["Validate reporter/target/mode/reason"]
Validate --> Count["Count distinct identity reporters"]
Count --> Apply["applyModerationThresholds()"]
Apply --> Action{"Action triggered?"}
Action --> |None| Update["Update governance state"]
Action --> |Suspend| Suspend["Set moderationStatus='verification_suspended'"]
Action --> |Ban| Ban["Set moderationStatus='banned'"]
Suspend --> Invalidate["Invalidate profile verification if needed"]
Ban --> Invalidate
Invalidate --> Update
Update --> End(["Return result"])
```

**Diagram sources**
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

**Section sources**
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

### Relationship Between Billing Status, Subscription Validity, and Feature Availability
- Billing status transitions:
  - "inactive": No premium features.
  - "active": Premium features available if subscription is valid and moderation status is clear.
  - "expired": Premium features removed; subscription expired.
- Feature availability depends on:
  - activeSubscription (billing + plan + expiration)
  - moderation_status = "clear"

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)

## Dependency Analysis
- Frontend components depend on plan catalog and governance utilities for rendering and enabling premium features.
- Billing APIs depend on governance utilities for plan metadata and store helpers for persistence.
- Reporting API depends on store helpers to persist reports and update governance state.

```mermaid
graph LR
AW["account-workspace.tsx"] --> GC["meetzo-governance.mjs"]
RD["report-dialog.tsx"] --> GC
CO["create-order/route.ts"] --> GC
VP["verify-payment/route.ts"] --> MS["meetzo-store.mjs"]
RP["report/route.ts"] --> MS
MS --> GC
PT["profile.ts"] --> GC
```

**Diagram sources**
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [profile.ts](file://meetzo/src/types/profile.ts)

**Section sources**
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)

## Performance Considerations
- Store operations are serialized via a write queue to prevent race conditions.
- Local caching reduces disk I/O for frequent reads.
- Governance normalization is lightweight and deterministic, minimizing overhead.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Payment verification fails: Check that the signature matches the expected HMAC-SHA256 of orderId|paymentId using the configured secret.
- Order lookup fails: Ensure the user owns the order and the order exists.
- Premium features not unlocking: Confirm premium_status is "active", planTier is premium, premiumExpiresAt is in the future, and moderation_status is "clear".
- Reporting rejected: Verify the reporter has canUseSpecialReports enabled and the reason is in the allowed premium reasons.

**Section sources**
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)

## Conclusion
The premium feature system combines a clear plan catalog, robust governance normalization, and strict moderation thresholds. Billing integration activates premium features, while automatic downgrade logic ensures accurate state transitions when subscriptions expire. Premium-only features like gender filtering and specialized reporting are consistently gated by both subscription validity and moderation status.