import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { changeOwnPassword } from "@/lib/services/users";
import { makeUser, resetDb, TEST_PASSWORD } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

async function attempt(user: Awaited<ReturnType<typeof makeUser>>, currentPassword: string) {
  try {
    await changeOwnPassword(user, { currentPassword, newPassword: "Brandnew1234" });
    return "ok";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("self-service password change rate limit", () => {
  // Regression: the limit was checked before any failure was recorded, so a parallel burst
  // of guesses (13 of 30 in testing) had the current password checked.
  it("counts parallel guesses before checking the current password", async () => {
    const user = await makeUser("VIEWER", "burst-change@example.com");
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => attempt(user, `Wrong${i}pass123`)));
    expect(results.filter((r) => r === "Your current password is incorrect")).toHaveLength(8);
    expect(results.filter((r) => r.startsWith("Too many sign-in attempts"))).toHaveLength(12);
    // Locked out: even the right password is refused now.
    expect(await attempt(user, TEST_PASSWORD)).toMatch(/^Too many sign-in attempts/);
  });

  it("forgets earlier failures after a successful change", async () => {
    const user = await makeUser("VIEWER", "recover-change@example.com");
    for (let i = 0; i < 7; i += 1) expect(await attempt(user, `Wrong${i}pass123`)).toBe("Your current password is incorrect");
    expect(await attempt(user, TEST_PASSWORD)).toBe("ok");
    expect(await prisma.loginAttempt.count({ where: { key: `password-change:${user.id}` } })).toBe(0);
  });
});
