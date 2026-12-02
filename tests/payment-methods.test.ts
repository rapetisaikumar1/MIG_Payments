import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  createPaymentMethod,
  deletePaymentMethod,
  listActivePaymentMethodNames,
  listPaymentMethods,
  movePaymentMethod,
  updatePaymentMethod,
} from "@/lib/services/payment-methods";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { GET as listRoute, POST as createRoute } from "@/app/api/payment-methods/route";
import { DELETE as deleteRoute, PATCH as patchRoute } from "@/app/api/payment-methods/[id]/route";
import { POST as moveRoute } from "@/app/api/payment-methods/[id]/move/route";
import {
  asActor,
  DEFAULT_PAYMENT_METHODS,
  jsonRequest,
  makeRole,
  makeUser,
  params,
  resetDb,
  setToken,
  signInAs,
} from "./helpers";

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

beforeEach(async () => {
  await resetDb();
  setToken(undefined);
});

const DEFAULT_NAMES = DEFAULT_PAYMENT_METHODS.map((method) => method.name);

async function superAdmin(email = "pm-super@example.com") {
  return asActor(await makeUser("SUPER_ADMIN", email));
}

/** A plan with `count` monthly instalments of $100, for recording payments against. */
async function planWith(actor: ReturnType<typeof asActor>, count = 3) {
  const consultant = await createConsultant(actor, { name: "Method Person", currency: "CAD" });
  return createPlan(actor, consultant.id, {
    label: "Method placement",
    instalments: Array.from({ length: count }, (_, index) => ({
      dueDate: `2026-0${index + 1}-01`,
      amountCents: 10_000,
    })),
  });
}

describe("migration", () => {
  it("inserts the previous fixed list, active and in order", async () => {
    const rows = await prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } });
    expect(rows.map((row) => row.name)).toEqual(DEFAULT_NAMES);
    expect(rows.every((row) => row.active)).toBe(true);
    expect(await listActivePaymentMethodNames()).toEqual(DEFAULT_NAMES);
  });

  it("locks the Data API roles out and keeps names unique regardless of case", async () => {
    const [rls] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'PaymentMethod'`;
    expect(rls.relrowsecurity).toBe(true);
    const anon = await prisma.$queryRaw<{ exists: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AS "exists"`;
    if (anon[0].exists) {
      const [grant] = await prisma.$queryRaw<{ can: boolean }[]>`SELECT has_table_privilege('anon', '"PaymentMethod"', 'SELECT') AS "can"`;
      expect(grant.can).toBe(false);
    }
    // Database guards behind the service checks (unique lower(name), non-blank name).
    await expect(prisma.paymentMethod.create({ data: { name: "eft" } })).rejects.toThrow();
    await expect(prisma.paymentMethod.create({ data: { name: "   " } })).rejects.toThrow();
    expect(await prisma.paymentMethod.count()).toBe(DEFAULT_NAMES.length);
  });
});

