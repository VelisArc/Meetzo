# Payment & Subscription System

<cite>
**Referenced Files in This Document**
- [page.tsx](file://meetzo/src/app/account/membership/page.tsx)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [firebase.ts](file://meetzo/src/lib/firebase.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [package.json](file://meetzo/server/package.json)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Security Considerations](#security-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Practical Examples](#practical-examples)
11. [Conclusion](#conclusion)

## Introduction
This document explains the payment and subscription system with a focus on premium plan management and Razorpay integration. It covers the subscription model (monthly and yearly plans), billing cycle management, renewal processing, order creation workflow, payment verification via webhooks and signature validation, real-time subscription status updates, and integration with Firebase for persistence and feature access control. It also includes practical examples for upgrades, downgrades, cancellations, and refunds, along with security and troubleshooting guidance.

## Project Structure
The payment and subscription system spans frontend components, backend APIs, shared governance logic, and Firebase integration:
- Frontend membership page and workspace component orchestrate the payment flow
- Backend APIs handle order creation and payment verification
- Shared governance module defines plans, billing states, and state transitions
- Shared store persists orders, payments, and user governance state
- Firebase authenticates users and stores profiles

```mermaid
graph TB
subgraph "Frontend"
MW["Membership Page<br/>page.tsx"]
AW["Account Workspace<br/>account-workspace.tsx"]
end
subgraph "Backend APIs"
CO["Create Order<br/>create-order/route.ts"]
VP["Verify Payment<br/>verify-payment/route.ts"]
AS["Account State<br/>account/state/route.ts"]
AP["Account Profile<br/>account/profile/route.ts"]
end
subgraph "Shared Logic"
MG["Governance<br/>meetzo-governance.mjs"]
MS["Store<br/>meetzo-store.mjs"]
end
subgraph "Integrations"
RZ["Razorpay SDK"]
FB["Firebase Auth & Firestore"]
end
MW --> AW
AW --> CO
CO --> RZ
AW --> VP
VP --> MS
MS --> MG
AW --> AS
AS --> MS
AP --> FB
AS --> FB
```

**Diagram sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:1-805](file://meetzo/src/components/account-workspace.tsx#L1-L805)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:1-805](file://meetzo/src/components/account-workspace.tsx#L1-L805)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Core Components
- Membership page routes to the membership section within the account workspace
- Account workspace integrates the payment form, loads Razorpay checkout, and handles payment lifecycle
- Backend APIs create Razorpay orders and verify payments
- Governance module defines premium plans, billing cycles, and state normalization
- Store manages pending orders, payments, and user governance state transitions
- Firebase provides authentication and profile persistence

**Section sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

## Architecture Overview
The system follows a client-driven checkout pattern with server-side verification:
- Client initiates checkout via the workspace component
- Server creates a Razorpay order and persists a pending order
- Client completes payment in the hosted Razorpay checkout
- Server verifies the payment signature and activates the premium plan
- Real-time state updates reflect premium benefits and feature access

```mermaid
sequenceDiagram
participant U as "User"
participant AW as "AccountWorkspace"
participant CO as "CreateOrderAPI"
participant RZ as "Razorpay"
participant VP as "VerifyPaymentAPI"
participant ST as "Store"
participant GV as "Governance"
U->>AW : "Select Premium Plan"
AW->>CO : "POST /api/billing/create-order {uid, planId}"
CO->>RZ : "Create Order(amount, currency)"
RZ-->>CO : "Razorpay Order"
CO->>ST : "rememberPendingOrder(orderId, meta)"
CO-->>AW : "{keyId, order, plan}"
AW->>RZ : "Open Checkout(keyId, order_id)"
RZ-->>AW : "Payment Success Callback"
AW->>VP : "POST /api/billing/verify-payment {uid, razorpay_*}"
VP->>ST : "getPendingOrder(orderId)"
VP->>VP : "Validate signature"
VP->>ST : "activatePremiumPlan(orderId, paymentId)"
ST->>GV : "buildActivatedPlanState(planId, meta)"
GV-->>ST : "Normalized state"
ST-->>VP : "{uid, planId, state}"
VP-->>AW : "{ok, message, patch, planId}"
AW->>U : "Show success and refresh profile"
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

## Detailed Component Analysis

### Premium Plans and Billing Model
- Plan catalog defines monthly and yearly premium tiers with amounts, currency, cycle, and duration
- Expiration is calculated based on plan duration days
- Governance state normalizes billing and moderation statuses and derives feature flags

```mermaid
flowchart TD
Start(["Select Plan"]) --> GetPlan["Get Plan by ID"]
GetPlan --> CalcExpire["Calculate Expiry using durationDays"]
CalcExpire --> Normalize["Normalize Governance State"]
Normalize --> Flags{"Active & Clear?"}
Flags --> |Yes| EnableFeatures["Enable Premium Features"]
Flags --> |No| DisableFeatures["Disable Premium Features"]
```

**Diagram sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:94-104](file://meetzo/src/shared/meetzo-governance.mjs#L94-L104)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:94-104](file://meetzo/src/shared/meetzo-governance.mjs#L94-L104)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

### Order Creation Workflow
- Validates user and plan, checks environment keys
- Creates a Razorpay order with amount and currency from plan
- Persists a pending order with metadata
- Returns order details and key to the client

```mermaid
sequenceDiagram
participant C as "Client"
participant API as "CreateOrderAPI"
participant RZ as "Razorpay"
participant ST as "Store"
C->>API : "POST {uid, planId}"
API->>API : "Validate inputs & keys"
API->>RZ : "orders.create {amount, currency, receipt, notes}"
RZ-->>API : "Razorpay Order"
API->>ST : "rememberPendingOrder(orderId, meta)"
API-->>C : "{keyId, order, plan}"
```

**Diagram sources**
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [meetzo-store.mjs:531-545](file://meetzo/src/shared/meetzo-store.mjs#L531-L545)

**Section sources**
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [meetzo-store.mjs:531-545](file://meetzo/src/shared/meetzo-store.mjs#L531-L545)

### Payment Verification and Signature Validation
- Verifies presence of required fields and secret key
- Retrieves pending order and validates ownership
- Computes HMAC signature and compares with received signature
- Activates premium plan and returns normalized state patch

```mermaid
flowchart TD
A["Receive Payload"] --> B["Validate Inputs"]
B --> C{"Has Secret?"}
C --> |No| E["Return 503"]
C --> |Yes| D["Lookup Pending Order"]
D --> F{"Order Found & UID Match?"}
F --> |No| G["Return 404"]
F --> |Yes| H["Compute Expected Signature"]
H --> I{"Signatures Match?"}
I --> |No| J["Return 400"]
I --> |Yes| K["activatePremiumPlan(orderId, paymentId)"]
K --> L["Return Patch & Success"]
```

**Diagram sources**
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

**Section sources**
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

### Membership Page Component and Payment Form Integration
- Renders premium plan cards with pricing and descriptions
- Loads Razorpay checkout dynamically
- Initiates order creation, opens checkout, and handles callback
- On success, refreshes profile and displays confirmation

```mermaid
classDiagram
class AccountWorkspace {
+startPremiumCheckout(planId)
+loadRazorpayCheckout()
+refreshProfile()
}
class CreateOrderAPI {
+POST create-order
}
class VerifyPaymentAPI {
+POST verify-payment
}
class Store {
+rememberPendingOrder()
+activatePremiumPlan()
}
class Governance {
+buildActivatedPlanState()
+normalizeGovernanceState()
}
AccountWorkspace --> CreateOrderAPI : "creates order"
AccountWorkspace --> VerifyPaymentAPI : "verifies payment"
VerifyPaymentAPI --> Store : "reads/writes orders"
Store --> Governance : "computes state"
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

**Section sources**
- [account-workspace.tsx:708-750](file://meetzo/src/components/account-workspace.tsx#L708-L750)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

### Real-Time Subscription Status Updates
- Authentication provider merges Firestore and server patches into a normalized profile
- Account state endpoint aggregates profile and governance patches
- Workspace refreshes profile after successful payment verification

```mermaid
sequenceDiagram
participant AW as "AccountWorkspace"
participant AP as "AccountProfileAPI"
participant AS as "AccountStateAPI"
participant ST as "Store"
participant GV as "Governance"
AW->>AP : "POST /api/account/profile {uid, changes}"
AP->>ST : "upsertUserProfilePatch(uid, changes)"
AW->>AS : "GET /api/account/state?uid=..."
AS->>ST : "getUserGovernancePatch(uid)"
AS->>ST : "getUserProfilePatch(uid)"
ST->>GV : "normalizeGovernanceState()"
GV-->>ST : "normalized patch"
ST-->>AS : "combined patch"
AS-->>AW : "{ok, patch}"
AW->>AW : "setProfile, enable features"
```

**Diagram sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:256-267](file://meetzo/src/shared/meetzo-store.mjs#L256-L267)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [auth-provider.tsx:125-156](file://meetzo/src/components/auth-provider.tsx#L125-L156)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [meetzo-store.mjs:256-267](file://meetzo/src/shared/meetzo-store.mjs#L256-L267)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [auth-provider.tsx:125-156](file://meetzo/src/components/auth-provider.tsx#L125-L156)

## Dependency Analysis
- Razorpay SDK is used server-side for order creation and client-side for checkout
- Store depends on governance for state normalization and plan activation
- Frontend relies on Firebase for auth and profile persistence
- Backend APIs depend on environment variables for secrets

```mermaid
graph LR
AW["AccountWorkspace"] --> CO["CreateOrderAPI"]
AW --> VP["VerifyPaymentAPI"]
CO --> RZ["Razorpay SDK"]
VP --> ST["Store"]
ST --> GV["Governance"]
AW --> AS["AccountStateAPI"]
AS --> ST
AP["AccountProfileAPI"] --> FB["Firebase"]
AS --> FB
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [firebase.ts:1-26](file://meetzo/src/lib/firebase.ts#L1-L26)

**Section sources**
- [route.ts:10-14](file://meetzo/server/package.json#L10-L14)

## Performance Considerations
- Minimize synchronous disk writes by batching store operations
- Use caching for governance state reads to reduce filesystem I/O
- Keep payment verification logic fast and avoid heavy computations in the hot path
- Debounce profile refreshes after payment completion

## Security Considerations
- PCI compliance: Never handle card details on your servers; rely on Razorpay hosted checkout and server-side signature verification
- Secrets management: Store API keys in environment variables; validate presence before processing
- Input sanitization: Validate and trim all request inputs; reject unsupported plans
- Ownership verification: Always check that the pending order belongs to the requesting user
- Signature validation: Use HMAC-SHA256 with the server secret to validate payment callbacks
- CORS and origin checks: Enforce strict origin policies for payment endpoints
- Fraud prevention: Monitor unusual patterns (multiple failed attempts, rapid retries) and consider rate limiting

## Troubleshooting Guide
- Payment initiation fails
  - Verify environment variables for Razorpay keys
  - Confirm plan ID is supported and amount/currency align with plan catalog
  - Check network connectivity to Razorpay
- Payment verification fails
  - Ensure secret key is present
  - Validate signature computation matches expected HMAC
  - Confirm pending order exists and belongs to the user
- Subscription not activating
  - Check that the order status transitions to paid and payment ID is recorded
  - Verify governance state normalization sets premium status to active/expired appropriately
- Real-time status not updating
  - Ensure account state endpoint merges server and Firestore patches
  - Confirm profile refresh is called after verification success
- Webhook delivery issues
  - Implement idempotency keys and deduplicate events
  - Log raw webhook payloads and signatures for debugging
  - Retry transient failures and monitor retry queues

**Section sources**
- [route.ts:19-24](file://meetzo/src/app/api/billing/create-order/route.ts#L19-L24)
- [route.ts:20-22](file://meetzo/src/app/api/billing/verify-payment/route.ts#L20-L22)
- [route.ts:24-28](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L28)
- [meetzo-store.mjs:578-584](file://meetzo/src/shared/meetzo-store.mjs#L578-L584)
- [route.ts:12-19](file://meetzo/src/app/api/account/state/route.ts#L12-L19)
- [auth-provider.tsx:206-222](file://meetzo/src/components/auth-provider.tsx#L206-L222)

## Practical Examples

### Subscription Upgrades
- From free to premium: Select plan in membership section, complete checkout, verify payment, and refresh profile
- From monthly to yearly: Repeat the same flow; governance calculates expiry based on plan duration

**Section sources**
- [account-workspace.tsx:724-744](file://meetzo/src/components/account-workspace.tsx#L724-L744)
- [route.ts:38-46](file://meetzo/src/app/api/billing/create-order/route.ts#L38-L46)
- [route.ts:36-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L36-L43)
- [meetzo-governance.mjs:94-104](file://meetzo/src/shared/meetzo-governance.mjs#L94-L104)

### Subscription Downgrades
- Current implementation does not expose a downgrade path; to downgrade, cancel the current subscription and re-subscribe to free
- Alternatively, implement a downgrade API that resets governance state to free tier

### Subscription Cancellations
- No explicit cancellation API exists; implement a cancellation endpoint that marks the plan as inactive/expired and clears feature flags
- Consider adding a cancellation webhook handler to synchronize external systems

### Refund Processing
- Refunds are handled by Razorpay; implement a webhook endpoint to receive refund events and update store/payment records accordingly
- Ensure idempotency and audit logs for refund operations

## Conclusion
The system provides a robust, PCI-compliant payment and subscription flow using Razorpay for checkout and server-side verification. Premium plan management is governed by a clear plan catalog and state normalization, with real-time updates via Firebase and local storage. The architecture supports future enhancements such as cancellations, downgrades, and refund handling through additional endpoints and webhook processing.