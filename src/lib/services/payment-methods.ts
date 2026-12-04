import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import { loadAs, type ActorInput, type SessionUser } from "@/lib/session-user";
import { paymentMethodCreateSchema, paymentMethodMoveSchema, paymentMethodUpdateSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { activeCurrencyCodes } from "@/lib/services/currencies";

// Accounts: the accounts payments are received into, shown as "Accounts" in the app. The
// code, the "PaymentMethod" table, the permission id (payment_method:manage) and the API
// paths (/api/payment-methods) keep their original "payment method" names.
//
// "Instalment"."method" and "ActualPayment"."method" are plain text holding the account name
// a payment or an actual payment entry was saved with; they are not foreign keys. So
// renaming, turning off or deleting an account never changes past payments or entries, and
// usage is counted by exact name. Each account has a currency: the code of a currency from
// the managed Currencies list (plain text, like "ActualPayment"."currency").

export type PaymentMethodView = {
  id: string;
  name: string;
  /**
   * 3-letter code from the Currencies list. Required for every account the app creates;
   * null only for a row from before accounts had a currency.
   */
  currency: string | null;
  active: boolean;
  sortOrder: number;
  /**
   * Payments (instalments) that use exactly this name: as the payment's own account or as the
   * account of any of its actual payment entries. Each payment counts once.
   */
  usageCount: number;
};

/** An entry in the account dropdowns. */
export type AccountOption = { name: string; currency: string | null };

export const PAYMENT_METHOD_NAME_TAKEN_MESSAGE = "An account with that name already exists";
export const PAYMENT_METHOD_NOT_IN_LIST_MESSAGE = "Choose an account from the list.";
export const ACCOUNT_CURRENCY_NOT_IN_LIST_MESSAGE = "Choose a currency from the list for the account";
const ACCOUNT_NOT_FOUND_MESSAGE = "Account not found";

/**
 * Prisma runs `equals` + `mode: "insensitive"` as ILIKE, so `%` and `_` in a name would act as
 * wildcards ("E%" would match "EFT"). Escape them so the match is literal.
 */
function literal(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** Gap between consecutive sortOrder values, so the order stays readable in the database. */
const SORT_STEP = 10;

const methodSelect = { id: true, name: true, currency: true, active: true, sortOrder: true } satisfies Prisma.PaymentMethodSelect;
type MethodRow = Prisma.PaymentMethodGetPayload<{ select: typeof methodSelect }>;
const methodOrder = [{ sortOrder: "asc" }, { name: "asc" }] satisfies Prisma.PaymentMethodOrderByWithRelationInput[];

type Db = Prisma.TransactionClient | typeof prisma;

function toView(row: MethodRow, usageCount: number): PaymentMethodView {
  return { id: row.id, name: row.name, currency: row.currency, active: row.active, sortOrder: row.sortOrder, usageCount };
}

function auditShape(row: MethodRow) {
  return { name: row.name, currency: row.currency, active: row.active, sortOrder: row.sortOrder };
}

/** A currency given to an account must be active in the Currencies list. */
async function assertActiveCurrency(code: string, db: Db = prisma) {
  if (!(await activeCurrencyCodes(db)).has(code)) throw new ValidationError(ACCOUNT_CURRENCY_NOT_IN_LIST_MESSAGE);
}

async function usageOf(name: string, db: Db = prisma): Promise<number> {
  return db.instalment.count({
    where: { OR: [{ method: name }, { actualPayments: { some: { method: name } } }] },
  });
}

/**
 * Usage of every stored method name in one query: the number of distinct payments
 * (instalments) whose own method or any of whose actual payment entries has that name.
 * UNION (not UNION ALL) drops repeated (name, payment) pairs, so each payment counts once.
 */
async function usageByName(db: Db = prisma): Promise<Map<string, number>> {
  const rows = await db.$queryRaw<{ name: string; count: bigint }[]>`
    SELECT "name", COUNT(*) AS "count" FROM (
      SELECT "method" AS "name", "id" AS "instalmentId" FROM "Instalment" WHERE "method" IS NOT NULL
      UNION
      SELECT "method" AS "name", "instalmentId" FROM "ActualPayment" WHERE "method" IS NOT NULL
    ) AS "used"
    GROUP BY "name"`;
  return new Map(rows.map((row) => [row.name, Number(row.count)]));
}

async function loadMethod(id: string, db: Db = prisma): Promise<MethodRow> {
  const row = await db.paymentMethod.findUnique({ where: { id }, select: methodSelect });
  if (!row) throw new NotFoundError(ACCOUNT_NOT_FOUND_MESSAGE);
  return row;
}

async function assertNameFree(name: string, exceptId?: string) {
  const clash = await prisma.paymentMethod.findFirst({
    where: { name: { equals: literal(name), mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ValidationError(PAYMENT_METHOD_NAME_TAKEN_MESSAGE);
}

/** A name clash that slipped past assertNameFree (two saves at once) still reads well. */
function friendlyWriteError(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("PaymentMethod_name_lower_key")) return new ValidationError(PAYMENT_METHOD_NAME_TAKEN_MESSAGE);
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return new ValidationError(PAYMENT_METHOD_NAME_TAKEN_MESSAGE);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return new NotFoundError(ACCOUNT_NOT_FOUND_MESSAGE);
  }
  return error;
}

async function withFriendlyErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw friendlyWriteError(error);
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Choices for the account dropdowns: active accounts in display order, with their currency.
 * No permission check; only call it from server code that is already gated (e.g. pages that
 * record payments).
 */
export async function listActiveAccounts(): Promise<AccountOption[]> {
  return prisma.paymentMethod.findMany({
    where: { active: true },
    select: { name: true, currency: true },
    orderBy: methodOrder,
  });
}

/**
 * Names of the active accounts in display order (listActiveAccounts without currencies).
 * No permission check; only call it from server code that is already gated.
 */
export async function listActivePaymentMethodNames(): Promise<string[]> {
  return (await listActiveAccounts()).map((row) => row.name);
}

/**
 * Every account (active or not) in display order, with how many payments use each (as the
 * payment's account or an actual payment entry's account).
 */
export async function listPaymentMethods(actor: ActorInput): Promise<PaymentMethodView[]> {
  // Both queries at once (one round trip): usage is counted for every stored method, and
  // only the names in the list are looked up below.
  const [, [rows, usage]] = await loadAs(actor, "payment_method:manage", () =>
    Promise.all([prisma.paymentMethod.findMany({ select: methodSelect, orderBy: methodOrder }), usageByName()]),
  );
  return rows.map((row) => toView(row, usage.get(row.name) ?? 0));
}

/**
 * Active method names keyed by lowercase name, for checking many values at once (actual
 * payment entries). Same matching as resolvePaymentMethod: case-insensitive, canonical value.
 */
/** Active accounts by lower-cased name, with their canonical name and currency. */
export async function activeAccountsByLowerName(db: Db = prisma): Promise<Map<string, { name: string; currency: string | null }>> {
  const rows = await db.paymentMethod.findMany({ where: { active: true }, select: { name: true, currency: true } });
  return new Map(rows.map((row) => [row.name.toLowerCase(), { name: row.name, currency: row.currency }]));
}

export async function activePaymentMethodsByLowerName(db: Db = prisma): Promise<Map<string, string>> {
  const rows = await db.paymentMethod.findMany({ where: { active: true }, select: { name: true } });
  return new Map(rows.map((row) => [row.name.toLowerCase(), row.name]));
}

/**
 * The value to store in "Instalment"."method" for a payment save, or a ValidationError.
 *
 * Accepts: nothing (null/blank); the instalment's current method unchanged, so a payment
 * saved with a method that was later turned off, renamed or deleted can still be edited;
 * or an active method, matched case-insensitively and stored with its canonical name.
 */
export async function resolvePaymentMethod(
  input: string | null | undefined,
  current: string | null,
  db: Db = prisma,
): Promise<string | null> {
  const value = input?.trim() || null;
  if (value === null) return null;
  if (value === current) return current;
  const match = await db.paymentMethod.findFirst({
    where: { active: true, name: { equals: literal(value), mode: "insensitive" } },
    select: { name: true },
  });
  if (!match) throw new ValidationError(PAYMENT_METHOD_NOT_IN_LIST_MESSAGE);
  return match.name;
}

// ---------------------------------------------------------------------------
// Writes (payment_method:manage)
// ---------------------------------------------------------------------------

/** Adds an account (a name and an active currency) at the end of the list. */
export async function createPaymentMethod(actor: SessionUser, input: unknown): Promise<PaymentMethodView> {
  assertCan(actor, "payment_method:manage");
  const data = paymentMethodCreateSchema.parse(input);
  await assertNameFree(data.name);
  await assertActiveCurrency(data.currency);
  const created = await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      const last = await tx.paymentMethod.aggregate({ _max: { sortOrder: true } });
      const created = await tx.paymentMethod.create({
        data: { name: data.name, currency: data.currency, sortOrder: (last._max.sortOrder ?? 0) + SORT_STEP },
        select: methodSelect,
      });
      await writeAudit(
        {
          actor,
          action: "CREATE",
          entityType: "PaymentMethod",
          entityId: created.id,
          summary: `Added account ${created.name} (${created.currency})`,
          after: auditShape(created),
        },
        tx,
      );
      return created;
    }),
  );
  // Payments saved earlier with this exact text (e.g. an account that was deleted and re-added).
  return toView(created, await usageOf(created.name));
}

/**
 * Renames an account, changes its currency and/or turns it on or off. A new currency must be
 * active in the Currencies list (the current one is accepted unchanged even if since turned
 * off), and a currency can never be removed. Renaming does NOT rewrite past payments or
 * actual payment entries: they keep the account name they were saved with (so they stop
 * counting towards this account's usage), and they can still be edited and saved with it.
 */
export async function updatePaymentMethod(actor: SessionUser, id: string, input: unknown): Promise<PaymentMethodView> {
  assertCan(actor, "payment_method:manage");
  const data = paymentMethodUpdateSchema.parse(input);
  const existing = await loadMethod(id);

  const name = data.name !== undefined && data.name !== existing.name ? data.name : undefined;
  if (name !== undefined && name.toLowerCase() !== existing.name.toLowerCase()) await assertNameFree(name, id);
  const currency = data.currency !== undefined && data.currency !== existing.currency ? data.currency : undefined;
  if (currency !== undefined) await assertActiveCurrency(currency);
  const active = data.active !== undefined && data.active !== existing.active ? data.active : undefined;
  if (name === undefined && currency === undefined && active === undefined) {
    return toView(existing, await usageOf(existing.name));
  }

  const updated = await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      const updated = await tx.paymentMethod.update({ where: { id }, data: { name, currency, active }, select: methodSelect });
      const changes = [
        name !== undefined ? `renamed to ${updated.name}` : null,
        currency !== undefined
          ? existing.currency
            ? `currency changed from ${existing.currency} to ${updated.currency}`
            : `currency set to ${updated.currency}`
          : null,
        active === true ? "turned on" : null,
        active === false ? "turned off" : null,
      ].filter(Boolean);
      await writeAudit(
        {
          actor,
          action: "UPDATE",
          entityType: "PaymentMethod",
          entityId: id,
          summary: `Updated account ${existing.name}: ${changes.join("; ")}`,
          before: auditShape(existing),
          after: auditShape(updated),
        },
        tx,
      );
      return updated;
    }),
  );
  return toView(updated, await usageOf(updated.name));
}

