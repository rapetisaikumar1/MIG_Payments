import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import { loadAs, type ActorInput, type SessionUser } from "@/lib/session-user";
import { paymentCurrencyCreateSchema, paymentCurrencyUpdateSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";

// The currencies offered for actual payment entries (reference-only data), for account
// currencies and for a consultant's contract currency (which its plans inherit).
// "ActualPayment"."currency" (like "Consultant"."currency" and "PaymentPlan"."currency") is
// plain text holding the code it was saved with, so turning a currency off never changes past
// entries, consultants or plans, and usage is counted by exact code (actual payment entries
// only). A currency's code never changes.

export type CurrencyOption = { code: string; name: string };

export type CurrencyView = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  sortOrder: number;
  /** Actual payment entries saved with this code. */
  usageCount: number;
};

export const CURRENCY_CODE_LOCKED_MESSAGE = "A currency's code can't be changed. Add a new currency instead.";

/** Gap between consecutive sortOrder values, so the order stays readable in the database. */
const SORT_STEP = 10;

const currencySelect = {
  id: true,
  code: true,
  name: true,
  active: true,
  sortOrder: true,
} satisfies Prisma.PaymentCurrencySelect;
type CurrencyRow = Prisma.PaymentCurrencyGetPayload<{ select: typeof currencySelect }>;
const currencyOrder = [{ sortOrder: "asc" }, { code: "asc" }] satisfies Prisma.PaymentCurrencyOrderByWithRelationInput[];

type Db = Prisma.TransactionClient | typeof prisma;

function takenMessage(code: string) {
  return `${code} is already in the list`;
}

function toView(row: CurrencyRow, usageCount: number): CurrencyView {
  return { id: row.id, code: row.code, name: row.name, active: row.active, sortOrder: row.sortOrder, usageCount };
}

function auditShape(row: CurrencyRow) {
  return { code: row.code, name: row.name, active: row.active, sortOrder: row.sortOrder };
}

async function usageOf(code: string, db: Db = prisma): Promise<number> {
  return db.actualPayment.count({ where: { currency: code } });
}

async function loadCurrency(id: string, db: Db = prisma): Promise<CurrencyRow> {
  const row = await db.paymentCurrency.findUnique({ where: { id }, select: currencySelect });
  if (!row) throw new NotFoundError("Currency not found");
  return row;
}

/** Codes of the currencies that new actual payment entries may use. */
export async function activeCurrencyCodes(db: Db = prisma): Promise<Set<string>> {
  const rows = await db.paymentCurrency.findMany({ where: { active: true }, select: { code: true } });
  return new Set(rows.map((row) => row.code));
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Choices for the actual payment currency dropdown: active currencies in display order.
 * No permission check; only call it from server code that is already gated.
 */
export async function listActiveCurrencies(): Promise<CurrencyOption[]> {
  return prisma.paymentCurrency.findMany({
    where: { active: true },
    select: { code: true, name: true },
    orderBy: currencyOrder,
  });
}

/** Every currency (active or not) in display order, with how many entries use each. */
export async function listCurrencies(actor: ActorInput): Promise<CurrencyView[]> {
  // Both queries at once (one round trip): usage is counted for every code, and only the
  // codes in the list are looked up below.
  const [, [rows, groups]] = await loadAs(actor, "currency:manage", () =>
    Promise.all([
      prisma.paymentCurrency.findMany({ select: currencySelect, orderBy: currencyOrder }),
      prisma.actualPayment.groupBy({ by: ["currency"], _count: { _all: true } }),
    ]),
  );
  if (!rows.length) return [];
  const usage = new Map(groups.map((group) => [group.currency, group._count._all]));
  return rows.map((row) => toView(row, usage.get(row.code) ?? 0));
}

// ---------------------------------------------------------------------------
// Writes (currency:manage)
// ---------------------------------------------------------------------------

/** Adds a currency at the end of the list. The code is trimmed and uppercased. */
export async function createCurrency(actor: SessionUser, input: unknown): Promise<CurrencyView> {
  assertCan(actor, "currency:manage");
  const data = paymentCurrencyCreateSchema.parse(input);
  const clash = await prisma.paymentCurrency.findUnique({ where: { code: data.code }, select: { id: true } });
  if (clash) throw new ValidationError(takenMessage(data.code));
  try {
    const created = await prisma.$transaction(async (tx) => {
      // Serialise adds so two at once can't both take the same last position.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mig_payment_currency_add'))`;
      const last = await tx.paymentCurrency.aggregate({ _max: { sortOrder: true } });
      const created = await tx.paymentCurrency.create({
        data: { code: data.code, name: data.name, sortOrder: (last._max.sortOrder ?? 0) + SORT_STEP },
        select: currencySelect,
      });
      await writeAudit(
        {
          actor,
          action: "CREATE",
          entityType: "PaymentCurrency",
          entityId: created.id,
          summary: `Added currency ${created.code} (${created.name})`,
          after: auditShape(created),
        },
        tx,
      );
      return created;
    });
    // Entries saved earlier with this code (e.g. one whose currency row was removed by hand).
    return toView(created, await usageOf(created.code));
  } catch (error) {
    // Two adds of the same code at once: the unique index catches the second.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ValidationError(takenMessage(data.code));
    }
    throw error;
  }
}

/**
 * Renames a currency and/or turns it on or off. The code can't change. Turning a currency
 * off only removes it from the choices for new entries; saved entries keep their code.
 */
export async function updateCurrency(actor: SessionUser, id: string, input: unknown): Promise<CurrencyView> {
  assertCan(actor, "currency:manage");
  const data = paymentCurrencyUpdateSchema.parse(input);
  const existing = await loadCurrency(id);
  if (data.code !== undefined && data.code.trim().toUpperCase() !== existing.code) {
    throw new ValidationError(CURRENCY_CODE_LOCKED_MESSAGE);
  }

  const name = data.name !== undefined && data.name !== existing.name ? data.name : undefined;
  const active = data.active !== undefined && data.active !== existing.active ? data.active : undefined;
  if (name === undefined && active === undefined) return toView(existing, await usageOf(existing.code));

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const updated = await tx.paymentCurrency.update({ where: { id }, data: { name, active }, select: currencySelect });
      const changes = [
        name !== undefined ? `renamed from ${existing.name} to ${updated.name}` : null,
        active === true ? "turned on" : null,
        active === false ? "turned off" : null,
      ].filter(Boolean);
      await writeAudit(
        {
          actor,
          action: "UPDATE",
          entityType: "PaymentCurrency",
          entityId: id,
          summary: `Updated currency ${existing.code}: ${changes.join("; ")}`,
          before: auditShape(existing),
          after: auditShape(updated),
        },
        tx,
      );
      return updated;
    });
    return toView(updated, await usageOf(updated.code));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new NotFoundError("Currency not found");
    }
    throw error;
  }
}

/**
 * Codes for a currency filter dropdown: the active currencies in their configured order, plus the
 * currently selected code if it has since been turned off (so the selection still shows).
 */
export function currencyOptions(currencies: readonly CurrencyOption[], selected?: string | null): string[] {
  const codes = currencies.map((currency) => currency.code);
  return selected && !codes.includes(selected) ? [...codes, selected] : codes;
}
