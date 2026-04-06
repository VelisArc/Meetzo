# Legal Page

<cite>
**Referenced Files in This Document**
- [legal-page.tsx](file://meetzo/src/components/legal-page.tsx)
- [privacy/page.tsx](file://meetzo/src/app/privacy/page.tsx)
- [terms/page.tsx](file://meetzo/src/app/terms/page.tsx)
- [community-guidelines/page.tsx](file://meetzo/src/app/community-guidelines/page.tsx)
- [cookies/page.tsx](file://meetzo/src/app/cookies/page.tsx)
- [data-requests/page.tsx](file://meetzo/src/app/data-requests/page.tsx)
- [safety/page.tsx](file://meetzo/src/app/safety/page.tsx)
- [trust-center/page.tsx](file://meetzo/src/app/trust-center/page.tsx)
- [accessibility/page.tsx](file://meetzo/src/app/accessibility/page.tsx)
- [site.ts](file://meetzo/src/lib/site.ts)
- [layout.tsx](file://meetzo/src/app/layout.tsx)
- [site-header.tsx](file://meetzo/src/components/site-header.tsx)
- [site-footer.tsx](file://meetzo/src/components/site-footer.tsx)
- [README.md](file://meetzo/README.md)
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
This document explains the Legal Page system used across Meetzo's policy and guidance pages. The Legal Page component provides a reusable layout for presenting legal, privacy, terms, safety, and accessibility content in a consistent, accessible, and navigable format. It standardizes typography, responsive grid layout, table-of-contents navigation, and contact information presentation across all policy pages.

## Project Structure
The Legal Page system is implemented as a shared component consumed by multiple dedicated pages. The structure organizes content by functional area (privacy, terms, safety, etc.) while reusing a single layout component.

```mermaid
graph TB
subgraph "Components"
LP["LegalPage<br/>(legal-page.tsx)"]
end
subgraph "Pages"
PRIV["Privacy Page<br/>(privacy/page.tsx)"]
TERMS["Terms Page<br/>(terms/page.tsx)"]
GUIDELINES["Community Guidelines Page<br/>(community-guidelines/page.tsx)"]
COOKIES["Cookie Policy Page<br/>(cookies/page.tsx)"]
DATA["Data Requests Page<br/>(data-requests/page.tsx)"]
SAFETY["Safety Center Page<br/>(safety/page.tsx)"]
TRUST["Trust Center Page<br/>(trust-center/page.tsx)"]
ACCESS["Accessibility Page<br/>(accessibility/page.tsx)"]
end
subgraph "Shared"
SITE["Site Config<br/>(site.ts)"]
HEADER["Site Header<br/>(site-header.tsx)"]
FOOTER["Site Footer<br/>(site-footer.tsx)"]
LAYOUT["Root Layout<br/>(layout.tsx)"]
end
PRIV --> LP
TERMS --> LP
GUIDELINES --> LP
COOKIES --> LP
DATA --> LP
SAFETY --> LP
TRUST --> LP
ACCESS --> LP
LP --> SITE
LP --> HEADER
LP --> FOOTER
LAYOUT --> HEADER
LAYOUT --> FOOTER
```

**Diagram sources**
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)
- [privacy/page.tsx:175-185](file://meetzo/src/app/privacy/page.tsx#L175-L185)
- [terms/page.tsx:133-143](file://meetzo/src/app/terms/page.tsx#L133-L143)
- [community-guidelines/page.tsx:82-92](file://meetzo/src/app/community-guidelines/page.tsx#L82-L92)
- [cookies/page.tsx:74-84](file://meetzo/src/app/cookies/page.tsx#L74-L84)
- [data-requests/page.tsx:90-100](file://meetzo/src/app/data-requests/page.tsx#L90-L100)
- [safety/page.tsx:85-95](file://meetzo/src/app/safety/page.tsx#L85-L95)
- [trust-center/page.tsx:75-85](file://meetzo/src/app/trust-center/page.tsx#L75-L85)
- [accessibility/page.tsx:62-72](file://meetzo/src/app/accessibility/page.tsx#L62-L72)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)

**Section sources**
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)

## Core Components
The Legal Page component defines a standardized layout for legal and policy content:

- Props interface: Eyebrow, title, description, last updated date, and an array of sections
- Section model: Title, optional paragraphs, optional bullet items, and optional note
- Navigation: Automatic slug-based anchors for each section and a sticky "On this page" sidebar
- Contact: Dedicated section linking to support, privacy, and abuse emails from site configuration
- Accessibility: Uses semantic headings, proper contrast, and responsive layout

Key implementation patterns:
- Slug generation for anchor-safe section IDs
- Conditional rendering for paragraphs, bullet lists, and notes
- Sticky sidebar anchored to viewport for long-form content
- Responsive grid layout with content and sidebar columns

**Section sources**
- [legal-page.tsx:8-28](file://meetzo/src/components/legal-page.tsx#L8-L28)
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)

## Architecture Overview
The Legal Page system follows a unidirectional data flow: each page constructs a sections array and passes it to the LegalPage component along with metadata. The LegalPage component renders the layout and injects site-wide configuration for contact and policy updates.

```mermaid
sequenceDiagram
participant User as "User"
participant Next as "Next.js App Router"
participant Page as "Policy Page Component"
participant Legal as "LegalPage Component"
participant Site as "Site Config"
User->>Next : Navigate to "/privacy"
Next->>Page : Render Privacy Page
Page->>Page : Build sections array
Page->>Legal : Pass props (eyebrow, title, description, lastUpdated, sections)
Legal->>Site : Read support and policy emails
Legal-->>User : Render layout with sections and sidebar
```

**Diagram sources**
- [privacy/page.tsx:175-185](file://meetzo/src/app/privacy/page.tsx#L175-L185)
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)

**Section sources**
- [privacy/page.tsx:175-185](file://meetzo/src/app/privacy/page.tsx#L175-L185)
- [terms/page.tsx:133-143](file://meetzo/src/app/terms/page.tsx#L133-L143)
- [community-guidelines/page.tsx:82-92](file://meetzo/src/app/community-guidelines/page.tsx#L82-L92)
- [cookies/page.tsx:74-84](file://meetzo/src/app/cookies/page.tsx#L74-L84)
- [data-requests/page.tsx:90-100](file://meetzo/src/app/data-requests/page.tsx#L90-L100)
- [safety/page.tsx:85-95](file://meetzo/src/app/safety/page.tsx#L85-L95)
- [trust-center/page.tsx:75-85](file://meetzo/src/app/trust-center/page.tsx#L75-L85)
- [accessibility/page.tsx:62-72](file://meetzo/src/app/accessibility/page.tsx#L62-L72)

## Detailed Component Analysis

### LegalPage Component
The LegalPage component encapsulates the presentation logic for all policy pages. It:
- Accepts typed props for consistent data contracts
- Generates stable anchors per section using a slugify utility
- Renders a responsive two-column layout with content and sticky sidebar
- Provides quick links to each section for improved navigation
- Displays last updated date and contact links sourced from site configuration

```mermaid
classDiagram
class LegalPage {
+eyebrow : string
+title : string
+description : string
+lastUpdated : string
+sections : LegalSection[]
+render()
}
class LegalSection {
+title : string
+body? : string[]
+items? : string[]
+note? : string
}
class SiteConfig {
+supportEmail : string
+privacyEmail : string
+abuseEmail : string
+legalLastUpdated : string
}
LegalPage --> LegalSection : "renders"
LegalPage --> SiteConfig : "reads"
```

**Diagram sources**
- [legal-page.tsx:8-28](file://meetzo/src/components/legal-page.tsx#L8-L28)
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)

**Section sources**
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)

### Privacy Page
The Privacy Page demonstrates how a policy page composes content using the LegalPage component. It:
- Defines metadata for SEO and social previews
- Builds a comprehensive sections array covering scope, data categories, processing purposes, sharing, retention, and rights
- Passes the sections array and lastUpdated date to LegalPage

```mermaid
sequenceDiagram
participant Router as "Next Router"
participant Privacy as "Privacy Page"
participant Sections as "Sections Array"
participant Legal as "LegalPage"
Router->>Privacy : Route match "/privacy"
Privacy->>Sections : Define policy sections
Privacy->>Legal : Render with props
Legal-->>Router : Rendered page
```

**Diagram sources**
- [privacy/page.tsx:175-185](file://meetzo/src/app/privacy/page.tsx#L175-L185)
- [privacy/page.tsx:12-173](file://meetzo/src/app/privacy/page.tsx#L12-L173)

**Section sources**
- [privacy/page.tsx:1-186](file://meetzo/src/app/privacy/page.tsx#L1-L186)

### Terms of Use Page
The Terms Page follows the same pattern, focusing on agreement, eligibility, acceptable use, privacy and consent, user content permissions, safety and moderation, memberships, disclaimers, limitation of liability, and termination.

**Section sources**
- [terms/page.tsx:1-144](file://meetzo/src/app/terms/page.tsx#L1-L144)

### Community Guidelines Page
The Community Guidelines Page presents behavioral standards and enforcement expectations in a concise, actionable format.

**Section sources**
- [community-guidelines/page.tsx:1-93](file://meetzo/src/app/community-guidelines/page.tsx#L1-L93)

### Cookie Policy Page
The Cookie Policy Page explains browser-side technologies, categories used, current position, session vs persistent storage, third-party technologies, consent, and global privacy controls.

**Section sources**
- [cookies/page.tsx:1-85](file://meetzo/src/app/cookies/page.tsx#L1-L85)

### Data Requests Page
The Data Requests Page provides operational guidance for submitting privacy and data-rights requests, including types supported, submission steps, verification requirements, response timing, and limitations.

**Section sources**
- [data-requests/page.tsx:1-101](file://meetzo/src/app/data-requests/page.tsx#L1-L101)

### Safety Center Page
The Safety Center Page offers practical safety guidance for anonymous chat, including pre-chat precautions, during-chat behaviors, reporting workflows, enforcement actions, and emergency protocols.

**Section sources**
- [safety/page.tsx:1-96](file://meetzo/src/app/safety/page.tsx#L1-L96)

### Trust Center Page
The Trust Center Page provides a higher-level overview connecting privacy, safety, moderation, accessibility, and accountability across the platform.

**Section sources**
- [trust-center/page.tsx:1-86](file://meetzo/src/app/trust-center/page.tsx#L1-L86)

### Accessibility Statement Page
The Accessibility Statement Page communicates Meetzo's commitment, targets, current focus areas, known limitations, supported environments, reporting process, and ongoing improvements.

**Section sources**
- [accessibility/page.tsx:1-73](file://meetzo/src/app/accessibility/page.tsx#L1-L73)

## Dependency Analysis
The Legal Page system exhibits low coupling and high cohesion:
- LegalPage depends on site configuration for contact and update metadata
- Each page module composes its own sections array and passes it to LegalPage
- SiteHeader and SiteFooter provide consistent navigation and branding across all pages
- Root layout manages global metadata and theme

```mermaid
graph LR
LP["LegalPage"] --> SITE["site.ts"]
PRIV["Privacy Page"] --> LP
TERMS["Terms Page"] --> LP
GUIDELINES["Community Guidelines Page"] --> LP
COOKIES["Cookie Policy Page"] --> LP
DATA["Data Requests Page"] --> LP
SAFETY["Safety Center Page"] --> LP
TRUST["Trust Center Page"] --> LP
ACCESS["Accessibility Page"] --> LP
LAYOUT["Root Layout"] --> HEADER["Site Header"]
LAYOUT --> FOOTER["Site Footer"]
HEADER --> NAV["Primary Navigation"]
FOOTER --> POLICIES["Policy Navigation"]
```

**Diagram sources**
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)

**Section sources**
- [legal-page.tsx:30-130](file://meetzo/src/components/legal-page.tsx#L30-L130)
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)
- [layout.tsx:118-130](file://meetzo/src/app/layout.tsx#L118-L130)
- [site-header.tsx:13-227](file://meetzo/src/components/site-header.tsx#L13-L227)
- [site-footer.tsx:20-146](file://meetzo/src/components/site-footer.tsx#L20-L146)

## Performance Considerations
- Rendering cost: Each LegalPage instance renders a grid layout and a sticky sidebar; for very long pages, consider pagination or lazy loading of additional content
- Anchor navigation: Slug generation is O(n) per section title; keep section titles concise for predictable performance
- Reusability: Centralizing layout logic in LegalPage avoids redundant markup and improves maintainability
- SEO: Pages define metadata; ensure canonical URLs and structured data are maintained consistently

## Troubleshooting Guide
Common issues and resolutions:
- Missing contact links: Verify site configuration values for support, privacy, and abuse emails
- Broken anchors: Ensure section titles are unique and slugify produces valid IDs
- Sidebar not sticky: Confirm container height and sticky positioning are applied correctly
- Metadata inconsistencies: Align page metadata with site configuration and Open Graph/Twitter settings

**Section sources**
- [site.ts:1-34](file://meetzo/src/lib/site.ts#L1-L34)
- [layout.tsx:45-108](file://meetzo/src/app/layout.tsx#L45-L108)
- [legal-page.tsx:94-123](file://meetzo/src/components/legal-page.tsx#L94-L123)

## Conclusion
The Legal Page system provides a scalable, accessible, and maintainable foundation for presenting Meetzo's legal and policy content. By centralizing layout logic and leveraging shared configuration, the platform ensures consistent user experiences across all policy pages while simplifying content authoring and updates.