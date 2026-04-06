# Profile Data Model

<cite>
**Referenced Files in This Document**
- [profile.ts](file://meetzo/src/types/profile.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/account/profile/route.ts)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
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
This document defines the UserProfile data model used by the Meetzo platform. It covers the complete schema, field types, validation rules, defaults, and relationships between verification and premium features. It also explains how the profile integrates with the verification workflow and governance (billing and moderation) systems.

## Project Structure
The profile model is defined in a dedicated TypeScript module and consumed by the frontend, API routes, and persistence layer.

```mermaid
graph TB
subgraph "Types"
P["profile.ts<br/>UserProfile, enums, helpers"]
V["verification.ts<br/>VerificationSession types"]
end
subgraph "Frontend"
AP["auth-provider.tsx<br/>reads/writes profile"]
IVS["identity-verification-studio.tsx<br/>UI for verification"]
end
subgraph "API"
PR["/api/account/profile/route.ts<br/>PATCH endpoint"]
end
subgraph "Persistence"
MS["meetzo-store.mjs<br/>in-memory store + FS"]
MG["meetzo-governance.mjs<br/>billing/moderation state"]
end
P --> AP
V --> IVS
AP --> PR
PR --> MS
MS --> MG
MG --> AP
```

**Diagram sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [auth-provider.tsx:72-156](file://meetzo/src/components/auth-provider.tsx#L72-L156)
- [identity-verification-studio.tsx:66-216](file://meetzo/src/components/identity-verification-studio.tsx#L66-L216)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [auth-provider.tsx:72-156](file://meetzo/src/components/auth-provider.tsx#L72-L156)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Core Components
- UserProfile: The primary user profile schema with identity, verification, premium, moderation, and audit fields.
- Enums: ProfileGender, MatchPreference, VerificationStatus, BillingPlan, PremiumStatus, ModerationStatus.
- Helpers: Default creation, normalization, and serialization helpers for safe updates and persistence.

**Section sources**
- [profile.ts:4-42](file://meetzo/src/types/profile.ts#L4-L42)
- [profile.ts:50-127](file://meetzo/src/types/profile.ts#L50-L127)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

## Architecture Overview
The profile lifecycle spans UI, API, persistence, and governance:

```mermaid
sequenceDiagram
participant UI as "auth-provider.tsx"
participant API as "/api/account/profile/route.ts"
participant Store as "meetzo-store.mjs"
participant Gov as "meetzo-governance.mjs"
UI->>UI : "normalizeProfile(default + server + local)"
UI->>API : "POST /api/account/profile {uid, changes}"
API->>Store : "upsertUserProfilePatch(uid, changes)"
Store->>Store : "mergeUserProfilePatch() + normalizeProfilePatch()"
Store-->>API : "patch"
API-->>UI : "{ok, patch}"
Note over Store,Gov : "Governance state affects premium features"
Store->>Gov : "applyModerationThresholds()/buildActivatedPlanState()"
Gov-->>Store : "normalized governance state"
```

**Diagram sources**
- [auth-provider.tsx:72-156](file://meetzo/src/components/auth-provider.tsx#L72-L156)
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Detailed Component Analysis

### UserProfile Schema Definition
The UserProfile type defines the canonical shape of a user’s profile. Below are the fields grouped by category with types, constraints, and defaults.

- Identity
  - uid: string (primary key)
  - email: string | null
  - fullName: string
  - gender: ProfileGender | null
  - matchPreference: MatchPreference
- Verification
  - isVerified: boolean
  - verificationStatus: VerificationStatus
  - verificationMethod: string | null
  - verificationNote: string | null
  - verificationConfidence: number | null
  - verificationCompletedAt: string | null
  - verificationPhotoPath: string | null
  - verificationVideoPath: string | null
  - verificationVideoUrl: string | null
- Identity Controls
  - avatarUrl: string | null
  - avatarLocked: boolean
- Premium/Billing
  - planTier: BillingPlan
  - premiumStatus: PremiumStatus
  - premiumActivatedAt: string | null
  - premiumExpiresAt: string | null
  - canUseGenderFilter: boolean
  - canUseSpecialReports: boolean
- Moderation
  - moderationStatus: ModerationStatus
  - moderationSummary: string | null
  - verificationSuspendedAt: string | null
  - bannedAt: string | null
  - identityReportCount: number
  - identityStrikeCount: number
- Audit
  - createdAt: string
  - updatedAt: string

Constraints and defaults:
- Defaults are applied by createDefaultProfile() for new users.
- Normalization ensures only allowed enum values and sanitized types.
- Timestamps are ISO strings; createdAt is preserved on updates, updatedAt is set on each change.

Validation rules:
- Enum constraints enforced by helper functions and runtime checks.
- Numeric fields validated with finite checks.
- String fields validated for presence and type.
- Premium feature flags derived from governance state.

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [profile.ts:50-85](file://meetzo/src/types/profile.ts#L50-L85)
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)

### Type System and Enums
- ProfileGender: woman | man | non_binary | prefer_not_to_say
- MatchPreference: everyone | women | men
- VerificationStatus: unverified | failed | verified
- BillingPlan: free | premium_monthly | premium_yearly
- PremiumStatus: inactive | active | expired
- ModerationStatus: clear | verification_suspended | banned

These enums define strict boundaries for profile updates and governance decisions.

**Section sources**
- [profile.ts:1-9](file://meetzo/src/types/profile.ts#L1-L9)

### Helper Functions and Data Validation Logic
- createDefaultProfile(): Initializes a new profile with safe defaults and timestamps.
- normalizeProfile(): Merges partial updates with defaults, validates enums, and sanitizes types.
- toPersistedProfile(): Produces a minimal persisted subset of fields for storage.

Normalization highlights:
- Gender and match preference constrained to allowed values.
- Verification status restricted to verified/failed/unverified.
- Premium tier and status constrained to allowed values.
- Moderation status constrained to allowed values.
- Numeric counts coerced to integers; timestamps coerced to ISO strings.

**Section sources**
- [profile.ts:50-85](file://meetzo/src/types/profile.ts#L50-L85)
- [profile.ts:87-127](file://meetzo/src/types/profile.ts#L87-L127)
- [profile.ts:129-150](file://meetzo/src/types/profile.ts#L129-L150)

### Relationship Between Verification Fields and Premium Features
Verification and premium features are coordinated through governance state:

- Verification outcomes update verification fields and can trigger moderation actions.
- Governance state determines whether premium features (gender filters, special reports) are unlocked.
- Premium activation sets planTier, premiumStatus, and expiry dates; governance derives feature flags.

```mermaid
flowchart TD
Start(["Verification Outcome"]) --> UpdateProfile["Update verification fields<br/>verificationStatus, method, confidence, completedAt"]
UpdateProfile --> ApplyGovernance["Apply governance rules<br/>buildActivatedPlanState() / applyModerationThresholds()"]
ApplyGovernance --> Flags{"Premium active and moderation clear?"}
Flags --> |Yes| Unlock["Set canUseGenderFilter=true<br/>canUseSpecialReports=true"]
Flags --> |No| Lock["Keep flags false"]
Unlock --> Persist["Persist governance + profile"]
Lock --> Persist
```

**Diagram sources**
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [meetzo-store.mjs:511-529](file://meetzo/src/shared/meetzo-store.mjs#L511-L529)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)
- [meetzo-store.mjs:511-529](file://meetzo/src/shared/meetzo-store.mjs#L511-L529)
- [meetzo-governance.mjs:160-179](file://meetzo/src/shared/meetzo-governance.mjs#L160-L179)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

### API Workflow for Profile Updates
The profile PATCH endpoint accepts uid and changes, validates inputs, and persists the patch.

```mermaid
sequenceDiagram
participant Client as "auth-provider.tsx"
participant API as "POST /api/account/profile"
participant Store as "upsertUserProfilePatch()"
Client->>API : "{uid, changes}"
API->>API : "validate uid and changes"
API->>Store : "mergeUserProfilePatch(uid, changes)"
Store-->>API : "patch"
API-->>Client : "{ok, patch}"
```

**Diagram sources**
- [route.ts:5-16](file://meetzo/src/app/api/account/profile/route.ts#L5-L16)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)

**Section sources**
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-store.mjs:92-104](file://meetzo/src/shared/meetzo-store.mjs#L92-L104)

### Verification Session Types
Verification sessions are separate from profiles but influence them. The session snapshot includes status, timestamps, and confidence metrics.

- VerificationSessionStatus: pending | verified | failed | expired | cancelled
- VerificationSessionSnapshot: id, uid, token?, requestedGender, status, timestamps, completion/failure metadata, method, confidence, startedFrom

These types support the verification UI and server flows.

**Section sources**
- [verification.ts:1-21](file://meetzo/src/types/verification.ts#L1-L21)

### Examples of Profile Objects in Different States
Below are representative states. These illustrate typical transitions during the user journey.

- New user (default)
  - uid, email, fullName, gender=null, matchPreference="everyone"
  - isVerified=false, verificationStatus="unverified"
  - avatarUrl=null, avatarLocked=false
  - planTier="free", premiumStatus="inactive", canUseGenderFilter=false, canUseSpecialReports=false
  - moderationStatus="clear", identityReportCount=0, identityStrikeCount=0
  - createdAt, updatedAt set to initial timestamp

- Verified user
  - isVerified=true, verificationStatus="verified"
  - verificationMethod, verificationConfidence, verificationCompletedAt populated
  - avatarLocked=true, avatarUrl may be set
  - Moderation remains clear unless reports trigger suspension/ban

- Premium subscriber
  - planTier="premium_monthly" or "premium_yearly"
  - premiumStatus="active", premiumActivatedAt, premiumExpiresAt set
  - canUseGenderFilter=true, canUseSpecialReports=true (subject to moderation)

- Moderated user
  - moderationStatus="verification_suspended" or "banned"
  - verificationSuspendedAt, bannedAt set
  - canUseGenderFilter=false, canUseSpecialReports=false

- Expired subscription
  - premiumStatus="expired" if premiumExpiresAt < now
  - canUseGenderFilter=false, canUseSpecialReports=false

**Section sources**
- [profile.ts:50-85](file://meetzo/src/types/profile.ts#L50-L85)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)
- [meetzo-store.mjs:452-509](file://meetzo/src/shared/meetzo-store.mjs#L452-L509)

### Purpose of Each Field in the User Journey
- uid: Unique identifier for the user across systems.
- email: Optional; used for identity and communication.
- fullName: Display name; editable by the user.
- gender: Self-selected identity; influences verification and matching.
- matchPreference: Who the user wants to match with.
- isVerified: Boolean flag indicating successful identity verification.
- verificationStatus: Current verification state; drives moderation and premium unlocks.
- verificationMethod: Provider or method used for verification.
- verificationNote: Human-readable result or reason.
- verificationConfidence: Numerical confidence score from verification.
- verificationCompletedAt: Timestamp of completion.
- verificationPhotoPath/verificationVideoPath/verificationVideoUrl: Paths/URLs for media assets.
- avatarUrl/avatarLocked: Avatar management and locking after verification.
- planTier: Current billing plan.
- premiumStatus: Subscription lifecycle state.
- premiumActivatedAt/premiumExpiresAt: Subscription timing.
- canUseGenderFilter/canUseSpecialReports: Feature flags derived from governance.
- moderationStatus/moderationSummary: Moderation state and summary.
- verificationSuspendedAt/bannedAt: Timestamps for moderation actions.
- identityReportCount/identityStrikeCount: Moderation counters.
- createdAt/updatedAt: Audit trail.

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Dependency Analysis
- profile.ts depends on verification.ts for session types in UI components.
- auth-provider.tsx consumes profile.ts and interacts with the API and persistence layer.
- meetzo-store.mjs encapsulates profile persistence and merges updates safely.
- meetzo-governance.mjs governs premium features and moderation states that affect profile flags.

```mermaid
graph LR
PT["profile.ts"] --> AP["auth-provider.tsx"]
VT["verification.ts"] --> IVS["identity-verification-studio.tsx"]
AP --> RT["/api/account/profile/route.ts"]
RT --> MS["meetzo-store.mjs"]
MS --> MG["meetzo-governance.mjs"]
```

**Diagram sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [auth-provider.tsx:72-156](file://meetzo/src/components/auth-provider.tsx#L72-L156)
- [identity-verification-studio.tsx:66-216](file://meetzo/src/components/identity-verification-studio.tsx#L66-L216)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

**Section sources**
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)
- [auth-provider.tsx:72-156](file://meetzo/src/components/auth-provider.tsx#L72-L156)
- [identity-verification-studio.tsx:66-216](file://meetzo/src/components/identity-verification-studio.tsx#L66-L216)
- [route.ts:1-17](file://meetzo/src/app/api/account/profile/route.ts#L1-L17)
- [meetzo-store.mjs:279-285](file://meetzo/src/shared/meetzo-store.mjs#L279-L285)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Performance Considerations
- Profile updates are merged atomically in memory and written to disk; keep changes minimal to reduce IO.
- Verification outcomes trigger governance recalculations; batch related updates to minimize repeated computations.
- Use normalized enums and numeric checks to avoid expensive type coercion at runtime.

## Troubleshooting Guide
Common issues and resolutions:
- Invalid enum values: Ensure updates conform to allowed enums; normalization will fall back to defaults.
- Missing uid or changes: The API endpoint rejects requests without both fields.
- Expiring verification sessions: Sessions older than 30 minutes are marked expired; recreate a session.
- Governance state inconsistencies: Normalize governance state to derive correct feature flags.

**Section sources**
- [route.ts:10-12](file://meetzo/src/app/api/account/profile/route.ts#L10-L12)
- [meetzo-store.mjs:169-188](file://meetzo/src/shared/meetzo-store.mjs#L169-L188)
- [meetzo-governance.mjs:106-154](file://meetzo/src/shared/meetzo-governance.mjs#L106-L154)

## Conclusion
The UserProfile model provides a robust, strongly typed foundation for identity, verification, premium features, and moderation. Its helpers enforce validation and normalization, while governance state ensures premium features are enabled only when appropriate. Together with the verification session types and API flows, the system supports a clear user journey from onboarding to verified, premium-enabled, and moderated states.