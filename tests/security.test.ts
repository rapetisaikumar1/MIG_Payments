import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { signSessionToken } from "@/lib/jwt";
import { handleError } from "@/lib/http";
import { authenticate } from "@/lib/services/users";
import { requirePageUser } from "@/lib/session";
import { middleware } from "@/middleware";
import { timingSafeEqualStrings } from "@/app/api/cron/authorize";
import { GET as cronSyncGet, POST as cronSyncPost } from "@/app/api/cron/sync/route";
import { GET as cronBackupGet, POST as cronBackupPost } from "@/app/api/cron/backup/route";
import { processQueue, runBackup, runFullSync } from "@/lib/google/sync";
import { makeUser, resetDb, setToken, signInAs } from "./helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => {
      const value = (globalThis as { __migToken?: string }).__migToken;
      return value ? { name: "mig_session", value } : undefined;
    },
    set: () => {},
    delete: () => {},
  }),
}));

vi.mock("@/lib/google/sync", () => ({
  processQueue: vi.fn(async () => {}),
  runFullSync: vi.fn(async () => ({ status: "ok" })),
  runBackup: vi.fn(async () => ({ status: "ok" })),
}));

describe("cron routes", () => {
  const original = process.env.CRON_SECRET;
  afterEach(() => {
    process.env.CRON_SECRET = original;
    vi.clearAllMocks();
  });

  const routes = [
    ["sync GET", cronSyncGet],
    ["sync POST", cronSyncPost],
    ["backup GET", cronBackupGet],
    ["backup POST", cronBackupPost],
  ] as const;

  for (const [label, handler] of routes) {
    it(`${label}: 503 when CRON_SECRET is unset`, async () => {
      delete process.env.CRON_SECRET;
      const res = await handler(new Request("http://localhost/api/cron/x", { headers: { authorization: "Bearer x" } }));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "CRON_SECRET is not configured" });
    });

    it(`${label}: 401 on a wrong or missing secret`, async () => {
      process.env.CRON_SECRET = "cron-secret-value";
      for (const headers of [{ authorization: "Bearer wrong" }, {} as Record<string, string>]) {
        const res = await handler(new Request("http://localhost/api/cron/x", { headers }));
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "Unauthorized" });
      }
      expect(runFullSync).not.toHaveBeenCalled();
      expect(runBackup).not.toHaveBeenCalled();
    });

    it(`${label}: runs with the right secret`, async () => {
      process.env.CRON_SECRET = "cron-secret-value";
      const res = await handler(
        new Request("http://localhost/api/cron/x", { headers: { authorization: "Bearer cron-secret-value" } }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok" });
    });
  }

  it("sync still processes the queue before the full sync", async () => {
    process.env.CRON_SECRET = "cron-secret-value";
    await cronSyncGet(new Request("http://localhost/api/cron/sync", { headers: { authorization: "Bearer cron-secret-value" } }));
    expect(processQueue).toHaveBeenCalledTimes(1);
    expect(runFullSync).toHaveBeenCalledTimes(1);
  });

  it("timing-safe compare handles equal, different and different-length strings", () => {
    expect(timingSafeEqualStrings("Bearer abc", "Bearer abc")).toBe(true);
    expect(timingSafeEqualStrings("Bearer abc", "Bearer abd")).toBe(false);
    expect(timingSafeEqualStrings("Bearer abc", "Bearer abcdef")).toBe(false);
    expect(timingSafeEqualStrings("", "Bearer abc")).toBe(false);
  });
});

describe("handleError", () => {
  it("maps a malformed JSON body to 400", async () => {
    const request = new Request("http://localhost/api/x", { method: "POST", body: "{not json" });
    const error = await request.json().catch((e: unknown) => e);
    const res = handleError(error);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Check the form and try again" });
  });

  it("keeps other errors as 500", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = handleError(new Error("boom"));
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something went wrong. Try again." });
  });
});

