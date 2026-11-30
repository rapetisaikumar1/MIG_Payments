import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "mig_session";

// Where server-side checks send a signed cookie that no longer maps to an active user.
// Middleware clears the cookie on this URL instead of bouncing back to "/" (redirect loop).
export const EXPIRED_LOGIN_PARAM = "expired";
export const EXPIRED_LOGIN_PATH = `/login?${EXPIRED_LOGIN_PARAM}=1`;

// Request header the middleware sets to the page path, so server components (the (app)
// layout) know which page is rendering. Always overwritten, so clients cannot spoof it.
export const PATHNAME_HEADER = "x-mig-pathname";

// The token only identifies the user and the session version it was issued for. Name,
// role and permissions are loaded from the database on every request, so changes apply
// immediately. Bumping "User"."sessionVersion" revokes every token issued before.
export type SessionPayload = {
  id: string;
  sessionVersion: number;
};

export function authSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET must be set to a string of at least 16 characters");
  }
  return new TextEncoder().encode(secret);
}

export function sessionMaxAgeSeconds(): number {
  const hours = Number(process.env.SESSION_HOURS || "12");
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 12;
  return Math.round(safeHours * 60 * 60);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ sv: payload.sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.id)
    .setIssuedAt()
    .setExpirationTime(`${sessionMaxAgeSeconds()}s`)
    .sign(authSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, authSecretKey(), { algorithms: ["HS256"] });
    const id = payload.sub;
    if (typeof id !== "string" || !id) return null;
    // Tokens issued before session versions existed have no "sv": treat them as version 0.
    const sv = payload.sv === undefined ? 0 : payload.sv;
    if (typeof sv !== "number" || !Number.isInteger(sv)) return null;
    return { id, sessionVersion: sv };
  } catch {
    return null;
  }
}