describe("managing payment methods", () => {
  it("lists every method with usage, adds at the end, renames, turns off and on, with audit rows", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 2);
    await recordPayment(admin, plan.instalments[0].id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "EFT" });
    await recordPayment(admin, plan.instalments[1].id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "EFT" });

    const listed = await listPaymentMethods(admin);
    expect(listed.map((method) => method.name)).toEqual(DEFAULT_NAMES);
    expect(listed.find((method) => method.name === "EFT")).toMatchObject({ id: "pm_eft", active: true, usageCount: 2 });
    expect(listed.find((method) => method.name === "Wire")?.usageCount).toBe(0);

    const created = await createPaymentMethod(admin, { name: "  PayPal  " });
    expect(created).toMatchObject({ name: "PayPal", active: true, usageCount: 0 });
    expect(created.sortOrder).toBeGreaterThan(Math.max(...listed.map((method) => method.sortOrder)));
    expect(await listActivePaymentMethodNames()).toEqual([...DEFAULT_NAMES, "PayPal"]);

    const renamed = await updatePaymentMethod(admin, created.id, { name: "PayPal transfer" });
    expect(renamed).toMatchObject({ id: created.id, name: "PayPal transfer", active: true });

    const off = await updatePaymentMethod(admin, created.id, { active: false });
    expect(off.active).toBe(false);
    expect(await listActivePaymentMethodNames()).not.toContain("PayPal transfer");
    expect((await listPaymentMethods(admin)).find((method) => method.id === created.id)?.active).toBe(false);
    expect((await updatePaymentMethod(admin, created.id, { active: true })).active).toBe(true);

    const audit = await prisma.auditLog.findMany({ where: { entityType: "PaymentMethod", entityId: created.id } });
    expect(audit.map((row) => row.action).sort()).toEqual(["CREATE", "UPDATE", "UPDATE", "UPDATE"]);
    const bySummary = (summary: string) => audit.find((row) => row.summary === summary);
    expect(bySummary("Added payment method PayPal")).toMatchObject({ action: "CREATE", actorId: admin.id });
    const rename = bySummary("Updated payment method PayPal: renamed to PayPal transfer");
    expect(rename?.before).toMatchObject({ name: "PayPal" });
    expect(rename?.after).toMatchObject({ name: "PayPal transfer" });
    expect(bySummary("Updated payment method PayPal transfer: turned off")?.after).toMatchObject({ active: false });
    expect(bySummary("Updated payment method PayPal transfer: turned on")?.after).toMatchObject({ active: true });
  });

  it("rejects duplicate names regardless of case, and blank or long names", async () => {
    const admin = await superAdmin();
    await expect(createPaymentMethod(admin, { name: "eft" })).rejects.toThrow("A payment method with that name already exists");
    await expect(createPaymentMethod(admin, { name: " Wire " })).rejects.toBeInstanceOf(ValidationError);
    await expect(createPaymentMethod(admin, { name: "   " })).rejects.toThrow();
    await expect(createPaymentMethod(admin, { name: "x".repeat(41) })).rejects.toThrow();
    await expect(updatePaymentMethod(admin, "pm_cash", { name: "CHEQUE" })).rejects.toThrow(
      "A payment method with that name already exists",
    );
    // Changing only the case of its own name is fine.
    expect((await updatePaymentMethod(admin, "pm_eft", { name: "Eft" })).name).toBe("Eft");
    await expect(updatePaymentMethod(admin, "pm_eft", {})).rejects.toThrow();
    await expect(updatePaymentMethod(admin, "missing", { active: false })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("moves methods up and down, and does nothing at either end", async () => {
    const admin = await superAdmin();
    await movePaymentMethod(admin, "pm_cash", "up");
    expect(await listActivePaymentMethodNames()).toEqual(["EFT", "Wire", "Cheque", "Bank transfer", "Cash", "Interac", "Other"]);
    await movePaymentMethod(admin, "pm_eft", "down");
    expect(await listActivePaymentMethodNames()).toEqual(["Wire", "EFT", "Cheque", "Bank transfer", "Cash", "Interac", "Other"]);
    await movePaymentMethod(admin, "pm_wire", "up");
    await movePaymentMethod(admin, "pm_other", "down");
    expect(await listActivePaymentMethodNames()).toEqual(["Wire", "EFT", "Cheque", "Bank transfer", "Cash", "Interac", "Other"]);

    // Inactive methods keep their place in the full list and can be moved too.
    await updatePaymentMethod(admin, "pm_cheque", { active: false });
    await movePaymentMethod(admin, "pm_cheque", "up");
    expect((await listPaymentMethods(admin)).map((method) => method.name)).toEqual([
      "Wire",
      "Cheque",
      "EFT",
      "Bank transfer",
      "Cash",
      "Interac",
      "Other",
    ]);
    // Equal sort values (ordered by name) still swap, and the list is renumbered.
    await prisma.paymentMethod.updateMany({ data: { sortOrder: 0 } });
    await movePaymentMethod(admin, "pm_eft", "down");
    const renumbered = await listPaymentMethods(admin);
    expect(renumbered.map((method) => method.name)).toEqual(["Bank transfer", "Cash", "Cheque", "Interac", "EFT", "Other", "Wire"]);
    expect(renumbered.map((method) => method.sortOrder)).toEqual([10, 20, 30, 40, 50, 60, 70]);
    await expect(movePaymentMethod(admin, "missing", "up")).rejects.toBeInstanceOf(NotFoundError);
    await expect(movePaymentMethod(admin, "pm_eft", "sideways" as "up")).rejects.toThrow();
  });

  it("deletes only methods no payment uses", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 2);
    await recordPayment(admin, plan.instalments[0].id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "Cash" });

    await expect(deletePaymentMethod(admin, "pm_cash")).rejects.toThrow("This method is used by 1 payment. Turn it off instead.");
    await recordPayment(admin, plan.instalments[1].id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Cash" });
    await expect(deletePaymentMethod(admin, "pm_cash")).rejects.toThrow("This method is used by 2 payments. Turn it off instead.");
    expect(await prisma.paymentMethod.count({ where: { id: "pm_cash" } })).toBe(1);

    await deletePaymentMethod(admin, "pm_wire");
    expect(await prisma.paymentMethod.count({ where: { id: "pm_wire" } })).toBe(0);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "PaymentMethod", entityId: "pm_wire" } });
    expect(audit).toMatchObject({ action: "DELETE", summary: "Deleted payment method Wire" });
    await expect(deletePaymentMethod(admin, "pm_wire")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("permissions", () => {
  it("needs payment_method:manage for every management call; the active list needs none", async () => {
    for (const key of ["ADMIN", "ACCOUNTS_STAFF", "VIEWER"] as const) {
      const actor = asActor(await makeUser(key, `pm-${key.toLowerCase()}@example.com`));
      await expect(listPaymentMethods(actor)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(createPaymentMethod(actor, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updatePaymentMethod(actor, "pm_eft", { active: false })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(movePaymentMethod(actor, "pm_eft", "down")).rejects.toBeInstanceOf(ForbiddenError);
      await expect(deletePaymentMethod(actor, "pm_other")).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await listActivePaymentMethodNames()).toEqual(DEFAULT_NAMES);
    expect(await prisma.auditLog.count({ where: { entityType: "PaymentMethod" } })).toBe(0);

    const role = await makeRole("Method manager", ["payment_method:manage"]);
    const manager = asActor(await makeUser({ roleId: role.id }, "pm-manager@example.com"));
    expect(manager.permissions).toEqual(["payment_method:manage"]);
    expect((await createPaymentMethod(manager, { name: "Crypto" })).name).toBe("Crypto");
  });

  it("guards the API routes: 401 signed out, 403 without the permission, JSON for a manager", async () => {
    const calls: [string, () => Promise<Response>][] = [
      ["GET /api/payment-methods", () => listRoute()],
      ["POST /api/payment-methods", () => createRoute(jsonRequest("/api/payment-methods", "POST", { name: "Venmo" }))],
      ["PATCH /api/payment-methods/:id", () => patchRoute(jsonRequest("/api/payment-methods/pm_other", "PATCH", { active: false }), params({ id: "pm_other" }))],
      ["POST /api/payment-methods/:id/move", () => moveRoute(jsonRequest("/api/payment-methods/pm_other/move", "POST", { direction: "up" }), params({ id: "pm_other" }))],
      ["DELETE /api/payment-methods/:id", () => deleteRoute(jsonRequest("/api/payment-methods/pm_other", "DELETE"), params({ id: "pm_other" }))],
    ];
    for (const [label, call] of calls) {
      setToken(undefined);
      expect([label, (await call()).status]).toEqual([label, 401]);
    }
    await signInAs(await makeUser("ADMIN", "pm-route-admin@example.com"));
    for (const [label, call] of calls) {
      const res = await call();
      expect([label, res.status]).toEqual([label, 403]);
      expect(await res.json()).toEqual({ error: "You do not have permission to do that" });
    }
    expect(await listActivePaymentMethodNames()).toEqual(DEFAULT_NAMES);

    await signInAs(await makeUser("SUPER_ADMIN", "pm-route-super@example.com"));
    const listed = await listRoute();
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as { name: string }[]).map((method) => method.name)).toEqual(DEFAULT_NAMES);

    const created = await createRoute(jsonRequest("/api/payment-methods", "POST", { name: "Venmo" }));
    expect(created.status).toBe(201);
    const view = (await created.json()) as { id: string; name: string; usageCount: number };
    expect(view).toMatchObject({ name: "Venmo", active: true, usageCount: 0 });

    const duplicate = await createRoute(jsonRequest("/api/payment-methods", "POST", { name: "VENMO" }));
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({ error: "A payment method with that name already exists" });

    const patched = await patchRoute(jsonRequest(`/api/payment-methods/${view.id}`, "PATCH", { active: false }), params({ id: view.id }));
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ id: view.id, active: false });

    const moved = await moveRoute(jsonRequest(`/api/payment-methods/${view.id}/move`, "POST", { direction: "up" }), params({ id: view.id }));
    expect(moved.status).toBe(200);
    expect(await moved.json()).toEqual({ ok: true });
    const badMove = await moveRoute(jsonRequest(`/api/payment-methods/${view.id}/move`, "POST", { direction: "left" }), params({ id: view.id }));
    expect(badMove.status).toBe(400);

    const deleted = await deleteRoute(jsonRequest(`/api/payment-methods/${view.id}`, "DELETE"), params({ id: view.id }));
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ ok: true });
    const missing = await deleteRoute(jsonRequest(`/api/payment-methods/${view.id}`, "DELETE"), params({ id: view.id }));
    expect(missing.status).toBe(404);
  });
});

