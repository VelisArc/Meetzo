# Layout System

<cite>
**Referenced Files in This Document**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)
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
This document explains the Next.js layout system and global styling framework for the root layout. It covers the RootLayout component’s metadata configuration, viewport settings, and dual-font system using Inter and Outfit with local font optimization and fallback strategies. It also documents the global CSS architecture, dark theme considerations, responsive design foundations, SEO and social media metadata, performance optimization techniques, CSS variable usage, cross-browser compatibility, and the provider pattern integration with AuthProvider.

## Project Structure
The layout system centers around the root layout and global styles, with supporting metadata and service worker assets. The provider pattern wraps the application tree to supply authentication state and profile data.

```mermaid
graph TB
subgraph "App Shell"
L["Root Layout<br/>layout.tsx"]
G["Global Styles<br/>globals.css"]
end
subgraph "Providers"
P["Auth Provider<br/>auth-provider.tsx"]
end
subgraph "Metadata"
M["Manifest<br/>manifest.ts"]
R["Robots<br/>robots.ts"]
S["Sitemap<br/>sitemap.ts"]
OG["OpenGraph Image<br/>opengraph-image.tsx"]
TW["Twitter Image<br/>twitter-image.tsx"]
end
subgraph "Site Config"
C["Site Config<br/>site.ts"]
end
L --> G
L --> P
L --> C
M --> C
R --> C
S --> C
OG --> C
TW --> C
```

**Diagram sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)

## Core Components
- RootLayout: Defines metadata, viewport, HTML attributes, and wraps children with AuthProvider. It injects dual fonts via CSS variables and applies global base styles.
- Global CSS: Establishes CSS variables, Tailwind theme tokens, base typography and layout, glass panels, animations, and responsive adjustments.
- AuthProvider: Supplies authentication state and profile data to the app via React Context, managing persistence and network-bound profile reads/writes.
- Site config: Centralizes branding and URLs used across metadata and assets.
- Metadata generators: Manifest, robots, sitemap, and dynamic OG/Twitter images.

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)

