import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { ValidationError } from "@/lib/errors";
import { monthRange, todayISO } from "@/lib/dates";
import { BASE_CURRENCIES, isCurrencyCode, sortCurrencyCodes, withBaseCurrencies } from "@/lib/currency-order";
import { createConsultant, updateConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { getOverview, listConsultants, listVerificationQueue, reportToCsv, runReport } from "@/lib/queries";
import { filtersFromSearch } from "@/lib/report-filters";
import { POST as createConsultantRoute } from "@/app/api/consultants/route";
import { asActor, jsonRequest, makeUser, resetDb, signInAs } from "./helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => {
      const value = (globalThis as { __migToken?: string }).__migToken;
      return value ? { name: "mig_session", value } : undefined;
    },
    set: (_name: string, value: string) => {
      (globalThis as { __migToken?: string }).__migToken = value;
    },
    delete: () => {
      (globalThis as { __migToken?: string }).__migToken = undefined;
    },
  }),
}));

const MIGRATION = path.resolve(__dirname, "../prisma/migrations/20261208120000_dynamic_contract_currency/migration.sql");

beforeEach(async () => {
  await resetDb();
});

describe("currency order", () => {
  it("puts USD then CAD first, then the rest alphabetically, without duplicates", () => {
    expect(BASE_CURRENCIES).toEqual(["USD", "CAD"]);
    expect(sortCurrencyCodes(["INR", "CAD", "EUR", "USD", "INR", "AUD"])).toEqual(["USD", "CAD", "AUD", "EUR", "INR"]);
    expect(sortCurrencyCodes(["GBP", "CAD"])).toEqual(["CAD", "GBP"]);
    expect(sortCurrencyCodes([])).toEqual([]);
    expect(sortCurrencyCodes(new Set(["EUR", "AUD"]))).toEqual(["AUD", "EUR"]);
  });

  it("always includes USD and CAD with withBaseCurrencies", () => {
    expect(withBaseCurrencies([])).toEqual(["USD", "CAD"]);
    expect(withBaseCurrencies(["INR", "USD"])).toEqual(["USD", "CAD", "INR"]);
  });

  it("recognises three uppercase letters as a code", () => {
    expect(isCurrencyCode("INR")).toBe(true);
    for (const bad of ["inr", "IN", "INRR", " INR", "", undefined, null, 1]) expect(isCurrencyCode(bad)).toBe(false);
  });
});

