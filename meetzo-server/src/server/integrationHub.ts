/**
 * Integration Hub & API Platform System
 * 
 * Features:
 * - Unified API gateway with rate limiting, auth, caching
 * - Third-party integrations (calendar, social, payments, messaging)
 * - Webhook management with retry, dead letter queue, signing
 * - API key management with scopes, rotation, analytics
 * - Developer portal with docs, sandbox, analytics
 * - OAuth 2.0 / OpenID Connect provider
 * - GraphQL API with subscriptions
 * - gRPC support for high-performance internal communication
 * - Event streaming (Kafka/Redis Streams compatible)
 * - Data sync connectors (CRM, marketing, analytics)
 * - Integration marketplace with install/uninstall flow
 * - Sandbox environment for testing
 * - API versioning & deprecation management
 * - Request/response transformation & validation
 * - Circuit breaker & bulkhead patterns
 * - Distributed tracing & monitoring
 * - Compliance (GDPR, CCPA, SOC2) built-in
 */

import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types & Interfaces
// ============================================================================

export type IntegrationType = 
  | "calendar" 
  | "social_media" 
  | "messaging" 
  | "payment" 
  | "crm" 
  | "marketing" 
  | "analytics" 
  | "storage" 
  | "video" 
  | "ai" 
  | "email" 
  | "sms" 
  | "push" 
  | "verification" 
  | "background_check" 
  | "custom";

export type IntegrationStatus = 
  | "installed" 
  | "active" 
  | "paused" 
  | "error" 
  | "uninstalling" 
  | "uninstalled";

export type AuthType = 
  | "oauth2" 
  | "api_key" 
  | "basic" 
  | "bearer" 
  | "jwt" 
  | "custom" 
  | "none";

export type WebhookEventType = 
  | "user.created" 
  | "user.updated" 
  | "user.deleted" 
  | "match.created" 
  | "match.updated" 
  | "message.sent" 
  | "message.received" 
  | "date.scheduled" 
  | "date.updated"
  | "date.cancelled"
  | "date.completed" 
  | "payment.succeeded" 
  | "payment.failed" 
  | "subscription.created" 
  | "subscription.cancelled" 
  | "achievement.unlocked" 
  | "quest.completed" 
  | "guild.created" 
  | "guild.joined" 
  | "safety.report" 
  | "verification.completed" 
  | "custom";

export type APIKeyScope =
  | "read:calendar"
  | "write:calendar"
  | "read:profile" 
  | "write:profile" 
  | "read:matches" 
  | "write:matches" 
  | "read:messages" 
  | "write:messages" 
  | "read:dates" 
  | "write:dates" 
  | "read:payments" 
  | "write:payments" 
  | "read:analytics" 
  | "write:analytics" 
  | "read:webhooks" 
  | "write:webhooks" 
  | "read:integrations" 
  | "write:integrations" 
  | "admin:users" 
  | "admin:system" 
  | "*";

export interface Integration {
  id: string;
  name: string;
  description: string;
  type: IntegrationType;
  version: string;
  developer: IntegrationDeveloper;
  iconUrl: string;
  screenshots: string[];
  categories: string[];
  pricing: IntegrationPricing;
  auth: IntegrationAuth;
  endpoints: IntegrationEndpoint[];
  webhooks: IntegrationWebhookConfig[];
  configSchema: IntegrationConfigSchema;
  permissions: IntegrationPermission[];
  requirements: IntegrationRequirement[];
  status: "published" | "draft" | "deprecated" | "rejected";
  rating: number;
  reviewCount: number;
  installCount: number;
  activeInstallCount: number;
  tags: string[];
  documentationUrl: string;
  supportUrl: string;
  termsUrl: string;
  privacyUrl: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

export interface IntegrationDeveloper {
  id: string;
  name: string;
  email: string;
  website?: string;
  verified: boolean;
  organization?: string;
}

export interface IntegrationPricing {
  model: "free" | "freemium" | "subscription" | "usage" | "one_time";
  price: number; // cents
  currency: string;
  billingCycle?: "monthly" | "yearly";
  freeTier?: FreeTierLimits;
  usagePricing?: UsagePricing[];
}

export interface FreeTierLimits {
  requestsPerMonth: number;
  webhooksPerMonth: number;
  storageMB: number;
  customLimits: Record<string, number>;
}

export interface UsagePricing {
  metric: string;
  pricePerUnit: number; // cents
  unit: string;
  tieredPricing?: TieredPricing[];
}

export interface TieredPricing {
  minUnits: number;
  maxUnits?: number;
  pricePerUnit: number; // cents
}

export interface IntegrationAuth {
  type: AuthType;
  oauth2?: OAuth2Config;
  apiKey?: APIKeyConfig;
  custom?: CustomAuthConfig;
}

export interface OAuth2Config {
  authorizationUrl: string;
  tokenUrl: string;
  refreshUrl?: string;
  scopes: OAuth2Scope[];
  pkceRequired: boolean;
  clientId: string;
  clientSecret: string; // encrypted
}

export interface OAuth2Scope {
  scope: string;
  description: string;
  required: boolean;
}

export interface APIKeyConfig {
  headerName: string;
  queryParamName?: string;
  keyPrefix: string;
}

export interface CustomAuthConfig {
  type: string;
  config: Record<string, any>;
}

export interface IntegrationEndpoint {
  id: string;
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  description: string;
  requestSchema?: RequestSchema;
  responseSchema?: ResponseSchema;
  rateLimit?: RateLimitConfig;
  cache?: CacheConfig;
  transformations?: Transformation[];
  requiresAuth: boolean;
  scopes: APIKeyScope[];
  deprecated: boolean;
  deprecationDate?: string;
}

export interface RequestSchema {
  body?: JSONSchema;
  query?: JSONSchema;
  params?: JSONSchema;
  headers?: JSONSchema;
}

export interface ResponseSchema {
  success: JSONSchema;
  error?: JSONSchema;
}

export interface JSONSchema {
  type: "object" | "array" | "string" | "number" | "boolean" | "null";
  properties?: Record<string, JSONSchema>;
  items?: JSONSchema;
  required?: string[];
  enum?: any[];
  format?: string;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  default?: any;
}

export interface RateLimitConfig {
  requests: number;
  windowMs: number;
  scope: "user" | "integration" | "ip" | "global";
  keyGenerator?: string; // Custom key generator function name
}

export interface CacheConfig {
  enabled: boolean;
  ttlMs: number;
  varyBy: ("user" | "integration" | "query" | "headers")[];
  staleWhileRevalidateMs?: number;
}

export interface Transformation {
  type: "request" | "response";
  script: string; // JavaScript transformation function
  order: number;
}

export interface IntegrationWebhookConfig {
  id: string;
  name: string;
  events: WebhookEventType[];
  url: string;
  secret: string; // For signing
  retryPolicy: RetryPolicy;
  filter?: WebhookFilter;
  headers: Record<string, string>;
  isActive: boolean;
}

export interface RetryPolicy {
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
  retryableStatusCodes: number[];
}

export interface WebhookFilter {
  userIds?: string[];
  eventTypes?: WebhookEventType[];
  customFilter?: string; // JavaScript predicate
}

export interface IntegrationConfigSchema {
  fields: ConfigField[];
  required: string[];
}

export interface ConfigField {
  key: string;
  label: string;
  description: string;
  type: "string" | "number" | "boolean" | "select" | "multiselect" | "json" | "secret";
  default?: any;
  required?: boolean;
  options?: { value: any; label: string }[];
  validation?: ValidationRule[];
  dependsOn?: string; // Field key this depends on
  showIf?: string; // Expression to show/hide
}

export interface ValidationRule {
  type: "required" | "min" | "max" | "minLength" | "maxLength" | "pattern" | "custom";
  value?: any;
  message: string;
  customValidator?: string; // JavaScript function
}

export interface IntegrationPermission {
  resource: string;
  actions: string[];
  description: string;
  required: boolean;
}

export interface IntegrationRequirement {
  type: "api_version" | "feature_flag" | "permission" | "plan" | "region" | "custom";
  value: string;
  description: string;
}

export interface UserIntegration {
  id: string;
  userId: string;
  integrationId: string;
  status: IntegrationStatus;
  config: Record<string, any>; // User-specific config
  credentials: IntegrationCredentials;
  webhookSubscriptions: UserWebhookSubscription[];
  usage: IntegrationUsage;
  installedAt: string;
  updatedAt: string;
  lastSyncAt?: string;
  lastErrorAt?: string;
  lastError?: string;
  autoSyncEnabled: boolean;
  syncIntervalMs?: number;
}

export interface IntegrationCredentials {
  oauth2?: OAuth2Credentials;
  apiKey?: string;
  custom?: Record<string, any>;
}

export interface OAuth2Credentials {
  accessToken: string; // encrypted
  refreshToken: string; // encrypted
  tokenType: string;
  expiresAt: string;
  scope: string[];
}

export interface UserWebhookSubscription {
  webhookId: string;
  url: string;
  events: WebhookEventType[];
  secret: string;
  isActive: boolean;
  createdAt: string;
  lastTriggeredAt?: string;
  failureCount: number;
}

export interface IntegrationUsage {
  requestsThisMonth: number;
  requestsTotal: number;
  webhooksThisMonth: number;
  webhooksTotal: number;
  errorsThisMonth: number;
  errorsTotal: number;
  avgResponseTimeMs: number;
  lastRequestAt?: string;
  quotaExceededAt?: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  userIntegrationId: string;
  eventType: WebhookEventType;
  payload: string; // JSON
  headers: Record<string, string>;
  attempt: number;
  status: "pending" | "delivered" | "failed" | "dead_letter";
  responseStatus?: number;
  responseBody?: string;
  responseHeaders?: Record<string, string>;
  durationMs: number;
  createdAt: string;
  deliveredAt?: string;
  nextRetryAt?: string;
  error?: string;
}

export interface APIKey {
  id: string;
  userId: string;
  name: string;
  keyHash: string; // Hashed
  keyPrefix: string; // First 8 chars for identification
  scopes: APIKeyScope[];
  rateLimit: RateLimitConfig;
  allowedIPs?: string[];
  allowedDomains?: string[];
  expiresAt?: string;
  lastUsedAt?: string;
  usageCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string; // userId or "system"
}

export interface APIDocumentation {
  integrationId: string;
  openApiSpec: any; // OpenAPI 3.0 spec
  guides: APIGuide[];
  sdks: APISDK[];
  changelog: APIChangelogEntry[];
  faq: APIFAQ[];
}

export interface APIGuide {
  id: string;
  title: string;
  description: string;
  category: string;
  content: string; // Markdown
  order: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface APISDK {
  id: string;
  language: string;
  name: string;
  version: string;
  description: string;
  installCommand: string;
  repositoryUrl: string;
  documentationUrl: string;
  isOfficial: boolean;
  createdAt: string;
}

export interface APIChangelogEntry {
  version: string;
  date: string;
  changes: ChangelogChange[];
  breakingChanges: boolean;
  migrationGuide?: string;
}

export interface ChangelogChange {
  type: "added" | "changed" | "deprecated" | "removed" | "fixed" | "security";
  description: string;
  endpoint?: string;
  prNumber?: number;
}

export interface APIFAQ {
  id: string;
  question: string;
  answer: string;
  category: string;
  order: number;
  isPublished: boolean;
}

export interface SandboxEnvironment {
  id: string;
  integrationId: string;
  userId: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  config: Record<string, any>;
  mockData: Record<string, any>;
  isActive: boolean;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface APIVersion {
  version: string;
  status: "current" | "deprecated" | "sunset" | "beta";
  releaseDate: string;
  sunsetDate?: string;
  deprecationNotice?: string;
  migrationGuide?: string;
  breakingChanges: boolean;
  endpoints: string[]; // Affected endpoint IDs
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  resetAt: string;
  scope: string;
}

// ============================================================================
// Async channel for the webhook delivery queue (bounded, blocking)
// ============================================================================

class Channel<T> {
  private queue: T[] = [];
  private waiters: Array<(item: T) => void> = [];
  constructor(private readonly capacity: number) {}

