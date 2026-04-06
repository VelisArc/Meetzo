# Navigation Components

<cite>
**Referenced Files in This Document**
- [site-header.tsx](file://meetzo/src/components/site-header.tsx)
- [site-footer.tsx](file://meetzo/src/components/site-footer.tsx)
- [brand-logo.tsx](file://meetzo/src/components/brand-logo.tsx)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [page.tsx](file://meetzo/src/app/page.tsx)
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
This document provides comprehensive documentation for the navigation components that form the site’s header, footer, and branding elements. It focuses on:
- SiteHeader: navigation links, user authentication state display, responsive behavior, and mobile menu functionality
- SiteFooter: legal links, trust ecosystem links, contact information, and policy navigation
- BrandLogo: variant customization and responsive scaling
- Navigation state management, active link highlighting, and integration with routing and authentication
- Practical customization, styling variations, accessibility features, responsive design patterns, and performance optimization

## Project Structure
The navigation components are implemented as reusable React components and integrated into the Next.js application layout. The header and footer are rendered on pages, while the branding element is shared across both. Authentication state is provided globally via a context provider.

```mermaid
graph TB
subgraph "Application Layout"
LAYOUT["Root Layout<br/>AuthProvider wraps children"]
PAGE["Home Page<br/>Renders SiteHeader/Footer"]
end
subgraph "Navigation Components"
HEADER["SiteHeader<br/>Header + Mobile Menu"]
FOOTER["SiteFooter<br/>Legal + Trust + Contact"]
BRAND["BrandLogo<br/>Mark + Title + Tagline"]
end
subgraph "State & Config"
AUTH["Auth Context<br/>user/profile/loading"]
SITECFG["Site Config & Nav Data"]
end
LAYOUT --> PAGE
PAGE --> HEADER
PAGE --> FOOTER
HEADER --> BRAND
FOOTER --> BRAND
HEADER --> AUTH
FOOTER --> SITECFG
HEADER --> SITECFG
```

**Diagram sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [page.tsx:109-423](file://meetzo/src/app/page.tsx#L109-L423)
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)

**Section sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [page.tsx:109-423](file://meetzo/src/app/page.tsx#L109-L423)

## Core Components
- SiteHeader: Fixed-position header with desktop navigation, user actions, and a mobile slide-out menu. Uses scroll-aware styling and animated entrance.
- SiteFooter: Multi-column footer with product links, policies, trust ecosystem badges, contact actions, and bottom bar.
- BrandLogo: Reusable branding component with configurable sizes, tagline visibility, and hover effects.

Key integration points:
- Authentication state from AuthProvider flows into SiteHeader to conditionally render sign-in/sign-up vs. chat actions.
- Navigation data from site.ts powers both desktop and mobile navigation lists.
- Global design tokens and animations are defined in globals.css.

**Section sources**
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)
- [globals.css:1-174](file://meetzo/src/app/globals.css#L1-L174)

## Architecture Overview
The navigation system is built around:
- A global AuthProvider that manages Firebase authentication and user profile state
- Shared navigation data from site.ts
- Reusable BrandLogo component
- Header and Footer components that consume these resources

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Layout as "Root Layout"
participant Page as "Home Page"
participant Header as "SiteHeader"
participant Footer as "SiteFooter"
participant Brand as "BrandLogo"
participant Auth as "Auth Context"
participant SiteCfg as "Site Config"
Browser->>Layout : Load app shell
Layout->>Page : Render children
Page->>Header : Render header
Page->>Footer : Render footer
Header->>Brand : Render logo
Header->>Auth : useAppAuth()
Header->>SiteCfg : primaryNav/policyNav
Footer->>Brand : Render logo
Footer->>SiteCfg : policyNav/siteConfig
```

**Diagram sources**
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)
- [page.tsx:109-423](file://meetzo/src/app/page.tsx#L109-L423)
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)

## Detailed Component Analysis

### SiteHeader Component
Responsibilities:
- Fixed positioning with scroll-aware background and shadow
- Desktop navigation using primaryNav data
- Conditional user actions based on authentication state
- Animated mobile menu panel with backdrop and slide-in/slide-out transitions
- Responsive breakpoints: desktop nav hidden below lg; mobile menu toggled above lg

State and behavior:
- Scroll detection sets a class to adjust header appearance
- Mobile menu state toggled via button click and backdrop click
- Desktop links include animated underline highlight on hover
- Mobile menu duplicates desktop navigation plus “Safety Center” link

Integration:
- Uses BrandLogo for the logo area
- Consumes useAppAuth() to decide between guest and signed-in action buttons
- Pulls navigation items from primaryNav

Accessibility and UX:
- Mobile menu overlay covers viewport and closes on backdrop click
- Hover states and transitions provide clear affordances
- Focus-friendly button interactions

Customization examples:
- Adjust header padding and blur/backdrop classes for different themes
- Modify BrandLogo sizing props to fit brand guidelines
- Extend mobile menu with additional sections or user profile shortcuts

**Section sources**
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site.ts:16-22](file://meetzo/src/lib/site.ts#L16-L22)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [auth-provider.tsx:320-329](file://meetzo/src/components/auth-provider.tsx#L320-L329)

#### SiteHeader Class Diagram
```mermaid
classDiagram
class SiteHeader {
+boolean scrolled
+boolean mobileMenuOpen
+render()
-handleScroll()
-toggleMobileMenu()
}
class BrandLogo {
+string className
+string markClassName
+string titleClassName
+string taglineClassName
+boolean showTagline
+string taglineText
+render()
}
class AuthContext {
+User user
+UserProfile profile
+boolean loading
+register()
+signIn()
+signOutUser()
+refreshProfile()
+updateUserProfile()
}
SiteHeader --> BrandLogo : "renders"
SiteHeader --> AuthContext : "consumes"
```

**Diagram sources**
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)
- [auth-provider.tsx:36-46](file://meetzo/src/components/auth-provider.tsx#L36-L46)

#### SiteHeader Mobile Menu Flow
```mermaid
flowchart TD
Start(["Open Mobile Menu"]) --> Overlay["Backdrop overlay appears"]
Overlay --> Panel["Slide-in panel from right"]
Panel --> CloseBtn["Close button"]
Panel --> NavLinks["Desktop nav links"]
Panel --> SafetyLink["Safety Center link"]
Panel --> UserActions["User actions (guest/logged-in)"]
CloseBtn --> Exit(["Exit"])
NavLinks --> Exit
SafetyLink --> Exit
UserActions --> Exit
```

**Diagram sources**
- [site-header.tsx:128-224](file://meetzo/src/components/site-header.tsx#L128-L224)

### SiteFooter Component
Responsibilities:
- Brand column with logo, tagline, and contact actions
- Product links, Policies links, and Trust Ecosystem badges
- Bottom bar with legal links and policy update notice
- Uses siteConfig for dynamic content (emails, dates)

Structure:
- Grid layout with four columns: Brand, Product, Policies, Trust Ecosystem
- Hover effects on links and badges with subtle animations
- Contact actions use mailto links with icons

Customization examples:
- Add/remove columns by editing the grid layout
- Modify trust ecosystem badges and their links
- Change bottom bar links to reflect legal updates

**Section sources**
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)

#### SiteFooter Layout Diagram
```mermaid
graph TB
Footer["SiteFooter"]
Brand["Brand Column<br/>Logo + Tagline + Contact"]
Product["Product Links"]
Policies["Policy Links"]
Trust["Trust Ecosystem + Trust Notes"]
Footer --> Brand
Footer --> Product
Footer --> Policies
Footer --> Trust
```

**Diagram sources**
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)

### BrandLogo Component
Responsibilities:
- Renders a logo consisting of an image mark and a title
- Optional tagline with responsive visibility
- Configurable class names for mark, title, and tagline
- Hover scaling and rotation effects

Variants:
- Size variants via props (e.g., smaller in mobile menu)
- Tagline toggle for compact layouts
- Customizable typography classes for title and tagline

Styling:
- Uses Tailwind classes for responsive sizing and hover transforms
- Priority image loading for fast rendering

**Section sources**
- [brand-logo.tsx:14-51](file://meetzo/src/components/brand-logo.tsx#L14-L51)

#### BrandLogo Class Diagram
```mermaid
classDiagram
class BrandLogo {
+string className
+string markClassName
+string titleClassName
+string taglineClassName
+boolean showTagline
+string taglineText
+render()
}
```

**Diagram sources**
- [brand-logo.tsx:5-12](file://meetzo/src/components/brand-logo.tsx#L5-L12)

### Navigation State Management and Active Link Highlighting
Current behavior:
- Desktop navigation uses Link components with hover-based underline animation
- No explicit active-state highlighting for current page
- Mobile menu duplicates desktop navigation items

Recommended enhancements:
- Integrate Next.js router to detect active routes and apply active classes
- Use a hook to compare current path with navigation items
- Apply a distinct visual state (e.g., bold text, accent underline) for active links

Implementation pointers:
- Use Next.js useRouter/usePathname to compare current route
- Add an isActive prop to navigation items or derive from href
- Apply conditional classes in both desktop and mobile navigation

[No sources needed since this section proposes enhancements without quoting specific files]

### Mobile Menu Functionality
- Slide-out panel from the right with backdrop
- Clicking the backdrop closes the menu
- Close button inside the panel
- Responsive breakpoint at lg (hidden on larger screens)

Accessibility considerations:
- Ensure focus management when opening/closing the menu
- Provide keyboard navigation support (Escape to close)
- Announce menu state changes for assistive technologies

**Section sources**
- [site-header.tsx:128-224](file://meetzo/src/components/site-header.tsx#L128-L224)

### Integration with Routing System, Authentication, and User Profile
- AuthProvider exposes user, profile, and loading state
- SiteHeader conditionally renders guest vs. logged-in actions
- Footer uses siteConfig for legal and contact information
- Navigation data is centralized in site.ts

Practical integration tips:
- Wrap the application with AuthProvider at the root level
- Consume useAppAuth() in components that need user state
- Use site.ts for consistent navigation across the app

**Section sources**
- [auth-provider.tsx:158-329](file://meetzo/src/components/auth-provider.tsx#L158-L329)
- [site.ts:16-33](file://meetzo/src/lib/site.ts#L16-L33)
- [layout.tsx:118-131](file://meetzo/src/app/layout.tsx#L118-L131)

## Dependency Analysis
Component relationships and external dependencies:
- SiteHeader depends on BrandLogo, AuthProvider, and site.ts
- SiteFooter depends on BrandLogo and site.ts
- Both depend on Next.js Link for navigation and Lucide icons for visuals
- Global styles define design tokens and animations used across components

```mermaid
graph LR
Auth["Auth Context"] --> Header["SiteHeader"]
SiteCfg["Site Config & Nav Data"] --> Header
SiteCfg --> Footer["SiteFooter"]
Brand["BrandLogo"] --> Header
Brand --> Footer
Globals["Global Styles"] --> Header
Globals --> Footer
```

**Diagram sources**
- [site-header.tsx:7-11](file://meetzo/src/components/site-header.tsx#L7-L11)
- [site-footer.tsx:2-4](file://meetzo/src/components/site-footer.tsx#L2-L4)
- [brand-logo.tsx:24-30](file://meetzo/src/components/brand-logo.tsx#L24-L30)
- [globals.css:1-174](file://meetzo/src/app/globals.css#L1-L174)

**Section sources**
- [site-header.tsx:7-11](file://meetzo/src/components/site-header.tsx#L7-L11)
- [site-footer.tsx:2-4](file://meetzo/src/components/site-footer.tsx#L2-L4)
- [brand-logo.tsx:24-30](file://meetzo/src/components/brand-logo.tsx#L24-L30)
- [globals.css:1-174](file://meetzo/src/app/globals.css#L1-L174)

## Performance Considerations
- Use priority image loading for BrandLogo to improve First Contentful Paint
- Minimize heavy animations on low-power devices; consider prefers-reduced-motion
- Defer non-critical JavaScript; keep mobile menu transitions lightweight
- Optimize font loading via Next font configuration
- Use CSS containment and transform-based animations for smoother interactions

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Authentication state not updating: Verify AuthProvider is wrapping the app and onAuthStateChanged is firing
- Mobile menu not closing: Ensure backdrop click handler and close button are present and functional
- Navigation links not styled: Confirm Tailwind classes and global CSS are loaded
- Logo not rendering: Check image path and priority attribute for BrandLogo

**Section sources**
- [auth-provider.tsx:163-204](file://meetzo/src/components/auth-provider.tsx#L163-L204)
- [site-header.tsx:128-224](file://meetzo/src/components/site-header.tsx#L128-L224)
- [brand-logo.tsx:24-30](file://meetzo/src/components/brand-logo.tsx#L24-L30)
- [globals.css:1-174](file://meetzo/src/app/globals.css#L1-L174)

## Conclusion
The navigation components provide a cohesive, responsive, and accessible foundation for the site. SiteHeader delivers a modern, scroll-aware header with robust mobile support, SiteFooter consolidates legal and trust information, and BrandLogo offers flexible branding. Integrating active link highlighting, enhancing mobile accessibility, and optimizing performance will further strengthen the user experience across devices.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Accessibility Checklist
- Ensure all interactive elements are keyboard accessible
- Provide ARIA roles and labels where appropriate
- Test with screen readers and high contrast modes
- Respect reduced motion preferences

[No sources needed since this section provides general guidance]