describe("middleware", () => {
  function req(url: string, init: { method?: string; headers?: Record<string, string>; token?: string } = {}) {
    const headers = new Headers(init.headers);
    if (init.token) headers.set("cookie", `mig_session=${init.token}`);
    return new NextRequest(url, { method: init.method ?? "GET", headers });
  }
  const fakeUser = { id: "u1", sessionVersion: 0 };

  it("blocks cross-origin state-changing API calls", async () => {
    const res = await middleware(
      req("http://app.example.com/api/consultants", {
        method: "POST",
        headers: { host: "app.example.com", origin: "https://evil.example" },
      }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toHaveProperty("error");
  });

  it("checks Origin against x-forwarded-host when present", async () => {
    const blocked = await middleware(
      req("http://internal/api/auth/login", {
        method: "POST",
        headers: { host: "internal", "x-forwarded-host": "app.example.com", origin: "https://internal" },
      }),
    );
    expect(blocked.status).toBe(403);
    const allowed = await middleware(
      req("http://internal/api/auth/login", {
        method: "POST",
        headers: { host: "internal", "x-forwarded-host": "app.example.com", origin: "https://app.example.com" },
      }),
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-middleware-next")).toBe("1");
  });

  it("lets same-origin, origin-less, safe-method and cron requests through", async () => {
    const token = await signSessionToken(fakeUser);
    const sameOrigin = await middleware(
      req("http://app.example.com/api/consultants", {
        method: "POST",
        token,
        headers: { host: "app.example.com", origin: "http://app.example.com" },
      }),
    );
    expect(sameOrigin.headers.get("x-middleware-next")).toBe("1");
    const noOrigin = await middleware(
      req("http://app.example.com/api/consultants", { method: "POST", token, headers: { host: "app.example.com" } }),
    );
    expect(noOrigin.headers.get("x-middleware-next")).toBe("1");
    const get = await middleware(
      req("http://app.example.com/api/consultants", {
        token,
        headers: { host: "app.example.com", origin: "https://evil.example" },
      }),
    );
    expect(get.headers.get("x-middleware-next")).toBe("1");
    const cron = await middleware(
      req("http://app.example.com/api/cron/sync", {
        method: "POST",
        headers: { host: "app.example.com", origin: "https://evil.example" },
      }),
    );
    expect(cron.headers.get("x-middleware-next")).toBe("1");
  });

  it("passes the page path to server components and overwrites a spoofed value", async () => {
    const token = await signSessionToken(fakeUser);
    const res = await middleware(
      req("http://localhost/consultants/abc", { token, headers: { "x-mig-pathname": "/account/password" } }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("x-middleware-request-x-mig-pathname")).toBe("/consultants/abc");
    const api = await middleware(req("http://localhost/api/consultants", { token }));
    expect(api.headers.get("x-middleware-request-x-mig-pathname")).toBeNull();
  });

  it("still sends a signed-in user away from /login", async () => {
    const token = await signSessionToken(fakeUser);
    const res = await middleware(req("http://localhost/login", { token }));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/");
  });

  it("serves /login?expired=1 and clears the cookie instead of redirecting", async () => {
    const token = await signSessionToken(fakeUser);
    const res = await middleware(req("http://localhost/login?expired=1", { token }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("set-cookie")).toMatch(/mig_session=;/);
  });
});

describe("server-side session checks", () => {
  beforeEach(async () => {
    await resetDb();
    setToken(undefined);
  });

  it("requirePageUser sends a deactivated user to /login?expired=1", async () => {
    const user = await makeUser("SUPER_ADMIN", "gone@example.com", { active: false });
    await signInAs(user);
    const error = (await requirePageUser().catch((e: unknown) => e)) as { digest?: string };
    expect(error.digest).toContain("/login?expired=1");
  });

  it("requirePageUser returns an active user", async () => {
    const user = await makeUser("SUPER_ADMIN", "here@example.com");
    await signInAs(user);
    await expect(requirePageUser()).resolves.toMatchObject({ id: user.id, email: "here@example.com" });
  });

  it("authenticate returns null for missing and inactive users, after a bcrypt compare", async () => {
    await makeUser("SUPER_ADMIN", "inactive@example.com", { active: false });
    await makeUser("SUPER_ADMIN", "active@example.com");
    const compare = vi.spyOn(bcrypt, "compare");
    expect(await authenticate("nobody@example.com", "Testpass123")).toBeNull();
    expect(await authenticate("inactive@example.com", "Testpass123")).toBeNull();
    expect(compare).toHaveBeenCalledTimes(2);
    compare.mockRestore();
    expect(await authenticate("active@example.com", "wrong")).toBeNull();
    expect(await authenticate("Active@Example.com ", "Testpass123")).toMatchObject({ email: "active@example.com" });
  });
});