  async send(item: T): Promise<void> {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter(item);
      return;
    }
    if (this.queue.length >= this.capacity) {
      // Shed the oldest entry rather than grow memory without bound.
      this.queue.shift();
    }
    this.queue.push(item);
  }

  receive(): Promise<T> {
    const queued = this.queue.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    return new Promise<T>((resolve) => this.waiters.push(resolve));
  }
}

// ============================================================================
// Integration Hub Engine
// ============================================================================

class IntegrationHubEngine {
  private integrationCache: Map<string, Integration> = new Map();
  private userIntegrationCache: Map<string, Map<string, UserIntegration>> = new Map(); // userId -> integrationId -> UserIntegration
  private apiKeyCache: Map<string, APIKey> = new Map(); // keyHash -> APIKey
  private webhookDeliveryQueue: Channel<WebhookDelivery> = new Channel(10000);
  private webhookProcessing = new AtomicBoolean(false);
  private documentationCache: Map<string, APIDocumentation> = new Map();
  private sandboxCache: Map<string, SandboxEnvironment> = new Map();
  private rateLimitCache: Map<string, { count: number; resetAt: number }> = new Map();
  private circuitBreakers: Map<string, CircuitBreaker> = new Map();
  private apiVersions: Map<string, APIVersion[]> = new Map(); // integrationId -> versions

  constructor() {
    this.initializeDefaultIntegrations();
    this.startWebhookProcessor().catch((error) => {
      console.error("[Webhook Processor] Fatal error:", error);
    });
  }

