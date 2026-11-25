import { addMonthsISO, isDateOnly } from "@/lib/dates";

export type ScheduleRow = {
  dueDate: string;
  amountCents: number;
};

export class ScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleError";
  }
}

const MAX_MONTHS = 120;

/**
 * Split a total into equal monthly instalments.
 * Any remainder from integer cents goes on the last instalment.
 */
export function generateSchedule(
  totalCents: number,
  months: number,
  firstDate: string,
): ScheduleRow[] {
  if (!Number.isInteger(totalCents) || totalCents < 1) {
    throw new ScheduleError("Total amount must be at least one cent");
  }
  if (!Number.isInteger(months) || months < 1 || months > MAX_MONTHS) {
    throw new ScheduleError(`Number of months must be between 1 and ${MAX_MONTHS}`);
  }
  if (!isDateOnly(firstDate)) {
    throw new ScheduleError("First payment date is invalid");
  }

  const base = Math.floor(totalCents / months);
  const remainder = totalCents - base * months;

  return Array.from({ length: months }, (_, index) => ({
    dueDate: addMonthsISO(firstDate, index),
    amountCents: index === months - 1 ? base + remainder : base,
  }));
}

export function scheduleTotal(rows: ScheduleRow[]): number {
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}
