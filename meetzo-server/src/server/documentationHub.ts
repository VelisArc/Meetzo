// @ts-nocheck
/**
 * Meetzo Documentation Hub
 *
 * Auto-generated API documentation, architecture diagrams,
 * developer guides, SDK references, and interactive API explorer.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Documentation Types
interface ApiDocumentation {
  openapi: string;
  info: {
    title: string;
    version: string;
    description: string;
    contact: { name: string; url: string; email: string };
    license: { name: string; url: string };
  };
  servers: Array<{ url: string; description: string }>;
  security: Array<Record<string, string[]>>;
  paths: Record<string, any>;
  components: {
    securitySchemes: Record<string, any>;
    schemas: Record<string, any>;
    responses: Record<string, any>;
    parameters: Record<string, any>;
    examples: Record<string, any>;
  };
  tags: Array<{ name: string; description: string; externalDocs?: { url: string; description: string } }>;
}

interface DocumentationPage {
  id: string;
  slug: string;
  title: string;
  description: string;
  content: string; // Markdown
  category: string;
  tags: string[];
  version: string;
  isPublic: boolean;
  requiresAuth: boolean;
  requiredRole?: string;
  order: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  lastEditedBy?: string;
}

interface ArchitectureDiagram {
  id: string;
  name: string;
  description: string;
  type: "system" | "sequence" | "deployment" | "data-flow" | "component" | "infrastructure";
  mermaid: string; // Mermaid.js syntax
  version: string;
  tags: string[];
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface SdkReference {
  id: string;
  language: "typescript" | "kotlin" | "swift" | "python" | "go" | "rust";
  version: string;
  packageName: string;
  installCommand: string;
  classes: SdkClass[];
  functions: SdkFunction[];
  examples: SdkExample[];
  changelog: SdkChangelogEntry[];
  generatedAt: string;
}

interface SdkClass {
  name: string;
  description: string;
  methods: SdkMethod[];
  properties: SdkProperty[];
  extends?: string;
  implements?: string[];
}

interface SdkMethod {
  name: string;
  description: string;
  parameters: SdkParameter[];
  returnType: string;
  isAsync: boolean;
  isStatic: boolean;
  throws?: string[];
  example?: string;
}

interface SdkProperty {
  name: string;
  type: string;
  description: string;
  isRequired: boolean;
  defaultValue?: string;
}

interface SdkParameter {
  name: string;
  type: string;
  description: string;
  isRequired: boolean;
  defaultValue?: string;
}

interface SdkFunction {
  name: string;
  description: string;
  parameters: SdkParameter[];
  returnType: string;
  isAsync: boolean;
  example?: string;
}

interface SdkExample {
  title: string;
  description: string;
  code: string;
  language: string;
}

interface SdkChangelogEntry {
  version: string;
  date: string;
  changes: Array<{ type: "added" | "changed" | "deprecated" | "removed" | "fixed" | "security"; description: string }>;
}

interface Guide {
  id: string;
  slug: string;
  title: string;
  description: string;
  content: string; // Markdown
  category: "getting-started" | "authentication" | "api-reference" | "sdks" | "webhooks" | "best-practices" | "troubleshooting" | "migration";
  difficulty: "beginner" | "intermediate" | "advanced";
  estimatedTime: string; // e.g., "5 min", "30 min"
  prerequisites: string[];
  tags: string[];
  version: string;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface InteractiveExample {
  id: string;
  title: string;
  description: string;
  endpoint: string;
  method: string;
  parameters: InteractiveParameter[];
  responseExample: unknown;
  codeExamples: Record<string, string>;
  isRunnable: boolean;
}

interface InteractiveParameter {
  name: string;
  in: "query" | "path" | "header" | "body";
  type: string;
  description: string;
  required: boolean;
  default?: string;
  enum?: string[];
}

// In-memory storage
const documentationPages = new Map<string, DocumentationPage>();
const architectureDiagrams = new Map<string, ArchitectureDiagram>();
const sdkReferences = new Map<string, SdkReference>();
const guides = new Map<string, Guide>();
const interactiveExamples = new Map<string, InteractiveExample>();

// Kotlin client code (extracted to avoid template literal nesting issues)
const KOTLIN_CLIENT_CODE = `\`\`\`kotlin
// MeetzoClient.kt
class MeetzoClient @Inject constructor(
  private val config: MeetzoConfig
) {
  private val client = OkHttpClient.Builder()
    .addInterceptor { chain ->
      val request = chain.request().newBuilder()
        .addHeader("Authorization", "Bearer " + "\${config.apiKey}")
        .addHeader("User-Agent", "MeetzoAndroidSDK/1.0")
        .build()
      chain.proceed(request)
    }
    .build()

  suspend fun getProfile(uid: String): Result<UserProfile> {
    val request = Request.Builder()
      .url("\${config.baseUrl}/api/profile?uid=$uid")
      .get()
      .build()

    return client.newCall(request).execute().use { response ->
      if (response.isSuccessful) {
        Result.success(json.decodeFromString<UserProfile>(response.body?.string() ?: ""))
      } else {
        Result.failure(ApiException(response.code, response.message))
      }
    }
  }
}
\`\`\``;

// Initialize default documentation
function initializeDefaultDocumentation(): void {
  // Default pages
  const defaultPages: DocumentationPage[] = [
    {
      id: "getting-started",
      slug: "getting-started",
      title: "Getting Started",
      description: "Quick start guide for Meetzo API",
      content: `# Getting Started with Meetzo API

Welcome to the Meetzo API documentation! This guide will help you get started with integrating Meetzo into your application.

## Authentication

All API requests require authentication using either:
- **Bearer Token** (JWT) for user-facing operations
- **API Key** for server-to-server communication

## Base URL

\`\`\`
https://api.meetzo.online
\`\`\`

## Rate Limits

- Free tier: 1,000 requests/day
- Starter: 10,000 requests/hour
- Pro: 100,000 requests/hour
- Enterprise: 1,000,000 requests/hour

## First Steps

1. Create an account at [meetzo.online](https://meetzo.online)
2. Generate an API key from the Developer Dashboard
3. Make your first request

\`\`\`bash
curl -H "Authorization: Bearer YOUR_TOKEN" \\
  https://api.meetzo.online/api/profile
\`\`\``,
      category: "getting-started",
      tags: ["intro", "authentication", "basics"],
      version: "1.0.0",
      isPublic: true,
      requiresAuth: false,
      order: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "authentication",
      slug: "authentication",
      title: "Authentication Guide",
      description: "Complete authentication flow documentation",
      content: `# Authentication

Meetzo supports multiple authentication methods for different use cases.

## User Authentication (OAuth 2.0 / JWT)

### Web App (Authorization Code Flow)

1. Redirect user to: \`https://meetzo.online/auth/google\`
2. User authorizes and is redirected back with \`code\`
3. Exchange code for tokens:
\`\`\`bash
POST /api/auth/google/callback
{ "code": "AUTH_CODE" }
\`\`\`

### Mobile App (Google Native Sign-In)

1. Get Google ID Token from Google Sign-In
2. Exchange for Meetzo session:
\`\`\`bash
POST /api/auth/google/native
{ "id_token": "GOOGLE_ID_TOKEN" }
\`\`\`

## API Key Authentication

For server-to-server communication:

\`\`\`bash
curl -H "X-API-Key: mz_live_..." \\
  https://api.meetzo.online/api/v1/me
\`\`\`

## Token Refresh

Access tokens expire in 15 minutes. Refresh using:

\`\`\`bash
POST /api/auth/token
{ "refresh_token": "REFRESH_TOKEN" }
\`\`\`

Or with header:
\`\`\`bash
curl -H "x-refresh-token: REFRESH_TOKEN" \\
  https://api.meetzo.online/api/auth/token
\`\`\``,
      category: "authentication",
      tags: ["oauth", "jwt", "api-keys", "mobile"],
      version: "1.0.0",
      isPublic: true,
      requiresAuth: false,
      order: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "webhooks",
      slug: "webhooks",
      title: "Webhooks Guide",
      description: "Real-time event notifications via webhooks",
      content: `# Webhooks

Receive real-time notifications when events occur in your Meetzo application.

## Available Events

- \`user.created\` - New user registered
- \`user.updated\` - User profile updated
- \`match.created\` - New match created
- \`message.sent\` - New message sent
- \`like.created\` - User liked another user
- \`profile.updated\` - Profile updated
- \`payment.completed\` - Payment successful
- \`subscription.created\` - New subscription
- \`subscription.cancelled\` - Subscription cancelled

## Creating a Webhook

\`\`\`bash
POST /api/webhooks
{
  "url": "https://your-app.com/webhooks/meetzo",
  "events": ["match.created", "message.sent"]
}
\`\`\`

## Verifying Signatures

All webhook payloads are signed with HMAC-SHA256:

\`\`\`javascript
const crypto = require('crypto');
const signature = req.headers['x-webhook-signature'];
const expected = 'sha256=' + crypto.createHmac('sha256', WEBHOOK_SECRET)
  .update(JSON.stringify(req.body))
  .digest('hex');

if (signature !== expected) {
  return res.status(401).send('Invalid signature');
}
\`\`\`

## Retry Policy

Failed deliveries are retried with exponential backoff:
- Attempt 1: Immediate
- Attempt 2: 1 minute
- Attempt 3: 5 minutes
- Attempt 4: 15 minutes
- Attempt 5: 1 hour

After 5 failures, the webhook is disabled.`,
      category: "webhooks",
      tags: ["webhooks", "events", "real-time"],
      version: "1.0.0",
      isPublic: true,
      requiresAuth: true,
      order: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "sdks",
      slug: "sdks",
      title: "SDK Reference",
      description: "Official SDKs for popular languages",
      content: `# SDK Reference

Official Meetzo SDKs for seamless integration.

## Available SDKs

| Language | Package | Install |
|----------|---------|---------|
| TypeScript | \`@meetzo/sdk\` | \`npm install @meetzo/sdk\` |
| Kotlin | \`online.meetzo.sdk\` | \`implementation("online.meetzo.sdk:1.0.0")\` |
| Swift | \`MeetzoSDK\` | Swift Package Manager |
| Python | \`meetzo-sdk\` | \`pip install meetzo-sdk\` |
| Go | \`github.com/meetzo/sdk-go\` | \`go get github.com/meetzo/sdk-go\` |
| Rust | \`meetzo-sdk\` | Add to \`Cargo.toml\` |

## Quick Example (TypeScript)

\`\`\`typescript
import { MeetzoClient } from '@meetzo/sdk';

const client = new MeetzoClient({
  apiKey: 'mz_live_...'
});

// Get current user profile
const profile = await client.getProfile('user_uid');

// Discover profiles
const profiles = await client.discoverProfiles({
  country: 'US',
  verifiedOnly: true
}, 20);

// Like a profile
const result = await client.likeProfile('target_uid', 'super_like');
if (result.matched) {
  console.log('It\'s a match!');
}
\`\`\``,
      category: "sdks",
      tags: ["sdks", "typescript", "kotlin", "swift", "python", "go", "rust"],
      version: "1.0.0",
      isPublic: true,
      requiresAuth: false,
      order: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "rate-limits",
      slug: "rate-limits",
      title: "Rate Limits & Quotas",
      description: "Understanding API rate limits and quotas",
      content: `# Rate Limits

Meetzo API implements tiered rate limits to ensure fair usage.

## Rate Limit Tiers

| Tier | Requests | Window | Burst |
|------|----------|--------|-------|
| Free | 1,000 | 24 hours | 10/min |
| Starter | 10,000 | 1 hour | 100/min |
| Pro | 100,000 | 1 hour | 1,000/min |
| Enterprise | 1,000,000 | 1 hour | 10,000/min |

## Rate Limit Headers

Every response includes rate limit information:

\`\`\`http
X-RateLimit-Limit: 10000
X-RateLimit-Remaining: 9995
X-RateLimit-Reset: 1699900800
Retry-After: 60
\`\`\`

## Handling Rate Limits

When you receive a \`429 Too Many Requests\` response:

\`\`\`javascript
async function requestWithRetry(url, options, retries = 3) {
  const response = await fetch(url, options);

  if (response.status === 429) {
    const retryAfter = parseInt(response.headers.get('Retry-After') || '60');
    await new Promise(r => setTimeout(r, retryAfter * 1000));
    return requestWithRetry(url, options, retries - 1);
  }

  return response;
}
\`\`\`

## Special Endpoints

Some endpoints have stricter limits:
- \`/api/auth/*\`: 10 requests/minute
- \`/api/otp/*\`: 5 requests/hour
- \`/api/swipe\`: 60 requests/minute
- \`/api/discover\`: 30 requests/minute`,
      category: "best-practices",
      tags: ["rate-limits", "quotas", "throttling"],
      version: "1.0.0",
      isPublic: true,
      requiresAuth: false,
      order: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "error-handling",
      slug: "error-handling",
      title: "Error Handling",
      description: "API error codes and handling strategies",
      content: `# Error Handling

Understanding and handling API errors effectively.

## Error Response Format

All errors follow a consistent format:

\`\`\`json
{
  "error": "Human-readable error message",
  "code": "ERROR_CODE",
  "details": {}
}
\`\`\`

## HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200 | Success |
| 201 | Created |
| 400 | Bad Request |
| 401 | Unauthorized |
| 403 | Forbidden |
| 404 | Not Found |
| 409 | Conflict |
| 422 | Unprocessable Entity |
| 429 | Too Many Requests |
| 500 | Internal Server Error |
| 503 | Service Unavailable |

## Common Error Codes

| Code | HTTP Status | Description |
|------|-------------|-------------|
| \`INVALID_CREDENTIALS\` | 401 | Invalid email/password |
| \`TOKEN_EXPIRED\` | 401 | Access token expired |
| \`TOKEN_INVALID\` | 401 | Malformed or tampered token |
| \`INSUFFICIENT_PERMISSIONS\` | 403 | Missing required scope |
| \`RESOURCE_NOT_FOUND\` | 404 | Requested resource doesn't exist |
| \`RATE_LIMIT_EXCEEDED\` | 429 | Rate limit exceeded |
| \`VALIDATION_ERROR\` | 422 | Request validation failed |
| \`DUPLICATE_RESOURCE\` | 409 | Resource already exists |
| \`QUOTA_EXCEEDED\` | 403 | Feature quota exceeded |

## Retry Strategy

\`\`\`javascript
const RETRYABLE_CODES = ['RATE_LIMIT_EXCEEDED', 'SERVICE_UNAVAILABLE', 'INTERNAL_ERROR'];

async function apiRequest(url, options) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, options);

    if (!response.ok) {
      const error = await response.json();

      if (RETRYABLE_CODES.includes(error.code) && attempt < 2) {
        const delay = Math.min(1000 * 2 ** attempt, 10000);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }

      throw new ApiError(error.code, error.error, response.status);
    }

    return response.json();
  }
}
\`\`\``,
      category: "best-practices",
      tags: ["errors", "error-codes", "retry", "handling"],
      version: "1.0.0",
      isPublic: true,
      requiresAuth: false,
      order: 2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
  ];

  for (const page of defaultPages) {
    documentationPages.set(page.id, page);
  }

  // Default architecture diagrams
  const defaultDiagrams: ArchitectureDiagram[] = [
    {
      id: "system-overview",
      name: "System Overview",
      description: "High-level system architecture",
      type: "system",
      mermaid: `graph TB
    subgraph Client["Client Applications"]
      Web[Web App<br/>Next.js Static Export]
      Android[Android App<br/>Kotlin + Compose]
      ThirdParty[Third-party Apps]
    end

    subgraph Edge["Edge Layer"]
      CDN[Cloudflare CDN]
      WAF[Cloudflare WAF]
      DNS[Cloudflare DNS]
    end

    subgraph API["API Layer"]
      LB[Load Balancer]
      API1[API Server 1]
      API2[API Server 2]
      APIN[API Server N]
    end

    subgraph Services["Core Services"]
      Auth[Auth Service]
      Profile[Profile Service]
      Match[Match Service]
      Chat[Chat Service<br/>WebSocket]
      Discovery[Discovery Service]
      Notification[Notification Service]
      Payment[Payment Service]
    end

    subgraph Data["Data Layer"]
      PostgreSQL[(PostgreSQL<br/>Primary)]
      Redis[(Redis<br/>Cache/Sessions)]
      SQLite[(SQLite<br/>Local Dev)]
      S3[R2/S3<br/>Media Storage]
    end

    subgraph Async["Async Processing"]
      Queue[Job Queue]
      Workers[Background Workers]
      Scheduler[Task Scheduler]
    end

    Web --> CDN
    Android --> CDN
    ThirdParty --> CDN
    CDN --> WAF
    WAF --> DNS
    DNS --> LB
    LB --> API1
    LB --> API2
    LB --> APIN
    API1 --> Auth
    API1 --> Profile
    API1 --> Match
    API1 --> Chat
    API1 --> Discovery
    API1 --> Notification
    API1 --> Payment
    Auth --> PostgreSQL
    Profile --> PostgreSQL
    Match --> PostgreSQL
    Chat --> Redis
    Discovery --> PostgreSQL
    Notification --> Queue
    Payment --> PostgreSQL
    Workers --> Queue
    Workers --> PostgreSQL
    Workers --> Redis
    Scheduler --> PostgreSQL
    Profile --> S3
    Chat --> S3`,
      version: "1.0.0",
      tags: ["architecture", "overview", "system"],
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "auth-flow",
      name: "Authentication Flow",
      description: "User authentication sequence diagram",
      type: "sequence",
      mermaid: `sequenceDiagram
    participant User
    participant Client
    participant API
    participant Google
    participant DB

    Note over User,DB: Google Native Sign-In (Mobile)
    User->>Client: Clicks "Sign in with Google"
    Client->>Google: Request ID Token
    Google-->>Client: Returns ID Token
    Client->>API: POST /api/auth/google/native {id_token}
    API->>Google: Verify ID Token (JWKS)
    Google-->>API: Token valid + user info
    API->>DB: Find/Create user
    DB-->>API: User record
    API->>API: Generate JWT + Refresh Token
    API-->>Client: {access_token, refresh_token, user}
    Client->>Client: Store tokens securely
    Client-->>User: Signed in

    Note over User,DB: Token Refresh
    Client->>API: POST /api/auth/token (with refresh_token)
    API->>DB: Validate refresh token
    DB-->>API: Valid
    API->>API: Generate new access_token
    API-->>Client: {access_token}

    Note over User,DB: Web OAuth Flow
    User->>Client: Clicks "Sign in with Google"
    Client->>API: GET /api/auth/google
    API-->>Client: Redirect to Google OAuth
    Client->>Google: User authorizes
    Google->>API: Callback with auth code
    API->>Google: Exchange code for tokens
    Google-->>API: Access token + ID token
    API->>Google: Verify ID token
    Google-->>API: User info
    API->>DB: Find/Create user
    DB-->>API: User record
    API->>API: Generate JWT + Refresh Token
    API-->>Client: Redirect with tokens`,
      version: "1.0.0",
      tags: ["authentication", "oauth", "sequence"],
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "match-flow",
      name: "Match & Chat Flow",
      description: "User matching and messaging sequence",
      type: "sequence",
      mermaid: `sequenceDiagram
    participant UserA
    participant UserB
    participant API
    participant DB
    participant ChatWS
    participant Push

    Note over UserA,Push: Discovery & Like
    UserA->>API: GET /api/discover
    API->>DB: Query candidates
    DB-->>API: Profiles
    API-->>UserA: Profile cards

    UserA->>API: POST /api/swipe {targetUid: B, action: like}
    API->>DB: Record like
    API->>DB: Check mutual like
    alt Mutual Like
      API->>DB: Create match
      API->>ChatWS: Notify match created
      API->>Push: Send match notification to B
      API-->>UserA: {matched: true, match: {...}}
      Push-->>UserB: "You have a new match!"
    else No Match
      API-->>UserA: {matched: false}
    end

    Note over UserA,Push: Messaging
    UserA->>API: POST /api/match/{id}/messages {content: "Hi!"}
    API->>DB: Store message
    API->>ChatWS: Broadcast to match participants
    ChatWS-->>UserB: Real-time message
    API->>Push: Send push if B offline
    API-->>UserA: Message sent confirmation

    Note over UserA,Push: Read Receipts
    UserB->>API: POST /api/match/{id}/read
    API->>DB: Update read status
    API->>ChatWS: Broadcast read receipt
    ChatWS-->>UserA: Message read`,
      version: "1.0.0",
      tags: ["matching", "chat", "messaging", "sequence"],
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "deployment",
      name: "Deployment Architecture",
      description: "Production deployment topology",
      type: "deployment",
      mermaid: `graph TB
    subgraph Cloudflare["Cloudflare Network"]
      CDN[CDN + WAF + DDoS]
      Pages[Cloudflare Pages<br/>Web App]
      Workers[Cloudflare Workers<br/>Edge Functions]
    end

    subgraph GCP["Google Cloud Platform"]
      subgraph Compute["Compute Engine"]
        API1[API Server<br/>e2-standard-4]
        API2[API Server<br/>e2-standard-4]
        API3[API Server<br/>e2-standard-4]
      end

      subgraph Network["VPC Network"]
        LB[Cloud Load Balancer]
        NAT[Cloud NAT]
      end

      subgraph Data["Data Services"]
        SQL[Cloud SQL<br/>PostgreSQL]
        Redis[Memorystore<br/>Redis]
        Storage[Cloud Storage<br/>Media]
      end

      subgraph Ops["Operations"]
        Monitoring[Cloud Monitoring]
        Logging[Cloud Logging]
        Trace[Cloud Trace]
        Debug[Cloud Debugger]
      end
    end

    subgraph External["External Services"]
      Google[Google OAuth]
      Firebase[Firebase Auth<br/>+ FCM]
      Razorpay[Razorpay Payments]
      Resend[Resend Email]
      Telegram[Telegram Bot API]
      TURN[TURN/STUN Servers]
    end

    Users[Users] --> CDN
    CDN --> Pages
    CDN --> LB
    CDN --> Workers
    LB --> API1
    LB --> API2
    LB --> API3
    API1 --> SQL
    API1 --> Redis
    API1 --> Storage
    API1 --> Google
    API1 --> Firebase
    API1 --> Razorpay
    API1 --> Resend
    API1 --> Telegram
    API1 --> TURN
    Workers --> SQL
    Workers --> Redis
    Monitoring --> API1
    Logging --> API1
    Trace --> API1`,
      version: "1.0.0",
      tags: ["deployment", "infrastructure", "gcp", "cloudflare"],
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "data-flow",
      name: "Data Flow",
      description: "Data flow through the system",
      type: "data-flow",
      mermaid: `flowchart TD
    subgraph Input["Data Input"]
      UserActions[User Actions]
      Webhooks[Webhooks]
      Imports[Data Imports]
      Scheduled[Scheduled Jobs]
    end

    subgraph Processing["Processing Layer"]
      Validation[Validation & Sanitization]
      Auth[Authorization]
      RateLimit[Rate Limiting]
      BusinessLogic[Business Logic]
      Events[Event Emission]
    end

    subgraph Storage["Storage Layer"]
      PostgreSQL[(PostgreSQL)]
      Redis[(Redis Cache)]
      Search[Search Index]
      Blob[Blob Storage]
      Analytics[Analytics DB]
    end

    subgraph Output["Data Output"]
      APIResponses[API Responses]
      WebSocket[WebSocket Messages]
      PushNotifs[Push Notifications]
      Emails[Emails]
      Webhooks2[Outbound Webhooks]
      Reports[Reports/Exports]
    end

    UserActions --> Validation
    Webhooks --> Validation
    Imports --> Validation
    Scheduled --> Validation

    Validation --> Auth
    Auth --> RateLimit
    RateLimit --> BusinessLogic

    BusinessLogic --> Events
    BusinessLogic --> PostgreSQL
    BusinessLogic --> Redis
    BusinessLogic --> Blob
    BusinessLogic --> Search

    Events --> Analytics
    Events --> WebSocket
    Events --> PushNotifs
    Events --> Webhooks2

    PostgreSQL --> APIResponses
    Redis --> APIResponses
    Search --> APIResponses

    Analytics --> Reports`,
      version: "1.0.0",
      tags: ["data-flow", "architecture", "processing"],
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
  ];

  for (const diagram of defaultDiagrams) {
    architectureDiagrams.set(diagram.id, diagram);
  }

  // Default guides
  const defaultGuides: Guide[] = [
    {
      id: "getting-started-web",
      slug: "getting-started-web",
      title: "Building a Web Integration",
      description: "Step-by-step guide to integrate Meetzo into your web application",
      content: `# Building a Web Integration

Learn how to integrate Meetzo into your React/Next.js web application.

## Prerequisites

- Node.js 18+
- Meetzo account
- Basic React knowledge

## Installation

\`\`\`bash
npm install @meetzo/sdk
\`\`\`

## Configuration

Create a configuration file:

\`\`\`typescript
// lib/meetzo.ts
import { MeetzoClient } from '@meetzo/sdk';

export const meetzo = new MeetzoClient({
  apiKey: process.env.MEETZO_API_KEY!,
  baseUrl: 'https://api.meetzo.online',
});
\`\`\`

## Authentication

Implement the authentication flow:

\`\`\`typescript
// app/auth/callback/route.ts
import { meetzo } from '@/lib/meetzo';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');

  if (!code) {
    return Response.redirect('/auth/error');
  }

  try {
    const tokens = await meetzo.exchangeCodeForTokens(code);
    // Store tokens in secure HTTP-only cookies
    const response = Response.redirect('/dashboard');
    response.cookies.set('access_token', tokens.accessToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 15 * 60, // 15 minutes
    });
    response.cookies.set('refresh_token', tokens.refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60, // 30 days
    });
    return response;
  } catch (error) {
    return Response.redirect('/auth/error');
  }
}
\`\`\`

## Making API Calls

\`\`\`typescript
// components/ProfileCard.tsx
'use client';

import { useEffect, useState } from 'react';
import { meetzo } from '@/lib/meetzo';
import { isAdminUser } from "./adminAccess.js";

export function ProfileCard({ userId }: { userId: string }) {
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    meetzo.getProfile(userId).then(setProfile).catch(console.error);
  }, [userId]);

  if (!profile) return <div>Loading...</div>;

  return (
    <div className="profile-card">
      <img src={profile.photos?.[0]} alt={profile.fullName} />
      <h2>{profile.fullName}, {profile.age}</h2>
      <p>{profile.bio}</p>
    </div>
  );
}
\`\`\`

## Handling Errors

\`\`\`typescript
try {
  const result = await meetzo.likeProfile(targetId, 'super_like');
  if (result.matched) {
    showToast('It\'s a match! 🎉');
  }
} catch (error) {
  if (error.code === 'RATE_LIMIT_EXCEEDED') {
    showToast('Slow down! Too many likes.');
  } else if (error.code === 'QUOTA_EXCEEDED') {
    showToast('Upgrade to Premium for more Super Likes.');
  } else {
    showToast('Something went wrong. Try again.');
  }
}
\`\`\``,
      category: "getting-started",
      difficulty: "beginner",
      estimatedTime: "15 min",
      prerequisites: ["Node.js", "React/Next.js", "Meetzo account"],
      tags: ["web", "react", "nextjs", "integration"],
      version: "1.0.0",
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "getting-started-mobile",
      slug: "getting-started-mobile",
      title: "Building a Mobile Integration",
      description: "Integrate Meetzo into your iOS/Android application",
      content: `# Building a Mobile Integration

Integrate Meetzo into your native mobile applications.

## Android (Kotlin)

### Installation

Add to \`build.gradle.kts\`:

\`\`\`kotlin
dependencies {
  implementation("online.meetzo:sdk:1.0.0")
}
\`\`\`

### Configuration

` + KOTLIN_CLIENT_CODE + `

### Google Sign-In

\`\`\`kotlin
// GoogleSignInHelper.kt
class GoogleSignInHelper @Inject constructor(
  private val context: Context
) {
  fun signIn(): Task<GoogleSignInAccount> {
    val signInClient = GoogleSignIn.getClient(context, GoogleSignInOptions.Builder()
      .requestIdToken(BuildConfig.GOOGLE_WEB_CLIENT_ID)
      .requestEmail()
      .build())

    return signInClient.signInIntent
  }

  suspend fun exchangeForMeetzoToken(idToken: String): String {
    val response = meetzoClient.exchangeGoogleToken(idToken)
    return response.accessToken
  }
}
\`\`\`

## iOS (Swift)

### Installation

Add via Swift Package Manager:

\`\`\`swift
// Package.swift
dependencies: [
  .package(url: "https://github.com/meetzo/sdk-swift", from: "1.0.0")
]
\`\`\`

### Usage

\`\`\`swift
// MeetzoClient.swift
actor MeetzoClient {
  let config: MeetzoConfig
  let session: URLSession

  init(config: MeetzoConfig) {
    self.config = config
    self.session = URLSession.shared
  }

  func getProfile(uid: String) async throws -> UserProfile {
    let url = URL(string: "\\(config.baseURL)/api/profile?uid=\\(uid)")!
    var request = URLRequest(url: url)
    request.setValue("Bearer \\(config.apiKey)", forHTTPHeaderField: "Authorization")

    let (data, response) = try await session.data(for: request)
    guard let httpResponse = response as? HTTPURLResponse,
          httpResponse.statusCode == 200 else {
      throw MeetzoError.invalidResponse
    }
    return try JSONDecoder().decode(UserProfile.self, from: data)
  }
}
\`\`\`

## Push Notifications

### Android (FCM)

\`\`\`kotlin
// MeetzoFirebaseMessagingService.kt
class MeetzoFirebaseMessagingService : FirebaseMessagingService() {
  override fun onNewToken(token: String) {
    meetzoClient.registerPushToken(token, "fcm", "android")
  }

  override fun onMessageReceived(message: RemoteMessage) {
    // Handle notification
    val type = message.data["type"] ?: return
    when (type) {
      "match" -> showMatchNotification(message.data)
      "message" -> showMessageNotification(message.data)
      "like" -> showLikeNotification(message.data)
    }
  }
}
\`\`\`

### iOS (APNs)

\`\`\`swift
// AppDelegate.swift
func application(_ application: UIApplication,
                 didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
  let token = deviceToken.map { String(format: "%02.2hhx", $0) }.joined()
  MeetzoClient.shared.registerPushToken(token, kind: "apns", platform: "ios")
}
\`\`\``,
      category: "getting-started",
      difficulty: "intermediate",
      estimatedTime: "30 min",
      prerequisites: ["Android Studio / Xcode", "Kotlin / Swift", "Meetzo account"],
      tags: ["mobile", "android", "ios", "kotlin", "swift", "push"],
      version: "1.0.0",
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "webhook-integration",
      slug: "webhook-integration",
      title: "Webhook Integration Guide",
      description: "Set up and handle Meetzo webhooks in your application",
      content: `# Webhook Integration Guide

Receive real-time events from Meetzo via webhooks.

## Setting Up Webhooks

### 1. Create Webhook Endpoint

\`\`\`javascript
// webhook.js (Express.js)
const express = require('express');
const crypto = require('crypto');
const app = express();

app.use(express.json({ verify: (req, res, buf) => req.rawBody = buf }));

app.post('/webhooks/meetzo', (req, res) => {
  // Verify signature
  const signature = req.headers['x-webhook-signature'];
  const expected = 'sha256=' + crypto.createHmac('sha256', process.env.MEETZO_WEBHOOK_SECRET)
    .update(req.rawBody)
    .digest('hex');

  if (signature !== expected) {
    console.warn('Invalid webhook signature');
    return res.status(401).send('Invalid signature');
  }

  // Process event
  const event = req.body;
  console.log('Received event:', event.event, event.data);

  handleEvent(event.event, event.data);

  res.status(200).send('OK');
});

async function handleEvent(eventType, data) {
  switch (eventType) {
    case 'match.created':
      await notifyUsersOfMatch(data.match);
      break;
    case 'message.sent':
      await processNewMessage(data.message);
      break;
    case 'payment.completed':
      await activatePremiumFeatures(data.payment);
      break;
  }
}

app.listen(3000, () => console.log('Webhook server listening on port 3000'));
\`\`\`

### 2. Register Webhook with Meetzo

\`\`\`bash
curl -X POST https://api.meetzo.online/api/webhooks \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://your-app.com/webhooks/meetzo",
    "events": ["match.created", "message.sent", "payment.completed"]
  }'
\`\`\`

### 3. Test Webhook

\`\`\`bash
curl -X POST https://api.meetzo.online/api/webhooks/WEBHOOK_ID/test \
  -H "Authorization: Bearer YOUR_API_KEY"
\`\`\`

## Event Reference

### match.created

\`\`\`json
{
  "event": "match.created",
  "timestamp": "2024-01-15T10:30:00Z",
  "data": {
    "match": {
      "id": "match_abc123",
      "users": ["user_1", "user_2"],
      "createdAt": "2024-01-15T10:30:00Z"
    }
  }
}
\`\`\`

### message.sent

\`\`\`json
{
  "event": "message.sent",
  "timestamp": "2024-01-15T10:31:00Z",
  "data": {
    "message": {
      "id": "msg_xyz789",
      "matchId": "match_abc123",
      "senderUid": "user_1",
      "content": "Hey! Great to match with you!",
      "type": "text",
      "createdAt": "2024-01-15T10:31:00Z"
    }
  }
}
\`\`\`

### payment.completed

\`\`\`json
{
  "event": "payment.completed",
  "timestamp": "2024-01-15T10:32:00Z",
  "data": {
    "payment": {
      "id": "pay_123",
      "userId": "user_1",
      "planId": "premium_monthly",
      "amount": 999,
      "currency": "USD",
      "status": "completed",
      "completedAt": "2024-01-15T10:32:00Z"
    }
  }
}
\`\`\`

## Best Practices

1. **Respond quickly** - Acknowledge within 200ms, process asynchronously
2. **Handle duplicates** - Use event IDs for idempotency
3. **Verify signatures** - Always validate HMAC signatures
4. **Log everything** - Store events for debugging and replay
5. **Monitor failures** - Alert on repeated delivery failures

## Retry Handling

Meetzo retries failed deliveries with exponential backoff. Your endpoint should:
- Return 2xx within 10 seconds
- Be idempotent (same event may be delivered multiple times)
- Handle out-of-order delivery`,
      category: "webhooks",
      difficulty: "intermediate",
      estimatedTime: "20 min",
      prerequisites: ["Web server", "HTTPS endpoint", "Basic crypto knowledge"],
      tags: ["webhooks", "events", "integration", "real-time"],
      version: "1.0.0",
      isPublic: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
  ];

  for (const guide of defaultGuides) {
    guides.set(guide.id, guide);
  }

  // Default interactive examples
  const defaultExamples: InteractiveExample[] = [
    {
      id: "get-profile",
      title: "Get User Profile",
      description: "Retrieve a user's public profile information",
      endpoint: "/api/profile",
      method: "GET",
      parameters: [
        { name: "uid", in: "query", type: "string", description: "User ID (optional, defaults to authenticated user)", required: false },
      ],
      responseExample: {
        uid: "user_abc123",
        fullName: "Alex Johnson",
        age: 28,
        bio: "Love hiking and good coffee ☕",
        photos: ["https://cdn.meetzo.online/photos/user_abc123/photo1.jpg"],
        location: "US",
        city: "San Francisco",
        verified: "verified",
        premiumStatus: "active",
        interests: ["hiking", "coffee", "photography", "travel"],
      },
      codeExamples: {
        curl: 'curl -H "Authorization: Bearer TOKEN" "https://api.meetzo.online/api/profile?uid=user_abc123"',
        typescript: 'const profile = await client.getProfile("user_abc123");',
        python: 'profile = client.get_profile("user_abc123")',
        kotlin: 'val profile = client.getProfile("user_abc123")',
        swift: 'let profile = try await client.getProfile(uid: "user_abc123")',
        go: 'profile, _ := client.GetProfile(ctx, "user_abc123")',
        rust: 'let profile = client.get_profile("user_abc123").await?;',
      },
      isRunnable: true,
    },
    {
      id: "discover-profiles",
      title: "Discover Profiles",
      description: "Find potential matches with filtering",
      endpoint: "/api/discover",
      method: "GET",
      parameters: [
        { name: "country", in: "query", type: "string", description: "Filter by country code", required: false },
        { name: "verifiedOnly", in: "query", type: "boolean", description: "Only show verified profiles", required: false },
        { name: "maxDistanceKm", in: "query", type: "integer", description: "Maximum distance in kilometers", required: false },
        { name: "limit", in: "query", type: "integer", description: "Number of profiles to return (max 100)", required: false, default: "20" },
      ],
      responseExample: [{
        uid: "user_xyz789",
        fullName: "Sarah Chen",
        age: 26,
        photos: ["https://cdn.meetzo.online/photos/user_xyz789/photo1.jpg"],
        location: "US",
        city: "San Francisco",
        verified: "verified",
        interests: ["yoga", "cooking", "reading"],
      }],
      codeExamples: {
        curl: 'curl -H "Authorization: Bearer TOKEN" "https://api.meetzo.online/api/discover?country=US&verifiedOnly=true&limit=10"',
        typescript: 'const profiles = await client.discoverProfiles({ country: "US", verifiedOnly: true }, 10);',
        python: 'profiles = client.discover_profiles(country="US", verified_only=True, limit=10)',
      },
      isRunnable: true,
    },
    {
      id: "like-profile",
      title: "Like a Profile",
      description: "Send a like or super like to another user",
      endpoint: "/api/swipe",
      method: "POST",
      parameters: [
        { name: "targetUid", in: "body", type: "string", description: "User ID to like", required: true },
        { name: "action", in: "body", type: "string", description: "like, super_like, or pass", required: true, enum: ["like", "super_like", "pass"] },
      ],
      responseExample: {
        matched: true,
        match: {
          id: "match_abc123",
          users: ["user_current", "user_xyz789"],
          createdAt: "2024-01-15T10:30:00Z",
        },
        likesRemaining: 8,
      },
      codeExamples: {
        curl: 'curl -X POST -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" -d \'{"targetUid":"user_xyz789","action":"super_like"}\' "https://api.meetzo.online/api/swipe"',
        typescript: 'const result = await client.likeProfile("user_xyz789", "super_like");',
        python: 'result = client.like_profile("user_xyz789", "super_like")',
      },
      isRunnable: true,
    },
    {
      id: "send-message",
      title: "Send Message",
      description: "Send a message in a match conversation",
      endpoint: "/api/match/{matchId}/messages",
      method: "POST",
      parameters: [
        { name: "matchId", in: "path", type: "string", description: "Match ID", required: true },
        { name: "content", in: "body", type: "string", description: "Message content", required: true },
        { name: "type", in: "body", type: "string", description: "Message type: text, image, voice, video", required: false, default: "text", enum: ["text", "image", "voice", "video"] },
      ],
      responseExample: {
        id: "msg_abc123",
        matchId: "match_xyz789",
        senderUid: "user_current",
        content: "Hey! Great to match with you!",
        type: "text",
        createdAt: "2024-01-15T10:31:00Z",
      },
      codeExamples: {
        curl: 'curl -X POST -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" -d \'{"content":"Hey! Great to match with you!"}\' "https://api.meetzo.online/api/match/match_xyz789/messages"',
        typescript: 'const message = await client.sendMessage("match_xyz789", "Hey! Great to match with you!");',
      },
      isRunnable: true,
    },
    {
      id: "create-webhook",
      title: "Create Webhook",
      description: "Register a webhook endpoint for real-time events",
      endpoint: "/api/webhooks",
      method: "POST",
      parameters: [
        { name: "url", in: "body", type: "string", description: "HTTPS endpoint to receive events", required: true },
        { name: "events", in: "body", type: "array", description: "Array of event types to subscribe to", required: true },
      ],
      responseExample: {
        id: "wh_abc123",
        url: "https://your-app.com/webhooks/meetzo",
        events: ["match.created", "message.sent"],
        secret: "whsec_abc123...",
        isActive: true,
        createdAt: "2024-01-15T10:30:00Z",
      },
      codeExamples: {
        curl: 'curl -X POST -H "X-API-Key: mz_live_..." -H "Content-Type: application/json" -d \'{"url":"https://your-app.com/webhooks/meetzo","events":["match.created","message.sent"]}\' "https://api.meetzo.online/api/webhooks"',
        typescript: 'const webhook = await client.registerWebhook("https://your-app.com/webhooks/meetzo", ["match.created", "message.sent"]);',
      },
      isRunnable: true,
    },
  ];

  for (const example of defaultExamples) {
    interactiveExamples.set(example.id, example);
  }
}

// API Handlers
export async function handleGetOpenApiSpec(c: Ctx): Promise<Response> {
  const spec = generateOpenApiSpec();
  return c.json(spec);
}

function generateOpenApiSpec(): ApiDocumentation {
  return {
    openapi: "3.1.0",
    info: {
      title: "Meetzo API",
      version: "1.0.0",
      description: "Meetzo Dating & Social Platform API - Build amazing social experiences",
      contact: { name: "Meetzo Team", url: "https://meetzo.online", email: "api@meetzo.online" },
      license: { name: "Proprietary", url: "https://meetzo.online/terms" },
    },
    servers: [
      { url: "https://api.meetzo.online", description: "Production server" },
      { url: "https://api-staging.meetzo.online", description: "Staging server" },
      { url: "http://localhost:8080", description: "Local development" },
    ],
    security: [
      { BearerAuth: [] },
      { ApiKeyAuth: [] },
    ],
    paths: {
      "/api/profile": {
        get: {
          summary: "Get user profile",
          description: "Retrieve profile information for the authenticated user or a specific user",
          operationId: "getProfile",
          tags: ["Profiles"],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: "uid", in: "query", description: "User ID (optional, defaults to authenticated user)", schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Profile retrieved successfully", content: { "application/json": { schema: { $ref: "#/components/schemas/Profile" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "404": { description: "Profile not found", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
        post: {
          summary: "Update user profile",
          description: "Update the authenticated user's profile information",
          operationId: "updateProfile",
          tags: ["Profiles"],
          security: [{ BearerAuth: [] }],
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/ProfileUpdate" } } } },
          responses: {
            "200": { description: "Profile updated successfully", content: { "application/json": { schema: { $ref: "#/components/schemas/Profile" } } } },
            "400": { description: "Invalid request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
      "/api/discover": {
        get: {
          summary: "Discover profiles",
          description: "Find potential matches with various filters",
          operationId: "discoverProfiles",
          tags: ["Discovery"],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: "country", in: "query", schema: { type: "string" }, description: "Filter by country code" },
            { name: "verifiedOnly", in: "query", schema: { type: "boolean" }, description: "Only show verified profiles" },
            { name: "maxDistanceKm", in: "query", schema: { type: "integer" }, description: "Maximum distance in kilometers" },
            { name: "limit", in: "query", schema: { type: "integer", default: 20 }, description: "Number of profiles to return" },
          ],
          responses: {
            "200": { description: "Profiles retrieved", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Profile" } } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
      "/api/swipe": {
        post: {
          summary: "Like or pass a profile",
          description: "Send a like, super like, or pass on a profile",
          operationId: "swipeProfile",
          tags: ["Matching"],
          security: [{ BearerAuth: [] }],
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/SwipeRequest" } } } },
          responses: {
            "200": { description: "Swipe recorded", content: { "application/json": { schema: { $ref: "#/components/schemas/SwipeResponse" } } } },
            "400": { description: "Invalid request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "429": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
      "/api/matches": {
        get: {
          summary: "List matches",
          description: "Get all matches for the authenticated user",
          operationId: "listMatches",
          tags: ["Matches"],
          security: [{ BearerAuth: [] }],
          responses: {
            "200": { description: "Matches retrieved", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Match" } } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
      "/api/match/{matchId}/messages": {
        get: {
          summary: "Get messages",
          description: "Retrieve messages for a specific match",
          operationId: "getMessages",
          tags: ["Messages"],
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: "matchId", in: "path", required: true, schema: { type: "string" } },
            { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
            { name: "offset", in: "query", schema: { type: "integer", default: 0 } },
          ],
          responses: {
            "200": { description: "Messages retrieved", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Message" } } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "404": { description: "Match not found", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
        post: {
          summary: "Send message",
          description: "Send a message in a match conversation",
          operationId: "sendMessage",
          tags: ["Messages"],
          security: [{ BearerAuth: [] }],
          parameters: [{ name: "matchId", in: "path", required: true, schema: { type: "string" } }],
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/MessageRequest" } } } },
          responses: {
            "201": { description: "Message sent", content: { "application/json": { schema: { $ref: "#/components/schemas/Message" } } } },
            "400": { description: "Invalid request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "404": { description: "Match not found", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
      "/api/webhooks": {
        get: {
          summary: "List webhooks",
          description: "List all webhooks for the authenticated developer",
          operationId: "listWebhooks",
          tags: ["Webhooks"],
          security: [{ ApiKeyAuth: [] }],
          responses: {
            "200": { description: "Webhooks retrieved", content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Webhook" } } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
        post: {
          summary: "Create webhook",
          description: "Register a new webhook endpoint",
          operationId: "createWebhook",
          tags: ["Webhooks"],
          security: [{ ApiKeyAuth: [] }],
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/WebhookRequest" } } } },
          responses: {
            "201": { description: "Webhook created", content: { "application/json": { schema: { $ref: "#/components/schemas/Webhook" } } } },
            "400": { description: "Invalid request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
      "/api/webhooks/{id}": {
        patch: { summary: "Update webhook", tags: ["Webhooks"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Webhook updated" } } },
        delete: { summary: "Delete webhook", tags: ["Webhooks"], security: [{ ApiKeyAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Webhook deleted" } } },
      },
      "/api/keys": {
        get: { summary: "List API keys", tags: ["Developer"], security: [{ BearerAuth: [] }], responses: { "200": { description: "API keys retrieved" } } },
        post: { summary: "Create API key", tags: ["Developer"], security: [{ BearerAuth: [] }], responses: { "201": { description: "API key created" } } },
      },
      "/api/keys/{id}": {
        patch: { summary: "Update API key", tags: ["Developer"], security: [{ BearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "API key updated" } } },
        delete: { summary: "Revoke API key", tags: ["Developer"], security: [{ BearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "API key revoked" } } },
      },
      "/api/sdk/generate": {
        post: { summary: "Generate SDK", tags: ["Developer"], security: [{ BearerAuth: [] }], responses: { "200": { description: "Generated SDK" } } },
      },
      "/api/auth/google/native": {
        post: {
          summary: "Google native sign-in",
          description: "Exchange Google ID token for Meetzo session (mobile)",
          operationId: "googleNativeSignIn",
          tags: ["Authentication"],
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/GoogleNativeRequest" } } } },
          responses: {
            "200": { description: "Sign-in successful", content: { "application/json": { schema: { $ref: "#/components/schemas/AuthResponse" } } } },
            "400": { description: "Invalid token", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
            "401": { description: "Token verification failed", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "JWT access token from authentication" },
        ApiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key", description: "API key for server-to-server authentication" },
      },
      schemas: {
        Profile: {
          type: "object",
          properties: {
            uid: { type: "string" },
            fullName: { type: "string" },
            age: { type: "integer" },
            gender: { type: "string", enum: ["male", "female", "non_binary", "prefer_not_to_say"] },
            bio: { type: "string" },
            photos: { type: "array", items: { type: "string" } },
            location: { type: "string" },
            city: { type: "string" },
            verified: { type: "string", enum: ["unverified", "pending", "verified"] },
            premiumStatus: { type: "string", enum: ["inactive", "active", "expired", "cancelled"] },
            interests: { type: "array", items: { type: "string" } },
            lookingFor: { type: "string" },
            ageMin: { type: "integer" },
            ageMax: { type: "integer" },
          },
        },
        ProfileUpdate: {
          type: "object",
          properties: {
            bio: { type: "string" },
            photos: { type: "array", items: { type: "string" } },
            interests: { type: "array", items: { type: "string" } },
            lookingFor: { type: "string" },
            ageMin: { type: "integer" },
            ageMax: { type: "integer" },
            location: { type: "string" },
          },
        },
        Match: {
          type: "object",
          properties: {
            id: { type: "string" },
            users: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 2 },
            createdAt: { type: "string", format: "date-time" },
            lastMessageAt: { type: "string", format: "date-time", nullable: true },
            lastMessage: { type: "string", nullable: true },
            unreadBy: { type: "array", items: { type: "string" } },
          },
        },
        Message: {
          type: "object",
          properties: {
            id: { type: "string" },
            matchId: { type: "string" },
            senderUid: { type: "string" },
            content: { type: "string" },
            type: { type: "string", enum: ["text", "image", "voice", "video"] },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        MessageRequest: {
          type: "object",
          required: ["content"],
          properties: {
            content: { type: "string", maxLength: 10000 },
            type: { type: "string", enum: ["text", "image", "voice", "video"], default: "text" },
          },
        },
        SwipeRequest: {
          type: "object",
          required: ["targetUid", "action"],
          properties: {
            targetUid: { type: "string" },
            action: { type: "string", enum: ["like", "super_like", "pass"] },
          },
        },
        SwipeResponse: {
          type: "object",
          properties: {
            matched: { type: "boolean" },
            match: { $ref: "#/components/schemas/Match", nullable: true },
            likesRemaining: { type: "integer", nullable: true },
            superLikesRemaining: { type: "integer", nullable: true },
          },
        },
        Webhook: {
          type: "object",
          properties: {
            id: { type: "string" },
            url: { type: "string", format: "uri" },
            events: { type: "array", items: { type: "string" } },
            secret: { type: "string" },
            isActive: { type: "boolean" },
            createdAt: { type: "string", format: "date-time" },
          },
        },
        WebhookRequest: {
          type: "object",
          required: ["url", "events"],
          properties: {
            url: { type: "string", format: "uri" },
            events: { type: "array", items: { type: "string" } },
          },
        },
        GoogleNativeRequest: {
          type: "object",
          required: ["id_token"],
          properties: {
            id_token: { type: "string" },
          },
        },
        AuthResponse: {
          type: "object",
          properties: {
            accessToken: { type: "string" },
            refreshToken: { type: "string" },
            user: { $ref: "#/components/schemas/Profile" },
          },
        },
        Error: {
          type: "object",
          properties: {
            error: { type: "string" },
            code: { type: "string" },
            details: { type: "object" },
          },
        },
      },
      responses: {
        "Unauthorized": { description: "Authentication required", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        "NotFound": { description: "Resource not found", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        "RateLimited": { description: "Rate limit exceeded", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
      parameters: {},
      examples: {},
    },
    tags: [
      { name: "Profiles", description: "User profile management" },
      { name: "Discovery", description: "Profile discovery and search" },
      { name: "Matching", description: "Matching and swiping" },
      { name: "Matches", description: "Match management" },
      { name: "Messages", description: "Messaging and chat" },
      { name: "Webhooks", description: "Webhook management" },
      { name: "Authentication", description: "Authentication and authorization" },
    ],
  };
}

// Documentation Pages
export async function handleListDocumentationPages(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const category = c.req.query("category");
  let pages = Array.from(documentationPages.values());
  if (category) pages = pages.filter(p => p.category === category);
  if (!isAdmin) pages = pages.filter(p => p.isPublic);

  pages.sort((a, b) => a.order - b.order);

  return json(c, { pages });
}

export async function handleGetDocumentationPage(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const slug = c.req.param("slug");
  const page = Array.from(documentationPages.values()).find(p => p.slug === slug);
  if (!page) return err("Page not found", 404);
  if (!page.isPublic && !isAdmin) return err("Access denied", 403);

  return json(c, page);
}

export async function handleCreateDocumentationPage(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<DocumentationPage, "id" | "createdAt" | "updatedAt" | "createdBy"> | null;
  if (!body) return err("Invalid request body", 400);

  const id = crypto.randomUUID();
  const now = nowIso();

  const page: DocumentationPage = {
    ...body,
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: auth.uid,
  };

  documentationPages.set(id, page);

  return json(c, page, 201);
}

export async function handleUpdateDocumentationPage(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const pageId = c.req.param("id");
  const page = documentationPages.get(pageId);
  if (!page) return err("Page not found", 404);

  const body = await c.req.json().catch(() => null) as Partial<DocumentationPage> | null;
  if (!body) return err("Invalid request body", 400);

  const updated = { ...page, ...body, updatedAt: nowIso(), lastEditedBy: auth.uid };
  documentationPages.set(pageId, updated);

  return json(c, updated);
}

// Architecture Diagrams
export async function handleListArchitectureDiagrams(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const type = c.req.query("type");
  let diagrams = Array.from(architectureDiagrams.values());
  if (type) diagrams = diagrams.filter(d => d.type === type);
  if (!isAdmin) diagrams = diagrams.filter(d => d.isPublic);

  return json(c, { diagrams });
}

export async function handleGetArchitectureDiagram(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const diagramId = c.req.param("id");
  const diagram = architectureDiagrams.get(diagramId);
  if (!diagram) return err("Diagram not found", 404);
  if (!diagram.isPublic && !isAdmin) return err("Access denied", 403);

  return json(c, diagram);
}

export async function handleCreateArchitectureDiagram(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<ArchitectureDiagram, "id" | "createdAt" | "updatedAt" | "createdBy"> | null;
  if (!body) return err("Invalid request body", 400);

  const id = crypto.randomUUID();
  const now = nowIso();

  const diagram: ArchitectureDiagram = {
    ...body,
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: auth.uid,
  };

  architectureDiagrams.set(id, diagram);

  return json(c, diagram, 201);
}

// SDK References
export async function handleListSdkReferences(c: Ctx): Promise<Response> {
  const language = c.req.query("language");
  let refs = Array.from(sdkReferences.values());
  if (language) refs = refs.filter(r => r.language === language);

  return json(c, { references: refs });
}

export async function handleGetSdkReference(c: Ctx): Promise<Response> {
  const language = c.req.param("language");
  const ref = sdkReferences.get(language);
  if (!ref) return err("SDK reference not found", 404);

  return json(c, ref);
}

export async function handleGenerateSdkReference(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as { language: SdkReference["language"]; openApiSpec?: any } | null;
  if (!body) return err("Invalid request body", 400);

  // Generate SDK reference from OpenAPI spec
  const ref = await generateSdkReferenceFromSpec(body.language, body.openApiSpec);

  sdkReferences.set(body.language, ref);

  return json(c, ref, 201);
}

async function generateSdkReferenceFromSpec(language: SdkReference["language"], spec?: any): Promise<SdkReference> {
  // Derive the function list from the supplied OpenAPI spec (paths +
  // parameters). The previous implementation returned empty arrays for
  // every spec, so generated references never described any endpoint.
  const functions: SdkFunction[] = [];
  const paths = (spec && typeof spec === "object" && spec.paths && typeof spec.paths === "object") ? spec.paths as Record<string, Record<string, unknown>> : {};
  const METHODS = ["get", "post", "put", "patch", "delete"] as const;
  const toCamel = (raw: string) => raw.replace(/[^a-zA-Z0-9]+(.)/g, (_m, ch: string) => ch.toUpperCase()).replace(/^./, (ch) => ch.toLowerCase());
  outer: for (const [routePath, ops] of Object.entries(paths)) {
    if (!ops || typeof ops !== "object") continue;
    for (const method of METHODS) {
      const op = ops[method] as { summary?: string; description?: string; parameters?: Array<{ name?: string; required?: boolean; description?: string; schema?: { type?: string } }>; responses?: Record<string, { content?: Record<string, { schema?: { $ref?: string; type?: string } }> }> } | undefined;
      if (!op || typeof op !== "object") continue;
      const segments = routePath.split("/").filter(Boolean).map((seg) => seg.replace(/[{}]/g, ""));
      const name = toCamel(`${method} ${segments.join(" ")}`) || method;
      const okResponse = op.responses?.["200"] ?? op.responses?.["201"] ?? op.responses?.default;
      const okSchema = okResponse?.content ? Object.values(okResponse.content)[0]?.schema : undefined;
      const returnType = okSchema?.$ref ? `Promise<${okSchema.$ref.split("/").pop()}>` : okSchema?.type ? `Promise<${okSchema.type}>` : "Promise<unknown>";
      functions.push({
        name,
        description: op.summary || op.description || `${method.toUpperCase()} ${routePath}`,
        parameters: (op.parameters || []).filter((p) => p && typeof p.name === "string").map((p) => ({
          name: p.name as string,
          type: p.schema?.type || "string",
          isRequired: Boolean(p.required),
          description: p.description || "",
        })),
        returnType,
        isAsync: true,
      });
      if (functions.length >= 500) break outer;
    }
  }

  return {
    id: crypto.randomUUID(),
    language,
    version: "1.0.0",
    packageName: getPackageName(language),
    installCommand: getInstallCommand(language),
    classes: [],
    functions,
    examples: [],
    changelog: [],
    generatedAt: nowIso(),
  };
}

function getPackageName(language: string): string {
  const names: Record<string, string> = {
    typescript: "@meetzo/sdk",
    kotlin: "online.meetzo.sdk",
    swift: "MeetzoSDK",
    python: "meetzo-sdk",
    go: "github.com/meetzo/sdk-go",
    rust: "meetzo-sdk",
  };
  return names[language] || "meetzo-sdk";
}

function getInstallCommand(language: string): string {
  const commands: Record<string, string> = {
    typescript: "npm install @meetzo/sdk",
    kotlin: 'implementation("online.meetzo:sdk:1.0.0")',
    swift: "Add via Swift Package Manager",
    python: "pip install meetzo-sdk",
    go: "go get github.com/meetzo/sdk-go",
    rust: "Add to Cargo.toml",
  };
  return commands[language] || "";
}

// Guides
export async function handleListGuides(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const category = c.req.query("category");
  const difficulty = c.req.query("difficulty");
  let guideList = Array.from(guides.values());
  if (category) guideList = guideList.filter(g => g.category === category);
  if (difficulty) guideList = guideList.filter(g => g.difficulty === difficulty);
  if (!isAdmin) guideList = guideList.filter(g => g.isPublic);

  return json(c, { guides: guideList });
}

export async function handleGetGuide(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const slug = c.req.param("slug");
  const guide = Array.from(guides.values()).find(g => g.slug === slug);
  if (!guide) return err("Guide not found", 404);
  if (!guide.isPublic && !isAdmin) return err("Access denied", 403);

  return json(c, guide);
}

export async function handleCreateGuide(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<Guide, "id" | "createdAt" | "updatedAt" | "createdBy"> | null;
  if (!body) return err("Invalid request body", 400);

  const id = crypto.randomUUID();
  const now = nowIso();

  const guide: Guide = {
    ...body,
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: auth.uid,
  };

  guides.set(id, guide);

  return json(c, guide, 201);
}

// Interactive Examples
export async function handleListInteractiveExamples(c: Ctx): Promise<Response> {
  return json(c, { examples: Array.from(interactiveExamples.values()) });
}

export async function handleGetInteractiveExample(c: Ctx): Promise<Response> {
  const exampleId = c.req.param("id");
  const example = interactiveExamples.get(exampleId);
  if (!example) return err("Example not found", 404);

  return json(c, example);
}

export async function handleExecuteInteractiveExample(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const exampleId = c.req.param("id");
  const example = interactiveExamples.get(exampleId);
  if (!example) return err("Example not found", 404);

  const body = await c.req.json().catch(() => null) as { parameters: Record<string, unknown> } | null;

  // No call is executed: the returned payload is the documented example
  // response, labelled as simulated. Claiming executed:true here presented
  // canned JSON as a live API result.
  return json(c, {
    exampleId,
    executed: false,
    simulated: true,
    request: { method: example.method, path: example.endpoint, parameters: body?.parameters },
    response: example.responseExample,
    timestamp: nowIso(),
  });
}

// Search
export async function handleSearchDocumentation(c: Ctx): Promise<Response> {
  const query = c.req.query("q")?.toLowerCase() || "";
  if (!query) return json(c, { results: [] });

  const results: Array<{ type: string; id: string; title: string; description: string; url: string }> = [];

  // Search pages
  for (const page of documentationPages.values()) {
    if (page.title.toLowerCase().includes(query) || page.content.toLowerCase().includes(query)) {
      results.push({ type: "page", id: page.id, title: page.title, description: page.description, url: `/docs/${page.slug}` });
    }
  }

  // Search guides
  for (const guide of guides.values()) {
    if (guide.title.toLowerCase().includes(query) || guide.content.toLowerCase().includes(query)) {
      results.push({ type: "guide", id: guide.id, title: guide.title, description: guide.description, url: `/guides/${guide.slug}` });
    }
  }

  // Search diagrams
  for (const diagram of architectureDiagrams.values()) {
    if (diagram.name.toLowerCase().includes(query) || diagram.description.toLowerCase().includes(query)) {
      results.push({ type: "diagram", id: diagram.id, title: diagram.name, description: diagram.description, url: `/architecture/${diagram.id}` });
    }
  }

  // Search examples
  for (const example of interactiveExamples.values()) {
    if (example.title.toLowerCase().includes(query) || example.description.toLowerCase().includes(query)) {
      results.push({ type: "example", id: example.id, title: example.title, description: example.description, url: `/examples/${example.id}` });
    }
  }

  return json(c, { results: results.slice(0, 20) });
}

// Initialize
initializeDefaultDocumentation();

// Register routes
export function registerDocumentationHubRoutes(app: any): void {
  // OpenAPI Spec
  app.get("/api/openapi.json", handleGetOpenApiSpec);
  app.get("/api/docs/openapi.json", handleGetOpenApiSpec);

  // Documentation Pages
  app.get("/api/docs/pages", handleListDocumentationPages);
  app.get("/api/docs/pages/:slug", handleGetDocumentationPage);
  app.post("/api/docs/pages", handleCreateDocumentationPage);
  app.patch("/api/docs/pages/:id", handleUpdateDocumentationPage);

  // Architecture Diagrams
  app.get("/api/docs/architecture", handleListArchitectureDiagrams);
  app.get("/api/docs/architecture/:id", handleGetArchitectureDiagram);
  app.post("/api/docs/architecture", handleCreateArchitectureDiagram);

  // SDK References
  app.get("/api/docs/sdks", handleListSdkReferences);
  app.get("/api/docs/sdks/:language", handleGetSdkReference);
  app.post("/api/docs/sdks/generate", handleGenerateSdkReference);

  // Guides
  app.get("/api/docs/guides", handleListGuides);
  app.get("/api/docs/guides/:slug", handleGetGuide);
  app.post("/api/docs/guides", handleCreateGuide);

  // Interactive Examples
  app.get("/api/docs/examples", handleListInteractiveExamples);
  app.get("/api/docs/examples/:id", handleGetInteractiveExample);
  app.post("/api/docs/examples/:id/execute", handleExecuteInteractiveExample);

  // Search
  app.get("/api/docs/search", handleSearchDocumentation);
}

export type { ApiDocumentation, DocumentationPage, ArchitectureDiagram, SdkReference, SdkClass, SdkMethod, SdkProperty, SdkParameter, SdkFunction, SdkExample, SdkChangelogEntry, Guide, InteractiveExample, InteractiveParameter };