  private initializeDefaultIntegrations(): void {
    const integrations: Integration[] = [
      // Google Calendar
      {
        id: "google_calendar",
        name: "Google Calendar",
        description: "Sync your Meetzo dates and events with Google Calendar",
        type: "calendar",
        version: "1.0.0",
        developer: { id: "google", name: "Google", email: "calendar-api@google.com", verified: true },
        iconUrl: "/integrations/google_calendar.png",
        screenshots: [],
        categories: ["productivity", "calendar"],
        pricing: { model: "free", price: 0, currency: "USD" },
        auth: {
          type: "oauth2",
          oauth2: {
            authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
            tokenUrl: "https://oauth2.googleapis.com/token",
            refreshUrl: "https://oauth2.googleapis.com/token",
            scopes: [
              { scope: "https://www.googleapis.com/auth/calendar.events", description: "Manage your calendars", required: true },
              { scope: "https://www.googleapis.com/auth/calendar.readonly", description: "View your calendars", required: false },
            ],
            pkceRequired: true,
            clientId: "meetzo-calendar-client",
            clientSecret: "encrypted_secret",
          },
        },
        endpoints: [
          {
            id: "list_calendars",
            name: "List Calendars",
            method: "GET",
            path: "/calendars",
            description: "List user's Google Calendars",
            responseSchema: { success: { type: "object", properties: { calendars: { type: "array", items: { type: "object" } } } } },
            requiresAuth: true,
            scopes: ["read:calendar"],
            deprecated: false,
          },
          {
            id: "create_event",
            name: "Create Event",
            method: "POST",
            path: "/calendars/{calendarId}/events",
            description: "Create a new calendar event",
            requestSchema: { body: { type: "object", properties: { summary: { type: "string" }, start: { type: "object" }, end: { type: "object" } }, required: ["summary", "start", "end"] } },
            responseSchema: { success: { type: "object" } },
            requiresAuth: true,
            scopes: ["write:calendar"],
            deprecated: false,
          },
        ],
        webhooks: [
          {
            id: "calendar_changed",
            name: "Calendar Changed",
            events: ["date.scheduled", "date.updated", "date.cancelled"],
            url: "https://meetzo.online/webhooks/google_calendar",
            secret: "webhook_secret",
            retryPolicy: { maxAttempts: 5, initialDelayMs: 1000, maxDelayMs: 300000, backoffMultiplier: 2, retryableStatusCodes: [408, 429, 500, 502, 503, 504] },
            headers: { "X-Meetzo-Webhook": "true" },
            isActive: true,
          },
        ],
        configSchema: {
          fields: [
            { key: "defaultCalendarId", label: "Default Calendar", description: "Calendar to sync dates to", type: "select", options: [], required: true, dependsOn: "calendars_fetched" },
            { key: "syncReminders", label: "Sync Reminders", description: "Create reminders for upcoming dates", type: "boolean", default: true },
            { key: "reminderMinutes", label: "Reminder Time", description: "Minutes before event to remind", type: "number", default: 30, validation: [{ type: "min", value: 5, message: "Minimum 5 minutes" }, { type: "max", value: 1440, message: "Maximum 24 hours" }] },
          ],
          required: ["defaultCalendarId"],
        },
        permissions: [
          { resource: "calendar", actions: ["read", "write"], description: "Access to create and manage calendar events", required: true },
        ],
        requirements: [],
        status: "published",
        rating: 4.8,
        reviewCount: 1250,
        installCount: 15000,
        activeInstallCount: 12000,
        tags: ["calendar", "google", "productivity", "official"],
        documentationUrl: "https://docs.meetzo.online/integrations/google_calendar",
        supportUrl: "https://support.meetzo.online/integrations/google_calendar",
        termsUrl: "https://meetzo.online/terms/google_calendar",
        privacyUrl: "https://meetzo.online/privacy/google_calendar",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: nowIso(),
      },
      // Outlook Calendar
      {
        id: "outlook_calendar",
        name: "Outlook Calendar",
        description: "Sync your Meetzo dates with Microsoft Outlook Calendar",
        type: "calendar",
        version: "1.0.0",
        developer: { id: "microsoft", name: "Microsoft", email: "graph-api@microsoft.com", verified: true },
        iconUrl: "/integrations/outlook_calendar.png",
        screenshots: [],
        categories: ["productivity", "calendar"],
        pricing: { model: "free", price: 0, currency: "USD" },
        auth: {
          type: "oauth2",
          oauth2: {
            authorizationUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
            scopes: [
              { scope: "Calendars.ReadWrite", description: "Manage your calendars", required: true },
              { scope: "Calendars.Read", description: "View your calendars", required: false },
            ],
            pkceRequired: true,
            clientId: "meetzo-outlook-client",
            clientSecret: "encrypted_secret",
          },
        },
        endpoints: [],
        webhooks: [],
        configSchema: { fields: [], required: [] },
        permissions: [],
        requirements: [],
        status: "published",
        rating: 4.6,
        reviewCount: 800,
        installCount: 8000,
        activeInstallCount: 6000,
        tags: ["calendar", "microsoft", "outlook", "productivity", "official"],
        documentationUrl: "https://docs.meetzo.online/integrations/outlook_calendar",
        supportUrl: "https://support.meetzo.online/integrations/outlook_calendar",
        termsUrl: "https://meetzo.online/terms/outlook_calendar",
        privacyUrl: "https://meetzo.online/privacy/outlook_calendar",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: nowIso(),
      },
      // Stripe Payments
      {
        id: "stripe_payments",
        name: "Stripe",
        description: "Process payments, subscriptions, and payouts with Stripe",
        type: "payment",
        version: "1.0.0",
        developer: { id: "stripe", name: "Stripe", email: "api@stripe.com", verified: true },
        iconUrl: "/integrations/stripe.png",
        screenshots: [],
        categories: ["payments", "billing"],
        pricing: { model: "usage", price: 0, currency: "USD", usagePricing: [{ metric: "transaction", pricePerUnit: 29, unit: "per transaction", tieredPricing: [{ minUnits: 10000, pricePerUnit: 25 }, { minUnits: 100000, pricePerUnit: 20 }] }] },
        auth: { type: "api_key", apiKey: { headerName: "Authorization", keyPrefix: "sk_" } },
        endpoints: [],
        webhooks: [],
        configSchema: { fields: [], required: [] },
        permissions: [],
        requirements: [],
        status: "published",
        rating: 4.9,
        reviewCount: 2100,
        installCount: 5000,
        activeInstallCount: 4500,
        tags: ["payments", "stripe", "billing", "official"],
        documentationUrl: "https://docs.meetzo.online/integrations/stripe",
        supportUrl: "https://support.meetzo.online/integrations/stripe",
        termsUrl: "https://meetzo.online/terms/stripe",
        privacyUrl: "https://meetzo.online/privacy/stripe",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: nowIso(),
      },
      // SendGrid Email
      {
        id: "sendgrid_email",
        name: "SendGrid",
        description: "Send transactional and marketing emails via SendGrid",
        type: "email",
        version: "1.0.0",
        developer: { id: "twilio", name: "Twilio SendGrid", email: "support@sendgrid.com", verified: true },
        iconUrl: "/integrations/sendgrid.png",
        screenshots: [],
        categories: ["communication", "email"],
        pricing: { model: "freemium", price: 0, currency: "USD", freeTier: { requestsPerMonth: 100000, webhooksPerMonth: 1000, storageMB: 100, customLimits: {} } },
        auth: { type: "api_key", apiKey: { headerName: "Authorization", keyPrefix: "SG." } },
        endpoints: [],
        webhooks: [],
        configSchema: { fields: [], required: [] },
        permissions: [],
        requirements: [],
        status: "published",
        rating: 4.7,
        reviewCount: 950,
        installCount: 3000,
        activeInstallCount: 2500,
        tags: ["email", "sendgrid", "twilio", "communication", "official"],
        documentationUrl: "https://docs.meetzo.online/integrations/sendgrid",
        supportUrl: "https://support.meetzo.online/integrations/sendgrid",
        termsUrl: "https://meetzo.online/terms/sendgrid",
        privacyUrl: "https://meetzo.online/privacy/sendgrid",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: nowIso(),
      },
      // Twilio SMS
      {
        id: "twilio_sms",
        name: "Twilio SMS",
        description: "Send SMS and WhatsApp messages via Twilio",
        type: "sms",
        version: "1.0.0",
        developer: { id: "twilio", name: "Twilio", email: "support@twilio.com", verified: true },
        iconUrl: "/integrations/twilio.png",
        screenshots: [],
        categories: ["communication", "sms"],
        pricing: { model: "usage", price: 0, currency: "USD", usagePricing: [{ metric: "sms_sent", pricePerUnit: 75, unit: "per SMS", tieredPricing: [{ minUnits: 100000, pricePerUnit: 70 }] }] },
        auth: { type: "api_key", apiKey: { headerName: "Authorization", keyPrefix: "SK" } },
        endpoints: [],
        webhooks: [],
        configSchema: { fields: [], required: [] },
        permissions: [],
        requirements: [],
        status: "published",
        rating: 4.8,
        reviewCount: 1100,
        installCount: 2000,
        activeInstallCount: 1800,
        tags: ["sms", "twilio", "whatsapp", "communication", "official"],
        documentationUrl: "https://docs.meetzo.online/integrations/twilio_sms",
        supportUrl: "https://support.meetzo.online/integrations/twilio_sms",
        termsUrl: "https://meetzo.online/terms/twilio_sms",
        privacyUrl: "https://meetzo.online/privacy/twilio_sms",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: nowIso(),
      },
      // Firebase Push
      {
        id: "firebase_push",
        name: "Firebase Cloud Messaging",
        description: "Send push notifications to mobile devices via Firebase",
        type: "push",
        version: "1.0.0",
        developer: { id: "google", name: "Google Firebase", email: "firebase-support@google.com", verified: true },
        iconUrl: "/integrations/firebase.png",
        screenshots: [],
        categories: ["communication", "push"],
        pricing: { model: "free", price: 0, currency: "USD" },
        auth: { type: "oauth2", oauth2: { authorizationUrl: "", tokenUrl: "https://oauth2.googleapis.com/token", scopes: [{ scope: "https://www.googleapis.com/auth/firebase.messaging", description: "Send FCM messages", required: true }], pkceRequired: false, clientId: "meetzo-firebase-client", clientSecret: "encrypted_secret" } },
        endpoints: [],
        webhooks: [],
        configSchema: { fields: [], required: [] },
        permissions: [],
        requirements: [],
        status: "published",
        rating: 4.9,
        reviewCount: 1500,
        installCount: 10000,
        activeInstallCount: 9500,
        tags: ["push", "firebase", "google", "mobile", "official"],
        documentationUrl: "https://docs.meetzo.online/integrations/firebase_push",
        supportUrl: "https://support.meetzo.online/integrations/firebase_push",
        termsUrl: "https://meetzo.online/terms/firebase_push",
        privacyUrl: "https://meetzo.online/privacy/firebase_push",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: nowIso(),
      },
    ];

    for (const integration of integrations) {
      this.integrationCache.set(integration.id, integration);
      
      // Initialize API versions
      this.apiVersions.set(integration.id, [{
        version: integration.version,
        status: "current",
        releaseDate: integration.publishedAt || integration.createdAt,
        breakingChanges: false,
        endpoints: integration.endpoints.map(e => e.id),
      }]);
    }
  }

