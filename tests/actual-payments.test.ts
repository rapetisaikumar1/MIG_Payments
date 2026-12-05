import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  CURRENCY_CODE_LOCKED_MESSAGE,
  createCurrency,
  listActiveCurrencies,
  listCurrencies,
  updateCurrency,
} from "@/lib/services/currencies";
import { actualPaymentsFor, parseActualAmount, saveActualPayments } from "@/lib/services/actual-payments";
import { createConsultant, setConsultantArchived } from "@/lib/services/consultants";
import { closePlanEarly, createPlan, updatePlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { verifyPayment } from "@/lib/services/verification";
import { getConsultant, getOverview, listMonthInstalments, listVerificationQueue, reportToCsv, runReport } from "@/lib/queries";
import { deletePaymentMethod, listPaymentMethods, updatePaymentMethod } from "@/lib/services/payment-methods";
import { loadMirrorRows } from "@/lib/google/sync";
import { summarizeMonth } from "@/lib/month-summary";
import { GET as listRoute, POST as createRoute } from "@/app/api/currencies/route";
import { PATCH as patchRoute } from "@/app/api/currencies/[id]/route";
import { PUT as saveRoute } from "@/app/api/instalments/[id]/actual-payments/route";
import { PATCH as paymentRoute } from "@/app/api/instalments/[id]/route";
import {
  asActor,
  DEFAULT_CURRENCIES,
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

const DEFAULT_CODES = DEFAULT_CURRENCIES.map((currency) => currency.code);

/** An active account from before accounts had a currency: its entries still choose one. */
const NO_CURRENCY = "Old account";

/**
 * Accounts this file needs beyond the shared TEST_ACCOUNTS fixtures (EFT CAD, Wire USD, Cheque
 * CAD, Bank transfer INR, Interac CAD, Cash USD, Other USD): one in EUR, one in GBP and one with
 * no currency. Added here rather than to TEST_ACCOUNTS, whose exact list other test files assert.
 */
async function addAccounts() {
  await prisma.paymentMethod.createMany({
    data: [
      { id: "pm_sepa", name: "SEPA", currency: "EUR", sortOrder: 100 },
      { id: "pm_uk", name: "UK transfer", currency: "GBP", sortOrder: 110 },
      { id: "pm_old", name: NO_CURRENCY, currency: null, sortOrder: 120 },
    ],
  });
}

/** Admin (plans + verification), staff (records payments) and a CAD plan for "Charvi". */
async function setup(prefix = "ap") {
  await addAccounts();
  const admin = asActor(await makeUser("ADMIN", `${prefix}-admin@example.com`));
  const staff = asActor(await makeUser("ACCOUNTS_STAFF", `${prefix}-staff@example.com`));
  const consultant = await createConsultant(admin, { name: "Charvi", currency: "CAD" });
  const plan = await createPlan(admin, consultant.id, {
    label: "Charvi placement",
    instalments: [
      { dueDate: "2026-03-01", amountCents: 100_000 },
      { dueDate: "2026-04-01", amountCents: 100_000 },
      { dueDate: "2026-05-01", amountCents: 100_000 },
    ],
  });
  return { admin, staff, consultant, plan, first: plan.instalments[0], second: plan.instalments[1] };
}

async function entriesOf(instalmentId: string) {
  return prisma.actualPayment.findMany({ where: { instalmentId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
}

/** A copy without the actualPayments field, to compare everything else. */
function withoutEntries<T extends { actualPayments: unknown }>(row: T): Omit<T, "actualPayments"> {
  const copy: Partial<T> = { ...row };
  delete copy.actualPayments;
  return copy as Omit<T, "actualPayments">;
}

/** A report without its generatedAt time, which differs on every run. */
function withoutTimestamp<T extends { generatedAt: string }>(report: T): Omit<T, "generatedAt"> {
  const copy: Partial<T> = { ...report };
  delete copy.generatedAt;
  return copy as Omit<T, "generatedAt">;
}

function apAudit(instalmentId: string) {
  return prisma.auditLog.findMany({
    where: { entityType: "ActualPayment", entityId: instalmentId },
    orderBy: { createdAt: "asc" },
  });
}

// ---------------------------------------------------------------------------
// Currencies
// ---------------------------------------------------------------------------

describe("currency list", () => {
  it("is seeded with five active currencies in order, locked away from the Data API", async () => {
    expect(await listActiveCurrencies()).toEqual(DEFAULT_CURRENCIES.map(({ code, name }) => ({ code, name })));
    const [rls] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'PaymentCurrency'`;
    expect(rls.relrowsecurity).toBe(true);
    const [rlsEntries] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'ActualPayment'`;
    expect(rlsEntries.relrowsecurity).toBe(true);
    const anon = await prisma.$queryRaw<{ exists: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AS "exists"`;
    if (anon[0].exists) {
      for (const table of ['"PaymentCurrency"', '"ActualPayment"']) {
        const [grant] = await prisma.$queryRaw<{ can: boolean }[]>`SELECT has_table_privilege('anon', ${table}::text, 'SELECT') AS "can"`;
        expect(grant.can).toBe(false);
      }
    }
  });

  it("enforces code shape, name length and positive amounts in the database too", async () => {
    await expect(prisma.paymentCurrency.create({ data: { code: "usd1", name: "Bad" } })).rejects.toThrow();
    await expect(prisma.paymentCurrency.create({ data: { code: "JPY", name: " " } })).rejects.toThrow();
    const { first } = await setup("db");
    await expect(prisma.actualPayment.create({ data: { instalmentId: first.id, currency: "INR", amount: "0" } })).rejects.toThrow();
    await expect(prisma.actualPayment.create({ data: { instalmentId: first.id, currency: "inr", amount: "1" } })).rejects.toThrow();
  });

  it("adds a currency at the end, uppercasing the code, and refuses duplicates in any case", async () => {
    const actor = asActor(await makeUser("SUPER_ADMIN", "cur-super@example.com"));
    const created = await createCurrency(actor, { code: " aud ", name: " Australian dollar " });
    expect(created).toMatchObject({ code: "AUD", name: "Australian dollar", active: true, usageCount: 0, sortOrder: 60 });
    expect((await listActiveCurrencies()).map((row) => row.code)).toEqual([...DEFAULT_CODES, "AUD"]);

    await expect(createCurrency(actor, { code: "usd", name: "Dollar again" })).rejects.toThrow("USD is already in the list");
    await expect(createCurrency(actor, { code: "Aud", name: "Again" })).rejects.toThrow("AUD is already in the list");
    for (const code of ["US", "USDT", "U1D", ""]) {
      await expect(createCurrency(actor, { code, name: "Bad" })).rejects.toThrow(/three-letter currency code/);
    }
    await expect(createCurrency(actor, { code: "JPY", name: "" })).rejects.toThrow(/Enter a name/);
    await expect(createCurrency(actor, { code: "JPY", name: "x".repeat(41) })).rejects.toThrow(/at most 40/);

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityType: "PaymentCurrency", entityId: created.id } });
    expect(audit).toMatchObject({ action: "CREATE", summary: "Added currency AUD (Australian dollar)" });
    expect(audit.after).toMatchObject({ code: "AUD", name: "Australian dollar", active: true });
  });

  it("renames and turns currencies off and on; the code never changes", async () => {
    const actor = asActor(await makeUser("SUPER_ADMIN", "cur-edit@example.com"));
    const renamed = await updateCurrency(actor, "cur_inr", { name: "Rupee" });
    expect(renamed).toMatchObject({ code: "INR", name: "Rupee", active: true });
    const off = await updateCurrency(actor, "cur_inr", { active: false });
    expect(off.active).toBe(false);
    expect((await listActiveCurrencies()).map((row) => row.code)).not.toContain("INR");
    expect((await listCurrencies(actor)).find((row) => row.code === "INR")).toMatchObject({ active: false });
    const on = await updateCurrency(actor, "cur_inr", { active: true });
    expect(on.active).toBe(true);

    await expect(updateCurrency(actor, "cur_inr", { code: "IND" })).rejects.toThrow(CURRENCY_CODE_LOCKED_MESSAGE);
    // Sending the same code back (any case) is harmless.
    expect(await updateCurrency(actor, "cur_inr", { code: "inr", name: "Indian rupee" })).toMatchObject({ code: "INR", name: "Indian rupee" });
    await expect(updateCurrency(actor, "cur_missing", { name: "X" })).rejects.toBeInstanceOf(NotFoundError);

    const summaries = (
      await prisma.auditLog.findMany({ where: { entityType: "PaymentCurrency", entityId: "cur_inr" }, orderBy: { createdAt: "asc" } })
    ).map((row) => row.summary);
    expect(summaries).toEqual([
      "Updated currency INR: renamed from Indian rupee to Rupee",
      "Updated currency INR: turned off",
      "Updated currency INR: turned on",
      "Updated currency INR: renamed from Rupee to Indian rupee",
    ]);

    // A no-op writes nothing.
    await updateCurrency(actor, "cur_inr", { active: true });
    expect(await prisma.auditLog.count({ where: { entityType: "PaymentCurrency", entityId: "cur_inr" } })).toBe(4);
  });

  it("counts the entries saved with each code", async () => {
    const actor = asActor(await makeUser("SUPER_ADMIN", "cur-usage@example.com"));
    const { staff, first, second } = await setup("usage");
    await saveActualPayments(staff, first.id, {
      entries: [{ method: "Bank transfer", currency: "INR", amount: "100" }, { method: "Bank transfer", currency: "INR", amount: "200" }],
    });
    await saveActualPayments(staff, second.id, { entries: [{ method: "Wire", currency: "USD", amount: "5" }] });
    const usage = Object.fromEntries((await listCurrencies(actor)).map((row) => [row.code, row.usageCount]));
    expect(usage).toEqual({ USD: 1, CAD: 0, INR: 2, EUR: 0, GBP: 0 });
  });

  it("needs currency:manage for management; Super Admin has it, no other system role does", async () => {
    for (const key of ["ADMIN", "ACCOUNTS_STAFF", "VIEWER"] as const) {
      const actor = asActor(await makeUser(key, `cur-${key.toLowerCase()}@example.com`));
      expect(actor.permissions).not.toContain("currency:manage");
      await expect(listCurrencies(actor)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(createCurrency(actor, { code: "JPY", name: "Yen" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(updateCurrency(actor, "cur_usd", { active: false })).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await prisma.auditLog.count({ where: { entityType: "PaymentCurrency" } })).toBe(0);
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "cur-rbac-super@example.com"));
    expect(superAdmin.permissions).toContain("currency:manage");

    const role = await makeRole("Currency manager", ["currency:manage"]);
    const manager = asActor(await makeUser({ roleId: role.id }, "cur-manager@example.com"));
    expect(manager.permissions).toEqual(["currency:manage"]);
    expect((await createCurrency(manager, { code: "JPY", name: "Japanese yen" })).code).toBe("JPY");
  });

  it("guards the API routes: 401 signed out, 403 without the permission, JSON for a manager", async () => {
    const calls: [string, () => Promise<Response>][] = [
      ["GET /api/currencies", () => listRoute()],
      ["POST /api/currencies", () => createRoute(jsonRequest("/api/currencies", "POST", { code: "JPY", name: "Yen" }))],
      ["PATCH /api/currencies/:id", () => patchRoute(jsonRequest("/api/currencies/cur_gbp", "PATCH", { active: false }), params({ id: "cur_gbp" }))],
    ];
    for (const [label, call] of calls) {
      setToken(undefined);
      expect([label, (await call()).status]).toEqual([label, 401]);
    }
    await signInAs(await makeUser("ADMIN", "cur-route-admin@example.com"));
    for (const [label, call] of calls) {
      const res = await call();
      expect([label, res.status]).toEqual([label, 403]);
    }

    await signInAs(await makeUser("SUPER_ADMIN", "cur-route-super@example.com"));
    const listed = await listRoute();
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as { code: string }[]).map((row) => row.code)).toEqual(DEFAULT_CODES);

    const created = await createRoute(jsonRequest("/api/currencies", "POST", { code: "jpy", name: "Japanese yen" }));
    expect(created.status).toBe(201);
    const view = (await created.json()) as { id: string };
    expect(view).toMatchObject({ code: "JPY", name: "Japanese yen", active: true, usageCount: 0 });

    const duplicate = await createRoute(jsonRequest("/api/currencies", "POST", { code: "JPY", name: "Yen" }));
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toEqual({ error: "JPY is already in the list" });

    const patched = await patchRoute(jsonRequest(`/api/currencies/${view.id}`, "PATCH", { active: false }), params({ id: view.id }));
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ id: view.id, active: false });

    const recode = await patchRoute(jsonRequest(`/api/currencies/${view.id}`, "PATCH", { code: "YEN" }), params({ id: view.id }));
    expect(recode.status).toBe(400);
    expect(await recode.json()).toEqual({ error: CURRENCY_CODE_LOCKED_MESSAGE });

    const missing = await patchRoute(jsonRequest("/api/currencies/nope", "PATCH", { name: "X" }), params({ id: "nope" }));
    expect(missing.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Actual payment entries
// ---------------------------------------------------------------------------

describe("amount parsing", () => {
  it("accepts plain, comma-grouped and one/two-decimal amounts", () => {
    expect(parseActualAmount("50000").toFixed(2)).toBe("50000.00");
    expect(parseActualAmount("50,000.00").toFixed(2)).toBe("50000.00");
    expect(parseActualAmount("300.5").toFixed(2)).toBe("300.50");
    expect(parseActualAmount("0.01").toFixed(2)).toBe("0.01");
    expect(parseActualAmount("007").toFixed(2)).toBe("7.00");
    expect(parseActualAmount("9,999,999,999,999.99").toFixed(2)).toBe("9999999999999.99");
  });

  it("rejects zero, negatives, too many decimals, junk and amounts that are too large", () => {
    for (const bad of ["0", "0.00", "-5", "1.234", "abc", "1e5", "12.", ".5", "$5", "1.2.3"]) {
      expect(() => parseActualAmount(bad), bad).toThrow(ValidationError);
    }
    expect(() => parseActualAmount("10000000000000")).toThrow(/too large/);
    expect(() => parseActualAmount("0", 3)).toThrow(/^Actual payment 3:/);
  });
});

describe("saveActualPayments", () => {
  it("adds, updates, removes and reorders entries by full replace, and returns them in order", async () => {
    const { staff, first } = await setup();
    const added = await saveActualPayments(staff, first.id, {
      entries: [
        { method: "Bank transfer", currency: "inr", amount: "50,000" },
        { method: "bank TRANSFER", currency: "INR", amount: "25000.5" },
        { method: "  Cash ", currency: "USD", amount: "300" },
      ],
    });
    // Methods are matched case-insensitively and stored with the list's spelling.
    expect(added.map(({ method, currency, amount }) => ({ method, currency, amount }))).toEqual([
      { method: "Bank transfer", currency: "INR", amount: "50000.00" },
      { method: "Bank transfer", currency: "INR", amount: "25000.50" },
      { method: "Cash", currency: "USD", amount: "300.00" },
    ]);
    expect((await entriesOf(first.id)).map((row) => row.method)).toEqual(["Bank transfer", "Bank transfer", "Cash"]);
    const stored = await entriesOf(first.id);
    expect(stored.map((row) => row.position)).toEqual([0, 1, 2]);
    expect(stored.every((row) => row.createdById === staff.id)).toBe(true);

    // Reorder (USD first), move the second INR to a CAD account, drop the first INR, add a EUR.
    const [inr1, inr2, usd] = added;
    const saved = await saveActualPayments(staff, first.id, {
      entries: [
        { id: usd.id, method: "Cash", currency: "USD", amount: "300.00" },
        { id: inr2.id, method: "Interac", currency: "CAD", amount: "26,000" },
        { method: "SEPA", currency: "EUR", amount: "10" },
      ],
    });
    expect(saved).toEqual([
      { id: usd.id, method: "Cash", currency: "USD", amount: "300.00" },
      { id: inr2.id, method: "Interac", currency: "CAD", amount: "26000.00" },
      { id: expect.any(String), method: "SEPA", currency: "EUR", amount: "10.00" },
    ]);
    expect(await prisma.actualPayment.findUnique({ where: { id: inr1.id } })).toBeNull();
    expect((await entriesOf(first.id)).map((row) => row.position)).toEqual([0, 1, 2]);

    // Empty list removes everything.
    expect(await saveActualPayments(staff, first.id, { entries: [] })).toEqual([]);
    expect(await entriesOf(first.id)).toHaveLength(0);
  });

  it("writes one readable audit row per added, changed or removed entry, and nothing for a no-op", async () => {
    const { staff, first } = await setup("audit");
    const added = await saveActualPayments(staff, first.id, {
      entries: [{ method: "Bank transfer", currency: "INR", amount: "50000" }, { method: "Wire", currency: "USD", amount: "1234567.8" }],
    });
    // Rows written in one transaction can share a timestamp, so compare without relying on order.
    const created = await apAudit(first.id);
    expect(created.map((row) => [row.action, row.summary]).sort()).toEqual([
      ["CREATE", "Added actual payment Bank transfer · INR 50,000.00 to instalment 1 for Charvi"],
      ["CREATE", "Added actual payment Wire · USD 1,234,567.80 to instalment 1 for Charvi"],
    ]);
    expect(created.find((row) => row.summary.includes("INR"))?.after).toEqual({ method: "Bank transfer", currency: "INR", amount: "50000.00" });
    expect(created.every((row) => row.actorId === staff.id)).toBe(true);

    // Same list again (amount spelled differently but equal): nothing written.
    await saveActualPayments(staff, first.id, {
      entries: [
        { id: added[0].id, method: "Bank transfer", currency: "INR", amount: "50,000.00" },
        { id: added[1].id, method: "wire", currency: "usd", amount: "1234567.80" },
      ],
    });
    expect(await apAudit(first.id)).toHaveLength(2);

    await saveActualPayments(staff, first.id, { entries: [{ id: added[0].id, method: "SEPA", currency: "EUR", amount: "600" }] });
    const firstIds = new Set(created.map((row) => row.id));
    const later = (await apAudit(first.id))
      .filter((row) => !firstIds.has(row.id))
      .map((row) => [row.action, row.summary, row.before, row.after]);
    expect(later).toHaveLength(2);
    expect(later).toEqual(
      expect.arrayContaining([
        [
          "DELETE",
          "Removed actual payment Wire · USD 1,234,567.80 from instalment 1 for Charvi",
          { method: "Wire", currency: "USD", amount: "1234567.80" },
          null,
        ],
        [
          "UPDATE",
          "Changed actual payment on instalment 1 for Charvi from Bank transfer · INR 50,000.00 to SEPA · EUR 600.00",
          { method: "Bank transfer", currency: "INR", amount: "50000.00" },
          { method: "SEPA", currency: "EUR", amount: "600.00" },
        ],
      ]),
    );

    // Swapping two kept entries is one "Reordered" row.
    const [eur] = await entriesOf(first.id);
    const [, usd] = await saveActualPayments(staff, first.id, {
      entries: [{ id: eur.id, method: "SEPA", currency: "EUR", amount: "600" }, { method: "Wire", currency: "USD", amount: "1" }],
    });
    const countBefore = (await apAudit(first.id)).length;
    await saveActualPayments(staff, first.id, {
      entries: [{ id: usd.id, method: "Wire", currency: "USD", amount: "1" }, { id: eur.id, method: "SEPA", currency: "EUR", amount: "600" }],
    });
    const afterSwap = await apAudit(first.id);
    expect(afterSwap).toHaveLength(countBefore + 1);
    expect(afterSwap.find((row) => row.summary.startsWith("Reordered"))).toMatchObject({
      action: "UPDATE",
      summary: "Reordered actual payments on instalment 1 for Charvi",
      before: { order: ["SEPA · EUR 600.00", "Wire · USD 1.00"] },
      after: { order: ["Wire · USD 1.00", "SEPA · EUR 600.00"] },
    });

    // Changing only the method is a change, audited with the method before and after.
    const methodBefore = (await apAudit(first.id)).length;
    await expect(
      saveActualPayments(staff, first.id, {
        entries: [{ id: usd.id, method: "MIG USA", currency: "USD", amount: "1" }, { id: eur.id, method: "SEPA", currency: "EUR", amount: "600" }],
      }),
    ).rejects.toThrow("Actual payment 1: choose an account from the list"); // not in the list yet
    await prisma.paymentMethod.create({ data: { name: "MIG USA", currency: "USD", sortOrder: 80 } });
    await saveActualPayments(staff, first.id, {
      entries: [{ id: usd.id, method: "mig usa", currency: "USD", amount: "1" }, { id: eur.id, method: "SEPA", currency: "EUR", amount: "600" }],
    });
    const methodRows = (await apAudit(first.id)).slice(methodBefore);
    expect(methodRows.map((row) => [row.action, row.summary, row.before, row.after])).toEqual([
      [
        "UPDATE",
        "Changed actual payment on instalment 1 for Charvi from Wire · USD 1.00 to MIG USA · USD 1.00",
        { method: "Wire", currency: "USD", amount: "1.00" },
        { method: "MIG USA", currency: "USD", amount: "1.00" },
      ],
    ]);
  });

  it("allows several entries in the same or different currencies, up to 20", async () => {
    const { staff, first } = await setup("many");
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      method: index % 2 ? "Bank transfer" : "Wire",
      currency: index % 2 ? "INR" : "USD",
      amount: `${index + 1}`,
    }));
    const saved = await saveActualPayments(staff, first.id, { entries: twenty });
    expect(saved).toHaveLength(20);
    expect(new Set(saved.map((row) => row.currency))).toEqual(new Set(["INR", "USD"]));
    await expect(
      saveActualPayments(staff, first.id, { entries: [...twenty, { method: "Wire", currency: "USD", amount: "1" }] }),
    ).rejects.toThrow(/at most 20/);
    expect(await entriesOf(first.id)).toHaveLength(20);
  });

  it("rejects bad amounts and currencies outside the list, saving nothing", async () => {
    const { staff, first } = await setup("bad");
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ method: "Bank transfer", currency: "INR", amount: "0" }] }),
    ).rejects.toThrow(/^Actual payment 1:/);
    await expect(
      saveActualPayments(staff, first.id, {
        entries: [{ method: "Bank transfer", currency: "INR", amount: "5" }, { method: "Bank transfer", currency: "INR", amount: "1.999" }],
      }),
    ).rejects.toThrow(/^Actual payment 2:/);
    // A currency is only chosen on an account that has none; there it must be from the list.
    await expect(saveActualPayments(staff, first.id, { entries: [{ method: NO_CURRENCY, currency: "JPY", amount: "5" }] })).rejects.toThrow(
      "Actual payment 1: choose a currency from the list",
    );
    await expect(saveActualPayments(staff, first.id, { entries: [{ method: NO_CURRENCY, currency: "", amount: "5" }] })).rejects.toThrow();
    await expect(saveActualPayments(staff, first.id, { entries: [{ method: "EFT", currency: "", amount: "5" }] })).rejects.toThrow();
    await expect(saveActualPayments(staff, first.id, { entries: [{ method: "Bank transfer", currency: "INR", amount: "" }] })).rejects.toThrow();
    await expect(saveActualPayments(staff, first.id, {})).rejects.toThrow();
    await expect(saveActualPayments(staff, "missing", { entries: [] })).rejects.toBeInstanceOf(NotFoundError);
    expect(await entriesOf(first.id)).toHaveLength(0);
    expect(await apAudit(first.id)).toHaveLength(0);
  });

  it("on an account without a currency: refuses a turned-off currency for new entries but keeps and edits entries already saved with it", async () => {
    const { staff, first } = await setup("inactive");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "inactive-super@example.com"));
    const [kept] = await saveActualPayments(staff, first.id, { entries: [{ method: NO_CURRENCY, currency: "GBP", amount: "100" }] });
    expect(kept.currency).toBe("GBP");
    await updateCurrency(superAdmin, "cur_gbp", { active: false });

    await expect(
      saveActualPayments(staff, first.id, {
        entries: [
          { id: kept.id, method: NO_CURRENCY, currency: "GBP", amount: "100" },
          { method: NO_CURRENCY, currency: "GBP", amount: "5" },
        ],
      }),
    ).rejects.toThrow("Actual payment 2: choose a currency from the list");

    const edited = await saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: NO_CURRENCY, currency: "GBP", amount: "150" }] });
    expect(edited).toEqual([{ id: kept.id, method: NO_CURRENCY, currency: "GBP", amount: "150.00" }]);

    // Switching it to an active currency works; switching back to GBP then does not.
    const switched = await saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: NO_CURRENCY, currency: "EUR", amount: "150" }] });
    expect(switched[0].currency).toBe("EUR");
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: NO_CURRENCY, currency: "GBP", amount: "150" }] }),
    ).rejects.toThrow("Actual payment 1: choose a currency from the list");
  });

  it("rejects an id from another instalment, an unknown id, or the same id twice", async () => {
    const { staff, first, second } = await setup("ids");
    const [other] = await saveActualPayments(staff, second.id, { entries: [{ method: "Wire", currency: "USD", amount: "1" }] });
    const [mine] = await saveActualPayments(staff, first.id, { entries: [{ method: "Wire", currency: "USD", amount: "2" }] });
    for (const entries of [
      [{ id: other.id, method: "Wire", currency: "USD", amount: "1" }],
      [{ id: "not-a-real-id", currency: "USD", amount: "1" }],
      [
        { id: mine.id, method: "Wire", currency: "USD", amount: "2" },
        { id: mine.id, method: "Wire", currency: "USD", amount: "3" },
      ],
    ]) {
      await expect(saveActualPayments(staff, first.id, { entries })).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await saveActualPayments(staff, second.id, { entries: [{ id: other.id, method: "Wire", currency: "USD", amount: "1" }] })).toEqual([
      { id: other.id, method: "Wire", currency: "USD", amount: "1.00" },
    ]);
    expect((await entriesOf(first.id)).map((row) => row.id)).toEqual([mine.id]);
  });

  it("needs payment:record: Accounts Staff and Admin can, Viewer and a currency-only role cannot", async () => {
    const { admin, first } = await setup("perm");
    expect(admin.permissions).toContain("payment:record");
    expect(await saveActualPayments(admin, first.id, { entries: [{ method: "EFT", currency: "CAD", amount: "1" }] })).toHaveLength(1);

    const viewer = asActor(await makeUser("VIEWER", "perm-viewer@example.com"));
    await expect(saveActualPayments(viewer, first.id, { entries: [] })).rejects.toBeInstanceOf(ForbiddenError);
    const role = await makeRole("Currency only", ["currency:manage"]);
    const currencyOnly = asActor(await makeUser({ roleId: role.id }, "perm-currency@example.com"));
    await expect(saveActualPayments(currencyOnly, first.id, { entries: [] })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await entriesOf(first.id)).toHaveLength(1);
  });

  it("is refused when the consultant is archived, the plan is cancelled or closed early, or the instalment is waived", async () => {
    const entries = [{ method: "Bank transfer", currency: "INR", amount: "10" }];

    const archived = await setup("arch");
    await setConsultantArchived(archived.admin, archived.consultant.id, true);
    await expect(saveActualPayments(archived.staff, archived.first.id, { entries })).rejects.toThrow(/archived/);

    await resetDb();
    const cancelled = await setup("cancel");
    await updatePlan(cancelled.admin, cancelled.plan.id, { status: "CANCELLED" });
    await expect(saveActualPayments(cancelled.staff, cancelled.first.id, { entries })).rejects.toThrow(/plan is closed/);

    await resetDb();
    const closed = await setup("closed");
    await closePlanEarly(closed.admin, closed.plan.id, { reason: "SETTLEMENT", notes: "Agreed", closureDate: "2026-02-15" });
    await expect(saveActualPayments(closed.staff, closed.first.id, { entries })).rejects.toThrow(/plan is closed/);

    await resetDb();
    const waived = await setup("waived");
    await prisma.instalment.update({ where: { id: waived.first.id }, data: { waived: true } });
    await expect(saveActualPayments(waived.staff, waived.first.id, { entries })).rejects.toThrow(/written off/);
    // The other instalments of that plan still accept entries.
    expect(await saveActualPayments(waived.staff, waived.second.id, { entries })).toHaveLength(1);
    expect(await prisma.actualPayment.count({ where: { instalmentId: waived.first.id } })).toBe(0);
  });

  it("PUT /api/instalments/:id/actual-payments: 401, 403, 400 and { entries } on success", async () => {
    const { staff, first } = await setup("route");
    const call = (body: unknown) =>
      saveRoute(jsonRequest(`/api/instalments/${first.id}/actual-payments`, "PUT", body), params({ id: first.id }));

    expect((await call({ entries: [] })).status).toBe(401);
    await signInAs(await makeUser("VIEWER", "route-viewer@example.com"));
    expect((await call({ entries: [] })).status).toBe(403);

    await signInAs(staff);
    // Entries need a received amount above zero on the payment.
    await recordPayment(staff, first.id, { amountReceived: "500.00", dateReceived: "2026-03-02" });
    const ok = await call({ entries: [{ method: "Bank transfer", currency: "INR", amount: "50,000" }] });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { entries: { id: string; method: string | null; currency: string; amount: string }[] };
    expect(body).toEqual({ entries: [{ id: expect.any(String), method: "Bank transfer", currency: "INR", amount: "50000.00" }] });

    const noMethod = await call({ entries: [{ method: "", currency: "INR", amount: "1" }] });
    expect(noMethod.status).toBe(400);
    expect(await noMethod.json()).toEqual({ error: "Actual payment 1: choose an account from the list" });

    const bad = await call({ entries: [{ method: NO_CURRENCY, currency: "XYZ", amount: "1" }] });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Actual payment 1: choose a currency from the list" });
    const malformed = await saveRoute(
      new Request(`http://localhost/api/instalments/${first.id}/actual-payments`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: "{",
      }),
      params({ id: first.id }),
    );
    expect(malformed.status).toBe(400);
    const missing = await saveRoute(jsonRequest("/api/instalments/nope/actual-payments", "PUT", { entries: [] }), params({ id: "nope" }));
    expect(missing.status).toBe(404);
  });
});

describe("reference only", () => {
  it("leaves a confirmed payment, its plan and every total byte-for-byte unchanged", async () => {
    const { admin, staff, consultant, plan, first } = await setup("ref");
    await recordPayment(staff, first.id, { amountReceived: "1000.00", dateReceived: "2026-03-02", method: "EFT" });
    await verifyPayment(admin, first.id, { decision: "confirm" });

    const snapshot = async () => {
      const month = await listMonthInstalments("2026-03");
      const consultantView = await getConsultant(consultant.id);
      const queue = await listVerificationQueue({ status: "CONFIRMED" });
      return {
        instalments: await prisma.instalment.findMany({ where: { planId: plan.id }, orderBy: { sequence: "asc" } }),
        plan: await prisma.paymentPlan.findUniqueOrThrow({ where: { id: plan.id } }),
        consultant: await prisma.consultant.findUniqueOrThrow({ where: { id: consultant.id } }),
        month: month.map(withoutEntries),
        monthSummary: summarizeMonth(month),
        consultantView: {
          ...consultantView!,
          plans: consultantView!.plans.map((row) => ({
            ...row,
            instalments: row.instalments.map(withoutEntries),
          })),
        },
        overview: await getOverview(),
        reports: (
          await Promise.all([
            ...(["received", "missed", "all", "closed"] as const).map((view) => runReport({ view, basis: "due" })),
            runReport({ view: "received", basis: "received", from: "2026-03-01", to: "2026-03-31" }),
          ])
        ).map((report) => ({ ...withoutTimestamp(report), rows: report.rows.map(withoutEntries) })),
        queue: { ...queue, rows: queue.rows.map(withoutEntries) },
        syncJobs: await prisma.syncJob.count(),
        otherAudit: await prisma.auditLog.count({ where: { NOT: { entityType: "ActualPayment" } } }),
      };
    };

    const before = await snapshot();
    expect(before.instalments[0]).toMatchObject({
      amountReceivedCents: 100_000,
      verificationStatus: "CONFIRMED",
      recordedById: staff.id,
      verifiedById: admin.id,
    });

    const saved = await saveActualPayments(staff, first.id, {
      entries: [
        { method: "Bank transfer", currency: "INR", amount: "60,000" },
        { method: "Wire", currency: "USD", amount: "999999" },
        { method: "EFT", currency: "CAD", amount: "123456.78" },
      ],
    });
    await saveActualPayments(staff, first.id, {
      entries: [{ id: saved[2].id, method: "EFT", currency: "CAD", amount: "5" }, { id: saved[0].id, method: "Bank transfer", currency: "INR", amount: "60000" }],
    });

    const after = await snapshot();
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));

    // The entries are visible where the UI reads them, in order.
    const month = await listMonthInstalments("2026-03");
    const expected = [
      { id: saved[2].id, method: "EFT", currency: "CAD", amount: "5.00" },
      { id: saved[0].id, method: "Bank transfer", currency: "INR", amount: "60000.00" },
    ];
    expect(month.find((row) => row.instalmentId === first.id)?.actualPayments).toEqual(expected);
    // Reports and the verification queue show them too (display only; totals checked above).
    const report = await runReport({ view: "all", basis: "due" });
    expect(report.rows.find((row) => row.instalmentId === first.id)?.actualPayments).toEqual(expected);
    expect(report.rows.find((row) => row.instalmentId !== first.id)?.actualPayments).toEqual([]);
    const queue = await listVerificationQueue({ status: "CONFIRMED" });
    expect(queue.rows.find((row) => row.instalmentId === first.id)?.actualPayments).toEqual(expected);
    // The overview does not load them.
    expect((await getOverview()).missed.every((row) => row.actualPayments.length === 0)).toBe(true);
    const consultantView = await getConsultant(consultant.id);
    const instalments = consultantView!.plans[0].instalments;
    expect(instalments[0].actualPayments.map((row) => row.amount)).toEqual(["5.00", "60000.00"]);
    expect(instalments[1].actualPayments).toEqual([]);
    expect((await actualPaymentsFor([first.id, instalments[1].id])).get(first.id)?.map((row) => row.currency)).toEqual([
      "CAD",
      "INR",
    ]);
  });

  it("goes with its instalment when the plan is deleted", async () => {
    const { staff, first, plan } = await setup("cascade");
    await saveActualPayments(staff, first.id, { entries: [{ method: "Bank transfer", currency: "INR", amount: "1" }] });
    await prisma.paymentPlan.delete({ where: { id: plan.id } });
    expect(await prisma.actualPayment.count()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Each entry's own account
// ---------------------------------------------------------------------------

describe("actual payment accounts", () => {
  it("requires an active account from the list for every new entry", async () => {
    const { staff, first } = await setup("method-new");
    for (const [entries, message] of [
      [[{ currency: "INR", amount: "1" }], "Actual payment 1: choose an account from the list"],
      [[{ method: null, currency: "INR", amount: "1" }], "Actual payment 1: choose an account from the list"],
      [[{ method: "   ", currency: "INR", amount: "1" }], "Actual payment 1: choose an account from the list"],
      [
        [
          { method: "Bank transfer", currency: "INR", amount: "1" },
          { method: "Bitcoin", currency: "INR", amount: "1" },
        ],
        "Actual payment 2: choose an account from the list",
      ],
      // LIKE wildcards are not wildcards here.
      [[{ method: "E%", currency: "INR", amount: "1" }], "Actual payment 1: choose an account from the list"],
    ] as const) {
      await expect(saveActualPayments(staff, first.id, { entries })).rejects.toThrow(message);
    }
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ method: "x".repeat(41), currency: "INR", amount: "1" }] }),
    ).rejects.toThrow("Choose an account from the list");
    expect(await entriesOf(first.id)).toHaveLength(0);
    expect(await apAudit(first.id)).toHaveLength(0);

    // Case-insensitive, stored with the list's spelling.
    const [saved] = await saveActualPayments(staff, first.id, { entries: [{ method: "bank TRANSFER", currency: "INR", amount: "1" }] });
    expect(saved.method).toBe("Bank transfer");
  });

  it("refuses a turned-off method for new entries but keeps entries already saved with it", async () => {
    const { staff, first } = await setup("method-off");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "method-off-super@example.com"));
    const [kept] = await saveActualPayments(staff, first.id, { entries: [{ method: "Cheque", currency: "CAD", amount: "10" }] });
    await updatePaymentMethod(superAdmin, "pm_cheque", { active: false });

    await expect(
      saveActualPayments(staff, first.id, {
        entries: [
          { id: kept.id, method: "Cheque", currency: "CAD", amount: "10" },
          { method: "Cheque", currency: "CAD", amount: "5" },
        ],
      }),
    ).rejects.toThrow("Actual payment 2: choose an account from the list");

    // Kept as stored while the amount is edited.
    expect(await saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: "Cheque", currency: "CAD", amount: "12" }] })).toEqual([
      { id: kept.id, method: "Cheque", currency: "CAD", amount: "12.00" },
    ]);
    // A different spelling of a turned-off method is not "unchanged".
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: "cheque", currency: "CAD", amount: "12" }] }),
    ).rejects.toThrow("Actual payment 1: choose an account from the list");
    // An entry that has a method cannot be cleared.
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: "", currency: "CAD", amount: "12" }] }),
    ).rejects.toThrow("Actual payment 1: choose an account from the list");

    // Switching to an active method works; switching back to the turned-off one does not.
    const [switched] = await saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: "wire", currency: "CAD", amount: "12" }] });
    expect(switched).toMatchObject({ method: "Wire", currency: "USD" });
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: "Cheque", currency: "USD", amount: "12" }] }),
    ).rejects.toThrow("Actual payment 1: choose an account from the list");
  });

  it("keeps the old name on entries when a method is renamed, and still accepts it for them", async () => {
    const { staff, first } = await setup("method-rename");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "method-rename-super@example.com"));
    const [kept] = await saveActualPayments(staff, first.id, { entries: [{ method: "Interac", currency: "CAD", amount: "10" }] });
    await updatePaymentMethod(superAdmin, "pm_interac", { name: "Interac e-Transfer" });
    expect((await entriesOf(first.id))[0].method).toBe("Interac");
    expect(await saveActualPayments(staff, first.id, { entries: [{ id: kept.id, method: "Interac", currency: "CAD", amount: "11" }] })).toEqual([
      { id: kept.id, method: "Interac", currency: "CAD", amount: "11.00" },
    ]);
    await expect(saveActualPayments(staff, first.id, { entries: [{ method: "Interac", currency: "CAD", amount: "1" }] })).rejects.toThrow(
      "Actual payment 1: choose an account from the list",
    );
  });

  it("requires an account on legacy entries saved without one before they can be saved again", async () => {
    const { staff, first } = await setup("method-legacy");
    const legacy = await prisma.actualPayment.create({ data: { instalmentId: first.id, currency: "INR", amount: "500" } });
    const [listed] = (await actualPaymentsFor([first.id])).get(first.id)!;
    expect(listed).toEqual({ id: legacy.id, method: null, currency: "INR", amount: "500.00" });

    // Saving it without an account (null, blank or missing) is refused and changes nothing.
    for (const method of [null, "", undefined]) {
      await expect(
        saveActualPayments(staff, first.id, { entries: [{ id: legacy.id, method, currency: "INR", amount: "500" }] }),
      ).rejects.toThrow("Actual payment 1: choose an account from the list");
    }
    expect(await apAudit(first.id)).toHaveLength(0);

    // Giving it an account must use the list.
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ id: legacy.id, method: "Venmo", currency: "INR", amount: "600" }] }),
    ).rejects.toThrow("Actual payment 1: choose an account from the list");
    const [given] = await saveActualPayments(staff, first.id, { entries: [{ id: legacy.id, method: "Bank transfer", currency: "INR", amount: "600" }] });
    expect(given).toMatchObject({ method: "Bank transfer", currency: "INR" });
    expect((await apAudit(first.id)).at(-1)?.summary).toBe(
      "Changed actual payment on instalment 1 for Charvi from INR 500.00 to Bank transfer · INR 600.00",
    );
  });

  it("enforces the method shape in the database too", async () => {
    const { first } = await setup("method-db");
    await expect(prisma.actualPayment.create({ data: { instalmentId: first.id, method: "  ", currency: "INR", amount: "1" } })).rejects.toThrow();
    await expect(
      prisma.actualPayment.create({ data: { instalmentId: first.id, method: "x".repeat(41), currency: "INR", amount: "1" } }),
    ).rejects.toThrow();
    expect(await prisma.actualPayment.create({ data: { instalmentId: first.id, method: "x".repeat(40), currency: "INR", amount: "1" } })).toBeTruthy();
  });

  it("migration backfill: entries take their payment's method; nothing else changes", async () => {
    const { staff, first, second, plan } = await setup("backfill");
    const third = plan.instalments[2];
    await recordPayment(staff, first.id, { amountReceived: "1000", dateReceived: "2026-03-02", method: "Wire", reference: "W-1", notes: "n" });
    await recordPayment(staff, second.id, { amountReceived: "1000", dateReceived: "2026-04-02" }); // no method
    // Entries as they were before the column existed (no method), plus one that already has one.
    await prisma.actualPayment.createMany({
      data: [
        { id: "bf1", instalmentId: first.id, currency: "INR", amount: "1", position: 0 },
        { id: "bf2", instalmentId: first.id, currency: "USD", amount: "2", position: 1 },
        { id: "bf3", instalmentId: second.id, currency: "USD", amount: "3" },
        { id: "bf4", instalmentId: third.id, method: "Cash", currency: "USD", amount: "4" },
      ],
    });
    await prisma.instalment.update({ where: { id: third.id }, data: { method: "Cheque" } });
    const instalmentsBefore = await prisma.instalment.findMany({ orderBy: { id: "asc" } });

    // Run the migration's own UPDATE statement.
    const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261206120000_actual_payment_method/migration.sql"), "utf8");
    const update = /UPDATE "ActualPayment"[\s\S]*?;/.exec(sql)?.[0];
    expect(update).toBeTruthy();
    await prisma.$executeRawUnsafe(update!);

    const methods = Object.fromEntries((await prisma.actualPayment.findMany()).map((row) => [row.id, row.method]));
    expect(methods).toEqual({ bf1: "Wire", bf2: "Wire", bf3: null, bf4: "Cash" });
    expect(await prisma.instalment.findMany({ orderBy: { id: "asc" } })).toEqual(instalmentsBefore);
  });

  it("counts entries in a method's usage and blocks deleting a method only entries use", async () => {
    const { staff, first, second } = await setup("method-usage");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "method-usage-super@example.com"));
    const usage = async () => Object.fromEntries((await listPaymentMethods(superAdmin)).map((row) => [row.name, row.usageCount]));

    // Only an entry uses Cash.
    await saveActualPayments(staff, first.id, { entries: [{ method: "Cash", currency: "USD", amount: "1" }] });
    expect((await usage()).Cash).toBe(1);
    await expect(deletePaymentMethod(superAdmin, "pm_cash")).rejects.toThrow("This account is used by 1 payment. Turn it off instead.");

    // A payment counts once however many of its entries (and its own method) use the name.
    await recordPayment(staff, first.id, { amountReceived: "1000", dateReceived: "2026-03-02", method: "Cash" });
    await saveActualPayments(staff, first.id, {
      entries: [
        { id: (await entriesOf(first.id))[0].id, method: "Cash", currency: "USD", amount: "1" },
        { method: "Cash", currency: "USD", amount: "2" },
      ],
    });
    await saveActualPayments(staff, second.id, { entries: [{ method: "Cash", currency: "USD", amount: "1" }] });
    expect((await usage()).Cash).toBe(2);
    await expect(deletePaymentMethod(superAdmin, "pm_cash")).rejects.toThrow("This account is used by 2 payments. Turn it off instead.");
    expect((await updatePaymentMethod(superAdmin, "pm_cash", { active: false })).usageCount).toBe(2);
    expect((await usage()).Wire).toBe(0);

    // Renaming does not rewrite entries, so the renamed method no longer counts them.
    await updatePaymentMethod(superAdmin, "pm_cash", { active: true });
    expect((await updatePaymentMethod(superAdmin, "pm_cash", { name: "Cash (office)" })).usageCount).toBe(0);
    expect(await prisma.actualPayment.count({ where: { method: "Cash" } })).toBe(3);

    // Once nothing uses a method it can be deleted.
    await saveActualPayments(staff, second.id, { entries: [{ method: "Other", currency: "USD", amount: "1" }] });
    await saveActualPayments(staff, second.id, { entries: [] });
    expect((await usage()).Other).toBe(0);
    await deletePaymentMethod(superAdmin, "pm_other");
    expect(await prisma.paymentMethod.count({ where: { id: "pm_other" } })).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Each entry's currency comes from its account
