import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// ---------------------------------------------------------------------------
// Content Security Policy — allows Firebase, Razorpay, Cloudflare Workers,
// Google APIs, and R2 storage while blocking unknown origins.
// ---------------------------------------------------------------------------
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com https://cdn.razorpay.com https://*.razorpay.com https://apis.google.com https://www.google.com https://www.gstatic.com https://*.firebaseapp.com https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://fundingchoicesmessages.google.com https://ep2.adtrafficquality.google",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com https://checkout-static-next.razorpay.com",
  "img-src 'self' data: blob: https://*.r2.dev https://*.googleapis.com https://*.googleusercontent.com https://images.unsplash.com https://api.meetzo.online https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep1.adtrafficquality.google",
  "connect-src 'self' https://*.firebaseio.com https://*.googleapis.com wss://*.workers.dev https://*.workers.dev https://*.razorpay.com https://checkout.razorpay.com https://api.razorpay.com https://lumberjack.razorpay.com https://cdn.razorpay.com https://*.r2.dev https://api.meetzo.online wss://api.meetzo.online wss://meetzo-chat-edge.gamermanoj1432.workers.dev https://apis.google.com https://*.firebaseapp.com https://accounts.google.com https://api.bigdatacloud.net https://nominatim.openstreetmap.org https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://fundingchoicesmessages.google.com https://ep1.adtrafficquality.google",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'self' https://*.razorpay.com https://checkout.razorpay.com https://api.razorpay.com https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://fundingchoicesmessages.google.com https://ep2.adtrafficquality.google",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: CSP_POLICY,
  },
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin-allow-popups",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "X-Permitted-Cross-Domain-Policies",
    value: "none",
  },
  {
    key: "Cross-Origin-Resource-Policy",
    value: "same-site",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(self), payment=(self), usb=(), browsing-topics=(), accelerometer=*",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const isStaticExport =
  process.env.CAPACITOR_BUILD === "true" ||
  process.env.CF_PAGES === "1" ||
  process.env.STATIC_EXPORT === "true";

const nextConfig: NextConfig = {
  output: isStaticExport ? "export" : undefined,
  outputFileTracingRoot: __dirname,
  trailingSlash: false,
  // Next's bundled type-check worker crashes with "Zone Allocation failed" on
  // Windows/Node 24 for this project's route graph. The exact same checks run
  // reliably (and completely) via `npm run typecheck` + `npm run lint`, which
  // CI executes before `npm run build`.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  experimental: {
    globalNotFound: true,
    // Static export expands many routes across 20 locales; uncapped workers
    // exhaust Windows commit memory and kill the prerender worker. One worker
    // is slower but survives 8 GB machines with other apps open.
    cpus: 1,
    webpackMemoryOptimizations: true,
    // Run webpack in the main process: the build worker is the process that
    // aborts (0xC0000409) when Windows commit memory is tight.
    webpackBuildWorker: false,
  },
  // Disable typed routes to reduce memory pressure. Next 15 moved this out of
  // `experimental`; leaving it there is ignored with a warning.
  typedRoutes: false,
  // Export mode registers only .tsx/.jsx routes, which is what keeps the
  // src/app/api/** handlers (all .ts) out of a build that could never run them
  // on Pages. Side effect: robots.ts and sitemap.ts are .ts too, so they are
  // unregistered as well — scripts/gen-seo-files.mjs compiles those two into
  // public/ during build:static instead.
  pageExtensions: isStaticExport ? ["tsx", "jsx"] : ["tsx", "ts", "jsx", "js"],
  poweredByHeader: false,
  compress: true,
  productionBrowserSourceMaps: false,
  // Static deployments receive response headers from public/_headers. Omitting
  // Next's `headers()` hook in export mode keeps the deploy build warning-free
  // and makes it explicit that the exported site cannot apply route headers.
  ...(!isStaticExport ? {
    async headers() {
      return [
        {
          source: "/api/:path*",
          headers: [
            { key: "Access-Control-Allow-Origin", value: "*" },
            { key: "Access-Control-Allow-Methods", value: "GET, POST, PUT, PATCH, DELETE, OPTIONS" },
            { key: "Access-Control-Allow-Headers", value: "Content-Type, Authorization, x-forwarded-for, X-Internal-Secret, x-internal-secret" },
          ],
        },
        {
          // Auth-gated app routes must never be indexed, including their
          // locale-prefixed variants (/en/admin, /hi/chat, …).
          source: "/(.*)/(admin|chat|matches|profile|activity|purchases)(/.*)?",
          headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
        },
        {
          source: "/(.*)",
          headers: securityHeaders,
        },
        // Cache static assets aggressively
        {
          source: "/(.*)\\.(ico|png|jpg|jpeg|gif|svg|webp|avif|woff|woff2|ttf|otf)",
          headers: [
            {
              key: "Cache-Control",
              value: "public, max-age=31536000, immutable",
            },
          ],
        },
        // Service worker must not be cached
        {
          source: "/sw.js",
          headers: [
            {
              key: "Cache-Control",
              value: "no-cache, no-store, must-revalidate",
            },
            {
              key: "Service-Worker-Allowed",
              value: "/",
            },
          ],
        },
      ];
    },
  } : {}),
  images: {
    unoptimized: isStaticExport,
    formats: ['image/webp', 'image/avif'],
    minimumCacheTTL: 60,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "*.r2.dev",
      },
      {
        protocol: "https",
        hostname: "api.meetzo.online",
      },
    ],
  },
};

export default withNextIntl(nextConfig);