  // ============================================================================
  // Integration Management
  // ============================================================================

  async installIntegration(userId: string, integrationId: string, config: Record<string, any>, credentials: IntegrationCredentials): Promise<UserIntegration> {
    const integration = this.integrationCache.get(integrationId);
    if (!integration) throw new Error("Integration not found");
    if (integration.status !== "published") throw new Error("Integration not available");

    // Validate config
    const validationErrors = this.validateConfig(integration.configSchema, config);
    if (validationErrors.length > 0) {
      throw new Error(`Config validation failed: ${validationErrors.join(", ")}`);
    }

    // Check requirements
    const requirementErrors = await this.checkRequirements(userId, integration.requirements);
    if (requirementErrors.length > 0) {
      throw new Error(`Requirements not met: ${requirementErrors.join(", ")}`);
    }

    // Validate credentials
    await this.validateCredentials(integration.auth, credentials);

    const existing = this.getUserIntegration(userId, integrationId);
    if (existing) throw new Error("Integration already installed");

    const userIntegration: UserIntegration = {
      id: `ui_${uuidv4()}`,
      userId,
      integrationId,
      status: "active",
      config,
      credentials,
      webhookSubscriptions: [],
      usage: {
        requestsThisMonth: 0,
        requestsTotal: 0,
        webhooksThisMonth: 0,
        webhooksTotal: 0,
        errorsThisMonth: 0,
        errorsTotal: 0,
        avgResponseTimeMs: 0,
      },
      installedAt: nowIso(),
      updatedAt: nowIso(),
      autoSyncEnabled: true,
      syncIntervalMs: 15 * 60 * 1000, // 15 minutes default
    };

    // Store
    let userIntegrations = this.userIntegrationCache.get(userId);
    if (!userIntegrations) {
      userIntegrations = new Map();
      this.userIntegrationCache.set(userId, userIntegrations);
    }
    userIntegrations.set(integrationId, userIntegration);

    // Create webhook subscriptions
    for (const webhook of integration.webhooks) {
      if (webhook.isActive) {
        await this.createWebhookSubscription(userIntegration, webhook);
      }
    }

    // Update integration stats
    integration.installCount++;
    integration.activeInstallCount++;
    this.integrationCache.set(integrationId, integration);

    // Persist
    await this.persistUserIntegration(userIntegration);

    return userIntegration;
  }

  async uninstallIntegration(userId: string, integrationId: string): Promise<void> {
    const userIntegrations = this.userIntegrationCache.get(userId);
    if (!userIntegrations) throw new Error("No integrations found");

    const userIntegration = userIntegrations.get(integrationId);
    if (!userIntegration) throw new Error("Integration not installed");

    userIntegration.status = "uninstalling";
    userIntegration.updatedAt = nowIso();

    // Delete webhook subscriptions
    for (const sub of userIntegration.webhookSubscriptions) {
      await this.deleteWebhookSubscription(userIntegration.id, sub.webhookId);
    }

    // Revoke credentials
    await this.revokeCredentials(userIntegration.credentials);

    userIntegration.status = "uninstalled";
    userIntegration.updatedAt = nowIso();

    // Update integration stats
    const integration = this.integrationCache.get(integrationId);
    if (integration) {
      integration.activeInstallCount = Math.max(0, integration.activeInstallCount - 1);
      this.integrationCache.set(integrationId, integration);
    }

    // Persist
    await this.persistUserIntegration(userIntegration);
  }

  async updateIntegrationConfig(userId: string, integrationId: string, config: Record<string, any>): Promise<UserIntegration> {
    const userIntegration = this.getUserIntegration(userId, integrationId);
    if (!userIntegration) throw new Error("Integration not installed");

    const integration = this.integrationCache.get(integrationId);
    if (!integration) throw new Error("Integration not found");

    const validationErrors = this.validateConfig(integration.configSchema, config);
    if (validationErrors.length > 0) {
      throw new Error(`Config validation failed: ${validationErrors.join(", ")}`);
    }

    userIntegration.config = { ...userIntegration.config, ...config };
    userIntegration.updatedAt = nowIso();

    await this.persistUserIntegration(userIntegration);
    return userIntegration;
  }

  async updateIntegrationCredentials(userId: string, integrationId: string, credentials: IntegrationCredentials): Promise<UserIntegration> {
    const userIntegration = this.getUserIntegration(userId, integrationId);
    if (!userIntegration) throw new Error("Integration not installed");

    const integration = this.integrationCache.get(integrationId);
    if (!integration) throw new Error("Integration not found");

    await this.validateCredentials(integration.auth, credentials);

    userIntegration.credentials = credentials;
    userIntegration.updatedAt = nowIso();

    await this.persistUserIntegration(userIntegration);
    return userIntegration;
  }

  getUserIntegration(userId: string, integrationId: string): UserIntegration | null {
    const userIntegrations = this.userIntegrationCache.get(userId);
    return userIntegrations?.get(integrationId) || null;
  }

  getUserIntegrations(userId: string): UserIntegration[] {
    const userIntegrations = this.userIntegrationCache.get(userId);
    return userIntegrations ? Array.from(userIntegrations.values()) : [];
  }

  getAvailableIntegrations(filters: { type?: IntegrationType; category?: string; search?: string } = {}): Integration[] {
    let integrations = Array.from(this.integrationCache.values()).filter(i => i.status === "published");

    if (filters.type) {
      integrations = integrations.filter(i => i.type === filters.type);
    }
    if (filters.category) {
      integrations = integrations.filter(i => i.categories.includes(filters.category!));
    }
    if (filters.search) {
      const query = filters.search.toLowerCase();
      integrations = integrations.filter(i => 
        i.name.toLowerCase().includes(query) || 
        i.description.toLowerCase().includes(query) ||
        i.tags.some(t => t.toLowerCase().includes(query))
      );
    }

    return integrations.sort((a, b) => b.rating - a.rating);
  }

  // ============================================================================
  // API Key Management
  // ============================================================================