describe("payment method on saved payments", () => {
  it("accepts an active method, storing its canonical spelling, and rejects anything else", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 3);
    const [first, second, third] = plan.instalments;

    expect((await recordPayment(admin, first.id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "Interac" })).method).toBe("Interac");
    expect((await recordPayment(admin, second.id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "  bank TRANSFER " })).method).toBe(
      "Bank transfer",
    );
    await expect(
      recordPayment(admin, third.id, { amountReceivedCents: 10_000, dateReceived: "2026-03-02", method: "Bitcoin" }),
    ).rejects.toThrow("Choose a payment method from the list.");
    await expect(
      recordPayment(admin, third.id, { amountReceivedCents: 10_000, dateReceived: "2026-03-02", method: "Bitcoin" }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await prisma.instalment.findUniqueOrThrow({ where: { id: third.id } })).amountReceivedCents).toBe(0);

    // Blank or null clears the method.
    expect((await recordPayment(admin, first.id, { method: "" })).method).toBeNull();
    expect((await recordPayment(admin, second.id, { method: null })).method).toBeNull();
  });

  it("rejects a turned-off method for new choices but keeps it on payments already saved with it", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 2);
    const [first, second] = plan.instalments;
    await recordPayment(admin, first.id, { amountReceivedCents: 5_000, dateReceived: "2026-01-02", method: "Cheque" });
    await updatePaymentMethod(admin, "pm_cheque", { active: false });

    await expect(
      recordPayment(admin, second.id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Cheque" }),
    ).rejects.toThrow("Choose a payment method from the list.");

    // Editing the older payment (sending its current method back) still saves.
    const edited = await recordPayment(admin, first.id, { amountReceivedCents: 10_000, dateReceived: "2026-01-03", method: "Cheque" });
    expect(edited).toMatchObject({ method: "Cheque", amountReceivedCents: 10_000 });
    // Leaving the method out also keeps it.
    expect((await recordPayment(admin, first.id, { notes: "Checked" })).method).toBe("Cheque");
    // It can be switched to an active method, but not back once changed.
    expect((await recordPayment(admin, first.id, { method: "EFT" })).method).toBe("EFT");
    await expect(recordPayment(admin, first.id, { method: "Cheque" })).rejects.toThrow("Choose a payment method from the list.");
  });

  it("keeps the old text on past payments when a method is renamed or deleted", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 2);
    const [first, second] = plan.instalments;
    await recordPayment(admin, first.id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "Wire" });

    await updatePaymentMethod(admin, "pm_wire", { name: "Wire transfer" });
    expect((await prisma.instalment.findUniqueOrThrow({ where: { id: first.id } })).method).toBe("Wire");
    // The renamed method no longer counts the old text, so it can even be deleted.
    expect((await listPaymentMethods(admin)).find((method) => method.id === "pm_wire")?.usageCount).toBe(0);

    // The old payment still saves with its old text; new payments must use the new name.
    expect((await recordPayment(admin, first.id, { notes: "Edited", method: "Wire" })).method).toBe("Wire");
    await expect(
      recordPayment(admin, second.id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Wire" }),
    ).rejects.toThrow("Choose a payment method from the list.");
    expect(
      (await recordPayment(admin, second.id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Wire transfer" })).method,
    ).toBe("Wire transfer");

    // A method created with the old payments' text picks their usage back up.
    const readded = await createPaymentMethod(admin, { name: "Wire" });
    expect(readded.usageCount).toBe(1);
  });
});
