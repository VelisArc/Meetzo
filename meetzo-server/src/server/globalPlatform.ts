/**
 * Meetzo Global Platform Infrastructure
 *
 * Multi-region deployment, CDN optimization, localization engine,
 * compliance framework, and global traffic management.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Region Configuration
interface Region {
  id: string;
  name: string;
  displayName: string;
  endpoint: string;
  cdnEndpoint: string;
  coordinates: { lat: number; lon: number };
  languages: string[];
  currency: string;
  timezone: string;
  compliance: string[]; // GDPR, CCPA, LGPD, PDPA, etc.
  isActive: boolean;
  capacity: number;
  currentLoad: number;
  healthStatus: "healthy" | "degraded" | "unhealthy";
}

interface LocalizationConfig {
  locale: string;
  language: string;
  region: string;
  fallbackLocale: string;
  direction: "ltr" | "rtl";
  dateFormat: string;
  timeFormat: string;
  numberFormat: string;
  currencyFormat: string;
  pluralRules: string;
  translations: Record<string, string>;
}

interface ComplianceRule {
  id: string;
  regulation: "GDPR" | "CCPA" | "LGPD" | "PDPA" | "PIPEDA" | "APPI" | "POPIA" | "NDPR";
  region: string;
  requirements: {
    dataResidency: boolean;
    consentRequired: boolean;
    rightToDeletion: boolean;
    rightToPortability: boolean;
    dataProcessingAgreement: boolean;
    ageOfConsent: number;
    dataProtectionOfficer: boolean;
    breachNotificationHours: number;
  };
  effectiveDate: string;
}

interface CDNConfig {
  provider: "cloudflare" | "aws" | "gcp" | "azure" | "fastly" | "bunny";
  zones: Array<{
    id: string;
    domain: string;
    origin: string;
    rules: Array<{
      pattern: string;
      cacheTtl: number;
      headers: Record<string, string>;
      bypassCache: boolean;
    }>;
    purgeApi: string;
  }>;
  imageOptimization: {
    enabled: boolean;
    formats: string[];
    quality: number;
    widths: number[];
  };
  edgeCompute: {
    enabled: boolean;
    scripts: Array<{ name: string; route: string; code: string }>;
  };
}

interface TrafficPolicy {
  id: string;
  name: string;
  type: "geo" | "latency" | "weighted" | "failover" | "custom";
  rules: Array<{
    condition: string;
    action: "route" | "block" | "redirect" | "rate_limit";
    target: string;
    params?: Record<string, unknown>;
  }>;
  isActive: boolean;
}

// Global regions configuration
const REGIONS: Region[] = [
  {
    id: "us-east-1",
    name: "US East (N. Virginia)",
    displayName: "United States East",
    endpoint: "https://api-us-east.meetzo.online",
    cdnEndpoint: "https://cdn-us-east.meetzo.online",
    coordinates: { lat: 39.0438, lon: -77.4874 },
    languages: ["en", "es", "fr", "pt"],
    currency: "USD",
    timezone: "America/New_York",
    compliance: ["CCPA", "COPPA"],
    isActive: true,
    capacity: 10000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
  {
    id: "eu-west-1",
    name: "EU West (Ireland)",
    displayName: "Europe West",
    endpoint: "https://api-eu-west.meetzo.online",
    cdnEndpoint: "https://cdn-eu-west.meetzo.online",
    coordinates: { lat: 53.3498, lon: -6.2603 },
    languages: ["en", "de", "fr", "es", "it", "nl", "pl", "pt", "sv", "da", "fi", "no", "cs", "hu", "ro", "bg", "hr", "sk", "sl", "et", "lv", "lt", "mt", "ga"],
    currency: "EUR",
    timezone: "Europe/Dublin",
    compliance: ["GDPR", "ePrivacy"],
    isActive: true,
    capacity: 8000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
  {
    id: "ap-southeast-1",
    name: "Asia Pacific (Singapore)",
    displayName: "Asia Pacific Southeast",
    endpoint: "https://api-ap-southeast.meetzo.online",
    cdnEndpoint: "https://cdn-ap-southeast.meetzo.online",
    coordinates: { lat: 1.3521, lon: 103.8198 },
    languages: ["en", "zh", "ms", "ta", "th", "vi", "id", "fil", "km", "lo", "my"],
    currency: "SGD",
    timezone: "Asia/Singapore",
    compliance: ["PDPA"],
    isActive: true,
    capacity: 6000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
  {
    id: "sa-east-1",
    name: "South America (São Paulo)",
    displayName: "South America",
    endpoint: "https://api-sa-east.meetzo.online",
    cdnEndpoint: "https://cdn-sa-east.meetzo.online",
    coordinates: { lat: -23.5505, lon: -46.6333 },
    languages: ["pt", "es", "en"],
    currency: "BRL",
    timezone: "America/Sao_Paulo",
    compliance: ["LGPD"],
    isActive: true,
    capacity: 4000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
  {
    id: "ca-central-1",
    name: "Canada (Central)",
    displayName: "Canada",
    endpoint: "https://api-ca-central.meetzo.online",
    cdnEndpoint: "https://cdn-ca-central.meetzo.online",
    coordinates: { lat: 43.6532, lon: -79.3832 },
    languages: ["en", "fr"],
    currency: "CAD",
    timezone: "America/Toronto",
    compliance: ["PIPEDA"],
    isActive: true,
    capacity: 3000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
  {
    id: "ap-northeast-1",
    name: "Asia Pacific (Tokyo)",
    displayName: "Japan",
    endpoint: "https://api-ap-northeast.meetzo.online",
    cdnEndpoint: "https://cdn-ap-northeast.meetzo.online",
    coordinates: { lat: 35.6762, lon: 139.6503 },
    languages: ["ja", "en"],
    currency: "JPY",
    timezone: "Asia/Tokyo",
    compliance: ["APPI"],
    isActive: true,
    capacity: 5000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
  {
    id: "eu-central-1",
    name: "EU Central (Frankfurt)",
    displayName: "Germany",
    endpoint: "https://api-eu-central.meetzo.online",
    cdnEndpoint: "https://cdn-eu-central.meetzo.online",
    coordinates: { lat: 50.1109, lon: 8.6821 },
    languages: ["de", "en", "tr", "pl", "ru", "uk"],
    currency: "EUR",
    timezone: "Europe/Berlin",
    compliance: ["GDPR", "BDSG"],
    isActive: true,
    capacity: 4000,
    currentLoad: 0,
    healthStatus: "healthy",
  },
];

// Supported locales with full configuration
const LOCALES: LocalizationConfig[] = [
  { locale: "en-US", language: "en", region: "US", fallbackLocale: "en", direction: "ltr", dateFormat: "MM/DD/YYYY", timeFormat: "h:mm A", numberFormat: "1,234.56", currencyFormat: "$1,234.56", pluralRules: "n != 1", translations: {} },
  { locale: "en-GB", language: "en", region: "GB", fallbackLocale: "en", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "£1,234.56", pluralRules: "n != 1", translations: {} },
  { locale: "es-ES", language: "es", region: "ES", fallbackLocale: "es", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 €", pluralRules: "n != 1", translations: {} },
  { locale: "es-MX", language: "es", region: "MX", fallbackLocale: "es", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "$1,234.56", pluralRules: "n != 1", translations: {} },
  { locale: "fr-FR", language: "fr", region: "FR", fallbackLocale: "fr", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n > 1", translations: {} },
  { locale: "fr-CA", language: "fr", region: "CA", fallbackLocale: "fr", direction: "ltr", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 $", pluralRules: "n > 1", translations: {} },
  { locale: "de-DE", language: "de", region: "DE", fallbackLocale: "de", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 €", pluralRules: "n != 1", translations: {} },
  { locale: "pt-BR", language: "pt", region: "BR", fallbackLocale: "pt", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "R$ 1.234,56", pluralRules: "n > 1", translations: {} },
  { locale: "pt-PT", language: "pt", region: "PT", fallbackLocale: "pt", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n > 1", translations: {} },
  { locale: "it-IT", language: "it", region: "IT", fallbackLocale: "it", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 €", pluralRules: "n != 1", translations: {} },
  { locale: "ja-JP", language: "ja", region: "JP", fallbackLocale: "ja", direction: "ltr", dateFormat: "YYYY/MM/DD", timeFormat: "HH:mm", numberFormat: "1,234", currencyFormat: "¥1,234", pluralRules: "other", translations: {} },
  { locale: "ko-KR", language: "ko", region: "KR", fallbackLocale: "ko", direction: "ltr", dateFormat: "YYYY.MM.DD", timeFormat: "HH:mm", numberFormat: "1,234", currencyFormat: "₩1,234", pluralRules: "other", translations: {} },
  { locale: "zh-CN", language: "zh", region: "CN", fallbackLocale: "zh", direction: "ltr", dateFormat: "YYYY/MM/DD", timeFormat: "HH:mm", numberFormat: "1,234", currencyFormat: "¥1,234", pluralRules: "other", translations: {} },
  { locale: "zh-TW", language: "zh", region: "TW", fallbackLocale: "zh", direction: "ltr", dateFormat: "YYYY/MM/DD", timeFormat: "HH:mm", numberFormat: "1,234", currencyFormat: "NT$1,234", pluralRules: "other", translations: {} },
  { locale: "ar-SA", language: "ar", region: "SA", fallbackLocale: "ar", direction: "rtl", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "1,234.56 ر.س", pluralRules: "n == 0 ? 0 : n == 1 ? 1 : n == 2 ? 2 : n % 100 >= 3 && n % 100 <= 10 ? 3 : n % 100 >= 11 ? 4 : 5", translations: {} },
  { locale: "hi-IN", language: "hi", region: "IN", fallbackLocale: "hi", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,23,456", currencyFormat: "₹1,23,456", pluralRules: "n != 1", translations: {} },
  { locale: "ru-RU", language: "ru", region: "RU", fallbackLocale: "ru", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 ₽", pluralRules: "n % 10 == 1 && n % 100 != 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2", translations: {} },
  { locale: "tr-TR", language: "tr", region: "TR", fallbackLocale: "tr", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 ₺", pluralRules: "n != 1", translations: {} },
  { locale: "pl-PL", language: "pl", region: "PL", fallbackLocale: "pl", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 zł", pluralRules: "n == 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2", translations: {} },
  { locale: "nl-NL", language: "nl", region: "NL", fallbackLocale: "nl", direction: "ltr", dateFormat: "DD-MM-YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "€ 1.234,56", pluralRules: "n != 1", translations: {} },
  { locale: "sv-SE", language: "sv", region: "SE", fallbackLocale: "sv", direction: "ltr", dateFormat: "YYYY-MM-DD", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 kr", pluralRules: "n != 1", translations: {} },
  { locale: "da-DK", language: "da", region: "DK", fallbackLocale: "da", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 kr.", pluralRules: "n != 1", translations: {} },
  { locale: "fi-FI", language: "fi", region: "FI", fallbackLocale: "fi", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n != 1", translations: {} },
  { locale: "no-NO", language: "no", region: "NO", fallbackLocale: "no", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 kr", pluralRules: "n != 1", translations: {} },
  { locale: "cs-CZ", language: "cs", region: "CZ", fallbackLocale: "cs", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 Kč", pluralRules: "n == 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2", translations: {} },
  { locale: "hu-HU", language: "hu", region: "HU", fallbackLocale: "hu", direction: "ltr", dateFormat: "YYYY.MM.DD.", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 Ft", pluralRules: "n != 1", translations: {} },
  { locale: "ro-RO", language: "ro", region: "RO", fallbackLocale: "ro", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 lei", pluralRules: "n == 1 ? 0 : n == 0 || (n % 100 > 0 && n % 100 < 20) ? 1 : 2", translations: {} },
  { locale: "bg-BG", language: "bg", region: "BG", fallbackLocale: "bg", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 лв.", pluralRules: "n != 1", translations: {} },
  { locale: "hr-HR", language: "hr", region: "HR", fallbackLocale: "hr", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 €", pluralRules: "n % 10 == 1 && n % 100 != 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2", translations: {} },
  { locale: "sk-SK", language: "sk", region: "SK", fallbackLocale: "sk", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n == 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2", translations: {} },
  { locale: "sl-SI", language: "sl", region: "SI", fallbackLocale: "sl", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n % 100 == 1 ? 0 : n % 100 == 2 ? 1 : n % 100 == 3 || n % 100 == 4 ? 2 : 3", translations: {} },
  { locale: "et-EE", language: "et", region: "EE", fallbackLocale: "et", direction: "ltr", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n != 1", translations: {} },
  { locale: "lv-LV", language: "lv", region: "LV", fallbackLocale: "lv", direction: "ltr", dateFormat: "YYYY.MM.DD.", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n % 10 == 1 && n % 100 != 11 ? 0 : 1", translations: {} },
  { locale: "lt-LT", language: "lt", region: "LT", fallbackLocale: "lt", direction: "ltr", dateFormat: "YYYY.MM.DD.", timeFormat: "HH:mm", numberFormat: "1 234,56", currencyFormat: "1 234,56 €", pluralRules: "n % 10 == 1 && n % 100 != 11 ? 0 : n % 10 >= 2 && n % 10 <= 9 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2", translations: {} },
  { locale: "mt-MT", language: "mt", region: "MT", fallbackLocale: "mt", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "€1,234.56", pluralRules: "n == 1 ? 0 : n == 0 || (n % 100 > 1 && n % 100 < 11) ? 1 : 2", translations: {} },
  { locale: "ga-IE", language: "ga", region: "IE", fallbackLocale: "ga", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "€1,234.56", pluralRules: "n == 1 ? 0 : n == 2 ? 1 : 2", translations: {} },
  { locale: "ms-MY", language: "ms", region: "MY", fallbackLocale: "ms", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "RM1,234.56", pluralRules: "other", translations: {} },
  { locale: "th-TH", language: "th", region: "TH", fallbackLocale: "th", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "฿1,234.56", pluralRules: "other", translations: {} },
  { locale: "vi-VN", language: "vi", region: "VN", fallbackLocale: "vi", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "1.234,56 ₫", pluralRules: "other", translations: {} },
  { locale: "id-ID", language: "id", region: "ID", fallbackLocale: "id", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1.234,56", currencyFormat: "Rp1.234,56", pluralRules: "other", translations: {} },
  { locale: "fil-PH", language: "fil", region: "PH", fallbackLocale: "fil", direction: "ltr", dateFormat: "MM/DD/YYYY", timeFormat: "h:mm A", numberFormat: "1,234.56", currencyFormat: "₱1,234.56", pluralRules: "n != 1", translations: {} },
  { locale: "km-KH", language: "km", region: "KH", fallbackLocale: "km", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "៛1,234.56", pluralRules: "other", translations: {} },
  { locale: "lo-LA", language: "lo", region: "LA", fallbackLocale: "lo", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "₭1,234.56", pluralRules: "other", translations: {} },
  { locale: "my-MM", language: "my", region: "MM", fallbackLocale: "my", direction: "ltr", dateFormat: "DD/MM/YYYY", timeFormat: "HH:mm", numberFormat: "1,234.56", currencyFormat: "K1,234.56", pluralRules: "other", translations: {} },
];

// Compliance rules by regulation
const COMPLIANCE_RULES: ComplianceRule[] = [
  {
    id: "gdpr",
    regulation: "GDPR",
    region: "EU",
    requirements: {
      dataResidency: true,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: true,
      dataProcessingAgreement: true,
      ageOfConsent: 16,
      dataProtectionOfficer: true,
      breachNotificationHours: 72,
    },
    effectiveDate: "2018-05-25",
  },
  {
    id: "ccpa",
    regulation: "CCPA",
    region: "US-CA",
    requirements: {
      dataResidency: false,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: true,
      dataProcessingAgreement: false,
      ageOfConsent: 16,
      dataProtectionOfficer: false,
      breachNotificationHours: 0,
    },
    effectiveDate: "2020-01-01",
  },
  {
    id: "lgpd",
    regulation: "LGPD",
    region: "BR",
    requirements: {
      dataResidency: true,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: true,
      dataProcessingAgreement: true,
      ageOfConsent: 18,
      dataProtectionOfficer: true,
      breachNotificationHours: 48,
    },
    effectiveDate: "2020-09-18",
  },
  {
    id: "pdpa",
    regulation: "PDPA",
    region: "SG",
    requirements: {
      dataResidency: false,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: true,
      dataProcessingAgreement: false,
      ageOfConsent: 21,
      dataProtectionOfficer: true,
      breachNotificationHours: 72,
    },
    effectiveDate: "2021-02-01",
  },
  {
    id: "pipeda",
    regulation: "PIPEDA",
    region: "CA",
    requirements: {
      dataResidency: false,
      consentRequired: true,
      rightToDeletion: false,
      rightToPortability: false,
      dataProcessingAgreement: false,
      ageOfConsent: 18,
      dataProtectionOfficer: false,
      breachNotificationHours: 0,
    },
    effectiveDate: "2000-01-01",
  },
  {
    id: "appi",
    regulation: "APPI",
    region: "JP",
    requirements: {
      dataResidency: false,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: false,
      dataProcessingAgreement: true,
      ageOfConsent: 18,
      dataProtectionOfficer: true,
      breachNotificationHours: 0,
    },
    effectiveDate: "2022-04-01",
  },
  {
    id: "popia",
    regulation: "POPIA",
    region: "ZA",
    requirements: {
      dataResidency: true,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: true,
      dataProcessingAgreement: true,
      ageOfConsent: 18,
      dataProtectionOfficer: true,
      breachNotificationHours: 72,
    },
    effectiveDate: "2021-07-01",
  },
  {
    id: "ndpr",
    regulation: "NDPR",
    region: "NG",
    requirements: {
      dataResidency: true,
      consentRequired: true,
      rightToDeletion: true,
      rightToPortability: true,
      dataProcessingAgreement: true,
      ageOfConsent: 18,
      dataProtectionOfficer: true,
      breachNotificationHours: 72,
    },
    effectiveDate: "2019-01-25",
  },
];

// CDN Configuration
const CDN_CONFIG: CDNConfig = {
  provider: "cloudflare",
  zones: [
    {
      id: "main",
      domain: "cdn.meetzo.online",
      origin: "https://api.meetzo.online",
      rules: [
        { pattern: "/photos/*", cacheTtl: 31536000, headers: { "Cache-Control": "public, max-age=31536000, immutable" }, bypassCache: false },
        { pattern: "/api/profile*", cacheTtl: 0, headers: { "Cache-Control": "private, no-store" }, bypassCache: true },
        { pattern: "/api/matches*", cacheTtl: 0, headers: { "Cache-Control": "private, no-store" }, bypassCache: true },
        { pattern: "/api/discover*", cacheTtl: 60, headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=30" }, bypassCache: false },
        { pattern: "/assets/*", cacheTtl: 31536000, headers: { "Cache-Control": "public, max-age=31536000, immutable" }, bypassCache: false },
        { pattern: "/_next/static/*", cacheTtl: 31536000, headers: { "Cache-Control": "public, max-age=31536000, immutable" }, bypassCache: false },
      ],
      purgeApi: "https://api.cloudflare.com/client/v4/zones/{zone_id}/purge_cache",
    },
  ],
  imageOptimization: {
    enabled: true,
    formats: ["avif", "webp", "jpeg"],
    quality: 85,
    widths: [320, 640, 750, 828, 1080, 1200, 1920, 2560],
  },
  edgeCompute: {
    enabled: true,
    scripts: [
      { name: "geo-redirect", route: "/*", code: `// Redirect to nearest region` },
      { name: "auth-validation", route: "/api/*", code: `// Validate JWT at edge` },
      { name: "rate-limit", route: "/api/auth/*", code: `// Edge rate limiting` },
    ],
  },
};

// Traffic policies for global load balancing
const TRAFFIC_POLICIES: TrafficPolicy[] = [
  {
    id: "geo-routing",
    name: "Geographic Routing",
    type: "geo",
    rules: [
      { condition: "country in ['DE', 'AT', 'CH', 'LI']", action: "route", target: "eu-central-1" },
      { condition: "country in ['FR', 'BE', 'LU', 'MC']", action: "route", target: "eu-west-1" },
      { condition: "country in ['GB', 'IE']", action: "route", target: "eu-west-1" },
      { condition: "country in ['US', 'CA', 'MX']", action: "route", target: "us-east-1" },
      { condition: "country in ['BR', 'AR', 'CL', 'CO', 'PE']", action: "route", target: "sa-east-1" },
      { condition: "country in ['JP', 'KR', 'TW', 'HK']", action: "route", target: "ap-northeast-1" },
      { condition: "country in ['SG', 'MY', 'ID', 'TH', 'VN', 'PH', 'KH', 'LA', 'MM']", action: "route", target: "ap-southeast-1" },
      { condition: "country in ['AU', 'NZ']", action: "route", target: "ap-southeast-1" },
      { condition: "country in ['ZA', 'NG', 'KE', 'GH']", action: "route", target: "eu-west-1" },
      { condition: "default", action: "route", target: "us-east-1" },
    ],
    isActive: true,
  },
  {
    id: "failover",
    name: "Automatic Failover",
    type: "failover",
    rules: [
      { condition: "health_status != 'healthy'", action: "route", target: "nearest_healthy" },
      { condition: "latency > 5000", action: "route", target: "lowest_latency" },
    ],
    isActive: true,
  },
  {
    id: "rate-limit-auth",
    name: "Auth Rate Limiting",
    type: "custom",
    rules: [
      { condition: "path starts_with '/api/auth/'", action: "rate_limit", target: "100/minute", params: { key: "ip" } },
      { condition: "path starts_with '/api/otp/'", action: "rate_limit", target: "10/hour", params: { key: "phone" } },
    ],
    isActive: true,
  },
];

// GeoIP lookup (in production, use MaxMind or similar)
async function getUserRegion(ip: string): Promise<Region | null> {
  // In production, use GeoIP database
  // For now, return default region
  return REGIONS.find(r => r.id === "us-east-1") || null;
}

function findBestRegion(userLat?: number, userLon?: number): Region {
  if (userLat !== undefined && userLon !== undefined) {
    // Find nearest region by haversine distance
    let bestRegion = REGIONS[0];
    let minDistance = Infinity;

    for (const region of REGIONS) {
      if (!region.isActive || region.healthStatus !== "healthy") continue;
      const distance = haversineDistance(userLat, userLon, region.coordinates.lat, region.coordinates.lon);
      if (distance < minDistance) {
        minDistance = distance;
        bestRegion = region;
      }
    }
    return bestRegion;
  }

  // Fallback to lowest load region
  const healthyRegions = REGIONS.filter(r => r.isActive && r.healthStatus === "healthy");
  return healthyRegions.reduce((best, r) => r.currentLoad < best.currentLoad ? r : best);
}

function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Get locale configuration
function getLocaleConfig(locale: string): LocalizationConfig | null {
  const exact = LOCALES.find(l => l.locale === locale);
  if (exact) return exact;

  // Try language-only match
  const lang = locale.split("-")[0];
  const langMatch = LOCALES.find(l => l.language === lang);
  return langMatch || LOCALES.find(l => l.locale === "en-US") || null;
}

// API Handlers
export async function handleGetRegions(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const regions = REGIONS.map(r => ({
    ...r,
    currentLoad: isAdmin ? r.currentLoad : undefined,
    healthStatus: isAdmin ? r.healthStatus : "healthy",
  }));

  return json(c, { regions });
}

export async function handleGetOptimalRegion(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const ip = c.req.header("cf-connecting-ip") || c.req.header("x-real-ip") || "unknown";
  const lat = c.req.query("lat") ? parseFloat(c.req.query("lat")!) : undefined;
  const lon = c.req.query("lon") ? parseFloat(c.req.query("lon")!) : undefined;

  let region: Region;

  if (lat !== undefined && lon !== undefined) {
    region = findBestRegion(lat, lon);
  } else {
    const geoRegion = await getUserRegion(ip);
    region = geoRegion || findBestRegion();
  }

  // Increment load counter
  region.currentLoad++;

  return json(c, {
    region: {
      id: region.id,
      name: region.displayName,
      endpoint: region.endpoint,
      cdnEndpoint: region.cdnEndpoint,
      languages: region.languages,
      currency: region.currency,
      timezone: region.timezone,
      compliance: region.compliance,
    },
    ip,
  });
}

export async function handleGetLocaleConfig(c: Ctx): Promise<Response> {
  const locale = c.req.query("locale") || c.req.header("accept-language")?.split(",")[0]?.trim() || "en-US";
  const config = getLocaleConfig(locale);

  if (!config) return err("Locale not supported", 404);

  return json(c, config);
}

export async function handleListLocales(c: Ctx): Promise<Response> {
  return json(c, {
    locales: LOCALES.map(l => ({
      locale: l.locale,
      language: l.language,
      region: l.region,
      displayName: `${l.language.toUpperCase()} (${l.region})`,
      direction: l.direction,
      dateFormat: l.dateFormat,
      timeFormat: l.timeFormat,
      numberFormat: l.numberFormat,
      currencyFormat: l.currencyFormat,
    })),
  });
}

export async function handleGetComplianceRules(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const region = c.req.query("region");
  const regulation = c.req.query("regulation");

  let rules = COMPLIANCE_RULES;
  if (region) rules = rules.filter(r => r.region === region.toUpperCase());
  if (regulation) rules = rules.filter(r => r.regulation === regulation.toUpperCase());

  return json(c, { rules });
}

export async function handleGetCDNConfig(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  return json(c, CDN_CONFIG);
}

export async function handlePurgeCDNCache(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as { urls?: string[]; tags?: string[]; host?: string } | null;

  if (!body || (!body.urls && !body.tags && !body.host)) {
    return err("urls, tags, or host required", 400);
  }

  // No CDN provider is integrated in this deployment. The previous handler
  // minted a purgeId and reported "queued" without purging anything.
  void body;
  return err("CDN purge provider is not configured in this deployment", 503);
}

export async function handleGetTrafficPolicies(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  return json(c, { policies: TRAFFIC_POLICIES });
}

export async function handleUpdateTrafficPolicy(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const policyId = c.req.param("id");
  const body = await c.req.json().catch(() => null) as Partial<TrafficPolicy> | null;

  if (!body) return err("Invalid request body", 400);

  const policyIndex = TRAFFIC_POLICIES.findIndex(p => p.id === policyId);
  if (policyIndex === -1) return err("Policy not found", 404);

  TRAFFIC_POLICIES[policyIndex] = { ...TRAFFIC_POLICIES[policyIndex], ...body };

  return json(c, { ok: true, policy: TRAFFIC_POLICIES[policyIndex] });
}

// Health check for all regions
export async function handleGlobalHealth(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const healthChecks = await Promise.all(
    REGIONS.map(async (region) => {
      // Real probe of each region endpoint's health route. This previously
      // slept for a random delay and always reported "healthy", even for
      // regions that do not resolve (only one VM region is deployed).
      const start = Date.now();
      let status = "healthy";
      let latency = 0;
      let error: string | null = null;

      try {
        const res = await fetch(`${region.endpoint}/api/health`, {
          method: "GET",
          signal: AbortSignal.timeout(3_000),
          redirect: "manual",
        });
        latency = Date.now() - start;
        if (!res.ok) {
          status = "unhealthy";
          error = `health endpoint returned HTTP ${res.status}`;
        }
      } catch (e) {
        latency = Date.now() - start;
        status = "unhealthy";
        error = e instanceof Error ? e.message : "health probe failed";
      }

      return {
        region: region.id,
        name: region.displayName,
        status,
        latency,
        load: isAdmin ? region.currentLoad : undefined,
        capacity: isAdmin ? region.capacity : undefined,
        error,
      };
    })
  );

  const overallStatus = healthChecks.some(h => h.status === "unhealthy") ? "degraded" : "healthy";

  return json(c, {
    status: overallStatus,
    timestamp: nowIso(),
    regions: healthChecks,
  });
}

// Currency conversion (in production, use exchange rate API)
const EXCHANGE_RATES: Record<string, number> = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.79,
  SGD: 1.35,
  BRL: 5.0,
  CAD: 1.36,
  JPY: 150.0,
  AUD: 1.53,
  CHF: 0.88,
  CNY: 7.24,
  INR: 83.0,
  KRW: 1330.0,
  AED: 3.67,
  ZAR: 18.8,
};

export async function handleCurrencyConversion(c: Ctx): Promise<Response> {
  const from = c.req.query("from")?.toUpperCase() || "USD";
  const to = c.req.query("to")?.toUpperCase() || "USD";
  const amount = parseFloat(c.req.query("amount") || "1");

  if (isNaN(amount)) return err("Invalid amount", 400);

  const fromRate = EXCHANGE_RATES[from] || 1;
  const toRate = EXCHANGE_RATES[to] || 1;
  const converted = (amount / fromRate) * toRate;

  return json(c, {
    from,
    to,
    amount,
    converted: Math.round(converted * 100) / 100,
    rate: toRate / fromRate,
    timestamp: nowIso(),
  });
}

// Timezone conversion
export async function handleTimezoneConversion(c: Ctx): Promise<Response> {
  const from = c.req.query("from") || "UTC";
  const to = c.req.query("to") || "UTC";
  const time = c.req.query("time"); // ISO string or "now"

  try {
    const date = time && time !== "now" ? new Date(time) : new Date();
    if (isNaN(date.getTime())) return err("Invalid time", 400);

    const fromTz = Intl.DateTimeFormat(undefined, { timeZone: from }).format(date);
    const toTz = Intl.DateTimeFormat(undefined, { timeZone: to }).format(date);

    return json(c, {
      from: { timezone: from, time: fromTz },
      to: { timezone: to, time: toTz },
      timestamp: date.toISOString(),
    });
  } catch (e) {
    return err("Invalid timezone", 400);
  }
}

// Register all routes
export function registerGlobalPlatformRoutes(app: any): void {
  // Regions
  app.get("/api/global/regions", handleGetRegions);
  app.get("/api/global/optimal-region", handleGetOptimalRegion);

  // Localization
  app.get("/api/global/locale", handleGetLocaleConfig);
  app.get("/api/global/locales", handleListLocales);

  // Compliance
  app.get("/api/global/compliance", handleGetComplianceRules);

  // CDN
  app.get("/api/global/cdn/config", handleGetCDNConfig);
  app.post("/api/global/cdn/purge", handlePurgeCDNCache);

  // Traffic Management
  app.get("/api/global/traffic/policies", handleGetTrafficPolicies);
  app.patch("/api/global/traffic/policies/:id", handleUpdateTrafficPolicy);

  // Health
  app.get("/api/global/health", handleGlobalHealth);

  // Utilities
  app.get("/api/global/currency/convert", handleCurrencyConversion);
  app.get("/api/global/timezone/convert", handleTimezoneConversion);
}

export type { Region, LocalizationConfig, ComplianceRule, CDNConfig, TrafficPolicy };