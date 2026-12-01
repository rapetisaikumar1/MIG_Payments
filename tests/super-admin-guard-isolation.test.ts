import { beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { makeUser, resetDb } from "./helpers";

// Regression test: the last-Super-Admin trigger must also hold for transactions that run
// under REPEATABLE READ / SERIALIZABLE, whose snapshot predates a concurrent commit.

const activeSuperAdmins = () => prisma.user.count({ where: { active: true, role: { key: "SUPER_ADMIN" } } });

describe("last active Super Admin guard with a stale snapshot", () => {
  beforeEach(async () => {
    await resetDb();
  });

  for (const isolationLevel of [
    Prisma.TransactionIsolationLevel.RepeatableRead,
    Prisma.TransactionIsolationLevel.Serializable,
  ]) {
    it(`rejects removing the other Super Admin after a concurrent removal (${isolationLevel})`, async () => {
      const a = await makeUser("SUPER_ADMIN", "a@example.com");
      const b = await makeUser("SUPER_ADMIN", "b@example.com");

      let snapshotTaken!: () => void;
      let otherCommitted!: () => void;
      const snapshotTakenP = new Promise<void>((resolve) => (snapshotTaken = resolve));
      const otherCommittedP = new Promise<void>((resolve) => (otherCommitted = resolve));

      const stale = prisma.$transaction(
        async (tx) => {
          // The first statement fixes the snapshot: both Super Admins are active in it.
          await tx.$queryRaw`SELECT count(*) FROM "User"`;
          snapshotTaken();
          await otherCommittedP;
          await tx.$executeRaw`UPDATE "User" SET "active" = false WHERE "id" = ${b.id}`;
        },
        { isolationLevel, timeout: 20_000 },
      );
      await snapshotTakenP;
      await prisma.user.update({ where: { id: a.id }, data: { active: false } });
      otherCommitted();

      const [result] = await Promise.allSettled([stale]);
      expect(result.status).toBe("rejected");
      expect(String((result as PromiseRejectedResult).reason)).toMatch(/could not serialize|write conflict|MIG_LAST_SUPER_ADMIN/);
      expect(await activeSuperAdmins()).toBe(1);
    });
  }

  it("still lets a REPEATABLE READ transaction deactivate a Super Admin when another stays", async () => {
    await makeUser("SUPER_ADMIN", "a@example.com");
    const b = await makeUser("SUPER_ADMIN", "b@example.com");
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`UPDATE "User" SET "active" = false WHERE "id" = ${b.id}`;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    expect(await activeSuperAdmins()).toBe(1);
  });
});
