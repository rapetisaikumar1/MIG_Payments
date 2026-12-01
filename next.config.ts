import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

// The browser uploads proofs straight to Supabase Storage signed URLs and may be
// redirected there to view large proofs, so its origin must be allowed by the CSP.
function supabaseOrigin(): string {
  const raw = process.env.SUPABASE_URL?.trim();
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

function contentSecurityPolicy(): string {
  const supabase = supabaseOrigin();
  const extra = supabase ? ` ${supabase}` : "";
  return [
    "default-src 'self'",
    // 'unsafe-inline' is needed for the inline scripts Next.js uses to bootstrap pages.
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${extra}`,
    "font-src 'self' data:",
    `connect-src 'self'${extra}`,
    // Proof PDFs render in an iframe from /api/proofs; local previews use blob: URLs.
    `frame-src 'self' blob:${extra}`,
    // Not 'none': Chrome's built-in PDF viewer is a plugin and is blocked by
    // object-src 'none' when it renders the /api/proofs PDF or a blob: preview.
    "object-src 'self' blob:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}

function securityHeaders() {
  const headers = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // SAMEORIGIN, not DENY: the app frames its own /api/proofs responses.
    { key: "X-Frame-Options", value: "SAMEORIGIN" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    // Internal tool: keep every page (including /login) out of search engines.
    { key: "X-Robots-Tag", value: "noindex, nofollow" },
  ];
  if (isProduction) {
    headers.push(
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      // Production only: dev mode needs 'unsafe-eval' for React Refresh.
      { key: "Content-Security-Policy", value: contentSecurityPolicy() },
    );
  }
  return headers;
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@googleapis/sheets", "@googleapis/drive", "exceljs", "bcryptjs"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders() },
      // API responses hold account and payment data: never store them in a browser or proxy cache.
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
