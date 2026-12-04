-- Each actual payment entry gets its own payment method (a name from the managed Payment
-- methods list, stored as plain text like "Instalment"."method", so turning a method off,
-- renaming or deleting it never rewrites past entries).
--
-- Entries stay STRICTLY reference data: nothing reads them for an amount, total, status or
-- verification. "Instalment"."method", "reference" and "notes" are NOT dropped or changed;
-- they keep their data.

-- AlterTable
ALTER TABLE "ActualPayment" ADD COLUMN "method" TEXT;

-- ---------------------------------------------------------------------------
-- Hand-written below this line (Prisma does not model CHECK constraints or data backfills).
-- ---------------------------------------------------------------------------

-- Backfill: the payment's existing method becomes its entries' method. Only values that fit
-- the constraint below are copied (the app has always stored trimmed names of at most 40
-- characters); any other entry keeps a null method and can be given one in the app.
UPDATE "ActualPayment" ap
SET "method" = i."method"
FROM "Instalment" i
WHERE ap."instalmentId" = i."id"
  AND ap."method" IS NULL
  AND i."method" IS NOT NULL
  AND char_length(btrim(i."method")) BETWEEN 1 AND 40;

-- Same shape as payment method names: never blank, at most 40 characters. Null allowed for
-- entries saved before this column existed whose payment had no method.
ALTER TABLE "ActualPayment" ADD CONSTRAINT "ActualPayment_method_check"
  CHECK ("method" IS NULL OR char_length(btrim("method")) BETWEEN 1 AND 40);
