# Billing Cycle & Renewal Management

<cite>
**Referenced Files in This Document**
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [account-state/route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [README.md](file://meetzo/README.md)
- [wireframe_and_architecture.md](file://wireframe_and_architecture.md)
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
This document explains the billing cycle and renewal management system for the application. It covers automated billing processes, subscription renewal scheduling, and recurring payment handling. It also documents integration with the local governance store for subscription data persistence, user state updates, and billing history tracking. The implementation includes billing cycle calculations, proration logic, and renewal notifications. Practical examples illustrate successful renewals, failed renewals, and grace period handling. Subscription status synchronization, feature access control based on payment status, and billing cycle adjustments are addressed, along with edge cases such as payment method updates, subscription modifications, and billing dispute resolution.

## Project Structure
The billing system spans frontend components, API routes, and a local governance store. The frontend triggers payment creation and verification, while API routes orchestrate Razorpay orders and state transitions. Governance utilities compute expiry and normalize user state. Firebase is configured for authentication and Firestore integration, though the billing store is file-based for simplicity.

```mermaid
graph TB
subgraph "Frontend"
AW["AccountWorkspace<br/>UI"]
AP["AuthProvider<br/>Auth + Profile"]
end
subgraph "API Routes"
CO["POST /api/billing/create-order"]
VP["POST /api/billing/verify-payment"]
AS["GET /api/account/state"]
end
subgraph "Backend Services"
G["meetzo-governance.mjs<br/>Plans, Expiry, State"]
S["meetzo-store.mjs<br/>Local Store, Orders, Payments"]
RZ["Razorpay SDK"]
end
subgraph "Infrastructure"
FB["Firebase Auth + Firestore"]
end
AW --> AP
AP --> CO
AP --> VP
AP --> AS
CO --> RZ
CO --> S
VP --> S
VP --> G
AS --> S
S --> G
AP --> FB
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [account-state/route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-governance.mjs:82-104](file://meetzo/src/shared/meetzo-governance.mjs#L82-L104)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [README.md:1-113](file://meetzo/README.md#L1-L113)
- [wireframe_and_architecture.md:102-173](file://wireframe_and_architecture.md#L102-L173)

## Core Components
- Billing API routes:
  - Order creation endpoint validates plan and user, creates a Razorpay order, and persists a pending order record.
  - Payment verification endpoint validates the signature, resolves the pending order, activates the premium plan, and records payment metadata.
- Governance utilities:
  - Plan catalog defines premium tiers and durations.
  - Expiry calculation adds plan duration to activation date.
  - State normalization enforces billing and moderation statuses and derives feature flags.
- Local store:
  - Persists user governance state, pending orders, and payments.
  - Provides atomic operations with a write queue and in-memory cache.
- Frontend integration:
  - Razorpay checkout is loaded dynamically and invoked from the membership section.
  - After verification, the UI refreshes the user’s profile and displays success or error messages.

**Section sources**
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

## Architecture Overview
The billing lifecycle is a client-server interaction with a local store and external payment provider:

```mermaid
sequenceDiagram
participant U as "User"
participant UI as "AccountWorkspace"
participant API as "Billing API Routes"
participant RZ as "Razorpay"
participant GS as "Governance Utils"
participant LS as "Local Store"
U->>UI : Select Premium Plan
UI->>API : POST /api/billing/create-order
API->>RZ : Create Order
RZ-->>API : Order Details
API->>LS : rememberPendingOrder()
API-->>UI : {keyId, order, plan}
UI->>RZ : Open Checkout
RZ-->>UI : Payment Confirmation
UI->>API : POST /api/billing/verify-payment
API->>LS : getPendingOrder()
API->>GS : buildActivatedPlanState()
API->>LS : activatePremiumPlan()
API-->>UI : {ok, patch, planId}
UI->>API : GET /api/account/state
API->>LS : getUserGovernancePatch()
API-->>UI : {ok, patch}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:32-55](file://meetzo/src/app/api/billing/create-order/route.ts#L32-L55)
- [verify-payment/route.ts:24-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L43)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [account-state/route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)

## Detailed Component Analysis

### Billing API: Order Creation
- Validates user ID and plan ID against premium plans.
- Creates a Razorpay order with plan amount, currency, and receipt.
- Stores a pending order with metadata for later verification.
- Returns the order details and public key to the client.

```mermaid
flowchart TD
Start(["POST /api/billing/create-order"]) --> Validate["Validate uid and planId"]
Validate --> CheckKeys{"Razorpay keys present?"}
CheckKeys --> |No| Err503["Return 503 Missing Keys"]
CheckKeys --> |Yes| GetPlan["Load Plan"]
GetPlan --> PlanFound{"Plan exists?"}
PlanFound --> |No| Err404["Return 404 Plan Not Found"]
PlanFound --> |Yes| CreateOrder["Create Razorpay Order"]
CreateOrder --> Persist["rememberPendingOrder()"]
Persist --> Ok["Return {keyId, order, plan}"]
```

**Diagram sources**
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [meetzo-store.mjs:531-544](file://meetzo/src/shared/meetzo-store.mjs#L531-L544)

**Section sources**
- [create-order/route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)

### Billing API: Payment Verification
- Validates presence of required fields.
- Loads the pending order and verifies the user owns it.
- Computes expected signature and compares with provided signature.
- Activates the premium plan and returns a normalized governance patch.

```mermaid
flowchart TD
Start(["POST /api/billing/verify-payment"]) --> Validate["Validate uid, orderId, paymentId, signature"]
Validate --> KeysOk{"Razorpay secret present?"}
KeysOk --> |No| Err503["Return 503 Missing Secret"]
KeysOk --> |Yes| LoadOrder["getPendingOrder(orderId)"]
LoadOrder --> OrderOk{"Order exists and belongs to uid?"}
OrderOk --> |No| Err404["Return 404 Lookup Failed"]
OrderOk --> |Yes| VerifySig["Compute HMAC and compare"]
VerifySig --> SigOk{"Signatures match?"}
SigOk --> |No| Err400["Return 400 Signature Failure"]
SigOk --> |Yes| Activate["activatePremiumPlan(orderId, paymentId)"]
Activate --> Return["Return {ok, patch, planId}"]
```

**Diagram sources**
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

**Section sources**
- [verify-payment/route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)

### Governance Utilities: Plans, Expiry, and State Normalization
- Plan catalog defines premium_monthly and premium_yearly with amounts, currencies, cycles, and durations.
- Expiry calculation adds plan duration to activation date.
- State normalization enforces billing and moderation statuses, derives feature flags, and corrects inconsistent states.

```mermaid
classDiagram
class PlanCatalog {
+premium_monthly
+premium_yearly
+free
}
class GovernanceUtils {
+getPlanById(id)
+isPremiumPlan(id)
+calculatePlanExpiry(planId, activatedAt)
+normalizeGovernanceState(input)
+buildActivatedPlanState(planId, meta)
}
PlanCatalog --> GovernanceUtils : "used by"
```

**Diagram sources**
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)

**Section sources**
- [meetzo-governance.mjs:82-179](file://meetzo/src/shared/meetzo-governance.mjs#L82-L179)

### Local Store: Pending Orders, Payments, and Atomic Operations
- Maintains a local JSON store with users, profiles, reports, pending orders, payments, and verification sessions.
- Provides atomic operations via a write queue and in-memory cache with TTL.
- Supports remembering pending orders, retrieving them, and activating premium plans with payment metadata.

```mermaid
flowchart TD
Init["ensureStoreFile()"] --> Read["readStore()"]
Read --> Mut["withStore(mutator)"]
Mut --> Write["writeStore()"]
Write --> Done["Operation Complete"]
subgraph "Operations"
PO["rememberPendingOrder()"]
GO["getPendingOrder()"]
AP["activatePremiumPlan()"]
end
PO --> Mut
GO --> Read
AP --> Mut
```

**Diagram sources**
- [meetzo-store.mjs:190-254](file://meetzo/src/shared/meetzo-store.mjs#L190-L254)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

**Section sources**
- [meetzo-store.mjs:190-254](file://meetzo/src/shared/meetzo-store.mjs#L190-L254)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

### Frontend Integration: Membership UI and Checkout
- The membership section renders premium plans and initiates Razorpay checkout.
- The UI loads the checkout script dynamically, requests an order from the backend, and handles the payment callback.
- On success, it refreshes the user’s state and displays a success message.

```mermaid
sequenceDiagram
participant UI as "AccountWorkspace"
participant API as "Billing API"
participant RZ as "Razorpay"
participant LS as "Local Store"
UI->>API : POST /api/billing/create-order
API->>RZ : Create Order
API->>LS : rememberPendingOrder()
API-->>UI : {keyId, order, plan}
UI->>RZ : Open Checkout
RZ-->>UI : Payment Callback
UI->>API : POST /api/billing/verify-payment
API->>LS : activatePremiumPlan()
API-->>UI : {ok, patch, planId}
UI->>API : GET /api/account/state
API->>LS : getUserGovernancePatch()
API-->>UI : {ok, patch}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:32-55](file://meetzo/src/app/api/billing/create-order/route.ts#L32-L55)
- [verify-payment/route.ts:24-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L43)
- [account-state/route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

### Authentication and Profile Synchronization
- Authentication provider integrates Firebase Auth and Firestore to manage user sessions and profiles.
- The account state endpoint merges profile and governance patches for the UI.
- Profile updates are persisted to both server and Firestore.

```mermaid
sequenceDiagram
participant AP as "AuthProvider"
participant FB as "Firebase"
participant API as "Account State API"
participant LS as "Local Store"
AP->>FB : onAuthStateChanged()
AP->>FB : readFirestoreProfile()
AP->>API : GET /api/account/state?uid
API->>LS : getUserGovernancePatch()
API-->>AP : {ok, patch}
AP-->>UI : {user, profile}
```

**Diagram sources**
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)
- [account-state/route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)
- [meetzo-store.mjs:256-267](file://meetzo/src/shared/meetzo-store.mjs#L256-L267)

**Section sources**
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [auth-provider.tsx:125-146](file://meetzo/src/components/auth-provider.tsx#L125-L146)
- [account-state/route.ts:5-19](file://meetzo/src/app/api/account/state/route.ts#L5-L19)

## Dependency Analysis
- Frontend depends on:
  - Razorpay SDK for checkout.
  - Billing API routes for order creation and verification.
  - Account state API for synchronized user state.
- Backend depends on:
  - Razorpay SDK for order creation and signature verification.
  - Local store for persistence of orders, payments, and user state.
  - Governance utilities for plan definitions and state normalization.
- Infrastructure:
  - Firebase Auth and Firestore for user identity and profile storage.

```mermaid
graph LR
UI["AccountWorkspace"] --> CO["create-order/route.ts"]
UI --> VP["verify-payment/route.ts"]
UI --> AS["account-state/route.ts"]
CO --> RZ["Razorpay SDK"]
VP --> RZ
CO --> LS["meetzo-store.mjs"]
VP --> LS
LS --> G["meetzo-governance.mjs"]
UI --> FB["Firebase Auth + Firestore"]
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:32-46](file://meetzo/src/app/api/billing/create-order/route.ts#L32-L46)
- [verify-payment/route.ts:30-36](file://meetzo/src/app/api/billing/verify-payment/route.ts#L30-L36)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [meetzo-governance.mjs:82-104](file://meetzo/src/shared/meetzo-governance.mjs#L82-L104)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Performance Considerations
- Local store operations use a write queue to serialize writes and an in-memory cache with TTL to reduce disk I/O.
- Razorpay order creation and verification are lightweight and offload heavy computation to the backend.
- The UI refreshes state after payment completion to reflect the latest governance patch.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing Razorpay keys during order creation:
  - Ensure environment variables are set and the API route returns a 503 with a clear message.
- Payment signature mismatch:
  - Verify the secret is configured and the HMAC computation matches the expected signature.
- Pending order not found:
  - Confirm the order ID exists and belongs to the requesting user.
- State normalization inconsistencies:
  - The governance utilities enforce valid statuses and derive feature flags; ensure the stored state is normalized.

**Section sources**
- [create-order/route.ts:19-24](file://meetzo/src/app/api/billing/create-order/route.ts#L19-L24)
- [verify-payment/route.ts:20-22](file://meetzo/src/app/api/billing/verify-payment/route.ts#L20-L22)
- [verify-payment/route.ts:24-28](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L28)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Conclusion
The billing system combines a straightforward order-and-verification flow with a local store and governance utilities to manage subscriptions. Premium activation updates user state, enabling premium features and tracking payment metadata. While the current implementation uses a local store, integrating with Firestore and adding recurring billing would enable robust renewal scheduling and proration logic.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Practical Scenarios

- Successful Renewal
  - User selects a premium plan, Razorpay checkout completes, backend verifies signature, and premium state is activated with a normalized governance patch.
  - UI refreshes state and displays success.

- Failed Renewal
  - Payment signature mismatch or invalid order triggers an error response; UI shows an error message and allows retry.

- Grace Period Handling
  - The governance utilities normalize state and set status to expired when the premium expiration date passes; feature flags are adjusted accordingly.

- Subscription Status Synchronization
  - The account state endpoint merges profile and governance patches, ensuring UI reflects the latest subscription and moderation status.

- Feature Access Control Based on Payment Status
  - Feature flags such as canUseGenderFilter and canUseSpecialReports are derived from normalized governance state.

- Billing Cycle Adjustments
  - Expiry calculation uses plan duration; adjustments can be made by changing plan definitions or activation timestamps.

- Edge Cases
  - Payment method updates and subscription modifications are not implemented in the current code; future enhancements can extend the store and governance utilities to support mid-cycle changes and proration.

**Section sources**
- [account-workspace.tsx:342-358](file://meetzo/src/components/account-workspace.tsx#L342-L358)
- [verify-payment/route.ts:36-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L36-L43)
- [meetzo-governance.mjs:94-104](file://meetzo/src/shared/meetzo-governance.mjs#L94-L104)
- [meetzo-governance.mjs:134-147](file://meetzo/src/shared/meetzo-governance.mjs#L134-L147)
- [account-state/route.ts:12-19](file://meetzo/src/app/api/account/state/route.ts#L12-L19)