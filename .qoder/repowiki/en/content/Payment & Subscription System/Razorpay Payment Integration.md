# Razorpay Payment Integration

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [create-order route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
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
9. [Security Considerations](#security-considerations)
10. [Practical Examples](#practical-examples)
11. [Conclusion](#conclusion)

## Introduction
This document explains how the application integrates the Razorpay payment gateway for premium memberships. It covers:
- Order creation and payment intent generation
- Amount calculation and currency handling
- Order metadata and receipts
- Payment verification via signature validation
- Webhook handling and transaction status updates
- Client-side payment form integration and secure processing
- Practical scenarios: successful payments, failures, and partial payments
- Error handling, retries, and recovery strategies
- Security considerations including API key management and PCI compliance

## Project Structure
The payment integration spans three primary areas:
- Server-side API endpoints for order creation and payment verification
- Client-side integration in the account workspace
- Shared governance and store modules for plan catalog, state transitions, and persistence

```mermaid
graph TB
subgraph "Client"
AW["AccountWorkspace<br/>Client-side integration"]
end
subgraph "Server"
CO["create-order route.ts"]
VP["verify-payment route.ts"]
end
subgraph "Shared Modules"
MG["meetzo-governance.mjs"]
MS["meetzo-store.mjs"]
end
subgraph "Razorpay"
SDK["Razorpay SDK"]
end
AW --> CO
CO --> SDK
AW --> VP
VP --> MS
CO --> MG
CO --> MS
```

**Diagram sources**
- [create-order route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [verify-payment route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

**Section sources**
- [README.md:1-113](file://README.md#L1-L113)
- [package.json:24-25](file://package.json#L24-L25)

## Core Components
- Order Creation Endpoint: Creates a Razorpay order, persists a pending order, and returns client-ready metadata.
- Payment Verification Endpoint: Validates the payment signature server-side and activates the premium plan.
- Client Integration: Dynamically loads the Razorpay checkout script, initiates the hosted checkout, and handles callbacks.
- Plan Catalog and State Management: Provides plan definitions, amounts, currencies, and governs state transitions upon payment.

**Section sources**
- [create-order route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-600](file://meetzo/src/shared/meetzo-store.mjs#L531-L600)

## Architecture Overview
End-to-end flow:
1. Client selects a premium plan and triggers checkout.
2. Client requests an order from the server.
3. Server creates a Razorpay order and stores a pending order locally.
4. Client opens Razorpay hosted checkout with returned order metadata.
5. On successful payment, Razorpay invokes the client callback.
6. Client posts payment details to the verification endpoint.
7. Server validates the signature and activates the premium plan.

```mermaid
sequenceDiagram
participant U as "User"
participant C as "Client (AccountWorkspace)"
participant S as "Server (create-order)"
participant RZ as "Razorpay"
participant V as "Server (verify-payment)"
U->>C : Select premium plan
C->>S : POST /api/billing/create-order
S-->>C : {keyId, order, plan}
C->>RZ : Open hosted checkout with order details
RZ-->>C : Payment success callback
C->>V : POST /api/billing/verify-payment
V-->>C : {ok, message, patch}
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)

## Detailed Component Analysis

### Order Creation Endpoint
Responsibilities:
- Validate request payload and plan eligibility
- Initialize Razorpay SDK with server-side keys
- Build receipt and metadata
- Call Razorpay orders API to create an order
- Persist pending order with metadata
- Return order and client-ready key to the client

Key behaviors:
- Uses plan catalog to derive amount and currency
- Generates a unique receipt per order
- Stores pending order keyed by orderId for verification

```mermaid
flowchart TD
Start(["POST /api/billing/create-order"]) --> Validate["Validate uid and planId"]
Validate --> PlanCheck{"Is plan premium?"}
PlanCheck --> |No| BadReq["Return 400 Unsupported billing request"]
PlanCheck --> |Yes| KeysCheck{"Server keys present?"}
KeysCheck --> |No| EnvErr["Return 503 Missing keys"]
KeysCheck --> |Yes| FetchPlan["Fetch plan by id"]
FetchPlan --> PlanFound{"Plan exists?"}
PlanFound --> |No| NotFound["Return 404 Plan not found"]
PlanFound --> |Yes| CreateOrder["Create Razorpay order"]
CreateOrder --> StorePending["Persist pending order"]
StorePending --> ReturnOk["Return {keyId, order, plan}"]
```

**Diagram sources**
- [create-order route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [meetzo-governance.mjs:82-88](file://meetzo/src/shared/meetzo-governance.mjs#L82-L88)
- [meetzo-store.mjs:531-544](file://meetzo/src/shared/meetzo-store.mjs#L531-L544)

**Section sources**
- [create-order route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-544](file://meetzo/src/shared/meetzo-store.mjs#L531-L544)

### Payment Verification Endpoint
Responsibilities:
- Validate incoming verification payload
- Load server-side key secret
- Retrieve and validate pending order ownership
- Compute HMAC-SHA256 signature from received order and payment ids
- Compare computed signature with provided signature
- Activate premium plan and update state

```mermaid
flowchart TD
Start(["POST /api/billing/verify-payment"]) --> Validate["Validate uid, orderId, paymentId, signature"]
Validate --> PayloadOK{"Payload complete?"}
PayloadOK --> |No| BadReq["Return 400 Incomplete payload"]
PayloadOK --> |Yes| KeysCheck{"Server key secret present?"}
KeysCheck --> |No| EnvErr["Return 503 Missing secret"]
KeysCheck --> |Yes| Lookup["Lookup pending order by orderId"]
Lookup --> Found{"Order found and belongs to uid?"}
Found --> |No| NotFound["Return 404 Order lookup failed"]
Found --> |Yes| Compute["Compute HMAC-SHA256('orderId|paymentId')"]
Compute --> Compare{"Signatures equal?"}
Compare --> |No| SigFail["Return 400 Signature verification failed"]
Compare --> |Yes| Activate["Activate premium plan and persist"]
Activate --> ReturnOk["Return {ok, message, patch, planId}"]
```

**Diagram sources**
- [verify-payment route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)

**Section sources**
- [verify-payment route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)

### Client-Side Integration
Responsibilities:
- Dynamically load the Razorpay checkout script
- Request an order from the server
- Instantiate Razorpay checkout with returned metadata
- Handle onsuccess callback to verify payment on the server
- Refresh user profile and show success message

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Server"
participant RZ as "Razorpay"
C->>S : POST /api/billing/create-order
S-->>C : {keyId, order, plan}
C->>RZ : new Razorpay({...}) and open()
RZ-->>C : handler({ razorpay_order_id, razorpay_payment_id, razorpay_signature })
C->>S : POST /api/billing/verify-payment
S-->>C : {ok, message, patch}
C->>C : refreshProfile() and show success
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order route.ts:10-62](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L62)
- [verify-payment route.ts:9-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L43)

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)

### Plan Catalog and State Management
- Plan catalog defines premium monthly and yearly plans with amount and currency.
- State normalization and activation builds governance state with expiry and flags.
- Pending order persistence ensures verification can occur against the correct order.

```mermaid
classDiagram
class PlanCatalog {
+premium_monthly
+premium_yearly
}
class GovernanceState {
+planTier
+premiumStatus
+premiumActivatedAt
+premiumExpiresAt
+canUseGenderFilter
+canUseSpecialReports
}
class PendingOrder {
+uid
+planId
+amount
+currency
+receipt
+status
}
PlanCatalog --> GovernanceState : "buildActivatedPlanState()"
PendingOrder --> GovernanceState : "activatePremiumPlan()"
```

**Diagram sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [meetzo-store.mjs:557-599](file://meetzo/src/shared/meetzo-store.mjs#L557-L599)

**Section sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [meetzo-store.mjs:531-599](file://meetzo/src/shared/meetzo-store.mjs#L531-L599)

## Dependency Analysis
- Client depends on the server for order creation and verification.
- Server depends on the Razorpay SDK and local store for pending orders and state updates.
- Plan catalog and governance modules define business rules for amounts, currencies, and state transitions.

```mermaid
graph LR
AW["AccountWorkspace.tsx"] --> CO["create-order route.ts"]
AW --> VP["verify-payment route.ts"]
CO --> MG["meetzo-governance.mjs"]
CO --> MS["meetzo-store.mjs"]
VP --> MS
CO --> RZ["Razorpay SDK"]
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order route.ts:1-10](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L10)
- [verify-payment route.ts:1-10](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L10)
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-store.mjs:531-599](file://meetzo/src/shared/meetzo-store.mjs#L531-L599)

**Section sources**
- [package.json:24-25](file://package.json#L24-L25)
- [README.md:47-48](file://README.md#L47-L48)

## Performance Considerations
- Minimize synchronous disk writes by batching and using queued writes in the store module.
- Cache frequently accessed plan data in memory to avoid repeated reads.
- Ensure the hosted checkout is loaded only once and reused across sessions.
- Use short-lived pending orders and clear stale entries periodically.

## Troubleshooting Guide
Common issues and resolutions:
- Missing server keys: The order creation endpoint returns a service unavailable error when keys are missing. Ensure environment variables are set.
- Incomplete verification payload: The verification endpoint returns a bad request if any required field is missing.
- Signature mismatch: Indicates tampering or incorrect server-side computation. Verify the key secret and payload concatenation.
- Pending order not found: Occurs when orderId does not belong to the requesting uid or is missing. Confirm the order was created and the uid matches.
- Client script load failure: The client dynamically loads the checkout script; network errors or CSP policies may block it.

Operational checks:
- Confirm environment variables for Razorpay keys are present in the deployment environment.
- Validate plan catalog and amounts before enabling checkout.
- Monitor verification endpoint logs for signature mismatches and missing orders.

**Section sources**
- [create-order route.ts:19-24](file://meetzo/src/app/api/billing/create-order/route.ts#L19-L24)
- [verify-payment route.ts:16-28](file://meetzo/src/app/api/billing/verify-payment/route.ts#L16-L28)
- [account-workspace.tsx:85-112](file://meetzo/src/components/account-workspace.tsx#L85-L112)

## Security Considerations
- API key management:
  - Store the Razorpay key secret in server-side environment variables only.
  - Never expose the key secret in client code or browser.
- Signature verification:
  - Always compute HMAC-SHA256 on the server using the key secret.
  - Reject any payment whose signature does not match the expected value.
- PCI compliance:
  - Use Razorpay’s hosted checkout to avoid handling cardholder data on your servers.
  - Do not log sensitive payment data.
- Data integrity:
  - Persist pending orders with uid and plan metadata to prevent unauthorized activation.
  - Normalize and validate all inputs before processing.

**Section sources**
- [create-order route.ts:7-8](file://meetzo/src/app/api/billing/create-order/route.ts#L7-L8)
- [verify-payment route.ts:7-22](file://meetzo/src/app/api/billing/verify-payment/route.ts#L7-L22)
- [account-workspace.tsx:317-360](file://meetzo/src/components/account-workspace.tsx#L317-L360)

## Practical Examples

### Successful Payment
- Client requests an order and receives {keyId, order, plan}.
- Client opens hosted checkout and completes payment.
- Client calls verification endpoint with payment details.
- Server validates signature and activates premium plan.
- Client refreshes profile and displays success.

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [verify-payment route.ts:36-43](file://meetzo/src/app/api/billing/verify-payment/route.ts#L36-L43)

### Failed Transaction
- Client opens checkout but cancels or payment fails.
- No verification call is made; pending order remains for diagnostics.
- Client can retry by selecting the plan again.

**Section sources**
- [account-workspace.tsx:342-358](file://meetzo/src/components/account-workspace.tsx#L342-L358)

### Partial Payments
- Razorpay does not support split or partial payments for a single order in this integration.
- If a partial capture is required, configure it in Razorpay and adjust server-side logic accordingly.

[No sources needed since this section provides general guidance]

## Conclusion
The integration leverages server-side order creation and verification to securely process premium subscriptions. By validating signatures, persisting pending orders, and using Razorpay’s hosted checkout, the system maintains PCI-friendly practices and robust error handling. Extending the integration to support webhooks would further enhance reliability and auditability.