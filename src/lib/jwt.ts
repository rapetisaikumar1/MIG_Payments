import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@prisma/client";

export const SESSION_COOKIE = "mig_session";

export type SessionPayload = {
  id: string;
  email: string;
  name: string;
  role: Role;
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
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.id)
    .setIssuedAt()
    .setExpirationTime(`${sessionMaxAgeSeconds()}s`)
    .sign(authSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, authSecretKey());
    const id = payload.sub;
    const email = payload.email;
    const name = payload.name;
    const role = payload.role;
    if (
      typeof id !== "string" ||
      typeof email !== "string" ||
      typeof name !== "string" ||
      (role !== "ADMIN" &&
        role !== "ACCOUNTS_MANAGER" &&
        role !== "ACCOUNTS_STAFF" &&
        role !== "VIEWER")
    ) {
      return null;
    }
    return { id, email, name, role };
  } catch {
    return null;
  }
}