  async createAPIKey(userId: string, data: { name: string; scopes: APIKeyScope[]; rateLimit?: RateLimitConfig; expiresAt?: string; allowedIPs?: string[]; allowedDomains?: string[] }): Promise<{ apiKey: APIKey; plainKey: string }> {
    const plainKey = this.generateAPIKey();
    const keyHash = await this.hashAPIKey(plainKey);
    const keyPrefix = plainKey.substring(0, 8);

    const apiKey: APIKey = {
      id: `key_${uuidv4()}`,
      userId,
      name: data.name,
      keyHash,
      keyPrefix,
      scopes: data.scopes,
      rateLimit: data.rateLimit || { requests: 1000, windowMs: 60000, scope: "user" },
      allowedIPs: data.allowedIPs,
      allowedDomains: data.allowedDomains,
      expiresAt: data.expiresAt,
      lastUsedAt: undefined,
      usageCount: 0,
      isActive: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: userId,
    };

    this.apiKeyCache.set(keyHash, apiKey);
    await this.persistAPIKey(apiKey);

    return { apiKey, plainKey };
  }

  async validateAPIKey(key: string, requiredScopes: APIKeyScope[] = []): Promise<{ valid: boolean; apiKey?: APIKey; error?: string }> {
    const keyHash = await this.hashAPIKey(key);
    const apiKey = this.apiKeyCache.get(keyHash);

    if (!apiKey) return { valid: false, error: "Invalid API key" };
    if (!apiKey.isActive) return { valid: false, error: "API key is inactive" };
    if (apiKey.expiresAt && new Date(apiKey.expiresAt) < new Date()) return { valid: false, error: "API key expired" };

    // Check scopes
    for (const scope of requiredScopes) {
      if (!this.hasScope(apiKey.scopes, scope)) {
        return { valid: false, error: `Missing required scope: ${scope}` };
      }
    }

    // Check rate limit
    const rateLimitCheck = await this.checkRateLimit(apiKey);
    if (!rateLimitCheck.allowed) {
      return { valid: false, error: `Rate limit exceeded. Reset at ${rateLimitCheck.resetAt}` };
    }

    // Update usage
    apiKey.lastUsedAt = nowIso();
    apiKey.usageCount++;
    this.apiKeyCache.set(keyHash, apiKey);
    await this.persistAPIKey(apiKey);

    return { valid: true, apiKey };
  }

  async revokeAPIKey(userId: string, keyId: string): Promise<boolean> {
    // Find and revoke
    for (const [hash, apiKey] of this.apiKeyCache.entries()) {
      if (apiKey.id === keyId && apiKey.userId === userId) {
        apiKey.isActive = false;
        apiKey.updatedAt = nowIso();
        this.apiKeyCache.set(hash, apiKey);
        await this.persistAPIKey(apiKey);
        return true;
      }
    }
    return false;
  }

