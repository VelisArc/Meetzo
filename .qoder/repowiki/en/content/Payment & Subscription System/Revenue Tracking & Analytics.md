# Revenue Tracking & Analytics

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [wireframe_and_architecture.md](file://wireframe_and_architecture.md)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [report/route.ts](file://meetzo/src/app/api/report/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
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
This document describes the revenue tracking and analytics system for the platform. It covers subscription revenue calculation, payment processing flows, financial reporting capabilities, dashboards, analytics, and integrations with accounting systems. It also explains tax calculations, revenue recognition principles, forecasting, churn analysis, customer lifetime value tracking, data structures, audit trails, financial compliance reporting, and optimization strategies.

## Project Structure
The revenue system spans frontend UI, backend APIs, and local persistence modules:
- Frontend: Membership page and checkout flow
- Backend APIs: Order creation and payment verification
- Governance and Store: Subscription lifecycle, moderation thresholds, and persistent state
- Types: User profile and billing plan types
- Firebase: Authentication and Firestore integration

```mermaid
graph TB
subgraph "Frontend"
UI["Account Membership UI<br/>Checkout Flow"]
end
subgraph "Backend APIs"
CO["Create Order API"]
VP["Verify Payment API"]
RP["Report API"]
end
subgraph "Shared Modules"
GOV["Governance Module<br/>Plans, Thresholds, State"]
STORE["Store Module<br/>Persistence, Orders, Payments"]
end
subgraph "External Systems"
RZP["Razorpay"]
FB["Firebase Auth/Firestore"]
end
UI --> CO
UI --> VP
CO --> RZP
VP --> RZP
CO --> STORE
VP --> STORE
STORE --> GOV
UI --> FB
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [report/route.ts:9-86](file://meetzo/src/app/api/report/route.ts#L9-L86)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [README.md:1-113](file://README.md#L1-L113)
- [wireframe_and_architecture.md:1-173](file://wireframe_and_architecture.md#L1-L173)

## Core Components
- Billing APIs: Create orders and verify payments with Razorpay
- Governance module: Plan catalog, billing state normalization, expiry calculation, moderation thresholds
- Store module: Persistent state for users, profiles, pending orders, payments, reports
- Membership UI: Checkout initiation and payment callback handling
- Types: User profile and billing plan types
- Firebase: Auth and Firestore integration

**Section sources**
- [create-order/route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [verify-payment/route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [profile.ts:1-164](file://meetzo/src/types/profile.ts#L1-L164)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Architecture Overview
The revenue pipeline integrates UI, backend APIs, and persistence:
- The UI initiates a Razorpay checkout and receives an order
- The backend creates a Razorpay order and persists a pending order
- Upon successful payment, the backend verifies the signature and activates the premium plan
- The store module records payments and updates governance state
- Reports and moderation actions influence access and analytics

```mermaid
sequenceDiagram
participant Client as "Client Browser"
participant UI as "Account Membership UI"
participant CO as "Create Order API"
participant VP as "Verify Payment API"
participant RZP as "Razorpay"
participant STORE as "Store Module"
participant GOV as "Governance Module"
Client->>UI : Select plan and click Subscribe
UI->>CO : POST /api/billing/create-order
CO->>RZP : Create order (amount, currency)
RZP-->>CO : Order details
CO->>STORE : rememberPendingOrder()
CO-->>UI : {keyId, order, plan}
UI->>RZP : Open checkout
RZP-->>UI : Payment success callback
UI->>VP : POST /api/billing/verify-payment (payload)
VP->>RZP : Verify signature
RZP-->>VP : Signature OK
VP->>STORE : activatePremiumPlan(orderId, paymentId)
STORE->>GOV : buildActivatedPlanState()
GOV-->>STORE : normalized state
STORE-->>VP : Activation result
VP-->>UI : {ok, message, patch}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

## Detailed Component Analysis

### Billing APIs: Order Creation and Payment Verification
- Create Order API validates plan selection, Razorpay keys, and plan existence, then creates a Razorpay order and persists a pending order with amount, currency, and receipt
- Verify Payment API validates payload, checks Razorpay secret, verifies HMAC signature against order and payment IDs, and activates the premium plan, recording payment metadata

```mermaid
flowchart TD
Start([Start Payment]) --> CreateOrder["Create Order API"]
CreateOrder --> ValidatePlan["Validate planId and keys"]
ValidatePlan --> |Invalid| Error400["Return 400"]
ValidatePlan --> |Valid| RazorpayCreate["Razorpay create order"]
RazorpayCreate --> PersistPending["rememberPendingOrder()"]
PersistPending --> ReturnOrder["Return order + keyId"]
Start --> VerifyPayment["Verify Payment API"]
VerifyPayment --> ValidatePayload["Validate uid/orderId/paymentId/signature"]
ValidatePayload --> |Invalid| Error400V["Return 400"]
ValidatePayload --> |Valid| VerifySignature["Verify HMAC signature"]
VerifySignature --> |Mismatch| Error400Sig["Return 400"]
VerifySignature --> ActivatePlan["activatePremiumPlan()"]
ActivatePlan --> RecordPayment["Record payment in store"]
RecordPayment --> Success["Return success with state patch"]
```

**Diagram sources**
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

**Section sources**
- [create-order/route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [verify-payment/route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

### Governance and Store: Subscription Lifecycle and Reporting
- Governance module defines plan catalog, billing states, moderation thresholds, and calculates plan expiry
- Store module persists user governance state, pending orders, and payments; applies moderation thresholds from reports; normalizes state and patches
- Reports API enforces moderation thresholds and updates governance state accordingly

```mermaid
classDiagram
class GovernanceModule {
+planCatalog
+getPlanById()
+calculatePlanExpiry()
+normalizeGovernanceState()
+buildActivatedPlanState()
+applyModerationThresholds()
}
class StoreModule {
+rememberPendingOrder()
+getPendingOrder()
+activatePremiumPlan()
+recordPremiumReport()
+getUserGovernanceState()
+getUserGovernancePatch()
}
class ReportsAPI {
+POST /api/report
+applyModerationThresholds()
}
StoreModule --> GovernanceModule : "uses"
ReportsAPI --> StoreModule : "updates state"
ReportsAPI --> GovernanceModule : "thresholds"
```

**Diagram sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-665](file://meetzo/src/shared/meetzo-store.mjs#L531-L665)
- [report/route.ts:9-86](file://meetzo/src/app/api/report/route.ts#L9-L86)

**Section sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-666](file://meetzo/src/shared/meetzo-store.mjs#L531-L666)
- [report/route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

### Membership UI: Checkout Flow
- The membership UI loads the Razorpay checkout script, requests an order from the backend, and opens the checkout
- On success, it posts payment details to the verification endpoint and refreshes the user profile

```mermaid
sequenceDiagram
participant UI as "Account Membership UI"
participant API as "Create Order API"
participant RZP as "Razorpay"
participant VAPI as "Verify Payment API"
UI->>API : POST /api/billing/create-order
API-->>UI : {keyId, order, plan}
UI->>RZP : Open checkout with order
RZP-->>UI : Payment success
UI->>VAPI : POST /api/billing/verify-payment
VAPI-->>UI : {ok, message, patch}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

### Data Structures for Revenue Tracking
- Pending orders: orderId, uid, planId, amount, currency, receipt, createdAt, status
- Payments: uid, planId, orderId, paymentId, amount, paidAt
- Governance state: planTier, premiumStatus, premiumActivatedAt, premiumExpiresAt, canUseGenderFilter, canUseSpecialReports, moderationStatus, moderationSummary, verificationSuspendedAt, bannedAt, identityReportCount, identityStrikeCount, lastPaymentId, lastOrderId, lastPlanPurchaseAt
- Reports: per-target bucket keyed by reporterUid with fields: reporterUid, targetUid, mode, reason, details, context, updatedAt

**Section sources**
- [meetzo-store.mjs:20-27](file://meetzo/src/shared/meetzo-store.mjs#L20-L27)
- [meetzo-store.mjs:531-592](file://meetzo/src/shared/meetzo-store.mjs#L531-L592)
- [meetzo-governance.mjs:64-80](file://meetzo/src/shared/meetzo-governance.mjs#L64-L80)
- [report/route.ts:602-664](file://meetzo/src/app/api/report/route.ts#L602-L664)

### Financial Reporting and Compliance
- Payments are recorded with amount and paidAt timestamps
- Governance state captures lastPaymentId, lastOrderId, and lastPlanPurchaseAt for reconciliation
- Moderation actions (suspend/ban) are tracked via moderationStatus, verificationSuspendedAt, bannedAt, identityReportCount, identityStrikeCount
- Audit trail: pending orders and payments arrays enable transaction reconstruction

**Section sources**
- [meetzo-store.mjs:585-592](file://meetzo/src/shared/meetzo-store.mjs#L585-L592)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [report/route.ts:602-664](file://meetzo/src/app/api/report/route.ts#L602-L664)

## Dependency Analysis
- UI depends on backend billing APIs and Razorpay SDK
- Billing APIs depend on governance module for plan validation and store module for persistence
- Store module depends on governance module for state normalization and moderation thresholds
- Reports API depends on store and governance for moderation enforcement

```mermaid
graph LR
UI["Account Membership UI"] --> CO["Create Order API"]
UI --> VP["Verify Payment API"]
CO --> GOV["Governance Module"]
CO --> STORE["Store Module"]
VP --> STORE
STORE --> GOV
RP["Report API"] --> STORE
RP --> GOV
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [verify-payment/route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [report/route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [verify-payment/route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [report/route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)

## Performance Considerations
- Store operations are serialized via a write queue to prevent race conditions
- Store caching reduces disk reads within a short TTL
- Razorpay order creation and verification are network-bound; ensure proper timeouts and retries
- Moderation threshold computations are O(n) over reports per target; consider indexing and periodic aggregation for scale

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing Razorpay keys: Create Order API returns a 503 when keys are missing
- Unsupported billing request: Create Order API rejects invalid planId or uid
- Payment signature verification failed: Verify Payment API validates HMAC signature and returns 400 on mismatch
- Order lookup failed: Verify Payment API checks pending order ownership and existence
- Report submission errors: Reports API validates payload and reporter/target constraints

**Section sources**
- [create-order/route.ts:15-24](file://meetzo/src/app/api/billing/create-order/route.ts#L15-L24)
- [verify-payment/route.ts:16-34](file://meetzo/src/app/api/billing/verify-payment/route.ts#L16-L34)
- [report/route.ts:12-36](file://meetzo/src/app/api/report/route.ts#L12-L36)

## Conclusion
The system implements a clear billing pipeline with Razorpay, robust governance and store modules for state management, and moderation-driven access controls. Persistence enables financial reporting and audit trails. To enhance analytics, integrate external BI tools and export payments and governance snapshots. Implement tax and revenue recognition logic externally aligned with governance state transitions.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Practical Examples and Use Cases
- Revenue forecasting: Aggregate payments by day/week/month from the payments array and apply plan durations to estimate recurring revenue
- Churn analysis: Track premiumStatus transitions and premiumExpiresAt to compute cancellation rates and retention cohorts
- Customer lifetime value: Combine payments with engagement signals (e.g., moderation history) to estimate long-term value
- Dashboards: Build charts for ARPU, monthly recurring revenue, conversion funnels (free to premium), and churn trends
- Payment trend analysis: Group payments by planId and currency to monitor pricing and geographic trends

[No sources needed since this section provides general guidance]

### Integration with Accounting Systems
- Export payments array periodically for accounting reconciliation
- Use governance state fields (lastPaymentId, lastOrderId, lastPlanPurchaseAt) to link transactions to subscriptions
- Maintain receipts and order metadata for auditability

[No sources needed since this section provides general guidance]

### Tax Calculations and Revenue Recognition
- Determine tax applicability based on jurisdiction and plan currency
- Recognize revenue over the subscription period (plan duration) using straight-line or activity-based methods
- Adjust for refunds, chargebacks, and promotional credits

[No sources needed since this section provides general guidance]

### Pricing Analysis and Optimization Strategies
- Compare ARPU across planId variants
- Monitor conversion rates from free to premium and optimize funnel touchpoints
- A/B test pricing and promotional campaigns using cohort analysis

[No sources needed since this section provides general guidance]