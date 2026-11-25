import { z } from "zod";

export const currencySchema = z.enum(["USD", "CAD"]);

export const consultantSchema = z.object({
  name: z.string().trim().min(2, "Enter the consultant's name").max(120),
  phone: z
    .string()
    .trim()
    .min(7, "Enter a phone number")
    .max(30)
    .regex(/^[0-9+().\-\s]+$/, "Use digits and phone symbols only"),
  email: z.string().trim().email("Enter a valid email address").max(160),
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

export const userCreateSchema = z.object({
  name: z.string().trim().min(2, "Enter the person's name").max(120),
  email: z.string().trim().email("Enter a valid email address").max(160),
  role: z.enum(["ADMIN", "ACCOUNTS_MANAGER", "ACCOUNTS_STAFF", "VIEWER"]),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(200)
    .regex(/[A-Za-z]/, "Password must include a letter")
    .regex(/[0-9]/, "Password must include a number"),
});

export const userUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(["ADMIN", "ACCOUNTS_MANAGER", "ACCOUNTS_STAFF", "VIEWER"]).optional(),
  active: z.boolean().optional(),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(200)
    .regex(/[A-Za-z]/, "Password must include a letter")
    .regex(/[0-9]/, "Password must include a number")
    .optional()
    .or(z.literal("")),
});

export const PAYMENT_METHODS = [
  "EFT",
  "Wire",
  "Cheque",
  "Bank transfer",
  "Interac",
  "Cash",
  "Other",
] as const;