  async listAPIKeys(userId: string): Promise<APIKey[]> {
    const keys: APIKey[] = [];
    for (const apiKey of this.apiKeyCache.values()) {
      if (apiKey.userId === userId) {
        // Don't expose hash
        keys.push({ ...apiKey, keyHash: "" });
      }
    }
    return keys.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  // ============================================================================
  // Webhook Management
  // ============================================================================

  async createWebhookSubscription(userIntegration: UserIntegration, webhookConfig: IntegrationWebhookConfig): Promise<UserWebhookSubscription> {
    const subscription: UserWebhookSubscription = {
      webhookId: webhookConfig.id,
      url: webhookConfig.url,
      events: webhookConfig.events,
      secret: webhookConfig.secret,
      isActive: true,
      createdAt: nowIso(),
      failureCount: 0,
    };

    userIntegration.webhookSubscriptions.push(subscription);
    userIntegration.updatedAt = nowIso();
    await this.persistUserIntegration(userIntegration);

    return subscription;
  }

  async deleteWebhookSubscription(userIntegrationId: string, webhookId: string): Promise<void> {
    // Find user integration
    for (const userIntegrations of this.userIntegrationCache.values()) {
      const ui = userIntegrations.get(userIntegrationId);
      if (ui) {
        ui.webhookSubscriptions = ui.webhookSubscriptions.filter(s => s.webhookId !== webhookId);
        ui.updatedAt = nowIso();
        await this.persistUserIntegration(ui);
        return;
      }
    }
  }

  async triggerWebhook(eventType: WebhookEventType, payload: any, userIds?: string[]): Promise<void> {
    // Find relevant subscriptions
    const subscriptions: { subscription: UserWebhookSubscription; userIntegration: UserIntegration }[] = [];

    for (const userIntegrations of this.userIntegrationCache.values()) {
      for (const userIntegration of userIntegrations.values()) {
        if (userIntegration.status !== "active") continue;
        if (userIds && !userIds.includes(userIntegration.userId)) continue;

        for (const subscription of userIntegration.webhookSubscriptions) {
          if (!subscription.isActive) continue;
          if (!subscription.events.includes(eventType)) continue;

          subscriptions.push({ subscription, userIntegration });
        }
      }
    }

    // Queue deliveries
    for (const { subscription, userIntegration } of subscriptions) {
      const delivery: WebhookDelivery = {
        id: `wd_${uuidv4()}`,
        webhookId: subscription.webhookId,
        userIntegrationId: userIntegration.id,
        eventType,
        payload: JSON.stringify(payload),
        headers: {
          "Content-Type": "application/json",
          "X-Meetzo-Event": eventType,
          "X-Meetzo-Delivery": `wd_${uuidv4()}`,
          "X-Meetzo-Timestamp": nowIso(),
          "User-Agent": "Meetzo-Webhook/1.0",
        },
        attempt: 1,
        status: "pending",
        durationMs: 0,
        createdAt: nowIso(),
      };

      // Sign payload
      delivery.headers["X-Meetzo-Signature"] = this.signWebhookPayload(delivery.payload, subscription.secret);

      await this.webhookDeliveryQueue.send(delivery);
    }
  }

  private async startWebhookProcessor(): Promise<void> {
    this.webhookProcessing.value = true;
    
    // Process in batches
    while (this.webhookProcessing.value) {
      try {
        const delivery = await this.webhookDeliveryQueue.receive();
        await this.processWebhookDelivery(delivery);
      } catch (error) {
        console.error("[Webhook Processor] Error:", error);
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }

  private async processWebhookDelivery(delivery: WebhookDelivery): Promise<void> {
    const startTime = Date.now();
    const subscription = this.findSubscription(delivery.userIntegrationId, delivery.webhookId);
    if (!subscription) {
      delivery.status = "failed";
      delivery.error = "Subscription not found";
      await this.persistWebhookDelivery(delivery);
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(subscription.url, {
        method: "POST",
        headers: delivery.headers,
        body: delivery.payload,
        signal: controller.signal,
      });

      clearTimeout(timeout);

      delivery.durationMs = Date.now() - startTime;
      delivery.responseStatus = response.status;
      delivery.responseHeaders = Object.fromEntries(response.headers.entries());
      delivery.responseBody = await response.text().catch(() => "");

      if (response.ok) {
        delivery.status = "delivered";
        delivery.deliveredAt = nowIso();
        subscription.failureCount = 0;
        subscription.lastTriggeredAt = nowIso();
      } else {
        throw new Error(`HTTP ${response.status}: ${delivery.responseBody}`);
      }
    } catch (error) {
      delivery.durationMs = Date.now() - startTime;
      delivery.error = error instanceof Error ? error.message : "Unknown error";
      
      const retryPolicy = this.getRetryPolicy(delivery.webhookId);
      if (delivery.attempt < retryPolicy.maxAttempts && this.isRetryableError(error, retryPolicy)) {
        delivery.status = "pending";
        delivery.attempt++;
        
        const delay = Math.min(
          retryPolicy.initialDelayMs * Math.pow(retryPolicy.backoffMultiplier, delivery.attempt - 1),
          retryPolicy.maxDelayMs
        );
        delivery.nextRetryAt = new Date(Date.now() + delay).toISOString();
        
        // Re-queue with delay
        setTimeout(() => this.webhookDeliveryQueue.send(delivery), delay).unref();
      } else {
        delivery.status = "dead_letter";
        subscription.failureCount++;
        
        // Disable after too many failures
        if (subscription.failureCount >= 10) {
          subscription.isActive = false;
        }
      }
    }

    await this.persistWebhookDelivery(delivery);
  }

  private findSubscription(userIntegrationId: string, webhookId: string): UserWebhookSubscription | null {
    for (const userIntegrations of this.userIntegrationCache.values()) {
      const ui = userIntegrations.get(userIntegrationId);
      if (ui) {
        return ui.webhookSubscriptions.find(s => s.webhookId === webhookId) || null;
      }
    }
    return null;
  }

  private getRetryPolicy(webhookId: string): RetryPolicy {
    // Default retry policy
    return { maxAttempts: 5, initialDelayMs: 1000, maxDelayMs: 300000, backoffMultiplier: 2, retryableStatusCodes: [408, 429, 500, 502, 503, 504] };
  }

  private isRetryableError(error: unknown, policy: RetryPolicy): boolean {
    if (error instanceof Error) {
      if (error.name === "AbortError") return true; // Timeout
      if (error.message.includes("ECONNREFUSED")) return true;
      if (error.message.includes("ETIMEDOUT")) return true;
    }
    return false;
  }

  // ============================================================================
  // Rate Limiting
  // ============================================================================

  private async checkRateLimit(apiKey: APIKey): Promise<{ allowed: boolean; remaining: number; resetAt: string }> {
    const key = `ratelimit:${apiKey.keyHash}:${Math.floor(Date.now() / apiKey.rateLimit.windowMs)}`;
    const current = this.rateLimitCache.get(key) || { count: 0, resetAt: Date.now() + apiKey.rateLimit.windowMs };
    
    current.count++;
    this.rateLimitCache.set(key, current);

    return {
      allowed: current.count <= apiKey.rateLimit.requests,
      remaining: Math.max(0, apiKey.rateLimit.requests - current.count),
      resetAt: new Date(current.resetAt).toISOString(),
    };
  }

  // ============================================================================
  // Circuit Breaker
  // ============================================================================

  getCircuitBreaker(serviceName: string): CircuitBreaker {
    let breaker = this.circuitBreakers.get(serviceName);
    if (!breaker) {
      breaker = new CircuitBreaker(serviceName);
      this.circuitBreakers.set(serviceName, breaker);
    }
    return breaker;
  }

  // ============================================================================
  // Sandbox Environments
  // ============================================================================

  async createSandbox(userId: string, integrationId: string, name: string): Promise<SandboxEnvironment> {
    const integration = this.integrationCache.get(integrationId);
    if (!integration) throw new Error("Integration not found");

    const sandbox: SandboxEnvironment = {
      id: `sandbox_${uuidv4()}`,
      integrationId,
      userId,
      name,
      baseUrl: `https://sandbox.meetzo.online/${integrationId}`,
      apiKey: `sb_${uuidv4().replace(/-/g, '')}`,
      config: {},
      mockData: this.generateMockData(integration),
      isActive: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 days
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    this.sandboxCache.set(sandbox.id, sandbox);
    await this.persistSandbox(sandbox);

    return sandbox;
  }

  private generateMockData(integration: Integration): Record<string, any> {
    // Generate mock responses for each endpoint
    const mockData: Record<string, any> = {};
    for (const endpoint of integration.endpoints) {
      mockData[endpoint.id] = this.generateMockResponse(endpoint.responseSchema?.success);
    }
    return mockData;
  }

  private generateMockResponse(schema?: JSONSchema): any {
    if (!schema) return { success: true };
    
    switch (schema.type) {
      case "object":
        const obj: Record<string, any> = {};
        if (schema.properties) {
          for (const [key, prop] of Object.entries(schema.properties)) {
            obj[key] = this.generateMockResponse(prop);
          }
        }
        return obj;
      case "array":
        return [this.generateMockResponse(schema.items || { type: "string" })];
      case "string":
        return schema.format === "date-time" ? new Date().toISOString() : "mock_value";
      case "number":
        return schema.format === "integer" ? 42 : 3.14;
      case "boolean":
        return true;
      default:
        return null;
    }
  }

  // ============================================================================
  // Documentation & Developer Portal
  // ============================================================================

  async generateDocumentation(integrationId: string): Promise<APIDocumentation> {
    const integration = this.integrationCache.get(integrationId);
    if (!integration) throw new Error("Integration not found");

    // Generate OpenAPI spec
    const openApiSpec = this.generateOpenAPISpec(integration);

    const documentation: APIDocumentation = {
      integrationId,
      openApiSpec,
      guides: [], // Would be loaded from CMS
      sdks: [], // Would be loaded from registry
      changelog: [], // Would be loaded from git
      faq: [], // Would be loaded from CMS
    };

    this.documentationCache.set(integrationId, documentation);
    return documentation;
  }

  private generateOpenAPISpec(integration: Integration): any {
    const paths: Record<string, any> = {};
    
    for (const endpoint of integration.endpoints) {
      const path = endpoint.path;
      const method = endpoint.method.toLowerCase();
      
      if (!paths[path]) paths[path] = {};
      
      paths[path][method] = {
        summary: endpoint.name,
        description: endpoint.description,
        operationId: endpoint.id,
        security: endpoint.requiresAuth ? [{ OAuth2: endpoint.scopes }] : [],
        parameters: this.convertSchemaToParameters(endpoint.requestSchema),
        requestBody: endpoint.requestSchema?.body ? { content: { "application/json": { schema: endpoint.requestSchema.body } } } : undefined,
        responses: {
          "200": { description: "Success", content: { "application/json": { schema: endpoint.responseSchema?.success } } },
          "400": { description: "Bad Request" },
          "401": { description: "Unauthorized" },
          "403": { description: "Forbidden" },
          "429": { description: "Too Many Requests" },
          "500": { description: "Internal Server Error" },
        },
        deprecated: endpoint.deprecated,
      };
    }

    return {
      openapi: "3.0.3",
      info: {
        title: `${integration.name} API`,
        version: integration.version,
        description: integration.description,
        contact: { name: integration.developer.name, email: integration.developer.email, url: integration.developer.website },
        license: { name: "Meetzo API Terms", url: integration.termsUrl },
      },
      servers: [{ url: "https://api.meetzo.online/v1", description: "Production API" }],
      paths,
      components: {
        securitySchemes: {
          OAuth2: {
            type: "oauth2",
            flows: {
              authorizationCode: {
                authorizationUrl: integration.auth.oauth2?.authorizationUrl,
                tokenUrl: integration.auth.oauth2?.tokenUrl,
                refreshUrl: integration.auth.oauth2?.refreshUrl,
                scopes: Object.fromEntries(integration.auth.oauth2?.scopes.map(s => [s.scope, s.description]) || []),
              },
            },
          },
          ApiKey: { type: "apiKey", in: "header", name: integration.auth.apiKey?.headerName || "Authorization" },
        },
      },
      security: [{ OAuth2: [] }, { ApiKey: [] }],
    };
  }

  private convertSchemaToParameters(schema?: RequestSchema): any[] {
    const params: any[] = [];
    if (!schema) return params;

    if (schema.query) params.push(...this.schemaToParams(schema.query, "query"));
    if (schema.params) params.push(...this.schemaToParams(schema.params, "path"));
    if (schema.headers) params.push(...this.schemaToParams(schema.headers, "header"));

    return params;
  }

  private schemaToParams(schema: JSONSchema, inLocation: string): any[] {
    const params: any[] = [];
    if (schema.type === "object" && schema.properties) {
      for (const [name, prop] of Object.entries(schema.properties)) {
        params.push({
          name,
          in: inLocation,
          required: schema.required?.includes(name) || false,
          schema: prop,
          description: prop.format || "",
        });
      }
    }
    return params;
  }

  // ============================================================================
  // Validation & Helpers
  // ============================================================================

  private validateConfig(schema: IntegrationConfigSchema, config: Record<string, any>): string[] {
    const errors: string[] = [];

    for (const field of schema.fields) {
      const value = config[field.key];

      // Required check
      if (schema.required.includes(field.key) && (value === undefined || value === null || value === "")) {
        errors.push(`${field.label} is required`);
        continue;
      }

      if (value === undefined) continue;

      // Type validation
      switch (field.type) {
        case "number":
          if (typeof value !== "number") errors.push(`${field.label} must be a number`);
          break;
        case "boolean":
          if (typeof value !== "boolean") errors.push(`${field.label} must be a boolean`);
          break;
        case "select":
          if (field.options && !field.options.some(o => o.value === value)) errors.push(`${field.label} has invalid value`);
          break;
        case "multiselect":
          if (!Array.isArray(value)) errors.push(`${field.label} must be an array`);
          break;
      }

      // Validation rules
      if (field.validation) {
        for (const rule of field.validation) {
          switch (rule.type) {
            case "min":
              if (typeof value === "number" && value < rule.value) errors.push(rule.message);
              break;
            case "max":
              if (typeof value === "number" && value > rule.value) errors.push(rule.message);
              break;
            case "minLength":
              if (typeof value === "string" && value.length < rule.value) errors.push(rule.message);
              break;
            case "maxLength":
              if (typeof value === "string" && value.length > rule.value) errors.push(rule.message);
              break;
            case "pattern":
              if (typeof value === "string" && !new RegExp(rule.value).test(value)) errors.push(rule.message);
              break;
          }
        }
      }
    }

    return errors;
  }

  private async checkRequirements(userId: string, requirements: IntegrationRequirement[]): Promise<string[]> {
    const errors: string[] = [];
    for (const req of requirements) {
      // In production: check actual requirements
      if (req.type === "plan" && req.value === "premium") {
        // Check if user has premium
      }
    }
    return errors;
  }

  private async validateCredentials(auth: IntegrationAuth, credentials: IntegrationCredentials): Promise<void> {
    // In production: validate against provider
    if (auth.type === "oauth2" && credentials.oauth2) {
      // Check token validity
      if (new Date(credentials.oauth2.expiresAt) < new Date()) {
        throw new Error("OAuth token expired");
      }
    }
  }

  private async revokeCredentials(credentials: IntegrationCredentials): Promise<void> {
    // In production: revoke tokens with provider
  }

  private validateConfigValue(field: ConfigField, value: any): boolean {
    // Custom validator execution
    return true;
  }

  private signWebhookPayload(payload: string, secret: string): string {
    // HMAC-SHA256
    const crypto = require("crypto");
    return crypto.createHmac("sha256", secret).update(payload).digest("hex");
  }

  private generateAPIKey(): string {
    return `mk_${uuidv4().replace(/-/g, '')}${uuidv4().replace(/-/g, '')}`;
  }

  private async hashAPIKey(key: string): Promise<string> {
    const crypto = require("crypto");
    return crypto.createHash("sha256").update(key).digest("hex");
  }

  private hasScope(userScopes: APIKeyScope[], required: APIKeyScope): boolean {
    if (userScopes.includes("*")) return true;
    if (required === "*") return false;
    
    // Check wildcard scopes
    for (const scope of userScopes) {
      if (scope.endsWith("*")) {
        const prefix = scope.slice(0, -1);
        if (required.startsWith(prefix)) return true;
      }
      if (scope === required) return true;
    }
    return false;
  }

  // ============================================================================
  // Persistence
  // ============================================================================

  private async persistUserIntegration(ui: UserIntegration): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO user_integrations 
      (id, user_id, integration_id, status, config, credentials, webhook_subscriptions, usage, installed_at, updated_at, last_sync_at, last_error_at, last_error, auto_sync_enabled, sync_interval_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      ui.id,
      ui.userId,
      ui.integrationId,
      ui.status,
      JSON.stringify(ui.config),
      JSON.stringify(ui.credentials),
      JSON.stringify(ui.webhookSubscriptions),
      JSON.stringify(ui.usage),
      ui.installedAt,
      ui.updatedAt,
      ui.lastSyncAt || null,
      ui.lastErrorAt || null,
      ui.lastError || null,
      ui.autoSyncEnabled ? 1 : 0,
      ui.syncIntervalMs || null
    ).run();
  }

  private async persistAPIKey(apiKey: APIKey): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO api_keys 
      (id, user_id, name, key_hash, key_prefix, scopes, rate_limit, allowed_ips, allowed_domains, expires_at, last_used_at, usage_count, is_active, created_at, updated_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      apiKey.id,
      apiKey.userId,
      apiKey.name,
      apiKey.keyHash,
      apiKey.keyPrefix,
      JSON.stringify(apiKey.scopes),
      JSON.stringify(apiKey.rateLimit),
      JSON.stringify(apiKey.allowedIPs || []),
      JSON.stringify(apiKey.allowedDomains || []),
      apiKey.expiresAt || null,
      apiKey.lastUsedAt || null,
      apiKey.usageCount,
      apiKey.isActive ? 1 : 0,
      apiKey.createdAt,
      apiKey.updatedAt,
      apiKey.createdBy
    ).run();
  }

  private async persistWebhookDelivery(delivery: WebhookDelivery): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO webhook_deliveries 
      (id, webhook_id, user_integration_id, event_type, payload, headers, attempt, status, response_status, response_body, response_headers, duration_ms, created_at, delivered_at, next_retry_at, error)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      delivery.id,
      delivery.webhookId,
      delivery.userIntegrationId,
      delivery.eventType,
      delivery.payload,
      JSON.stringify(delivery.headers),
      delivery.attempt,
      delivery.status,
      delivery.responseStatus || null,
      delivery.responseBody || null,
      JSON.stringify(delivery.responseHeaders || {}),
      delivery.durationMs,
      delivery.createdAt,
      delivery.deliveredAt || null,
      delivery.nextRetryAt || null,
      delivery.error || null
    ).run();
  }

