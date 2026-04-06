# Billing & Subscription API

<cite>
**Referenced Files in This Document**
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [README.md](file://meetzo/README.md)
- [render.yaml](file://meetzo/render.yaml)
- [package.json](file://meetzo/package.json)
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
This document provides comprehensive API documentation for Meetzo’s billing and subscription management endpoints. It focuses on:
- POST /api/billing/create-order: Order creation, parameter schema, pricing calculation, currency handling, and payment method integration with Razorpay.
- POST /api/billing/verify-payment: Payment verification, signature validation, transaction confirmation, and subscription activation logic.

It also covers request/response schemas, error handling, webhook integration patterns, security considerations, PCI compliance, refund processing, common integration scenarios, testing approaches, and monitoring recommendations.

## Project Structure
The billing endpoints are implemented as Next.js App Router API routes under meetzo/src/app/api/billing. Supporting logic resides in shared modules for governance and persistent state.

```mermaid
graph TB
subgraph "Frontend"
Browser["Browser"]
AccountWorkspace["AccountWorkspace (client)"]
end
subgraph "Next.js API Routes"
CreateOrder["POST /api/billing/create-order"]
VerifyPayment["POST /api/billing/verify-payment"]
end
subgraph "Shared Modules"
Governance["meetzo-governance.mjs"]
Store["meetzo-store.mjs"]
end
subgraph "External Services"
Razorpay["Razorpay Orders API"]
end
Browser --> AccountWorkspace
AccountWorkspace --> CreateOrder
AccountWorkspace --> VerifyPayment
CreateOrder --> Razorpay
CreateOrder --> Store
VerifyPayment --> Store
VerifyPayment --> Governance
```

**Diagram sources**
- [create-order/route.ts:1-63](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L63)
- [verify-payment/route.ts:1-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L44)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

**Section sources**
- [create-order/route.ts:1-63](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L63)
- [verify-payment/route.ts:1-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L44)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

## Core Components
- Order Creation Endpoint: Validates request, retrieves plan pricing/currency, creates a Razorpay order, persists a pending order, and returns the order details and public key.
- Payment Verification Endpoint: Validates payload, verifies HMAC signature against the server secret, confirms the pending order belongs to the user, activates the premium plan, and returns the updated governance state.
- Governance and State: Defines plan catalog, calculates expiry, normalizes governance state, and builds activated plan state.
- Persistent Store: Manages pending orders, payments, and user governance state in a local JSON store.

**Section sources**
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-governance.mjs:82-179](file://meetzo/src/shared/meetzo-governance.mjs#L82-L179)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

## Architecture Overview
End-to-end flow for premium membership purchase:

```mermaid
sequenceDiagram
participant Client as "Client App"
participant Workspace as "AccountWorkspace"
participant API_Create as "POST /api/billing/create-order"
participant Razorpay as "Razorpay Orders API"
participant Store as "meetzo-store.mjs"
participant API_Verify as "POST /api/billing/verify-payment"
participant Governance as "meetzo-governance.mjs"
Client->>Workspace : Select plan and start checkout
Workspace->>API_Create : POST {uid, planId}
API_Create->>Razorpay : Create order(amount, currency, receipt, notes)
Razorpay-->>API_Create : {id, amount, currency, receipt}
API_Create->>Store : rememberPendingOrder(orderId, meta)
API_Create-->>Workspace : {ok, keyId, plan, order}
Workspace->>Razorpay : Open checkout with order details
Razorpay-->>Workspace : On success, returns {razorpay_order_id, razorpay_payment_id, razorpay_signature}
Workspace->>API_Verify : POST {uid, razorpay_order_id, razorpay_payment_id, razorpay_signature}
API_Verify->>Store : getPendingOrder(orderId)
API_Verify->>API_Verify : Verify HMAC signature
API_Verify->>Store : activatePremiumPlan(orderId, paymentId)
Store->>Governance : buildActivatedPlanState(planId, meta)
Store-->>API_Verify : {state, planId}
API_Verify-->>Workspace : {ok, message, patch, planId}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:32-55](file://meetzo/src/app/api/billing/create-order/route.ts#L32-L55)
- [verify-payment/route.ts:24-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L43)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

## Detailed Component Analysis

### POST /api/billing/create-order
Purpose: Create a Razorpay order for a premium plan and persist a pending order.

- Request body schema:
  - uid: string (required)
  - planId: string (required; must be a premium plan identifier)
- Response schema:
  - ok: boolean
  - keyId: string (public key)
  - plan: object (plan details)
  - order: object (Razorpay order details)
- Pricing and currency:
  - Amount and currency are taken from the plan catalog.
  - Receipt is constructed using uid and timestamp.
  - Notes include uid and planId.
- Error responses:
  - 400: Unsupported billing request (missing uid or invalid planId)
  - 503: Missing Razorpay keys
  - 404: Plan not found

Processing logic:
- Validate uid and planId.
- Ensure Razorpay keys are present.
- Retrieve plan details and validate existence.
- Create Razorpay order with amount, currency, receipt, and notes.
- Persist pending order with uid, planId, amount, currency, receipt, and createdAt.
- Return ok, keyId, plan, and order.

Security considerations:
- Public key exposure is acceptable because it is used client-side for checkout initialization.
- Sensitive secret key remains server-side.

Integration notes:
- Frontend loads Razorpay checkout script and opens the checkout with returned order details.

**Section sources**
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-545](file://meetzo/src/shared/meetzo-store.mjs#L531-L545)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

### POST /api/billing/verify-payment
Purpose: Verify payment authenticity, confirm order ownership, and activate the premium plan.

- Request body schema:
  - uid: string (required)
  - razorpay_order_id: string (required)
  - razorpay_payment_id: string (required)
  - razorpay_signature: string (required)
- Response schema:
  - ok: boolean
  - message: string
  - patch: object (normalized governance state)
  - planId: string
- Signature verification:
  - HMAC-SHA256 computed over orderId|paymentId using the server secret.
- Error responses:
  - 400: Incomplete payload or signature mismatch
  - 503: Missing Razorpay secret
  - 404: Pending order not found or does not belong to the user

Processing logic:
- Validate presence of uid, orderId, paymentId, and signature.
- Ensure server secret is present.
- Fetch pending order and verify it belongs to the user.
- Compute expected signature and compare with provided signature.
- Activate premium plan and return updated governance state.

Activation logic:
- Build activated plan state using planId and meta (including lastPaymentId, lastOrderId, and timestamps).
- Update user governance state, mark pending order as paid, and append to payments list.

**Section sources**
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

### Data Models and State Management
- Plan catalog defines premium_monthly and premium_yearly with amount, currency, cycle, and duration.
- Pending orders are stored with uid, planId, amount, currency, receipt, createdAt, and status.
- Payments list records each successful transaction with uid, planId, orderId, paymentId, amount, and paidAt.
- Governance state includes plan tier, premium status, activation/expiry timestamps, moderation status, and counters.

```mermaid
erDiagram
PLAN {
string id PK
string label
number amount
string currency
string cycle
number durationDays
string priceLabel
string shortLabel
string description
}
PENDING_ORDER {
string orderId PK
string uid
string planId
number amount
string currency
string receipt
datetime createdAt
string status
}
PAYMENT {
string uid
string planId
string orderId
string paymentId
number amount
datetime paidAt
}
GOVERNANCE_STATE {
string planTier
string premiumStatus
datetime premiumActivatedAt
datetime premiumExpiresAt
string moderationStatus
number identityReportCount
number identityStrikeCount
string lastPaymentId
string lastOrderId
datetime lastPlanPurchaseAt
}
PLAN ||--o{ PENDING_ORDER : "defines"
PENDING_ORDER ||--|| PAYMENT : "generates"
PENDING_ORDER ||--|| GOVERNANCE_STATE : "activates"
```

**Diagram sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-599](file://meetzo/src/shared/meetzo-store.mjs#L531-L599)

**Section sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-599](file://meetzo/src/shared/meetzo-store.mjs#L531-L599)

## Architecture Overview
High-level billing architecture:

```mermaid
graph TB
Client["Client App"]
Workspace["AccountWorkspace"]
CreateRoute["create-order/route.ts"]
VerifyRoute["verify-payment/route.ts"]
Governance["meetzo-governance.mjs"]
Store["meetzo-store.mjs"]
Razorpay["Razorpay Orders API"]
Client --> Workspace
Workspace --> CreateRoute
Workspace --> VerifyRoute
CreateRoute --> Razorpay
CreateRoute --> Store
VerifyRoute --> Store
VerifyRoute --> Governance
```

**Diagram sources**
- [create-order/route.ts:1-63](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L63)
- [verify-payment/route.ts:1-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L44)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

## Detailed Component Analysis

### Order Creation Flow
```mermaid
flowchart TD
Start(["POST /api/billing/create-order"]) --> Validate["Validate uid and planId"]
Validate --> Keys["Check Razorpay keys"]
Keys --> Plan["Fetch plan by id"]
Plan --> CreateOrder["Create Razorpay order"]
CreateOrder --> Persist["rememberPendingOrder(...)"]
Persist --> Respond["Return ok, keyId, plan, order"]
Validate --> |Invalid| Err400["400 Unsupported billing request"]
Keys --> |Missing| Err503["503 Missing keys"]
Plan --> |Not found| Err404["404 Plan not found"]
```

**Diagram sources**
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)

**Section sources**
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)

### Payment Verification Flow
```mermaid
flowchart TD
Start(["POST /api/billing/verify-payment"]) --> Validate["Validate uid, orderId, paymentId, signature"]
Validate --> Secret["Check Razorpay secret"]
Secret --> Lookup["getPendingOrder(orderId)"]
Lookup --> Ownership{"Order belongs to user?"}
Ownership --> |No| Err404["404 Order lookup failed"]
Ownership --> |Yes| HMAC["Compute HMAC signature"]
HMAC --> Compare{"Signatures match?"}
Compare --> |No| Err400["400 Signature verification failed"]
Compare --> |Yes| Activate["activatePremiumPlan(orderId, paymentId)"]
Activate --> Patch["Return normalized governance patch"]
Validate --> |Missing fields| Err400
Secret --> |Missing| Err503
```

**Diagram sources**
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)

**Section sources**
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)

### Frontend Integration
The frontend initiates checkout and handles verification callbacks:

```mermaid
sequenceDiagram
participant UI as "AccountWorkspace"
participant API as "Billing API"
participant Checkout as "Razorpay Checkout"
participant Server as "Server"
UI->>API : POST /api/billing/create-order {uid, planId}
API-->>UI : {ok, keyId, plan, order}
UI->>Checkout : Initialize with order details
Checkout-->>UI : On success, return {razorpay_order_id, razorpay_payment_id, razorpay_signature}
UI->>API : POST /api/billing/verify-payment {uid, ...}
API-->>UI : {ok, message, patch, planId}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

## Dependency Analysis
- create-order/route.ts depends on:
  - Razorpay SDK for order creation
  - meetzo-governance.mjs for plan catalog and validation
  - meetzo-store.mjs for remembering pending orders
- verify-payment/route.ts depends on:
  - meetzo-store.mjs for pending order lookup and activation
  - meetzo-governance.mjs for building activated plan state

```mermaid
graph LR
CreateRoute["create-order/route.ts"] --> Governance["meetzo-governance.mjs"]
CreateRoute --> Store["meetzo-store.mjs"]
VerifyRoute["verify-payment/route.ts"] --> Store
VerifyRoute --> Governance
CreateRoute --> Razorpay["razorpay (SDK)"]
```

**Diagram sources**
- [create-order/route.ts:1-63](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L63)
- [verify-payment/route.ts:1-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L44)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [package.json:24-25](file://meetzo/package.json#L24-L25)

**Section sources**
- [create-order/route.ts:1-63](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L63)
- [verify-payment/route.ts:1-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L44)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)
- [package.json:24-25](file://meetzo/package.json#L24-L25)

## Performance Considerations
- Asynchronous writes: Store operations are queued to avoid race conditions and ensure atomicity.
- Local caching: Store reads are cached with TTL to reduce disk I/O.
- Minimal server-side computation: Signature verification and state updates are lightweight.
- Recommendations:
  - Monitor API latency and error rates for billing endpoints.
  - Consider adding circuit breakers for external Razorpay calls.
  - Use background tasks for long-running operations if scaling.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing Razorpay keys:
  - Symptom: 503 during order creation or payment verification.
  - Resolution: Ensure NEXT_PUBLIC_RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set in environment.
- Unsupported billing request:
  - Symptom: 400 when planId is invalid or uid is missing.
  - Resolution: Validate planId against premium plans and ensure uid is present.
- Plan not found:
  - Symptom: 404 when planId does not exist in catalog.
  - Resolution: Confirm planId matches premium_monthly or premium_yearly.
- Incomplete verification payload:
  - Symptom: 400 when any of uid, razorpay_order_id, razorpay_payment_id, or razorpay_signature is missing.
  - Resolution: Ensure frontend passes all required fields.
- Signature verification failed:
  - Symptom: 400 when HMAC signatures do not match.
  - Resolution: Verify server secret is correct and payload order matches orderId|paymentId concatenation.
- Order lookup failed for user:
  - Symptom: 404 when pending order does not exist or does not belong to the user.
  - Resolution: Confirm order was created under the same uid and not tampered with.

Environment configuration:
- Verify environment variables in deployment configuration match the expected keys.

**Section sources**
- [create-order/route.ts:15-24](file://meetzo/src/app/api/billing/create-order/route.ts#L15-L24)
- [verify-payment/route.ts:16-28](file://meetzo/src/app/api/billing/verify-payment/route.ts#L16-L28)
- [README.md:33-52](file://meetzo/README.md#L33-L52)
- [render.yaml:14-36](file://meetzo/render.yaml#L14-L36)

## Conclusion
Meetzo’s billing system integrates Razorpay for order creation and payment verification, with robust state management and governance normalization. The endpoints provide clear request/response schemas, strong error handling, and a straightforward activation flow. For production deployments, ensure proper environment configuration, monitor billing endpoints, and implement additional safeguards as needed.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Definitions

- POST /api/billing/create-order
  - Request body:
    - uid: string (required)
    - planId: string (required; premium_monthly or premium_yearly)
  - Response:
    - ok: boolean
    - keyId: string
    - plan: object (amount, currency, cycle, durationDays, priceLabel, shortLabel, description)
    - order: object (id, amount, currency, receipt)
  - Status codes:
    - 200 OK on success
    - 400 Bad Request for unsupported billing request
    - 404 Not Found for plan not found
    - 503 Service Unavailable for missing keys

- POST /api/billing/verify-payment
  - Request body:
    - uid: string (required)
    - razorpay_order_id: string (required)
    - razorpay_payment_id: string (required)
    - razorpay_signature: string (required)
  - Response:
    - ok: boolean
    - message: string
    - patch: object (normalized governance state)
    - planId: string
  - Status codes:
    - 200 OK on success
    - 400 Bad Request for incomplete payload or signature mismatch
    - 404 Not Found for order lookup failure
    - 503 Service Unavailable for missing secret

**Section sources**
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)

### Webhook Integration Patterns
- Current implementation uses client-side checkout callbacks and server-side verification.
- Recommended webhook pattern:
  - Configure Razorpay webhooks to notify your server of payment events.
  - Validate webhook signatures using the server secret.
  - Idempotently process events and update pending orders/payments.
  - Use the existing activation flow to finalize subscriptions.

[No sources needed since this section provides general guidance]

### Security Considerations and PCI Compliance
- Client-side checkout uses public key; sensitive secret remains server-side.
- Signature verification ensures integrity of payment callbacks.
- Store sensitive secrets in environment variables; do not expose to clients.
- Consider PCI SAQ A compliance for cardholder data handling; leverage hosted checkout to minimize scope.

[No sources needed since this section provides general guidance]

### Refund Processing
- Implement refund endpoints to reverse payments and update governance state.
- Use Razorpay refund APIs and mirror state changes in the payments list and user governance state.
- Ensure idempotency and audit trails for refunds.

[No sources needed since this section provides general guidance]

### Testing Approaches
- Unit tests for:
  - Plan validation and pricing calculation
  - Signature verification logic
  - Pending order persistence and activation
- Integration tests for:
  - End-to-end checkout flow
  - Error scenarios (missing keys, invalid signatures, invalid plans)
- Load tests for billing endpoints under expected traffic.

[No sources needed since this section provides general guidance]

### Monitoring Recommendations
- Track:
  - Request latency and error rates for billing endpoints
  - Payment success/failure ratios
  - Pending order age and cleanup
- Alert on:
  - Missing environment variables
  - HMAC signature mismatches
  - Excessive 5xx errors

[No sources needed since this section provides general guidance]