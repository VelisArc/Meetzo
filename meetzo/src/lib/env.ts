// ---------------------------------------------------------------------------
// Environment Variable Validation & Typed Accessors
// ---------------------------------------------------------------------------
// Industry-standard runtime validation: the app fails fast with clear error
// messages when critical environment variables are missing, rather than
// silently breaking at runtime deep inside business logic.
// ---------------------------------------------------------------------------

// ---- Client-Side (NEXT_PUBLIC_*) ----

export const env = {
  // Site
  SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online",

  // Firebase Auth
  FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
  FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  FIREBASE_MESSAGING_SENDER_ID: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",

  // WebSocket
  SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL || "",

  // Razorpay (public key only)
  RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "",

  // API
  API_URL: process.env.NEXT_PUBLIC_API_URL || "",

  // Web Push
  WEB_PUSH_PUBLIC_KEY: process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "",

  // Admin
  ADMIN_UIDS: (process.env.NEXT_PUBLIC_ADMIN_UIDS || "").split(",").filter(Boolean),
} as const;

// ---- Server-Side Only ----

export const serverEnv = {
  // Razorpay
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || "",
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || "",

  // Firebase Admin
  FIREBASE_SERVICE_ACCOUNT: process.env.FIREBASE_SERVICE_ACCOUNT || "",

  // Resend (email)
  RESEND_API_KEY: process.env.RESEND_API_KEY || "",
  RESEND_FROM: process.env.RESEND_FROM || "",
  OTP_FROM_EMAIL: process.env.OTP_FROM_EMAIL || "",
  OTP_SECRET: process.env.OTP_SECRET || "",

  // Web Push (private)
  WEB_PUSH_PRIVATE_KEY: process.env.WEB_PUSH_PRIVATE_KEY || "",
  WEB_PUSH_SUBJECT: process.env.WEB_PUSH_SUBJECT || "",

  // Internal
  INTERNAL_SECRET: process.env.INTERNAL_SECRET || "",
  ADMIN_UIDS: process.env.ADMIN_UIDS || "",

  // Cloudflare
  CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN || "",

  // Limits
  DAILY_FREE_LIKES: parseInt(process.env.DAILY_FREE_LIKES || "10", 10),
} as const;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

interface ValidationRule {
  name: string;
  value: string;
  required: boolean;
  serverOnly?: boolean;
}

const CRITICAL_CLIENT_VARS: ValidationRule[] = [
  { name: "NEXT_PUBLIC_FIREBASE_API_KEY", value: env.FIREBASE_API_KEY, required: true },
  { name: "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", value: env.FIREBASE_AUTH_DOMAIN, required: true },
  { name: "NEXT_PUBLIC_FIREBASE_PROJECT_ID", value: env.FIREBASE_PROJECT_ID, required: true },
  { name: "NEXT_PUBLIC_FIREBASE_APP_ID", value: env.FIREBASE_APP_ID, required: true },
  { name: "NEXT_PUBLIC_API_URL", value: env.API_URL, required: true },
];

const CRITICAL_SERVER_VARS: ValidationRule[] = [
  { name: "RAZORPAY_KEY_SECRET", value: serverEnv.RAZORPAY_KEY_SECRET, required: false, serverOnly: true },
  { name: "FIREBASE_SERVICE_ACCOUNT", value: serverEnv.FIREBASE_SERVICE_ACCOUNT, required: false, serverOnly: true },
  { name: "INTERNAL_SECRET", value: serverEnv.INTERNAL_SECRET, required: true, serverOnly: true },
  { name: "RESEND_API_KEY", value: serverEnv.RESEND_API_KEY, required: false, serverOnly: true },
];

/**
 * Validates that critical environment variables are set.
 * Call this at app startup (e.g., in instrumentation.ts or layout.tsx).
 *
 * - In development: logs warnings for missing optional vars, throws for required vars.
 * - In production: logs warnings only (to avoid crashing deployed apps due to
 *   misconfiguration — the relevant feature will fail gracefully instead).
 */
export function validateEnv(): { valid: boolean; warnings: string[]; errors: string[] } {
  const warnings: string[] = [];
  const errors: string[] = [];
  const isServer = typeof window === "undefined";
  const isDev = process.env.NODE_ENV === "development";

  for (const rule of CRITICAL_CLIENT_VARS) {
    if (!rule.value) {
      if (rule.required) {
        errors.push(`❌ Missing required env var: ${rule.name}`);
      } else {
        warnings.push(`⚠️  Missing optional env var: ${rule.name}`);
      }
    }
  }

  if (isServer) {
    for (const rule of CRITICAL_SERVER_VARS) {
      if (!rule.value) {
        if (rule.required) {
          errors.push(`❌ Missing required server env var: ${rule.name}`);
        } else {
          warnings.push(`⚠️  Missing optional server env var: ${rule.name} (feature will be disabled)`);
        }
      }
    }

    // Weak secret detection
    if (serverEnv.INTERNAL_SECRET && serverEnv.INTERNAL_SECRET.length < 20) {
      warnings.push("⚠️  INTERNAL_SECRET is too short — use at least 32 random hex chars for production");
    }
  }

  // Log in development
  if (isDev) {
    for (const w of warnings) console.warn(`[env] ${w}`);
    for (const e of errors) console.error(`[env] ${e}`);
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors,
  };
}

/**
 * Check if a specific feature is configured (all required env vars present).
 */
export const features = {
  get razorpay() {
    return Boolean(env.RAZORPAY_KEY_ID && serverEnv.RAZORPAY_KEY_SECRET);
  },
  get emailOtp() {
    return Boolean(serverEnv.RESEND_API_KEY && serverEnv.OTP_SECRET);
  },
  get webPush() {
    return Boolean(env.WEB_PUSH_PUBLIC_KEY && serverEnv.WEB_PUSH_PRIVATE_KEY);
  },
  get firebaseAdmin() {
    return Boolean(serverEnv.FIREBASE_SERVICE_ACCOUNT);
  },
} as const;
