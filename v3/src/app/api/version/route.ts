import { NextResponse } from "next/server";

export function GET() {
  const buildSha = process.env.VERCEL_GIT_COMMIT_SHA?.trim()
    || process.env.NEXT_PUBLIC_BUILD_SHA?.trim()
    || process.env.BUILD_SHA?.trim()
    || "unknown";
  return NextResponse.json(
    {
      appVersion: process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown",
      buildSha,
      deploymentId: process.env.VERCEL_DEPLOYMENT_ID ?? null,
      buildDate: process.env.NEXT_PUBLIC_BUILD_DATE ?? "unknown",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
