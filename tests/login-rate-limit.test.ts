import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { clientAddress } from "@/lib/auth-rate";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { makeUser, resetDb, TEST_PASSWORD } from "./helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));

async function login(email: string, password: string, ip?: string) {
  const res = await loginRoute(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", ...(ip ? { "x-forwarded-for": `${ip}, 10.0.0.1` } : {}) },
      body: JSON.stringify({ email, password }),
    }),
  );
  return { status: res.status, error: ((await res.json()) as { error?: string }).error };
}

const checked = (results: { error?: string }[]) => results.filter((r) => r.error === "Email or password is incorrect").length;

beforeEach(async () => {
  await resetDb();
});

describe("login rate limiting: per client and account", () => {
  it("counts parallel attempts before checking the password (no burst past the limit)", async () => {
    await makeUser("VIEWER", "burst@example.com");
    const results = await Promise.all(Array.from({ length: 20 }, () => login("burst@example.com", "Wrong-pass-1", "203.0.113.1")));
    expect(checked(results)).toBe(8);
    expect(results.filter((r) => r.error?.startsWith("Too many sign-in attempts")).length).toBe(12);
  });

  it("does not let failures from another address lock the account owner out", async () => {
    await makeUser("SUPER_ADMIN", "owner@example.com");
    for (let i = 0; i < 9; i += 1) await login("owner@example.com", "Wrong-pass-1", "203.0.113.66");
    expect((await login("owner@example.com", TEST_PASSWORD, "203.0.113.66")).error).toMatch(/Too many/);
    expect((await login("owner@example.com", TEST_PASSWORD, "198.51.100.7")).status).toBe(200);
  });

  it("caps one address spraying many accounts, and a success does not count against it", async () => {
    await makeUser("VIEWER", "mine@example.com");
    expect((await login("mine@example.com", TEST_PASSWORD, "203.0.113.9")).status).toBe(200);
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) => login(`spray${i % 8}@example.com`, "Wrong-pass-1", "203.0.113.9")),
    );
    expect(checked(results)).toBe(30);
    expect((await login("fresh@example.com", "Wrong-pass-1", "203.0.113.9")).error).toMatch(/Too many/);
    expect((await login("fresh@example.com", "Wrong-pass-1", "203.0.113.10")).error).toBe("Email or password is incorrect");
  });

  it("bounds guessing of one account spread over many addresses", async () => {
    await makeUser("VIEWER", "target@example.com");
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => login("target@example.com", "Wrong-pass-1", `198.51.100.${i}`)),
    );
    expect(checked(results)).toBe(50);
    expect((await login("target@example.com", TEST_PASSWORD, "192.0.2.200")).error).toMatch(/Too many/);
  });

  it("reads the client address from the platform headers", () => {
    const req = (headers: Record<string, string>) => new Request("http://x/", { headers });
    expect(clientAddress(req({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8" }))).toBe("1.2.3.4");
    expect(clientAddress(req({ "x-forwarded-for": " 5.6.7.8 , 10.0.0.1" }))).toBe("5.6.7.8");
    expect(clientAddress(req({}))).toBe("unknown");
  });

  it("answers malformed or oversized sign-in bodies with 400, not 500, and counts nothing", async () => {
    const send = async (body: string) =>
      (await loginRoute(new Request("http://localhost/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body }))).status;
    expect(await send("null")).toBe(400);
    expect(await send(JSON.stringify({ email: { $ne: 1 }, password: ["x"] }))).toBe(400);
    expect(await send(JSON.stringify({ email: "a@example.com", password: 12345678901 }))).toBe(400);
    expect(await send(JSON.stringify({ email: `${"a".repeat(5000)}@example.com`, password: "Wrong-pass-1" }))).toBe(400);
    expect(await send(JSON.stringify({ email: "a@example.com", password: "x".repeat(100_000) }))).toBe(400);
    expect(await prisma.loginAttempt.count()).toBe(0);
  });

  it("stores no password material in the counters", async () => {
    await login("nobody@example.com", "Secret-guess-123", "203.0.113.5");
    const keys = (await prisma.loginAttempt.findMany()).map((row) => row.key).join(" ");
    expect(keys).not.toMatch(/Secret-guess/);
  });
});