/** Moves an account one place up or down in the dropdown order. No-op at either end. */
export async function movePaymentMethod(actor: SessionUser, id: string, direction: "up" | "down"): Promise<void> {
  assertCan(actor, "payment_method:manage");
  const { direction: dir } = paymentMethodMoveSchema.parse({ direction });
  await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      // Lock the list so two moves at once cannot interleave and leave a muddled order.
      await tx.$executeRaw`SELECT 1 FROM "PaymentMethod" FOR UPDATE`;
      const rows = await tx.paymentMethod.findMany({ select: methodSelect, orderBy: methodOrder });
      const index = rows.findIndex((row) => row.id === id);
      if (index === -1) throw new NotFoundError(ACCOUNT_NOT_FOUND_MESSAGE);
      const target = dir === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= rows.length) return;

      const moved = rows[index];
      const neighbour = rows[target];
      const ordered = [...rows];
      ordered[index] = neighbour;
      ordered[target] = moved;
      // Renumber the whole list (10, 20, ...) so equal or messy sortOrder values cannot
      // make a swap a no-op. Only rows whose position value changes are written.
      for (const [position, row] of ordered.entries()) {
        const sortOrder = (position + 1) * SORT_STEP;
        if (row.sortOrder !== sortOrder) {
          await tx.paymentMethod.update({ where: { id: row.id }, data: { sortOrder } });
        }
      }
      await writeAudit(
        {
          actor,
          action: "UPDATE",
          entityType: "PaymentMethod",
          entityId: id,
          summary: `Moved account ${moved.name} ${dir} (${dir === "up" ? "above" : "below"} ${neighbour.name})`,
          before: { order: rows.map((row) => row.name) },
          after: { order: ordered.map((row) => row.name) },
        },
        tx,
      );
    }),
  );
}

function inUseMessage(count: number) {
  return `This account is used by ${count} payment${count === 1 ? "" : "s"}. Turn it off instead.`;
}

/**
 * Deletes an account that no payment uses (neither as the payment's account nor as an actual
 * payment entry's account). Accounts in use can only be turned off.
 */
export async function deletePaymentMethod(actor: SessionUser, id: string): Promise<void> {
  assertCan(actor, "payment_method:manage");
  await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      const existing = await loadMethod(id, tx);
      const count = await usageOf(existing.name, tx);
      if (count > 0) throw new ValidationError(inUseMessage(count));
      await tx.paymentMethod.delete({ where: { id } });
      await writeAudit(
        {
          actor,
          action: "DELETE",
          entityType: "PaymentMethod",
          entityId: id,
          summary: `Deleted account ${existing.name}`,
          before: auditShape(existing),
        },
        tx,
      );
    }),
  );
}
