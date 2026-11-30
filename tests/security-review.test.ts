import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { csvCell } from "@/lib/queries";
import { safeNextPath } from "@/lib/safe-redirect";
import { middleware } from "@/middleware";
import { makeUser, resetDb } from "./helpers";

// Regression tests for issues found in the RBAC security review.

describe("last active Super Admin guard under concurrency", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("rejects two concurrent transactions that each deactivate one of the last two Super Admins", async () => {
    const a = await makeUser("SUPER_ADMIN", "a@example.com");
    const b = await makeUser("SUPER_ADMIN", "b@example.com");

    let t1Checked!: () => void;
    let t2Checked!: () => void;
    const t1CheckedP = new Promise<void>((resolve) => (t1Checked = resolve));
    const t2CheckedP = new Promise<void>((resolve) => (t2Checked = resolve));

    // Deterministic interleaving of what happens at COMMIT when two requests race: both
    // rows are changed before either commits, and each runs the deferred check while the
    // other's change is still uncommitted. Before the fix both checks passed and both
    // transactions committed. With the fix, T2's check waits for T1 to finish, so T1 stops
    // waiting for it after a moment and commits; T2's check then sees T1's change.
    const t1 = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`UPDATE "User" SET "active" = false WHERE "id" = ${a.id}`;
        await tx.$executeRawUnsafe(`SET CONSTRAINTS "User_keep_one_super_admin" IMMEDIATE`);
        t1Checked();
        await Promise.race([t2CheckedP, new Promise((resolve) => setTimeout(resolve, 1500))]);
      },
      { timeout: 20_000 },
    );
    const t2 = prisma.$transaction(
      async (tx) => {
        await t1CheckedP;
        await tx.$executeRaw`UPDATE "User" SET "active" = false WHERE "id" = ${b.id}`;
        await tx.$executeRawUnsafe(`SET CONSTRAINTS "User_keep_one_super_admin" IMMEDIATE`);
        t2Checked();
      },
      { timeout: 20_000 },
    );
    const [r1, r2] = await Promise.allSettled([t1, t2]);

    expect(r1.status).toBe("fulfilled");
    expect(r2.status).toBe("rejected");
    expect(String((r2 as PromiseRejectedResult).reason)).toMatch(/MIG_LAST_SUPER_ADMIN/);
    const active = await prisma.user.count({ where: { active: true, role: { key: "SUPER_ADMIN" } } });
    expect(active).toBe(1);
  });
});

describe("CSV export cells", () => {
  it("neutralizes spreadsheet formulas in free text but keeps numbers and phone numbers", () => {
    expect(csvCell('=HYPERLINK("http://evil.example","x")')).toBe(`"'=HYPERLINK(""http://evil.example"",""x"")"`);
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(csvCell("-2+3+cmd|' /C calc'!A0")).toBe("'-2+3+cmd|' /C calc'!A0");
    expect(csvCell("\t=1+1")).toBe("'\t=1+1");
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("-12.50")).toBe("-12.50");
    expect(csvCell("+1 (416) 555-0100")).toBe("+1 (416) 555-0100");
    expect(csvCell("Helena, Okonkwo")).toBe('"Helena, Okonkwo"');
    expect(csvCell("plain")).toBe("plain");
  });
});

describe("post-login redirect target", () => {
  it("accepts same-origin paths", () => {
    for (const path of ["/", "/users", "/consultants?q=a%20b", "/consultants/abc/plans/new#x"]) {
      expect(safeNextPath(path)).toBe(path);
    }
  });

  it("rejects paths a browser resolves to another origin", () => {
    for (const path of [
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "evil.example",
      "",
      null,
      undefined,
    ]) {
      expect(safeNextPath(path)).toBe("/");
    }
  });

  it("middleware strips an unsafe ?next= from /login", async () => {
    const res = await middleware(new NextRequest("http://app.example.com/login?next=%2F%5Cevil.example&expired=1"));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location")!);
    expect(location.origin).toBe("http://app.example.com");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.has("next")).toBe(false);
    expect(location.searchParams.get("expired")).toBe("1");

    const ok = await middleware(new NextRequest("http://app.example.com/login?next=%2Fusers"));
    expect(ok.headers.get("x-middleware-next")).toBe("1");
  });
});