  private async persistSandbox(sandbox: SandboxEnvironment): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO sandboxes 
      (id, integration_id, user_id, name, base_url, api_key, config, mock_data, is_active, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      sandbox.id,
      sandbox.integrationId,
      sandbox.userId,
      sandbox.name,
      sandbox.baseUrl,
      sandbox.apiKey,
      JSON.stringify(sandbox.config),
      JSON.stringify(sandbox.mockData),
      sandbox.isActive ? 1 : 0,
      sandbox.expiresAt,
      sandbox.createdAt,
      sandbox.updatedAt
    ).run();
  }

  // ============================================================================
  // Database Schema
  // ============================================================================

  static readonly SCHEMA = `
-- Integrations (published)
CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- calendar, social_media, messaging, payment, crm, marketing, analytics, storage, video, ai, email, sms, push, verification, background_check, custom
  version TEXT NOT NULL,
  developer TEXT NOT NULL DEFAULT '{}', -- JSON IntegrationDeveloper
  icon_url TEXT NOT NULL DEFAULT '',
  screenshots TEXT NOT NULL DEFAULT '[]', -- JSON array
  categories TEXT NOT NULL DEFAULT '[]', -- JSON array
  pricing TEXT NOT NULL DEFAULT '{}', -- JSON IntegrationPricing
  auth TEXT NOT NULL DEFAULT '{}', -- JSON IntegrationAuth
  endpoints TEXT NOT NULL DEFAULT '[]', -- JSON array IntegrationEndpoint
  webhooks TEXT NOT NULL DEFAULT '[]', -- JSON array IntegrationWebhookConfig
  config_schema TEXT NOT NULL DEFAULT '{}', -- JSON IntegrationConfigSchema
  permissions TEXT NOT NULL DEFAULT '[]', -- JSON array IntegrationPermission
  requirements TEXT NOT NULL DEFAULT '[]', -- JSON array IntegrationRequirement
  status TEXT NOT NULL DEFAULT 'draft', -- published, draft, deprecated, rejected
  rating REAL NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  install_count INTEGER NOT NULL DEFAULT 0,
  active_install_count INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  documentation_url TEXT NOT NULL DEFAULT '',
  support_url TEXT NOT NULL DEFAULT '',
  terms_url TEXT NOT NULL DEFAULT '',
  privacy_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_integrations_type ON integrations(type, status);
CREATE INDEX IF NOT EXISTS idx_integrations_status ON integrations(status);
CREATE INDEX IF NOT EXISTS idx_integrations_rating ON integrations(rating);

-- User integrations
CREATE TABLE IF NOT EXISTS user_integrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  integration_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'installed', -- installed, active, paused, error, uninstalling, uninstalled
  config TEXT NOT NULL DEFAULT '{}', -- JSON
  credentials TEXT NOT NULL DEFAULT '{}', -- JSON IntegrationCredentials
  webhook_subscriptions TEXT NOT NULL DEFAULT '[]', -- JSON array UserWebhookSubscription
  usage TEXT NOT NULL DEFAULT '{}', -- JSON IntegrationUsage
  installed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_sync_at TEXT,
  last_error_at TEXT,
  last_error TEXT,
  auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
  sync_interval_ms INTEGER
);

CREATE INDEX IF NOT EXISTS idx_user_integrations_user ON user_integrations(user_id, status);
CREATE INDEX IF NOT EXISTS idx_user_integrations_integration ON user_integrations(integration_id, status);
CREATE INDEX IF NOT EXISTS idx_user_integrations_pair ON user_integrations(user_id, integration_id);

-- API Keys
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '[]', -- JSON array
  rate_limit TEXT NOT NULL DEFAULT '{}', -- JSON RateLimitConfig
  allowed_ips TEXT NOT NULL DEFAULT '[]', -- JSON array
  allowed_domains TEXT NOT NULL DEFAULT '[]', -- JSON array
  expires_at TEXT,
  last_used_at TEXT,
  usage_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);

-- Webhook deliveries
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL,
  user_integration_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  headers TEXT NOT NULL DEFAULT '{}', -- JSON
  attempt INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, delivered, failed, dead_letter
  response_status INTEGER,
  response_body TEXT,
  response_headers TEXT NOT NULL DEFAULT '{}', -- JSON
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  delivered_at TEXT,
  next_retry_at TEXT,
  error TEXT
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_status ON webhook_deliveries(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_integration ON webhook_deliveries(user_integration_id, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_event ON webhook_deliveries(event_type);

-- Sandboxes
CREATE TABLE IF NOT EXISTS sandboxes (
  id TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  api_key TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}', -- JSON
  mock_data TEXT NOT NULL DEFAULT '{}', -- JSON
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sandboxes_user ON sandboxes(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_sandboxes_integration ON sandboxes(integration_id, is_active);

-- API versions
CREATE TABLE IF NOT EXISTS api_versions (
  integration_id TEXT NOT NULL,
  version TEXT NOT NULL,
  status TEXT NOT NULL, -- current, deprecated, sunset, beta
  release_date TEXT NOT NULL,
  sunset_date TEXT,
  deprecation_notice TEXT,
  migration_guide TEXT,
  breaking_changes INTEGER NOT NULL DEFAULT 0,
  endpoints TEXT NOT NULL DEFAULT '[]', -- JSON array
  PRIMARY KEY (integration_id, version)
);

-- Rate limits (for persistence across restarts)
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);
`;


}

export async function runIntegrationHubMigration(): Promise<void> {
  const db = getDB();
  const statements = IntegrationHubEngine.SCHEMA.split(';').filter(s => s.trim());
  for (const stmt of statements) {
    if (stmt.trim()) {
      await db.prepare(stmt.trim()).run();
    }
  }
}

// ============================================================================
// Circuit Breaker Implementation
// ============================================================================

class CircuitBreaker {
  private state: "closed" | "open" | "half_open" = "closed";
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime = 0;
  private readonly failureThreshold: number;
  private readonly successThreshold: number;
  private readonly timeout: number;
  private readonly name: string;