## Architecture Overview
The root layout composes the HTML shell, applies global styles, and initializes providers. Providers manage authentication state and expose it to the rest of the app. Metadata is centralized and generated dynamically for SEO and social previews.

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Next as "Next.js Runtime"
participant Layout as "RootLayout<br/>layout.tsx"
participant CSS as "Globals<br/>globals.css"
participant Auth as "AuthProvider<br/>auth-provider.tsx"
Browser->>Next : Request app shell
Next->>Layout : Render root layout
Layout->>CSS : Apply global styles and CSS variables
Layout->>Auth : Wrap children with AuthProvider
Auth-->>Layout : Provide auth state and profile
Layout-->>Browser : HTML with fonts, theme, and providers
```

**Diagram sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)

## Detailed Component Analysis

### RootLayout: Metadata, Viewport, and Dual Font System
- Metadata: Uses siteConfig for consistent branding and SEO. Includes canonical URL, Open Graph image, Twitter summary image, and structured social metadata.
- Viewport: Sets theme color, color scheme, device-width, initial scale, and viewport fit for mobile-first rendering.
- Fonts: Declares Inter and Outfit with local WOFF2 sources, Latin and Latin Extended subsets, swap display strategy, and fallback families. Exposes CSS variables for Tailwind theme tokens.
- Body and HTML: Applies antialiasing, CSS variables for fonts, and base background/foreground tokens. Wraps children with AuthProvider.

```mermaid
flowchart TD
Start(["Render RootLayout"]) --> Meta["Apply Metadata<br/>title, description,<br/>OG, Twitter, icons"]
Meta --> Viewport["Set Viewport<br/>themeColor, colorScheme,<br/>width, scale, viewportFit"]
Viewport --> Fonts["Load Inter and Outfit<br/>local WOFF2, swap,<br/>fallback families"]
Fonts --> HTML["Attach CSS Variables<br/>to html element"]
HTML --> Body["Apply Base Styles<br/>background, foreground,<br/>selection, overflow"]
Body --> Provider["Wrap Children with AuthProvider"]
Provider --> End(["Render App Tree"])
```

**Diagram sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

### Global CSS Architecture: Variables, Theme Tokens, and Responsive Foundations
- CSS Variables: Defines foundational tokens for background, surfaces, primary/accent colors, text, borders, glass effects, and radii.
- Tailwind Theme Tokens: Maps CSS variables to Tailwind tokens for color and font families, enabling consistent design tokens across components.
- Base Styles: Smooth scrolling, text-size adjustment, light color-scheme, and body background with subtle animated noise and radial gradients.
- Form Elements: Inherits font family for inputs/textarea/button/select.
- Selection and Scrollbar: Custom selection highlight and scrollbar styling.
- Glass Panels: Reusable glass-panel class with backdrop blur and border.
- Animations: Floating and glow animations for interactive elements.
- Responsive Adjustments: Reduced radial gradient intensity on smaller screens.
- Reduced Motion: Prefers-reduced-motion media query disables animations and reduces scroll behavior.

```mermaid
flowchart TD
Vars["Define CSS Variables<br/>background, surfaces,<br/>colors, radii"] --> Theme["Map to Tailwind Theme Tokens"]
Theme --> Base["Base HTML and Body<br/>scroll-behavior, color-scheme,<br/>background-image, font inherit"]
Base --> Forms["Form Elements Inherit Font"]
Base --> Selection["Selection Highlight"]
Base --> Scrollbar["Custom Scrollbar"]
Base --> Glass["Glass Panel Utility"]
Base --> Anim["Floating and Glow Animations"]
Base --> Media["Responsive Radial Gradients"]
Base --> Motion["Reduced Motion Overrides"]
```

**Diagram sources**
- [globals.css](file://meetzo/src/app/globals.css)

**Section sources**
- [globals.css](file://meetzo/src/app/globals.css)

### Dark Theme Implementation and Cross-Browser Compatibility
- Color Scheme: Explicitly sets color-scheme to light in the root HTML element. For dark mode, apply a selector on html/body and invert color tokens accordingly.
- Cross-Browser Text Adjustments: Uses text-size-adjust and -webkit-text-size-adjust for consistent font scaling across browsers.
- Scroll Behavior: Smooth scrolling by default; reduced motion media query switches to auto for accessibility.

Practical guidance:
- Add a dark selector on html/body and invert color tokens (e.g., swap primary/accent with darker variants).
- Keep color-scheme aligned with the active palette to avoid system overrides.
- Validate scrollbar styling across browsers; consider adding -ms- prefixed rules if targeting legacy Edge.

**Section sources**
- [globals.css](file://meetzo/src/app/globals.css)

### Responsive Design Foundations
- Mobile-First Viewport: Device-width and initial-scale ensure proper scaling on mobile devices.
- Reduced Motion: Disables animations and transitions for users who prefer reduced motion.
- Responsive Backgrounds: Adjusts radial gradients for smaller screens to maintain visual balance.

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)

### Metadata Management for SEO and Social Media
- Canonical URL: Ensures single-source-of-truth for indexing.
- Open Graph: Provides structured metadata for social sharing, including image URL and dimensions.
- Twitter: Summary large image card with title and description.
- Icons: Favicon-like icons for various platforms.
- Robots: Allows indexing for general pages while disallowing verification paths.
- Sitemap: Generates XML sitemap entries for key pages with priorities and frequencies.
- Dynamic Images: Next OG images for OpenGraph and Twitter, ensuring consistent branding.

```mermaid
sequenceDiagram
participant Bot as "Social Bot/Crawler"
participant Next as "Next App"
participant Meta as "Metadata Generators"
participant Site as "Site Config"
Bot->>Next : Request page
Next->>Meta : Resolve metadata (OG, Twitter, robots, sitemap)
Meta->>Site : Read branding and URLs
Site-->>Meta : Return siteConfig values
Meta-->>Bot : Serve metadata and images
```

**Diagram sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

### Provider Pattern Integration with AuthProvider
- Purpose: Centralizes authentication state and profile data, manages persistence, and synchronizes with backend APIs.
- Initialization: Subscribes to auth state changes, sets persistence, and loads profile data from Firestore and server patches.
- Network Safety: Uses timeouts and abort signals to prevent hanging requests.
- Context Exposure: Provides hooks to register, sign in, sign out, refresh profile, and update profile.

```mermaid
sequenceDiagram
participant App as "App"
participant Provider as "AuthProvider"
participant Auth as "Firebase Auth"
participant Store as "Firestore"
participant API as "Server API"
App->>Provider : Mount with children
Provider->>Auth : Subscribe to auth state
Auth-->>Provider : onAuthStateChanged(user)
Provider->>Store : Read profile (with timeout)
Provider->>API : Fetch server patch (with timeout)
Store-->>Provider : Profile data
API-->>Provider : Patch data
Provider-->>App : Provide user, profile, actions
```

**Diagram sources**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)

**Section sources**
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)

### Practical Examples and Composition Patterns
- Layout Composition: Wrap page content with RootLayout to inherit fonts, theme, and providers.
- Metadata Composition: Use siteConfig to populate metadata consistently across pages.
- Font Composition: Use CSS variables (--font-sans, --font-heading) to align Tailwind utilities with Inter and Outfit.
- Provider Composition: Access useAppAuth anywhere under AuthProvider to manage authentication and profile updates.

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

## Dependency Analysis
RootLayout depends on:
- Global CSS for base styles and theme tokens.
- Site config for metadata and branding.
- AuthProvider for runtime state.
Metadata generators depend on siteConfig for consistent values.

```mermaid
graph LR
L["layout.tsx"] --> G["globals.css"]
L --> C["site.ts"]
L --> P["auth-provider.tsx"]
M["manifest.ts"] --> C
R["robots.ts"] --> C
S["sitemap.ts"] --> C
OG["opengraph-image.tsx"] --> C
TW["twitter-image.tsx"] --> C
```

**Diagram sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

## Performance Considerations
- Font Loading: Local WOFF2 fonts with display swap minimize FOIT/FOUT. Ensure font subsets match intended locales.
- CSS Variables: Centralized tokens reduce duplication and enable efficient theme switching.
- Animations: Disable via prefers-reduced-motion to improve performance and accessibility.
- Scrollbar and Effects: Lightweight blur and borders; test on low-power devices.
- Metadata Previews: Static OG/Twitter images reduce server-side rendering overhead.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Fonts Not Applying:
  - Verify local font paths and WOFF2 availability.
  - Confirm CSS variables are attached to the html element.
- Metadata Issues:
  - Ensure NEXT_PUBLIC_SITE_URL is set and siteConfig resolves correctly.
  - Validate OG/Twitter image generation and asset URLs.
- Authentication Provider Errors:
  - Confirm Firebase is configured and persistence is set.
  - Check network timeouts and server endpoints for profile reads/writes.
- Accessibility:
  - Respect reduced-motion preferences and ensure keyboard navigation.

**Section sources**
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [globals.css](file://meetzo/src/app/globals.css)
- [auth-provider.tsx](file://meetzo/src/components/auth-provider.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)

## Conclusion
The root layout establishes a robust foundation with dual-font loading, global CSS variables, and provider-based authentication. Metadata and dynamic images ensure strong SEO and social previews. The architecture balances performance, accessibility, and maintainability, enabling scalable layout composition across the application.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices
- CSS Variable Reference:
  - Background, surfaces, primary/accent/tertiary, text, borders, glass, radii.
- Tailwind Token Mapping:
  - Colors mapped to CSS variables; fonts mapped to --font-sans and --font-heading.
- Metadata Assets:
  - Manifest, robots, sitemap, OG, and Twitter images generated from siteConfig.

**Section sources**
- [globals.css](file://meetzo/src/app/globals.css)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [manifest.ts](file://meetzo/src/app/manifest.ts)
- [robots.ts](file://meetzo/src/app/robots.ts)
- [sitemap.ts](file://meetzo/src/app/sitemap.ts)
- [opengraph-image.tsx](file://meetzo/src/app/opengraph-image.tsx)
- [twitter-image.tsx](file://meetzo/src/app/twitter-image.tsx)