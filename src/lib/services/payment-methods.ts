import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import { loadAs, type ActorInput, type SessionUser } from "@/lib/session-user";
import { paymentMethodCreateSchema, paymentMethodMoveSchema, paymentMethodUpdateSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";

// The choices in the payment Method dropdowns. "Instalment"."method" and
// "ActualPayment"."method" are plain text holding the name a payment or an actual payment
// entry was saved with; they are not foreign keys. So renaming, turning off or deleting a
// method never changes past payments or entries, and usage is counted by exact name.

export type PaymentMethodView = {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  /**
   * Payments (instalments) that use exactly this name: as the payment's own method or as the
   * method of any of its actual payment entries. Each payment counts once.
   */
  usageCount: number;
};

export const PAYMENT_METHOD_NAME_TAKEN_MESSAGE = "A payment method with that name already exists";
export const PAYMENT_METHOD_NOT_IN_LIST_MESSAGE = "Choose a payment method from the list.";

/**
 * Prisma runs `equals` + `mode: "insensitive"` as ILIKE, so `%` and `_` in a name would act as
 * wildcards ("E%" would match "EFT"). Escape them so the match is literal.
 */
function literal(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** Gap between consecutive sortOrder values, so the order stays readable in the database. */
const SORT_STEP = 10;

const methodSelect = { id: true, name: true, active: true, sortOrder: true } satisfies Prisma.PaymentMethodSelect;
type MethodRow = Prisma.PaymentMethodGetPayload<{ select: typeof methodSelect }>;
const methodOrder = [{ sortOrder: "asc" }, { name: "asc" }] satisfies Prisma.PaymentMethodOrderByWithRelationInput[];

type Db = Prisma.TransactionClient | typeof prisma;

function toView(row: MethodRow, usageCount: number): PaymentMethodView {
  return { id: row.id, name: row.name, active: row.active, sortOrder: row.sortOrder, usageCount };
}

function auditShape(row: MethodRow) {
  return { name: row.name, active: row.active, sortOrder: row.sortOrder };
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
  if (!row) throw new NotFoundError("Payment method not found");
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
    return new NotFoundError("Payment method not found");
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
 * Names for the payment Method dropdown: active methods in display order. No permission
 * check; only call it from server code that is already gated (e.g. pages that record payments).
 */
export async function listActivePaymentMethodNames(): Promise<string[]> {
  const rows = await prisma.paymentMethod.findMany({
    where: { active: true },
    select: { name: true },
    orderBy: methodOrder,
  });
  return rows.map((row) => row.name);
}

/**
 * Every method (active or not) in display order, with how many payments use each (as the
 * payment's method or an actual payment entry's method).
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

/** Adds a method at the end of the list. */
export async function createPaymentMethod(actor: SessionUser, input: unknown): Promise<PaymentMethodView> {
  assertCan(actor, "payment_method:manage");
  const data = paymentMethodCreateSchema.parse(input);
  await assertNameFree(data.name);
  const created = await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      const last = await tx.paymentMethod.aggregate({ _max: { sortOrder: true } });
      const created = await tx.paymentMethod.create({
        data: { name: data.name, sortOrder: (last._max.sortOrder ?? 0) + SORT_STEP },
        select: methodSelect,
      });
      await writeAudit(
        {
          actor,
          action: "CREATE",
          entityType: "PaymentMethod",
          entityId: created.id,
          summary: `Added payment method ${created.name}`,
          after: auditShape(created),
        },
        tx,
      );
      return created;
    }),
  );
  // Payments saved earlier with this exact text (e.g. a method that was deleted and re-added).
  return toView(created, await usageOf(created.name));
}

/**
 * Renames a method and/or turns it on or off. Renaming does NOT rewrite past payments or
 * actual payment entries: they keep the method text they were saved with (so they stop
 * counting towards this method's usage), and they can still be edited and saved with it.
 */
export async function updatePaymentMethod(actor: SessionUser, id: string, input: unknown): Promise<PaymentMethodView> {
  assertCan(actor, "payment_method:manage");
  const data = paymentMethodUpdateSchema.parse(input);
  const existing = await loadMethod(id);

  const name = data.name !== undefined && data.name !== existing.name ? data.name : undefined;
  if (name !== undefined && name.toLowerCase() !== existing.name.toLowerCase()) await assertNameFree(name, id);
  const active = data.active !== undefined && data.active !== existing.active ? data.active : undefined;
  if (name === undefined && active === undefined) return toView(existing, await usageOf(existing.name));

  const updated = await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      const updated = await tx.paymentMethod.update({ where: { id }, data: { name, active }, select: methodSelect });
      const changes = [
        name !== undefined ? `renamed to ${updated.name}` : null,
        active === true ? "turned on" : null,
        active === false ? "turned off" : null,
      ].filter(Boolean);
      await writeAudit(
        {
          actor,
          action: "UPDATE",
          entityType: "PaymentMethod",
          entityId: id,
          summary: `Updated payment method ${existing.name}: ${changes.join("; ")}`,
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

/** Moves a method one place up or down in the dropdown order. No-op at either end. */
export async function movePaymentMethod(actor: SessionUser, id: string, direction: "up" | "down"): Promise<void> {
  assertCan(actor, "payment_method:manage");
  const { direction: dir } = paymentMethodMoveSchema.parse({ direction });
  await withFriendlyErrors(() =>
    prisma.$transaction(async (tx) => {
      // Lock the list so two moves at once cannot interleave and leave a muddled order.
      await tx.$executeRaw`SELECT 1 FROM "PaymentMethod" FOR UPDATE`;
      const rows = await tx.paymentMethod.findMany({ select: methodSelect, orderBy: methodOrder });
      const index = rows.findIndex((row) => row.id === id);
      if (index === -1) throw new NotFoundError("Payment method not found");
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
          summary: `Moved payment method ${moved.name} ${dir} (${dir === "up" ? "above" : "below"} ${neighbour.name})`,
          before: { order: rows.map((row) => row.name) },
          after: { order: ordered.map((row) => row.name) },
        },
        tx,
      );
    }),
  );
}

function inUseMessage(count: number) {
  return `This method is used by ${count} payment${count === 1 ? "" : "s"}. Turn it off instead.`;
}

/**
 * Deletes a method that no payment uses (neither as the payment's method nor as an actual
 * payment entry's method). Methods in use can only be turned off.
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
          summary: `Deleted payment method ${existing.name}`,
          before: auditShape(existing),
        },
        tx,
      );
    }),
  );
}
