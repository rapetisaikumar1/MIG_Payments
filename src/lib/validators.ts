import { z } from "zod";

// Zod probes for eval support (new Function) to speed up parsing. The production
// Content-Security-Policy forbids eval, so skip the probe instead of logging a CSP error.
z.config({ jitless: true });

export const CONSULTANT_CURRENCY_MESSAGE = "Choose a currency from the list";

// A consultant's contract currency: a code from the managed Currencies list, trimmed and
// uppercased. Whether the code is allowed (active, or unchanged on edit) is checked by the service.
export const currencySchema = z
  .string({ error: CONSULTANT_CURRENCY_MESSAGE })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, CONSULTANT_CURRENCY_MESSAGE);

export const consultantSchema = z.object({
  // Phone and email are no longer collected; z.object strips them if an old client still sends them.
  name: z.string().trim().min(2, "Enter the consultant's name").max(120),
  currency: currencySchema,
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
});

export const planCreateSchema = z.object({
  label: z.string().trim().min(2, "Name this placement").max(160),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
  instalments: z
    .array(
      z.object({
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Each instalment needs a valid date"),
        amountCents: z.number().int().positive("Each instalment must be more than zero"),
      }),
    )
    .min(1, "Add at least one instalment")
    .max(120, "A plan can have at most 120 instalments"),
});

export const planScheduleSchema = z.object({
  label: z.string().trim().min(2, "Name this placement").max(160).optional(),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
  status: z.enum(["ACTIVE", "COMPLETED", "CANCELLED"]).optional(),
  instalments: z
    .array(
      z.object({
        id: z.string().optional(),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Each instalment needs a valid date"),
        amountCents: z.number().int().positive("Each instalment must be more than zero"),
      }),
    )
    .min(1)
    .max(120)
    .optional(),
});

export const paymentSchema = z.object({
  amountReceived: z.string().optional(),
  amountReceivedCents: z.number().int().nonnegative().optional(),
  dateReceived: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  method: z.string().trim().max(40).nullable().optional(),
  reference: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  markPaid: z.boolean().optional(),
});

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(72, "Password must be at most 72 characters")
  // bcrypt only uses the first 72 bytes; longer (or multi-byte) passwords would be silently cut.
  .refine((value) => new TextEncoder().encode(value).length <= 72, "Password is too long")
  .regex(/[A-Za-z]/, "Password must include a letter")
  .regex(/[0-9]/, "Password must include a number");

const personNameSchema = z.string().trim().min(2, "Enter the person's name").max(120);
const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(160);
const idSchema = z.string().trim().min(1, "Choose a role").max(64);

export const userCreateSchema = z.strictObject({
  name: personNameSchema,
  email: emailSchema,
  roleId: idSchema,
  password: passwordSchema,
  // Accounts get an admin-chosen password, so by default the person must replace it
  // at first sign-in. Pass false to skip that.
  mustChangePassword: z.boolean().optional(),
});

export const userUpdateSchema = z
  .strictObject({
    name: personNameSchema.optional(),
    email: emailSchema.optional(),
    roleId: idSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), "Nothing to update");

export const userListQuerySchema = z.object({
  q: z.string().trim().max(160).optional(),
  roleId: z.string().trim().max(64).optional(),
  status: z.enum(["active", "inactive", "all"]).optional(),
});

export const adminPasswordResetSchema = z.union(
  [z.strictObject({ password: passwordSchema }), z.strictObject({ generate: z.literal(true) })],
  { error: "Enter a new password or choose to generate one" },
);

export const passwordChangeSchema = z
  .strictObject({
    currentPassword: z.string().min(1, "Enter your current password").max(200),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "Choose a password you are not using now",
    path: ["newPassword"],
  });

const roleNameSchema = z.string().trim().min(2, "Name the role").max(60, "Role names can be at most 60 characters");
const roleDescriptionSchema = z.string().trim().max(300, "Keep the description under 300 characters");
const permissionListSchema = z.array(z.string().max(64)).max(100);

export const roleCreateSchema = z.strictObject({
  name: roleNameSchema,
  description: roleDescriptionSchema.optional(),
  permissions: permissionListSchema,
});

