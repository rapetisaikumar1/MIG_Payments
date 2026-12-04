import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertCan } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session-user";
import { actualPaymentsSchema } from "@/lib/validators";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { toActualPaymentView, type ActualPaymentView } from "@/lib/serialize";
import { activeCurrencyCodes } from "@/lib/services/currencies";
import { activeAccountsByLowerName } from "@/lib/services/payment-methods";
import { afterWrite } from "@/lib/google/sync";

// Actual payment entries: what was actually paid for an instalment (an account, any
// currency, any number of entries), kept as REFERENCE INFORMATION ONLY. Nothing here reads
// or writes the instalment's amounts, account (method), reference, notes, status, verification,
// recorder or any other field, and no amount, total, status or verification ever reads these
// rows. Saving entries never sends a payment back for verification. Reports, the CSV export
// and the Google Sheets mirror display the entries as text, so a save that changes anything
// queues a Sheets sync (a no-op when Sheets is not configured).

export type { ActualPaymentView };

/** Largest amount DECIMAL(15,2) holds. */
const MAX_WHOLE_DIGITS = 13;

const AMOUNT_HELP = "enter an amount greater than zero, with up to two decimal places";

/**
 * Parses "50000", "50,000.00" or "300.5" into a Decimal with two places, or throws a
 * ValidationError naming the entry (1-based) so the person can find it.
 */
export function parseActualAmount(value: string, position = 1): Prisma.Decimal {
  const trimmed = value.trim();
  // Commas only as thousands (1,000,000) or Indian (10,00,000) grouping; "1,2,3" or "1 000" is refused.
  if (/[\s]/.test(trimmed) || (trimmed.includes(",") && !/^\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d{1,2})?$|^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(trimmed))) {
    throw new ValidationError(`Actual payment ${position}: ${AMOUNT_HELP}`);
  }
  const cleaned = trimmed.replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) throw new ValidationError(`Actual payment ${position}: ${AMOUNT_HELP}`);
  const whole = match[1].replace(/^0+(?=\d)/, "");
  if (whole.length > MAX_WHOLE_DIGITS) {
    throw new ValidationError(`Actual payment ${position}: that amount is too large`);
  }
  const amount = new Prisma.Decimal(`${whole}.${(match[2] ?? "").padEnd(2, "0")}`);
  if (amount.lte(0)) throw new ValidationError(`Actual payment ${position}: ${AMOUNT_HELP}`);
  return amount;
}

type EntryContent = { method: string | null; currency: string; amount: Prisma.Decimal };

/**
 * "MIG USA · INR 50,000.00": the account (left out when the entry has none), then the code and
 * the amount with thousands separators and two decimals.
 */