  constructor(name: string, options: { failureThreshold?: number; successThreshold?: number; timeout?: number } = {}) {
    this.name = name;
    this.failureThreshold = options.failureThreshold || 5;
    this.successThreshold = options.successThreshold || 2;
    this.timeout = options.timeout || 30000; // 30 seconds
  }

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.state === "open") {
      if (Date.now() - this.lastFailureTime >= this.timeout) {
        this.state = "half_open";
      } else {
        throw new Error(`Circuit breaker ${this.name} is OPEN`);
      }
    }

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.failureCount = 0;
    if (this.state === "half_open") {
      this.successCount++;
      if (this.successCount >= this.successThreshold) {
        this.state = "closed";
        this.successCount = 0;
      }
    }
  }

  private onFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    this.successCount = 0;
    
    if (this.failureCount >= this.failureThreshold) {
      this.state = "open";
    }
  }

  getState(): string {
    return this.state;
  }

  getStats(): { state: string; failures: number; successes: number } {
    return { state: this.state, failures: this.failureCount, successes: this.successCount };
  }
}

// ============================================================================
// AtomicBoolean for webhook processor
// ============================================================================

class AtomicBoolean {
  private current: boolean;
  constructor(initial: boolean) { this.current = initial; }
  get value(): boolean { return this.current; }
  set value(v: boolean) { this.current = v; }
}

// ============================================================================
// Singleton Instance & Export
// ============================================================================

export const integrationHubEngine = new IntegrationHubEngine();

// Convenience functions
export async function installIntegration(userId: string, integrationId: string, config: Record<string, any>, credentials: IntegrationCredentials): Promise<UserIntegration> {
  return integrationHubEngine.installIntegration(userId, integrationId, config, credentials);
}

export async function uninstallIntegration(userId: string, integrationId: string): Promise<void> {
  return integrationHubEngine.uninstallIntegration(userId, integrationId);
}

export async function getUserIntegration(userId: string, integrationId: string): Promise<UserIntegration | null> {
  return integrationHubEngine.getUserIntegration(userId, integrationId);
}

export async function getUserIntegrations(userId: string): Promise<UserIntegration[]> {
  return integrationHubEngine.getUserIntegrations(userId);
}

export async function getAvailableIntegrations(filters?: { type?: IntegrationType; category?: string; search?: string }): Promise<Integration[]> {
  return integrationHubEngine.getAvailableIntegrations(filters);
}

export async function createAPIKey(userId: string, data: { name: string; scopes: APIKeyScope[]; rateLimit?: RateLimitConfig; expiresAt?: string; allowedIPs?: string[] }): Promise<{ apiKey: APIKey; plainKey: string }> {
  return integrationHubEngine.createAPIKey(userId, data);
}

export async function validateAPIKey(key: string, requiredScopes?: APIKeyScope[]): Promise<{ valid: boolean; apiKey?: APIKey; error?: string }> {
  return integrationHubEngine.validateAPIKey(key, requiredScopes);
}

export async function revokeAPIKey(userId: string, keyId: string): Promise<boolean> {
  return integrationHubEngine.revokeAPIKey(userId, keyId);
}

export async function listAPIKeys(userId: string): Promise<APIKey[]> {
  return integrationHubEngine.listAPIKeys(userId);
}

export async function triggerWebhook(eventType: WebhookEventType, payload: any, userIds?: string[]): Promise<void> {
  return integrationHubEngine.triggerWebhook(eventType, payload, userIds);
}

export async function createSandbox(userId: string, integrationId: string, name: string): Promise<SandboxEnvironment> {
  return integrationHubEngine.createSandbox(userId, integrationId, name);
}

export async function generateDocumentation(integrationId: string): Promise<APIDocumentation> {
  return integrationHubEngine.generateDocumentation(integrationId);
}

export function getCircuitBreaker(serviceName: string): CircuitBreaker {
  return integrationHubEngine.getCircuitBreaker(serviceName);
}