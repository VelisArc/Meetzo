import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "export",
  outputFileTracingRoot: __dirname,
  trailingSlash: true,
  typescript: { ignoreBuildErrors: true },
  experimental: {
    // Static export pre-renders 20 locales × every page (200+ routes). On an
    // 8 GB Windows machine unlimited build workers exhaust commit memory and
    // the worker dies with a native OOM. Capping concurrency keeps `npm run
    // build` reproducible on developer laptops and CI.
    cpus: 1,
    webpackBuildWorker: false,
    webpackMemoryOptimizations: true,
  },
  poweredByHeader: false,
  compress: true,
  productionBrowserSourceMaps: false,
  webpack(config, { dev }) {
    // A cached PostCSS result can outlive changes to Tailwind's scanned sources.
    // Compile fresh CSS for each export that will be bundled in the APK.
    if (!dev) config.cache = false;
    config.resolve.alias = {
      ...config.resolve.alias,
      "react-native$": "react-native-web",
    };
    return config;
  },
  images: {
    unoptimized: true,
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