// ---------------------------------------------------------------------------

describe("actual payment currency comes from the account", () => {
  it("stores the account's currency whatever currency the client sends", async () => {
    const { staff, first } = await setup("acct-cur");
    const added = await saveActualPayments(staff, first.id, {
      entries: [
        { method: "EFT", currency: "INR", amount: "10" },
        { method: "wire", currency: "eur", amount: "20" },
        { method: "Bank transfer", currency: "JPY", amount: "30" }, // not even in the list
        { method: "SEPA", currency: "GBP", amount: "40" },
      ],
    });
    expect(added.map(({ method, currency }) => [method, currency])).toEqual([
      ["EFT", "CAD"],
      ["Wire", "USD"],
      ["Bank transfer", "INR"],
      ["SEPA", "EUR"],
    ]);
    expect((await entriesOf(first.id)).map((row) => row.currency)).toEqual(["CAD", "USD", "INR", "EUR"]);
    expect((await apAudit(first.id)).map((row) => row.summary)).toContain("Added actual payment EFT · CAD 10.00 to instalment 1 for Charvi");

    // Moving a saved entry to another account moves it to that account's currency.
    const [moved] = await saveActualPayments(staff, first.id, { entries: [{ id: added[0].id, method: "Bank transfer", currency: "CAD", amount: "10" }] });
    expect(moved).toEqual({ id: added[0].id, method: "Bank transfer", currency: "INR", amount: "10.00" });
    expect((await apAudit(first.id)).at(-1)?.summary).toBe(
      "Changed actual payment on instalment 1 for Charvi from EFT · CAD 10.00 to Bank transfer · INR 10.00",
    );

    // A saved entry on an active account follows the account's current currency.
    await prisma.paymentMethod.update({ where: { id: "pm_bank_transfer" }, data: { currency: "GBP" } });
    const [resaved] = await saveActualPayments(staff, first.id, { entries: [{ id: added[0].id, method: "Bank transfer", currency: "INR", amount: "10" }] });
    expect(resaved.currency).toBe("GBP");
  });

  it("keeps the saved currency on an entry whose own account is no longer configured, even a turned-off currency", async () => {
    const { staff, first } = await setup("acct-kept");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "acct-kept-super@example.com"));
    const [gbp, cad] = await saveActualPayments(staff, first.id, {
      entries: [
        { method: "UK transfer", currency: "GBP", amount: "100" },
        { method: "Interac", currency: "CAD", amount: "10" },
      ],
    });
    // UK transfer and its currency are turned off; Interac is renamed and moved to USD.
    await updatePaymentMethod(superAdmin, "pm_uk", { active: false });
    await updateCurrency(superAdmin, "cur_gbp", { active: false });
    await updatePaymentMethod(superAdmin, "pm_interac", { name: "Interac e-Transfer", currency: "USD" });

    const kept = await saveActualPayments(staff, first.id, {
      entries: [
        { id: gbp.id, method: "UK transfer", currency: "GBP", amount: "101" },
        { id: cad.id, method: "Interac", currency: "CAD", amount: "11" },
      ],
    });
    expect(kept).toEqual([
      { id: gbp.id, method: "UK transfer", currency: "GBP", amount: "101.00" },
      { id: cad.id, method: "Interac", currency: "CAD", amount: "11.00" },
    ]);

    // Other turned-off currencies are still refused for those entries.
    await updateCurrency(superAdmin, "cur_eur", { active: false });
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ id: cad.id, method: "Interac", currency: "EUR", amount: "11" }] }),
    ).rejects.toThrow("Actual payment 1: choose a currency from the list");
    // A new entry cannot use the turned-off account at all.
    await expect(
      saveActualPayments(staff, first.id, { entries: [{ method: "UK transfer", currency: "GBP", amount: "1" }] }),
    ).rejects.toThrow("Actual payment 1: choose an account from the list");
    expect((await entriesOf(first.id)).map((row) => [row.method, row.currency])).toEqual([
      ["UK transfer", "GBP"],
      ["Interac", "CAD"],
    ]);
  });

  it("rejects an inactive or unknown currency only on an account without a currency, unless the entry was saved with it", async () => {
    const { staff, first, second } = await setup("acct-none");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "acct-none-super@example.com"));
    const [saved] = await saveActualPayments(staff, first.id, { entries: [{ method: NO_CURRENCY, currency: "INR", amount: "5" }] });
    expect(saved.currency).toBe("INR");
    await updateCurrency(superAdmin, "cur_inr", { active: false });

    // Accounts with a currency: the sent currency is ignored, so it is never refused.
    const withCurrency = await saveActualPayments(staff, second.id, {
      entries: [
        { method: "EFT", currency: "INR", amount: "1" }, // turned off
        { method: "EFT", currency: "XYZ", amount: "1" }, // unknown
      ],
    });
    expect(withCurrency.map((row) => row.currency)).toEqual(["CAD", "CAD"]);

    // The account without a currency: only active currencies, or the entry's own saved one.
    for (const currency of ["XYZ", "INR"]) {
      await expect(
        saveActualPayments(staff, first.id, { entries: [{ id: saved.id, method: NO_CURRENCY, currency: "INR", amount: "5" }, { method: NO_CURRENCY, currency, amount: "1" }] }),
      ).rejects.toThrow("Actual payment 2: choose a currency from the list");
    }
    const ok = await saveActualPayments(staff, first.id, {
      entries: [
        { id: saved.id, method: NO_CURRENCY, currency: "INR", amount: "6" },
        { method: NO_CURRENCY, currency: "usd", amount: "1" },
      ],
    });
    expect(ok.map(({ method, currency, amount }) => [method, currency, amount])).toEqual([
      [NO_CURRENCY, "INR", "6.00"],
      [NO_CURRENCY, "USD", "1.00"],
    ]);
  });
});

