import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { EXPIRED_LOGIN_PARAM, PATHNAME_HEADER, SESSION_COOKIE } from "@/lib/jwt";
import { safeNextPath } from "@/lib/safe-redirect";

function isPublic(pathname: string) {
  return (
    pathname === "/login" ||
    pathname === "/api/auth/login" ||
    pathname.startsWith("/api/cron/")
  );
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// CSRF defence in depth (cookies are already SameSite=Lax): a browser that sends an
// Origin header for a state-changing API call must be on this app's own host.
// Requests without Origin (server-to-server, curl) are left to the normal auth checks.
function isCrossOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  try {
    return new URL(origin).host.toLowerCase() !== host;
  } catch {
    return true;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico" ||
    pathname === "/icon" ||
    pathname.startsWith("/api/cron/")
  ) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/") && !SAFE_METHODS.has(request.method) && isCrossOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403, headers: { "cache-control": "no-store" } });
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  let valid = false;
  if (token && process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    try {
      await jwtVerify(token, new TextEncoder().encode(process.env.AUTH_SECRET), { algorithms: ["HS256"] });
      valid = true;
    } catch {
      valid = false;
    }
  }

  if (pathname === "/login") {
    // The login form navigates to ?next= after sign-in. Drop values that would leave the
    // site (e.g. "/\evil.com", which browsers read as "//evil.com"): open redirect.
    const next = request.nextUrl.searchParams.get("next");
    if (next !== null && safeNextPath(next) !== next) {
      const url = request.nextUrl.clone();
      url.searchParams.delete("next");
      return NextResponse.redirect(url);
    }
    // The server found the signed session stale (user deactivated or removed):
    // clear it and show the login page rather than bouncing back to "/".
    if (request.nextUrl.searchParams.has(EXPIRED_LOGIN_PARAM)) {
      const response = NextResponse.next();
      if (token) response.cookies.delete(SESSION_COOKIE);
      return response;
    }
    if (valid) return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }

  if (isPublic(pathname)) return NextResponse.next();

  if (!valid) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Sign in required" }, { status: 401, headers: { "cache-control": "no-store" } });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Keep the query too, so a signed-out visit to a filtered list returns to the same filters.
    const target = pathname + request.nextUrl.search;
    if (target !== "/") url.searchParams.set("next", safeNextPath(target));
    const response = NextResponse.redirect(url);
    if (token) response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  if (!pathname.startsWith("/api/")) {
    const headers = new Headers(request.headers);
    headers.set(PATHNAME_HEADER, pathname);
    return NextResponse.next({ request: { headers } });
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    // Every API path, even one ending in ".png": the static-file exclusion below must not
    // skip the cross-site check for a state-changing call such as DELETE /api/x/abc.png.
    "/api/:path*",
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
