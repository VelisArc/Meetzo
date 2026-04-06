# Frontend Components & UI

<cite>
**Referenced Files in This Document**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [site-header.tsx](file://meetzo/src/components/site-header.tsx)
- [site-footer.tsx](file://meetzo/src/components/site-footer.tsx)
- [brand-logo.tsx](file://meetzo/src/components/brand-logo.tsx)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [chat-access-gate.tsx](file://meetzo/src/components/chat-access-gate.tsx)
- [identity-verification-studio.tsx](file://meetzo/src/components/identity-verification-studio.tsx)
- [verification-journey.tsx](file://meetzo/src/components/verification-journey.tsx)
- [verification-runner.tsx](file://meetzo/src/components/verification-runner.tsx)
- [profile-avatar.tsx](file://meetzo/src/components/profile-avatar.tsx)
- [report-dialog.tsx](file://meetzo/src/components/report-dialog.tsx)
- [profile.ts](file://meetzo/src/types/profile.ts)
- [verification.ts](file://meetzo/src/types/verification.ts)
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
This document describes the frontend components and UI system built with Next.js, focusing on the component hierarchy, design system, and reusable UI elements. It covers the main layout, header navigation, and footer, along with brand elements, authentication gates, and identity verification interfaces. Styling is implemented with Tailwind CSS and global CSS variables, emphasizing glassmorphism, gradients, and responsive patterns. Practical guidance is included for composing components, integrating state management, accessibility, responsive design, cross-browser compatibility, and performance optimization.

## Project Structure
The UI system centers around a root layout that initializes fonts, theme variables, and the global authentication provider. Site-wide components (header, footer) are composed with brand assets and navigation helpers. Verification flows span studio, journey, and runner components, integrated with profile and verification types.

```mermaid
graph TB
A["Root Layout<br/>layout.tsx"] --> B["Global Styles<br/>globals.css"]
A --> C["Auth Provider<br/>auth-provider.tsx"]
A --> D["Site Header<br/>site-header.tsx"]
A --> E["Site Footer<br/>site-footer.tsx"]
D --> F["Brand Logo<br/>brand-logo.tsx"]
D --> G["Navigation Config<br/>site.ts"]
C --> H["Profile Types<br/>profile.ts"]
C --> I["Verification Types<br/>verification.ts"]
J["Verification Studio<br/>identity-verification-studio.tsx"] --> H
J --> I
K["Verification Journey<br/>verification-journey.tsx"] --> I
L["Verification Runner<br/>verification-runner.tsx"] --> I
M["Chat Access Gate<br/>chat-access-gate.tsx"] --> C
N["Report Dialog<br/>report-dialog.tsx"] --> H
```

**Diagram sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [globals.css:21-50](file://meetzo/src/app/globals.css#L21-L50)
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [site-footer.tsx:20-124](file://meetzo/src/components/site-footer.tsx#L20-L124)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)
- [identity-verification-studio.tsx:66-194](file://meetzo/src/components/identity-verification-studio.tsx#L66-L194)
- [verification-journey.tsx:248-331](file://meetzo/src/components/verification-journey.tsx#L248-L331)
- [verification-runner.tsx:164-266](file://meetzo/src/components/verification-runner.tsx#L164-L266)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [report-dialog.tsx:19-90](file://meetzo/src/components/report-dialog.tsx#L19-L90)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [globals.css:21-50](file://meetzo/src/app/globals.css#L21-L50)

## Core Components
- Root layout and theme: Initializes Inter and Outfit fonts, theme variables, metadata, viewport, and wraps children in the AuthProvider.
- Global styles: Defines CSS variables for colors, surfaces, typography, radii, and glass effects; includes animations and reduced-motion handling.
- Site header: Fixed-position navigation with brand, desktop nav, user actions, and mobile menu; reacts to scroll and user auth state.
- Site footer: Multi-column layout with brand, product, policies, trust links, and trust ecosystem highlights.
- Brand logo: Reusable branded element with optional tagline and customizable classes.
- Authentication provider: Centralized auth state, profile hydration, persistence, and network-bound profile updates.
- Chat access gate: Prominent gate for authenticated-only features with clear actions.
- Identity verification components: Studio (workspace), Journey (step-based flow), and Runner (self-contained verification).
- Profile avatar: Avatar with fallback icon and responsive sizing.
- Report dialog: Modal for premium reporting with reasons and context.

**Section sources**
- [layout.tsx:9-131](file://meetzo/src/app/layout.tsx#L9-L131)
- [globals.css:3-174](file://meetzo/src/app/globals.css#L3-L174)
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [site-footer.tsx:20-124](file://meetzo/src/components/site-footer.tsx#L20-L124)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [identity-verification-studio.tsx:66-800](file://meetzo/src/components/identity-verification-studio.tsx#L66-L800)
- [verification-journey.tsx:248-905](file://meetzo/src/components/verification-journey.tsx#L248-L905)
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [profile-avatar.tsx:13-31](file://meetzo/src/components/profile-avatar.tsx#L13-L31)
- [report-dialog.tsx:19-191](file://meetzo/src/components/report-dialog.tsx#L19-L191)

## Architecture Overview
The UI architecture follows a layered pattern:
- Application shell: Root layout sets fonts, theme, and metadata.
- Providers: AuthProvider supplies user and profile state to the app.
- Site shell: SiteHeader and SiteFooter wrap pages and provide navigation and branding.
- Feature components: Verification studio/journey/runner, chat access gate, report dialog, and profile avatar.

```mermaid
graph TB
subgraph "Application Shell"
R["Root Layout<br/>layout.tsx"]
S["Site Header<br/>site-header.tsx"]
T["Site Footer<br/>site-footer.tsx"]
end
subgraph "Providers"
P["Auth Provider<br/>auth-provider.tsx"]
end
subgraph "Feature Components"
V1["Verification Studio<br/>identity-verification-studio.tsx"]
V2["Verification Journey<br/>verification-journey.tsx"]
V3["Verification Runner<br/>verification-runner.tsx"]
G["Chat Access Gate<br/>chat-access-gate.tsx"]
D["Report Dialog<br/>report-dialog.tsx"]
A["Profile Avatar<br/>profile-avatar.tsx"]
end
R --> S
R --> T
R --> P
P --> V1
P --> V2
P --> V3
P --> G
P --> D
P --> A
```

**Diagram sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [site-footer.tsx:20-124](file://meetzo/src/components/site-footer.tsx#L20-L124)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [identity-verification-studio.tsx:66-800](file://meetzo/src/components/identity-verification-studio.tsx#L66-L800)
- [verification-journey.tsx:248-905](file://meetzo/src/components/verification-journey.tsx#L248-L905)
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [report-dialog.tsx:19-191](file://meetzo/src/components/report-dialog.tsx#L19-L191)
- [profile-avatar.tsx:13-31](file://meetzo/src/components/profile-avatar.tsx#L13-L31)

## Detailed Component Analysis

### Site Header: Navigation, User Menu, and Authentication State
The site header adapts to scroll, displays brand, desktop navigation, and user actions. It conditionally renders authenticated vs anonymous CTAs and includes a mobile menu panel with animated transitions.

```mermaid
sequenceDiagram
participant U as "User"
participant H as "SiteHeader"
participant A as "useAppAuth()"
participant B as "BrandLogo"
participant N as "Primary Nav"
U->>H : Scroll
H->>H : Update scrolled state
U->>H : Click Sign in/Create Account
H->>A : Redirect to /account
U->>H : Open Mobile Menu
H->>N : Render primaryNav links
H->>B : Render BrandLogo
U->>H : Close Mobile Menu
H->>H : Animate exit
```

**Diagram sources**
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [site.ts:16-22](file://meetzo/src/lib/site.ts#L16-L22)
- [auth-provider.tsx:320-329](file://meetzo/src/components/auth-provider.tsx#L320-L329)

Key behaviors:
- Scroll-aware background and shadow using state and Tailwind classes.
- Conditional rendering of authenticated actions (Video Chat, Text Chat) and anonymous actions (Sign in, Create Account).
- Mobile menu with overlay and spring-like slide-in animation.
- Brand logo with optional tagline and scalable title.

Props and customization:
- BrandLogo: className, markClassName, titleClassName, taglineClassName, showTagline, taglineText.
- SiteHeader: relies on useAppAuth() for user state and site.ts for primaryNav.

Accessibility:
- Focusable buttons, semantic role for mobile menu, and reduced-motion safe defaults via global CSS.

**Section sources**
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [site.ts:16-22](file://meetzo/src/lib/site.ts#L16-L22)
- [auth-provider.tsx:320-329](file://meetzo/src/components/auth-provider.tsx#L320-L329)

### Site Footer: Multi-column Layout and Trust Highlights
The footer organizes content into columns: brand, product links, policy links, and trust ecosystem highlights. It includes subtle background blobs and hover effects.

```mermaid
flowchart TD
Start(["Render Footer"]) --> Brand["Brand Column<br/>BrandLogo + Support Emails"]
Brand --> Products["Product Links"]
Brand --> Policies["Policy Links"]
Brand --> Trust["Trust Ecosystem + Highlights"]
Products --> BottomBar["Bottom Bar<br/>Copyright + Legal Links"]
Policies --> BottomBar
Trust --> BottomBar
BottomBar --> End(["Footer Complete"])
```

**Diagram sources**
- [site-footer.tsx:20-124](file://meetzo/src/components/site-footer.tsx#L20-L124)

Customization:
- Adjust column widths and spacing via grid classes.
- Modify trust highlight cards and policy links using mapped arrays.

**Section sources**
- [site-footer.tsx:20-124](file://meetzo/src/components/site-footer.tsx#L20-L124)

### Brand Logo: Reusable Brand Element
BrandLogo composes an image with a gradient title and optional tagline, supporting responsive scaling and hover effects.

Props:
- className: container classes
- markClassName: logo image classes
- titleClassName: brand title classes
- taglineClassName: tagline classes
- showTagline: toggle tagline visibility
- taglineText: customize tagline text

**Section sources**
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)

### Authentication Provider: State Management and Profile Hydration
AuthProvider manages Firebase auth state, hydrates user profiles from Firestore and server patches, and exposes methods for registration, sign-in, sign-out, and profile updates.

```mermaid
sequenceDiagram
participant App as "App"
participant AP as "AuthProvider"
participant FA as "Firebase Auth"
participant FS as "Firestore"
participant SV as "Server Patch"
App->>AP : Initialize
AP->>FA : onAuthStateChanged
FA-->>AP : user
AP->>FS : readFirestoreProfile(user)
AP->>SV : readServerProfilePatch(user.uid)
FS-->>AP : profile data
SV-->>AP : patch
AP->>AP : normalizeProfile(...)
AP-->>App : {user, profile, loading=false}
```

**Diagram sources**
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [auth-provider.tsx:148-156](file://meetzo/src/components/auth-provider.tsx#L148-L156)
- [auth-provider.tsx:206-222](file://meetzo/src/components/auth-provider.tsx#L206-L222)
- [auth-provider.tsx:224-252](file://meetzo/src/components/auth-provider.tsx#L224-L252)

Integration:
- Wrap the app with AuthProvider in the root layout.
- Consume useAppAuth() in components to access user and profile state.

**Section sources**
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)

### Chat Access Gate: Authentication Gate for Protected Features
ChatAccessGate presents a glass-morphism card prompting sign-in or account creation for protected features.

Props:
- title: headline text
- description: explanatory text

Behavior:
- Renders a shield icon and two action buttons: “Open account” and “Back to home”.

**Section sources**
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)

### Identity Verification Interfaces: Studio, Journey, Runner
These components implement a three-stage verification workflow:
- Studio: Workspace for managing gender selection, session lifecycle, and live monitoring.
- Journey: Step-based flow (photo, clip, result) with camera controls and uploads.
- Runner: Self-contained verification with photo capture/upload and live clip recording.

```mermaid
sequenceDiagram
participant U as "User"
participant S as "Studio"
participant J as "Journey"
participant R as "Runner"
participant API as "Verification API"
U->>S : Select gender
S->>API : Create session
API-->>S : session, pageUrl, qrCodeDataUrl
U->>J : Navigate to step
J->>API : Save draft (photo/clip)
API-->>J : draft + session
U->>R : Open private link
R->>API : Submit verification
API-->>R : session status
```

**Diagram sources**
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)
- [verification-journey.tsx:279-313](file://meetzo/src/components/verification-journey.tsx#L279-L313)
- [verification-runner.tsx:529-598](file://meetzo/src/components/verification-runner.tsx#L529-L598)

Props and customization:
- Studio: uid, profile, onProfileUpdate, onRefreshProfile.
- Journey: sessionId, step ("photo" | "clip" | "result").
- Runner: sessionId.

State and UX:
- Polling for session status in Studio and Journey.
- Camera readiness checks and mirror adjustments.
- Photo normalization and video MIME type handling.
- Reduced-motion-safe animations and clear error messaging.

**Section sources**
- [identity-verification-studio.tsx:66-800](file://meetzo/src/components/identity-verification-studio.tsx#L66-L800)
- [verification-journey.tsx:248-905](file://meetzo/src/components/verification-journey.tsx#L248-L905)
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

### Profile Avatar: Fallback Icon and Responsive Sizing
ProfileAvatar renders either a user-uploaded avatar or a fallback icon, with responsive sizing and border styling.

Props:
- src: image URL or null
- alt: image alt text
- className: wrapper classes
- iconClassName: fallback icon classes

**Section sources**
- [profile-avatar.tsx:13-31](file://meetzo/src/components/profile-avatar.tsx#L13-L31)

### Report Dialog: Premium Reporting Modal
ReportDialog provides a modal interface for premium users to report inappropriate behavior with categorized reasons and optional details.

Props:
- open: visibility state
- mode: "text" | "video"
- reporterUid: current user identifier
- targetUid: reported user identifier
- isPremium: premium eligibility
- context: optional context
- onClose: handler to close dialog
- onSubmitted: handler after successful submission

Behavior:
- Validates premium eligibility and required identifiers.
- Submits to /api/report and handles errors gracefully.
- Uses a grid of reason cards and a textarea for details.

**Section sources**
- [report-dialog.tsx:19-191](file://meetzo/src/components/report-dialog.tsx#L19-L191)

## Dependency Analysis
The UI system exhibits clear separation of concerns:
- Root layout depends on site configuration and global styles.
- SiteHeader depends on AuthProvider and site navigation config.
- Verification components depend on profile and verification types.
- Global styles define theme tokens consumed by all components.

```mermaid
graph LR
L["layout.tsx"] --> G["globals.css"]
L --> AP["auth-provider.tsx"]
L --> SH["site-header.tsx"]
L --> SF["site-footer.tsx"]
SH --> BL["brand-logo.tsx"]
SH --> ST["site.ts"]
AP --> PT["profile.ts"]
AP --> VT["verification.ts"]
VS["identity-verification-studio.tsx"] --> PT
VS --> VT
VJ["verification-journey.tsx"] --> VT
VR["verification-runner.tsx"] --> VT
CG["chat-access-gate.tsx"] --> AP
RD["report-dialog.tsx"] --> PT
```

**Diagram sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [globals.css:21-50](file://meetzo/src/app/globals.css#L21-L50)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [site-footer.tsx:20-124](file://meetzo/src/components/site-footer.tsx#L20-L124)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)
- [identity-verification-studio.tsx:66-800](file://meetzo/src/components/identity-verification-studio.tsx#L66-L800)
- [verification-journey.tsx:248-905](file://meetzo/src/components/verification-journey.tsx#L248-L905)
- [verification-runner.tsx:164-905](file://meetzo/src/components/verification-runner.tsx#L164-L905)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [report-dialog.tsx:19-191](file://meetzo/src/components/report-dialog.tsx#L19-L191)
- [profile.ts:11-42](file://meetzo/src/types/profile.ts#L11-L42)
- [verification.ts:5-20](file://meetzo/src/types/verification.ts#L5-L20)

**Section sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)

## Performance Considerations
- Lazy initialization: AuthProvider defers heavy work until auth state is available.
- Minimal re-renders: useAppAuth() returns stable context values; memoize derived values in higher-order components.
- Image optimization: BrandLogo and ProfileAvatar use Next.js Image with unoptimized paths where necessary; ensure appropriate widths/heights.
- Animations: Prefer hardware-accelerated transforms and avoid layout thrashing; reduced-motion queries prevent excessive motion.
- Polling: Verification components poll only when visible and session is pending; cancel timers on unmount.
- CSS variables: Centralized theme tokens reduce repaint costs and enable runtime theme switching.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Auth not initialized: Ensure AuthProvider wraps the app and Firebase is configured before use.
- Profile hydration failures: Verify Firestore connectivity and server-side state endpoint availability.
- Camera/recorder errors: Gracefully disable camera-dependent controls and show actionable messages.
- Large media uploads: Normalize images and limit video sizes; provide user feedback during optimization.
- Session timeouts: Implement abort controllers and user-friendly timeout messages.

**Section sources**
- [auth-provider.tsx:158-204](file://meetzo/src/components/auth-provider.tsx#L158-L204)
- [verification-runner.tsx:291-325](file://meetzo/src/components/verification-runner.tsx#L291-L325)
- [verification-journey.tsx:467-510](file://meetzo/src/components/verification-journey.tsx#L467-L510)
- [identity-verification-studio.tsx:323-400](file://meetzo/src/components/identity-verification-studio.tsx#L323-L400)

## Conclusion
The frontend components and UI system emphasize a cohesive design language with glassmorphism, gradients, and responsive layouts. The root layout and global styles establish a consistent theme, while SiteHeader and SiteFooter provide navigational anchors. The authentication provider integrates tightly with profile and verification types to power identity workflows. Verification components are modular and resilient, with clear state transitions and accessibility considerations. Following the guidelines herein ensures maintainable, performant, and accessible UI extensions.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Design System: Tokens and Patterns
- Color scheme: brand-violet, brand-cyan, brand-pink; surface and text tokens; glass and border tokens.
- Typography: Inter (sans-serif), Outfit (heading) via CSS variables.
- Spacing and radius: theme tokens applied consistently across components.
- Glass effects: glass, glass-strong, glass-border classes for panels and overlays.
- Animations: floating and pulse-glow animations; reduced-motion safe defaults.

**Section sources**
- [globals.css:3-174](file://meetzo/src/app/globals.css#L3-L174)
- [layout.tsx:9-43](file://meetzo/src/app/layout.tsx#L9-L43)

### Component Composition Examples
- Compose SiteHeader with BrandLogo and navigation from site.ts.
- Wrap protected routes with ChatAccessGate when user is not authenticated.
- Use ReportDialog within chat contexts to collect premium reports.
- Integrate Verification Studio with profile updates and refresh callbacks.

**Section sources**
- [site-header.tsx:13-228](file://meetzo/src/components/site-header.tsx#L13-L228)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [chat-access-gate.tsx:11-39](file://meetzo/src/components/chat-access-gate.tsx#L11-L39)
- [report-dialog.tsx:19-191](file://meetzo/src/components/report-dialog.tsx#L19-L191)
- [identity-verification-studio.tsx:66-800](file://meetzo/src/components/identity-verification-studio.tsx#L66-L800)

### Accessibility Checklist
- Keyboard navigation: Ensure focus order aligns with visual layout.
- ARIA labels: Use aria-labels for icon-only buttons (e.g., close dialog).
- Reduced motion: Respect prefers-reduced-motion; animations are already scoped.
- Contrast: Maintain sufficient contrast for text and interactive elements.
- Semantic markup: Use headings, lists, and landmarks appropriately.

**Section sources**
- [globals.css:161-173](file://meetzo/src/app/globals.css#L161-L173)
- [report-dialog.tsx:112-119](file://meetzo/src/components/report-dialog.tsx#L112-L119)