describe("payment save without method and reference", () => {
  it("keeps the stored method and reference when the PATCH omits them", async () => {
    const { admin, staff, first } = await setup("patch");
    const superAdmin = asActor(await makeUser("SUPER_ADMIN", "patch-super@example.com"));
    await recordPayment(staff, first.id, {
      amountReceived: "1000.00",
      dateReceived: "2026-03-02",
      method: "Cheque",
      reference: "CHQ-77",
      notes: "first",
    });
    await saveActualPayments(staff, first.id, { entries: [{ method: "Cheque", currency: "CAD", amount: "1000" }] });
    await verifyPayment(admin, first.id, { decision: "confirm" });
    // Even a method that has since been turned off stays.
    await updatePaymentMethod(superAdmin, "pm_cheque", { active: false });
    const before = await prisma.instalment.findUniqueOrThrow({ where: { id: first.id } });

    // Same amount and date, no method/reference keys: nothing changes, it stays confirmed.
    await signInAs(staff);
    const same = await paymentRoute(
      jsonRequest(`/api/instalments/${first.id}`, "PATCH", { amountReceived: "1000.00", dateReceived: "2026-03-02", notes: "first" }),
      params({ id: first.id }),
    );
    expect(same.status).toBe(200);
    const unchanged = await prisma.instalment.findUniqueOrThrow({ where: { id: first.id } });
    expect({ ...unchanged, updatedAt: null, updatedById: null }).toEqual({ ...before, updatedAt: null, updatedById: null });

    // Notes change only: method and reference keep their stored values.
    const res = await paymentRoute(
      jsonRequest(`/api/instalments/${first.id}`, "PATCH", { amountReceived: "1000.00", dateReceived: "2026-03-02", notes: "second" }),
      params({ id: first.id }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { method: string | null; reference: string | null; notes: string | null };
    expect(body).toMatchObject({ method: "Cheque", reference: "CHQ-77", notes: "second" });
    const after = await prisma.instalment.findUniqueOrThrow({ where: { id: first.id } });
    expect(after).toMatchObject({
      method: "Cheque",
      reference: "CHQ-77",
      notes: "second",
      amountReceivedCents: before.amountReceivedCents,
      dateReceived: before.dateReceived,
    });
    setToken(undefined);
  });
});

describe("exports show the entries in one appended column", () => {
  const CSV_HEADERS = [
    "Consultant",
    "Phone",
    "Email",
    "Currency",
    "Plan",
    "Instalment",
    "Due date",
    "Amount due",
    "Amount received",
    "Outstanding",
    "Date received",
    "Account",
    "Reference",
    "Status",
    "Notes",
    "Verification",
    "Recorded by",
    "Verified by",
    "Verified at",
    "Rejection reason",
    "Proof count",
    "Proof links",
    "Closure status",
    "Closure reason",
    "Closure date",
    "Closed by",
    "Written-off amount",
    "Actual payments",
  ];

  /** Entries for the first instalment: a legacy one without a method, then two with. */
  async function withEntries(prefix: string) {
    const ctx = await setup(prefix);
    await recordPayment(ctx.staff, ctx.first.id, { amountReceived: "1000", dateReceived: "2026-03-02", method: "EFT" });
    await prisma.paymentMethod.create({ data: { name: "MIG USA", currency: "USD", sortOrder: 80 } });
    await saveActualPayments(ctx.staff, ctx.first.id, {
      entries: [
        { method: "MIG USA", currency: "USD", amount: "1000" },
        { method: "Interac", currency: "CAD", amount: "12,345.6" },
      ],
    });
    // A legacy entry saved before entries had an account sits between them (exports still show it).
    await prisma.actualPayment.updateMany({ where: { instalmentId: ctx.first.id, method: "Interac" }, data: { position: 2 } });
    await prisma.actualPayment.create({ data: { instalmentId: ctx.first.id, currency: "INR", amount: "500", position: 1 } });
    return ctx;
  }
  const TEXT = "MIG USA USD 1000.00; INR 500.00; Interac CAD 12345.60";

  it("CSV: every existing column in place, Actual payments last, totals unchanged", async () => {
    await withEntries("csv");
    const report = await runReport({ view: "all", basis: "due" });
    const csv = reportToCsv(report.rows, report.totals);
    const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toBe(CSV_HEADERS.join(","));
    const firstLine = lines.find((line) => line.startsWith("Charvi,") && line.includes(",2026-03-01,"))!;
    expect(firstLine.endsWith(`,${TEXT}`)).toBe(true);
    expect(firstLine.split(",")).toHaveLength(CSV_HEADERS.length);
    const secondLine = lines.find((line) => line.startsWith("Charvi,") && line.includes(",2026-04-01,"))!;
    expect(secondLine.endsWith(",0.00,")).toBe(true);
    const totalLines = lines.filter((line) => line.startsWith("TOTAL "));
    expect(totalLines.map((line) => line.split(",").length)).toEqual([CSV_HEADERS.length, CSV_HEADERS.length]);
    // The CAD received total is the payment only (1000.00), never the entries.
    expect(totalLines.find((line) => line.startsWith("TOTAL CAD"))!.split(",")[8]).toBe("1000.00");
    expect(report.totals.CAD.receivedCents).toBe(100_000);
  });

  it("Google Sheets mirror: Actual payments appended to Instalments and Payments", async () => {
    const { first, second } = await withEntries("sheets");
    const { instalmentRows, paymentRows } = await loadMirrorRows();
    expect(instalmentRows[0]).toHaveLength(32);
    expect(instalmentRows[0].slice(-3)).toEqual(["writtenOff", "updatedAt", "actualPayments"]);
    expect(paymentRows[0]).toHaveLength(28);
    expect(paymentRows[0].slice(-3)).toEqual(["closedBy", "writtenOff", "actualPayments"]);
    expect(instalmentRows.find((row) => row[0] === first.id)?.at(-1)).toBe(TEXT);
    expect(instalmentRows.find((row) => row[0] === second.id)?.at(-1)).toBe("");
    const payment = paymentRows.find((row) => row[0] === first.id)!;
    expect(payment).toHaveLength(28);
    expect(payment.at(-1)).toBe(TEXT);
    // Existing columns keep their positions (account, amountReceived); the method column is
    // headed "account" now, in the same place.
    expect(paymentRows[0][11]).toBe("account");
    expect(instalmentRows[0][14]).toBe("account");
    expect(payment[11]).toBe("EFT");
    expect(payment[9]).toBe("1000.00");
  });
});
