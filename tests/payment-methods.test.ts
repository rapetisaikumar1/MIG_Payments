import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  createPaymentMethod,
  deletePaymentMethod,
  listActiveAccounts,
  listActivePaymentMethodNames,
  listPaymentMethods,
  movePaymentMethod,
  updatePaymentMethod,
} from "@/lib/services/payment-methods";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { saveActualPayments } from "@/lib/services/actual-payments";
import { GET as listRoute, POST as createRoute } from "@/app/api/payment-methods/route";
import { DELETE as deleteRoute, PATCH as patchRoute } from "@/app/api/payment-methods/[id]/route";
import { POST as moveRoute } from "@/app/api/payment-methods/[id]/move/route";
import {
  asActor,
  jsonRequest,
  makeRole,
  makeUser,
  params,
  resetDb,
  setToken,
  signInAs,
  TEST_ACCOUNTS,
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

const DEFAULT_NAMES = TEST_ACCOUNTS.map((account) => account.name);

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

const ACCOUNTS_MIGRATION = "prisma/migrations/20261207120000_accounts/migration.sql";

describe("migration", () => {
  it("accounts migration: removes every configured account; payment and entry names stay", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 3);
    const [first, second, third] = plan.instalments;
    await recordPayment(admin, first.id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "EFT" });
    await recordPayment(admin, second.id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Cheque" });
    const [entry] = await saveActualPayments(admin, first.id, { entries: [{ method: "Wire", currency: "USD", amount: "100" }] });
    await saveActualPayments(admin, second.id, { entries: [{ method: "Cash", currency: "INR", amount: "5" }] });
    const instalmentsBefore = await prisma.instalment.findMany({ orderBy: { id: "asc" } });
    const entriesBefore = await prisma.actualPayment.findMany({ orderBy: { id: "asc" } });

    // The migration changes no other table: no statement (comments aside) names one.
    const sql = readFileSync(path.join(process.cwd(), ACCOUNTS_MIGRATION), "utf8");
    const statements = sql.replace(/--.*$/gm, "");
    expect(statements).not.toMatch(/"Instalment"|"ActualPayment"|"PaymentCurrency"/);
    // Run the migration's own DELETE statement.
    const remove = /DELETE FROM "PaymentMethod"[\s\S]*?;/.exec(statements)?.[0];
    expect(remove).toBeTruthy();
    await prisma.$executeRawUnsafe(remove!);

    expect(await prisma.paymentMethod.count()).toBe(0);
    expect(await listActiveAccounts()).toEqual([]);
    expect(await listActivePaymentMethodNames()).toEqual([]);
    expect(await prisma.instalment.findMany({ orderBy: { id: "asc" } })).toEqual(instalmentsBefore);
    expect(await prisma.actualPayment.findMany({ orderBy: { id: "asc" } })).toEqual(entriesBefore);
    expect(instalmentsBefore.find((row) => row.id === first.id)?.method).toBe("EFT");
    expect(entriesBefore.find((row) => row.id === entry.id)?.method).toBe("Wire");

    // Saved payments and entries keep their names and can still be saved unchanged;
    // nothing new can use a name that is no longer an account.
    expect(await saveActualPayments(admin, first.id, { entries: [{ id: entry.id, method: "Wire", currency: "USD", amount: "120" }] })).toEqual([
      { id: entry.id, method: "Wire", currency: "USD", amount: "120.00" },
    ]);
    await expect(saveActualPayments(admin, third.id, { entries: [{ method: "Wire", currency: "USD", amount: "1" }] })).rejects.toThrow(
      "Actual payment 1: choose an account from the list",
    );
    await expect(
      recordPayment(admin, third.id, { amountReceivedCents: 10_000, dateReceived: "2026-03-02", method: "EFT" }),
    ).rejects.toThrow("Choose an account from the list.");
    // Usage still counts by name once an account with that name is added again.
    const readded = await createPaymentMethod(admin, { name: "EFT", currency: "CAD" });
    expect(readded.usageCount).toBe(1);
  });

  it("accounts migration: the currency column holds a 3-letter uppercase code or nothing", async () => {
    await expect(prisma.paymentMethod.create({ data: { name: "Lower", currency: "usd" } })).rejects.toThrow();
    await expect(prisma.paymentMethod.create({ data: { name: "Long", currency: "USDX" } })).rejects.toThrow();
    await expect(prisma.paymentMethod.create({ data: { name: "Empty", currency: "" } })).rejects.toThrow();
    expect(await prisma.paymentMethod.create({ data: { name: "Legacy", currency: null } })).toMatchObject({ currency: null });
    expect(await prisma.paymentMethod.create({ data: { name: "Euro account", currency: "EUR" } })).toMatchObject({ currency: "EUR" });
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

describe("managing accounts", () => {
  it("lists every account with usage, adds at the end, renames, turns off and on, with audit rows", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 2);
    await recordPayment(admin, plan.instalments[0].id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "EFT" });
    await recordPayment(admin, plan.instalments[1].id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "EFT" });

    const listed = await listPaymentMethods(admin);
    expect(listed.map((method) => method.name)).toEqual(DEFAULT_NAMES);
    expect(listed.find((method) => method.name === "EFT")).toMatchObject({ id: "pm_eft", currency: "CAD", active: true, usageCount: 2 });
    expect(listed.find((method) => method.name === "Wire")?.usageCount).toBe(0);

    const created = await createPaymentMethod(admin, { name: "  PayPal  ", currency: " usd " });
    expect(created).toMatchObject({ name: "PayPal", currency: "USD", active: true, usageCount: 0 });
    expect(created.sortOrder).toBeGreaterThan(Math.max(...listed.map((method) => method.sortOrder)));
    expect(await listActivePaymentMethodNames()).toEqual([...DEFAULT_NAMES, "PayPal"]);
    expect(await listActiveAccounts()).toEqual([
      ...TEST_ACCOUNTS.map(({ name, currency }) => ({ name, currency })),
      { name: "PayPal", currency: "USD" },
    ]);

    const renamed = await updatePaymentMethod(admin, created.id, { name: "PayPal transfer" });
    expect(renamed).toMatchObject({ id: created.id, name: "PayPal transfer", currency: "USD", active: true });

    const off = await updatePaymentMethod(admin, created.id, { active: false });
    expect(off.active).toBe(false);
    expect(await listActivePaymentMethodNames()).not.toContain("PayPal transfer");
    expect((await listPaymentMethods(admin)).find((method) => method.id === created.id)?.active).toBe(false);
    expect((await updatePaymentMethod(admin, created.id, { active: true })).active).toBe(true);

    const audit = await prisma.auditLog.findMany({ where: { entityType: "PaymentMethod", entityId: created.id } });
    expect(audit.map((row) => row.action).sort()).toEqual(["CREATE", "UPDATE", "UPDATE", "UPDATE"]);
    const bySummary = (summary: string) => audit.find((row) => row.summary === summary);
    expect(bySummary("Added account PayPal (USD)")).toMatchObject({ action: "CREATE", actorId: admin.id });
    expect(bySummary("Added account PayPal (USD)")?.after).toMatchObject({ name: "PayPal", currency: "USD" });
    const rename = bySummary("Updated account PayPal: renamed to PayPal transfer");
    expect(rename?.before).toMatchObject({ name: "PayPal" });
    expect(rename?.after).toMatchObject({ name: "PayPal transfer" });
    expect(bySummary("Updated account PayPal transfer: turned off")?.after).toMatchObject({ active: false });
    expect(bySummary("Updated account PayPal transfer: turned on")?.after).toMatchObject({ active: true });
  });

  it("rejects duplicate names regardless of case, and blank or long names", async () => {
    const admin = await superAdmin();
    await expect(createPaymentMethod(admin, { name: "eft", currency: "USD" })).rejects.toThrow("An account with that name already exists");
    await expect(createPaymentMethod(admin, { name: " Wire ", currency: "USD" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createPaymentMethod(admin, { name: "   ", currency: "USD" })).rejects.toThrow("Enter a name for the account");
    await expect(createPaymentMethod(admin, { name: "x".repeat(41), currency: "USD" })).rejects.toThrow(
      "Account names can be at most 40 characters",
    );
    await expect(updatePaymentMethod(admin, "pm_cash", { name: "CHEQUE" })).rejects.toThrow(
      "An account with that name already exists",
    );
    // Changing only the case of its own name is fine.
    expect((await updatePaymentMethod(admin, "pm_eft", { name: "Eft" })).name).toBe("Eft");
    await expect(updatePaymentMethod(admin, "pm_eft", {})).rejects.toThrow();
    await expect(updatePaymentMethod(admin, "missing", { active: false })).rejects.toThrow("Account not found");
  });

  it("requires an active currency from the Currencies list for a new account", async () => {
    const admin = await superAdmin();
    for (const input of [{ name: "No currency" }, { name: "Null", currency: null }, { name: "Blank", currency: "  " }]) {
      await expect(createPaymentMethod(admin, input)).rejects.toThrow("Choose a currency for the account");
    }
    // Unknown and turned-off codes are refused.
    await expect(createPaymentMethod(admin, { name: "Yen", currency: "JPY" })).rejects.toThrow(
      "Choose a currency from the list for the account",
    );
    await prisma.paymentCurrency.update({ where: { code: "GBP" }, data: { active: false } });
    await expect(createPaymentMethod(admin, { name: "Pounds", currency: "GBP" })).rejects.toThrow(
      "Choose a currency from the list for the account",
    );
    expect(await prisma.paymentMethod.count()).toBe(DEFAULT_NAMES.length);
    expect(await prisma.auditLog.count({ where: { entityType: "PaymentMethod" } })).toBe(0);
    expect(await createPaymentMethod(admin, { name: "Rupees", currency: "inr" })).toMatchObject({ name: "Rupees", currency: "INR" });
  });

  it("changes an account's currency only to an active code, keeps it unchanged, and never removes it", async () => {
    const admin = await superAdmin();
    const changed = await updatePaymentMethod(admin, "pm_eft", { currency: "usd" });
    expect(changed).toMatchObject({ id: "pm_eft", name: "EFT", currency: "USD" });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "PaymentMethod", entityId: "pm_eft" } });
    expect(audit).toMatchObject({ action: "UPDATE", summary: "Updated account EFT: currency changed from CAD to USD" });
    expect(audit.before).toMatchObject({ currency: "CAD" });
    expect(audit.after).toMatchObject({ currency: "USD" });

    await expect(updatePaymentMethod(admin, "pm_eft", { currency: "JPY" })).rejects.toThrow(
      "Choose a currency from the list for the account",
    );
    for (const currency of [null, "", "   "]) {
      await expect(updatePaymentMethod(admin, "pm_eft", { currency })).rejects.toThrow("Choose a currency for the account");
    }
    // A currency turned off since stays on the account: saving it unchanged is fine (no audit
    // row), even together with other changes; switching back to it later is not.
    await prisma.paymentCurrency.update({ where: { code: "USD" }, data: { active: false } });
    const auditCount = await prisma.auditLog.count({ where: { entityType: "PaymentMethod" } });
    expect(await updatePaymentMethod(admin, "pm_eft", { currency: "USD" })).toMatchObject({ currency: "USD" });
    expect(await prisma.auditLog.count({ where: { entityType: "PaymentMethod" } })).toBe(auditCount);
    expect(await updatePaymentMethod(admin, "pm_eft", { name: "EFT (US)", currency: "USD" })).toMatchObject({
      name: "EFT (US)",
      currency: "USD",
    });
    await updatePaymentMethod(admin, "pm_eft", { currency: "CAD" });
    await expect(updatePaymentMethod(admin, "pm_eft", { currency: "USD" })).rejects.toThrow(
      "Choose a currency from the list for the account",
    );
    expect((await prisma.paymentMethod.findUniqueOrThrow({ where: { id: "pm_eft" } })).currency).toBe("CAD");

    // An account from before currencies (none stored) can be given one; it then cannot lose it.
    const legacy = await prisma.paymentMethod.create({ data: { name: "Legacy account", sortOrder: 80 } });
    expect((await updatePaymentMethod(admin, legacy.id, { active: false })).currency).toBeNull();
    expect(await updatePaymentMethod(admin, legacy.id, { currency: "INR" })).toMatchObject({ currency: "INR" });
    expect(
      await prisma.auditLog.findFirst({ where: { entityId: legacy.id, summary: "Updated account Legacy account: currency set to INR" } }),
    ).toBeTruthy();
    await expect(updatePaymentMethod(admin, legacy.id, { currency: null })).rejects.toThrow("Choose a currency for the account");
  });

  it("lists active accounts with their currencies in display order", async () => {
    const admin = await superAdmin();
    await updatePaymentMethod(admin, "pm_wire", { active: false });
    await movePaymentMethod(admin, "pm_cash", "up");
    await movePaymentMethod(admin, "pm_cash", "up");
    expect(await listActiveAccounts()).toEqual([
      { name: "EFT", currency: "CAD" },
      { name: "Cheque", currency: "CAD" },
      { name: "Cash", currency: "USD" },
      { name: "Bank transfer", currency: "INR" },
      { name: "Interac", currency: "CAD" },
      { name: "Other", currency: "USD" },
    ]);
    expect(await listActivePaymentMethodNames()).toEqual((await listActiveAccounts()).map((account) => account.name));
  });

  it("moves accounts up and down, and does nothing at either end", async () => {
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

  it("deletes only accounts no payment uses", async () => {
    const admin = await superAdmin();
    const plan = await planWith(admin, 2);
    await recordPayment(admin, plan.instalments[0].id, { amountReceivedCents: 10_000, dateReceived: "2026-01-02", method: "Cash" });

    await expect(deletePaymentMethod(admin, "pm_cash")).rejects.toThrow("This account is used by 1 payment. Turn it off instead.");
    await recordPayment(admin, plan.instalments[1].id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Cash" });
    await expect(deletePaymentMethod(admin, "pm_cash")).rejects.toThrow("This account is used by 2 payments. Turn it off instead.");
    expect(await prisma.paymentMethod.count({ where: { id: "pm_cash" } })).toBe(1);

    await deletePaymentMethod(admin, "pm_wire");
    expect(await prisma.paymentMethod.count({ where: { id: "pm_wire" } })).toBe(0);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "PaymentMethod", entityId: "pm_wire" } });
    expect(audit).toMatchObject({ action: "DELETE", summary: "Deleted account Wire" });
    expect(audit.before).toMatchObject({ name: "Wire", currency: "USD" });
    await expect(deletePaymentMethod(admin, "pm_wire")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("permissions", () => {
  it("needs payment_method:manage for every management call; the active list needs none", async () => {
    for (const key of ["ADMIN", "ACCOUNTS_STAFF", "VIEWER"] as const) {
      const actor = asActor(await makeUser(key, `pm-${key.toLowerCase()}@example.com`));
      await expect(listPaymentMethods(actor)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(createPaymentMethod(actor, { name: "Nope", currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updatePaymentMethod(actor, "pm_eft", { active: false })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updatePaymentMethod(actor, "pm_eft", { currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(movePaymentMethod(actor, "pm_eft", "down")).rejects.toBeInstanceOf(ForbiddenError);
      await expect(deletePaymentMethod(actor, "pm_other")).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await listActivePaymentMethodNames()).toEqual(DEFAULT_NAMES);
    expect(await prisma.auditLog.count({ where: { entityType: "PaymentMethod" } })).toBe(0);

    const role = await makeRole("Method manager", ["payment_method:manage"]);
    const manager = asActor(await makeUser({ roleId: role.id }, "pm-manager@example.com"));
    expect(manager.permissions).toEqual(["payment_method:manage"]);
    expect(await createPaymentMethod(manager, { name: "Crypto", currency: "EUR" })).toMatchObject({ name: "Crypto", currency: "EUR" });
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

    const noCurrency = await createRoute(jsonRequest("/api/payment-methods", "POST", { name: "Venmo" }));
    expect(noCurrency.status).toBe(400);
    expect(await noCurrency.json()).toEqual({ error: "Choose a currency for the account" });
    const badCurrency = await createRoute(jsonRequest("/api/payment-methods", "POST", { name: "Venmo", currency: "XYZ" }));
    expect(badCurrency.status).toBe(400);
    expect(await badCurrency.json()).toEqual({ error: "Choose a currency from the list for the account" });

    const created = await createRoute(jsonRequest("/api/payment-methods", "POST", { name: "Venmo", currency: "USD" }));
    expect(created.status).toBe(201);
    const view = (await created.json()) as { id: string; name: string; usageCount: number };
    expect(view).toMatchObject({ name: "Venmo", currency: "USD", active: true, usageCount: 0 });

    const duplicate = await createRoute(jsonRequest("/api/payment-methods", "POST", { name: "VENMO", currency: "USD" }));
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({ error: "An account with that name already exists" });

    const patched = await patchRoute(
      jsonRequest(`/api/payment-methods/${view.id}`, "PATCH", { active: false, currency: "CAD" }),
      params({ id: view.id }),
    );
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ id: view.id, currency: "CAD", active: false });
    const cleared = await patchRoute(jsonRequest(`/api/payment-methods/${view.id}`, "PATCH", { currency: null }), params({ id: view.id }));
    expect(cleared.status).toBe(400);
    expect(await cleared.json()).toEqual({ error: "Choose a currency for the account" });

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

describe("account on saved payments", () => {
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
    ).rejects.toThrow("Choose an account from the list.");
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
    ).rejects.toThrow("Choose an account from the list.");

    // Editing the older payment (sending its current method back) still saves.
    const edited = await recordPayment(admin, first.id, { amountReceivedCents: 10_000, dateReceived: "2026-01-03", method: "Cheque" });
    expect(edited).toMatchObject({ method: "Cheque", amountReceivedCents: 10_000 });
    // Leaving the method out also keeps it.
    expect((await recordPayment(admin, first.id, { notes: "Checked" })).method).toBe("Cheque");
    // It can be switched to an active method, but not back once changed.
    expect((await recordPayment(admin, first.id, { method: "EFT" })).method).toBe("EFT");
    await expect(recordPayment(admin, first.id, { method: "Cheque" })).rejects.toThrow("Choose an account from the list.");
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
    ).rejects.toThrow("Choose an account from the list.");
    expect(
      (await recordPayment(admin, second.id, { amountReceivedCents: 10_000, dateReceived: "2026-02-02", method: "Wire transfer" })).method,
    ).toBe("Wire transfer");

    // A method created with the old payments' text picks their usage back up.
    const readded = await createPaymentMethod(admin, { name: "Wire", currency: "USD" });
    expect(readded.usageCount).toBe(1);
  });
});