function describe(entry: EntryContent) {
  const [whole, fraction] = entry.amount.toFixed(2).split(".");
  const money = `${entry.currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
  return entry.method ? `${entry.method} · ${money}` : money;
}

function auditShape(entry: EntryContent) {
  return { method: entry.method, currency: entry.currency, amount: entry.amount.toFixed(2) };
}

const METHOD_HELP = "choose an account from the list";

const entryOrder = [{ position: "asc" }, { createdAt: "asc" }] satisfies Prisma.ActualPaymentOrderByWithRelationInput[];

/**
 * Replaces the whole list of actual payment entries for one instalment with `input.entries`,
 * in the order given. Entries with the id of one of this instalment's rows update that row;
 * entries without an id are added; rows not listed are removed. Writes one audit row per
 * entry added, changed or removed (and one when only the order changed); writes nothing
 * when nothing changed. Returns the saved list in order.
 */
export async function saveActualPayments(
  actor: SessionUser,
  instalmentId: string,
  input: unknown,
): Promise<ActualPaymentView[]> {
  assertCan(actor, "payment:record");
  const data = actualPaymentsSchema.parse(input);
  // Amounts are checked before touching the database, so a typo fails fast.
  const amounts = data.entries.map((entry, index) => parseActualAmount(entry.amount, index + 1));

  let changed = false;
  const saved = await prisma.$transaction(async (tx) => {
    // Two saves of the same instalment at once would each see the old list; take a row lock
    // so they run one after the other. This only locks the row; it changes nothing on it.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Instalment" WHERE "id" = ${instalmentId} FOR UPDATE`;
    if (!locked.length) throw new NotFoundError("Instalment not found");

    const instalment = await tx.instalment.findUniqueOrThrow({
      where: { id: instalmentId },
      select: {
        id: true,
        sequence: true,
        waived: true,
        plan: { select: { status: true, consultant: { select: { name: true, archived: true } } } },
        actualPayments: { orderBy: entryOrder },
      },
    });
    // Same conditions under which payments and attachments are refused.
    if (instalment.plan.consultant.archived) {
      throw new ValidationError("This consultant is archived, so actual payments can no longer be changed.");
    }
    if (instalment.plan.status === "CANCELLED" || instalment.plan.status === "CLOSED_EARLY") {
      throw new ValidationError("This plan is closed, so actual payments can no longer be changed.");
    }
    if (instalment.waived) {
      throw new ValidationError("This instalment was written off, so actual payments can no longer be changed.");
    }

    const existing = new Map(instalment.actualPayments.map((row) => [row.id, row]));
    const [active, activeMethods] = await Promise.all([activeCurrencyCodes(tx), activeAccountsByLowerName(tx)]);
    const seen = new Set<string>();
    const planned = data.entries.map((entry, index) => {
      const row = entry.id ? existing.get(entry.id) : undefined;
      if (entry.id) {
        if (!row || seen.has(entry.id)) {
          throw new ValidationError("These actual payments have changed since you opened them. Reload and try again.");
        }
        seen.add(entry.id);
      }
      // Every entry needs an account: an active account (matched case-insensitively, stored with
      // its canonical spelling), or the one this same entry was saved with, unchanged, if that
      // account has since been turned off, renamed or deleted. An older entry saved without an
      // account must be given one before it can be saved again.
      const match = entry.method ? activeMethods.get(entry.method.toLowerCase()) : undefined;
      let method: string;
      let currency = entry.currency;
      if (match) {
        method = match.name;
        // The currency is not chosen: it is the account's.
        if (match.currency) currency = match.currency;
      } else if (row && entry.method && entry.method === row.method) {
        method = row.method;
      } else {
        throw new ValidationError(`Actual payment ${index + 1}: ${METHOD_HELP}`);
      }
      // The account's currency, an active currency, or the code this same entry was saved with.
      if (!match?.currency && !active.has(currency) && row?.currency !== currency) {
        throw new ValidationError(`Actual payment ${index + 1}: choose a currency from the list`);
      }
      return { row, method, currency, amount: amounts[index], position: index };
    });

    const where = `instalment ${instalment.sequence} for ${instalment.plan.consultant.name}`;

    for (const old of instalment.actualPayments) {
      if (seen.has(old.id)) continue;
      await tx.actualPayment.delete({ where: { id: old.id } });
      changed = true;
      await writeAudit(
        {
          actor,
          action: "DELETE",
          entityType: "ActualPayment",
          entityId: instalmentId,
          summary: `Removed actual payment ${describe(old)} from ${where}`,
          before: auditShape(old),
        },
        tx,
      );
    }

    for (const entry of planned) {
      const { row } = entry;
      if (!row) {
        changed = true;
        await tx.actualPayment.create({
          data: {
            instalmentId,
            method: entry.method,
            currency: entry.currency,
            amount: entry.amount,
            position: entry.position,
            createdById: actor.id,
          },
        });
        await writeAudit(
          {
            actor,
            action: "CREATE",
            entityType: "ActualPayment",
            entityId: instalmentId,
            summary: `Added actual payment ${describe(entry)} to ${where}`,
            after: auditShape(entry),
          },
          tx,
        );
        continue;
      }
      const contentChanged =
        row.method !== entry.method || row.currency !== entry.currency || !row.amount.equals(entry.amount);
      if (!contentChanged && row.position === entry.position) continue;
      changed = true;
      await tx.actualPayment.update({
        where: { id: row.id },
        data: { method: entry.method, currency: entry.currency, amount: entry.amount, position: entry.position },
      });
      if (contentChanged) {
        await writeAudit(
          {
            actor,
            action: "UPDATE",
            entityType: "ActualPayment",
            entityId: instalmentId,
            summary: `Changed actual payment on ${where} from ${describe(row)} to ${describe(entry)}`,
            before: auditShape(row),
            after: auditShape(entry),
          },
          tx,
        );
      }
    }

    // Kept entries moved relative to each other: one audit row for the new order. (Positions
    // that only shift because entries were added or removed are not a reorder.)
    const keptBefore = instalment.actualPayments.filter((row) => seen.has(row.id));
    const keptAfter = planned.flatMap((entry) => (entry.row ? [entry] : []));
    const reordered = keptBefore.some((row, index) => keptAfter[index]?.row?.id !== row.id);
    if (reordered) {
      await writeAudit(
        {
          actor,
          action: "UPDATE",
          entityType: "ActualPayment",
          entityId: instalmentId,
          summary: `Reordered actual payments on ${where}`,
          before: { order: keptBefore.map(describe) },
          after: { order: keptAfter.map(describe) },
        },
        tx,
      );
    }

    const saved = await tx.actualPayment.findMany({ where: { instalmentId }, orderBy: entryOrder });
    return saved.map(toActualPaymentView);
  });
  // The Sheets mirror shows the entries as text; nothing else depends on them.
  if (changed) await afterWrite();
  return saved;
}

/** Actual payment entries for these instalments, in display order (instalments with none are absent). */
export async function actualPaymentsFor(instalmentIds: string[]): Promise<Map<string, ActualPaymentView[]>> {
  const result = new Map<string, ActualPaymentView[]>();
  if (!instalmentIds.length) return result;
  const rows = await prisma.actualPayment.findMany({
    where: { instalmentId: { in: [...new Set(instalmentIds)] } },
    orderBy: entryOrder,
  });
  for (const row of rows) {
    const list = result.get(row.instalmentId) ?? [];
    list.push(toActualPaymentView(row));
    result.set(row.instalmentId, list);
  }
  return result;
}
