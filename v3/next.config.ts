import type { NextConfig } from "next";

const appVersion = process.env.npm_package_version ?? "0.1.0";
const buildSha =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.BUILD_SHA ||
  process.env.GITHUB_SHA ||
  "development";
const buildDate = process.env.BUILD_DATE ?? new Date().toISOString();
const configuredSupabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://example.supabase.co");
const localSupabaseConnections = process.env.NEXT_PUBLIC_APP_ENV !== "production"
  && ["localhost", "127.0.0.1"].includes(configuredSupabase.hostname)
  ? ` ${configuredSupabase.origin} ${configuredSupabase.origin.replace(/^http/, "ws")}`
  : "";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob: https:",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co${localSupabaseConnections}${process.env.NODE_ENV === "development" ? " ws://127.0.0.1:* ws://localhost:*" : ""}`,
  "frame-src 'self' https://meet.jit.si https://www.google.com https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // CI may run the standalone typecheck first, then skip Next's duplicate worker
  // on memory-constrained hosts. Production builds check types by default.
  typescript: { ignoreBuildErrors: process.env.NEXT_SKIP_DUPLICATE_TYPECHECK === "1" },
  images: { formats: ["image/avif", "image/webp"], minimumCacheTTL: 2_592_000 },
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    typedEnv: true,
    ...(process.env.NEXT_CONSTRAINED_BUILD === "1" ? { cpus: 1, webpackBuildWorker: false } : {}),
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_BUILD_SHA: buildSha,
    NEXT_PUBLIC_BUILD_DATE: buildDate,
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        source: "/dar-al-hadith/:asset*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