export const roleUpdateSchema = z
  .strictObject({
    name: roleNameSchema.optional(),
    description: roleDescriptionSchema.optional(),
    permissions: permissionListSchema.optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), "Nothing to update");

// Accounts (the accounts payments are received into; internally still "payment methods").
// 40 characters matches what "Instalment"."method" has always accepted (paymentSchema.method).
const paymentMethodNameSchema = z
  .string({ error: "Enter a name for the account" })
  .trim()
  .min(1, "Enter a name for the account")
  .max(40, "Account names can be at most 40 characters");

export const ACCOUNT_CURRENCY_REQUIRED_MESSAGE = "Choose a currency for the account";

// A code from the managed Currencies list; which codes are allowed is checked by the service.
const paymentMethodCurrencySchema = z
  .string({ error: ACCOUNT_CURRENCY_REQUIRED_MESSAGE })
  .trim()
  .toUpperCase()
  .min(1, ACCOUNT_CURRENCY_REQUIRED_MESSAGE)
  .max(10, "Choose a currency from the list");

export const paymentMethodCreateSchema = z.strictObject({
  name: paymentMethodNameSchema,
  currency: paymentMethodCurrencySchema,
});

export const paymentMethodUpdateSchema = z
  .strictObject({
    name: paymentMethodNameSchema.optional(),
    // Optional, but never null or blank: an account cannot be left without a currency.
    currency: paymentMethodCurrencySchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), "Nothing to update");

export const paymentMethodMoveSchema = z.strictObject({
  direction: z.enum(["up", "down"], { error: "Choose up or down" }),
});

// Currencies offered for actual payment entries (reference-only data). Codes are three
// letters, stored uppercase; the code never changes after creation.
const currencyCodeSchema = z
  .string({ error: "Enter a three-letter currency code, e.g. INR" })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Enter a three-letter currency code, e.g. INR");

const currencyNameSchema = z
  .string({ error: "Enter a name for the currency" })
  .trim()
  .min(1, "Enter a name for the currency")
  .max(40, "Currency names can be at most 40 characters");

export const paymentCurrencyCreateSchema = z.strictObject({
  code: currencyCodeSchema,
  name: currencyNameSchema,
});

export const paymentCurrencyUpdateSchema = z
  .strictObject({
    // Accepted only so a client that echoes the code back is not rejected; the service
    // refuses any value different from the stored code.
    code: z.string().max(10).optional(),
    name: currencyNameSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.active !== undefined || data.code !== undefined, "Nothing to update");

/** At most this many actual payment entries per instalment. */
export const MAX_ACTUAL_PAYMENTS = 20;

// Actual payment entries for one instalment (reference-only; never used in any calculation).
// The whole list is sent on every save. Amounts are text ("50,000.00"); the service parses them.
// Unknown keys (e.g. a client-side row key) are ignored; id may be omitted or null for new rows.
// method is the name of an account from the Accounts list; blank or null reads as "no
// account", which the service accepts only for an existing entry that has none (saved before
// entries had their own account). Which names are allowed is checked by the service.
export const actualPaymentsSchema = z.object({
  entries: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(64).nullish(),
        method: z
          .string({ error: "Choose an account for each actual payment" })
          .trim()
          .max(40, "Choose an account from the list")
          .nullish()
          .transform((value) => value || null),
        currency: z
          .string({ error: "Choose a currency for each actual payment" })
          .trim()
          .toUpperCase()
          .min(1, "Choose a currency for each actual payment")
          .max(10, "Choose a currency from the list"),
        amount: z
          .string({ error: "Enter an amount for each actual payment" })
          .trim()
          .min(1, "Enter an amount for each actual payment")
          .max(40, "Enter a valid amount"),
      }),
    )
    .max(MAX_ACTUAL_PAYMENTS, `An instalment can have at most ${MAX_ACTUAL_PAYMENTS} actual payments`),
});

// The payment form's save (PATCH /api/instalments/:id): the payment fields, plus optionally the
// instalment's whole list of actual payment entries (same shape as the entries-only PUT) so a
// payment and its entries are saved together. Left out, the stored entries are kept.
export const paymentFormSchema = paymentSchema.extend({
  actualPayments: actualPaymentsSchema.shape.entries.optional(),
});
