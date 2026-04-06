# Utility Components

<cite>
**Referenced Files in This Document**
- [profile-avatar.tsx](file://meetzo/src/components/profile-avatar.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [meetzo-governance.mjs](file://meetzo/src/shared/meetzo-governance.mjs)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs)
- [route.ts](file://meetzo/src/app/api/report/route.ts)
- [text/page.tsx](file://meetzo/src/app/chat/text/page.tsx)
- [video/page.tsx](file://meetzo/src/app/chat/video/page.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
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
This document focuses on two utility components that power common UI elements and helper functions:
- ProfileAvatar: renders user avatars with fallback placeholders and responsive sizing.
- ReportDialog: provides a modal interface for submitting moderation reports with reason selection, contextual details, and backend integration.

It explains component props, event handling, state management, styling and design system integration, accessibility, performance optimization, and practical composition patterns within the application.

## Project Structure
The utility components live under the components directory and integrate with shared governance and store modules, as well as API routes for report submission.

```mermaid
graph TB
subgraph "Components"
PA["ProfileAvatar<br/>src/components/profile-avatar.tsx"]
RD["ReportDialog<br/>src/components/report-dialog.tsx"]
end
subgraph "Shared Modules"
GOV["meetzo-governance.mjs"]
STORE["meetzo-store.mjs"]
end
subgraph "API"
APIR["/api/report<br/>src/app/api/report/route.ts"]
end
subgraph "Pages"
TEXT["Text Chat Page<br/>src/app/chat/text/page.tsx"]
VIDEO["Video Chat Page<br/>src/app/chat/video/page.tsx"]
end
subgraph "Types"
PT["profile.ts"]
end
PA --> PT
RD --> GOV
RD --> STORE
RD --> APIR
TEXT --> RD
VIDEO --> RD
```

**Diagram sources**
- [profile-avatar.tsx:1-31](file://meetzo/src/components/profile-avatar.tsx#L1-L31)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [text/page.tsx:484-494](file://meetzo/src/app/chat/text/page.tsx#L484-L494)
- [video/page.tsx:564-573](file://meetzo/src/app/chat/video/page.tsx#L564-L573)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

**Section sources**
- [profile-avatar.tsx:1-31](file://meetzo/src/components/profile-avatar.tsx#L1-L31)
- [report-dialog.tsx:1-191](file://meetzo/src/components/report-dialog.tsx#L1-L191)
- [meetzo-governance.mjs:1-233](file://meetzo/src/shared/meetzo-governance.mjs#L1-L233)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [route.ts:1-88](file://meetzo/src/app/api/report/route.ts#L1-L88)
- [text/page.tsx:484-494](file://meetzo/src/app/chat/text/page.tsx#L484-L494)
- [video/page.tsx:564-573](file://meetzo/src/app/chat/video/page.tsx#L564-L573)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)

## Core Components
- ProfileAvatar
  - Renders a circular avatar with optional image or a fallback icon.
  - Props: src, alt, className, iconClassName.
  - Behavior: Uses Next.js Image with fill and sizes for responsive optimization; falls back to a user icon when no image is present.
- ReportDialog
  - Modal form for premium users to report inappropriate behavior in text or video chats.
  - Props: open, mode, reporterUid, targetUid, isPremium, context, onClose, onSubmitted.
  - Behavior: Manages local state for reason selection, details, submission status, and error messages; submits via a dedicated API endpoint.

**Section sources**
- [profile-avatar.tsx:6-30](file://meetzo/src/components/profile-avatar.tsx#L6-L30)
- [report-dialog.tsx:8-191](file://meetzo/src/components/report-dialog.tsx#L8-L191)

## Architecture Overview
The ReportDialog integrates with the governance and store modules to enforce access control and persist reports. It communicates with the backend API route that validates inputs and applies moderation thresholds.

```mermaid
sequenceDiagram
participant U as "User"
participant RD as "ReportDialog"
participant API as "API Route /api/report"
participant STORE as "meetzo-store.mjs"
participant GOV as "meetzo-governance.mjs"
U->>RD : "Open dialog and select reason"
RD->>RD : "Validate props and state"
RD->>API : "POST /api/report {mode, reason, reporterUid, targetUid, details, context}"
API->>STORE : "recordPremiumReport(...)"
STORE->>GOV : "applyModerationThresholds(...)"
GOV-->>STORE : "action, nextState"
STORE-->>API : "reportResult"
API-->>RD : "JSON {ok, message, review}"
RD-->>U : "Close dialog and notify onSubmitted()"
```

**Diagram sources**
- [report-dialog.tsx:45-86](file://meetzo/src/components/report-dialog.tsx#L45-L86)
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

## Detailed Component Analysis

### ProfileAvatar
- Purpose: Display a user’s avatar with graceful fallback and consistent sizing.
- Props
  - src: string | null; optional image URL.
  - alt: string; accessible description.
  - className: string; optional wrapper classes.
  - iconClassName: string; optional icon classes.
- Implementation highlights
  - Wrapper uses Tailwind-style glass and border utilities.
  - When src is present, renders Next.js Image with fill and sizes for responsive scaling.
  - When src is absent, renders a fallback icon.
- Accessibility
  - Uses alt prop for the image element.
- Styling and design system
  - Integrates with global CSS variables and glass panel styles.
  - Responsive sizing via className and Next Image sizes.
- Composition examples
  - Used in chat pages to show matched profiles and user profiles with different sizes and borders.

```mermaid
flowchart TD
StartPA["Render ProfileAvatar"] --> HasSrc{"Has src?"}
HasSrc --> |Yes| Img["Render Next/Image with fill and sizes"]
HasSrc --> |No| Icon["Render fallback icon"]
Img --> EndPA["Avatar rendered"]
Icon --> EndPA
```

**Diagram sources**
- [profile-avatar.tsx:13-29](file://meetzo/src/components/profile-avatar.tsx#L13-L29)

**Section sources**
- [profile-avatar.tsx:6-30](file://meetzo/src/components/profile-avatar.tsx#L6-L30)
- [globals.css:114-124](file://meetzo/src/app/globals.css#L114-L124)
- [text/page.tsx:346-376](file://meetzo/src/app/chat/text/page.tsx#L346-L376)
- [video/page.tsx:418-448](file://meetzo/src/app/chat/video/page.tsx#L418-L448)

### ReportDialog
- Purpose: Provide a modal interface for premium users to report inappropriate behavior with reason selection and optional details.
- Props
  - open: boolean; controls visibility.
  - mode: "text" | "video"; indicates chat type.
  - reporterUid: string | null; active user identifier.
  - targetUid: string | null; reported user identifier.
  - isPremium: boolean; indicates premium access eligibility.
  - context: string; optional context passed to backend.
  - onClose: () => void; callback to close dialog.
  - onSubmitted: () => void; callback after successful submission.
- State management
  - selectedReason: string; currently selected reason.
  - details: string; optional extra context.
  - submitting: boolean; disables submit button and shows spinner.
  - error: string; displays validation or submission errors.
- Event handling
  - Form submit handler validates inputs, sets submitting flag, and posts to /api/report.
  - On success, invokes onSubmitted and onClose; on error, sets error message.
- Backend integration
  - Validates mode and reasons against governance constants.
  - Requires active premium access via getUserGovernancePatch.
  - Persists report via recordPremiumReport and applies moderation thresholds.
- Accessibility
  - Close button includes aria-label.
  - Form elements use labels and placeholders for clarity.
- Styling and design system
  - Uses glass panels, backdrop blur, and brand colors from global CSS.
  - Responsive grid for reason buttons and spacing.

```mermaid
sequenceDiagram
participant U as "User"
participant RD as "ReportDialog"
participant API as "API Route"
participant STORE as "Store"
participant GOV as "Governance"
U->>RD : "Click reason button"
RD->>RD : "Update selectedReason"
U->>RD : "Submit form"
RD->>RD : "Validate inputs"
RD->>API : "Fetch('/api/report', body)"
API->>STORE : "recordPremiumReport(...)"
STORE->>GOV : "applyModerationThresholds(...)"
GOV-->>STORE : "{action, nextState}"
STORE-->>API : "reportResult"
API-->>RD : "Response ok"
RD->>RD : "setSubmitting=false"
RD-->>U : "onSubmitted(); onClose()"
```

**Diagram sources**
- [report-dialog.tsx:29-86](file://meetzo/src/components/report-dialog.tsx#L29-L86)
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [meetzo-governance.mjs:181-218](file://meetzo/src/shared/meetzo-governance.mjs#L181-L218)

**Section sources**
- [report-dialog.tsx:8-191](file://meetzo/src/components/report-dialog.tsx#L8-L191)
- [meetzo-governance.mjs:39-54](file://meetzo/src/shared/meetzo-governance.mjs#L39-L54)
- [route.ts:9-87](file://meetzo/src/app/api/report/route.ts#L9-L87)
- [meetzo-store.mjs:602-665](file://meetzo/src/shared/meetzo-store.mjs#L602-L665)
- [text/page.tsx:484-494](file://meetzo/src/app/chat/text/page.tsx#L484-L494)
- [video/page.tsx:564-573](file://meetzo/src/app/chat/video/page.tsx#L564-L573)

## Dependency Analysis
- ProfileAvatar depends on:
  - Next.js Image for optimized rendering.
  - Lucide React icon for fallback.
  - Global CSS variables for colors and glass effects.
- ReportDialog depends on:
  - Governance constants for reasons and thresholds.
  - Store module for recording reports and applying moderation.
  - API route for submission.
  - Pages to pass props and handle navigation after submission.

```mermaid
graph LR
PA["ProfileAvatar"] --> NextImage["Next/Image"]
PA --> Lucide["Lucide Icons"]
RD["ReportDialog"] --> GovConsts["Governance Constants"]
RD --> Store["meetzo-store.mjs"]
RD --> APIRoute["/api/report"]
RD --> Pages["Chat Pages"]
Store --> Gov["meetzo-governance.mjs"]
```

**Diagram sources**
- [profile-avatar.tsx:3-4](file://meetzo/src/components/profile-avatar.tsx#L3-L4)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx#L6)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs#L6)
- [route.ts:3-4](file://meetzo/src/app/api/report/route.ts#L3-L4)
- [text/page.tsx:484-494](file://meetzo/src/app/chat/text/page.tsx#L484-L494)
- [video/page.tsx:564-573](file://meetzo/src/app/chat/video/page.tsx#L564-L573)

**Section sources**
- [profile-avatar.tsx:3-4](file://meetzo/src/components/profile-avatar.tsx#L3-L4)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx#L6)
- [meetzo-store.mjs](file://meetzo/src/shared/meetzo-store.mjs#L6)
- [route.ts:3-4](file://meetzo/src/app/api/report/route.ts#L3-L4)

## Performance Considerations
- Image optimization
  - ProfileAvatar uses Next.js Image with fill and sizes to enable responsive sizing and automatic optimization.
  - Consider lazy loading via native browser behavior with Next Image defaults; ensure images are appropriately sized to avoid layout shifts.
- Modal rendering
  - ReportDialog conditionally renders only when open is true, minimizing DOM overhead.
- State updates
  - Local state is scoped to the dialog; keep payload small to reduce re-renders.
- Backend round-trips
  - Debounce or disable repeated submissions while submitting is true.
- Accessibility and UX
  - Provide clear focus management and keyboard navigation within the dialog.
  - Use aria-live regions for dynamic error messages.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- ReportDialog shows “Premium reporting is only available during an active verified match.”
  - Cause: isPremium is false or reporterUid/targetUid are missing.
  - Resolution: Ensure premium access is active and identifiers are provided before opening the dialog.
- API returns “Premium members with active access can submit moderation reports.”
  - Cause: getUserGovernancePatch denies canUseSpecialReports.
  - Resolution: Verify user governance state and subscription status.
- API returns “Invalid report payload.” or “Unsupported report type.”
  - Cause: Missing or invalid mode/reason/reporterUid/targetUid.
  - Resolution: Validate inputs before submission and ensure mode is one of ["text","video"] and reason is in allowed reasons.
- Submission fails with generic error
  - Cause: Network or server-side validation error.
  - Resolution: Display error message and allow retry; log error for debugging.

**Section sources**
- [report-dialog.tsx:48-51](file://meetzo/src/components/report-dialog.tsx#L48-L51)
- [route.ts:23-25](file://meetzo/src/app/api/report/route.ts#L23-L25)
- [route.ts:29-36](file://meetzo/src/app/api/report/route.ts#L29-L36)

## Conclusion
ProfileAvatar and ReportDialog are lightweight, focused utility components that integrate tightly with the governance and store systems. They leverage Next.js Image for performance, Tailwind CSS for consistent styling, and a clear API boundary for moderation actions. Their props, state, and event handling patterns enable flexible composition across chat contexts while maintaining accessibility and responsiveness.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Props Reference

- ProfileAvatar
  - src: string | null
  - alt: string
  - className: string (optional)
  - iconClassName: string (optional)

- ReportDialog
  - open: boolean
  - mode: "text" | "video"
  - reporterUid: string | null
  - targetUid: string | null
  - isPremium: boolean
  - context: string (optional)
  - onClose: () => void
  - onSubmitted: () => void

**Section sources**
- [profile-avatar.tsx:6-11](file://meetzo/src/components/profile-avatar.tsx#L6-L11)
- [report-dialog.tsx:8-17](file://meetzo/src/components/report-dialog.tsx#L8-L17)

### Design System and Styling Notes
- Glass and backdrop blur classes are used for modal surfaces.
- Brand colors and radius tokens are defined globally and consumed by components.
- Responsive breakpoints adjust padding and typography within dialogs.

**Section sources**
- [globals.css:21-50](file://meetzo/src/app/globals.css#L21-L50)
- [report-dialog.tsx:95-189](file://meetzo/src/components/report-dialog.tsx#L95-L189)

### Practical Composition Examples
- Text chat page opens ReportDialog with mode "text" and passes user and active match identifiers.
- Video chat page opens ReportDialog with mode "video" and similar props.

**Section sources**
- [text/page.tsx:484-494](file://meetzo/src/app/chat/text/page.tsx#L484-L494)
- [video/page.tsx:564-573](file://meetzo/src/app/chat/video/page.tsx#L564-L573)