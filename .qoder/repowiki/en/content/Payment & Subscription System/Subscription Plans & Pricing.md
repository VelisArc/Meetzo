# Subscription Plans & Pricing

<cite>
**Referenced Files in This Document**
- [page.tsx](file://meetzo/src/app/account/membership/page.tsx)
- [account-workspace.tsx](file://meetzo/src/components/account-workspace.tsx)
- [create-order/route.ts](file://meetzo/src/app/api/billing/create-order/route.ts)
- [verify-payment/route.ts](file://meetzo/src/app/api/billing/verify-payment/route.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [state/route.ts](file://meetzo/src/app/api/account/state/route.ts)
- [profile/route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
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
This document explains the subscription plans and pricing structure for the platform, focusing on the monthly Rs 99 and yearly Rs 999 premium plans. It covers plan features, billing cycles, plan switching, membership page implementation, real-time pricing display, integration with the account workspace, and renewal/proration behavior. Practical examples demonstrate upgrades, downgrades, and cancellations, along with billing frequency options.

## Project Structure
The subscription system spans frontend UI, backend APIs, and shared governance/store modules:
- Membership page entry point renders the account workspace with the membership section.
- The account workspace implements the plan selection UI and handles Razorpay checkout.
- Backend billing APIs create orders and verify payments.
- Governance and store modules define plan catalogs, compute expiry, and manage user state transitions.

```mermaid
graph TB
subgraph "Frontend"
MP["Membership Page<br/>page.tsx"]
AW["Account Workspace<br/>account-workspace.tsx"]
end
subgraph "Backend APIs"
CO["Create Order<br/>create-order/route.ts"]
VP["Verify Payment<br/>verify-payment/route.ts"]
AS["Account State<br/>state/route.ts"]
AP["Profile Patch<br/>profile/route.ts"]
end
subgraph "Shared Modules"
MG["Governance<br/>meetzo-governance.mjs"]
MS["Store<br/>meetzo-store.mjs"]
end
subgraph "External Services"
RP["Razorpay"]
end
MP --> AW
AW --> CO
AW --> VP
CO --> RP
VP --> MS
MS --> MG
AS --> MG
AS --> MS
AP --> MS
```

**Diagram sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:121-800](file://meetzo/src/components/account-workspace.tsx#L121-L800)
- [create-order/route.ts:1-64](file://meetzo/src/app/api/billing/create-order/route.ts#L1-L64)
- [verify-payment/route.ts:1-45](file://meetzo/src/app/api/billing/verify-payment/route.ts#L1-L45)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:1-666](file://meetzo/src/shared/meetzo-store.mjs#L1-L666)
- [state/route.ts:1-21](file://meetzo/src/app/api/account/state/route.ts#L1-L21)
- [profile/route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)

**Section sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:121-800](file://meetzo/src/components/account-workspace.tsx#L121-L800)

## Core Components
- Plan catalog defines free, monthly premium, and yearly premium tiers with amounts, currencies, cycles, and labels.
- Premium plan IDs enable validation of premium subscriptions.
- Governance state tracks plan tier, billing status, expiry, and feature access flags.
- Store manages persistence of user governance state, pending orders, and payments.

Key plan details:
- Monthly Premium: Rs 99/month, 30-day cycle.
- Yearly Premium: Rs 999/year, 365-day cycle.
- Free tier remains forever with limited access.

Feature access controlled by governance:
- Gender filters enabled only when premium is active and moderation status is clear.
- Special reporting features enabled for premium users under clear moderation.

**Section sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:64-154](file://meetzo/src/shared/meetzo-governance.mjs#L64-L154)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

## Architecture Overview
End-to-end flow for subscription creation and activation:
1. User selects a plan in the membership section of the account workspace.
2. Frontend requests a secure order creation from the backend.
3. Backend validates plan and creates a Razorpay order, persists a pending order, and returns order metadata.
4. Frontend opens Razorpay checkout with the order details.
5. After successful payment, frontend verifies the payment signature with the backend.
6. Backend activates the premium plan, updates governance state, and records payment.

```mermaid
sequenceDiagram
participant U as "User"
participant AW as "Account Workspace"
participant CO as "Create Order API"
participant RP as "Razorpay"
participant VP as "Verify Payment API"
participant ST as "Store"
participant GV as "Governance"
U->>AW : Select plan (monthly/yearly)
AW->>CO : POST /api/billing/create-order {uid, planId}
CO-->>AW : {order, keyId, plan}
AW->>RP : Open checkout with order details
RP-->>AW : Payment confirmation
AW->>VP : POST /api/billing/verify-payment {uid, razorpay_*}
VP->>ST : activatePremiumPlan(orderId, paymentId)
ST->>GV : buildActivatedPlanState(planId, meta)
GV-->>ST : normalized governance state
ST-->>VP : {state, planId}
VP-->>AW : {ok, message, patch}
AW->>AW : refreshProfile() and show success
```

**Diagram sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

## Detailed Component Analysis

### Membership Page and Plan Selection UI
- The membership page renders the account workspace with the membership section.
- The workspace displays two plan cards: monthly premium and yearly premium.
- Each card shows plan label, price label, and description.
- On selection, the workspace initiates checkout via Razorpay.

Real-time pricing and plan switching:
- Pricing labels are derived from the plan catalog and shown directly in the UI.
- Plan switching is supported by selecting a different plan card; the checkout flow reuses the same endpoints.

```mermaid
flowchart TD
Start(["Open Membership Section"]) --> RenderPlans["Render Premium Cards<br/>Monthly & Yearly"]
RenderPlans --> SelectPlan{"User selects a plan"}
SelectPlan --> InitiateCheckout["Initiate Razorpay Checkout"]
InitiateCheckout --> CreateOrder["POST /api/billing/create-order"]
CreateOrder --> OpenCheckout["Open Razorpay Checkout"]
OpenCheckout --> VerifyPayment["POST /api/billing/verify-payment"]
VerifyPayment --> ActivatePlan["activatePremiumPlan()"]
ActivatePlan --> RefreshProfile["refreshProfile()"]
RefreshProfile --> Success["Show success message"]
```

**Diagram sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:708-750](file://meetzo/src/components/account-workspace.tsx#L708-L750)
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [verify-payment/route.ts:9-44](file://meetzo/src/app/api/billing/verify-payment/route.ts#L9-L44)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

**Section sources**
- [page.tsx:1-6](file://meetzo/src/app/account/membership/page.tsx#L1-L6)
- [account-workspace.tsx:708-750](file://meetzo/src/components/account-workspace.tsx#L708-L750)

### Billing Cycle Management and Expiry Calculation
- Plan expiry is calculated by adding the plan’s duration days to the activation date.
- Governance normalization ensures premium status flips to expired when the expiry date passes.
- Feature access flags (gender filters, special reports) depend on active premium and clear moderation status.

```mermaid
flowchart TD
A["User purchases premium"] --> B["buildActivatedPlanState(planId)"]
B --> C["calculatePlanExpiry(planId, activatedAt)"]
C --> D["Set premiumExpiresAt"]
D --> E["normalizeGovernanceState()"]
E --> F{"Is premium active AND not expired?"}
F --> |Yes| G["canUseGenderFilter = true"]
F --> |No| H["canUseGenderFilter = false"]
```

**Diagram sources**
- [meetzo-governance.mjs:94-104](file://meetzo/src/shared/meetzo-governance.mjs#L94-L104)
- [meetzo-governance.mjs:134-154](file://meetzo/src/shared/meetzo-governance.mjs#L134-L154)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)

**Section sources**
- [meetzo-governance.mjs:94-104](file://meetzo/src/shared/meetzo-governance.mjs#L94-L104)
- [meetzo-governance.mjs:134-154](file://meetzo/src/shared/meetzo-governance.mjs#L134-L154)

### Plan Switching Capabilities
- Users can switch between monthly and yearly plans at any time.
- Switching triggers a new order creation with the selected plan ID.
- No proration logic is implemented in the backend; switching simply creates a new subscription period aligned with the chosen plan.

Practical examples:
- Upgrade from free to monthly premium: select monthly card, complete checkout, governance state updates to active monthly.
- Downgrade from yearly to monthly: select monthly card, complete checkout, governance state updates to active monthly with new expiry.
- Cancel and retain access until expiry: cancel does not refund; access continues until premiumExpiresAt.

Note: The codebase does not implement proration or mid-cycle refunds. Renewals occur at the end of the current billing period.

**Section sources**
- [account-workspace.tsx:310-365](file://meetzo/src/components/account-workspace.tsx#L310-L365)
- [create-order/route.ts:10-63](file://meetzo/src/app/api/billing/create-order/route.ts#L10-L63)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

### Real-Time Pricing Calculations and Display
- Pricing labels are defined in the plan catalog and rendered directly in the membership UI.
- The workspace reads plan metadata from the backend order creation response to prefill Razorpay checkout details.

**Section sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [account-workspace.tsx:318-360](file://meetzo/src/components/account-workspace.tsx#L318-L360)

### Integration with Account Workspace
- Authentication state is managed by the auth provider, which loads user profile and governance patches.
- The account workspace uses the auth context to access user and profile data.
- After payment verification, the workspace refreshes the profile to reflect premium activation.

```mermaid
sequenceDiagram
participant AP as "AuthProvider"
participant AW as "Account Workspace"
participant AS as "Account State API"
participant ST as "Store"
participant GV as "Governance"
AP->>AS : GET /api/account/state?uid
AS->>ST : getUserGovernancePatch(uid)
ST->>GV : normalizeGovernanceState()
GV-->>ST : normalized state
ST-->>AS : patch
AS-->>AP : {ok, patch}
AP-->>AW : {user, profile}
AW->>AW : refreshProfile() after payment
```

**Diagram sources**
- [auth-provider.tsx:125-156](file://meetzo/src/components/auth-provider.tsx#L125-L156)
- [state/route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:256-267](file://meetzo/src/shared/meetzo-store.mjs#L256-L267)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [auth-provider.tsx:125-156](file://meetzo/src/components/auth-provider.tsx#L125-L156)
- [state/route.ts:5-20](file://meetzo/src/app/api/account/state/route.ts#L5-L20)
- [meetzo-store.mjs:256-267](file://meetzo/src/shared/meetzo-store.mjs#L256-L267)

### Subscription Tiers, Feature Access Levels, and Premium Benefits
- Free tier: Forever access with limited features.
- Premium Monthly: Unlock gender filters, premium reporting, and stronger controls for 30 days.
- Premium Yearly: Same premium benefits with a lower effective yearly cost.

Feature access controlled by governance:
- Gender filters enabled only when premium is active and moderation status is clear.
- Special reporting features enabled for premium users under clear moderation.

**Section sources**
- [meetzo-governance.mjs:1-35](file://meetzo/src/shared/meetzo-governance.mjs#L1-L35)
- [meetzo-governance.mjs:134-154](file://meetzo/src/shared/meetzo-governance.mjs#L134-L154)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

## Dependency Analysis
The billing flow depends on:
- Razorpay SDK loaded in the browser for checkout.
- Backend APIs for order creation and payment verification.
- Governance and store modules for state transitions and persistence.

```mermaid
graph LR
AW["Account Workspace"] --> CO["Create Order API"]
AW --> VP["Verify Payment API"]
CO --> RP["Razorpay"]
VP --> ST["Store"]
ST --> GV["Governance"]
AS["Account State API"] --> ST
AP["Profile API"] --> ST
```

**Diagram sources**
- [account-workspace.tsx:85-112](file://meetzo/src/components/account-workspace.tsx#L85-L112)
- [create-order/route.ts:32-46](file://meetzo/src/app/api/billing/create-order/route.ts#L32-L46)
- [verify-payment/route.ts:24-36](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L36)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [state/route.ts:12-19](file://meetzo/src/app/api/account/state/route.ts#L12-L19)
- [profile/route.ts:14-16](file://meetzo/src/app/api/account/profile/route.ts#L14-L16)

**Section sources**
- [account-workspace.tsx:85-112](file://meetzo/src/components/account-workspace.tsx#L85-L112)
- [create-order/route.ts:32-46](file://meetzo/src/app/api/billing/create-order/route.ts#L32-L46)
- [verify-payment/route.ts:24-36](file://meetzo/src/app/api/billing/verify-payment/route.ts#L24-L36)
- [meetzo-store.mjs:557-600](file://meetzo/src/shared/meetzo-store.mjs#L557-L600)

## Performance Considerations
- Razorpay checkout is loaded dynamically to minimize initial bundle size.
- Pending orders are persisted to avoid race conditions during payment verification.
- Governance state normalization ensures consistent feature flags and avoids redundant computations.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing Razorpay keys: Order creation returns a service unavailable error if keys are missing.
- Unsupported billing request: Plan validation rejects non-premium plan IDs.
- Payment signature verification failure: Verify endpoint checks HMAC signature and rejects invalid signatures.
- Order lookup failure: Verify endpoint validates order ownership and existence.
- Missing environment configuration: Auth provider warns about missing Firebase credentials.

**Section sources**
- [create-order/route.ts:19-24](file://meetzo/src/app/api/billing/create-order/route.ts#L19-L24)
- [create-order/route.ts:15-17](file://meetzo/src/app/api/billing/create-order/route.ts#L15-L17)
- [verify-payment/route.ts:20-22](file://meetzo/src/app/api/billing/verify-payment/route.ts#L20-L22)
- [verify-payment/route.ts:26-28](file://meetzo/src/app/api/billing/verify-payment/route.ts#L26-L28)
- [verify-payment/route.ts:32-34](file://meetzo/src/app/api/billing/verify-payment/route.ts#L32-L34)
- [auth-provider.tsx:381-389](file://meetzo/src/components/auth-provider.tsx#L381-L389)

## Conclusion
The subscription system provides clear monthly and yearly premium plans with straightforward upgrade/downgrade flows. Pricing is transparent, and the UI reflects plan details in real time. Renewals occur at the end of the current billing period without proration. The integration with the account workspace ensures seamless membership management, and governance logic enforces feature access based on active premium and moderation status.