describe("dynamic_contract_currency migration", () => {
  it("stores consultant and plan currency as text with a 3-letter CHECK, and drops the enum", async () => {
    const columns = await prisma.$queryRaw<{ table_name: string; data_type: string; is_nullable: string; column_default: string | null }[]>`
      SELECT table_name, data_type, is_nullable, column_default FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name = 'currency' AND table_name IN ('Consultant', 'PaymentPlan')
      ORDER BY table_name`;
    expect(columns).toEqual([
      { table_name: "Consultant", data_type: "text", is_nullable: "NO", column_default: null },
      { table_name: "PaymentPlan", data_type: "text", is_nullable: "NO", column_default: null },
    ]);
    const checks = await prisma.$queryRaw<{ conname: string }[]>`
      SELECT conname FROM pg_constraint WHERE conname IN ('Consultant_currency_check', 'PaymentPlan_currency_check') ORDER BY conname`;
    expect(checks.map((row) => row.conname)).toEqual(["Consultant_currency_check", "PaymentPlan_currency_check"]);
    const enumType = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_type t JOIN pg_namespace ns ON ns.oid = t.typnamespace
      WHERE t.typname = 'Currency' AND ns.nspname = current_schema()`;
    expect(enumType[0].n).toBe(0);

    await expect(prisma.consultant.create({ data: { name: "Lower", currency: "usd" } })).rejects.toThrow();
    await expect(prisma.consultant.create({ data: { name: "Long", currency: "USDX" } })).rejects.toThrow();
    const inr = await prisma.consultant.create({ data: { name: "Rupee", currency: "INR" } });
    await expect(
      prisma.paymentPlan.create({
        data: { consultantId: inr.id, label: "Bad", totalAmountCents: 1, currency: "in", firstPaymentDate: new Date("2026-01-01") },
      }),
    ).rejects.toThrow();
  });

  it("keeps existing USD and CAD values unchanged when the columns change type", async () => {
    // Replays the migration's own statements against a copy of the old shape (enum columns) in
    // a scratch schema, inside a transaction that is rolled back.
    const statements = readFileSync(MIGRATION, "utf8")
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .split(";")
      .map((statement) => statement.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(5);

    const rollback = new Error("rollback");
    let after: { kind: string; id: string; currency: string; type: string }[] = [];
    let rejectedLowercase = false;
    await expect(
      prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe(`CREATE SCHEMA "mig_currency_migration_test"`);
          await tx.$executeRawUnsafe(`SET LOCAL search_path TO "mig_currency_migration_test"`);
          await tx.$executeRawUnsafe(`CREATE TYPE "Currency" AS ENUM ('USD', 'CAD')`);
          await tx.$executeRawUnsafe(`CREATE TABLE "Consultant" ("id" TEXT PRIMARY KEY, "currency" "Currency" NOT NULL)`);
          await tx.$executeRawUnsafe(`CREATE TABLE "PaymentPlan" ("id" TEXT PRIMARY KEY, "currency" "Currency" NOT NULL)`);
          await tx.$executeRawUnsafe(`INSERT INTO "Consultant" VALUES ('c1', 'USD'), ('c2', 'CAD')`);
          await tx.$executeRawUnsafe(`INSERT INTO "PaymentPlan" VALUES ('p1', 'CAD'), ('p2', 'USD')`);
          for (const statement of statements) await tx.$executeRawUnsafe(statement);
          after = await tx.$queryRawUnsafe(`
            SELECT 'consultant' AS kind, "id", "currency", pg_typeof("currency")::text AS type FROM "Consultant"
            UNION ALL
            SELECT 'plan', "id", "currency", pg_typeof("currency")::text FROM "PaymentPlan"
            ORDER BY 1, 2`);
          await tx.$executeRawUnsafe(`SAVEPOINT bad_code`);
          try {
            await tx.$executeRawUnsafe(`INSERT INTO "Consultant" VALUES ('c3', 'usd')`);
          } catch {
            rejectedLowercase = true;
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT bad_code`);
          }
          throw rollback;
        },
        { timeout: 20_000 },
      ),
    ).rejects.toBe(rollback);

    expect(after).toEqual([
      { kind: "consultant", id: "c1", currency: "USD", type: "text" },
      { kind: "consultant", id: "c2", currency: "CAD", type: "text" },
      { kind: "plan", id: "p1", currency: "CAD", type: "text" },
      { kind: "plan", id: "p2", currency: "USD", type: "text" },
    ]);
    expect(rejectedLowercase).toBe(true);
    const leftover = await prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_namespace WHERE nspname = 'mig_currency_migration_test'`;
    expect(leftover[0].n).toBe(0);
  });
});

describe("consultant contract currency", () => {
  it("accepts any active currency from the list, trimmed and uppercased; plans inherit it", async () => {
    const admin = asActor(await makeUser("ADMIN", "cc-admin@example.com"));
    const inr = await createConsultant(admin, { name: "Rupee Person", currency: " inr " });
    expect(inr.currency).toBe("INR");
    const plan = await createPlan(admin, inr.id, { label: "INR plan", instalments: [{ dueDate: "2027-01-01", amountCents: 500_000 }] });
    expect(plan.currency).toBe("INR");
    expect(await createConsultant(admin, { name: "Euro Person", currency: "EUR" })).toMatchObject({ currency: "EUR" });
  });

  it("rejects a code that is not in the list, turned off, or malformed", async () => {
    const admin = asActor(await makeUser("ADMIN", "cc-reject@example.com"));
    await prisma.paymentCurrency.update({ where: { code: "GBP" }, data: { active: false } });
    for (const currency of ["XYZ", "GBP", "US", "", undefined, 5]) {
      await expect(createConsultant(admin, { name: "Nope Person", currency })).rejects.toThrow("Choose a currency from the list");
    }
    expect(await prisma.consultant.count()).toBe(0);
  });

  it("on edit keeps an unchanged currency even if turned off, and otherwise needs an active one", async () => {
    const admin = asActor(await makeUser("ADMIN", "cc-edit@example.com"));
    const consultant = await createConsultant(admin, { name: "Pound Person", currency: "GBP" });
    await prisma.paymentCurrency.update({ where: { code: "GBP" }, data: { active: false } });

    expect(await updateConsultant(admin, consultant.id, { name: "Pound Person 2", currency: "gbp" })).toMatchObject({
      name: "Pound Person 2",
      currency: "GBP",
    });
    await expect(updateConsultant(admin, consultant.id, { name: "Pound Person", currency: "XYZ" })).rejects.toThrow(
      "Choose a currency from the list",
    );
    await prisma.paymentCurrency.update({ where: { code: "INR" }, data: { active: false } });
    await expect(updateConsultant(admin, consultant.id, { name: "Pound Person", currency: "INR" })).rejects.toThrow(
      "Choose a currency from the list",
    );
    // Moving to an active currency is fine; moving back to the turned-off one is not.
    expect(await updateConsultant(admin, consultant.id, { name: "Pound Person", currency: "EUR" })).toMatchObject({ currency: "EUR" });
    await expect(updateConsultant(admin, consultant.id, { name: "Pound Person", currency: "GBP" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect((await prisma.consultant.findUniqueOrThrow({ where: { id: consultant.id } })).currency).toBe("EUR");
  });

  it("stays fixed once a payment plan exists", async () => {
    const admin = asActor(await makeUser("ADMIN", "cc-lock@example.com"));
    const consultant = await createConsultant(admin, { name: "Locked Person", currency: "INR" });
    await createPlan(admin, consultant.id, { label: "Locks it", instalments: [{ dueDate: "2027-01-01", amountCents: 100 }] });
    await expect(updateConsultant(admin, consultant.id, { name: "Locked Person", currency: "USD" })).rejects.toThrow(
      "Currency stays fixed once a payment plan exists.",
    );
    expect(await updateConsultant(admin, consultant.id, { name: "Locked Person", currency: "INR", notes: "ok" })).toMatchObject({
      currency: "INR",
      notes: "ok",
    });
  });

  it("returns the message as a 400 from POST /api/consultants", async () => {
    await signInAs(await makeUser("ADMIN", "cc-api@example.com"));
    const bad = await createConsultantRoute(jsonRequest("/api/consultants", "POST", { name: "Api Person", currency: "XYZ" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Choose a currency from the list" });
    const good = await createConsultantRoute(jsonRequest("/api/consultants", "POST", { name: "Api Person", currency: "inr" }));
    expect(good.status).toBe(201);
    expect(await good.json()).toMatchObject({ currency: "INR" });
  });
});

describe("totals with a third currency", () => {
  async function setup() {
    const admin = asActor(await makeUser("ADMIN", "tot-admin@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "tot-staff@example.com"));
    const { start } = monthRange(todayISO().slice(0, 7));
    const make = async (name: string, currency: string, amountCents: number, received?: string) => {
      const consultant = await createConsultant(admin, { name, currency });
      const plan = await createPlan(admin, consultant.id, { label: `${name} plan`, instalments: [{ dueDate: start, amountCents }] });
      if (received) await recordPayment(staff, plan.instalments[0].id, { amountReceived: received, dateReceived: start });
      return plan;
    };
    await make("Usd Person", "USD", 10_000, "40.00");
    await make("Cad Person", "CAD", 20_000, "200.00");
    await make("Inr Person", "INR", 5_000_000, "10000.00");
    return { start };
  }

  it("gives INR its own report bucket; USD and CAD are unchanged and nothing is summed across codes", async () => {
    const { start } = await setup();
    const report = await runReport({ view: "all", basis: "due", from: start, to: start });
    expect(Object.keys(report.totals)).toEqual(["USD", "CAD", "INR"]);
    expect(report.totals.USD).toMatchObject({ dueCents: 10_000, receivedCents: 4_000, outstandingCents: 6_000, count: 1 });
    expect(report.totals.CAD).toMatchObject({ dueCents: 20_000, receivedCents: 20_000, outstandingCents: 0, count: 1 });
    expect(report.totals.INR).toMatchObject({ dueCents: 5_000_000, receivedCents: 1_000_000, outstandingCents: 4_000_000, count: 1 });

    // Without INR rows, USD and CAD are still there (zero when empty) and INR is not.
    const usdOnly = await runReport({ view: "all", basis: "due", from: start, to: start, currency: "USD" });
    expect(Object.keys(usdOnly.totals)).toEqual(["USD", "CAD"]);
    expect(usdOnly.totals.CAD.count).toBe(0);
    expect(usdOnly.totals.USD).toEqual(report.totals.USD);
  });

  it("writes one CSV TOTAL line per currency, USD and CAD first", async () => {
    const { start } = await setup();
    const report = await runReport({ view: "all", basis: "due", from: start, to: start });
    const lines = reportToCsv(report.rows, report.totals).split("\r\n");
    const totalLines = lines.filter((line) => line.startsWith("TOTAL "));
    expect(totalLines.map((line) => line.split(",")[0])).toEqual(["TOTAL USD", "TOTAL CAD", "TOTAL INR"]);
    const inr = totalLines[2].split(",");
    expect(inr[3]).toBe("INR");
    expect(inr[4]).toBe("1 instalments");
    expect(inr.slice(7, 10)).toEqual(["50000.00", "10000.00", "40000.00"]);
    expect(inr[14]).toBe("Each currency is totaled separately");

    const empty = await runReport({ view: "all", basis: "due", from: "2001-01-01", to: "2001-01-31" });
    expect(
      reportToCsv(empty.rows, empty.totals)
        .split("\r\n")
        .filter((line) => line.startsWith("TOTAL "))
        .map((line) => line.split(",")[0]),
    ).toEqual(["TOTAL USD", "TOTAL CAD"]);
  });

  it("keys the overview sums by code, with USD and CAD always present", async () => {
    await setup();
    const overview = await getOverview();
    expect(overview.currencies).toEqual(["USD", "CAD", "INR"]);
    expect(overview.dueThisMonth).toEqual({ USD: 10_000, CAD: 20_000, INR: 5_000_000 });
    expect(overview.receivedThisMonth).toEqual({ USD: 4_000, CAD: 20_000, INR: 1_000_000 });
    expect(Object.keys(overview.outstandingMissed)).toEqual(["USD", "CAD", "INR"]);

    await resetDb();
    const empty = await getOverview();
    expect(empty.currencies).toEqual(["USD", "CAD"]);
    expect(empty.dueThisMonth).toEqual({ USD: 0, CAD: 0 });
    expect(empty.receivedThisMonth).toEqual({ USD: 0, CAD: 0 });
    expect(empty.outstandingMissed).toEqual({ USD: 0, CAD: 0 });
  });

  it("filters reports, consultants and the verification queue by any code", async () => {
    const { start } = await setup();
    const report = await runReport({ view: "all", basis: "due", from: start, to: start, currency: "INR" });
    expect(report.rows.map((row) => row.consultantName)).toEqual(["Inr Person"]);
    expect((await runReport({ view: "all", basis: "due", currency: "EUR" })).rows).toEqual([]);
    expect((await listConsultants({ currency: "INR" })).map((row) => row.name)).toEqual(["Inr Person"]);
    expect((await listConsultants({ currency: "" })).length).toBe(3);
    const queue = await listVerificationQueue({ currency: "INR" });
    expect(queue.rows.map((row) => row.consultantName)).toEqual(["Inr Person"]);
    expect(filtersFromSearch(new URLSearchParams("currency=INR")).currency).toBe("INR");
  });
});
